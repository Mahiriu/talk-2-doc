from datetime import date, timedelta
from dateutil.relativedelta import relativedelta
from ninja import Router, File, Form, Schema
from ninja.files import UploadedFile
from ninja.errors import HttpError
from core.auth import JWTAuth
from django.db.models import Avg, Count, OuterRef, Subquery
from django.utils import timezone
from accounts.models import Doctor, DoctorAffiliation, User, clean_languages
from appointments.models import Appointment
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from ninja.pagination import paginate, PageNumberPagination
from django.db import transaction
from django.db.models import Q
from .models import DoctorLicense, DoctorIdentityVerification, DoctorAvailability, ConsultationRate, DoctorVerificationDocument
from .image_utils import clean_license_image
from .requirements import REQUIREMENT_CHOICES, REQUIREMENT_LABELS, VALID_REQUIREMENT_CODES
from .schemas import (
    DoctorAffiliationInSchema,
    DoctorLicenseCreateSchema, DoctorLicenseOutSchema,
    IdentityVerificationCreateSchema, IdentityVerificationOutSchema, IdentityVerificationReviewSchema,
    AvailabilityCreateSchema, AvailabilityOutSchema,
    ConsultationRateCreateSchema, ConsultationRateOutSchema,
    DoctorProfileOutSchema, DoctorProfileUpdateSchema,
    DoctorDashboardOutSchema,
    DoctorVerificationDocumentOutSchema, VerificationListItemSchema, VerificationDetailOutSchema,
    RequirementOptionSchema,
    compute_license_status,
)

"""
API Endpoints

POST   /me/license                  - doctor submits/renews a license
GET    /me/license                  - doctor views own license history

POST   /me/verification             - doctor submits identity verification (selfie + ID)
GET    /me/verification             - doctor views own verification history

POST   /me/verification-documents   - doctor uploads/replaces a verification document
GET    /me/verification-documents   - doctor lists own uploaded verification documents

GET    /verifications               - staff lists verifications for review (paginated, ?search=, ?status=)
GET    /verifications/{id}          - staff views a single verification (full doctor/license/document detail)
PATCH  /verifications/{id}/review   - staff approves/rejects/requests more info on a verification
GET    /verification-requirements   - shared catalog of requirement codes/labels for the "request more info" dropdown

GET    /{doctor_id}/availability    - public: list a doctor's active availability slots
GET    /me/availability             - doctor views own full weekly schedule (including inactive)
POST   /me/availability             - doctor creates an availability slot
PATCH  /me/availability/{id}        - doctor updates an availability slot
DELETE /me/availability/{id}        - doctor deletes an availability slot

GET    /{doctor_id}/rates           - public: list a doctor's consultation rates
GET    /me/rates                    - doctor views own consultation rates
POST   /me/rates                    - doctor creates a consultation rate
PATCH  /me/rates/{id}               - doctor updates a consultation rate
DELETE /me/rates/{id}               - doctor deletes a consultation rate

GET    /me/profile                  - doctor views own full profile (fields + stats + chart data)
PATCH  /me/profile                  - doctor updates own editable fields
PUT    /me/affiliations             - doctor saves the full list of hospitals they practice at
GET    /hospital-suggestions        - hospital names other doctors have entered (for consistent spelling)
POST   /me/profile/photo            - doctor uploads/replaces profile picture

GET    /me/dashboard                - doctor views dashboard stats, weekly patient chart, and today's appointments

"""

router = Router(auth=JWTAuth())

def _require_doctor(request):
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can perform this action")
    return request.user.doctor_profile

def _require_verified_doctor(request):
    doctor = _require_doctor(request)
    is_verified = bool(
        doctor.verification_status
        or doctor.identity_verifications.filter(status=DoctorIdentityVerification.Status.APPROVED).exists()
    )
    if not is_verified:
        raise HttpError(403, "Only verified doctors can manage their schedule")
    if not doctor.verification_status and is_verified:
        doctor.verification_status = True
        doctor.save(update_fields=["verification_status"])
    return doctor

def _require_staff(request):
    if request.user.role != "staff":
        raise HttpError(403, "Only staff can perform this action")

# Every staff account shares one review queue (no per-doctor assignment), so
# a doctor-side action staff need to act on notifies all of them, not just one.
def _notify_staff(notification_type, title, body, link, is_urgent=False):
    for staff_user in User.objects.filter(role=User.Role.STAFF):
        notify(
            recipient=staff_user,
            notification_type=notification_type,
            title=title,
            body=body,
            link=link,
            is_urgent=is_urgent,
        )

# License

@router.post("/me/license", response=DoctorLicenseOutSchema)
def submit_license(
    request,
    data: DoctorLicenseCreateSchema = Form(...),
    license_front: UploadedFile = File(...),
    license_back: UploadedFile = File(...),
):
    doctor = _require_doctor(request)
    lic_num = (data.license_number or "").strip()
    reg_num = (data.registration_number or "").strip()
    if not lic_num or not lic_num.isdigit() or len(lic_num) > 7:
        raise HttpError(400, "PRC License number must be numbers with a maximum of 7 digits.")
    if reg_num and (not reg_num.isdigit() or len(reg_num) > 7):
        raise HttpError(400, "Registration number must be numbers with a maximum of 7 digits.")
    if DoctorLicense.number_taken_by_another_doctor(lic_num, doctor):
        raise HttpError(409, "This PRC license number is already registered to another doctor.")

    if data.registration_date and data.expiry_date:
        if data.expiry_date <= data.registration_date:
            raise HttpError(400, "Expiry date must be after registration date.")
        if data.expiry_date > data.registration_date + relativedelta(years=3):
            raise HttpError(400, "Medical license validity cannot exceed 3 years from the date of registration.")

    license_front = clean_license_image(license_front, "front")
    license_back = clean_license_image(license_back, "back")

    has_prior_license = doctor.licenses.exists()

    license = DoctorLicense.objects.create(
        doctor=doctor,
        license_number=lic_num,
        registration_number=reg_num,
        license_image=license_front,
        license_image_back=license_back,
        registration_date=data.registration_date,
        valid_from=data.valid_from or data.registration_date,
        expiry_date=data.expiry_date,
        issuing_authority=data.issuing_authority,
    )
    doctor_name = doctor.user.get_full_name()
    if has_prior_license:
        # Create a pending identity verification row so the renewed license appears for staff review
        DoctorIdentityVerification.objects.create(
            doctor=doctor,
            license=license,
            status=DoctorIdentityVerification.Status.PENDING,
        )
        doctor.verification_status = False
        doctor.save(update_fields=["verification_status"])
        _notify_staff(
            notification_type=Notification.NotificationType.LICENSE_RENEWED,
            title="Medical License Renewed",
            body=f"Dr. {doctor_name} submitted a renewed PRC medical license ({lic_num}) for verification.",
            link=f"/admin-verifications/{doctor.id}",
            is_urgent=True,
        )
    else:
        _notify_staff(
            notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
            title="Verification Requirements Submitted",
            body=f"Dr. {doctor_name} submitted license requirements for verification.",
            link=f"/admin-verifications/{doctor.id}",
            is_urgent=True,
        )
    return license

@router.get("/me/license", response=list[DoctorLicenseOutSchema])
def list_my_licenses(request):
    doctor = _require_doctor(request)
    return doctor.licenses.order_by("-created_at")

# Identity Verification
@router.post("/me/verification", response=IdentityVerificationOutSchema)
def submit_verification(request, data:IdentityVerificationCreateSchema):
    doctor = _require_doctor(request)
    if data.license_id is not None:
        license = doctor.licenses.filter(id=data.license_id).first()
    else:
        license = doctor.licenses.order_by("-created_at").first()
    if license is None:
        raise HttpError(404, "Submit your license number before requesting verification")

    status = compute_license_status(license)
    if status != "Active":
        raise HttpError(403, f"Your medical license is {status.lower()}. Please renew it before requesting verification.")

    uploaded_types = set(doctor.verification_documents.values_list("document_type", flat=True))
    if not (uploaded_types & set(DoctorVerificationDocument.VALID_ID_TYPES)):
        raise HttpError(403, "Upload a valid ID before requesting verification")

    is_resubmission = doctor.identity_verifications.exists()
    verification = DoctorIdentityVerification.objects.create(
        doctor=doctor,
        license=license,
        submitted_selfie_url=data.submitted_selfie_url,
        submitted_id_image_url=data.submitted_id_image_url,
    )
    doctor_name = doctor.user.get_full_name()
    _notify_staff(
        notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
        title="Verification Requirements Submitted" if not is_resubmission else "Verification Requirements Resubmitted",
        body=(
            f"Dr. {doctor_name} resubmitted requirements for verification."
            if is_resubmission
            else f"Dr. {doctor_name} submitted requirements for verification."
        ),
        link=f"/admin-verifications/{doctor.id}",
        is_urgent=True,
    )
    return verification

@router.get("/me/verification", response=list[IdentityVerificationOutSchema])
def list_my_verifications(request):
    doctor = _require_doctor(request)
    return doctor.identity_verifications.order_by("-created_at")

# Verification documents (doctor self-service). One row per document type —
# re-uploading the same type replaces it rather than accumulating duplicates.
@router.post("/me/verification-documents", response=DoctorVerificationDocumentOutSchema)
def upload_verification_document(request, document_type: str = Form(...), file: UploadedFile = File(...)):
    doctor = _require_doctor(request)
    if document_type not in DoctorVerificationDocument.DocumentType.values:
        raise HttpError(400, "Invalid document type")

    document, _created = DoctorVerificationDocument.objects.update_or_create(
        doctor=doctor,
        document_type=document_type,
        defaults={"file": file, "original_filename": file.name},
    )
    _notify_staff(
        notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
        title="Verification Requirements Submitted",
        body=f"Dr. {doctor.user.get_full_name()} submitted {document.get_document_type_display()} for verification.",
        link=f"/admin-verifications/{doctor.id}",
        is_urgent=True,
    )
    return document

@router.get("/me/verification-documents", response=list[DoctorVerificationDocumentOutSchema])
def list_my_verification_documents(request):
    doctor = _require_doctor(request)
    return doctor.verification_documents.order_by("document_type")


@router.get("/verifications", response=list[VerificationListItemSchema])
@paginate(PageNumberPagination, page_size=10)
def list_verifications_for_review(request, search: str = None, status: str = None):
    _require_staff(request)
    # Sourced from Doctor (not DoctorIdentityVerification) so a doctor who
    # just registered — and hasn't submitted a license/verification yet —
    # still shows up for staff to see, instead of being invisible until they
    # submit something.
    latest_verification = DoctorIdentityVerification.objects.filter(doctor=OuterRef("pk")).order_by("-created_at")
    qs = (
        Doctor.objects.select_related("user")
        .annotate(latest_status=Subquery(latest_verification.values("status")[:1]))
        .order_by("-user__created_at")
    )
    if status:
        if status == DoctorIdentityVerification.Status.PENDING:
            qs = qs.filter(Q(latest_status=status) | Q(latest_status__isnull=True))
        else:
            qs = qs.filter(latest_status=status)
    if search:
        qs = qs.filter(
            Q(user__first_name__icontains=search)
            | Q(user__last_name__icontains=search)
            | Q(licenses__license_number__icontains=search)
        ).distinct()
    return qs

def _attach_latest_license_and_verification(doctor):
    # Stashed as plain attributes so the schema's several resolvers (license
    # fields + checklist) share one query each instead of re-querying per field.
    doctor._latest_license = doctor.licenses.order_by("-created_at").first()
    doctor._latest_verification = doctor.identity_verifications.order_by("-created_at").first()
    return doctor

@router.get("/verifications/{id}", response=VerificationDetailOutSchema)
def get_verification(request, id: int):
    _require_staff(request)
    doctor = Doctor.objects.select_related("user").filter(id=id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return _attach_latest_license_and_verification(doctor)

class ListingSchema(Schema):
    listed: bool


# Hide a doctor from (or show them again in) the public list, without
# suspending the account — e.g. a duplicate registration. The doctor is told.
@router.patch("/verifications/{id}/listing", response=VerificationDetailOutSchema)
def set_listing(request, id: int, data: ListingSchema):
    _require_staff(request)
    doctor = Doctor.objects.select_related("user").filter(id=id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    if doctor.is_listed != data.listed:
        doctor.is_listed = data.listed
        doctor.save(update_fields=["is_listed", "updated_at"])
        notify(
            recipient=doctor.user,
            notification_type=Notification.NotificationType.VERIFICATION_REVIEWED,
            title="Your profile is visible to patients again" if data.listed else "Your profile was hidden from patients",
            body=(
                "Talk2Doc has listed your profile again."
                if data.listed
                else "Talk2Doc has hidden your profile from the doctor list. Contact support if you think this is a mistake."
            ),
            link="/doctor-dashboard",
        )
    return _attach_latest_license_and_verification(doctor)


class BetaTesterSchema(Schema):
    beta_tester: bool


# Add or remove the "Beta tester" badge patients see on a doctor.
@router.patch("/verifications/{id}/beta-tester", response=VerificationDetailOutSchema)
def set_beta_tester(request, id: int, data: BetaTesterSchema):
    _require_staff(request)
    doctor = Doctor.objects.select_related("user").filter(id=id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    doctor.is_beta_tester = data.beta_tester
    doctor.save(update_fields=["is_beta_tester", "updated_at"])
    return _attach_latest_license_and_verification(doctor)


@router.get("/verification-requirements", response=list[RequirementOptionSchema])
def list_verification_requirements(request):
    return [{"code": code, "label": label} for code, label in REQUIREMENT_CHOICES]

@router.patch("/verifications/{id}/review", response=VerificationDetailOutSchema)
def review_verification(request, id: int, data: IdentityVerificationReviewSchema):
    _require_staff(request)
    doctor = Doctor.objects.select_related("user").filter(id=id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")

    valid_statuses = (
        DoctorIdentityVerification.Status.APPROVED,
        DoctorIdentityVerification.Status.REJECTED,
        DoctorIdentityVerification.Status.NEEDS_MORE_INFO,
    )
    if data.status not in valid_statuses:
        raise HttpError(400, "status must be 'approved', 'rejected', or 'needs_more_info'")

    # Requirement checkboxes only apply to needs_more_info; dedupe + drop
    # anything that isn't a known code (stale frontend, tampered request).
    requirements = []
    if data.status == DoctorIdentityVerification.Status.NEEDS_MORE_INFO:
        requirements = [c for c in dict.fromkeys(data.requested_requirements) if c in VALID_REQUIREMENT_CODES]
        if not requirements:
            raise HttpError(400, "Select at least one requirement to request from the doctor")
        if "other" in requirements and not data.review_notes.strip():
            raise HttpError(400, "Add a message describing the 'Other' requirement")
    elif data.status == DoctorIdentityVerification.Status.REJECTED and not data.review_notes:
        raise HttpError(400, "review_notes is required when rejecting")

    license = doctor.licenses.order_by("-created_at").first()
    if license is None:
        # Staff can act on a doctor before they've submitted anything (e.g.
        # to reject/request info telling them to submit a license first) — a
        # placeholder license gives the review record something to attach to.
        today = date.today()
        license = DoctorLicense.objects.create(
            doctor=doctor, license_number="", license_image="",
            registration_date=today, valid_from=today, expiry_date=today,
            issuing_authority="",
        )

    verification = doctor.identity_verifications.order_by("-created_at").first()
    if verification is None:
        verification = DoctorIdentityVerification.objects.create(
            doctor=doctor, license=license, submitted_selfie_url="", submitted_id_image_url="",
        )

    verification.status = data.status
    verification.review_notes = data.review_notes
    verification.requested_requirements = requirements
    verification.reviewed_by = request.user
    verification.verified_at = timezone.now()
    if data.face_match_score is not None:
        verification.face_match_score = data.face_match_score
    verification.save()

    # Live-synced both ways: only APPROVED grants verified status — a doctor
    # rejected or sent back for more info loses access immediately, not just
    # never gains it (previously this only ever flipped True, never back).
    doctor.verification_status = data.status == DoctorIdentityVerification.Status.APPROVED
    doctor.save()

    if data.status == DoctorIdentityVerification.Status.APPROVED:
        title = "Identity verification approved"
        body = "Your identity verification was approved — you're now a verified doctor."
    elif data.status == DoctorIdentityVerification.Status.REJECTED:
        title = "Identity verification rejected"
        body = f"Your identity verification was rejected. Reason: {data.review_notes}"
    else:
        title = "More information needed"
        labels = [REQUIREMENT_LABELS[c] for c in requirements if c != "other"]
        summary = ", ".join(labels)
        if data.review_notes.strip():
            summary = f"{summary} — {data.review_notes.strip()}" if summary else data.review_notes.strip()
        body = f"Staff requested: {summary}"[:500]

    notify(
        recipient=doctor.user,
        notification_type=Notification.NotificationType.VERIFICATION_REVIEWED,
        title=title,
        body=body,
        link="/doctor-profile",
        is_urgent=data.status != DoctorIdentityVerification.Status.APPROVED,
    )

    action_map = {
        DoctorIdentityVerification.Status.APPROVED: ActivityLog.Action.APPROVED_VERIFICATION,
        DoctorIdentityVerification.Status.REJECTED: ActivityLog.Action.REJECTED_VERIFICATION,
        DoctorIdentityVerification.Status.NEEDS_MORE_INFO: ActivityLog.Action.REQUESTED_REQUIREMENTS,
    }
    if data.status in action_map:
        log_activity(
            user=request.user,
            action=action_map[data.status],
            entity_type="Doctor",
            entity_id=doctor.id,
            metadata={
                "doctor_name": doctor.user.get_full_name(),
                "license_number": license.license_number if license else "",
                "review_notes": data.review_notes,
                "requested_requirements": requirements,
            },
            request=request,
        )

    return _attach_latest_license_and_verification(doctor)

# Availability
# NOTE: "/me/availability" must be registered before "/{doctor_id}/availability" —
# Ninja/Django tries path patterns in registration order, so if the dynamic
# `{doctor_id}` route came first it would swallow "/me/..." requests too
# (trying and failing to parse "me" as an int) before this one ever ran.
@router.get("/me/availability", response=list[AvailabilityOutSchema])
def list_my_availability(request):
    doctor = _require_doctor(request)
    return doctor.availability_slots.all()

@router.get("/{doctor_id}/availability", response=list[AvailabilityOutSchema], auth=None)
def list_doctor_availability(request, doctor_id: int):
    doctor = Doctor.objects.filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return doctor.availability_slots.filter(is_active=True)

def _validate_availability_times(data):
    if data.end_time <= data.start_time:
        raise HttpError(400, "end_time must be after start_time")

    span_minutes = (
        data.end_time.hour * 60 + data.end_time.minute
        - (data.start_time.hour * 60 + data.start_time.minute)
    )
    if not (5 <= data.session_length_minutes <= 240):
        raise HttpError(400, "session_length_minutes must be between 5 and 240")
    if data.session_length_minutes > span_minutes:
        raise HttpError(400, "session_length_minutes must fit within the start/end time frame")

@router.put("/me/availability", response=list[AvailabilityOutSchema])
def batch_save_availability(request, data: list[AvailabilityCreateSchema]):
    doctor = _require_verified_doctor(request)
    for item in data:
        _validate_availability_times(item)

    with transaction.atomic():
        doctor.availability_slots.all().delete()
        new_slots = [
            DoctorAvailability(
                doctor=doctor,
                day_of_week=item.day_of_week,
                start_time=item.start_time,
                end_time=item.end_time,
                session_length_minutes=item.session_length_minutes,
                is_active=True,
            )
            for item in data
        ]
        DoctorAvailability.objects.bulk_create(new_slots)

    return doctor.availability_slots.all()

@router.post("/me/availability", response=AvailabilityOutSchema)
def create_availability(request, data: AvailabilityCreateSchema):
    doctor = _require_verified_doctor(request)
    _validate_availability_times(data)

    overlap = doctor.availability_slots.filter(
        day_of_week=data.day_of_week,
        is_active=True,
        start_time__lt=data.end_time,
        end_time__gt=data.start_time,
    ).exists()
    if overlap:
        raise HttpError(409, "This slot overlaps with an existing availability slot")

    slot = DoctorAvailability.objects.create(
        doctor=doctor,
        day_of_week=data.day_of_week,
        start_time=data.start_time,
        end_time=data.end_time,
        session_length_minutes=data.session_length_minutes,
    )
    return slot

@router.patch("/me/availability/{id}", response=AvailabilityOutSchema)
def update_availability(request, id: int, data: AvailabilityCreateSchema):
    doctor = _require_verified_doctor(request)
    slot = doctor.availability_slots.filter(id=id).first()
    if slot is None:
        raise HttpError(404, "Availability slot not found")

    _validate_availability_times(data)

    slot.day_of_week = data.day_of_week
    slot.start_time = data.start_time
    slot.end_time = data.end_time
    slot.session_length_minutes = data.session_length_minutes
    slot.save()
    return slot

@router.delete("/me/availability/{id}")
def delete_availability(request, id: int):
    doctor = _require_verified_doctor(request)
    slot = doctor.availability_slots.filter(id=id).first()
    if slot is None:
        raise HttpError(404, "Availability slot not found")
    slot.delete()
    return {"success": True}

# Consultation Rate
# NOTE: "/me/rates" must be registered before "/{doctor_id}/rates" for the
# same reason as availability above — otherwise the dynamic route would try
# (and fail) to parse "me" as an int before this one ever ran.
@router.get("/me/rates", response=list[ConsultationRateOutSchema])
def list_my_rates(request):
    doctor = _require_doctor(request)
    return doctor.consultation_rates.all()

@router.get("/{doctor_id}/rates", response=list[ConsultationRateOutSchema], auth=None)
def list_doctor_rates(request, doctor_id: int):
    doctor = Doctor.objects.filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return doctor.consultation_rates.all()


def _validate_rate_data(data: ConsultationRateCreateSchema):
    if data.rate_amount < 0:
        raise HttpError(400, "rate_amount cannot be negative")
    if data.rate_amount > 1_000_000:
        raise HttpError(400, "rate_amount exceeds maximum limit")
    if not (5 <= data.duration_minutes <= 480):
        raise HttpError(400, "duration_minutes must be between 5 and 480")


@router.post("/me/rates", response=ConsultationRateOutSchema)
def create_rate(request, data: ConsultationRateCreateSchema):
    doctor = _require_doctor(request)
    _validate_rate_data(data)
    rate = ConsultationRate.objects.create(
        doctor=doctor,
        label=data.label,
        duration_minutes=data.duration_minutes,
        rate_amount=data.rate_amount,
        currency=data.currency,
    )
    return rate

@router.patch("/me/rates/{id}", response=ConsultationRateOutSchema)
def update_rate(request, id: int, data: ConsultationRateCreateSchema):
    doctor = _require_doctor(request)
    rate = doctor.consultation_rates.filter(id=id).first()
    if rate is None:
        raise HttpError(404, "Rate not found")

    _validate_rate_data(data)
    rate.label = data.label
    rate.duration_minutes = data.duration_minutes
    rate.rate_amount = data.rate_amount
    rate.currency = data.currency
    rate.save()
    return rate

@router.delete("/me/rates/{id}")
def delete_rate(request, id: int):
    doctor = _require_doctor(request)
    rate = doctor.consultation_rates.filter(id=id).first()
    if rate is None:
        raise HttpError(404, "Rate not found")
    rate.delete()
    return {"success": True}

# Doctor Profile (self-service)
@router.get("/me/profile", response=DoctorProfileOutSchema)
def get_my_profile(request):
    return _require_doctor(request)

@router.patch("/me/profile", response=DoctorProfileOutSchema)
def update_my_profile(request, data: DoctorProfileUpdateSchema):
    doctor = _require_doctor(request)
    user = doctor.user

    if data.gender is not None:
        user.gender = data.gender
    if data.address is not None:
        user.address = data.address
    user.save()

    if data.specialization is not None:
        doctor.specialization = data.specialization
    if data.languages is not None:
        try:
            doctor.languages = clean_languages(data.languages)
        except ValueError as exc:
            raise HttpError(400, str(exc))
    if data.work_experience_years is not None:
        doctor.work_experience_years = data.work_experience_years
    if data.education is not None:
        doctor.education = data.education
    if data.practice_location is not None:
        doctor.practice_location = data.practice_location
    if data.hospital_name is not None:
        doctor.hospital_name = data.hospital_name
    doctor.save()

    if data.license_number is not None:
        clean_license = data.license_number.strip()
        if clean_license and (not clean_license.isdigit() or len(clean_license) > 7):
            raise HttpError(400, "PRC License number must be numbers with a maximum of 7 digits.")
        if DoctorLicense.number_taken_by_another_doctor(clean_license, doctor):
            raise HttpError(409, "This PRC license number is already registered to another doctor.")
        license = doctor.licenses.order_by("-created_at").first()
        if license is not None:
            license.license_number = clean_license
            license.save()
        else:
            today = date.today()
            DoctorLicense.objects.create(
                doctor=doctor,
                license_number=clean_license,
                license_image="",
                registration_date=today,
                valid_from=today,
                expiry_date=today,
                issuing_authority="",
            )

    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile information", ActivityLog.Status.WARNING)
    return doctor

# Hospital affiliations are saved as one list, in the order given: simpler
# and safer than add/edit/remove calls, since "exactly one primary" and the
# cap are checked against the whole list at once.
@router.put("/me/affiliations", response=DoctorProfileOutSchema)
def save_my_affiliations(request, data: list[DoctorAffiliationInSchema]):
    doctor = _require_doctor(request)
    if len(data) > DoctorAffiliation.MAX_PER_DOCTOR:
        raise HttpError(400, f"You can list up to {DoctorAffiliation.MAX_PER_DOCTOR} hospitals.")

    cleaned = []
    seen = set()
    for item in data:
        name = " ".join(item.hospital_name.split())
        location = item.location.strip()
        if not name:
            raise HttpError(400, "Each hospital needs a name.")
        if not location:
            raise HttpError(400, f"Choose a region for {name}.")
        if name.lower() in seen:
            raise HttpError(400, f"{name} is listed more than once.")
        seen.add(name.lower())
        cleaned.append({"hospital_name": name, "location": location, "role": item.role.strip(), "is_primary": item.is_primary})

    # Exactly one primary: the first one marked, or the first in the list.
    primary_index = next((i for i, c in enumerate(cleaned) if c["is_primary"]), 0)

    with transaction.atomic():
        doctor.affiliations.all().delete()
        DoctorAffiliation.objects.bulk_create([
            DoctorAffiliation(
                doctor=doctor,
                hospital_name=c["hospital_name"],
                location=c["location"],
                role=c["role"],
                is_primary=(i == primary_index),
                position=i,
            )
            for i, c in enumerate(cleaned)
        ])
        DoctorAffiliation.sync_primary(doctor)

    log_activity(doctor.user, ActivityLog.Action.UPDATED_PROFILE, "Updated hospital affiliations", ActivityLog.Status.WARNING)
    return Doctor.objects.get(pk=doctor.pk)

# Names already on Talk2Doc, so two doctors at the same hospital end up with
# the same spelling. Doctors only; never tied back to who entered them.
@router.get("/hospital-suggestions", response=list[str])
def hospital_suggestions(request):
    _require_doctor(request)
    names = DoctorAffiliation.objects.values_list("hospital_name", flat=True).distinct().order_by("hospital_name")
    return list(names[:200])

@router.post("/me/profile/photo", response=DoctorProfileOutSchema)
def upload_profile_photo(request, file: UploadedFile = File(...)):
    doctor = _require_doctor(request)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HttpError(400, "File must be an image")
    doctor.user.profile_picture = file
    doctor.user.save()
    log_activity(doctor.user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile photo", ActivityLog.Status.WARNING)
    return doctor

@router.get("/me/dashboard", response=DoctorDashboardOutSchema)
def get_my_dashboard(request):
    doctor = _require_doctor(request)
    today = timezone.localdate()

    # Only paid appointments count toward dashboard stats and today's list: a
    # booking request isn't a consultation until it's paid (requests show
    # among the doctor's to-dos instead).
    paid = doctor.appointments.filter(is_paid=True)
    today_qs = paid.filter(schedule_date=today).exclude(status=Appointment.Status.CANCELLED)

    total_patients = paid.values("patient_id").distinct().count()
    avg_minutes = paid.filter(status=Appointment.Status.COMPLETED).aggregate(v=Avg("duration_minutes"))["v"]

    week_start = today - timedelta(days=6)
    weekly_rows = (
        paid.filter(schedule_date__gte=week_start, schedule_date__lte=today)
        .values("schedule_date")
        .annotate(n=Count("patient_id", distinct=True))
    )
    counts_by_date = {row["schedule_date"]: row["n"] for row in weekly_rows}
    weekly_patients = [
        {"day": (week_start + timedelta(days=i)).strftime("%a"), "patients": counts_by_date.get(week_start + timedelta(days=i), 0)}
        for i in range(7)
    ]

    appointments = []
    for a in today_qs.select_related("patient__user").order_by("schedule_time"):
        pfp = a.patient.user.profile_picture
        pfp_url = str(pfp) if pfp and str(pfp).startswith("http") else (pfp.url if pfp else None)
        appointments.append({
            "id": a.id,
            "name": f"{a.patient.user.first_name} {a.patient.user.last_name}".strip(),
            "reason": a.consultation_type,
            "time": a.schedule_time.strftime("%I:%M %p").lstrip("0"),
            "status": a.get_status_display(),
            "consultation_fee": a.consultation_fee,
            "currency": a.currency,
            "profile_picture": pfp_url,
        })

    return {
        "stats": {
            "today_appointments": {"value": str(today_qs.count()), "sub": "Scheduled"},
            "total_patients": {"value": str(total_patients), "sub": "All time"},
            "avg_consultation": {
                "value": f"{round(avg_minutes)} min" if avg_minutes else "—",
                "sub": "Based on completed visits",
            },
        },
        "weekly_patients": weekly_patients,
        "appointments": appointments,
    }
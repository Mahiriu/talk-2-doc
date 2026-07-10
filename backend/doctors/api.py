from datetime import date, timedelta
from ninja import Router, File
from ninja.files import UploadedFile
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.db.models import Avg, Count
from django.utils import timezone
from accounts.models import Doctor, User
from appointments.models import Appointment
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from .models import DoctorLicense, DoctorIdentityVerification, DoctorAvailability, ConsultationRate
from .schemas import (
    DoctorLicenseCreateSchema, DoctorLicenseOutSchema,
    IdentityVerificationCreateSchema, IdentityVerificationOutSchema, IdentityVerificationReviewSchema,
    AvailabilityCreateSchema, AvailabilityOutSchema,
    ConsultationRateCreateSchema, ConsultationRateOutSchema,
    DoctorProfileOutSchema, DoctorProfileUpdateSchema,
    DoctorDashboardOutSchema,
)

"""
API Endpoints

POST   /me/license                  - doctor submits/renews a license
GET    /me/license                  - doctor views own license history

POST   /me/verification             - doctor submits identity verification (selfie + ID)
GET    /me/verification             - doctor views own verification history
GET    /verifications               - staff lists verifications for review (filter by ?status=)
GET    /verifications/{id}          - staff views a single verification
PATCH  /verifications/{id}/review   - staff approves/rejects a verification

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
POST   /me/profile/photo            - doctor uploads/replaces profile picture

GET    /me/dashboard                - doctor views dashboard stats, weekly patient chart, and today's appointments

"""

router = Router(auth=JWTAuth())

def _require_doctor(request):
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can perform this action")
    return request.user.doctor_profile

def _require_staff(request):
    if request.user.role != "staff":
        raise HttpError(403, "Only staff can perform this action")
    
# License

@router.post("/me/license", response=DoctorLicenseOutSchema)
def submit_license(request, data:DoctorLicenseCreateSchema):
    doctor = _require_doctor(request)
    license = DoctorLicense.objects.create(
        doctor=doctor,
        license_number=data.license_number,
        license_image=data.license_image,
        registration_date=data.registration_date,
        valid_from=data.valid_from,
        expiry_date=data.expiry_date,
        issuing_authority=data.issuing_authority,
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
    license = doctor.licenses.filter(id=data.license_id).first()
    if license is None:
        raise HttpError(404, "License not found")

    verification = DoctorIdentityVerification.objects.create(
        doctor=doctor,
        license=license,
        submitted_selfie_url=data.submitted_selfie_url,
        submitted_id_image_url=data.submitted_id_image_url,
    )
    return verification

@router.get("/me/verification", response=list[IdentityVerificationOutSchema])
def list_my_verifications(request):
    doctor = _require_doctor(request)
    return doctor.identity_verifications.order_by("-created_at")


@router.get("/verifications", response=list[IdentityVerificationOutSchema])
def list_verifications_for_review(request, status: str = None):
    _require_staff(request)
    qs = DoctorIdentityVerification.objects.order_by("-created_at")
    if status:
        qs = qs.filter(status=status)
    return qs

@router.get("/verifications/{id}", response=IdentityVerificationOutSchema)
def get_verification(request, id: int):
    _require_staff(request)
    verification = DoctorIdentityVerification.objects.filter(id=id).first()
    if verification is None:
        raise HttpError(404, "Verification not found")
    return verification

@router.patch("/verifications/{id}/review", response=IdentityVerificationOutSchema)
def review_verification(request, id: int, data: IdentityVerificationReviewSchema):
    _require_staff(request)
    verification = DoctorIdentityVerification.objects.filter(id=id).first()
    if verification is None:
        raise HttpError(404, "Verification not found")

    if data.status not in (DoctorIdentityVerification.Status.APPROVED, DoctorIdentityVerification.Status.REJECTED):
        raise HttpError(400, "status must be 'approved' or 'rejected'")

    verification.status = data.status
    verification.review_notes = data.review_notes
    verification.reviewed_by = request.user
    verification.verified_at = timezone.now()
    if data.face_match_score is not None:
        verification.face_match_score = data.face_match_score
    verification.save()

    approved = data.status == DoctorIdentityVerification.Status.APPROVED
    if approved:
        doctor = verification.doctor
        doctor.verification_status = True
        doctor.save()

    notify(
        recipient=verification.doctor.user,
        notification_type=Notification.NotificationType.VERIFICATION_REVIEWED,
        title="Identity verification approved" if approved else "Identity verification rejected",
        body=(
            "Your identity verification was approved — you're now a verified doctor."
            if approved
            else f"Your identity verification was rejected.{' Reason: ' + data.review_notes if data.review_notes else ''}"
        ),
        link="/doctor-profile",
        is_urgent=not approved,
    )

    return verification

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

@router.post("/me/availability", response=AvailabilityOutSchema)
def create_availability(request, data: AvailabilityCreateSchema):
    doctor = _require_doctor(request)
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
    doctor = _require_doctor(request)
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
    doctor = _require_doctor(request)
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


@router.post("/me/rates", response=ConsultationRateOutSchema)
def create_rate(request, data: ConsultationRateCreateSchema):
    doctor = _require_doctor(request)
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

    if data.first_name is not None:
        user.first_name = data.first_name
    if data.last_name is not None:
        user.last_name = data.last_name
    if data.gender is not None:
        user.gender = data.gender
    if data.address is not None:
        user.address = data.address
    if data.email is not None and data.email.lower() != user.email.lower():
        if User.objects.filter(email__iexact=data.email).exclude(id=user.id).exists():
            raise HttpError(409, "Email already in use")
        user.email = data.email
        user.username = data.email
    user.save()

    if data.specialization is not None:
        doctor.specialization = data.specialization
    if data.work_experience_years is not None:
        doctor.work_experience_years = data.work_experience_years
    if data.education is not None:
        doctor.education = data.education
    doctor.save()

    if data.license_number is not None:
        license = doctor.licenses.order_by("-created_at").first()
        if license is not None:
            license.license_number = data.license_number
            license.save()
        else:
            today = date.today()
            DoctorLicense.objects.create(
                doctor=doctor,
                license_number=data.license_number,
                license_image="",
                registration_date=today,
                valid_from=today,
                expiry_date=today,
                issuing_authority="",
            )

    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile information", ActivityLog.Status.WARNING)
    return doctor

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

    # Only paid appointments count toward dashboard stats, matching the
    # doctor-facing appointments list (unpaid bookings never reach a doctor).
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

    appointments = [
        {
            "id": a.id,
            "name": f"{a.patient.user.first_name} {a.patient.user.last_name}".strip(),
            "reason": a.consultation_type,
            "time": a.schedule_time.strftime("%I:%M %p").lstrip("0"),
            "status": a.get_status_display(),
            "consultation_fee": a.consultation_fee,
            "currency": a.currency,
        }
        for a in today_qs.select_related("patient__user").order_by("schedule_time")
    ]

    return {
        "stats": {
            "today_appointments": {"value": str(today_qs.count()), "sub": "Scheduled today"},
            "total_patients": {"value": str(total_patients), "sub": "All time"},
            "avg_consultation": {
                "value": f"{round(avg_minutes)} min" if avg_minutes else "—",
                "sub": "Based on completed visits",
            },
        },
        "weekly_patients": weekly_patients,
        "appointments": appointments,
    }
from datetime import date
from ninja import Router, File
from ninja.files import UploadedFile
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.utils import timezone
from accounts.models import Doctor, User
from .models import DoctorLicense, DoctorIdentityVerification, DoctorAvailability, ConsultationRate
from .schemas import (
    DoctorLicenseCreateSchema, DoctorLicenseOutSchema,
    IdentityVerificationCreateSchema, IdentityVerificationOutSchema, IdentityVerificationReviewSchema,
    AvailabilityCreateSchema, AvailabilityOutSchema,
    ConsultationRateCreateSchema, ConsultationRateOutSchema,
    DoctorProfileOutSchema, DoctorProfileUpdateSchema,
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
POST   /me/availability             - doctor creates an availability slot
PATCH  /me/availability/{id}        - doctor updates an availability slot
DELETE /me/availability/{id}        - doctor deletes an availability slot

GET    /{doctor_id}/rates           - public: list a doctor's consultation rates
POST   /me/rates                    - doctor creates a consultation rate
PATCH  /me/rates/{id}               - doctor updates a consultation rate
DELETE /me/rates/{id}               - doctor deletes a consultation rate

GET    /me/profile                  - doctor views own full profile (fields + stats + chart data)
PATCH  /me/profile                  - doctor updates own editable fields
POST   /me/profile/photo            - doctor uploads/replaces profile picture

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

    if data.status == DoctorIdentityVerification.Status.APPROVED:
        doctor = verification.doctor
        doctor.verification_status = True
        doctor.save()

    return verification

# Availability
@router.get("/{doctor_id}/availability", response=list[AvailabilityOutSchema], auth=None)
def list_doctor_availability(request, doctor_id: int):
    doctor = Doctor.objects.filter(id=doctor_id, verification_status=True).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return doctor.availability_slots.filter(is_active=True)

@router.post("/me/availability", response=AvailabilityOutSchema)
def create_availability(request, data: AvailabilityCreateSchema):
    doctor = _require_doctor(request)
    if data.end_time <= data.start_time:
        raise HttpError(400, "end_time must be after start_time")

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
    )
    return slot

@router.patch("/me/availability/{id}", response=AvailabilityOutSchema)
def update_availability(request, id: int, data: AvailabilityCreateSchema):
    doctor = _require_doctor(request)
    slot = doctor.availability_slots.filter(id=id).first()
    if slot is None:
        raise HttpError(404, "Availability slot not found")
    
    if data.end_time <= data.start_time:
        raise HttpError(400, "end_time must be after start_time")
    
    slot.day_of_week = data.day_of_week
    slot.start_time = data.start_time
    slot.end_time = data.end_time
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
@router.get("/{doctor_id}/rates", response=list[ConsultationRateOutSchema], auth=None)
def list_doctor_rates(request, doctor_id: int):
    doctor = Doctor.objects.filter(id=doctor_id, verification_status=True).first()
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

    return doctor

@router.post("/me/profile/photo", response=DoctorProfileOutSchema)
def upload_profile_photo(request, file: UploadedFile = File(...)):
    doctor = _require_doctor(request)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HttpError(400, "File must be an image")
    doctor.user.profile_picture = file
    doctor.user.save()
    return doctor
import re
from ninja import Router, File
from ninja.files import UploadedFile
from ninja.pagination import paginate, PageNumberPagination
from .schemas import (
    PatientRegisterSchema, DoctorRegisterSchema, LoginSchema, TokenOutSchema, DoctorOutSchema,
    PatientProfileOutSchema, PatientProfileUpdateSchema, ChangePasswordSchema,
)
from .models import User, Doctor, Patient
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from ninja_jwt.tokens import RefreshToken
from django.db.models import Q
from core.models import ActivityLog
from core.services import log_activity

router = Router()

# Mirrors the strong-password checklist shown on Settings/PatientRegister/
# DoctorRegister, so a request that bypasses the frontend (or a stale client)
# can't set a password those pages wouldn't have allowed.
PASSWORD_RULES = [
    ("at least 8 characters", lambda pw: len(pw) >= 8),
    ("1 number", lambda pw: bool(re.search(r"[0-9]", pw))),
    ("1 special character", lambda pw: bool(re.search(r"[^A-Za-z0-9]", pw))),
    ("1 uppercase letter", lambda pw: bool(re.search(r"[A-Z]", pw))),
    ("1 lowercase letter", lambda pw: bool(re.search(r"[a-z]", pw))),
]


def _password_rule_errors(password):
    return [label for label, test in PASSWORD_RULES if not test(password)]

"""
API Endpoints

GET /doctors/{id}       - search for a doctor
GET /doctors            - list all doctors in row of 10 (paginated)

POST /register/patient  - patient registration
POST /register/doctor   - doctor registration
POST /login             - doctor and patient login

GET   /patients/me/profile        - patient views own profile
PATCH /patients/me/profile        - patient updates own editable fields
POST  /patients/me/profile/photo  - patient uploads/replaces profile picture

POST  /me/change-password         - doctor or patient changes their own password

"""

def _require_patient(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can perform this action")
    return request.user.patient_profile


# patient registration
@router.post("/register/patient", response=TokenOutSchema)
def register_patient(request, data: PatientRegisterSchema):

    if User.objects.filter(email__iexact=data.email).exists():
        raise HttpError(409, "Email already registered")
    
    user = User.objects.create_user(
        username=data.email,
        email=data.email,
        password=data.password,
        first_name=data.first_name,
        last_name=data.last_name,
        date_of_birth=data.date_of_birth,
        phone=data.phone,
        role=User.Role.PATIENT,
    )
    Patient.objects.create(user=user)
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }

# doctor registration
@router.post("/register/doctor", response=TokenOutSchema)
def register_doctor(request, data: DoctorRegisterSchema):
    if User.objects.filter(email__iexact=data.email).exists():
        raise HttpError(409, "Email already registered")
    
    user = User.objects.create_user(
        username=data.email,
        email=data.email,
        password=data.password,
        first_name=data.first_name,
        last_name=data.last_name,
        date_of_birth=data.date_of_birth,
        phone=data.phone,
        role=User.Role.DOCTOR,
    )
    Doctor.objects.create(user=user)
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }

# login for both doctor and patient
@router.post("/login", response=TokenOutSchema)
def login(request, data: LoginSchema):
    user = User.objects.filter(email__iexact=data.email).first()
    if user is None or not user.check_password(data.password):
        # Only log the attempt when it matched a real account — an unknown
        # email has no account whose personal log could ever show it.
        if user is not None:
            log_activity(user, ActivityLog.Action.FAILED_LOG_IN, "Invalid password attempt", ActivityLog.Status.FAILED)
        raise HttpError(401, "Invalid Credentials")

    log_activity(user, ActivityLog.Action.SUCCESSFUL_LOG_IN, "Logged in successfully")
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }


# change password (doctor or patient)
@router.post("/me/change-password", auth=JWTAuth())
def change_password(request, data: ChangePasswordSchema):
    user = request.user
    if not user.check_password(data.current_password):
        raise HttpError(400, "Current password is incorrect")
    missing = _password_rule_errors(data.new_password)
    if missing:
        raise HttpError(400, "Your new password must contain " + ", ".join(missing) + ".")

    user.set_password(data.new_password)
    user.save()
    return {"detail": "Password updated successfully"}


# doctor listing (all)
@router.get("/doctors", response=list[DoctorOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_doctors(request, search: str = None, specialization: str = None):
    # All registered doctors are visible/bookable; verification_status is a
    # separate trust signal (badge, staff review) and does not gate listing.
    qs = Doctor.objects.select_related("user").order_by("id")

    if search:
        qs = qs.filter(
            Q(user__first_name__icontains=search) |
            Q(user__last_name__icontains=search) |
            Q(practice_location__icontains=search) |
            Q(specialization__icontains=search)
        )
    
    if specialization:
        qs = qs.filter(specialization__icontains=specialization)
    
    return qs

# doctor listing (single)

@router.get("/doctors/{id}", response=DoctorOutSchema)
def get_doctor(request, id: int):
    doctor = Doctor.objects.select_related("user").filter(id=id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return doctor

# Patient Profile (self-service)
@router.get("/patients/me/profile", response=PatientProfileOutSchema, auth=JWTAuth())
def get_my_patient_profile(request):
    return _require_patient(request)

@router.patch("/patients/me/profile", response=PatientProfileOutSchema, auth=JWTAuth())
def update_my_patient_profile(request, data: PatientProfileUpdateSchema):
    patient = _require_patient(request)
    user = patient.user

    if data.first_name is not None:
        user.first_name = data.first_name
    if data.last_name is not None:
        user.last_name = data.last_name
    if data.gender is not None:
        user.gender = data.gender
    if data.address is not None:
        user.address = data.address
    if data.phone is not None:
        user.phone = data.phone
    if data.date_of_birth is not None:
        user.date_of_birth = data.date_of_birth
    if data.email is not None and data.email.lower() != user.email.lower():
        if User.objects.filter(email__iexact=data.email).exclude(id=user.id).exists():
            raise HttpError(409, "Email already in use")
        user.email = data.email
        user.username = data.email
    user.save()
    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile information", ActivityLog.Status.WARNING)

    return patient

@router.post("/patients/me/profile/photo", response=PatientProfileOutSchema, auth=JWTAuth())
def upload_patient_profile_photo(request, file: UploadedFile = File(...)):
    patient = _require_patient(request)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HttpError(400, "File must be an image")
    patient.user.profile_picture = file
    patient.user.save()
    log_activity(patient.user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile photo", ActivityLog.Status.WARNING)
    return patient
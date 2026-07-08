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

router = Router()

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
        raise HttpError(401, "Invalid Credentials")
    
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
    if len(data.new_password) < 8 or len(data.new_password) > 15:
        raise HttpError(400, "Your new password should be 8-15 characters long")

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

    return patient

@router.post("/patients/me/profile/photo", response=PatientProfileOutSchema, auth=JWTAuth())
def upload_patient_profile_photo(request, file: UploadedFile = File(...)):
    patient = _require_patient(request)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HttpError(400, "File must be an image")
    patient.user.profile_picture = file
    patient.user.save()
    return patient
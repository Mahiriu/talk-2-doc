from ninja import Router
from .schemas import PatientRegisterSchema, DoctorRegisterSchema, LoginSchema, TokenOutSchema
from .models import User
from ninja.errors import HttpError
from ninja_jwt.tokens import RefreshToken

router = Router()


@router.post("/register/patient", response=TokenOutSchema)
def register_patient(request, data: PatientRegisterSchema):

    if User.objects.filter(email=data.email).exists():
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
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }


@router.post("/register/doctor", response=TokenOutSchema)
def register_doctor(request, data: DoctorRegisterSchema):
    if User.objects.filter(email=data.email).exists():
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
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }


@router.post("/login", response=TokenOutSchema)
def login(request, data: LoginSchema):
    user = User.objects.filter(email=data.email).first()
    if user is None or not user.check_password(data.password):
        raise HttpError(401, "Invalid Credentials")
    
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }


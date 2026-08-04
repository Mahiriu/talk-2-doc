import logging
import random
import re
from datetime import timedelta
from ninja import Router, File, Form
from ninja.files import UploadedFile
from ninja.pagination import paginate, PageNumberPagination
from .schemas import (
    PatientRegisterSchema, DoctorRegisterSchema, LoginSchema, TokenOutSchema, DoctorOutSchema,
    PatientProfileOutSchema, PatientProfileUpdateSchema, ChangePasswordSchema,
    StaffLoginSchema, StaffProfileUpdateSchema, AdminDashboardOutSchema, UserOutSchema,
    ForgotPasswordRequestSchema, VerifyResetOtpSchema, ForgotPasswordConfirmSchema,
)
from .models import User, Doctor, Patient, AccountDeletionLog, PasswordResetOTP
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from ninja_jwt.tokens import RefreshToken
from django.conf import settings
from django.contrib.auth.hashers import make_password, check_password as verify_hashed_value
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q, Count
from django.utils import timezone
from appointments.models import Appointment
from doctors.models import DoctorLicense
from core.models import ActivityLog
from core.services import log_activity

router = Router()

logger = logging.getLogger(__name__)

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

OTP_LENGTH = 6
OTP_TTL_MINUTES = 10

def _generate_otp():
    return f"{random.randint(0, 10 ** OTP_LENGTH - 1):0{OTP_LENGTH}d}"

def _send_otp_email(user, code):
    message = (
        f"Hi {user.first_name or 'there'},\n\n"
        f"Your Talk2Doc password reset code is: {code}\n\n"
        f"This code expires in {OTP_TTL_MINUTES} minutes. If you didn't request a "
        "password reset, you can ignore this email — your password won't change.\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Your Talk2Doc password reset code",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            fail_silently=False,
        )
        return True
    except Exception:
        logger.exception("Failed to send password reset email to user %s", user.id)
        return False

def _find_user_by_identifier(identifier):
    identifier = identifier.strip()
    return User.objects.filter(email__iexact=identifier).first() or User.objects.filter(phone=identifier).first()

def _active_otp_for(user):
    if user is None:
        return None
    return (
        PasswordResetOTP.objects.filter(user=user, consumed_at__isnull=True, expires_at__gt=timezone.now())
        .order_by("-created_at")
        .first()
    )

"""
API Endpoints

GET /doctors/{id}       - search for a doctor
GET /doctors            - list all doctors in row of 10 (paginated)

POST /register/patient  - patient registration
POST /register/doctor   - doctor registration
POST /login             - doctor and patient login

POST /forgot-password/request     - request a password-reset code (email or phone)
POST /forgot-password/verify-otp  - check a reset code without consuming it
POST /forgot-password/confirm     - verify the reset code and set a new password

POST  /staff/login       - staff/admin login (separate portal, never patients/doctors)
GET   /staff/dashboard   - staff/admin dashboard stats
PATCH /staff/me/profile  - staff updates own editable fields

GET   /patients/me/profile        - patient views own profile
PATCH /patients/me/profile        - patient updates own editable fields
POST  /patients/me/profile/photo  - patient uploads/replaces profile picture

POST  /me/change-password         - doctor or patient changes their own password

"""

def _require_patient(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can perform this action")
    return request.user.patient_profile


def _require_staff(request):
    if request.user.role != "staff":
        raise HttpError(403, "Only staff can perform this action")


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
def register_doctor(
    request,
    data: DoctorRegisterSchema = Form(...),
    license_front: UploadedFile = File(...),
    license_back: UploadedFile = File(...),
):
    if User.objects.filter(email__iexact=data.email).exists():
        raise HttpError(409, "Email already registered")

    with transaction.atomic():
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
        doctor = Doctor.objects.create(user=user)
        DoctorLicense.objects.create(
            doctor=doctor,
            license_number=data.license_number,
            registration_number=data.registration_number,
            license_image=license_front,
            license_image_back=license_back,
            registration_date=data.registration_date,
            valid_from=data.registration_date,
            expiry_date=data.expiry_date,
            issuing_authority="",
        )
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

    # Keeps the staff portal fully separate: a staff account with a correct
    # password still can't land on the patient/doctor dashboard from here.
    if user.role == User.Role.STAFF:
        raise HttpError(403, "Staff accounts must log in from the staff portal")

    log_activity(user, ActivityLog.Action.SUCCESSFUL_LOG_IN, "Logged in successfully")
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }


# staff/admin login — the mirror image of the guard in login(): a correct
# password for a patient/doctor account is rejected here too.
@router.post("/staff/login", response=TokenOutSchema)
def login_staff(request, data: StaffLoginSchema):
    user = User.objects.filter(email__iexact=data.email).first()
    if user is None or not user.check_password(data.password):
        if user is not None:
            log_activity(user, ActivityLog.Action.FAILED_LOG_IN, "Invalid password attempt", ActivityLog.Status.FAILED)
        raise HttpError(401, "Invalid Credentials")

    if user.role != User.Role.STAFF:
        raise HttpError(403, "This portal is for staff accounts only")

    log_activity(user, ActivityLog.Action.SUCCESSFUL_LOG_IN, "Logged in successfully")
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }


# Forgot Password (unauthenticated) — request a code, verify it, then set a
# new password. Mirrors change_password()'s set_password()/save() pattern
# (accounts/api.py) so a completed reset actually takes effect, unlike the
# previous frontend-only mock that discarded the new password entirely.
@router.post("/forgot-password/request")
def request_password_reset(request, data: ForgotPasswordRequestSchema):
    user = _find_user_by_identifier(data.identifier)
    if user is None:
        raise HttpError(404, "No account found with that email or phone number.")

    # Only the most recently requested code should ever work.
    PasswordResetOTP.objects.filter(user=user, consumed_at__isnull=True).update(consumed_at=timezone.now())
    code = _generate_otp()
    PasswordResetOTP.objects.create(
        user=user,
        code_hash=make_password(code),
        expires_at=timezone.now() + timedelta(minutes=OTP_TTL_MINUTES),
    )

    if not _send_otp_email(user, code) and not settings.DEBUG:
        raise HttpError(502, "We couldn't send your code right now. Please try again shortly.")

    response = {"detail": "Verification code sent."}
    if settings.DEBUG:
        response["debug_otp"] = code
    return response


@router.post("/forgot-password/verify-otp")
def verify_password_reset_otp(request, data: VerifyResetOtpSchema):
    user = _find_user_by_identifier(data.identifier)
    otp = _active_otp_for(user)
    if otp is None or not verify_hashed_value(data.otp, otp.code_hash):
        raise HttpError(400, "Invalid or expired code.")
    return {"detail": "Code verified."}


@router.post("/forgot-password/confirm")
def confirm_password_reset(request, data: ForgotPasswordConfirmSchema):
    user = _find_user_by_identifier(data.identifier)
    otp = _active_otp_for(user)
    if otp is None or not verify_hashed_value(data.otp, otp.code_hash):
        raise HttpError(400, "Invalid or expired code.")

    if user.check_password(data.new_password):
        raise HttpError(400, "Your new password must be different from your current password.")

    missing = _password_rule_errors(data.new_password)
    if missing:
        raise HttpError(400, "Your new password must contain " + ", ".join(missing) + ".")

    user.set_password(data.new_password)
    user.save()
    otp.consumed_at = timezone.now()
    otp.save()
    return {"detail": "Password updated successfully"}


# staff/admin dashboard — every figure here is a real query; anything the
# app has no real data for (deletion history, infra monitoring, per-channel
# consultation breakdown) is either genuinely empty/honest or left out
# entirely rather than fabricated.
@router.get("/staff/dashboard", response=AdminDashboardOutSchema, auth=JWTAuth())
def get_staff_dashboard(request):
    _require_staff(request)

    total_patients = Patient.objects.count()
    total_doctors = Doctor.objects.count()
    total_appointments = Appointment.objects.count()
    deleted_accounts = AccountDeletionLog.objects.count()

    today = timezone.localdate()
    start = today - timedelta(days=13)
    rows = (
        Appointment.objects.filter(schedule_date__gte=start, schedule_date__lte=today)
        .values("schedule_date")
        .annotate(n=Count("id"))
    )
    counts_by_date = {row["schedule_date"]: row["n"] for row in rows}
    appointment_trend = []
    for i in range(14):
        d = start + timedelta(days=i)
        # strftime's "%-d" (no leading zero) is a glibc extension and isn't
        # supported on Windows, so the day number is appended manually.
        appointment_trend.append({"label": f"{d.strftime('%b')} {d.day}", "count": counts_by_date.get(d, 0)})

    specialization_rows = (
        Doctor.objects.exclude(specialization="")
        .values("specialization")
        .annotate(count=Count("id"))
        .order_by("-count")[:8]
    )
    specializations = [{"label": row["specialization"], "count": row["count"]} for row in specialization_rows]

    role_counts = {row["role"]: row["n"] for row in User.objects.values("role").annotate(n=Count("id"))}
    user_overview = {
        "total": sum(role_counts.values()),
        "patients": role_counts.get(User.Role.PATIENT, 0),
        "doctors": role_counts.get(User.Role.DOCTOR, 0),
        "staff": role_counts.get(User.Role.STAFF, 0),
    }

    completed_consultations = Appointment.objects.filter(status=Appointment.Status.COMPLETED).count()

    return {
        "stats": {
            "total_patients": {"value": str(total_patients), "sub": "All registered patients"},
            "total_doctors": {"value": str(total_doctors), "sub": "All registered doctors"},
            "total_appointments": {"value": str(total_appointments), "sub": "All time"},
            "deleted_accounts": {"value": str(deleted_accounts), "sub": "Logged deletions"},
        },
        "appointment_trend": appointment_trend,
        "specializations": specializations,
        "user_overview": user_overview,
        "consultations": {"value": str(completed_consultations), "sub": "Completed sessions"},
    }


# staff profile (self-service) — mirrors update_my_patient_profile below,
# minus the patient-only fields (gender/address/dob), since Staff has no
# extra profile model beyond User itself.
@router.patch("/staff/me/profile", response=UserOutSchema, auth=JWTAuth())
def update_my_staff_profile(request, data: StaffProfileUpdateSchema):
    _require_staff(request)
    user = request.user

    if data.first_name is not None:
        user.first_name = data.first_name
    if data.last_name is not None:
        user.last_name = data.last_name
    if data.phone is not None:
        user.phone = data.phone
    if data.email is not None and data.email.lower() != user.email.lower():
        if User.objects.filter(email__iexact=data.email).exclude(id=user.id).exists():
            raise HttpError(409, "Email already in use")
        user.email = data.email
        user.username = data.email
    user.save()
    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile information", ActivityLog.Status.WARNING)

    return user


# change password (doctor or patient)
@router.post("/me/change-password", auth=JWTAuth())
def change_password(request, data: ChangePasswordSchema):
    user = request.user
    if not user.check_password(data.current_password):
        raise HttpError(400, "Current password is incorrect")
    if user.check_password(data.new_password):
        raise HttpError(400, "Your new password must be different from your current password.")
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
    # Only staff-verified doctors are visible/bookable here — an unverified
    # doctor is limited to profile setup and shouldn't be discoverable or
    # bookable by patients yet.
    qs = Doctor.objects.select_related("user").filter(verification_status=True).order_by("id")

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
    doctor = Doctor.objects.select_related("user").filter(id=id, verification_status=True).first()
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
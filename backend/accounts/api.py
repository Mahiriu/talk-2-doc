import hashlib
import logging
import random
import re
import secrets
import string
import urllib.parse
from collections import Counter
from datetime import timedelta
from functools import partial
import requests
from ninja import Router, File, Form
from ninja.files import UploadedFile
from ninja.pagination import paginate, PageNumberPagination
from ninja.throttling import AnonRateThrottle
from google.auth import exceptions as google_exceptions
from google.oauth2 import id_token as google_id_token
from google.auth.transport import requests as google_requests
from .schemas import (
    PatientRegisterSchema, DoctorRegisterSchema, LicenseScanOutSchema, LoginSchema, TokenOutSchema, DoctorOutSchema,
    LoginOutSchema, LoginVerifySchema, LoginVerifyOutSchema, LoginResendSchema,
    DoctorFilterOptionsSchema,
    PatientProfileOutSchema, PatientProfileUpdateSchema, ChangePasswordSchema, SetPasswordSchema,
    ChangeEmailRequestSchema, ChangeEmailConfirmSchema,
    MyPasswordResetVerifySchema, MyPasswordResetConfirmSchema,
    StaffLoginSchema, StaffProfileUpdateSchema, AdminDashboardOutSchema, UserOutSchema,
    ForgotPasswordRequestSchema, VerifyResetOtpSchema, ForgotPasswordConfirmSchema,
    GoogleAuthSchema, GoogleAuthOutSchema, GoogleLinkSchema,
    ParentalConsentSchema, ParentalConsentOutSchema,
    VerifyEmailSchema, ResendVerificationSchema,
    SuspendUserSchema, DeletionRequestCreateSchema, DeletionRequestCancelSchema,
    DeletionRequestReviewSchema, DeletionRequestOutSchema, OnlineDoctorsOutSchema,
)
from .models import User, Doctor, Patient, AccountDeletionLog, PasswordResetOTP, LoginOTP, TrustedDevice, EmailChangeRequest, ParentalConsent, AccountDeletionRequest, online_cutoff
from .deletion import account_uploads, delete_stored_files
from ninja.errors import HttpError
from core.auth import JWTAuth
from ninja_jwt.tokens import RefreshToken
from django.conf import settings
from django.contrib.auth.hashers import make_password, check_password as verify_hashed_value
from django.core.mail import send_mail
from django.core.signing import TimestampSigner, BadSignature, SignatureExpired
from django.db import IntegrityError, transaction
from django.db.models import Q, Count
from django.utils import timezone
from appointments.models import Appointment
from doctors.models import DoctorLicense
from doctors.image_utils import clean_license_image
from doctors.license_ocr import read_license
from core.models import ActivityLog
from core.services import log_activity
from notifications.models import Notification
from notifications.services import notify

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
    return "".join(secrets.choice(string.digits) for _ in range(OTP_LENGTH))

PASSWORD_RESET_SALT = "talk2doc-password-reset"

def _generate_password_reset_token(user):
    signer = TimestampSigner(salt=PASSWORD_RESET_SALT)
    return signer.sign(f"{user.pk}:{user.email}")

def _verify_password_reset_token(token, user):
    signer = TimestampSigner(salt=PASSWORD_RESET_SALT)
    max_age_seconds = OTP_TTL_MINUTES * 60
    token_str = (token or "").strip()
    try:
        try:
            raw_val = signer.unsign(token_str, max_age=max_age_seconds)
        except BadSignature:
            if " " in token_str:
                raw_val = signer.unsign(token_str.replace(" ", "+"), max_age=max_age_seconds)
            else:
                raise
        user_id_str, email = raw_val.split(":", 1)
        return int(user_id_str) == user.pk and email.lower() == user.email.lower()
    except (BadSignature, SignatureExpired, ValueError):
        return False

def _send_otp_email(user, code, token=None):
    if not token:
        token = _generate_password_reset_token(user)
    safe_email = urllib.parse.quote(user.email)
    safe_token = urllib.parse.quote(token)
    reset_url = f"{settings.FRONTEND_URL}/login?reset_flow=true&token={safe_token}&email={safe_email}"
    name = user.first_name or "there"

    # HTML version displays "Reset Password" and hides the long URL
    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>We received a request to reset your Talk2Doc password for {user.email}.</p>"
        f"<p>Your 6-digit verification code is: <strong>{code}</strong></p>"
        f"<p>To reset your password, click the link below to return to the reset password page:<br>"
        f"<a href=\"{reset_url}\">Reset Password</a></p>"
        f"<p>Then enter the 6-digit code (<strong>{code}</strong>) to set your new password.</p>"
        f"<p>This code and link will expire in {OTP_TTL_MINUTES} minutes. If you didn't request a "
        f"password reset, you can safely ignore this email — your password won't change.</p>"
        f"<p>— Talk2Doc</p>"
    )

    message = (
        f"Hi {name},\n\n"
        f"We received a request to reset your Talk2Doc password for {user.email}.\n\n"
        f"Your 6-digit verification code is: {code}\n\n"
        f"To reset your password, click the link below to return to the reset password page:\n"
        f"{reset_url}\n\n"
        f"Then enter the 6-digit code ({code}) to set your new password.\n\n"
        f"This code and link will expire in {OTP_TTL_MINUTES} minutes. If you didn't request a "
        "password reset, you can safely ignore this email — your password won't change.\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Your Talk2Doc password reset code and link",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            html_message=html_message,
            fail_silently=False,
        )
        return True
    except Exception:
        logger.exception("Failed to send password reset email to user %s", user.id)
        return False

VERIFICATION_SALT = "talk2doc-account-verification"
VERIFICATION_TOKEN_TTL_MINUTES = 10

def _generate_verification_token(user):
    signer = TimestampSigner(salt=VERIFICATION_SALT)
    return signer.sign(f"{user.pk}:{user.email}")

def _send_verification_email(user):
    token = _generate_verification_token(user)
    safe_token = urllib.parse.quote(token)
    verify_url = f"{settings.FRONTEND_URL}/verify-email?token={safe_token}"
    name = user.first_name or "there"

    # HTML version displays "Verify Account" and hides the long URL
    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>Thank you for registering with Talk2Doc!</p>"
        f"<p>Please verify your account by clicking the link below:<br>"
        f"<a href=\"{verify_url}\">Verify Account</a></p>"
        f"<p>This link will expire in {VERIFICATION_TOKEN_TTL_MINUTES} minutes. If you did not create "
        f"an account, you can safely ignore this email.</p>"
        f"<p>— Talk2Doc</p>"
    )

    message = (
        f"Hi {name},\n\n"
        f"Thank you for registering with Talk2Doc!\n\n"
        f"Please verify your account by clicking the link below:\n"
        f"{verify_url}\n\n"
        f"This link will expire in {VERIFICATION_TOKEN_TTL_MINUTES} minutes. If you did not create "
        "an account, you can safely ignore this email.\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Verify your Talk2Doc account",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            html_message=html_message,
            fail_silently=False,
        )
        return True
    except Exception:
        logger.exception("Failed to send verification email to user %s", user.id)
        return False

def _find_user_by_email(email):
    return User.objects.filter(email__iexact=email.strip()).first()

def _active_otp_for(user):
    if user is None:
        return None
    return (
        PasswordResetOTP.objects.filter(user=user, consumed_at__isnull=True, expires_at__gt=timezone.now())
        .order_by("-created_at")
        .first()
    )

# Emailed 6-digit codes (password reset, email change) follow the same limits
# real apps use: one code per minute and five per hour for each account.
CODE_RESEND_SECONDS = 60
CODE_MAX_PER_HOUR = 5

def _check_code_send_limits(codes):
    """`codes` is every code row of one kind for one account."""
    now = timezone.now()
    latest = codes.order_by("-created_at").first()
    if latest is not None:
        wait = CODE_RESEND_SECONDS - int((now - latest.created_at).total_seconds())
        if wait > 0:
            raise HttpError(429, f"Please wait {wait} seconds before requesting another code.")
    if codes.filter(created_at__gte=now - timedelta(hours=1)).count() >= CODE_MAX_PER_HOUR:
        raise HttpError(429, "You've requested too many codes. Please try again in an hour.")

def _check_code(code_row, entered):
    """Raises HttpError(400) unless `entered` matches the pending code. A
    6-digit code can be guessed given enough tries, so each code only gets
    MAX_ATTEMPTS wrong guesses before it is thrown away."""
    if verify_hashed_value((entered or "").strip(), code_row.code_hash):
        return
    code_row.attempts += 1
    if code_row.attempts >= code_row.MAX_ATTEMPTS:
        code_row.consumed_at = timezone.now()
        code_row.save(update_fields=["attempts", "consumed_at"])
        raise HttpError(400, "Too many incorrect attempts. Please request a new code.")
    code_row.save(update_fields=["attempts"])
    raise HttpError(400, "Invalid or expired code.")

def _with_debug_code(response, code):
    # Only surface the code directly when there's no real mail provider behind
    # it (console backend) - once EMAIL_HOST_USER is set, codes only ever go
    # out via the actual email, same as production.
    if settings.DEBUG and settings.EMAIL_BACKEND.endswith("console.EmailBackend"):
        response["debug_otp"] = code
    return response

def _issue_password_reset_code(user):
    _check_code_send_limits(PasswordResetOTP.objects.filter(user=user))
    # Only the most recently requested code should ever work.
    PasswordResetOTP.objects.filter(user=user, consumed_at__isnull=True).update(consumed_at=timezone.now())
    code = _generate_otp()
    PasswordResetOTP.objects.create(
        user=user,
        code_hash=make_password(code),
        expires_at=timezone.now() + timedelta(minutes=OTP_TTL_MINUTES),
    )
    token = _generate_password_reset_token(user)
    if not _send_otp_email(user, code, token) and not settings.DEBUG:
        raise HttpError(502, "We couldn't send your code right now. Please try again shortly.")
    return code

def _check_new_password(user, new_password):
    if user.check_password(new_password):
        raise HttpError(400, "That's your current password. Please choose a new one.")
    missing = _password_rule_errors(new_password)
    if missing:
        raise HttpError(400, "Your new password must contain " + ", ".join(missing) + ".")

def _fresh_tokens(user):
    refresh = RefreshToken.for_user(user)
    return {"access": str(refresh.access_token), "refresh": str(refresh)}

def _save_new_password(user, new_password, details, logout_other_devices):
    """Sets the password, logs it, and emails the user a notice. With
    logout_other_devices, every login token issued before now stops working
    (see core.auth); the caller hands fresh ones to the current device."""
    user.set_password(new_password)
    if logout_other_devices:
        user.sessions_revoked_at = timezone.now()
        details += " and logged out of other devices"
    user.save()
    # Whatever the old password got past the login step no longer counts.
    TrustedDevice.objects.filter(user=user).delete()
    LoginOTP.objects.filter(user=user).delete()
    log_activity(user, ActivityLog.Action.CHANGED_PASSWORD, details)
    _send_password_changed_notice(user)

def _send_password_changed_notice(user):
    name = user.first_name or "there"
    contact_url = f"{settings.FRONTEND_URL}/contact-us"
    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>The password for your Talk2Doc account ({user.email}) was just changed.</p>"
        f"<p>If you made this change, no action is needed.</p>"
        f"<p>If you didn't, please reset your password from the login page and "
        f"<a href=\"{contact_url}\">contact us</a> right away.</p>"
        f"<p>— Talk2Doc</p>"
    )
    message = (
        f"Hi {name},\n\n"
        f"The password for your Talk2Doc account ({user.email}) was just changed.\n\n"
        "If you made this change, no action is needed.\n\n"
        f"If you didn't, please reset your password from the login page and contact us right away:\n{contact_url}\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Your Talk2Doc password was changed",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            html_message=html_message,
            fail_silently=False,
        )
    except Exception:
        logger.exception("Failed to send password changed notice to user %s", user.id)

"""
API Endpoints

GET /doctors/{id}       - search for a doctor
GET /doctors            - list all doctors in row of 10 (paginated)
GET /doctors/online     - which of the given doctor ids (?ids=1,2,3) are online right now

POST /me/heartbeat      - activity status: the caller's app is open (marks them online)
POST /me/offline        - activity status: the session ended by itself (marks them offline)
POST /me/logout         - the caller chose to log out: marks them offline and logs it
POST /me/guide-complete - the caller finished or skipped the User Guide tour

POST /register/patient  - patient registration
POST /register/doctor   - doctor registration
POST /login             - doctor and patient login: emails a code unless the device is trusted
POST /login/verify      - second step of /login and /staff/login: check the code, start the session
POST /login/resend      - email a new login code
POST /google-auth       - Google sign-in/sign-up for patients and doctors (no login code)
POST /me/link-google    - link Google sign-in to the caller's already-authenticated account

POST /forgot-password/request     - request a password-reset code by email
POST /forgot-password/verify-otp  - check a reset code without consuming it
POST /forgot-password/confirm     - verify the reset code and set a new password

POST  /staff/login       - staff/admin login (separate portal, never patients/doctors): always emails a code
GET   /staff/dashboard   - staff/admin dashboard stats
PATCH /staff/me/profile  - staff updates own editable fields

GET   /patients/me/profile             - patient views own profile
PATCH /patients/me/profile             - patient updates own editable fields
POST  /patients/me/profile/photo       - patient uploads/replaces profile picture
POST  /patients/me/parental-consent    - patient (minor) submits guardian consent + ID

POST  /me/change-password         - doctor or patient changes their own password
POST  /me/password-reset/request  - Settings "forgot password": email a code to the caller
POST  /me/password-reset/verify   - check that code without consuming it
POST  /me/password-reset/confirm  - verify the code and set a new password

POST  /me/change-email/request    - send a code to the new email (needs the current password)
POST  /me/change-email/confirm    - check that code and switch the account to the new email

"""

def _require_patient(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can perform this action")
    return request.user.patient_profile


def _require_staff(request):
    if request.user.role != "staff":
        raise HttpError(403, "Only staff can perform this action")

@router.get("/me", response=UserOutSchema, auth=JWTAuth())
def get_my_user(request):
    return request.user

# Activity status. queryset.update() rather than save() on purpose: a ping
# every 45s shouldn't bump the user's updated_at or rewrite the whole row.
@router.post("/me/heartbeat", auth=JWTAuth())
def presence_heartbeat(request):
    User.objects.filter(pk=request.user.pk).update(last_seen_at=timezone.now())
    return {"online": True}

@router.post("/me/offline", auth=JWTAuth())
def presence_offline(request):
    User.objects.filter(pk=request.user.pk).update(last_seen_at=None)
    return {"online": False}

@router.post("/me/logout", auth=JWTAuth())
def log_out(request):
    User.objects.filter(pk=request.user.pk).update(last_seen_at=None)
    log_activity(request.user, ActivityLog.Action.LOGGED_OUT, "Logged out")
    return {"online": False}

@router.post("/me/guide-complete", response=UserOutSchema, auth=JWTAuth())
def complete_user_guide(request):
    user = request.user
    if user.guide_completed_at is None:
        user.guide_completed_at = timezone.now()
        user.save(update_fields=["guide_completed_at"])
    return user

# patient registration
@router.post("/register/patient", response=TokenOutSchema)
def register_patient(
    request,
    data: PatientRegisterSchema = Form(...),
    id_front: UploadedFile | None = File(None),
    id_back: UploadedFile | None = File(None),
):
    if User.objects.filter(email__iexact=data.email).exists():
        raise HttpError(409, "Email already registered")

    if data.date_of_birth > timezone.localdate():
        raise HttpError(400, "Date of birth cannot be in the future.")

    front_file = id_front or getattr(data, "id_front", None)
    back_file = id_back or getattr(data, "id_back", None)

    with transaction.atomic():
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
        Patient.objects.create(
            user=user,
            id_type=data.id_type or "",
            id_front=front_file,
            id_back=back_file,
        )
    _send_verification_email(user)
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }

# Reads a PRC ID before the account exists, so Step 2 of DoctorRegister can
# auto-fill the license fields. Public by necessity, hence the throttle: each
# call is a paid OpenAI request. Nothing is saved here — the photos are
# uploaded again with the actual registration.
@router.post(
    "/register/doctor/scan-license",
    response=LicenseScanOutSchema,
    throttle=[AnonRateThrottle("5/m")],
)
def scan_doctor_license(
    request,
    license_front: UploadedFile = File(...),
    license_back: UploadedFile = File(...),
):
    front = clean_license_image(license_front, "front")
    back = clean_license_image(license_back, "back")
    try:
        return read_license(front.read(), back.read())
    except requests.RequestException:
        logger.exception("License scan failed")
        raise HttpError(502, "We couldn't read your license right now. Please enter the details manually.")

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

    license_num = (data.license_number or data.registration_number or "").strip()
    reg_num = (data.registration_number or data.license_number or "").strip()

    if license_num and (not license_num.isdigit() or len(license_num) > 7):
        raise HttpError(400, "PRC License number must be numbers with a maximum of 7 digits.")
    if reg_num and (not reg_num.isdigit() or len(reg_num) > 7):
        raise HttpError(400, "Registration number must be numbers with a maximum of 7 digits.")
    if DoctorLicense.number_taken_by_another_doctor(license_num):
        raise HttpError(409, "This PRC license number is already registered to another doctor.")

    license_front = clean_license_image(license_front, "front")
    license_back = clean_license_image(license_back, "back")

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
        doctor = Doctor.objects.create(user=user, practice_location=data.practice_location)
        DoctorLicense.objects.create(
            doctor=doctor,
            license_number=license_num,
            registration_number=reg_num,
            license_image=license_front,
            license_image_back=license_back,
            registration_date=data.registration_date,
            valid_from=data.registration_date,
            expiry_date=data.expiry_date,
            issuing_authority="",
        )
        for staff_user in User.objects.filter(role=User.Role.STAFF):
            notify(
                recipient=staff_user,
                notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
                title="Verification Requirements Submitted",
                body=f"Dr. {user.get_full_name()} submitted requirements for verification.",
                link=f"/admin-verifications/{doctor.id}",
                is_urgent=True,
            )
    _send_verification_email(user)
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
    }

LOGIN_FAILED_MESSAGE = "Incorrect email or password. Check both, or use Forgot Password."
GOOGLE_ONLY_LOGIN_MESSAGE = (
    "This account signs in with Google. Use \"Continue with Google\", or set a password with Forgot Password."
)


def _check_login_credentials(email, password):
    """The account for this email and password, or a 401. The email is
    trimmed first: phone keyboards often add a space after an autocompleted
    address, which used to fail as "Invalid Credentials"."""
    user = User.objects.filter(email__iexact=(email or "").strip()).first()
    if user is None:
        # No account's personal log could show this, so it goes to the server
        # log instead (no address recorded) — counted, it shows how often
        # people fail to sign in at all.
        logger.warning("login_failed_unknown_email")
        raise HttpError(401, LOGIN_FAILED_MESSAGE)
    if not user.has_usable_password():
        log_activity(user, ActivityLog.Action.FAILED_LOG_IN, "Password log in tried on a Google account", ActivityLog.Status.FAILED)
        raise HttpError(401, GOOGLE_ONLY_LOGIN_MESSAGE)
    if not user.check_password(password):
        log_activity(user, ActivityLog.Action.FAILED_LOG_IN, "Invalid password attempt", ActivityLog.Status.FAILED)
        raise HttpError(401, LOGIN_FAILED_MESSAGE)
    return user


LOGIN_CHALLENGE_SALT = "talk2doc-login-challenge"
# Longer than one code lasts, so "Resend code" still works after one expires.
LOGIN_CHALLENGE_TTL_MINUTES = 30
LOGIN_ATTEMPT_EXPIRED_MESSAGE = "Your log in attempt has expired. Please log in again."


def _active_login_code(user):
    return (
        LoginOTP.objects.filter(user=user, consumed_at__isnull=True, expires_at__gt=timezone.now())
        .order_by("-created_at")
        .first()
    )


def _send_login_code_email(user, code):
    name = user.first_name or "there"
    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>Your Talk2Doc log in code is: <strong>{code}</strong></p>"
        f"<p>This code will expire in {OTP_TTL_MINUTES} minutes. Never share it with anyone.</p>"
        f"<p>If you didn't try to log in, someone may know your password. "
        f"Please reset it from the log in page right away.</p>"
        f"<p>— Talk2Doc</p>"
    )
    message = (
        f"Hi {name},\n\n"
        f"Your Talk2Doc log in code is: {code}\n\n"
        f"This code will expire in {OTP_TTL_MINUTES} minutes. Never share it with anyone.\n\n"
        "If you didn't try to log in, someone may know your password. "
        "Please reset it from the log in page right away.\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Your Talk2Doc log in code",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            html_message=html_message,
            fail_silently=False,
        )
        return True
    except Exception:
        logger.exception("Failed to send login code to user %s", user.id)
        return False


def _issue_login_code(user):
    codes = LoginOTP.objects.filter(user=user)
    _check_code_send_limits(codes)
    # Only the most recently requested code should ever work.
    codes.filter(consumed_at__isnull=True).update(consumed_at=timezone.now())
    code = _generate_otp()
    row = LoginOTP.objects.create(
        user=user,
        code_hash=make_password(code),
        expires_at=timezone.now() + timedelta(minutes=OTP_TTL_MINUTES),
    )
    if not _send_login_code_email(user, code) and not settings.DEBUG:
        # Otherwise the next try would count this undelivered code as already sent.
        row.delete()
        raise HttpError(502, "We couldn't send your code right now. Please try again shortly.")
    return code


def _start_login_challenge(user):
    """The password was correct; what's left is the emailed code. Pressing Log
    In again right after doesn't send a second email: the first code still works."""
    response = {"otp_required": True, "challenge": TimestampSigner(salt=LOGIN_CHALLENGE_SALT).sign(str(user.pk))}
    latest = _active_login_code(user)
    if latest is not None and (timezone.now() - latest.created_at).total_seconds() < CODE_RESEND_SECONDS:
        return response
    return _with_debug_code(response, _issue_login_code(user))


def _user_from_login_challenge(challenge):
    # Rechecks the account too: it may have been suspended since the password step.
    try:
        user_id = int(TimestampSigner(salt=LOGIN_CHALLENGE_SALT).unsign(
            (challenge or "").strip(), max_age=LOGIN_CHALLENGE_TTL_MINUTES * 60,
        ))
    except (BadSignature, ValueError):
        raise HttpError(400, LOGIN_ATTEMPT_EXPIRED_MESSAGE)
    user = User.objects.filter(pk=user_id, is_active=True).first()
    if user is None:
        raise HttpError(400, LOGIN_ATTEMPT_EXPIRED_MESSAGE)
    if user.is_suspended:
        reason = user.suspension_reason or "Account suspended by administrator."
        raise HttpError(403, f"Your account has been suspended. Reason: {reason}. Please contact support.")
    return user


def _trusted_device_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _is_trusted_device(user, token):
    if not token or user.role == User.Role.STAFF:
        return False
    return TrustedDevice.objects.filter(
        user=user, token_hash=_trusted_device_hash(token), expires_at__gt=timezone.now(),
    ).exists()


def _trust_this_device(user):
    now = timezone.now()
    TrustedDevice.objects.filter(user=user, expires_at__lte=now).delete()
    token = secrets.token_urlsafe(32)
    TrustedDevice.objects.create(
        user=user, token_hash=_trusted_device_hash(token), expires_at=now + TrustedDevice.LIFETIME,
    )
    return token


# login for both doctor and patient
@router.post("/login", response=LoginOutSchema)
def login(request, data: LoginSchema):
    user = _check_login_credentials(data.email, data.password)

    if user.is_suspended:
        reason = user.suspension_reason or "Account suspended by administrator."
        raise HttpError(403, f"Your account has been suspended. Reason: {reason}. Please contact support.")

    if not user.is_verified:
        raise HttpError(403, "Please verify your email address before logging in.")

    # Keeps the staff portal fully separate: a staff account with a correct
    # password still can't land on the patient/doctor dashboard from here.
    if user.role == User.Role.STAFF:
        raise HttpError(403, "Staff accounts must log in from the staff portal")

    if not _is_trusted_device(user, data.trusted_device_token):
        return _start_login_challenge(user)

    log_activity(user, ActivityLog.Action.SUCCESSFUL_LOG_IN, "Logged in from a trusted device")
    return {**_fresh_tokens(user), "user": user}


@router.post("/login/verify", response=LoginVerifyOutSchema)
def verify_login_code(request, data: LoginVerifySchema):
    user = _user_from_login_challenge(data.challenge)
    otp = _active_login_code(user)
    if otp is None:
        raise HttpError(400, "Your code has expired. Please request a new one.")
    try:
        _check_code(otp, data.otp)
    except HttpError:
        log_activity(user, ActivityLog.Action.FAILED_LOG_IN, "Incorrect log in code", ActivityLog.Status.FAILED)
        raise
    otp.delete()

    log_activity(user, ActivityLog.Action.SUCCESSFUL_LOG_IN, "Logged in successfully")
    response = {**_fresh_tokens(user), "user": user}
    # Staff enter a code at every log in, whatever the request asks for.
    if data.trust_device and user.role != User.Role.STAFF:
        response["trusted_device_token"] = _trust_this_device(user)
    return response


@router.post("/login/resend")
def resend_login_code(request, data: LoginResendSchema):
    user = _user_from_login_challenge(data.challenge)
    code = _issue_login_code(user)
    return _with_debug_code({"detail": f"We sent a new code to {user.email}."}, code)


# Checking a credential fetches Google's keys. The library would wait 120 seconds
# for them, as long as the server allows a whole request, so a slow answer used
# to leave the sign-in window spinning for two minutes.
GOOGLE_KEYS_TIMEOUT_SECONDS = 10


def _verify_google_credential(credential):
    """What Google says about this sign-in, or the error to show for it."""
    if not settings.GOOGLE_CLIENT_ID:
        raise HttpError(500, "Google sign-in isn't configured yet.")
    try:
        idinfo = google_id_token.verify_oauth2_token(
            credential,
            partial(google_requests.Request(), timeout=GOOGLE_KEYS_TIMEOUT_SECONDS),
            settings.GOOGLE_CLIENT_ID,
        )
    except google_exceptions.TransportError:
        logger.exception("Couldn't reach Google to check a sign-in")
        raise HttpError(503, "We couldn't reach Google just now. Please try again.")
    except (ValueError, google_exceptions.GoogleAuthError):
        raise HttpError(400, "Invalid Google credential")
    # Google itself hasn't confirmed this address, so it proves nothing here.
    if not idinfo.get("email") or idinfo.get("email_verified") is False:
        raise HttpError(400, "Invalid Google credential")
    return idinfo


# Google sign-in/sign-up. `data.role` ("patient"/"doctor") is only sent by the
# Register pages — the Login page omits it, since it only signs in to an
# account that already exists. Staff accounts never go through Google.
@router.post("/google-auth", response=GoogleAuthOutSchema)
def google_auth(request, data: GoogleAuthSchema):
    idinfo = _verify_google_credential(data.credential)
    email = idinfo.get("email")
    google_id = idinfo.get("sub")

    user = User.objects.filter(email__iexact=email).first()

    if user is not None:
        if user.is_suspended:
            reason = user.suspension_reason or "Account suspended by administrator."
            raise HttpError(403, f"Your account has been suspended. Reason: {reason}. Please contact support.")
        if user.role == User.Role.STAFF:
            raise HttpError(403, "Staff accounts must log in from the staff portal")
        
        updated = False
        if not user.google_id:
            user.google_id = google_id
            user.auth_provider = "google"
            updated = True
            
        given_name = idinfo.get("given_name")
        family_name = idinfo.get("family_name")
        if not given_name and idinfo.get("name"):
            parts = idinfo.get("name").split(maxsplit=1)
            given_name = parts[0]
            family_name = parts[1] if len(parts) > 1 else ""

        if not user.first_name and given_name:
            user.first_name = given_name
            updated = True
        if not user.last_name and family_name:
            user.last_name = family_name
            updated = True
        if not user.profile_picture and idinfo.get("picture"):
            user.profile_picture = idinfo.get("picture")
            updated = True

        # Google has now proven this email belongs to whoever is signing in, so
        # the account counts as verified (the page guards send an unverified one
        # straight back to log in). The password and sessions go with it: they
        # came from a registration nobody proved, which may not have been this
        # person's, and could otherwise still get into the account afterwards.
        # A real owner can set a new password with Forgot Password.
        if not user.is_verified:
            user.is_verified = True
            user.email_verified_at = timezone.now()
            user.sessions_revoked_at = timezone.now()
            user.set_unusable_password()
            updated = True

        if updated:
            user.save(update_fields=[
                "google_id", "auth_provider", "first_name", "last_name", "profile_picture",
                "is_verified", "email_verified_at", "sessions_revoked_at", "password",
            ])

        log_activity(user, ActivityLog.Action.SUCCESSFUL_LOG_IN, "Logged in with Google")
        refresh = RefreshToken.for_user(user)
        return {
            "access": str(refresh.access_token),
            "refresh": str(refresh),
            "user": user,
            "needs_license": False,
        }

    if data.role not in (User.Role.PATIENT, User.Role.DOCTOR):
        raise HttpError(404, "No account found for that Google email. Please sign up first.")

    with transaction.atomic():
        given_name = idinfo.get("given_name")
        family_name = idinfo.get("family_name")
        if not given_name and idinfo.get("name"):
            parts = idinfo.get("name").split(maxsplit=1)
            given_name = parts[0]
            family_name = parts[1] if len(parts) > 1 else ""

        user = User.objects.create_user(
            username=email,
            email=email,
            first_name=given_name or "",
            last_name=family_name or "",
            role=data.role,
            google_id=google_id,
            auth_provider="google",
            is_verified=True,
            profile_picture=idinfo.get("picture", ""),
        )
        needs_license = data.role == User.Role.DOCTOR
        if data.role == User.Role.PATIENT:
            Patient.objects.create(user=user)
        else:
            Doctor.objects.create(user=user)

    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": user,
        "needs_license": needs_license,
    }


# Link Google sign-in to an already-authenticated patient/doctor account (the
# "Quick Log In" button in Settings). Unlike /google-auth, this never logs
# anyone in or creates an account — it only attaches a google_id to the
# caller's own account, and only if the verified Google email matches it, so
# one account can't be linked to someone else's Google identity.
@router.post("/me/link-google", response=UserOutSchema, auth=JWTAuth())
def link_google_account(request, data: GoogleLinkSchema):
    user = request.user
    if user.role == User.Role.STAFF:
        raise HttpError(403, "Staff accounts can't link Google sign-in")

    idinfo = _verify_google_credential(data.credential)
    email = idinfo.get("email")
    if email.lower() != user.email.lower():
        raise HttpError(400, "That Google account's email doesn't match your account email.")

    google_id = idinfo.get("sub")
    if User.objects.exclude(pk=user.pk).filter(google_id=google_id).exists():
        raise HttpError(409, "That Google account is already linked to another user.")

    user.google_id = google_id
    user.auth_provider = "google"
    user.save(update_fields=["google_id", "auth_provider"])
    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Linked Google account")
    return user


# staff/admin login — the mirror image of the guard in login(): a correct
# password for a patient/doctor account is rejected here too.
@router.post("/staff/login", response=LoginOutSchema)
def login_staff(request, data: StaffLoginSchema):
    user = _check_login_credentials(data.email, data.password)

    if user.role != User.Role.STAFF:
        raise HttpError(403, "This portal is for staff accounts only")

    if user.is_suspended:
        reason = user.suspension_reason or "Account suspended by administrator."
        raise HttpError(403, f"Your account has been suspended. Reason: {reason}. Please contact support.")

    return _start_login_challenge(user)


# Forgot Password (unauthenticated) — request a code, verify it, then set a
# new password. Mirrors change_password()'s set_password()/save() pattern
# (accounts/api.py) so a completed reset actually takes effect, unlike the
# previous frontend-only mock that discarded the new password entirely.
# Per-IP cap on top of the per-account limits in _check_code_send_limits(), so
# one person can't send codes to a long list of different emails.
@router.post("/forgot-password/request", throttle=[AnonRateThrottle("10/h")])
def request_password_reset(request, data: ForgotPasswordRequestSchema):
    if data.credential_email and data.email.strip().lower() != data.credential_email.strip().lower():
        raise HttpError(400, f"Email does not match login credential ({data.credential_email}).")

    user = _find_user_by_email(data.email)
    if user is None:
        return {"detail": "If an account with that email exists, a verification code and link have been sent."}

    code = _issue_password_reset_code(user)
    return _with_debug_code({"detail": "Verification code and link sent."}, code)


@router.post("/forgot-password/verify-otp")
def verify_password_reset_otp(request, data: VerifyResetOtpSchema):
    user = _find_user_by_email(data.email)
    if user is None:
        raise HttpError(400, "Invalid or expired code.")
    if data.token and not _verify_password_reset_token(data.token, user):
        raise HttpError(400, "Reset link has expired or is invalid. Please request a new one.")
    otp = _active_otp_for(user)
    if otp is None:
        raise HttpError(400, "Invalid or expired code.")
    _check_code(otp, data.otp)
    return {"detail": "Code verified."}


@router.post("/forgot-password/confirm")
def confirm_password_reset(request, data: ForgotPasswordConfirmSchema):
    user = _find_user_by_email(data.email)
    if user is None:
        raise HttpError(400, "Invalid or expired reset request.")
    if data.token and not _verify_password_reset_token(data.token, user):
        raise HttpError(400, "Reset link has expired or is invalid. Please request a new one.")
    otp = _active_otp_for(user)
    if otp is None:
        raise HttpError(400, "Invalid or expired code.")
    _check_code(otp, data.otp)
    _check_new_password(user, data.new_password)

    # Not logged in here, so no fresh tokens come back even when the other
    # devices are logged out — the user logs in with the new password next.
    _save_new_password(user, data.new_password, "Reset password with an email code", data.logout_other_devices)
    otp.consumed_at = timezone.now()
    otp.save(update_fields=["consumed_at"])
    return {"detail": "Password updated successfully"}


# Email verification (unauthenticated: verifies token sent upon registration)
@router.post("/verify-email")
def verify_email(request, data: VerifyEmailSchema):
    signer = TimestampSigner(salt=VERIFICATION_SALT)
    max_age_seconds = VERIFICATION_TOKEN_TTL_MINUTES * 60

    token_str = (data.token or "").strip()
    try:
        try:
            raw_val = signer.unsign(token_str, max_age=max_age_seconds)
        except BadSignature:
            # When token query params are decoded by browsers, '+' in email addresses may become ' '
            if " " in token_str:
                raw_val = signer.unsign(token_str.replace(" ", "+"), max_age=max_age_seconds)
            else:
                raise
        user_id_str, email = raw_val.split(":", 1)
        user = User.objects.filter(pk=int(user_id_str), email__iexact=email).first()
        if not user:
            raise HttpError(400, "Invalid verification token.")
    except SignatureExpired:
        raise HttpError(400, "Verification link has expired. Please request a new one.")
    except (BadSignature, ValueError):
        raise HttpError(400, "Invalid or broken verification token.")

    if not user.is_verified:
        user.is_verified = True
        user.email_verified_at = timezone.now()
        user.save(update_fields=["is_verified", "email_verified_at"])
        log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Verified email address")

    return {"detail": "Account verified successfully."}


@router.post("/resend-verification")
def resend_verification(request, data: ResendVerificationSchema):
    user = _find_user_by_email(data.email)
    if user is None:
        return {"detail": "If an account with that email exists, a verification link has been sent."}

    if user.is_verified:
        return {"detail": "This account is already verified."}

    _send_verification_email(user)
    return {"detail": "Verification email sent. Please check your inbox."}


# Backs out of a registration whose email was never verified (a mistyped
# address can't be fixed any other way: login needs a verified account, and
# the address stays taken), so the person can correct it and register again.
# Not for a verified account, which goes through account deletion instead.
@router.post("/register/cancel", auth=JWTAuth())
def cancel_registration(request):
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=request.user.pk)
        has_appointments = Appointment.objects.filter(Q(patient__user=user) | Q(doctor__user=user)).exists()
        if (
            user.is_verified
            or user.role not in (User.Role.PATIENT, User.Role.DOCTOR)
            or has_appointments
        ):
            raise HttpError(409, "This registration can no longer be cancelled.")

        uploads = account_uploads(user)
        doctor = getattr(user, "doctor_profile", None)
        if doctor:
            # Staff were told about this doctor; the link would now lead nowhere.
            Notification.objects.filter(
                notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
                link=f"/admin-verifications/{doctor.id}",
            ).delete()
        user_id = user.id
        user.delete()

    delete_stored_files(uploads, user_id)
    logger.info("Registration %s cancelled before email verification", user_id)
    return {"detail": "Registration cancelled."}


# staff/admin dashboard — every figure here is a real query; anything the
# app has no real data for (deletion history, infra monitoring, per-channel
# consultation breakdown) is either genuinely empty/honest or left out
# entirely rather than fabricated.
@router.get("/staff/dashboard", response=AdminDashboardOutSchema, auth=JWTAuth())
def get_staff_dashboard(request):
    _require_staff(request)

    total_patients = Patient.objects.count()
    total_doctors = Doctor.objects.count()
    verified_doctors = Doctor.objects.filter(verification_status=True).count()
    unverified_doctors = total_doctors - verified_doctors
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

    # A doctor can hold several comma-separated specializations, so each one
    # is counted on its own rather than grouping by the combined string.
    specialization_counts = Counter()
    for value in Doctor.objects.exclude(specialization="").values_list("specialization", flat=True):
        specialization_counts.update({part.strip() for part in value.split(",") if part.strip()})
    specializations = [{"label": label, "count": count} for label, count in specialization_counts.most_common(8)]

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
            "total_doctors": {
                "value": str(total_doctors),
                "sub": "All registered doctors",
                "verified": verified_doctors,
                "unverified": unverified_doctors,
            },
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
    user.save()
    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile information", ActivityLog.Status.WARNING)

    return user


@router.get("/staff/patient-ids", auth=JWTAuth())
def list_patient_submitted_ids(request):
    _require_staff(request)
    patients = Patient.objects.select_related("user").prefetch_related("parental_consent").order_by("-user__created_at")
    results = []
    today = timezone.localdate()
    for p in patients:
        u = p.user
        consent = getattr(p, "parental_consent", None)
        consent_front = consent.id_image_front.url if (consent and consent.id_image_front) else None
        consent_back = consent.id_image_back.url if (consent and consent.id_image_back) else None
        patient_front = p.id_front.url if p.id_front else None
        patient_back = p.id_back.url if p.id_back else None
        has_id = bool(patient_front or patient_back or consent_front or consent_back)

        dob = u.date_of_birth
        age = None
        is_minor = False
        if dob:
            age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
            is_minor = age < 18
        elif consent:
            is_minor = True

        results.append({
            "id": p.id,
            "user_id": u.id,
            "patient_name": f"{u.first_name} {u.last_name}".strip() or u.username or "Unnamed Patient",
            "email": u.email,
            "phone": u.phone or "—",
            "date_of_birth": str(dob) if dob else "—",
            "age": age,
            "is_minor": is_minor,
            "is_suspended": u.is_suspended,
            "suspension_reason": u.suspension_reason,
            "is_active": u.is_active,
            "is_deleted": not u.is_active,
            "has_consent": bool(consent and consent.consent_given),
            "id_type": p.id_type or (consent.get_id_type_display() if consent else "—"),
            "id_front": patient_front or consent_front,
            "id_back": patient_back or consent_back,
            "guardian_id_front": consent_front,
            "guardian_id_back": consent_back,
            "has_id": has_id,
            "guardian_name": consent.guardian_name if consent else None,
            "family_role": consent.get_family_role_display() if consent else None,
            "consent_date": consent.created_at.isoformat() if (consent and consent.created_at) else None,
            "registered_on": u.created_at.isoformat() if u.created_at else None,
        })
    return results


# change password (doctor or patient)
@router.post("/me/change-password", auth=JWTAuth())
def change_password(request, data: ChangePasswordSchema):
    user = request.user
    if not user.check_password(data.current_password):
        log_activity(user, ActivityLog.Action.CHANGED_PASSWORD, "Password change failed: incorrect current password", ActivityLog.Status.FAILED)
        raise HttpError(400, "Current password is incorrect")
    _check_new_password(user, data.new_password)

    _save_new_password(user, data.new_password, "Changed password", data.logout_other_devices)
    response = {"detail": "Password updated successfully"}
    if data.logout_other_devices:
        # This device's own tokens were just revoked along with the rest.
        response.update(_fresh_tokens(user))
    return response


# set a first password (doctor or patient who signed up/linked via Google and
# has no password yet) — no current password to verify, unlike change_password
# above, so this only proceeds for accounts that are actually password-less.
@router.post("/me/set-password", auth=JWTAuth())
def set_password(request, data: SetPasswordSchema):
    user = request.user
    if user.has_usable_password():
        raise HttpError(400, "This account already has a password. Use change password instead.")
    missing = _password_rule_errors(data.new_password)
    if missing:
        raise HttpError(400, "Your new password must contain " + ", ".join(missing) + ".")

    _save_new_password(user, data.new_password, "Set a password", logout_other_devices=False)
    return {"detail": "Password set successfully"}


# Forgot password from Settings -> Password: the same code-by-email reset as
# the login page, for a user who is logged in but no longer knows their
# current password. Always uses the caller's own email.
@router.post("/me/password-reset/request", auth=JWTAuth())
def request_my_password_reset(request):
    code = _issue_password_reset_code(request.user)
    return _with_debug_code({"detail": f"We sent a 6-digit code to {request.user.email}."}, code)


@router.post("/me/password-reset/verify", auth=JWTAuth())
def verify_my_password_reset(request, data: MyPasswordResetVerifySchema):
    otp = _active_otp_for(request.user)
    if otp is None:
        raise HttpError(400, "Your code has expired. Please request a new one.")
    _check_code(otp, data.otp)
    return {"detail": "Code verified."}


@router.post("/me/password-reset/confirm", auth=JWTAuth())
def confirm_my_password_reset(request, data: MyPasswordResetConfirmSchema):
    user = request.user
    otp = _active_otp_for(user)
    if otp is None:
        raise HttpError(400, "Your code has expired. Please request a new one.")
    _check_code(otp, data.otp)
    _check_new_password(user, data.new_password)

    _save_new_password(user, data.new_password, "Reset password with an email code", data.logout_other_devices)
    otp.consumed_at = timezone.now()
    otp.save(update_fields=["consumed_at"])
    response = {"detail": "Password updated successfully"}
    if data.logout_other_devices:
        response.update(_fresh_tokens(user))
    return response


def _send_email_change_code(user, new_email, code):
    name = user.first_name or "there"
    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>We received a request to change your Talk2Doc email address to {new_email}.</p>"
        f"<p>Your 6-digit verification code is: <strong>{code}</strong></p>"
        f"<p>Enter this code in Settings to confirm the change. It will expire in {OTP_TTL_MINUTES} "
        f"minutes. If you didn't request this, you can safely ignore this email.</p>"
        f"<p>— Talk2Doc</p>"
    )
    message = (
        f"Hi {name},\n\n"
        f"We received a request to change your Talk2Doc email address to {new_email}.\n\n"
        f"Your 6-digit verification code is: {code}\n\n"
        f"Enter this code in Settings to confirm the change. It will expire in {OTP_TTL_MINUTES} "
        "minutes. If you didn't request this, you can safely ignore this email.\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Confirm your new Talk2Doc email address",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [new_email],
            html_message=html_message,
            fail_silently=False,
        )
        return True
    except Exception:
        logger.exception("Failed to send email change code to user %s", user.id)
        return False


# Sent to the OLD address once a change goes through, so the real owner hears
# about it even if someone else got into their account and changed it.
def _send_email_changed_notice(user, old_email):
    name = user.first_name or "there"
    contact_url = f"{settings.FRONTEND_URL}/contact-us"
    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>The email address on your Talk2Doc account was changed from {old_email} to {user.email}.</p>"
        f"<p>If you made this change, no action is needed.</p>"
        f"<p>If you didn't, please <a href=\"{contact_url}\">contact us</a> right away so we can "
        f"secure your account.</p>"
        f"<p>— Talk2Doc</p>"
    )
    message = (
        f"Hi {name},\n\n"
        f"The email address on your Talk2Doc account was changed from {old_email} to {user.email}.\n\n"
        "If you made this change, no action is needed.\n\n"
        f"If you didn't, please contact us right away so we can secure your account:\n{contact_url}\n\n"
        "— Talk2Doc"
    )
    try:
        send_mail(
            "Your Talk2Doc email address was changed",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [old_email],
            html_message=html_message,
            fail_silently=False,
        )
    except Exception:
        logger.exception("Failed to send email changed notice to user %s", user.id)


# change email (doctor, patient or staff) — two steps, like Forgot Password:
# /request sends a code to the NEW address, /confirm checks it and only then
# switches the account over. A Google-only account has no password to
# re-authenticate with, so it has to set one first (Settings -> Password).
@router.post("/me/change-email/request", auth=JWTAuth())
def request_email_change(request, data: ChangeEmailRequestSchema):
    user = request.user
    if not user.has_usable_password():
        raise HttpError(400, "Your email is managed by Google. Set a password first to change it.")
    if not user.check_password(data.current_password):
        log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Email change failed: incorrect password", ActivityLog.Status.FAILED)
        raise HttpError(400, "Current password is incorrect")

    available_at = user.email_change_available_at
    if available_at:
        when = timezone.localtime(available_at).strftime("%B %d, %Y")
        raise HttpError(429, f"You changed your email recently. You can change it again on {when}.")

    new_email = data.new_email.strip()
    if new_email.lower() == user.email.lower():
        raise HttpError(400, "That's already your email address.")
    if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
        raise HttpError(409, "Email already in use")

    _check_code_send_limits(EmailChangeRequest.objects.filter(user=user))
    # Only the most recently requested code should ever work.
    EmailChangeRequest.objects.filter(user=user, consumed_at__isnull=True).update(consumed_at=timezone.now())
    code = _generate_otp()
    EmailChangeRequest.objects.create(
        user=user,
        new_email=new_email,
        code_hash=make_password(code),
        expires_at=timezone.now() + timedelta(minutes=OTP_TTL_MINUTES),
    )

    if not _send_email_change_code(user, new_email, code) and not settings.DEBUG:
        raise HttpError(502, "We couldn't send your code right now. Please try again shortly.")

    return _with_debug_code({"detail": f"We sent a 6-digit code to {new_email}."}, code)


@router.post("/me/change-email/confirm", response=UserOutSchema, auth=JWTAuth())
def confirm_email_change(request, data: ChangeEmailConfirmSchema):
    user = request.user
    pending = (
        EmailChangeRequest.objects.filter(user=user, consumed_at__isnull=True, expires_at__gt=timezone.now())
        .order_by("-created_at")
        .first()
    )
    if pending is None:
        raise HttpError(400, "Your code has expired. Please request a new one.")

    _check_code(pending, data.otp)

    old_email = user.email
    now = timezone.now()
    user.email = pending.new_email
    # Registration sets username to the email; keep the two in step, but
    # leave alone a username that was never the email (e.g. a staff "admin").
    if user.username.lower() == old_email.lower():
        user.username = pending.new_email
    # The new address was just proven by the code, so it counts as verified.
    user.is_verified = True
    user.email_verified_at = now
    user.email_changed_at = now
    # Google sign-in finds accounts by email, so a linked Google account would
    # stop matching. Unlink it; the user can link a Google account for the new
    # address from Settings.
    unlinked_google = bool(user.google_id)
    if unlinked_google:
        user.google_id = None
        user.auth_provider = "email"

    try:
        with transaction.atomic():
            # Checked again here: the address may have been registered by
            # someone else since the code was sent.
            if User.objects.filter(email__iexact=pending.new_email).exclude(pk=user.pk).exists():
                raise IntegrityError
            user.save(update_fields=[
                "email", "username", "is_verified", "email_verified_at", "email_changed_at",
                "google_id", "auth_provider", "updated_at",
            ])
            pending.consumed_at = now
            pending.save(update_fields=["consumed_at"])
    except IntegrityError:
        raise HttpError(409, "Email already in use")

    details = f"Changed email from {old_email} to {user.email}"
    if unlinked_google:
        details += " (Google sign-in unlinked)"
    log_activity(user, ActivityLog.Action.UPDATED_PROFILE, details, ActivityLog.Status.WARNING)
    _send_email_changed_notice(user, old_email)
    return user


def _bookable_doctors():
    # Only staff-verified, non-suspended doctors with an enabled payout method,
    # configured consultation rate(s), and active schedule slots are visible
    # and bookable by patients, unless Talk2Doc has hidden the listing.
    # accounts/listing.py spells the same rules out for the doctor's own
    # checklist — keep the two in step. distinct() guards against joins
    # duplicating rows.
    return (
        Doctor.objects.select_related("user")
        .prefetch_related("affiliations")
        .filter(
            verification_status=True,
            is_listed=True,
            user__is_suspended=False,
            payout_details__is_enabled=True,
            consultation_rates__isnull=False,
            consultation_rates__rate_amount__isnull=False,
            availability_slots__is_active=True,
        )
        .exclude(
            user__deletion_requests__status__in=[
                AccountDeletionRequest.Status.PENDING,
                AccountDeletionRequest.Status.APPROVED,
            ]
        )
        .distinct()
    )


# doctor listing (all)
@router.get("/doctors", response=list[DoctorOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_doctors(request, search: str = None, specialization: str = None):
    qs = _bookable_doctors().order_by("id")

    if search:
        qs = qs.filter(
            Q(user__first_name__icontains=search) |
            Q(user__last_name__icontains=search) |
            Q(practice_location__icontains=search) |
            Q(specialization__icontains=search) |
            # Any hospital the doctor practices at, not only the primary one.
            Q(affiliations__hospital_name__icontains=search) |
            Q(affiliations__location__icontains=search)
        ).distinct()
    
    if specialization:
        qs = qs.filter(specialization__icontains=specialization)

    return qs

# Distinct specialization / practice-location values across bookable doctors,
# so the patient-facing search dropdowns only offer options that actually
# have a doctor behind them. Both fields are free text, so the raw values are
# returned as-is and the frontend maps them onto its canonical labels (same
# keyword matching it filters the doctor list with). Declared before
# /doctors/{id} so the literal path is never mistaken for an id.
@router.get("/doctors/filter-options", response=DoctorFilterOptionsSchema)
def doctor_filter_options(request):
    specializations = set()
    locations = set()
    # The (specialization, location) pairs are kept together too, so picking
    # one filter can narrow the other to combinations a doctor actually has.
    combinations = set()
    # A doctor counts for every region they have a hospital in, not only
    # their primary one, so each affiliation's location is its own row.
    for doctor in _bookable_doctors().order_by():
        specialization = doctor.specialization.strip()
        doctor_locations = {doctor.practice_location.strip()} | {
            a.location.strip() for a in doctor.affiliations.all()
        }
        doctor_locations.discard("")
        if specialization:
            specializations.add(specialization)
        locations |= doctor_locations
        for practice_location in doctor_locations or {""}:
            if specialization or practice_location:
                combinations.add((specialization, practice_location))
    return {
        "specializations": sorted(specializations),
        "locations": sorted(locations),
        "combinations": [
            {"specialization": specialization, "location": practice_location}
            for specialization, practice_location in sorted(combinations)
        ],
    }


# Lightweight presence lookup so a page already showing doctors can refresh
# just their online dots without refetching every profile, schedule and rate.
# NOTE: must stay registered before "/doctors/{id}" below, which would
# otherwise swallow "online" as an id.
MAX_PRESENCE_IDS = 200

@router.get("/doctors/online", response=OnlineDoctorsOutSchema)
def list_online_doctors(request, ids: str = ""):
    doctor_ids = [int(part) for part in ids.split(",") if part.strip().isdigit()][:MAX_PRESENCE_IDS]
    if not doctor_ids:
        return {"online_ids": []}
    online_ids = Doctor.objects.filter(
        id__in=doctor_ids,
        verification_status=True,
        user__is_suspended=False,
        user__last_seen_at__gte=online_cutoff(),
    ).values_list("id", flat=True)
    return {"online_ids": list(online_ids)}


# The signed-in doctor's own listing: whether patients can find them, and
# what's still missing if not (accounts/listing.py). Before /doctors/{id}.
@router.get("/doctors/me/listing-status", auth=JWTAuth())
def my_listing_status(request):
    if request.user.role != User.Role.DOCTOR:
        raise HttpError(403, "Only doctors have a public listing")
    from .listing import listing_status
    return listing_status(request.user.doctor_profile)


# doctor listing (single)

@router.get("/doctors/{id}", response=DoctorOutSchema)
def get_doctor(request, id: int):
    doctor = _bookable_doctors().filter(id=id).first()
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
        today = timezone.localdate()
        if data.date_of_birth > today:
            raise HttpError(400, "Date of birth cannot be in the future.")
        if user.date_of_birth:
            old_dob = user.date_of_birth
            old_age = today.year - old_dob.year - ((today.month, today.day) < (old_dob.month, old_dob.day))
            new_dob = data.date_of_birth
            new_age = today.year - new_dob.year - ((today.month, today.day) < (new_dob.month, new_dob.day))
            if old_age < 18 and new_age >= 18:
                raise HttpError(400, "Updating birth date from minor to adult status requires administrative review.")
        user.date_of_birth = data.date_of_birth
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


# Parental consent (minor patients) — submitted right after registration, while
# the patient is still briefly authenticated (see register_patient()). Re-submitting
# replaces the existing record rather than erroring, so a failed upload can be retried.
@router.post("/patients/me/parental-consent", response=ParentalConsentOutSchema, auth=JWTAuth())
def submit_parental_consent(
    request,
    data: ParentalConsentSchema = Form(...),
    id_front: UploadedFile = File(...),
    id_back: UploadedFile = File(...),
):
    patient = _require_patient(request)
    if data.family_role not in ParentalConsent.FamilyRole.values:
        raise HttpError(400, "Invalid family role")
    if data.id_type not in ParentalConsent.IdType.values:
        raise HttpError(400, "Invalid ID type")
    if not data.consent_given:
        raise HttpError(400, "Consent is required")

    consent, _ = ParentalConsent.objects.update_or_create(
        patient=patient,
        defaults=dict(
            guardian_name=data.guardian_name.strip(),
            family_role=data.family_role,
            id_type=data.id_type,
            id_image_front=id_front,
            id_image_back=id_back,
            consent_given=True,
        ),
    )
    log_activity(patient.user, ActivityLog.Action.UPDATED_PROFILE, "Submitted parental consent", ActivityLog.Status.WARNING)
    return consent


# ---------------------------------------------------------------------------
# Account Suspension (Staff only)
# ---------------------------------------------------------------------------
@router.post("/staff/users/{user_id}/suspend", auth=JWTAuth())
def suspend_user(request, user_id: int, data: SuspendUserSchema):
    _require_staff(request)
    target = User.objects.filter(id=user_id).first()
    if not target:
        raise HttpError(404, "User not found")
    if target.role == User.Role.STAFF:
        raise HttpError(400, "Cannot suspend staff accounts")

    reason = data.reason.strip() if data.reason else "Violation of terms or suspicious activity."
    target.is_suspended = True
    target.suspension_reason = reason
    target.suspended_at = timezone.now()
    target.save()

    log_activity(
        request.user,
        ActivityLog.Action.SUSPENDED_USER,
        f"Suspended {target.role} account ({target.email}): {reason}",
        ActivityLog.Status.WARNING,
    )
    return {"detail": f"Account for {target.email} has been suspended.", "is_suspended": True, "suspension_reason": reason}


@router.post("/staff/users/{user_id}/unsuspend", auth=JWTAuth())
def unsuspend_user(request, user_id: int):
    _require_staff(request)
    target = User.objects.filter(id=user_id).first()
    if not target:
        raise HttpError(404, "User not found")

    target.is_suspended = False
    target.suspension_reason = ""
    target.suspended_at = None
    target.save()

    log_activity(
        request.user,
        ActivityLog.Action.UNSUSPENDED_USER,
        f"Unsuspended {target.role} account ({target.email})",
        ActivityLog.Status.SUCCESS,
    )
    return {"detail": f"Account for {target.email} has been reactivated.", "is_suspended": False, "suspension_reason": ""}


# ---------------------------------------------------------------------------
# Account Deletion Requests (30-day grace period)
# ---------------------------------------------------------------------------
@router.post("/me/deletion-request", response=DeletionRequestOutSchema, auth=JWTAuth())
def create_deletion_request(request, data: DeletionRequestCreateSchema):
    user = request.user
    if user.role == User.Role.STAFF:
        raise HttpError(400, "Staff accounts cannot request deletion here")

    scheduled_date = timezone.now() + timedelta(days=30)
    req, _ = AccountDeletionRequest.objects.update_or_create(
        user=user,
        status=AccountDeletionRequest.Status.PENDING,
        defaults={
            "request_type": AccountDeletionRequest.RequestType.DELETION,
            "reason": data.reason.strip(),
            "scheduled_deletion_date": scheduled_date,
            "cancellation_reason": "",
            "cancelled_at": None,
        },
    )
    log_activity(
        user,
        ActivityLog.Action.UPDATED_PROFILE,
        f"Requested account deletion (scheduled for {scheduled_date.strftime('%B %d, %Y')})",
        ActivityLog.Status.WARNING,
    )

    user_name = f"{user.first_name} {user.last_name}".strip() or user.username or user.email
    reason_str = data.reason.strip() or "No reason provided"
    admin_users = User.objects.filter(
        Q(role=User.Role.STAFF) | Q(is_staff=True) | Q(is_superuser=True)
    ).distinct()

    for staff_user in admin_users:
        notify(
            recipient=staff_user,
            notification_type=Notification.NotificationType.DELETION_REQUESTED,
            title="Account Deletion Requested",
            body=f"{user.role.capitalize()} {user_name} requested account deletion (scheduled for {scheduled_date.strftime('%B %d, %Y')}). Reason: {reason_str}",
            link="/admin-settings?section=deletion_requests",
            is_urgent=True,
        )
        if staff_user.email:
            _send_admin_deletion_request_email(staff_user, user, data.reason, scheduled_date)

    return req


def _send_admin_deletion_request_email(admin_user, requesting_user, reason, scheduled_date):
    user_name = f"{requesting_user.first_name} {requesting_user.last_name}".strip() or requesting_user.username or requesting_user.email
    admin_name = admin_user.first_name or "Administrator"
    subject = f"[Talk2Doc Alert] Account Deletion Requested by {requesting_user.role.capitalize()} {user_name}"
    scheduled_str = scheduled_date.strftime("%B %d, %Y")
    reason_str = reason.strip() or "No reason provided"

    html_message = (
        f"<p>Hello {admin_name},</p>"
        f"<p>A user has submitted an account deletion request under the Data Privacy Act of 2012 (RA 10173):</p>"
        f"<ul>"
        f"<li><strong>User:</strong> {user_name} ({requesting_user.email})</li>"
        f"<li><strong>Role:</strong> {requesting_user.role.capitalize()}</li>"
        f"<li><strong>Reason:</strong> {reason_str}</li>"
        f"<li><strong>Scheduled Deletion Date:</strong> {scheduled_str} (30-day grace period)</li>"
        f"</ul>"
        f"<p>You can review and manage this request in the <a href=\"{settings.FRONTEND_URL}/admin-settings?section=deletion_requests\">Admin Deletion Requests Panel</a>.</p>"
        f"<p>— Talk2Doc System</p>"
    )

    message = (
        f"Hello {admin_name},\n\n"
        f"A user has submitted an account deletion request under the Data Privacy Act of 2012 (RA 10173):\n\n"
        f"User: {user_name} ({requesting_user.email})\n"
        f"Role: {requesting_user.role.capitalize()}\n"
        f"Reason: {reason_str}\n"
        f"Scheduled Deletion Date: {scheduled_str} (30-day grace period)\n\n"
        f"Review this request at: {settings.FRONTEND_URL}/admin-settings?section=deletion_requests\n\n"
        f"— Talk2Doc System"
    )
    try:
        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [admin_user.email],
            html_message=html_message,
            fail_silently=True,
        )
    except Exception:
        logger.exception("Failed to send admin deletion notification email to %s", admin_user.email)


def _send_user_deletion_rejected_email(user, admin_notes):
    name = user.first_name or "there"
    subject = "[Talk2Doc] Update regarding your Account Deletion Request"
    notes_str = admin_notes.strip() or "No specific rationale was provided."

    html_message = (
        f"<p>Hi {name},</p>"
        f"<p>Your account deletion request has been reviewed by the Talk2Doc administrative team and was <strong>rejected</strong>.</p>"
        f"<p><strong>Administrator Notes:</strong> {notes_str}</p>"
        f"<p>Your account remains active and available for use. If you have questions or need further clarification, you may reach out to our support team.</p>"
        f"<p>— Talk2Doc Team</p>"
    )

    message = (
        f"Hi {name},\n\n"
        f"Your account deletion request has been reviewed by the Talk2Doc administrative team and was rejected.\n\n"
        f"Administrator Notes: {notes_str}\n\n"
        f"Your account remains active and available for use. If you have questions or need further clarification, you may reach out to our support team.\n\n"
        f"— Talk2Doc Team"
    )
    try:
        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            html_message=html_message,
            fail_silently=True,
        )
    except Exception:
        logger.exception("Failed to send deletion rejected email to user %s", user.id)


@router.get("/me/deletion-request", auth=JWTAuth())
def get_my_deletion_request(request):
    user = request.user
    req = user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).first()
    if not req:
        return None
    return {
        "id": req.id,
        "request_type": req.request_type,
        "reason": req.reason,
        "status": req.status,
        "scheduled_deletion_date": req.scheduled_deletion_date.isoformat(),
        "created_at": req.created_at.isoformat(),
    }


@router.post("/me/cancel-deletion", auth=JWTAuth())
def cancel_deletion_request(request, data: DeletionRequestCancelSchema):
    user = request.user
    req = user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).first()
    if not req:
        raise HttpError(404, "No active deletion request found")
    if not data.cancellation_reason.strip():
        raise HttpError(400, "Cancellation reason is required")

    req.status = AccountDeletionRequest.Status.CANCELLED
    req.cancellation_reason = data.cancellation_reason.strip()
    req.cancelled_at = timezone.now()
    req.save()

    log_activity(
        user,
        ActivityLog.Action.CANCELLED_DELETION,
        f"Cancelled account deletion: {data.cancellation_reason.strip()}",
        ActivityLog.Status.SUCCESS,
    )

    user_name = f"{user.first_name} {user.last_name}".strip() or user.username or user.email
    admin_users = User.objects.filter(
        Q(role=User.Role.STAFF) | Q(is_staff=True) | Q(is_superuser=True)
    ).distinct()
    for staff_user in admin_users:
        notify(
            recipient=staff_user,
            notification_type=Notification.NotificationType.DELETION_CANCELLED,
            title="Account Deletion Cancelled",
            body=f"{user.role.capitalize()} {user_name} cancelled their account deletion request. Reason: {data.cancellation_reason.strip() or 'None specified'}",
            link="/admin-settings?section=deletion_requests",
            is_urgent=False,
        )

    return {"detail": "Account deletion request has been cancelled."}


@router.get("/staff/deletion-requests", response=list[DeletionRequestOutSchema], auth=JWTAuth())
def list_deletion_requests(request):
    _require_staff(request)
    return AccountDeletionRequest.objects.select_related("user", "reviewed_by").order_by("-created_at")


@router.post("/staff/deletion-requests/{id}/review", auth=JWTAuth())
def review_deletion_request(request, id: int, data: DeletionRequestReviewSchema):
    _require_staff(request)
    req = AccountDeletionRequest.objects.select_related("user").filter(id=id).first()
    if not req:
        raise HttpError(404, "Deletion request not found")

    if data.decision == "approved":
        req.reviewed_by = request.user
        req.reviewed_at = timezone.now()
        req.admin_notes = data.admin_notes.strip()

        # Account deletion: account remains active for the remaining 30 days unless user cancels
        req.status = AccountDeletionRequest.Status.APPROVED
        req.save()
        log_activity(
            request.user,
            ActivityLog.Action.REVIEWED_DELETION,
            f"Approved deletion request for {req.user.email} (scheduled for {req.scheduled_deletion_date.strftime('%B %d, %Y')})",
            ActivityLog.Status.WARNING,
        )
        notify(
            recipient=req.user,
            notification_type=Notification.NotificationType.DELETION_APPROVED,
            title="Account Deletion Request Approved",
            body=f"Your account deletion request has been approved. Scheduled deletion date: {req.scheduled_deletion_date.strftime('%B %d, %Y')}.",
            link="/settings?section=deletion",
            is_urgent=True,
        )
        return {"detail": f"Account deletion scheduled for {req.scheduled_deletion_date.strftime('%B %d, %Y')}. User remains active during the 30-day period."}
    elif data.decision == "rejected":
        req.status = AccountDeletionRequest.Status.REJECTED
        req.reviewed_by = request.user
        req.reviewed_at = timezone.now()
        req.admin_notes = data.admin_notes.strip()
        req.save()
        log_activity(
            request.user,
            ActivityLog.Action.REVIEWED_DELETION,
            f"Rejected deletion request for {req.user.email}: {data.admin_notes}",
            ActivityLog.Status.SUCCESS,
        )

        # Notify the user that their account deletion request was rejected
        reason_text = f" Reason: {data.admin_notes.strip()}" if data.admin_notes.strip() else ""
        notify(
            recipient=req.user,
            notification_type=Notification.NotificationType.DELETION_REJECTED,
            title="Account Deletion Request Rejected",
            body=f"Your account deletion request has been reviewed and rejected by the administrator.{reason_text}",
            link="/settings?section=deletion",
            is_urgent=True,
        )
        if req.user.email:
            _send_user_deletion_rejected_email(req.user, data.admin_notes)

        return {"detail": "Request marked as rejected and user has been notified."}
    return {"detail": f"Request marked as {req.status}."}

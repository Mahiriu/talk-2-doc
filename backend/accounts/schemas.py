from ninja import Schema
from ninja.files import UploadedFile
from datetime import date, datetime
from pydantic import EmailStr, Field
from django.db.models import Avg

class PatientRegisterSchema(Schema):
    email: EmailStr
    password: str
    first_name: str
    last_name: str
    date_of_birth: date
    phone: str = Field(..., max_length=11, pattern=r"^09\d{9}$")
    id_type: str = "national_id"
    id_front: UploadedFile | None = None
    id_back: UploadedFile | None = None

class DoctorRegisterSchema(Schema):
    email: EmailStr
    password: str
    first_name: str
    last_name: str
    date_of_birth: date
    phone: str = Field(..., max_length=11, pattern=r"^09\d{9}$")
    practice_location: str
    license_number: str = Field("", max_length=7, pattern=r"^\d{0,7}$")
    registration_number: str = Field("", max_length=7, pattern=r"^\d{0,7}$")
    registration_date: date
    expiry_date: date

class LicenseScanOutSchema(Schema):
    is_prc_id: bool
    registration_number: str
    registration_date: str
    expiry_date: str
    first_name: str
    last_name: str
    profession: str

class LoginSchema(Schema):
    email: str
    password: str
    trusted_device_token: str | None = None

class StaffLoginSchema(Schema):
    email: str
    password: str

# Second step of logging in: `challenge` comes from the login response and shows
# the password was already correct, so the browser needn't hold on to it.
class LoginVerifySchema(Schema):
    challenge: str
    otp: str
    trust_device: bool = False

class LoginResendSchema(Schema):
    challenge: str

# No email field: email changes go through /me/change-email, which verifies
# the new address before switching to it.
class StaffProfileUpdateSchema(Schema):
    first_name: str | None = None
    last_name: str | None = None
    phone: str | None = Field(None, max_length=11, pattern=r"^09\d{9}$")

# Staff/admin dashboard
class AdminStatSchema(Schema):
    value: str
    sub: str
    verified: int | None = None
    unverified: int | None = None

class AdminStatsSchema(Schema):
    total_patients: AdminStatSchema
    total_doctors: AdminStatSchema
    total_appointments: AdminStatSchema
    deleted_accounts: AdminStatSchema

class AppointmentTrendPointSchema(Schema):
    label: str
    count: int

class SpecializationCountSchema(Schema):
    label: str
    count: int

class UserOverviewSchema(Schema):
    total: int
    patients: int
    doctors: int
    staff: int

class ConsultationOverviewSchema(Schema):
    value: str
    sub: str

class AdminDashboardOutSchema(Schema):
    stats: AdminStatsSchema
    appointment_trend: list[AppointmentTrendPointSchema]
    specializations: list[SpecializationCountSchema]
    user_overview: UserOverviewSchema
    consultations: ConsultationOverviewSchema

class UserOutSchema(Schema):
    id: int
    email: str
    role: str
    first_name: str
    last_name: str
    is_verified: bool
    phone: str
    date_of_birth: date | None
    gender: str
    address: str
    profile_picture: str | None
    auth_provider: str
    has_password: bool
    # False until the user finishes or skips the User Guide tour once — the
    # frontend auto-opens the guide for these accounts on their dashboard.
    guide_completed: bool
    # Set while the 30-day cooldown after an email change is running — the
    # Settings page shows it and keeps "Change email" disabled until then.
    email_change_available_at: datetime | None = None

    @staticmethod
    def resolve_profile_picture(obj):
        if not obj.profile_picture:
            return None
        val = str(obj.profile_picture)
        if val.startswith("http"):
            return val
        return obj.profile_picture.url

    @staticmethod
    def resolve_has_password(obj):
        return obj.has_usable_password()

    @staticmethod
    def resolve_guide_completed(obj):
        return obj.guide_completed_at is not None

class TokenOutSchema(Schema):
    access: str
    refresh: str
    user: UserOutSchema

# Either the session (a trusted device), or otp_required with the challenge
# to send back with the emailed code.
class LoginOutSchema(Schema):
    access: str | None = None
    refresh: str | None = None
    user: UserOutSchema | None = None
    otp_required: bool = False
    challenge: str | None = None
    debug_otp: str | None = None

class LoginVerifyOutSchema(TokenOutSchema):
    trusted_device_token: str | None = None

class GoogleAuthSchema(Schema):
    credential: str  # Google ID token (JWT) from the frontend's Google Sign-In popup
    role: str | None = None  # "patient" or "doctor" — set by Register pages; omitted on Login

class GoogleAuthOutSchema(TokenOutSchema):
    # True when a brand-new doctor account was just created via Google, so the
    # frontend knows to route them to submit their medical license next.
    needs_license: bool = False

class GoogleLinkSchema(Schema):
    credential: str  # Google ID token (JWT), verified server-side before linking

class PatientProfileOutSchema(Schema):
    id: int
    user_id: int
    first_name: str
    last_name: str
    email: str
    gender: str
    address: str
    phone: str
    date_of_birth: date | None
    profile_picture: str | None
    member_since: date
    id_type: str | None = None
    id_front: str | None = None
    id_back: str | None = None

    @staticmethod
    def resolve_user_id(obj):
        return obj.user_id

    @staticmethod
    def resolve_first_name(obj):
        return obj.user.first_name

    @staticmethod
    def resolve_last_name(obj):
        return obj.user.last_name

    @staticmethod
    def resolve_email(obj):
        return obj.user.email

    @staticmethod
    def resolve_gender(obj):
        return obj.user.gender

    @staticmethod
    def resolve_address(obj):
        return obj.user.address

    @staticmethod
    def resolve_phone(obj):
        return obj.user.phone

    @staticmethod
    def resolve_date_of_birth(obj):
        return obj.user.date_of_birth

    @staticmethod
    def resolve_profile_picture(obj):
        if not obj.user.profile_picture:
            return None
        val = str(obj.user.profile_picture)
        if val.startswith("http"):
            return val
        return obj.user.profile_picture.url

    @staticmethod
    def resolve_member_since(obj):
        return obj.user.created_at.date()

    @staticmethod
    def resolve_id_front(obj):
        if not getattr(obj, "id_front", None):
            return None
        val = str(obj.id_front)
        if val.startswith("http"):
            return val
        return obj.id_front.url

    @staticmethod
    def resolve_id_back(obj):
        if not getattr(obj, "id_back", None):
            return None
        val = str(obj.id_back)
        if val.startswith("http"):
            return val
        return obj.id_back.url

class ChangePasswordSchema(Schema):
    current_password: str
    new_password: str
    logout_other_devices: bool = False

# Set a first password for an account that has none yet (Google-only signup).
# No current_password field on purpose — there's nothing to verify it against.
class SetPasswordSchema(Schema):
    new_password: str

# Change email (authenticated: request a code to the new address -> confirm it)
class ChangeEmailRequestSchema(Schema):
    new_email: EmailStr
    current_password: str

class ChangeEmailConfirmSchema(Schema):
    otp: str

# Forgot Password (unauthenticated: request code -> verify code -> set new password)
class ForgotPasswordRequestSchema(Schema):
    email: EmailStr
    credential_email: str | None = None

class VerifyResetOtpSchema(Schema):
    email: EmailStr
    otp: str
    token: str | None = None

class ForgotPasswordConfirmSchema(Schema):
    email: EmailStr
    otp: str
    new_password: str
    token: str | None = None
    logout_other_devices: bool = False

# Forgot password from Settings -> Password (authenticated: the code always
# goes to the caller's own email, so there's no email field)
class MyPasswordResetVerifySchema(Schema):
    otp: str

class MyPasswordResetConfirmSchema(Schema):
    otp: str
    new_password: str
    logout_other_devices: bool = False

# No email field — see StaffProfileUpdateSchema.
class PatientProfileUpdateSchema(Schema):
    first_name: str | None = None
    last_name: str | None = None
    gender: str | None = Field(None, max_length=10)
    address: str | None = None
    phone: str | None = Field(None, max_length=11, pattern=r"^09\d{9}$")
    date_of_birth: date | None = None

class ParentalConsentSchema(Schema):
    guardian_name: str
    family_role: str
    id_type: str
    consent_given: bool

class ParentalConsentOutSchema(Schema):
    id: int
    guardian_name: str
    family_role: str
    id_type: str
    id_image_front: str | None
    id_image_back: str | None
    consent_given: bool
    created_at: datetime

    @staticmethod
    def resolve_id_image_front(obj):
        return obj.id_image_front.url if obj.id_image_front else None

    @staticmethod
    def resolve_id_image_back(obj):
        return obj.id_image_back.url if obj.id_image_back else None

class DoctorFilterCombinationSchema(Schema):
    specialization: str
    location: str

class DoctorFilterOptionsSchema(Schema):
    specializations: list[str]
    locations: list[str]
    combinations: list[DoctorFilterCombinationSchema]

class DoctorAffiliationOutSchema(Schema):
    id: int
    hospital_name: str
    location: str
    role: str
    is_primary: bool

class DoctorOutSchema(Schema):
    id: int
    first_name: str
    last_name: str
    credentials: str
    specialization: str
    # Languages the doctor consults in, comma-separated.
    languages: str
    work_experience_years: int | None
    bio: str
    education: str
    practice_location: str
    hospital_name: str
    # Every hospital the doctor practices at, primary first.
    affiliations: list[DoctorAffiliationOutSchema]
    profile_picture: str | None
    review_average: float | None
    review_count: int
    verification_status: bool
    is_beta_tester: bool
    is_online: bool

    @staticmethod
    def resolve_is_online(obj):
        return obj.user.is_online

    @staticmethod
    def resolve_affiliations(obj):
        return list(obj.affiliations.all())

    @staticmethod
    def resolve_first_name(obj):
        return obj.user.first_name

    @staticmethod
    def resolve_last_name(obj):
        return obj.user.last_name

    @staticmethod
    def resolve_profile_picture(obj):
        if not obj.user.profile_picture:
            return None
        val = str(obj.user.profile_picture)
        if val.startswith("http"):
            return val
        return obj.user.profile_picture.url

    @staticmethod
    def resolve_review_average(obj):
        avg = obj.reviews_received.aggregate(v=Avg("rating"))["v"]
        return round(avg, 1) if avg is not None else None

    @staticmethod
    def resolve_review_count(obj):
        return obj.reviews_received.count()


class OnlineDoctorsOutSchema(Schema):
    online_ids: list[int]


class VerifyEmailSchema(Schema):
    token: str


class ResendVerificationSchema(Schema):
    email: EmailStr


class SuspendUserSchema(Schema):
    reason: str = ""


class DeletionRequestCreateSchema(Schema):
    request_type: str = "deletion"
    reason: str = ""


class DeletionRequestCancelSchema(Schema):
    cancellation_reason: str


class DeletionRequestReviewSchema(Schema):
    decision: str
    admin_notes: str = ""


class DeletionRequestOutSchema(Schema):
    id: int
    user_id: int
    email: str
    role: str
    full_name: str
    request_type: str
    reason: str
    status: str
    scheduled_deletion_date: datetime
    cancellation_reason: str
    cancelled_at: datetime | None = None
    reviewed_by: str | None = None
    reviewed_at: datetime | None = None
    admin_notes: str
    created_at: datetime

    # Direct aliases for frontend admin table compatibility
    user_name: str = ""
    user_email: str = ""
    user_role: str = ""
    requested_at: datetime | None = None
    scheduled_deletion_at: datetime | None = None
    staff_notes: str = ""

    @staticmethod
    def resolve_email(obj):
        return obj.user.email

    @staticmethod
    def resolve_role(obj):
        return obj.user.role

    @staticmethod
    def resolve_full_name(obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.username or obj.user.email

    @staticmethod
    def resolve_user_name(obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.username or obj.user.email

    @staticmethod
    def resolve_user_email(obj):
        return obj.user.email

    @staticmethod
    def resolve_user_role(obj):
        return obj.user.role

    @staticmethod
    def resolve_requested_at(obj):
        return obj.created_at

    @staticmethod
    def resolve_scheduled_deletion_at(obj):
        return obj.scheduled_deletion_date

    @staticmethod
    def resolve_staff_notes(obj):
        return obj.admin_notes

    @staticmethod
    def resolve_reviewed_by(obj):
        return obj.reviewed_by.get_full_name() if obj.reviewed_by else None



from dateutil.relativedelta import relativedelta
from ninja import Field, Schema
from datetime import date, time, datetime
from decimal import Decimal
from django.db.models import Avg, Count
from django.db.models.functions import Lower, Trim
from .models import DoctorVerificationDocument

# Medical license validity computation:
# - Maximum validity is 3 years from registration date before requiring renewal.
# - Anything beyond 3 years from registration (or past the expiry date) is marked "Expired".
# - When the license is within its last 3 months before expiration (within the 3rd year), it is marked "Expiring".
# - Otherwise, it is marked "Active".
# Mirrors getLicenseStatus() in frontend/src/utils/validators.js so the
# frontend and backend agree. Shared here (rather than living only in api.py)
# so both the review-eligibility check and the staff verification page read
# the same live-computed value instead of a stale DB field.
def _to_date(val):
    if val is None:
        return None
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, str):
        try:
            return date.fromisoformat(val[:10])
        except (ValueError, TypeError):
            return None
    return None

def compute_license_status(license):
    if license is None:
        return None
    reg_val = getattr(license, "registration_date", None)
    exp_val = getattr(license, "expiry_date", None)
    if isinstance(license, dict):
        reg_val = license.get("registration_date")
        exp_val = license.get("expiry_date")

    reg_date = _to_date(reg_val)
    exp_date = _to_date(exp_val)
    if not reg_date or not exp_date:
        return None

    today = date.today()
    three_years_from_reg = reg_date + relativedelta(years=3)
    three_years_minus_3_months = three_years_from_reg - relativedelta(months=3)

    if (
        today >= exp_date
        or exp_date > three_years_from_reg
        or today > three_years_from_reg
        or exp_date <= reg_date
    ):
        return "Expired"

    expiring_threshold = exp_date - relativedelta(months=3)
    if today >= expiring_threshold or today >= three_years_minus_3_months:
        return "Expiring"

    return "Active"


def _resolve_user_profile_picture(user):
    if not user or not user.profile_picture:
        return None
    try:
        val = str(user.profile_picture)
        if val.startswith("http"):
            return val
        if hasattr(user.profile_picture, "url"):
            return user.profile_picture.url
        return val
    except Exception:
        return None


#Doctor License
class DoctorLicenseCreateSchema(Schema):
    license_number: str = Field(..., max_length=7, pattern=r"^\d{1,7}$")
    registration_number: str = Field("", max_length=7, pattern=r"^\d{0,7}$")
    registration_date: date
    valid_from: date
    expiry_date: date
    issuing_authority: str = ""

class DoctorLicenseOutSchema(Schema):
    id: int
    license_number: str
    registration_number: str
    license_image_url: str | None
    license_image_back_url: str | None
    registration_date: date
    valid_from: date
    expiry_date: date
    issuing_authority: str
    verification_status: str
    verification_data: str
    created_at: datetime
    updated_at: datetime

    @staticmethod
    def resolve_license_image_url(obj):
        return obj.license_image.url if obj.license_image else None

    @staticmethod
    def resolve_license_image_back_url(obj):
        return obj.license_image_back.url if obj.license_image_back else None

# Doctor Identity Verification
class IdentityVerificationCreateSchema(Schema):
    # All optional: the real evidence today is the DoctorVerificationDocument
    # uploads, not these legacy URL fields — license_id defaults to the
    # doctor's most recent license when omitted.
    license_id: int | None = None
    submitted_selfie_url: str = ""
    submitted_id_image_url: str = ""

class IdentityVerificationOutSchema(Schema):
    id: int
    doctor_id: int
    license_id: int
    submitted_selfie_url: str
    submitted_id_image_url: str
    face_match_score: Decimal | None
    status: str
    review_notes: str
    requested_requirements: list[str]
    verified_at: datetime | None
    created_at: datetime

class IdentityVerificationReviewSchema(Schema):
    status: str
    review_notes: str = ""
    requested_requirements: list[str] = []
    face_match_score: Decimal | None = None

# Catalog of requirement codes staff can pick from when requesting more info
# (see doctors.requirements) — fetched by both the staff dropdown and the
# doctor's "what you can do" card so labels stay in sync.
class RequirementOptionSchema(Schema):
    code: str
    label: str

# Doctor Verification Documents
class DoctorVerificationDocumentOutSchema(Schema):
    id: int
    document_type: str
    document_type_label: str
    original_filename: str
    file_url: str | None
    uploaded_at: datetime

    @staticmethod
    def resolve_document_type_label(obj):
        return obj.get_document_type_display()

    @staticmethod
    def resolve_file_url(obj):
        return obj.file.url if obj.file else None

# Staff verification review (list + detail) — `obj` is a `Doctor`, not a
# `DoctorIdentityVerification`. This is deliberate: the list must show EVERY
# doctor staff needs to act on, including ones who registered but haven't
# submitted a license/verification yet (there'd be no DoctorIdentityVerification
# row to key off at all otherwise, and they'd never appear). Status/review_notes
# fall back to sensible defaults when no submission exists yet.
def _duplicate_accounts(doctor):
    """Other doctor accounts holding any PRC number this doctor registered —
    usually the same person who signed up twice. Blank numbers don't count."""
    from .models import DoctorLicense
    numbers = [n for n in doctor.licenses.values_list("license_number", flat=True) if (n or "").strip()]
    if not numbers:
        return []
    rows = (
        DoctorLicense.objects.filter(license_number__in=numbers)
        .exclude(doctor=doctor)
        .select_related("doctor__user")
        .order_by("doctor_id", "-created_at")
    )
    seen, out = set(), []
    for r in rows:
        if r.doctor_id in seen:
            continue
        seen.add(r.doctor_id)
        u = r.doctor.user
        out.append({
            "doctor_id": r.doctor_id,
            "name": f"{u.first_name} {u.last_name}".strip(),
            "email": u.email,
            "license_number": r.license_number,
            "is_suspended": u.is_suspended,
            "listed": r.doctor.is_listed,
        })
    return out


class VerificationListItemSchema(Schema):
    id: int
    doctor_id: int
    user_id: int
    doctor_name: str
    profile_picture: str | None
    license_number: str | None
    license_status: str | None = None
    specialization: str
    status: str
    is_suspended: bool = False
    suspension_reason: str = ""
    applied_on: datetime
    # Shown publicly to patients right now (accounts/listing.py).
    listed: bool = False
    # Other doctor accounts that registered the same PRC license number.
    duplicate_accounts: list[dict] = []

    @staticmethod
    def resolve_listed(obj):
        from accounts.listing import listing_status
        return listing_status(obj)["listed"]

    @staticmethod
    def resolve_duplicate_accounts(obj):
        return _duplicate_accounts(obj)

    @staticmethod
    def resolve_doctor_id(obj):
        return obj.id

    @staticmethod
    def resolve_user_id(obj):
        return obj.user_id

    @staticmethod
    def resolve_is_suspended(obj):
        return obj.user.is_suspended

    @staticmethod
    def resolve_suspension_reason(obj):
        return obj.user.suspension_reason

    @staticmethod
    def resolve_doctor_name(obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip()

    @staticmethod
    def resolve_profile_picture(obj):
        return _resolve_user_profile_picture(getattr(obj, "user", None))

    @staticmethod
    def resolve_license_number(obj):
        license = obj.licenses.order_by("-created_at").first()
        return license.license_number if license and license.license_number else None

    @staticmethod
    def resolve_license_status(obj):
        license = obj.licenses.order_by("-created_at").first()
        return compute_license_status(license)

    @staticmethod
    def resolve_status(obj):
        # Prefer the annotated `latest_status` from the list queryset (avoids
        # an extra query per row); fall back to a direct lookup if unset.
        latest_status = getattr(obj, "latest_status", None)
        if latest_status is None:
            latest = obj.identity_verifications.order_by("-created_at").first()
            latest_status = latest.status if latest else None
        return latest_status or "pending"

    @staticmethod
    def resolve_applied_on(obj):
        # "Registered On" in the UI — the doctor's account creation timestamp,
        # not a verification-submission date, so it's populated even with zero
        # submissions. Kept as a full datetime (not `.date()`) so the actual
        # registration time displays accurately instead of the frontend
        # fabricating a fake time-of-day for a date-only value.
        return obj.user.created_at

class VerificationChecklistItemSchema(Schema):
    label: str
    checked: bool

class VerificationDetailOutSchema(Schema):
    id: int
    doctor_id: int
    user_id: int
    doctor_name: str
    profile_picture: str | None
    gender: str
    address: str
    work_experience_years: int | None
    education: str
    specialization: str
    email: str
    license_number: str | None
    issuing_authority: str | None
    registration_date: date | None
    expiry_date: date | None
    license_status: str | None
    license_image_url: str | None
    license_image_back_url: str | None
    documents: list[DoctorVerificationDocumentOutSchema]
    checklist: list[VerificationChecklistItemSchema]
    status: str
    # Public listing: shown to patients? what's missing? hidden by an admin?
    listing: dict = {}
    is_listed: bool = True
    is_beta_tester: bool = True
    duplicate_accounts: list[dict] = []
    is_suspended: bool = False
    suspension_reason: str = ""
    review_notes: str
    requested_requirements: list[str]
    applied_on: datetime

    @staticmethod
    def resolve_listing(obj):
        from accounts.listing import listing_status
        return listing_status(obj)

    @staticmethod
    def resolve_duplicate_accounts(obj):
        return _duplicate_accounts(obj)

    @staticmethod
    def resolve_doctor_id(obj):
        return obj.id

    @staticmethod
    def resolve_user_id(obj):
        return obj.user_id

    @staticmethod
    def resolve_is_suspended(obj):
        return obj.user.is_suspended

    @staticmethod
    def resolve_suspension_reason(obj):
        return obj.user.suspension_reason

    @staticmethod
    def resolve_doctor_name(obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip()

    @staticmethod
    def resolve_profile_picture(obj):
        return _resolve_user_profile_picture(getattr(obj, "user", None))

    @staticmethod
    def resolve_gender(obj):
        return obj.user.gender

    @staticmethod
    def resolve_address(obj):
        return obj.user.address

    @staticmethod
    def resolve_email(obj):
        return obj.user.email

    @staticmethod
    def resolve_license_number(obj):
        license = obj._latest_license
        return license.license_number if license and license.license_number else None

    @staticmethod
    def resolve_issuing_authority(obj):
        license = obj._latest_license
        return license.issuing_authority if license else None

    @staticmethod
    def resolve_registration_date(obj):
        license = obj._latest_license
        return license.registration_date if license else None

    @staticmethod
    def resolve_expiry_date(obj):
        license = obj._latest_license
        return license.expiry_date if license else None

    @staticmethod
    def resolve_license_status(obj):
        # Live-computed from registration/expiry dates (Active/Expiring/Expired),
        # matching what the doctor sees on their own profile — NOT
        # license.verification_status, which is a DB field that's only ever
        # set once at creation (defaults to "pending") and is never updated
        # by the review workflow, so it would show "Pending" forever.
        return compute_license_status(obj._latest_license)

    @staticmethod
    def resolve_license_image_url(obj):
        license = obj._latest_license
        return license.license_image.url if license and license.license_image else None

    @staticmethod
    def resolve_license_image_back_url(obj):
        license = obj._latest_license
        return license.license_image_back.url if license and license.license_image_back else None

    @staticmethod
    def resolve_documents(obj):
        return obj.verification_documents.order_by("document_type")

    @staticmethod
    def resolve_checklist(obj):
        license = obj._latest_license
        uploaded_types = set(obj.verification_documents.values_list("document_type", flat=True))
        status = compute_license_status(license)
        return [
            {"label": "License Number Provided", "checked": bool(license and license.license_number)},
            {"label": "License Document Uploaded", "checked": bool(license and license.license_image)},
            {"label": "License is Valid", "checked": bool(license and status in ("Active", "Expiring"))},
            {"label": "Issuing Authority Verified", "checked": bool(license and license.issuing_authority)},
            {"label": "Valid ID Verified", "checked": bool(set(DoctorVerificationDocument.VALID_ID_TYPES) & uploaded_types)},
        ]

    @staticmethod
    def resolve_status(obj):
        latest = obj._latest_verification
        return latest.status if latest else "pending"

    @staticmethod
    def resolve_review_notes(obj):
        latest = obj._latest_verification
        return latest.review_notes if latest else ""

    @staticmethod
    def resolve_requested_requirements(obj):
        latest = obj._latest_verification
        return latest.requested_requirements if latest else []

    @staticmethod
    def resolve_applied_on(obj):
        # "Applied On" here means when THIS specific verification request was
        # submitted, not when the doctor's account was created — previously
        # this always returned the account's signup date, so a re-submission
        # after a license renewal or a requested fix still showed the
        # original registration date instead of the actual re-submission time.
        latest = obj._latest_verification
        return latest.created_at if latest else obj.user.created_at

# Doctor Availability
class AvailabilityCreateSchema(Schema):
    day_of_week: str
    start_time: time
    end_time: time
    session_length_minutes: int = 30

class AvailabilityOutSchema(Schema):
    id: int
    doctor_id: int
    day_of_week: str
    start_time: time
    end_time: time
    session_length_minutes: int
    is_active: bool

# Consultation Rate
class ConsultationRateCreateSchema(Schema):
    label: str
    duration_minutes: int
    rate_amount: int
    currency: str = "PHP"

class ConsultationRateOutSchema(Schema):
    id: int
    doctor_id: int
    label: str
    duration_minutes: int
    rate_amount: int
    currency: str

# Doctor Profile (self-service)
class VisitReasonItemSchema(Schema):
    reason: str
    count: int

class DoctorAffiliationOutSchema(Schema):
    id: int
    hospital_name: str
    location: str
    role: str
    is_primary: bool

# One hospital in the list a doctor saves. The list is saved as a whole
# (PUT /me/affiliations), so there is no id to send.
class DoctorAffiliationInSchema(Schema):
    hospital_name: str = Field(..., max_length=255)
    location: str = Field(..., max_length=255)
    role: str = Field("", max_length=120)
    is_primary: bool = False

class DoctorProfileOutSchema(Schema):
    id: int
    user_id: int
    first_name: str
    last_name: str
    email: str
    gender: str
    address: str
    specialization: str
    languages: str
    work_experience_years: int | None
    education: str
    license_number: str | None
    practice_location: str
    hospital_name: str
    affiliations: list[DoctorAffiliationOutSchema]
    profile_picture: str | None
    verification_status: bool
    is_beta_tester: bool
    member_since: date
    total_patients: int
    review_average: float | None
    review_count: int
    top_visit_reasons: list[VisitReasonItemSchema]

    @staticmethod
    def resolve_user_id(obj):
        return obj.user_id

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
    def resolve_email(obj):
        return obj.user.email

    @staticmethod
    def resolve_gender(obj):
        return obj.user.gender

    @staticmethod
    def resolve_address(obj):
        return obj.user.address

    @staticmethod
    def resolve_profile_picture(obj):
        return _resolve_user_profile_picture(getattr(obj, "user", None))

    @staticmethod
    def resolve_verification_status(obj):
        return bool(
            obj.verification_status
            or obj.identity_verifications.filter(status="approved").exists()
        )

    @staticmethod
    def resolve_member_since(obj):
        return obj.user.created_at.date()

    @staticmethod
    def resolve_license_number(obj):
        license = obj.licenses.order_by("-created_at").first()
        return license.license_number if license else None

    @staticmethod
    def resolve_total_patients(obj):
        return obj.appointments.values("patient_id").distinct().count()

    @staticmethod
    def resolve_review_average(obj):
        avg = obj.reviews_received.aggregate(v=Avg("rating"))["v"]
        return round(avg, 1) if avg is not None else None

    @staticmethod
    def resolve_review_count(obj):
        return obj.reviews_received.count()

    @staticmethod
    def resolve_top_visit_reasons(obj):
        rows = list(
            obj.appointments.exclude(consultation_type="")
            .annotate(norm=Lower(Trim("consultation_type")))
            .values("norm")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        top, rest = rows[:5], rows[5:]
        result = [{"reason": r["norm"].title(), "count": r["count"]} for r in top]
        others_count = sum(r["count"] for r in rest)
        if others_count:
            result.append({"reason": "Others", "count": others_count})
        return result

class DoctorProfileUpdateSchema(Schema):
    # first_name/last_name are deliberately absent — a doctor's name is fixed
    # at registration and can never be changed afterward (unlike patients).
    # email is absent too: it changes through /accounts/me/change-email,
    # which verifies the new address first.
    gender: str | None = None
    address: str | None = None
    specialization: str | None = Field(None, max_length=500)
    # Comma-separated; every entry must be one of accounts.models.LANGUAGE_CHOICES.
    languages: str | None = Field(None, max_length=300)
    work_experience_years: int | None = None
    education: str | None = None
    license_number: str | None = Field(None, max_length=7, pattern=r"^\d{0,7}$")
    practice_location: str | None = None
    hospital_name: str | None = None

# Doctor Dashboard
class DashboardStatSchema(Schema):
    value: str
    sub: str

class DashboardStatsSchema(Schema):
    today_appointments: DashboardStatSchema
    total_patients: DashboardStatSchema
    avg_consultation: DashboardStatSchema

class WeeklyPatientPointSchema(Schema):
    day: str
    patients: int

class DashboardAppointmentSchema(Schema):
    id: int
    name: str
    reason: str
    time: str
    status: str
    consultation_fee: int | None
    currency: str
    profile_picture: str | None = None

class DoctorDashboardOutSchema(Schema):
    stats: DashboardStatsSchema
    weekly_patients: list[WeeklyPatientPointSchema]
    appointments: list[DashboardAppointmentSchema]
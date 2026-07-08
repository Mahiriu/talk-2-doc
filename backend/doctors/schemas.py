from ninja import Schema
from datetime import date, time, datetime
from decimal import Decimal
from django.db.models import Avg, Count
from django.db.models.functions import Lower, Trim

#Doctor License
class DoctorLicenseCreateSchema(Schema):
    license_number: str
    license_image: str
    registration_date: date
    valid_from: date
    expiry_date: date
    issuing_authority: str

class DoctorLicenseOutSchema(Schema):
    id: int
    license_number: str
    license_image: str
    registration_date: date
    valid_from: date
    expiry_date: date
    issuing_authority: str
    verification_status: str
    verification_data: str
    created_at: datetime
    updated_at: datetime

# Doctor Identity Verification
class IdentityVerificationCreateSchema(Schema):
    license_id: int
    submitted_selfie_url: str
    submitted_id_image_url: str

class IdentityVerificationOutSchema(Schema):
    id: int
    doctor_id: int
    license_id: int
    submitted_selfie_url: str
    submitted_id_image_url: str
    face_match_score: Decimal | None
    status: str
    review_notes: str
    verified_at: datetime | None
    created_at: datetime

class IdentityVerificationReviewSchema(Schema):
    status: str
    review_notes: str = ""
    face_match_score: Decimal | None = None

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

class DoctorProfileOutSchema(Schema):
    id: int
    user_id: int
    first_name: str
    last_name: str
    email: str
    gender: str
    address: str
    specialization: str
    work_experience_years: int | None
    education: str
    license_number: str | None
    profile_picture: str | None
    verification_status: bool
    member_since: date
    total_patients: int
    review_average: float | None
    review_count: int
    top_visit_reasons: list[VisitReasonItemSchema]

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
    def resolve_profile_picture(obj):
        return obj.user.profile_picture.url if obj.user.profile_picture else None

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
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    gender: str | None = None
    address: str | None = None
    specialization: str | None = None
    work_experience_years: int | None = None
    education: str | None = None
    license_number: str | None = None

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

class DoctorDashboardOutSchema(Schema):
    stats: DashboardStatsSchema
    weekly_patients: list[WeeklyPatientPointSchema]
    appointments: list[DashboardAppointmentSchema]
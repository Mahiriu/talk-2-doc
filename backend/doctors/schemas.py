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
    verified_at: datetime | None
    created_at: datetime

class IdentityVerificationReviewSchema(Schema):
    status: str
    review_notes: str = ""
    face_match_score: Decimal | None = None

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

# Staff verification review (list + detail) — resolves everything a reviewer
# needs to see straight from the doctor/license/document records, so the
# frontend never has to stitch raw FK ids together itself.
class VerificationListItemSchema(Schema):
    id: int
    doctor_id: int
    doctor_name: str
    profile_picture: str | None
    license_number: str | None
    specialization: str
    status: str
    applied_on: date

    @staticmethod
    def resolve_doctor_name(obj):
        return f"{obj.doctor.user.first_name} {obj.doctor.user.last_name}".strip()

    @staticmethod
    def resolve_profile_picture(obj):
        return obj.doctor.user.profile_picture.url if obj.doctor.user.profile_picture else None

    @staticmethod
    def resolve_license_number(obj):
        return obj.license.license_number

    @staticmethod
    def resolve_specialization(obj):
        return obj.doctor.specialization

    @staticmethod
    def resolve_applied_on(obj):
        return obj.created_at.date()

class VerificationChecklistItemSchema(Schema):
    label: str
    checked: bool

class VerificationDetailOutSchema(Schema):
    id: int
    doctor_id: int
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
    documents: list[DoctorVerificationDocumentOutSchema]
    checklist: list[VerificationChecklistItemSchema]
    status: str
    review_notes: str
    applied_on: date

    @staticmethod
    def resolve_doctor_name(obj):
        return f"{obj.doctor.user.first_name} {obj.doctor.user.last_name}".strip()

    @staticmethod
    def resolve_profile_picture(obj):
        return obj.doctor.user.profile_picture.url if obj.doctor.user.profile_picture else None

    @staticmethod
    def resolve_gender(obj):
        return obj.doctor.user.gender

    @staticmethod
    def resolve_address(obj):
        return obj.doctor.user.address

    @staticmethod
    def resolve_work_experience_years(obj):
        return obj.doctor.work_experience_years

    @staticmethod
    def resolve_education(obj):
        return obj.doctor.education

    @staticmethod
    def resolve_specialization(obj):
        return obj.doctor.specialization

    @staticmethod
    def resolve_email(obj):
        return obj.doctor.user.email

    @staticmethod
    def resolve_license_number(obj):
        return obj.license.license_number

    @staticmethod
    def resolve_issuing_authority(obj):
        return obj.license.issuing_authority

    @staticmethod
    def resolve_registration_date(obj):
        return obj.license.registration_date

    @staticmethod
    def resolve_expiry_date(obj):
        return obj.license.expiry_date

    @staticmethod
    def resolve_license_status(obj):
        return obj.license.verification_status

    @staticmethod
    def resolve_documents(obj):
        return obj.doctor.verification_documents.order_by("document_type")

    @staticmethod
    def resolve_checklist(obj):
        license = obj.license
        uploaded_types = set(obj.doctor.verification_documents.values_list("document_type", flat=True))
        return [
            {"label": "License Number Provided", "checked": bool(license.license_number)},
            {"label": "License Document Uploaded", "checked": "license_certificate" in uploaded_types},
            {"label": "License is Valid", "checked": license.expiry_date >= date.today()},
            {"label": "Issuing Authority Verified", "checked": bool(license.issuing_authority)},
            {"label": "Other Document Verified", "checked": bool({"license_id", "national_id"} & uploaded_types)},
        ]

    @staticmethod
    def resolve_applied_on(obj):
        return obj.created_at.date()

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
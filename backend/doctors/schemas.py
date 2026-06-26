from ninja import Schema
from datetime import date, time, datetime
from decimal import Decimal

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

class AvailabilityOutSchema(Schema):
    id: int
    doctor_id: int
    day_of_week: str
    start_time: time
    end_time: time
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
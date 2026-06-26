from ninja import Schema
from datetime import date, time, datetime

class AppointmentCreateSchema(Schema):
    doctor_id: int
    consultation_rate_id: int
    consultation_type: str
    schedule_date: date
    schedule_time: time

class AppointmentOutSchema(Schema):
    id: int
    doctor_id: int
    patient_id: int
    consultation_rate_id: int | None
    consultation_type: str
    schedule_date: date
    schedule_time: time
    duration_minutes: int
    consultation_fee: int | None
    currency: str
    status: str
    cancellation_reason: str
    created_at: datetime

class AppointmentStatusUpdateSchema(Schema):
    status: str
    reason: str = ""

class AppointmentStatusHistoryOutSchema(Schema):
    id: int
    appointment_id: int
    changed_by_id: int | None
    old_status: str
    new_status: str
    reason: str
    changed_at: datetime

class ReviewCreateSchema(Schema):
    rating: int
    comment: str = ""

class ReviewOutSchema(Schema):
    id: int
    appointment_id: int
    patient_id: int
    doctor_id: int
    rating: int
    comment: str
    created_at: datetime
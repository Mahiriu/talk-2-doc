from ninja import Schema
from datetime import date, time, datetime

class AppointmentCreateSchema(Schema):
    doctor_id: int
    consultation_type: str
    schedule_date: date
    schedule_time: time
    duration_minutes: int = 30

class AppointmentOutSchema(Schema):
    id: int
    doctor_id: int
    patient_id: int
    consultation_type: str
    schedule_date: date
    schedule_time: time
    duration_minutes: int
    consultation_fee: int | None
    currency: str
    status: str
    cancellation_reason: str
    created_at: datetime
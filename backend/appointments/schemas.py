from ninja import Schema
from datetime import date, time, datetime, timedelta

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
    end_date: date
    end_time: time
    consultation_fee: int | None
    currency: str
    status: str
    cancellation_reason: str
    created_at: datetime
    has_emr: bool

    @staticmethod
    def resolve_has_emr(obj):
        return hasattr(obj, "emr")

    @staticmethod
    def resolve_end_date(obj):
        end_dt = datetime.combine(obj.schedule_date, obj.schedule_time) + timedelta(minutes=obj.duration_minutes)
        return end_dt.date()

    @staticmethod
    def resolve_end_time(obj):
        end_dt = datetime.combine(obj.schedule_date, obj.schedule_time) + timedelta(minutes=obj.duration_minutes)
        return end_dt.time()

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
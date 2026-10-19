from ninja import Schema
from datetime import date, time, datetime, timedelta
from django.utils import timezone


def _age_from_dob(dob):
    if dob is None:
        return None
    today = date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


# How early a doctor/patient may enter the scheduled meet, and how long the
# chat room stays open after the appointment date for post-consult follow-up.
MEET_EARLY_JOIN_MINUTES = 10
ROOM_POST_CONSULT_BUFFER_DAYS = 3


def _is_within_meet_window(obj):
    start = datetime.combine(obj.schedule_date, obj.schedule_time)
    end = start + timedelta(minutes=obj.duration_minutes)
    early = start - timedelta(minutes=MEET_EARLY_JOIN_MINUTES)
    now = timezone.localtime(timezone.now()).replace(tzinfo=None)
    return early <= now <= end


def _is_meet_available(obj):
    # The scheduled window covers the normal join button; once the doctor has
    # actually started the meet it stays available regardless of the window
    # (e.g. they started a few minutes late).
    if obj.status == "in_progress":
        return True
    if obj.status == "confirmed":
        return _is_within_meet_window(obj)
    return False


def _room_expires_at(obj):
    return obj.schedule_date + timedelta(days=ROOM_POST_CONSULT_BUFFER_DAYS)


def _is_room_available(obj):
    if not obj.is_paid:
        return False
    # Room is only accessible once the appointment is accepted by the doctor
    if obj.status not in ("confirmed", "in_progress", "completed"):
        return False
    if obj.status == "completed":
        # Archived rooms stay viewable indefinitely (read-only) instead of
        # expiring 3 days after the appointment like an active room does.
        return True
    return date.today() <= _room_expires_at(obj)


class BookedSlotOutSchema(Schema):
    schedule_time: time
    duration_minutes: int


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
    is_reschedule: bool = False
    reschedule_date: date | None = None
    reschedule_time: time | None = None
    reschedule_reason: str = ""
    cancellation_reason: str
    created_at: datetime
    has_emr: bool
    emr_id: int | None
    has_review: bool
    has_scribe_transcript: bool
    patient_first_name: str
    patient_last_name: str
    patient_age: int | None
    patient_date_of_birth: date | None
    patient_gender: str
    patient_email: str
    patient_phone: str
    patient_profile_picture: str | None
    doctor_profile_picture: str | None
    doctor_name: str | None = None
    doctor_first_name: str | None = None
    doctor_last_name: str | None = None
    doctor_user_id: int
    patient_user_id: int
    # Activity status of each party (see accounts.models.User.is_online).
    doctor_is_online: bool
    patient_is_online: bool
    is_paid: bool
    meeting_started_at: datetime | None
    ai_scribe_consent: str
    doctor_in_call: bool
    patient_in_call: bool
    room_available: bool
    room_expires_at: date
    meet_available: bool
    refund_status: str | None
    refund_requested_at: datetime | None

    @staticmethod
    def resolve_doctor_is_online(obj):
        return obj.doctor.user.is_online

    @staticmethod
    def resolve_patient_is_online(obj):
        return obj.patient.user.is_online

    @staticmethod
    def resolve_refund_status(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.status if refund_request else None

    @staticmethod
    def resolve_refund_requested_at(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.requested_at if refund_request else None

    @staticmethod
    def resolve_doctor_user_id(obj):
        return obj.doctor.user_id

    @staticmethod
    def resolve_patient_user_id(obj):
        return obj.patient.user_id

    @staticmethod
    def resolve_room_available(obj):
        return _is_room_available(obj)

    @staticmethod
    def resolve_room_expires_at(obj):
        return _room_expires_at(obj)

    @staticmethod
    def resolve_meet_available(obj):
        return _is_meet_available(obj)

    @staticmethod
    def resolve_has_emr(obj):
        return hasattr(obj, "emr")

    @staticmethod
    def resolve_has_review(obj):
        return hasattr(obj, "review")

    @staticmethod
    def resolve_has_scribe_transcript(obj):
        transcript = getattr(obj, "scribe_transcript", None)
        return bool(transcript and transcript.transcript_text)

    @staticmethod
    def resolve_emr_id(obj):
        return obj.emr.id if hasattr(obj, "emr") else None

    @staticmethod
    def resolve_patient_date_of_birth(obj):
        return obj.patient.user.date_of_birth

    @staticmethod
    def resolve_patient_gender(obj):
        return obj.patient.user.gender

    @staticmethod
    def resolve_end_date(obj):
        end_dt = datetime.combine(obj.schedule_date, obj.schedule_time) + timedelta(minutes=obj.duration_minutes)
        return end_dt.date()

    @staticmethod
    def resolve_end_time(obj):
        end_dt = datetime.combine(obj.schedule_date, obj.schedule_time) + timedelta(minutes=obj.duration_minutes)
        return end_dt.time()

    @staticmethod
    def resolve_patient_first_name(obj):
        return obj.patient.user.first_name

    @staticmethod
    def resolve_patient_last_name(obj):
        return obj.patient.user.last_name

    @staticmethod
    def resolve_patient_age(obj):
        return _age_from_dob(obj.patient.user.date_of_birth)

    @staticmethod
    def resolve_patient_email(obj):
        return obj.patient.user.email

    @staticmethod
    def resolve_patient_phone(obj):
        return obj.patient.user.phone

    @staticmethod
    def resolve_doctor_name(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            return f"{user.first_name} {user.last_name}".strip() if user else None
        except Exception:
            return None

    @staticmethod
    def resolve_doctor_first_name(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            return user.first_name if user else None
        except Exception:
            return None

    @staticmethod
    def resolve_doctor_last_name(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            return user.last_name if user else None
        except Exception:
            return None

    @staticmethod
    def resolve_doctor_profile_picture(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            if not user or not user.profile_picture:
                return None
            val = str(user.profile_picture)
            if val.startswith("http"):
                return val
            return user.profile_picture.url
        except Exception:
            return None

    @staticmethod
    def resolve_patient_profile_picture(obj):
        try:
            user = getattr(obj.patient, "user", None) if getattr(obj, "patient", None) else None
            if not user or not user.profile_picture:
                return None
            val = str(user.profile_picture)
            if val.startswith("http"):
                return val
            return user.profile_picture.url
        except Exception:
            return None


class AppointmentDetailOutSchema(AppointmentOutSchema):
    clinical_notes: str
    last_consultation: date | None

    @staticmethod
    def resolve_clinical_notes(obj):
        emr = getattr(obj, "emr", None)
        return emr.notes if emr else ""

    @staticmethod
    def resolve_last_consultation(obj):
        from .models import Appointment
        from django.db.models import Q

        prev = (
            Appointment.objects.filter(doctor_id=obj.doctor_id, patient_id=obj.patient_id)
            .exclude(id=obj.id)
            .filter(
                Q(schedule_date__lt=obj.schedule_date)
                | Q(schedule_date=obj.schedule_date, schedule_time__lt=obj.schedule_time)
            )
            .order_by("-schedule_date", "-schedule_time")
            .first()
        )
        return prev.schedule_date if prev else None


class AppointmentStatusUpdateSchema(Schema):
    status: str
    reason: str = ""
    refund_reason: str = ""

class RejectAppointmentSchema(Schema):
    reason: str = "Doctor unavailable at scheduled time"

class RescheduleRequestSchema(Schema):
    schedule_date: date
    schedule_time: time
    reason: str = ""

class RescheduleReviewSchema(Schema):
    decision: str  # "accept" or "reject"
    reason: str = ""

class CancellationRequestSchema(Schema):
    reason: str

class VoidPaymentSchema(Schema):
    notes: str = ""

class ScribeConsentUpdateSchema(Schema):
    consent: str

class CallPresenceUpdateSchema(Schema):
    in_call: bool

class AppointmentPresenceOutSchema(Schema):
    id: int
    doctor_is_online: bool
    patient_is_online: bool

    @staticmethod
    def resolve_doctor_is_online(obj):
        return obj.doctor.user.is_online

    @staticmethod
    def resolve_patient_is_online(obj):
        return obj.patient.user.is_online

class CancellationStatusOutSchema(Schema):
    used: int
    max: int
    remaining: int
    limit_reached: bool
    refreshes_at: date
    window_hours: int  # cancelling is only allowed this long after booking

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
    display_mode: str = "anonymous"

class ReviewOutSchema(Schema):
    id: int
    appointment_id: int
    patient_id: int | None = None
    doctor_id: int
    patient_name: str
    patient_profile_picture: str | None = None
    rating: int
    comment: str
    display_mode: str = "anonymous"
    created_at: datetime

    @staticmethod
    def resolve_patient_id(obj):
        return None

    @staticmethod
    def resolve_patient_name(obj):
        mode = getattr(obj, "display_mode", "anonymous")
        user = getattr(getattr(obj, "patient", None), "user", None)
        if not user:
            return "Anonymous"

        if mode == "initials":
            first = (user.first_name or "").strip()
            last = (user.last_name or "").strip()
            initials = []
            if first:
                initials.append(f"{first[0].upper()}.")
            if last:
                initials.append(f"{last[0].upper()}.")
            return " ".join(initials) if initials else "Anonymous"

        return "Anonymous"

    @staticmethod
    def resolve_patient_profile_picture(obj):
        return None
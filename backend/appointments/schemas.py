from core.text import mask_phone, title_case_name
from ninja import Field, Schema
from datetime import date, time, datetime, timedelta
from decimal import Decimal
from django.utils import timezone
from medical_records.schemas import PatientHealthHistoryInSchema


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
    from payments.policy import doctor_late_limit

    start = datetime.combine(obj.schedule_date, obj.schedule_time)
    # A doctor held up by another consultation can still start late (the
    # no-show rule in scheduling.py decides when it's too late).
    end = start + max(timedelta(minutes=obj.duration_minutes), doctor_late_limit())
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
    # True: not booked yet, another patient is paying for it right now (it
    # frees up if they don't finish). False: a real booking.
    held: bool = False


class AppointmentCreateSchema(Schema):
    doctor_id: int
    consultation_rate_id: int
    consultation_type: str
    schedule_date: date
    schedule_time: time
    # Patient details from the booking form. Saved to the patient's profile
    # and health history only once the booking is paid (booking_holds.py).
    date_of_birth: date | None = None
    gender: str | None = Field(None, max_length=10)
    health_history: PatientHealthHistoryInSchema | None = None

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
    # "scheduled" (booked a time) or "on_demand" (joined a Consult now queue).
    kind: str = "scheduled"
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
    doctor_is_beta_tester: bool = False
    doctor_user_id: int
    patient_user_id: int
    # Activity status of each party (see accounts.models.User.is_online).
    doctor_is_online: bool
    patient_is_online: bool
    is_paid: bool
    paid_at: datetime | None = None
    # Accepted booking requests (awaiting_payment): pay by this or it's cancelled.
    payment_due_at: datetime | None = None
    meeting_started_at: datetime | None
    ai_scribe_consent: str
    doctor_in_call: bool
    patient_in_call: bool
    room_available: bool
    room_expires_at: date
    meet_available: bool
    cancelled_by: str = ""
    reschedule_requested_by: str = ""
    meeting_ended_at: datetime | None = None
    doctor_joined_at: datetime | None = None
    patient_joined_at: datetime | None = None
    # When the doctor may mark a patient who never joined as a no-show.
    patient_no_show_available_at: datetime | None = None
    # Until when the patient can ask for a review of a no-show/completed session.
    refund_review_available_until: datetime | None = None
    # The review decision ("pending"/"approved"/"rejected")...
    refund_status: str | None
    refund_requested_at: datetime | None
    # ...and where the money is ("awaiting_claim", "refunded", "failed", ...).
    refund_disbursement_status: str | None = None
    refund_reason_code: str | None = None
    refund_amount: Decimal | None = None
    refund_claim_link: str | None = None
    refund_claim_expires_at: datetime | None = None
    refund_processed_at: datetime | None = None
    refund_number: str | None = None
    refund_is_automatic: bool | None = None

    @staticmethod
    def resolve_patient_no_show_available_at(obj):
        from .services import patient_no_show_available_at
        if obj.status not in ("confirmed", "in_progress"):
            return None
        return patient_no_show_available_at(obj)

    @staticmethod
    def resolve_refund_review_available_until(obj):
        from payments.policy import earning_release_delay
        if obj.status not in ("completed", "patient_no_show") or getattr(obj, "refund_request", None):
            return None
        ended = obj.meeting_ended_at or obj.updated_at
        deadline = ended + earning_release_delay()
        return deadline if timezone.now() <= deadline else None

    @staticmethod
    def resolve_refund_disbursement_status(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.disbursement_status if refund_request else None

    @staticmethod
    def resolve_refund_reason_code(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.reason_code if refund_request else None

    @staticmethod
    def resolve_refund_amount(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.amount if refund_request else None

    @staticmethod
    def resolve_refund_claim_link(obj):
        refund_request = getattr(obj, "refund_request", None)
        if not refund_request or refund_request.disbursement_status != "awaiting_claim":
            return None
        return refund_request.claim_link or None

    @staticmethod
    def resolve_refund_claim_expires_at(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.claim_expires_at if refund_request else None

    @staticmethod
    def resolve_refund_processed_at(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.processed_at if refund_request else None

    @staticmethod
    def resolve_refund_number(obj):
        refund_request = getattr(obj, "refund_request", None)
        return (refund_request.refund_number or None) if refund_request else None

    @staticmethod
    def resolve_refund_is_automatic(obj):
        refund_request = getattr(obj, "refund_request", None)
        return refund_request.is_automatic if refund_request else None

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
        return title_case_name(obj.patient.user.first_name)

    @staticmethod
    def resolve_patient_last_name(obj):
        return title_case_name(obj.patient.user.last_name)

    @staticmethod
    def resolve_patient_age(obj):
        return _age_from_dob(obj.patient.user.date_of_birth)

    @staticmethod
    def resolve_patient_email(obj):
        return obj.patient.user.email

    @staticmethod
    def resolve_patient_phone(obj):
        # Masked: the room and chat show it only as a hint ("09•••••3210").
        # Consultations happen in the app, so the full number is never
        # needed there, and it never leaves the server this way.
        return mask_phone(obj.patient.user.phone)

    @staticmethod
    def resolve_doctor_name(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            return title_case_name(f"{user.first_name} {user.last_name}") if user else None
        except Exception:
            return None

    @staticmethod
    def resolve_doctor_first_name(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            return title_case_name(user.first_name) if user else None
        except Exception:
            return None

    @staticmethod
    def resolve_doctor_last_name(obj):
        try:
            user = getattr(obj.doctor, "user", None) if getattr(obj, "doctor", None) else None
            return title_case_name(user.last_name) if user else None
        except Exception:
            return None

    @staticmethod
    def resolve_doctor_is_beta_tester(obj):
        doctor = getattr(obj, "doctor", None)
        return bool(doctor and doctor.is_beta_tester)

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
    # The doctor's next booked session after this one on the same day, so the
    # room can warn them before running over into it.
    next_appointment_start: datetime | None = None
    overrun_warning_minutes: int = 5
    # The health history sent with a booking request, so the doctor can read
    # it before accepting. It's saved to the patient's records only once the
    # booking is paid (booking_holds.py); after that it's in their records.
    request_health_history: PatientHealthHistoryInSchema | None = None

    @staticmethod
    def resolve_request_health_history(obj):
        if obj.is_paid:
            return None
        history = (obj.booking_intake or {}).get("health_history")
        return PatientHealthHistoryInSchema(**history) if history else None

    @staticmethod
    def resolve_next_appointment_start(obj):
        from .models import Appointment
        from .services import appointment_end, appointment_start
        end = appointment_end(obj)
        upcoming = Appointment.objects.filter(
            doctor_id=obj.doctor_id,
            schedule_date__in=[obj.schedule_date, end.date()],
            status__in=[
                Appointment.Status.CONFIRMED,
                Appointment.Status.PENDING_CONFIRMATION,
                Appointment.Status.AWAITING_PAYMENT,
                Appointment.Status.CANCELLATION_REQUESTED,
            ],
        ).exclude(id=obj.id)
        starts = sorted(
            s for s in (appointment_start(a) for a in upcoming)
            if s >= appointment_start(obj) and s.date() == end.date()
        )
        return starts[0] if starts else None

    @staticmethod
    def resolve_overrun_warning_minutes(obj):
        from payments.policy import setting
        return setting("OVERRUN_WARNING_MINUTES", 5)

    @staticmethod
    def resolve_clinical_notes(obj):
        from core.encryption import decrypt_value
        emr = getattr(obj, "emr", None)
        return decrypt_value(emr.notes) if emr else ""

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
    # Past the 24-hour window a patient can still cancel as an emergency; the
    # refund then goes to an admin for review instead of being automatic.
    emergency: bool = False

class RescheduleResponseSchema(Schema):
    decision: str  # "accept" or "reject" (the doctor's proposed time)
    reason: str = ""

class RefundReviewRequestSchema(Schema):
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
from datetime import datetime, timedelta, time, date
from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.db.models import Q, Case, When, Value, IntegerField
from django.utils import timezone
from accounts.models import AccountDeletionRequest, Doctor, User
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from payments.models import Payment, RefundRequest
from payments.services import create_refund_request
from telehealth.services import delete_room_for_appointment, delete_scribe_for_appointment
from .models import Appointment, AppointmentStatusHistory, Review
from .services import (
    expire_stale_pending_payment,
    expire_stale_pending_confirmation,
    get_patient_cancellation_status,
    patient_cancellation_window_open,
    PATIENT_CANCELLATION_WINDOW_HOURS,
)
from .schemas import (
    AppointmentCreateSchema, AppointmentOutSchema, AppointmentDetailOutSchema, AppointmentStatusUpdateSchema,
    AppointmentStatusHistoryOutSchema, BookedSlotOutSchema, CallPresenceUpdateSchema, CancellationStatusOutSchema,
    ReviewCreateSchema, ReviewOutSchema, ScribeConsentUpdateSchema, _is_meet_available,
    RejectAppointmentSchema, RescheduleRequestSchema, RescheduleReviewSchema, CancellationRequestSchema, VoidPaymentSchema,
    AppointmentPresenceOutSchema,
)

"""
API Endpoints

POST   /                          - patient books an appointment
GET    /slots/                     - booked time slots for a doctor on a date (for the booking calendar)
GET    /                          - list my appointments (doctor or patient)
GET    /presence                  - activity status of both parties for the given appointment ids (?ids=1,2,3)
GET    /{id}                      - view one appointment
POST   /{id}/accept               - doctor accepts initial booking (pending_confirmation -> confirmed)
POST   /{id}/reject               - doctor rejects initial booking (pending_confirmation -> auto-refund -> canceled_refunded)
POST   /{id}/reschedule-request   - patient requests reschedule (confirmed -> pending_confirmation, is_reschedule=True)
POST   /{id}/reschedule-review    - doctor accepts or declines reschedule
POST   /{id}/request-cancellation - patient requests cancellation (confirmed -> cancellation_requested)
POST   /{id}/void-payment         - doctor approves cancellation & voids payment (cancellation_requested -> canceled_refunded)
POST   /{id}/decline-cancellation - doctor declines cancellation (cancellation_requested -> confirmed)
PATCH  /{id}/status                - legacy/admin status update
PATCH  /{id}/start-meet            - doctor starts the scheduled meet (confirmed -> in_progress)
PATCH  /{id}/end-meet               - doctor ends the meet (in_progress -> completed)
PATCH  /{id}/scribe-consent         - patient grants/denies AI Scribe permission for this consultation
PATCH  /{id}/call-presence          - caller reports whether their own call view is currently open
GET    /{id}/status-history        - view status change history for an appointment
POST   /{id}/review                - patient leaves a review for a completed appointment
GET    /doctors/{doctor_id}/reviews - public: list a doctor's reviews (paginated, optional ?rating= filter)

"""

router = Router(auth=JWTAuth())

# Which statuses an appointment can legally move to, from its current status.
ALLOWED_TRANSITIONS = {
    Appointment.Status.PENDING_PAYMENT: {Appointment.Status.CANCELLED},
    Appointment.Status.PENDING: {Appointment.Status.CONFIRMED, Appointment.Status.IN_PROGRESS, Appointment.Status.CANCELLED, Appointment.Status.CANCELED_REFUNDED},
    Appointment.Status.PENDING_CONFIRMATION: {Appointment.Status.CONFIRMED, Appointment.Status.CANCELED_REFUNDED, Appointment.Status.CANCELLED},
    Appointment.Status.CONFIRMED: {Appointment.Status.CANCELLATION_REQUESTED, Appointment.Status.PENDING_CONFIRMATION, Appointment.Status.IN_PROGRESS, Appointment.Status.COMPLETED, Appointment.Status.CANCELLED},
    Appointment.Status.CANCELLATION_REQUESTED: {Appointment.Status.CANCELED_REFUNDED, Appointment.Status.CONFIRMED, Appointment.Status.CANCELLED},
    Appointment.Status.IN_PROGRESS: {Appointment.Status.COMPLETED, Appointment.Status.CANCELLED},
    Appointment.Status.CANCELLED: set(),
    Appointment.Status.CANCELED_REFUNDED: set(),
    Appointment.Status.COMPLETED: set(),
}

PATIENT_ALLOWED_NEW_STATUSES = {Appointment.Status.CANCELLED, Appointment.Status.CANCELLATION_REQUESTED}

def _compute_schedule_end(schedule_date, schedule_time, duration_minutes):
    """Returns (end_date, end_time), allowing the appointment to roll into the next day."""
    start_dt = datetime.combine(schedule_date, schedule_time)
    end_dt = start_dt + timedelta(minutes=duration_minutes)
    return end_dt.date(), end_dt.time()


def _is_doctor_available(doctor, schedule_date, schedule_time, end_date, end_time):
    if end_date == schedule_date:
        day_name = schedule_date.strftime("%A").lower()
        return doctor.availability_slots.filter(
            day_of_week=day_name, is_active=True,
            start_time__lte=schedule_time, end_time__gte=end_time,
        ).exists()

    # Crosses midnight: the doctor needs a slot running to the end of the start
    # day, AND a slot starting at the very beginning of the next day.
    start_day_name = schedule_date.strftime("%A").lower()
    end_day_name = end_date.strftime("%A").lower()

    covers_until_midnight = doctor.availability_slots.filter(
        day_of_week=start_day_name, is_active=True,
        start_time__lte=schedule_time, end_time__gte=time(23, 59),
    ).exists()
    covers_from_midnight = doctor.availability_slots.filter(
        day_of_week=end_day_name, is_active=True,
        start_time__lte=time(0, 0), end_time__gte=end_time,
    ).exists()
    return covers_until_midnight and covers_from_midnight


def _has_conflict(doctor, schedule_date, schedule_time, end_date, end_time, exclude_appointment_id=None):
    """Checks real overlap using full datetimes, so midnight rollover can't cause a false negative."""
    expire_stale_pending_payment(doctor)
    expire_stale_pending_confirmation(doctor)

    new_start = datetime.combine(schedule_date, schedule_time)
    new_end = datetime.combine(end_date, end_time)

    # An existing appointment up to a day before/after could still spill into this window.
    nearby_dates = [schedule_date - timedelta(days=1), schedule_date, schedule_date + timedelta(days=1)]
    candidates = Appointment.objects.filter(
        doctor=doctor,
        status__in=[
            Appointment.Status.PENDING_PAYMENT,
            Appointment.Status.PENDING,
            Appointment.Status.PENDING_CONFIRMATION,
            Appointment.Status.CONFIRMED,
            Appointment.Status.CANCELLATION_REQUESTED,
            Appointment.Status.IN_PROGRESS,
        ],
    )
    if exclude_appointment_id:
        candidates = candidates.exclude(id=exclude_appointment_id)

    for appt in candidates:
        if appt.schedule_date in nearby_dates:
            existing_start = datetime.combine(appt.schedule_date, appt.schedule_time)
            existing_end = existing_start + timedelta(minutes=appt.duration_minutes)
            if new_start < existing_end and existing_start < new_end:
                return True
        if appt.is_reschedule and appt.reschedule_date in nearby_dates and appt.reschedule_time:
            resched_start = datetime.combine(appt.reschedule_date, appt.reschedule_time)
            resched_end = resched_start + timedelta(minutes=appt.duration_minutes)
            if new_start < resched_end and resched_start < new_end:
                return True
    return False

@router.post("/", response=AppointmentOutSchema)
def create_appointment(request, data: AppointmentCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can book appointments")

    has_scheduled_deletion = request.user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()
    if has_scheduled_deletion:
        raise HttpError(
            403,
            "You cannot book consultations while your account deletion is scheduled. "
            "Please cancel your account deletion request in Settings to book an appointment."
        )

    patient = getattr(request.user, "patient_profile", None)
    if patient:
        dob = request.user.date_of_birth
        if not dob:
            raise HttpError(400, "Please update your date of birth in your profile before booking an appointment.")
        today = timezone.localdate()
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        is_minor = age < 18
        consent = getattr(patient, "parental_consent", None)
        if is_minor and (consent is None or not consent.consent_given):
            raise HttpError(403, "Parental or legal guardian consent is required before booking consultations for minor patients.")

    doctor = Doctor.objects.filter(id=data.doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")

    doctor_has_scheduled_deletion = doctor.user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()
    if doctor_has_scheduled_deletion:
        raise HttpError(400, "This doctor is not available for booking as their account is scheduled for deletion")

    if not doctor.verification_status:
        # Belt-and-suspenders: the patient listing already excludes unverified
        # doctors, but a stale/shared link could still point at a doctor_id
        # directly.
        raise HttpError(400, "This doctor is not yet available for booking")

    if not doctor.payout_details.filter(is_enabled=True).exists():
        # Same belt-and-suspenders reasoning as above: the listing already
        # hides doctors with no enabled payout method, but a stale link
        # could still point straight at this doctor_id.
        raise HttpError(400, "This doctor hasn't set up a payment method yet")

    rate = doctor.consultation_rates.filter(id=data.consultation_rate_id).first()
    if rate is None:
        raise HttpError(404, "Consultation rate not found for this doctor")

    day_name = data.schedule_date.strftime("%A").lower()
    avail_slot = doctor.availability_slots.filter(
        day_of_week=day_name, is_active=True,
        start_time__lte=data.schedule_time, end_time__gt=data.schedule_time,
    ).first()
    duration = avail_slot.session_length_minutes if (avail_slot and avail_slot.session_length_minutes) else rate.duration_minutes
    end_date, end_time = _compute_schedule_end(data.schedule_date, data.schedule_time, duration)

    if not _is_doctor_available(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(400, "Doctor is not available at the selected date/time")

    if _has_conflict(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(409, "This time slot is already booked")

    appointment = Appointment.objects.create(
        doctor=doctor,
        patient=request.user.patient_profile,
        consultation_rate=rate,
        consultation_type=data.consultation_type,
        schedule_date=data.schedule_date,
        schedule_time=data.schedule_time,
        duration_minutes=duration,
        consultation_fee=rate.rate_amount,
        currency=rate.currency,
        # Booking creates an UNPAID appointment; the patient pays next, and the
        # PayMongo webhook is what flips it to confirmed + is_paid=True.
        status=Appointment.Status.PENDING_PAYMENT,
    )

    doctor_label = f"Dr. {doctor.user.first_name} {doctor.user.last_name}".strip()
    log_activity(request.user, ActivityLog.Action.BOOKED_APPOINTMENT, f"Appointment with {doctor_label}")

    return appointment


@router.get("/slots/", response=list[BookedSlotOutSchema])
def list_booked_slots(request, doctor: int, date: date):
    doctor_obj = Doctor.objects.filter(id=doctor).first()
    if doctor_obj is None:
        raise HttpError(404, "Doctor not found")

    expire_stale_pending_payment(doctor_obj)
    expire_stale_pending_confirmation(doctor_obj)

    active_statuses = [
        Appointment.Status.PENDING_PAYMENT,
        Appointment.Status.PENDING,
        Appointment.Status.PENDING_CONFIRMATION,
        Appointment.Status.CONFIRMED,
        Appointment.Status.CANCELLATION_REQUESTED,
        Appointment.Status.IN_PROGRESS,
    ]
    regular = Appointment.objects.filter(
        doctor=doctor_obj,
        schedule_date=date,
        status__in=active_statuses,
    )
    rescheduled = Appointment.objects.filter(
        doctor=doctor_obj,
        is_reschedule=True,
        reschedule_date=date,
        status__in=active_statuses,
    )
    slots = [
        {"schedule_time": a.schedule_time, "duration_minutes": a.duration_minutes}
        for a in regular
    ]
    for a in rescheduled:
        if a.reschedule_time:
            slots.append({"schedule_time": a.reschedule_time, "duration_minutes": a.duration_minutes})
    return slots


@router.get("/cancellation-status", response=CancellationStatusOutSchema)
def get_cancellation_status(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients have a monthly cancellation limit")
    return get_patient_cancellation_status(request.user.patient_profile)


def _ensure_patient_can_cancel(appointment):
    """The two rules on a patient cancelling (or asking to cancel) a booked
    appointment: within 24 hours of booking it, and at most 3 a month."""
    if not patient_cancellation_window_open(appointment):
        booked = timezone.localtime(appointment.created_at).strftime("%B %d, %Y at %I:%M %p")
        raise HttpError(
            403,
            f"Appointments can only be cancelled within {PATIENT_CANCELLATION_WINDOW_HOURS} hours of booking. "
            f"This one was booked on {booked}.",
        )
    cancellation_status = get_patient_cancellation_status(appointment.patient)
    if cancellation_status["limit_reached"]:
        refresh_label = cancellation_status["refreshes_at"].strftime("%B %d, %Y")
        raise HttpError(
            403,
            f"You've used all {cancellation_status['max']} cancellations allowed this month. "
            f"This limit refreshes on {refresh_label}.",
        )


# A cancelled appointment whose refund was approved this long ago is
# considered fully settled and drops out of both the active list and the
# Archive entirely (not just moved) — there's nothing left for either side to
# act on, and the record still exists in the DB for anyone with a direct link.
REFUND_HIDE_GRACE = timedelta(days=2)


def _hide_settled_cancellations(qs):
    cutoff = timezone.now() - REFUND_HIDE_GRACE
    return qs.exclude(
        status__in=[Appointment.Status.CANCELLED, Appointment.Status.CANCELED_REFUNDED],
        refund_request__status=RefundRequest.Status.APPROVED,
        refund_request__reviewed_at__lt=cutoff,
    )


@router.get("/", response=list[AppointmentOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_appointments(request, patient_id: int = None, search: str = None, status: str = None, tab: str = None):
    expire_stale_pending_payment()
    expire_stale_pending_confirmation()
    # Status filters accept a single value or a comma-separated list (e.g.
    # "pending,confirmed") so the frontend can group statuses into buckets.
    statuses = [s for s in status.split(",") if s] if status else None

    if request.user.role == "doctor":
        # Only paid appointments are visible to the doctor.
        qs = Appointment.objects.select_related("doctor__user", "patient__user", "refund_request", "scribe_transcript").filter(
            doctor__user=request.user
        ).filter(
            Q(is_paid=True) | Q(payments__status__in=[Payment.Status.PAID, Payment.Status.REFUNDED]) | Q(status=Appointment.Status.CANCELED_REFUNDED)
        ).distinct()
        if patient_id:
            qs = qs.filter(patient_id=patient_id)
        if search:
            qs = qs.filter(
                Q(patient__user__first_name__icontains=search) | Q(patient__user__last_name__icontains=search)
            )
    elif request.user.role == "patient":
        qs = Appointment.objects.select_related("doctor__user", "patient__user", "refund_request", "review").filter(
            patient__user=request.user
        )
        if search:
            qs = qs.filter(
                Q(doctor__user__first_name__icontains=search) | Q(doctor__user__last_name__icontains=search)
            )
    else:
        raise HttpError(403, "Only doctors and patients can access appointments")

    today = timezone.localdate()
    one_week = today + timedelta(days=7)

    if tab == "upcoming":
        active_statuses = [
            Appointment.Status.CONFIRMED,
            Appointment.Status.IN_PROGRESS,
            Appointment.Status.PENDING_CONFIRMATION,
            Appointment.Status.PENDING,
            Appointment.Status.CANCELLATION_REQUESTED,
        ]
        qs = qs.filter(status__in=active_statuses).filter(
            Q(status=Appointment.Status.IN_PROGRESS) | Q(schedule_date__lte=one_week)
        )
        return qs.order_by(
            Case(
                When(status=Appointment.Status.IN_PROGRESS, then=Value(0)),
                default=Value(1),
                output_field=IntegerField(),
            ),
            "schedule_date",
            "schedule_time",
            "-updated_at",
        )
    elif tab == "soon":
        active_statuses = [
            Appointment.Status.CONFIRMED,
            Appointment.Status.PENDING_CONFIRMATION,
            Appointment.Status.PENDING,
            Appointment.Status.CANCELLATION_REQUESTED,
        ]
        qs = qs.filter(status__in=active_statuses, schedule_date__gt=one_week)
        return qs.order_by("schedule_date", "schedule_time", "-updated_at")
    elif tab == "archive":
        qs = qs.filter(status=Appointment.Status.COMPLETED)
        return qs.order_by("-updated_at", "-schedule_date", "-schedule_time")
    elif tab == "cancelled":
        qs = qs.filter(
            status__in=[
                Appointment.Status.CANCELLED,
                Appointment.Status.CANCELED_REFUNDED,
            ]
        )
        return qs.order_by("-updated_at", "-schedule_date", "-schedule_time")
    else:
        qs = _hide_settled_cancellations(qs)
        if statuses:
            qs = qs.filter(status__in=statuses)
        elif request.user.role == "doctor" and not patient_id:
            cutoff = date.today() - timedelta(days=3)
            qs = qs.exclude(Q(status=Appointment.Status.COMPLETED, schedule_date__lt=cutoff))
        elif request.user.role == "patient":
            cutoff = date.today() - timedelta(days=3)
            qs = qs.exclude(
                Q(status=Appointment.Status.PENDING_PAYMENT)
                | Q(status=Appointment.Status.COMPLETED, schedule_date__lt=cutoff)
            )
        return qs.order_by("-schedule_date", "-schedule_time")


# Activity status for a page of appointments, so the list can keep its online
# dots fresh without refetching (and re-rendering) every appointment. Scoped
# to the caller's own appointments, so presence is only ever visible to the
# other party of a booking. NOTE: must stay registered before "/{id}" below,
# which would otherwise swallow "presence" as an id.
MAX_PRESENCE_IDS = 100

@router.get("/presence", response=list[AppointmentPresenceOutSchema])
def list_appointment_presence(request, ids: str = ""):
    appointment_ids = [int(part) for part in ids.split(",") if part.strip().isdigit()][:MAX_PRESENCE_IDS]
    if not appointment_ids:
        return []
    return Appointment.objects.select_related("doctor__user", "patient__user").filter(
        Q(doctor__user=request.user) | Q(patient__user=request.user),
        id__in=appointment_ids,
    )


@router.get("/{id}", response=AppointmentDetailOutSchema)
def get_appointment(request, id: int):
    expire_stale_pending_confirmation()
    qs = Appointment.objects.select_related(
        "doctor__user",
        "patient__user",
        "emr",
        "refund_request",
        "review",
        "scribe_transcript",
    )
    if request.user.role == "doctor":
        appointment = qs.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = qs.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can access appointments")

    if appointment is None:
        raise HttpError(404, "Appointment not found")
    return appointment


@router.post("/{id}/accept", response=AppointmentDetailOutSchema)
def accept_appointment(request, id: int):
    """Step 2 Path A: Doctor accepts initial appointment booking.
    Moves status to CONFIRMED and notifies patient."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can accept appointments")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if not appointment.doctor.verification_status:
        raise HttpError(403, "Only verified doctors can accept appointments")
    if appointment.status not in (Appointment.Status.PENDING_CONFIRMATION, Appointment.Status.PENDING):
        raise HttpError(400, f"Cannot accept appointment in status '{appointment.status}'")
    if appointment.is_reschedule:
        raise HttpError(400, "Please use the reschedule review endpoint for reschedule requests")

    old_status = appointment.status
    appointment.status = Appointment.Status.CONFIRMED
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CONFIRMED,
        reason="Doctor accepted appointment",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    time_str = appointment.schedule_time.strftime("%I:%M %p").lstrip("0")
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
        title="Appointment confirmed",
        body=f"{doctor_label} confirmed your appointment on {appointment.schedule_date} at {time_str}.",
        link="/appointments",
        is_urgent=True,
    )
    return appointment


@router.post("/{id}/reject", response=AppointmentDetailOutSchema)
def reject_appointment(request, id: int, data: RejectAppointmentSchema):
    """Step 2 Path B: Doctor rejects initial appointment booking.
    Creates a pending refund request (if appointment is paid) for admin review,
    and sets appointment status to CANCELLED."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can reject appointments")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status not in (Appointment.Status.PENDING_CONFIRMATION, Appointment.Status.PENDING):
        raise HttpError(400, f"Cannot reject appointment in status '{appointment.status}'")
    if appointment.is_reschedule:
        raise HttpError(400, "Please use the reschedule review endpoint for reschedule requests")

    reason = data.reason or "Doctor unavailable at scheduled time"

    refund_request = None
    has_paid_payment = appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
    ).exists()
    if appointment.is_paid or has_paid_payment:
        refund_request = create_refund_request(
            appointment,
            reason=f"Doctor declined appointment: {reason}",
            cancelled_by=RefundRequest.CancelledBy.DOCTOR,
            reason_code=RefundRequest.ReasonCode.DOCTOR_DECLINED,
        )

    old_status = appointment.status
    appointment.status = Appointment.Status.CANCELLED
    appointment.cancellation_reason = reason
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CANCELLED,
        reason=f"Doctor declined appointment: {reason}",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    if refund_request:
        patient_body = (
            f"{doctor_label} was unable to accept your appointment on {appointment.schedule_date}. "
            f"A refund request has been created and is pending admin approval."
        )
    else:
        patient_body = f"{doctor_label} was unable to accept your appointment on {appointment.schedule_date}."

    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Appointment declined",
        body=patient_body,
        link="/appointments",
        is_urgent=True,
    )

    if refund_request:
        fee_label = f"₱{refund_request.amount}" if refund_request.currency == "PHP" else f"{refund_request.currency} {refund_request.amount}"
        for staff_user in User.objects.filter(role=User.Role.STAFF):
            notify(
                recipient=staff_user,
                notification_type=Notification.NotificationType.REFUND_REQUESTED,
                title="Refund requested (Doctor declined)",
                body=f"{doctor_label} declined appointment #{appointment.id} with {appointment.patient.user.get_full_name()}. Refund of {fee_label} is pending review.",
                link=f"/admin-refunds/{refund_request.id}",
                is_urgent=True,
            )

    return appointment


@router.post("/{id}/reschedule-request", response=AppointmentDetailOutSchema)
def request_reschedule(request, id: int, data: RescheduleRequestSchema):
    """Step 3 Branch 1: Patient requests a reschedule for a confirmed appointment.
    Updates status to PENDING_CONFIRMATION with is_reschedule=True.
    Payment remains attached ($0 extra fee)."""
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can request a reschedule")
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, "Only confirmed appointments can be rescheduled")

    doctor = appointment.doctor
    rate = appointment.consultation_rate
    duration = rate.duration_minutes if rate else appointment.duration_minutes
    end_date, end_time = _compute_schedule_end(data.schedule_date, data.schedule_time, duration)

    if not _is_doctor_available(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(400, "Doctor is not available at the selected date/time")

    if _has_conflict(doctor, data.schedule_date, data.schedule_time, end_date, end_time, exclude_appointment_id=appointment.id):
        raise HttpError(409, "This time slot is already booked")

    old_status = appointment.status
    appointment.status = Appointment.Status.PENDING_CONFIRMATION
    appointment.is_reschedule = True
    appointment.reschedule_date = data.schedule_date
    appointment.reschedule_time = data.schedule_time
    appointment.reschedule_reason = data.reason
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.PENDING_CONFIRMATION,
        reason=f"Patient requested reschedule to {data.schedule_date} {data.schedule_time}. Note: {data.reason}",
    )

    patient_name = request.user.get_full_name()
    time_str = data.schedule_time.strftime("%I:%M %p").lstrip("0")
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="Reschedule Request",
        body=f"{patient_name} requested to reschedule their appointment to {data.schedule_date} at {time_str}.",
        link="/appointments",
        is_urgent=True,
    )
    return appointment


@router.post("/{id}/reschedule-review", response=AppointmentDetailOutSchema)
def review_reschedule(request, id: int, data: RescheduleReviewSchema):
    """Step 3 Branch 1 Doctor Review:
    - If Accept: UPDATE SLOT & CONFIRM. Old slot frees up, new slot locks in.
    - If Reject: REVERT TO ORIGINAL SLOT. Booking stays valid at original time."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can review reschedule requests")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.PENDING_CONFIRMATION or not appointment.is_reschedule:
        raise HttpError(400, "No pending reschedule request found for this appointment")

    doctor = appointment.doctor
    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()

    if data.decision == "accept":
        rate = appointment.consultation_rate
        duration = rate.duration_minutes if rate else appointment.duration_minutes
        end_date, end_time = _compute_schedule_end(appointment.reschedule_date, appointment.reschedule_time, duration)

        if _has_conflict(doctor, appointment.reschedule_date, appointment.reschedule_time, end_date, end_time, exclude_appointment_id=appointment.id):
            raise HttpError(409, "The requested time slot has already been taken by another booking")

        old_date = appointment.schedule_date
        old_time = appointment.schedule_time
        new_date = appointment.reschedule_date
        new_time = appointment.reschedule_time

        appointment.schedule_date = new_date
        appointment.schedule_time = new_time
        appointment.reschedule_date = None
        appointment.reschedule_time = None
        appointment.is_reschedule = False
        appointment.reschedule_reason = ""
        appointment.status = Appointment.Status.CONFIRMED
        appointment.save()

        AppointmentStatusHistory.objects.create(
            appointment=appointment,
            changed_by=request.user,
            old_status=Appointment.Status.PENDING_CONFIRMATION,
            new_status=Appointment.Status.CONFIRMED,
            reason=f"Doctor accepted reschedule from {old_date} {old_time} to {new_date} {new_time}",
        )
        log_activity(appointment.patient.user, ActivityLog.Action.RESCHEDULED_APPOINTMENT, f"Rescheduled with {doctor_label}")

        time_str = new_time.strftime("%I:%M %p").lstrip("0")
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Reschedule accepted",
            body=f"{doctor_label} accepted your reschedule request. Your appointment is confirmed for {new_date} at {time_str}.",
            link="/appointments",
            is_urgent=True,
        )
    elif data.decision == "reject":
        rejected_date = appointment.reschedule_date
        rejected_time = appointment.reschedule_time
        appointment.reschedule_date = None
        appointment.reschedule_time = None
        appointment.is_reschedule = False
        appointment.reschedule_reason = ""
        appointment.status = Appointment.Status.CONFIRMED
        appointment.save()

        AppointmentStatusHistory.objects.create(
            appointment=appointment,
            changed_by=request.user,
            old_status=Appointment.Status.PENDING_CONFIRMATION,
            new_status=Appointment.Status.CONFIRMED,
            reason=f"Doctor declined reschedule to {rejected_date} {rejected_time}. Reverted to original slot.",
        )

        time_str = appointment.schedule_time.strftime("%I:%M %p").lstrip("0")
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Reschedule request declined",
            body=f"{doctor_label} was unable to accept your reschedule request. Your appointment remains confirmed for {appointment.schedule_date} at {time_str}.",
            link="/appointments",
        )
    else:
        raise HttpError(400, "Decision must be 'accept' or 'reject'")

    return appointment


@router.post("/{id}/request-cancellation", response=AppointmentDetailOutSchema)
def request_cancellation(request, id: int, data: CancellationRequestSchema):
    """Step 3 Branch 2: Patient requests cancellation from CONFIRMED.
    Status updates to CANCELLATION_REQUESTED."""
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can request cancellation")
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, "Only confirmed appointments can have cancellation requested")
    if not (data.reason or "").strip():
        raise HttpError(400, "A cancellation reason is required")

    _ensure_patient_can_cancel(appointment)

    old_status = appointment.status
    appointment.status = Appointment.Status.CANCELLATION_REQUESTED
    appointment.cancellation_reason = data.reason
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CANCELLATION_REQUESTED,
        reason=data.reason,
    )

    patient_name = request.user.get_full_name()
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Cancellation Requested",
        body=f"{patient_name} requested cancellation for appointment on {appointment.schedule_date}. Reason: {data.reason}. Please review inside your clinic portal to void payment.",
        link="/appointments",
        is_urgent=True,
    )
    return appointment


@router.post("/{id}/void-payment", response=AppointmentDetailOutSchema)
def void_payment(request, id: int, data: VoidPaymentSchema):
    """Step 3 Branch 2 Doctor Review:
    Doctor reviews cancellation request inside clinic portal and clicks Void Payment.
    Submits a pending refund request for admin approval.
    Status: CANCELLED."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can void payment")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status not in (Appointment.Status.CANCELLATION_REQUESTED, Appointment.Status.CONFIRMED):
        raise HttpError(400, f"Cannot void payment for appointment in status '{appointment.status}'")

    reason = appointment.cancellation_reason or data.notes or "Doctor voided payment upon cancellation"

    refund_request = None
    has_paid_payment = appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
    ).exists()
    if appointment.is_paid or has_paid_payment:
        # Voiding from CONFIRMED (no patient request on file) is the doctor
        # cancelling on their own; otherwise the patient asked first.
        if appointment.status == Appointment.Status.CANCELLATION_REQUESTED:
            cancelled_by = RefundRequest.CancelledBy.PATIENT
            reason_code = RefundRequest.ReasonCode.PATIENT_CANCELLATION_APPROVED
        else:
            cancelled_by = RefundRequest.CancelledBy.DOCTOR
            reason_code = RefundRequest.ReasonCode.DOCTOR_CANCELLED
        refund_request = create_refund_request(
            appointment, reason=reason, cancelled_by=cancelled_by, reason_code=reason_code
        )

    old_status = appointment.status
    appointment.status = Appointment.Status.CANCELLED
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CANCELLED,
        reason=f"Doctor approved cancellation: {reason}",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    if refund_request:
        patient_body = (
            f"{doctor_label} approved your cancellation. "
            f"A refund request has been created and is pending admin approval."
        )
    else:
        patient_body = f"{doctor_label} approved your cancellation."

    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Cancellation approved",
        body=patient_body,
        link="/appointments",
        is_urgent=True,
    )

    if refund_request:
        fee_label = f"₱{refund_request.amount}" if refund_request.currency == "PHP" else f"{refund_request.currency} {refund_request.amount}"
        for staff_user in User.objects.filter(role=User.Role.STAFF):
            notify(
                recipient=staff_user,
                notification_type=Notification.NotificationType.REFUND_REQUESTED,
                title="Refund requested (Doctor approved cancellation)",
                body=f"{doctor_label} approved cancellation for appointment #{appointment.id} with {appointment.patient.user.get_full_name()}. Refund of {fee_label} is pending review.",
                link=f"/admin-refunds/{refund_request.id}",
                is_urgent=True,
            )

    return appointment


@router.post("/{id}/decline-cancellation", response=AppointmentDetailOutSchema)
def decline_cancellation(request, id: int, data: RejectAppointmentSchema):
    """Doctor declines cancellation request; reverts status back to CONFIRMED."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can decline cancellation requests")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CANCELLATION_REQUESTED:
        raise HttpError(400, "This appointment does not have a pending cancellation request")

    old_status = appointment.status
    appointment.status = Appointment.Status.CONFIRMED
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CONFIRMED,
        reason=f"Doctor declined cancellation request: {data.reason}",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
        title="Cancellation request declined",
        body=f"{doctor_label} declined your cancellation request. Your appointment remains confirmed for {appointment.schedule_date}.",
        link="/appointments",
    )
    return appointment


@router.patch("/{id}/status", response=AppointmentDetailOutSchema)
def update_status(request, id: int, data: AppointmentStatusUpdateSchema):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can update appointment status")
    
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    
    old_status = appointment.status
    new_status = data.status

    if new_status not in ALLOWED_TRANSITIONS.get(old_status, set()):
        raise HttpError(400, f"Cannot change status from '{old_status}' to '{new_status}'")
    
    if request.user.role == "patient" and new_status not in PATIENT_ALLOWED_NEW_STATUSES:
        raise HttpError(403, "Patients can only cancel appointments")

    if (
        new_status == Appointment.Status.CANCELLED
        and request.user.role == "patient"
        and old_status != Appointment.Status.PENDING_PAYMENT
    ):
        _ensure_patient_can_cancel(appointment)

    if request.user.role == "doctor" and new_status == Appointment.Status.CONFIRMED:
        if not appointment.doctor.verification_status:
            raise HttpError(403, "Only verified doctors can accept appointments")
        doctor_has_scheduled_deletion = request.user.deletion_requests.filter(
            status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
        ).exists()
        if doctor_has_scheduled_deletion:
            raise HttpError(
                403,
                "You cannot accept appointments while your account deletion is scheduled. "
                "Please cancel your account deletion request in Settings to accept appointments."
            )

    if new_status == Appointment.Status.CANCELLED and not data.reason:
        raise HttpError(400, "A cancellation reason is required")

    # Cancelling a paid consultation creates a pending refund request
    # for admin review.
    is_cancelling_paid = (
        new_status == Appointment.Status.CANCELLED
        and (
            appointment.is_paid
            or appointment.payments.filter(status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]).exists()
        )
    )

    appointment.status = new_status
    if new_status == Appointment.Status.CANCELLED:
        appointment.cancellation_reason = data.reason
    appointment.save()

    if new_status == Appointment.Status.CANCELLED:
        appointment.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED)
        if old_status == Appointment.Status.IN_PROGRESS:
            delete_room_for_appointment(appointment)
        delete_scribe_for_appointment(appointment)

    refund_request = None
    if is_cancelling_paid:
        refund_reason_text = data.refund_reason or data.reason or f"{request.user.role.capitalize()} cancelled appointment"
        if request.user.role == "patient":
            cancelled_by = RefundRequest.CancelledBy.PATIENT
            reason_code = RefundRequest.ReasonCode.PATIENT_CANCELLED
        else:
            cancelled_by = RefundRequest.CancelledBy.DOCTOR
            reason_code = RefundRequest.ReasonCode.DOCTOR_CANCELLED
        refund_request = create_refund_request(
            appointment, refund_reason_text, cancelled_by=cancelled_by, reason_code=reason_code
        )

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=new_status,
        reason=data.reason,
    )

    if new_status == Appointment.Status.CANCELLED:
        if request.user.role == "patient":
            actor_label = f"{request.user.first_name} {request.user.last_name}".strip()
            notify(
                recipient=appointment.doctor.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"{actor_label} cancelled their appointment on {appointment.schedule_date}.",
                link="/appointments",
                is_urgent=True,
            )
        else:
            actor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
            notify(
                recipient=appointment.patient.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"{actor_label} cancelled your appointment on {appointment.schedule_date}.",
                link="/appointments",
                is_urgent=True,
            )

        if refund_request:
            actor_label = request.user.get_full_name()
            fee_label = f"₱{refund_request.amount}" if refund_request.currency == "PHP" else f"{refund_request.currency} {refund_request.amount}"
            for staff_user in User.objects.filter(role=User.Role.STAFF):
                notify(
                    recipient=staff_user,
                    notification_type=Notification.NotificationType.REFUND_REQUESTED,
                    title="Refund requested",
                    body=f"Appointment #{appointment.id} was cancelled by {actor_label}. Refund of {fee_label} is pending review.",
                    link=f"/admin-refunds/{refund_request.id}",
                    is_urgent=True,
                )
    elif new_status == Appointment.Status.CONFIRMED and request.user.role == "doctor":
        doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Appointment confirmed",
            body=f"{doctor_label} confirmed your appointment on {appointment.schedule_date}.",
            link="/appointments",
        )

    return appointment

@router.patch("/{id}/start-meet", response=AppointmentDetailOutSchema)
def start_meet(request, id: int):
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can start the meet")

    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if not appointment.doctor.verification_status:
        raise HttpError(403, "Only verified doctors can join a meet")

    if not appointment.is_paid:
        raise HttpError(400, "This appointment has not been paid for")

    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, f"Cannot start a meet from status '{appointment.status}'")

    if not _is_meet_available(appointment):
        raise HttpError(400, "It's not yet time for this appointment")

    old_status = appointment.status
    appointment.status = Appointment.Status.IN_PROGRESS
    appointment.meeting_started_at = timezone.now()
    appointment.save()
    delete_scribe_for_appointment(appointment)

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=appointment.status,
        reason="Meeting started",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.MEET_STARTED,
        title="Consultation started",
        body=f"{doctor_label} started your consultation — join now.",
        link=f"/room/{appointment.id}",
        is_urgent=True,
    )
    return appointment

@router.patch("/{id}/end-meet", response=AppointmentDetailOutSchema)
def end_meet(request, id: int):
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can end the meet")

    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if appointment.status != Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "This meeting is not in progress")

    appointment.status = Appointment.Status.COMPLETED
    # The meeting is over for both sides regardless of who was still marked
    # present, so their call views should read as "not in call" once it ends.
    appointment.doctor_in_call = False
    appointment.patient_in_call = False
    appointment.save()
    delete_room_for_appointment(appointment)

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=Appointment.Status.IN_PROGRESS,
        new_status=appointment.status,
        reason="Meeting ended",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_COMPLETED,
        title="Consultation ended",
        body=f"Your consultation with {doctor_label} has ended.",
        link="/appointments",
    )
    return appointment

@router.patch("/{id}/scribe-consent", response=AppointmentDetailOutSchema)
def set_scribe_consent(request, id: int, data: ScribeConsentUpdateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only the patient can grant or deny AI Scribe consent")

    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if data.consent not in (Appointment.ScribeConsent.ACCEPTED, Appointment.ScribeConsent.DECLINED):
        raise HttpError(400, "Consent must be 'accepted' or 'declined'")

    appointment.ai_scribe_consent = data.consent
    appointment.save()

    patient_label = f"{request.user.first_name} {request.user.last_name}".strip()
    accepted = data.consent == Appointment.ScribeConsent.ACCEPTED
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.SCRIBE_CONSENT_RESPONSE,
        title="AI Scribe permission granted" if accepted else "AI Scribe permission declined",
        body=(
            f"{patient_label} allowed AI Scribe for this consultation."
            if accepted
            else f"{patient_label} declined AI Scribe for this consultation."
        ),
        link=f"/room/{appointment.id}",
        is_urgent=True,
    )
    return appointment


@router.patch("/{id}/call-presence", response=AppointmentDetailOutSchema)
def set_call_presence(request, id: int, data: CallPresenceUpdateSchema):
    # Each side only ever reports its own presence — a doctor can't flip the
    # patient's flag and vice versa — so this doubles as a lightweight
    # heartbeat the other party's poll picks up to show/hide that
    # participant's call tile.
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can report call presence")

    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if appointment.status != Appointment.Status.IN_PROGRESS:
        # Nothing to track once the meet isn't live — avoid a stray flag
        # lingering true after the meeting has ended or been cancelled.
        return appointment

    if request.user.role == "doctor":
        appointment.doctor_in_call = data.in_call
    else:
        appointment.patient_in_call = data.in_call
    appointment.save()
    return appointment


@router.get("/{id}/status-history", response=list[AppointmentStatusHistoryOutSchema])
def get_status_history(request, id: int):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    else:
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()

    if appointment is None:
        raise HttpError(404, "Appointment not found")
    return appointment.status_history.order_by("-changed_at")

@router.post("/{id}/review", response=ReviewOutSchema)
def create_review(request, id: int, data: ReviewCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can leave a review")
    
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    
    if appointment.status != Appointment.Status.COMPLETED:
        raise HttpError(400, "You can only review a completed appointment")
    
    if hasattr(appointment,"review"):
        raise HttpError(409, "This appointment has already been reviewed")

    if not (1 <= data.rating <= 5):
        raise HttpError(400, "Rating must be between 1 and 5")

    display_mode = data.display_mode or Review.DisplayMode.ANONYMOUS
    if display_mode not in Review.DisplayMode.values:
        raise HttpError(400, "display_mode must be 'anonymous' or 'initials'")

    review = Review.objects.create(
        appointment=appointment,
        patient=appointment.patient,
        doctor=appointment.doctor,
        rating=data.rating,
        comment=data.comment,
        display_mode=display_mode,
    )

    if display_mode == Review.DisplayMode.ANONYMOUS:
        reviewer_label = "An anonymous patient"
    elif display_mode == Review.DisplayMode.INITIALS:
        first = (request.user.first_name or "").strip()
        last = (request.user.last_name or "").strip()
        parts = []
        if first:
            parts.append(f"{first[0].upper()}.")
        if last:
            parts.append(f"{last[0].upper()}.")
        reviewer_label = f"A patient ({' '.join(parts)})" if parts else "An anonymous patient"
    else:
        reviewer_label = f"{request.user.first_name} {request.user.last_name}".strip() or "A patient"

    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.NEW_REVIEW,
        title="New review",
        body=f"{reviewer_label} left a {data.rating}-star review for your consultation.",
        link="/doctor-profile",
    )

    return review

@router.get("/doctors/{doctor_id}/reviews", response=list[ReviewOutSchema], auth=None)
@paginate(PageNumberPagination, page_size=5)
def list_doctor_reviews(request, doctor_id: int, rating: int = None):
    qs = Review.objects.select_related("patient__user").filter(doctor_id=doctor_id)
    if rating is not None:
        qs = qs.filter(rating=rating)
    return qs.order_by("-created_at")
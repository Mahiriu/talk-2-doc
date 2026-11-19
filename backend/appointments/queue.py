"""The automatic queue ("As soon as possible").

There is nothing for a doctor to open, close or cap: their schedule decides.
Today's slots are the queue's size: 10:00-12:00 at 30 minutes is 4 consultations,
less any already booked or gone by. While the doctor is online during their hours
and a slot is left, a patient can pay to take their place in line (the same
unpaid hold + checkout as a booking, so backing out leaves no record). First paid,
first served, and each person in line takes the next open slot, which then can't
be booked. The doctor calls them in, which starts the session (status
in_progress), and from then on it is an ordinary appointment: room, call, chat, AI
Scribe, records, invoice, earnings and reviews all work as they do for a booking.

Rules, enforced here and by `sweep_queues` (run lazily like the other
sweeps — there is no scheduler):
  * a called patient who doesn't join within CALL_JOIN_TIMEOUT is skipped;
  * someone still waiting when the doctor's hours are over is refunded;
  * so is everyone waiting if the doctor is offline for OFFLINE_GRACE, or hidden,
    suspended or scheduled for deletion;
  * a patient can only be in one queue at a time.
Each of those, leaving before being called, and the doctor removing someone
refund the patient in full automatically.
"""
import logging
import threading
from datetime import datetime, timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from accounts.models import AccountDeletionRequest, Doctor, online_cutoff
from notifications.models import Notification
from notifications.services import notify

from .activity import log_cancelled
from .models import Appointment, AppointmentStatusHistory
from . import scheduling

logger = logging.getLogger(__name__)

CALL_JOIN_TIMEOUT = timedelta(minutes=5)
OFFLINE_GRACE = timedelta(minutes=5)
# Patients can join from this long before the doctor's next slot.
JOIN_BEFORE_SLOT = timedelta(minutes=10)
# Someone still in line this long after the doctor's last slot is refunded.
END_OF_DAY_GRACE = timedelta(minutes=30)
# A patient with a booking starting within this long can't join a queue: they
# could be called in just as it starts.
PATIENT_BOOKING_BUFFER = timedelta(minutes=30)
# Where doctors see their queue (notifications link here).
QUEUE_LINK = "/appointments?tab=today"

S = Appointment.Status
ON_DEMAND = Appointment.Kind.ON_DEMAND


class QueueError(Exception):
    """A rule stopped the action; the message is shown to the user."""


def queue_rate(doctor):
    """The consultation a queue visit is charged as: the doctor's cheapest."""
    return doctor.consultation_rates.order_by("rate_amount", "id").first()


def waiting(doctor):
    return Appointment.objects.filter(doctor=doctor, kind=ON_DEMAND, status=S.QUEUED).order_by("queued_at", "id")


def _holds(doctor):
    """Unpaid joins still in checkout: they hold a place so the cap holds."""
    return Appointment.objects.filter(doctor=doctor, kind=ON_DEMAND, status=S.PENDING_PAYMENT)


def spots_left(doctor, except_patient_user=None):
    """Open slots today less the people already taking them: those in line and
    those at checkout (except this patient's own earlier attempt)."""
    holds = _holds(doctor)
    if except_patient_user is not None:
        holds = holds.exclude(patient__user=except_patient_user)
    return len(scheduling.open_slots(doctor)) - waiting(doctor).count() - holds.count()


def estimate_minutes(doctor, ahead):
    """Rough wait for someone with `ahead` people before them: the time of the
    open slot they'd take."""
    now = scheduling.local_now()
    starts = scheduling.plan_visits(doctor, ahead + 1, now)
    return max(0, round((starts[-1] - now).total_seconds() / 60))


def reserved_spans(doctor):
    """The open slots the people in line will take: they can't be booked."""
    count = waiting(doctor).count() + _holds(doctor).count()
    return scheduling.open_slots(doctor)[:count]


def time_is_reserved(doctor, schedule_date, schedule_time, end_date, end_time):
    new_start = datetime.combine(schedule_date, schedule_time)
    new_end = datetime.combine(end_date, end_time)
    return any(new_start < end and start < new_end for start, end in reserved_spans(doctor))


def position_of(appointment):
    """1 = next to be called. None when not waiting."""
    if appointment.status != S.QUEUED:
        return None
    # Paid in the same instant: whoever joined first is ahead.
    line = list(waiting(appointment.doctor).values_list("id", flat=True))
    return line.index(appointment.id) + 1


def doctor_online(doctor):
    return bool(doctor.user.last_seen_at and doctor.user.last_seen_at >= online_cutoff())


def _deletion_scheduled(doctor):
    return doctor.user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()


def unavailable_reason(doctor):
    """Why this doctor can't see patients through the queue at all, else None."""
    if (
        not doctor_online(doctor)
        or not doctor.verification_status
        or not doctor.is_listed
        or doctor.user.is_suspended
        or queue_rate(doctor) is None
        or _deletion_scheduled(doctor)
    ):
        return "This doctor isn't available for same-day consultations right now."
    return None


def not_accepting_reason(doctor, except_patient_user=None):
    """Why patients can't join this doctor's queue right now, else None."""
    reason = unavailable_reason(doctor)
    if reason:
        return reason
    now = scheduling.local_now()
    slots = scheduling.open_slots(doctor, now)
    if not slots or spots_left(doctor, except_patient_user) <= 0:
        return "All of this doctor's consultation slots for today are taken."
    if slots[0][0] - now > JOIN_BEFORE_SLOT:
        start = slots[0][0].strftime("%I:%M %p").lstrip("0")
        return f"This doctor's next consultation hours start at {start}."
    return None


def is_accepting(doctor):
    """Open, online, bookable and with time to see someone: "Available now"."""
    return not_accepting_reason(doctor) is None


def _patient_busy_reason(patient_user):
    """Why this patient can't wait in a queue now: they'd be called in while
    they're with another doctor."""
    mine = Appointment.objects.filter(patient__user=patient_user)
    if mine.filter(status=S.IN_PROGRESS).exists():
        return "You're in a consultation right now."
    now = scheduling.local_now()
    soon = now + PATIENT_BOOKING_BUFFER
    booked = mine.filter(
        status__in=[S.CONFIRMED, S.PENDING_CONFIRMATION, S.AWAITING_PAYMENT], schedule_date__in=[now.date(), soon.date()],
    )
    for appt in booked:
        start = datetime.combine(appt.schedule_date, appt.schedule_time)
        if now <= start <= soon:
            return f"You have a booked consultation at {start.strftime('%I:%M %p').lstrip('0')}. You can join a queue after it."
    return None


def why_not_joinable(doctor, patient_user):
    """None if this patient may join this doctor's queue now, else the reason."""
    reason = not_accepting_reason(doctor, patient_user)
    if reason:
        return reason
    mine = Appointment.objects.filter(patient__user=patient_user, kind=ON_DEMAND)
    if mine.filter(status=S.QUEUED).exists():
        return "You're already waiting in a queue. Leave it first to join another one."
    return _patient_busy_reason(patient_user)


# --- joining ---------------------------------------------------------------------

def _session_minutes(doctor, now):
    slots = scheduling.today_slots(doctor, now.replace(tzinfo=None))
    return int((slots[0][1] - slots[0][0]).total_seconds() // 60) if slots else None


def create_hold(doctor, patient, concern, intake=None):
    """The unpaid hold for joining (checkout comes next). Locks the doctor so
    two patients paying at once can't push the queue past its cap."""
    with transaction.atomic():
        Doctor.objects.select_for_update().filter(pk=doctor.pk).first()
        reason = why_not_joinable(doctor, patient.user)
        if reason:
            raise QueueError(reason)
        # A patient retrying checkout replaces their own earlier hold.
        from .booking_holds import discard_booking_hold
        for old in _holds(doctor).filter(patient=patient):
            discard_booking_hold(old)
        rate = queue_rate(doctor)
        now = timezone.localtime()
        return Appointment.objects.create(
            doctor=doctor,
            patient=patient,
            kind=ON_DEMAND,
            consultation_rate=rate,
            consultation_type=concern,
            # Placeholder until the doctor calls them in (call_next sets it).
            schedule_date=now.date(),
            schedule_time=now.time().replace(microsecond=0),
            # One of the doctor's sessions, as a booking would be.
            duration_minutes=_session_minutes(doctor, now) or rate.duration_minutes,
            consultation_fee=rate.rate_amount,
            currency=rate.currency,
            status=S.PENDING_PAYMENT,
            # Booking-form details, saved to the patient's records once paid.
            booking_intake=intake or {},
        )


def enqueue_paid(appointment):
    """Called (inside the payment transaction) when a queue hold is paid."""
    appointment.status = S.QUEUED
    appointment.queued_at = timezone.now()
    appointment.save(update_fields=["status", "queued_at", "updated_at"])
    AppointmentStatusHistory.objects.create(
        appointment=appointment, changed_by=None,
        old_status=S.PENDING_PAYMENT, new_status=S.QUEUED,
        reason="Payment received - joined the queue",
    )


def after_paid(appointment):
    """Called after payment commits: the doctor may have become unavailable
    while the patient was paying — then it's refunded at once."""
    appointment.refresh_from_db()
    doctor = appointment.doctor
    if appointment.status != S.QUEUED:
        return
    if unavailable_reason(doctor):
        cancel_entry(
            appointment, reason="The doctor became unavailable while you were paying",
            by=Appointment.Party.SYSTEM, patient_title="Queue closed",
        )
        # So the doctor isn't surprised by a payment and refund they never saw.
        notify(
            recipient=doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Payment while you were unavailable",
            body=f"{appointment.patient.user.get_full_name()} finished paying to see you while you were unavailable, so they were refunded in full.",
            link=QUEUE_LINK,
            related_appointment=appointment,
        )
        return
    # In line for real: save the details from the booking form and log it.
    from .booking_holds import apply_booking_intake
    try:
        apply_booking_intake(appointment)
    except Exception:
        logger.exception("Couldn't apply booking details for appointment %s", appointment.id)
    patient = appointment.patient.user
    position = position_of(appointment)
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="You're in the queue",
        body=f"You're number {position} in line for Dr. {doctor.user.get_full_name()}. We'll let you know when it's your turn.",
        link=f"/queue/{appointment.id}",
        related_appointment=appointment,
    )
    notify(
        recipient=doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="New patient in your queue",
        body=f"{patient.get_full_name()} joined your queue ({waiting(doctor).count()} waiting).",
        link=QUEUE_LINK,
        related_appointment=appointment,
    )


# --- leaving, removing, expiring ---------------------------------------------------

def cancel_entry(appointment, *, reason, by, changed_by=None, patient_title, notify_doctor=False):
    """Takes a waiting (or called but absent) patient out of the queue and
    refunds them in full."""
    from payments.models import RefundRequest
    from payments.refunds import open_refund, patient_refund_note
    from telehealth.services import delete_room_for_appointment

    code = {
        Appointment.Party.PATIENT: RefundRequest.ReasonCode.PATIENT_CANCELLED,
        Appointment.Party.DOCTOR: RefundRequest.ReasonCode.DOCTOR_CANCELLED,
    }.get(by, RefundRequest.ReasonCode.BOOKING_EXPIRED)
    old_status = appointment.status
    appointment.status = S.CANCELLED
    appointment.cancellation_reason = reason
    appointment.cancelled_by = by
    if old_status == S.IN_PROGRESS:
        appointment.meeting_ended_at = timezone.now()
        appointment.doctor_in_call = False
        appointment.patient_in_call = False
    appointment.save()
    if old_status == S.IN_PROGRESS:
        delete_room_for_appointment(appointment)
    AppointmentStatusHistory.objects.create(
        appointment=appointment, changed_by=changed_by,
        old_status=old_status, new_status=S.CANCELLED, reason=reason,
    )
    log_cancelled(appointment, by, reason)
    refund_request = open_refund(
        appointment, reason=reason, reason_code=code,
        cancelled_by={"patient": "patient", "doctor": "doctor"}.get(by, "system"),
    )
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title=patient_title,
        body=f"{reason}. {patient_refund_note(refund_request)}".strip(),
        link=f"/queue/{appointment.id}",
        related_appointment=appointment,
        is_urgent=by != Appointment.Party.PATIENT,
    )
    if notify_doctor:
        notify(
            recipient=appointment.doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Patient left your queue",
            body=f"{appointment.patient.user.get_full_name()} left your queue.",
            link=QUEUE_LINK,
            related_appointment=appointment,
        )
    return appointment


def leave(appointment, patient_user):
    if appointment.status != S.QUEUED:
        raise QueueError("You can only leave while you're still waiting.")
    return cancel_entry(
        appointment, reason="You left the queue", by=Appointment.Party.PATIENT,
        changed_by=patient_user, patient_title="You left the queue", notify_doctor=True,
    )


def remove(appointment, doctor_user, reason):
    if appointment.status != S.QUEUED:
        raise QueueError("This patient is no longer waiting in your queue.")
    reason = " ".join((reason or "").split())[:300]
    if not reason:
        raise QueueError("Please give the patient a reason.")
    return cancel_entry(
        appointment, reason=f"The doctor removed you from the queue: {reason}",
        by=Appointment.Party.DOCTOR, changed_by=doctor_user, patient_title="Removed from the queue",
    )


def clear_queue(doctor, *, reason, doctor_reason):
    """The doctor can't see patients: everyone waiting is refunded and told,
    unpaid joins in checkout are released (they leave no record), and the doctor
    is told, or they'd come back to refunded patients with no idea why."""
    from .booking_holds import discard_booking_hold

    refunded = 0
    for appt in waiting(doctor):
        cancel_entry(appt, reason=reason, by=Appointment.Party.SYSTEM, patient_title="Removed from the queue")
        refunded += 1
    for hold in _holds(doctor):
        discard_booking_hold(hold)
    if refunded:
        people = f"{refunded} waiting patient{'' if refunded == 1 else 's'} {'was' if refunded == 1 else 'were'}"
        notify(
            recipient=doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Patients were refunded",
            body=f"{doctor_reason} {people} refunded.",
            link=QUEUE_LINK,
            is_urgent=True,
        )
    return refunded


# --- calling in --------------------------------------------------------------------

def next_patient(doctor):
    """Who gets called next: the first in line who isn't in a consultation
    with someone else right now."""
    busy = Appointment.objects.filter(status=S.IN_PROGRESS).values("patient_id")
    return waiting(doctor).exclude(patient_id__in=busy).first()


def why_cant_call(doctor):
    """None if the doctor can call the next patient now, else the reason."""
    if scheduling.live_session(doctor):
        return "Finish your current consultation first."
    if not waiting(doctor).exists():
        return "Nobody is waiting."
    nxt = next_patient(doctor)
    if nxt is None:
        return "Everyone waiting is in another consultation right now."
    if scheduling.overdue_booking(doctor):
        return "A booked patient is waiting for you — bookings come first."
    now = timezone.localtime()
    start_time = now.time().replace(microsecond=0)
    # Called during an open slot, the visit has that slot: it may run a little
    # into the next one, like any consultation.
    naive = now.replace(tzinfo=None)
    current = next((end for start, end in scheduling.open_slots(doctor, naive) if start <= naive), None)
    if current:
        end_date, end_time = current.date(), current.time()
    else:
        end_date, end_time = scheduling.schedule_end(now.date(), start_time, nxt.duration_minutes)
    if scheduling.has_conflict(doctor, now.date(), start_time, end_date, end_time, include_holds=False):
        return "You have a booked appointment coming up — bookings come first."
    if scheduling.has_conflict(doctor, now.date(), start_time, end_date, end_time):
        return "A patient is paying for a time coming up. Try again in a few minutes."
    return None


def call_next(doctor, doctor_user):
    """Calls the first patient in line and starts their session."""
    from telehealth.services import delete_scribe_for_appointment

    with transaction.atomic():
        Doctor.objects.select_for_update().filter(pk=doctor.pk).first()
        reason = why_cant_call(doctor)
        if reason:
            raise QueueError(reason)
        appointment = Appointment.objects.select_for_update().get(pk=next_patient(doctor).pk)
        now = timezone.now()
        local = timezone.localtime(now)
        appointment.schedule_date = local.date()
        appointment.schedule_time = local.time().replace(microsecond=0)
        appointment.status = S.IN_PROGRESS
        appointment.called_at = now
        appointment.meeting_started_at = now
        appointment.doctor_joined_at = appointment.doctor_joined_at or now
        appointment.save()
        AppointmentStatusHistory.objects.create(
            appointment=appointment, changed_by=doctor_user,
            old_status=S.QUEUED, new_status=S.IN_PROGRESS,
            reason="Called in from the queue - meeting started",
        )
    delete_scribe_for_appointment(appointment)
    doctor_name = f"Dr. {doctor_user.get_full_name()}".strip()
    minutes = int(CALL_JOIN_TIMEOUT.total_seconds() // 60)
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.MEET_STARTED,
        title="It's your turn",
        body=f"{doctor_name} is ready for you — join within {minutes} minutes to keep your place.",
        link=f"/room/{appointment.id}",
        related_appointment=appointment,
        is_urgent=True,
    )
    _email_its_your_turn(appointment, doctor_name, minutes)
    return appointment


def _email_its_your_turn(appointment, doctor_name, minutes):
    user = appointment.patient.user
    if not user.email:
        return
    link = f"{settings.FRONTEND_URL}/room/{appointment.id}"

    def send():
        try:
            send_mail(
                "It's your turn — your Talk2Doc consultation is starting",
                f"Hi {user.first_name},\n\n{doctor_name} is ready for you now. Join within {minutes} minutes "
                f"to keep your place:\n{link}\n\n— Talk2Doc",
                settings.DEFAULT_FROM_EMAIL,
                [user.email],
                fail_silently=False,
            )
        except Exception:
            logger.exception("Couldn't email queue call to user %s", user.id)

    # Off the request: the doctor shouldn't wait on the mail server.
    if getattr(settings, "QUEUE_EMAIL_INLINE", False):
        send()
    else:
        threading.Thread(target=send, daemon=True).start()


# --- the automatic rules ------------------------------------------------------------

def sweep_queues(doctor=None):
    """Applies the time-based queue rules. Cheap; called from the queue
    endpoints and the general sweep."""
    now = timezone.now()
    count = 0
    # Only doctors with someone waiting or at checkout have anything to do.
    with_queue = Appointment.objects.filter(kind=ON_DEMAND, status__in=[S.QUEUED, S.PENDING_PAYMENT]).values("doctor_id")
    doctors = Doctor.objects.filter(id__in=with_queue).select_related("user")
    if doctor is not None:
        doctors = doctors.filter(pk=doctor.pk)
    for doc in doctors:
        last_seen = doc.user.last_seen_at
        minutes = int(OFFLINE_GRACE.total_seconds() // 60)
        doctor_reason = None
        patient_reason = "The doctor is no longer available"
        if doc.user.is_suspended:
            doctor_reason = "Your account is suspended."
        elif not doc.is_listed:
            doctor_reason = "Your profile is hidden from the public list."
        elif _deletion_scheduled(doc):
            doctor_reason = "Your account is scheduled for deletion."
        elif last_seen is None:
            doctor_reason = "You logged out."
            patient_reason = "The doctor went offline"
        elif now - last_seen > OFFLINE_GRACE:
            doctor_reason = f"You were offline for {minutes} minutes."
            patient_reason = "The doctor went offline"
        if doctor_reason:
            clear_queue(doc, reason=patient_reason, doctor_reason=doctor_reason)
            count += 1

    called = Appointment.objects.filter(
        kind=ON_DEMAND, status=S.IN_PROGRESS, called_at__lt=now - CALL_JOIN_TIMEOUT,
        patient_joined_at__isnull=True, patient_in_call=False,
    )
    expired = Appointment.objects.filter(kind=ON_DEMAND, status=S.QUEUED)
    if doctor is not None:
        called = called.filter(doctor=doctor)
        expired = expired.filter(doctor=doctor)
    minutes = int(CALL_JOIN_TIMEOUT.total_seconds() // 60)
    for appt in called:
        cancel_entry(appt, reason=f"You didn't join within {minutes} minutes of being called",
                     by=Appointment.Party.SYSTEM, patient_title="You missed your turn")
        notify(
            recipient=appt.doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Patient skipped",
            body=f"{appt.patient.user.get_full_name()} didn't join in time and was skipped. You can call the next patient.",
            link=QUEUE_LINK,
            related_appointment=appt,
        )
        count += 1
    local = scheduling.local_now()
    for appt in expired.select_related("doctor"):
        slots = scheduling.today_slots(appt.doctor, local)
        joined_earlier_day = timezone.localtime(appt.queued_at).date() != local.date()
        if joined_earlier_day or not slots or local > slots[-1][1] + END_OF_DAY_GRACE:
            cancel_entry(appt, reason="The doctor's hours ended before they could see you",
                         by=Appointment.Party.SYSTEM, patient_title="Queue wait expired")
            count += 1
    return count

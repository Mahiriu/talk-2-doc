"""The "Consult now" queue.

A doctor who is online can open a queue. A patient joins by paying (the same
unpaid hold + checkout as a booking, so backing out leaves no record); once
paid, the appointment is QUEUED and its place in line is when payment
cleared — first paid, first served. The doctor calls the next patient in,
which starts the session straight away (status in_progress), and from then
on it is an ordinary appointment: room, call, chat, AI Scribe, records,
invoice, earnings and reviews all work as they do for a booking.

Rules, enforced here and by `sweep_queues` (run lazily like the other
sweeps — there is no scheduler):
  * a called patient who doesn't join within CALL_JOIN_TIMEOUT is skipped;
  * a wait longer than MAX_WAIT expires;
  * a doctor offline for OFFLINE_GRACE (or who closes the queue) closes it;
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

MAX_WAIT = timedelta(minutes=60)
CALL_JOIN_TIMEOUT = timedelta(minutes=5)
OFFLINE_GRACE = timedelta(minutes=5)
QUEUE_MAX_LIMIT = 20  # the most a doctor can let wait at once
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


def average_minutes(doctor):
    """How long this doctor's queue visits actually take (their last 10),
    falling back to the length of the consultation they charge for."""
    recent = (
        Appointment.objects.filter(
            doctor=doctor, kind=ON_DEMAND, status=S.COMPLETED,
            meeting_started_at__isnull=False, meeting_ended_at__isnull=False,
        )
        .order_by("-meeting_ended_at")[:10]
        .values_list("meeting_started_at", "meeting_ended_at")
    )
    spans = [(end - start).total_seconds() / 60 for start, end in recent if end > start]
    if spans:
        return max(5, round(sum(spans) / len(spans)))
    rate = queue_rate(doctor)
    return rate.duration_minutes if rate else 15


def estimate_minutes(doctor, ahead):
    """Rough wait for someone with `ahead` people before them, working around
    the doctor's current consultation and their bookings."""
    now = scheduling.local_now()
    starts = scheduling.plan_visits(doctor, ahead + 1, average_minutes(doctor), now)
    return max(0, round((starts[-1] - now).total_seconds() / 60))


def position_of(appointment):
    """1 = next to be called. None when not waiting."""
    if appointment.status != S.QUEUED:
        return None
    return waiting(appointment.doctor).filter(queued_at__lt=appointment.queued_at).count() + 1


def doctor_online(doctor):
    return bool(doctor.user.last_seen_at and doctor.user.last_seen_at >= online_cutoff())


def _deletion_scheduled(doctor):
    return doctor.user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()


def not_accepting_reason(doctor):
    """Why patients can't join this doctor's queue right now, else None."""
    if (
        not doctor.queue_open
        or not doctor_online(doctor)
        or not doctor.verification_status
        or not doctor.is_listed
        or doctor.user.is_suspended
        or queue_rate(doctor) is None
        or _deletion_scheduled(doctor)
    ):
        return "This doctor isn't taking walk-in consultations right now."
    # Everyone would be charged and then refunded if bookings leave no gap
    # to see them in before their wait runs out.
    ahead = waiting(doctor).count() + _holds(doctor).count()
    if estimate_minutes(doctor, ahead) > MAX_WAIT.total_seconds() / 60:
        return "This doctor is fully booked for the next while, so their queue can't take more patients right now."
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
        status__in=[S.CONFIRMED, S.PENDING_CONFIRMATION], schedule_date__in=[now.date(), soon.date()],
    )
    for appt in booked:
        start = datetime.combine(appt.schedule_date, appt.schedule_time)
        if now <= start <= soon:
            return f"You have a booked consultation at {start.strftime('%I:%M %p').lstrip('0')}. You can join a queue after it."
    return None


def why_not_joinable(doctor, patient_user):
    """None if this patient may join this doctor's queue now, else the reason."""
    reason = not_accepting_reason(doctor)
    if reason:
        return reason
    if waiting(doctor).count() + _holds(doctor).exclude(patient__user=patient_user).count() >= doctor.queue_max:
        return "This doctor's queue is full right now. Please try again in a little while."
    mine = Appointment.objects.filter(patient__user=patient_user, kind=ON_DEMAND)
    if mine.filter(status=S.QUEUED).exists():
        return "You're already waiting in a queue. Leave it first to join another one."
    return _patient_busy_reason(patient_user)


# --- joining ---------------------------------------------------------------------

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
            duration_minutes=rate.duration_minutes,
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
    """Called after payment commits: the doctor may have closed the queue
    while the patient was paying — then it's refunded at once."""
    appointment.refresh_from_db()
    doctor = appointment.doctor
    if appointment.status != S.QUEUED:
        return
    if not doctor.queue_open:
        cancel_entry(
            appointment, reason="The doctor closed the queue while you were paying",
            by=Appointment.Party.SYSTEM, patient_title="Queue closed",
        )
        # So the doctor isn't surprised by a payment and refund they never saw.
        notify(
            recipient=doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Payment after your queue closed",
            body=f"{appointment.patient.user.get_full_name()} finished paying just after your queue closed, so they were refunded in full.",
            link=QUEUE_LINK,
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
    )
    notify(
        recipient=doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="New patient in your queue",
        body=f"{patient.get_full_name()} joined your queue ({waiting(doctor).count()} waiting).",
        link=QUEUE_LINK,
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
        is_urgent=by != Appointment.Party.PATIENT,
    )
    if notify_doctor:
        notify(
            recipient=appointment.doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Patient left your queue",
            body=f"{appointment.patient.user.get_full_name()} left your queue.",
            link=QUEUE_LINK,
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


def close_queue(doctor, *, reason, doctor_reason, changed_by=None, by_system=False):
    """Closes the queue; everyone still waiting is refunded, and unpaid
    joins in checkout are released (they leave no record). `reason` is what
    the patients are told; `doctor_reason` is what My Queue shows the
    doctor. Returns how many waiting patients were refunded."""
    from .booking_holds import discard_booking_hold

    refunded = 0
    for appt in waiting(doctor):
        cancel_entry(appt, reason=reason, by=Appointment.Party.SYSTEM, changed_by=changed_by,
                     patient_title="Queue closed")
        refunded += 1
    for hold in _holds(doctor):
        discard_booking_hold(hold)

    if refunded:
        doctor_reason = f"{doctor_reason} {refunded} waiting patient{'' if refunded == 1 else 's'} {'was' if refunded == 1 else 'were'} refunded."
    fields = {
        "queue_open": False,
        "queue_closed_reason": doctor_reason[:300],
        "queue_closed_at": timezone.now(),
        "queue_closed_by_system": by_system,
    }
    Doctor.objects.filter(pk=doctor.pk).update(**fields)
    for name, value in fields.items():
        setattr(doctor, name, value)

    if by_system:
        # The doctor didn't press anything: tell them, or they'd come back
        # to a closed queue (and refunded patients) with no idea why.
        notify(
            recipient=doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Your queue was closed",
            body=doctor_reason,
            link=QUEUE_LINK,
            is_urgent=refunded > 0,
        )
    return refunded


def reopen_queue(doctor):
    doctor.queue_open = True
    doctor.queue_closed_reason = ""
    doctor.queue_closed_at = None
    doctor.queue_closed_by_system = False
    doctor.save(update_fields=["queue_open", "queue_closed_reason", "queue_closed_at", "queue_closed_by_system", "updated_at"])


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
    doctors = Doctor.objects.filter(queue_open=True).select_related("user")
    if doctor is not None:
        doctors = doctors.filter(pk=doctor.pk)
    for doc in doctors:
        last_seen = doc.user.last_seen_at
        minutes = int(OFFLINE_GRACE.total_seconds() // 60)
        doctor_reason = None
        patient_reason = "The doctor is no longer available, so the queue was closed"
        if doc.user.is_suspended:
            doctor_reason = "Closed automatically because your account is suspended."
        elif not doc.is_listed:
            doctor_reason = "Closed automatically because your profile is hidden from the public list."
        elif _deletion_scheduled(doc):
            doctor_reason = "Closed automatically because your account is scheduled for deletion."
        elif last_seen is None:
            doctor_reason = "Closed automatically because you logged out."
            patient_reason = "The doctor went offline, so the queue was closed"
        elif now - last_seen > OFFLINE_GRACE:
            doctor_reason = f"Closed automatically because you were offline for {minutes} minutes."
            patient_reason = "The doctor went offline, so the queue was closed"
        if doctor_reason:
            close_queue(doc, reason=patient_reason, doctor_reason=doctor_reason, by_system=True)
            count += 1

    called = Appointment.objects.filter(
        kind=ON_DEMAND, status=S.IN_PROGRESS, called_at__lt=now - CALL_JOIN_TIMEOUT,
        patient_joined_at__isnull=True, patient_in_call=False,
    )
    expired = Appointment.objects.filter(kind=ON_DEMAND, status=S.QUEUED, queued_at__lt=now - MAX_WAIT)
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
        )
        count += 1
    for appt in expired:
        cancel_entry(appt, reason="Your wait went past an hour, so your place expired",
                     by=Appointment.Party.SYSTEM, patient_title="Queue wait expired")
        count += 1
    return count

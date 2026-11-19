import logging
from datetime import datetime, timedelta
from django.utils import timezone
from notifications.models import Notification
from notifications.services import notify
from payments.constants import UNPAID_TTL_MINUTES
from .activity import log_cancelled, log_reschedule_not_accepted
from .models import Appointment, AppointmentStatusHistory

logger = logging.getLogger(__name__)

CONFIRMATION_TTL_HOURS = 24

# How many times a patient may cancel any of their own appointments within a
# calendar month before the limit blocks further cancellations until it
# refreshes on the 1st of the next month.
PATIENT_MAX_MONTHLY_CANCELLATIONS = 3

# A patient can only cancel an appointment within this many hours of paying
# for it (paid_at, or created_at for one paid as it was booked). After that it
# stays booked; the doctor can still cancel, and the patient can reschedule.
PATIENT_CANCELLATION_WINDOW_HOURS = 24


def _current_month_bounds():
    """Returns (start, end) dates of the current calendar month, where `end`
    is the 1st of the next month (exclusive upper bound / refresh date)."""
    today = timezone.localtime(timezone.now()).date()
    start = today.replace(day=1)
    end = (start + timedelta(days=32)).replace(day=1)
    return start, end


def patient_cancellation_deadline(appointment):
    """The moment after which the patient can no longer cancel this one. The
    window runs from when it was paid for: a booking request is paid only
    after the doctor accepts it, which may be a day after it was made."""
    booked = appointment.paid_at or appointment.created_at
    return booked + timedelta(hours=PATIENT_CANCELLATION_WINDOW_HOURS)


def patient_cancellation_window_open(appointment):
    return timezone.now() <= patient_cancellation_deadline(appointment)


def get_patient_cancellation_status(patient):
    """How many of the patient's monthly cancellation allowance they've used,
    across every doctor they've booked with, and when the count refreshes.

    Only paid bookings count. Withdrawing a request the patient hasn't paid
    for yet, or backing out of a checkout, isn't cancelling a booked
    appointment — and neither is leaving a "Consult now" queue."""
    from django.db.models import Q
    from payments.models import Payment

    start, end = _current_month_bounds()
    used = AppointmentStatusHistory.objects.filter(
        # is_paid is cleared again by a refund, so also ask whether money moved.
        Q(appointment__is_paid=True)
        | Q(appointment__payments__status__in=[
            Payment.Status.PAID, Payment.Status.REFUND_PENDING, Payment.Status.REFUNDED,
        ]),
        appointment__patient=patient,
        changed_by=patient.user,
        new_status=Appointment.Status.CANCELLED,
        changed_at__date__gte=start,
        changed_at__date__lt=end,
    ).exclude(
        old_status__in=[Appointment.Status.PENDING_PAYMENT, Appointment.Status.QUEUED],
    ).distinct().count()
    remaining = max(PATIENT_MAX_MONTHLY_CANCELLATIONS - used, 0)
    return {
        "used": used,
        "max": PATIENT_MAX_MONTHLY_CANCELLATIONS,
        "remaining": remaining,
        "limit_reached": used >= PATIENT_MAX_MONTHLY_CANCELLATIONS,
        "refreshes_at": end,
        "window_hours": PATIENT_CANCELLATION_WINDOW_HOURS,
    }


def expire_stale_pending_payment(doctor=None):
    """Releases unpaid booking holds older than the unpaid TTL, freeing
    their slot. An unfinished booking leaves no record, so the hold is
    deleted rather than cancelled (see booking_holds.py). Scope to a single
    doctor (cheap, called inline from booking reads) by passing `doctor`, or
    leave it unscoped for the periodic sweep."""
    from .booking_holds import discard_booking_hold

    cutoff = timezone.now() - timedelta(minutes=UNPAID_TTL_MINUTES)
    stale = Appointment.objects.filter(status=Appointment.Status.PENDING_PAYMENT, created_at__lt=cutoff)
    if doctor is not None:
        stale = stale.filter(doctor=doctor)
    return sum(1 for appt in stale if discard_booking_hold(appt))


def _aware(dt):
    return timezone.make_aware(dt, timezone.get_current_timezone()) if timezone.is_naive(dt) else dt


def appointment_start(appointment):
    return _aware(datetime.combine(appointment.schedule_date, appointment.schedule_time))


def appointment_end(appointment):
    return appointment_start(appointment) + timedelta(minutes=appointment.duration_minutes)


def doctor_no_show_at(appointment):
    """When an unstarted confirmed session counts as a doctor no-show."""
    from .scheduling import no_show_deadline
    return no_show_deadline(appointment)


def patient_no_show_available_at(appointment):
    """When the doctor may mark a patient who never joined as a no-show."""
    from payments.policy import patient_no_show_grace
    return appointment_start(appointment) + patient_no_show_grace()


def patient_has_joined(appointment):
    return bool(appointment.patient_joined_at or appointment.patient_in_call)


def expire_stale_pending_confirmation(doctor=None):
    """Step 2 Path B: Auto-expiration
    If an appointment in PENDING_CONFIRMATION (with is_reschedule=False)
    is not confirmed by the doctor within 24 hours of creation OR its
    scheduled start time has passed, it is cancelled. A booking request
    hasn't been paid for, so nothing is owed; one paid before payment moved
    after the doctor's answer is refunded automatically."""
    from payments.models import RefundRequest
    from payments.refunds import open_refund, patient_refund_note
    from .booking_holds import drop_booking_intake

    now = timezone.now()
    created_cutoff = now - timedelta(hours=CONFIRMATION_TTL_HOURS)

    stale = Appointment.objects.filter(
        status=Appointment.Status.PENDING_CONFIRMATION,
        is_reschedule=False,
    )
    if doctor is not None:
        stale = stale.filter(doctor=doctor)

    count = 0
    for appt in stale:
        if not (now >= appointment_start(appt) or appt.created_at < created_cutoff):
            continue

        refund_reason = "Booking confirmation request expired without doctor review"
        appt.status = Appointment.Status.CANCELLED
        appt.cancellation_reason = refund_reason
        appt.cancelled_by = Appointment.Party.SYSTEM
        appt.save(update_fields=["status", "cancellation_reason", "cancelled_by", "updated_at"])

        AppointmentStatusHistory.objects.create(
            appointment=appt,
            changed_by=None,
            old_status=Appointment.Status.PENDING_CONFIRMATION,
            new_status=Appointment.Status.CANCELLED,
            reason="Request expired without doctor confirmation",
        )
        log_cancelled(
            appt, Appointment.Party.SYSTEM, "The doctor didn't confirm the booking in time", unpaid=not appt.is_paid
        )
        if not appt.is_paid:
            drop_booking_intake(appt)

        refund_request = open_refund(
            appt,
            reason=refund_reason,
            reason_code=RefundRequest.ReasonCode.BOOKING_EXPIRED,
            cancelled_by=RefundRequest.CancelledBy.SYSTEM,
        )

        notify(
            recipient=appt.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Appointment request expired",
            body=f"Your booking on {appt.schedule_date} was not confirmed in time and has been cancelled. {patient_refund_note(refund_request)}".strip(),
            link="/appointments",
            related_appointment=appt,
        )
        notify(
            recipient=appt.doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Appointment request expired",
            body=f"The unconfirmed appointment on {appt.schedule_date} with {appt.patient.user.get_full_name()} expired and was cancelled.",
            link="/appointments",
            related_appointment=appt,
        )
        count += 1

    return count


# Bookings that wait on the doctor or on the patient's payment: they hold a
# time, but nothing has been paid for them yet.
UNPAID_REQUEST_STATUSES = [Appointment.Status.PENDING_CONFIRMATION, Appointment.Status.AWAITING_PAYMENT]


def unpaid_booking_requests(patient):
    return Appointment.objects.filter(
        patient=patient,
        kind=Appointment.Kind.SCHEDULED,
        is_paid=False,
        is_reschedule=False,
        status__in=UNPAID_REQUEST_STATUSES,
    )


def payment_deadline(appointment, now=None):
    """When the patient must have paid for a request the doctor just accepted:
    PAYMENT_DUE_HOURS from now, but no later than PAYMENT_DUE_BEFORE_START
    before the start — or PAYMENT_DUE_LAST_CALL before it when accepted later
    than that — and never past the start itself."""
    from payments.policy import payment_due_before_start, payment_due_last_call, payment_due_window

    now = now or timezone.now()
    start = appointment_start(appointment)
    due = min(now + payment_due_window(), start - payment_due_before_start())
    if due <= now:
        due = start - payment_due_last_call()
    if due <= now:
        due = start
    return due


def _cancel_unpaid_booking(appt, reason, history_reason):
    """Cancels a booking that was never paid for: frees its time, closes any
    unfinished payment attempt and clears the details it held."""
    from payments.models import Payment
    from .booking_holds import drop_booking_intake

    old_status = appt.status
    appt.status = Appointment.Status.CANCELLED
    appt.cancellation_reason = reason
    appt.cancelled_by = Appointment.Party.SYSTEM
    appt.save(update_fields=["status", "cancellation_reason", "cancelled_by", "updated_at"])
    appt.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED)
    drop_booking_intake(appt)
    AppointmentStatusHistory.objects.create(
        appointment=appt, changed_by=None, old_status=old_status,
        new_status=Appointment.Status.CANCELLED, reason=history_reason,
    )
    log_cancelled(appt, Appointment.Party.SYSTEM, reason, unpaid=True)


def expire_unpaid_confirmed(doctor=None):
    """An accepted request the patient didn't pay for by its payment_due_at is
    cancelled, so the doctor's time is free again. A checkout still open on
    it is closed first; one that was paid after all is marked paid instead,
    and one that can't be confirmed closed is left for the next sweep, so a
    late payment always lands on a booking (and is refunded from it)."""
    from payments.api import _mark_paid
    from payments.models import Payment
    from payments.policy import MODE_SIMULATION
    from .booking_holds import _close_checkout

    lapsed = Appointment.objects.filter(
        status=Appointment.Status.AWAITING_PAYMENT,
        is_paid=False,
        payment_due_at__lte=timezone.now(),
    ).select_related("patient__user", "doctor__user")
    if doctor is not None:
        lapsed = lapsed.filter(doctor=doctor)

    count = 0
    for appt in lapsed:
        outcome = "closed"
        for payment in appt.payments.filter(status=Payment.Status.PENDING).exclude(checkout_session_id=""):
            if payment.mode == MODE_SIMULATION:
                continue
            outcome = _close_checkout(payment)
            if outcome == "paid":
                _mark_paid(payment)
                break
            if outcome == "unknown":
                logger.warning("Kept unpaid booking %s: couldn't confirm its checkout is closed", appt.id)
                break
        if outcome != "closed":
            continue

        _cancel_unpaid_booking(
            appt,
            "Payment wasn't completed by the deadline",
            "Payment deadline passed without payment",
        )
        when = f"{appt.schedule_date} at {_time_label(appt.schedule_time)}"
        notify(
            recipient=appt.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Booking cancelled — payment not received",
            body=f"Your appointment on {when} was cancelled because it wasn't paid for by the deadline. You weren't charged.",
            link="/appointments?tab=cancelled",
            related_appointment=appt,
            is_urgent=True,
        )
        notify(
            recipient=appt.doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Booking cancelled — not paid",
            body=f"{appt.patient.user.get_full_name()} didn't pay for the appointment on {when}, so it was cancelled and the time is free again.",
            link="/appointments?tab=cancelled",
            related_appointment=appt,
        )
        count += 1
    return count


PAYMENT_REMINDER_TITLE = "Payment due soon"


def send_payment_reminders(doctor=None):
    """One reminder per accepted request, PAYMENT_REMINDER_MINUTES before its
    payment deadline, for a patient who hasn't paid yet."""
    from payments.policy import payment_reminder_lead

    now = timezone.now()
    due_soon = Appointment.objects.filter(
        status=Appointment.Status.AWAITING_PAYMENT,
        is_paid=False,
        payment_due_at__gt=now,
        payment_due_at__lte=now + payment_reminder_lead(),
    ).exclude(
        notifications__title=PAYMENT_REMINDER_TITLE,
    ).select_related("patient__user", "doctor__user")
    if doctor is not None:
        due_soon = due_soon.filter(doctor=doctor)

    count = 0
    for appt in due_soon:
        doctor_label = f"Dr. {appt.doctor.user.first_name} {appt.doctor.user.last_name}".strip()
        due = timezone.localtime(appt.payment_due_at)
        notify(
            recipient=appt.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title=PAYMENT_REMINDER_TITLE,
            body=(
                f"Pay for your appointment with {doctor_label} on {appt.schedule_date} by "
                f"{_time_label(due.time())} to keep it. Unpaid bookings are cancelled at the deadline."
            ),
            link="/appointments",
            related_appointment=appt,
            is_urgent=True,
        )
        count += 1
    return count


def _time_label(value):
    return value.strftime("%I:%M %p").lstrip("0")


def mark_doctor_no_shows(doctor=None):
    """A confirmed session the doctor still hasn't started once the grace
    period is over: the doctor didn't attend, so the patient is refunded in
    full automatically. Also covers neither side showing up — the doctor's
    absence takes priority. A doctor still in another consultation isn't
    absent: the patient is told they're running late, and the grace period
    starts when that consultation ends, up to a hard limit."""
    from payments.models import RefundRequest
    from payments.refunds import open_refund, patient_refund_note
    from .scheduling import live_session

    now = timezone.now()
    candidates = Appointment.objects.filter(
        status=Appointment.Status.CONFIRMED,
        meeting_started_at__isnull=True,
        schedule_date__lte=timezone.localdate(),
    )
    if doctor is not None:
        candidates = candidates.filter(doctor=doctor)

    count = 0
    for appt in candidates:
        if now < doctor_no_show_at(appt):
            if now >= appointment_start(appt) and live_session(appt.doctor, exclude_appointment_id=appt.id):
                _notify_running_late(appt)
            continue
        reason = "The doctor did not start the session within the grace period"
        appt.status = Appointment.Status.DOCTOR_NO_SHOW
        appt.cancellation_reason = reason
        appt.cancelled_by = Appointment.Party.SYSTEM
        appt.save(update_fields=["status", "cancellation_reason", "cancelled_by", "updated_at"])
        AppointmentStatusHistory.objects.create(
            appointment=appt, changed_by=None,
            old_status=Appointment.Status.CONFIRMED,
            new_status=Appointment.Status.DOCTOR_NO_SHOW,
            reason=reason,
        )
        refund_request = open_refund(
            appt,
            reason=reason,
            reason_code=RefundRequest.ReasonCode.DOCTOR_NO_SHOW,
            cancelled_by=RefundRequest.CancelledBy.SYSTEM,
        )
        notify(
            recipient=appt.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Your doctor didn't join",
            body=f"Dr. {appt.doctor.user.get_full_name()} didn't start your {appt.schedule_date} session in time. {patient_refund_note(refund_request)}".strip(),
            link="/appointments?tab=cancelled",
            related_appointment=appt,
            is_urgent=True,
        )
        notify(
            recipient=appt.doctor.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Missed session",
            body=f"You didn't start the {appt.schedule_date} session with {appt.patient.user.get_full_name()} in time. It was recorded as a doctor no-show and the patient was refunded.",
            link="/appointments?tab=cancelled",
            related_appointment=appt,
            is_urgent=True,
        )
        count += 1
    return count


def _notify_running_late(appointment):
    """Tells a booked patient, once, that their doctor is still with someone."""
    from payments.policy import doctor_late_limit

    title = "Your doctor is running late"
    link = f"/room/{appointment.id}"
    patient = appointment.patient.user
    if Notification.objects.filter(recipient=patient, title=title, link=link).exists():
        return
    limit = timezone.localtime(appointment_start(appointment) + doctor_late_limit())
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
        title=title,
        body=(
            f"Dr. {appointment.doctor.user.get_full_name()} is finishing another consultation and will start yours "
            f"next. If it hasn't started by {limit.strftime('%I:%M %p').lstrip('0')}, you'll be refunded in full."
        ),
        link=link,
        related_appointment=appointment,
        is_urgent=True,
    )


def expire_unanswered_reschedules(doctor=None):
    """Pending reschedules nobody answered:
    - asked by the patient, doctor never replied by the original start time:
      it reverts to the original slot (and the doctor no-show rule then
      applies to that slot).
    - proposed by the doctor, patient never replied by whichever time comes
      first: treated as the doctor cancelling, refunded automatically."""
    from payments.models import RefundRequest
    from payments.refunds import open_refund, patient_refund_note

    now = timezone.now()
    pending = Appointment.objects.filter(status=Appointment.Status.PENDING_CONFIRMATION, is_reschedule=True)
    if doctor is not None:
        pending = pending.filter(doctor=doctor)

    count = 0
    for appt in pending:
        original_start = appointment_start(appt)
        if appt.reschedule_requested_by == Appointment.Party.DOCTOR:
            proposed_start = original_start
            if appt.reschedule_date and appt.reschedule_time:
                proposed_start = _aware(datetime.combine(appt.reschedule_date, appt.reschedule_time))
            if now < min(original_start, proposed_start):
                continue
            reason = "The patient did not answer the doctor's proposed new time"
            appt.status = Appointment.Status.CANCELLED
            appt.is_reschedule = False
            appt.cancellation_reason = reason
            appt.cancelled_by = Appointment.Party.DOCTOR
            appt.save(update_fields=["status", "is_reschedule", "cancellation_reason", "cancelled_by", "updated_at"])
            AppointmentStatusHistory.objects.create(
                appointment=appt, changed_by=None,
                old_status=Appointment.Status.PENDING_CONFIRMATION,
                new_status=Appointment.Status.CANCELLED,
                reason=reason,
            )
            log_cancelled(appt, Appointment.Party.SYSTEM, "You didn't answer the doctor's proposed new time in time")
            refund_request = open_refund(
                appt,
                reason=reason,
                reason_code=RefundRequest.ReasonCode.DOCTOR_RESCHEDULE_UNANSWERED,
                cancelled_by=RefundRequest.CancelledBy.DOCTOR,
            )
            notify(
                recipient=appt.patient.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"Your doctor's proposed new time wasn't answered in time, so the appointment was cancelled. {patient_refund_note(refund_request)}".strip(),
                link="/appointments?tab=cancelled",
                related_appointment=appt,
                is_urgent=True,
            )
            notify(
                recipient=appt.doctor.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Proposed time not answered",
                body=f"{appt.patient.user.get_full_name()} didn't answer your proposed new time, so the appointment was cancelled and refunded.",
                link="/appointments?tab=cancelled",
                related_appointment=appt,
            )
        else:
            if now < original_start:
                continue
            asked_date, asked_time = appt.reschedule_date, appt.reschedule_time
            appt.status = Appointment.Status.CONFIRMED
            appt.is_reschedule = False
            appt.reschedule_date = None
            appt.reschedule_time = None
            appt.reschedule_reason = ""
            appt.reschedule_requested_by = ""
            appt.save()
            AppointmentStatusHistory.objects.create(
                appointment=appt, changed_by=None,
                old_status=Appointment.Status.PENDING_CONFIRMATION,
                new_status=Appointment.Status.CONFIRMED,
                reason="Reschedule request not answered before the original time; kept the original slot",
            )
            log_reschedule_not_accepted(appt, asked_date, asked_time, expired=True)
            for user, body in (
                (appt.patient.user, f"Your reschedule request wasn't answered in time, so your appointment stays at the original time ({appt.schedule_date} {appt.schedule_time.strftime('%I:%M %p').lstrip('0')})."),
                (appt.doctor.user, f"{appt.patient.user.get_full_name()}'s reschedule request expired; the appointment stays at its original time and is starting now."),
            ):
                notify(
                    recipient=user,
                    notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
                    title="Reschedule request expired",
                    body=body,
                    link="/appointments",
                    related_appointment=appt,
                    is_urgent=True,
                )
        count += 1
    return count


def finish_session(appointment, *, changed_by=None, reason="Meeting ended"):
    """Closes an in-progress session as COMPLETED when the patient joined,
    or PATIENT_NO_SHOW when they never did, and starts the earning's release
    clock either way."""
    from payments.services import schedule_earning_release
    from telehealth.services import delete_room_for_appointment

    old_status = appointment.status
    completed = patient_has_joined(appointment)
    appointment.status = Appointment.Status.COMPLETED if completed else Appointment.Status.PATIENT_NO_SHOW
    appointment.meeting_ended_at = timezone.now()
    appointment.doctor_in_call = False
    appointment.patient_in_call = False
    if not completed:
        appointment.cancelled_by = Appointment.Party.PATIENT
        appointment.cancellation_reason = "The patient did not join the session"
    appointment.save()
    delete_room_for_appointment(appointment)
    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=changed_by,
        old_status=old_status,
        new_status=appointment.status,
        reason=reason if completed else f"{reason}: the patient never joined",
    )
    schedule_earning_release(appointment)
    return appointment


def auto_complete_sessions(doctor=None):
    """Closes sessions nobody ended: once both sides have left and the
    buffer after the booked end has passed, or after the hard limit
    regardless (a crashed browser can leave a presence flag stuck on)."""
    from payments.policy import auto_complete_buffer, auto_complete_hard_limit

    now = timezone.now()
    live = Appointment.objects.filter(status=Appointment.Status.IN_PROGRESS)
    if doctor is not None:
        live = live.filter(doctor=doctor)

    count = 0
    for appt in live:
        end = appointment_end(appt)
        if appt.meeting_started_at:
            end = max(end, appt.meeting_started_at + timedelta(minutes=appt.duration_minutes))
        someone_in_call = appt.doctor_in_call or appt.patient_in_call
        if now >= end + auto_complete_hard_limit() or (now >= end + auto_complete_buffer() and not someone_in_call):
            finish_session(appt, reason="Session closed automatically after its scheduled end")
            count += 1
    return count


def run_all_sweeps(doctor=None):
    """Every time-based rule, in dependency order. Called lazily from the
    appointment list/detail reads (there is no scheduler on the free hosting
    plan), from POST /appointments/sweeps/run and from
    `manage.py run_payment_sweeps`."""
    from accounts.deletion import delete_due_accounts
    from payments.refunds import sync_open_refunds
    from payments.services import release_due_earnings
    from .queue import sweep_queues

    return {
        "queue": sweep_queues(doctor),
        "expired_unpaid": expire_stale_pending_payment(doctor),
        "expired_unconfirmed": expire_stale_pending_confirmation(doctor),
        "payment_reminders": send_payment_reminders(doctor),
        "expired_unpaid_confirmed": expire_unpaid_confirmed(doctor),
        "expired_reschedules": expire_unanswered_reschedules(doctor),
        "doctor_no_shows": mark_doctor_no_shows(doctor),
        "auto_completed": auto_complete_sessions(doctor),
        "earnings_released": release_due_earnings(),
        "refunds_checked": sync_open_refunds(),
        # Last: the rules above are what settle what a deletion waits for.
        "accounts_deleted": delete_due_accounts(),
    }

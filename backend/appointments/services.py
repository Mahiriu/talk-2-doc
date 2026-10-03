from datetime import datetime, timedelta
from django.utils import timezone
from notifications.models import Notification
from notifications.services import notify
from payments.constants import UNPAID_TTL_MINUTES
from payments.models import Payment
from .models import Appointment, AppointmentStatusHistory

CONFIRMATION_TTL_HOURS = 24

# How many times a patient may cancel any of their own appointments within a
# calendar week (Monday-Sunday) before the limit blocks further cancellations
# until it refreshes the following Monday.
PATIENT_MAX_WEEKLY_CANCELLATIONS = 3


def _current_week_bounds():
    """Returns (start, end) dates of the current Monday-Sunday week, where
    `end` is the following Monday (exclusive upper bound / refresh date)."""
    today = timezone.localtime(timezone.now()).date()
    start = today - timedelta(days=today.weekday())
    end = start + timedelta(days=7)
    return start, end


def get_patient_cancellation_status(patient):
    """How many of the patient's weekly cancellation allowance they've used,
    across every doctor they've booked with, and when the count refreshes.

    Backing out of an unpaid booking (old_status pending_payment) doesn't
    count — that's abandoning a checkout, not cancelling a booked
    appointment."""
    start, end = _current_week_bounds()
    used = AppointmentStatusHistory.objects.filter(
        appointment__patient=patient,
        changed_by=patient.user,
        new_status=Appointment.Status.CANCELLED,
        changed_at__date__gte=start,
        changed_at__date__lt=end,
    ).exclude(old_status=Appointment.Status.PENDING_PAYMENT).count()
    remaining = max(PATIENT_MAX_WEEKLY_CANCELLATIONS - used, 0)
    return {
        "used": used,
        "max": PATIENT_MAX_WEEKLY_CANCELLATIONS,
        "remaining": remaining,
        "limit_reached": used >= PATIENT_MAX_WEEKLY_CANCELLATIONS,
        "refreshes_at": end,
    }


def expire_stale_pending_payment(doctor=None):
    """Cancels pending_payment appointments older than the unpaid TTL, freeing
    their slot. Scope to a single doctor (cheap, called inline from booking
    reads) by passing `doctor`, or leave it unscoped for the periodic sweep."""
    cutoff = timezone.now() - timedelta(minutes=UNPAID_TTL_MINUTES)
    stale = Appointment.objects.filter(status=Appointment.Status.PENDING_PAYMENT, created_at__lt=cutoff)
    if doctor is not None:
        stale = stale.filter(doctor=doctor)

    count = 0
    for appt in stale:
        appt.status = Appointment.Status.CANCELLED
        appt.cancellation_reason = "Payment not completed in time"
        appt.save(update_fields=["status", "cancellation_reason", "updated_at"])

        AppointmentStatusHistory.objects.create(
            appointment=appt, changed_by=None,
            old_status=Appointment.Status.PENDING_PAYMENT,
            new_status=Appointment.Status.CANCELLED,
            reason="Payment not completed in time",
        )
        appt.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED)

        notify(
            recipient=appt.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Booking cancelled",
            body=f"Your unpaid booking on {appt.schedule_date} was cancelled because payment wasn't completed.",
            link="/appointments",
        )
        count += 1

    return count


def expire_stale_pending_confirmation(doctor=None):
    """Step 2 Path B: Auto-expiration
    If an appointment in PENDING_CONFIRMATION (with is_reschedule=False)
    is not confirmed by the doctor within 24 hours of creation OR its scheduled start time has passed:
    - System triggers AUTO-REFUND TRIGGERED.
    - Gateway releases funds back to patient's payment channel.
    - Final Status: CANCELED_REFUNDED."""
    from payments.services import process_gateway_refund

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
        appt_start_dt = datetime.combine(appt.schedule_date, appt.schedule_time)
        if timezone.is_naive(appt_start_dt):
            appt_start_dt = timezone.make_aware(appt_start_dt, timezone.get_current_timezone())
        is_past_time = now >= appt_start_dt
        is_past_ttl = appt.created_at < created_cutoff

        if is_past_time or is_past_ttl:
            process_gateway_refund(appt, reason="Auto-refund: Doctor confirmation request expired")
            appt.status = Appointment.Status.CANCELED_REFUNDED
            appt.cancellation_reason = "Confirmation request expired without doctor review"
            appt.is_paid = False
            appt.save(update_fields=["status", "cancellation_reason", "is_paid", "updated_at"])

            AppointmentStatusHistory.objects.create(
                appointment=appt,
                changed_by=None,
                old_status=Appointment.Status.PENDING_CONFIRMATION,
                new_status=Appointment.Status.CANCELED_REFUNDED,
                reason="Request expired without doctor confirmation (auto-refunded)",
            )

            patient_name = appt.patient.user.get_full_name()

            notify(
                recipient=appt.patient.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment request expired & refunded",
                body=f"Your booking on {appt.schedule_date} was not confirmed in time. A full refund has been released back to your payment account.",
                link="/appointments",
            )
            notify(
                recipient=appt.doctor.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment request expired",
                body=f"The unconfirmed appointment on {appt.schedule_date} with {patient_name} expired and was automatically refunded.",
                link="/appointments",
            )
            count += 1

    return count

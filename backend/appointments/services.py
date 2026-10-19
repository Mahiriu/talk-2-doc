from datetime import datetime, timedelta
from django.utils import timezone
from notifications.models import Notification
from notifications.services import notify
from payments.constants import UNPAID_TTL_MINUTES
from payments.models import Payment
from .models import Appointment, AppointmentStatusHistory

CONFIRMATION_TTL_HOURS = 24

# How many times a patient may cancel any of their own appointments within a
# calendar month before the limit blocks further cancellations until it
# refreshes on the 1st of the next month.
PATIENT_MAX_MONTHLY_CANCELLATIONS = 3

# A patient can only cancel an appointment within this many hours of booking
# it (its created_at). After that it stays booked; the doctor can still
# cancel, and the patient can still reschedule.
PATIENT_CANCELLATION_WINDOW_HOURS = 24


def _current_month_bounds():
    """Returns (start, end) dates of the current calendar month, where `end`
    is the 1st of the next month (exclusive upper bound / refresh date)."""
    today = timezone.localtime(timezone.now()).date()
    start = today.replace(day=1)
    end = (start + timedelta(days=32)).replace(day=1)
    return start, end


def patient_cancellation_deadline(appointment):
    """The moment after which the patient can no longer cancel this one."""
    return appointment.created_at + timedelta(hours=PATIENT_CANCELLATION_WINDOW_HOURS)


def patient_cancellation_window_open(appointment):
    return timezone.now() <= patient_cancellation_deadline(appointment)


def get_patient_cancellation_status(patient):
    """How many of the patient's monthly cancellation allowance they've used,
    across every doctor they've booked with, and when the count refreshes.

    Backing out of an unpaid booking (old_status pending_payment) doesn't
    count — that's abandoning a checkout, not cancelling a booked
    appointment."""
    start, end = _current_month_bounds()
    used = AppointmentStatusHistory.objects.filter(
        appointment__patient=patient,
        changed_by=patient.user,
        new_status=Appointment.Status.CANCELLED,
        changed_at__date__gte=start,
        changed_at__date__lt=end,
    ).exclude(old_status=Appointment.Status.PENDING_PAYMENT).count()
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
    - Creates a pending refund request for admin review.
    - Status updates to CANCELLED."""
    from payments.models import RefundRequest
    from payments.services import create_refund_request
    from accounts.models import User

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
            refund_reason = "Booking confirmation request expired without doctor review"
            refund_request = None
            has_paid_payment = appt.payments.filter(
                status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
            ).exists()
            if appt.is_paid or has_paid_payment:
                refund_request = create_refund_request(
                    appt,
                    reason=refund_reason,
                    cancelled_by=RefundRequest.CancelledBy.SYSTEM,
                    reason_code=RefundRequest.ReasonCode.BOOKING_EXPIRED,
                )

            appt.status = Appointment.Status.CANCELLED
            appt.cancellation_reason = refund_reason
            appt.save(update_fields=["status", "cancellation_reason", "updated_at"])

            AppointmentStatusHistory.objects.create(
                appointment=appt,
                changed_by=None,
                old_status=Appointment.Status.PENDING_CONFIRMATION,
                new_status=Appointment.Status.CANCELLED,
                reason="Request expired without doctor confirmation (refund pending admin approval)",
            )

            patient_name = appt.patient.user.get_full_name()

            if refund_request:
                patient_body = (
                    f"Your booking on {appt.schedule_date} was not confirmed in time. "
                    f"A refund request has been created and is pending admin approval."
                )
            else:
                patient_body = f"Your booking on {appt.schedule_date} was not confirmed in time and has been cancelled."

            notify(
                recipient=appt.patient.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment request expired",
                body=patient_body,
                link="/appointments",
            )
            notify(
                recipient=appt.doctor.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment request expired",
                body=f"The unconfirmed appointment on {appt.schedule_date} with {patient_name} expired and was cancelled.",
                link="/appointments",
            )

            if refund_request:
                fee_label = f"₱{refund_request.amount}" if refund_request.currency == "PHP" else f"{refund_request.currency} {refund_request.amount}"
                for staff_user in User.objects.filter(role=User.Role.STAFF):
                    notify(
                        recipient=staff_user,
                        notification_type=Notification.NotificationType.REFUND_REQUESTED,
                        title="Refund requested (Booking expired)",
                        body=f"Appointment #{appt.id} with Dr. {appt.doctor.user.get_full_name()} expired without confirmation. Refund of {fee_label} is pending review.",
                        link=f"/admin-refunds/{refund_request.id}",
                        is_urgent=True,
                    )

            count += 1

    return count

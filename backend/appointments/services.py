from datetime import timedelta
from django.utils import timezone
from notifications.models import Notification
from notifications.services import notify
from payments.constants import UNPAID_TTL_MINUTES
from payments.models import Payment
from .models import Appointment, AppointmentStatusHistory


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

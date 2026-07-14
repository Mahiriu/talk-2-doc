from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone
from appointments.models import Appointment, AppointmentStatusHistory
from notifications.models import Notification
from notifications.services import notify
from payments.models import Payment

UNPAID_TTL_MINUTES = 15 # how long an unpaid booking may hold its slot

class Command(BaseCommand):
    help = "Cancel pending_payment appointments older than the unpaid TTL, freeing their slot."

    def handle(self, *args, **options):
        cutoff = timezone.now() - timedelta(minutes=UNPAID_TTL_MINUTES)
        stale = Appointment.objects.filter(
            status=Appointment.Status.PENDING_PAYMENT,
            created_at__lt=cutoff,
        )

        count=0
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
        
        self.stdout.write(self.style.SUCCESS(f"Expired {count} unpaid appointment(s)."))


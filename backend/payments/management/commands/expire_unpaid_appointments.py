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
        stale = Appointment.objects.filter
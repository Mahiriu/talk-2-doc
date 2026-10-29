from django.core.management.base import BaseCommand
from appointments.services import expire_stale_pending_payment


class Command(BaseCommand):
    help = "Release (delete) unpaid booking holds older than the unpaid TTL, freeing their slot."

    def handle(self, *args, **options):
        count = expire_stale_pending_payment()
        self.stdout.write(self.style.SUCCESS(f"Expired {count} unpaid appointment(s)."))

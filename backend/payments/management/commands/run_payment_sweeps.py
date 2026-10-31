from django.core.management.base import BaseCommand

from appointments.services import run_all_sweeps


class Command(BaseCommand):
    help = (
        "Applies every time-based payment rule now: expires unpaid and unconfirmed "
        "bookings, unanswered reschedules and doctor no-shows (with automatic refunds), "
        "auto-completes abandoned sessions, releases held earnings, checks in-flight "
        "refunds with PayMongo and carries out account deletions that are due. Safe to "
        "run as often as you like."
    )

    def handle(self, *args, **options):
        results = run_all_sweeps()
        for name, count in results.items():
            self.stdout.write(f"{name}: {count}")

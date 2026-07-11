import re

from django.core.management.base import BaseCommand
from django.db.models import Q

from accounts.models import User

# Names known to be placeholder/joke test data rather than real registrations
# (seen in screenshots of doctor/patient listings that shouldn't have shipped).
KNOWN_JUNK_NAMES = [
    "mcstuffin",
    "gininaw",
    "asikaso",
    "moretti",
    "nigga",
]


class Command(BaseCommand):
    help = (
        "Deletes User accounts that look like placeholder/test data (e.g. "
        "first/last name containing 'test', or matching a known list of "
        "joke names). Runs as a dry-run by default; pass --apply to delete."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Actually delete the matched accounts. Without this flag, only previews them.",
        )

    def handle(self, *args, **options):
        name_filter = Q(first_name__iregex=r"\btest\b") | Q(last_name__iregex=r"\btest\b")
        for junk in KNOWN_JUNK_NAMES:
            name_filter |= Q(first_name__icontains=junk) | Q(last_name__icontains=junk)

        matches = User.objects.filter(name_filter).exclude(is_superuser=True)

        if not matches.exists():
            self.stdout.write("No junk/test accounts found.")
            return

        self.stdout.write(f"Found {matches.count()} matching account(s):")
        for user in matches:
            self.stdout.write(f"  - id={user.id} role={user.role} name={user.first_name!r} {user.last_name!r} email={user.email}")

        if not options["apply"]:
            self.stdout.write(self.style.WARNING("Dry run only — re-run with --apply to delete these accounts."))
            return

        count = matches.count()
        matches.delete()
        self.stdout.write(self.style.SUCCESS(f"Deleted {count} account(s)."))

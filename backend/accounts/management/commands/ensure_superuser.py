import os

from django.core.management.base import BaseCommand

from accounts.models import User


class Command(BaseCommand):
    help = (
        "Idempotently creates a staff superuser from DJANGO_SUPERUSER_USERNAME/"
        "_EMAIL/_PASSWORD env vars, if one doesn't already exist. Safe to run "
        "on every deploy (e.g. from a Render buildCommand) since it no-ops "
        "once the account exists."
    )

    def handle(self, *args, **options):
        username = os.getenv("DJANGO_SUPERUSER_USERNAME")
        email = os.getenv("DJANGO_SUPERUSER_EMAIL")
        password = os.getenv("DJANGO_SUPERUSER_PASSWORD")

        if not (username and email and password):
            self.stdout.write("DJANGO_SUPERUSER_* env vars not set — skipping.")
            return

        if User.objects.filter(username=username).exists():
            self.stdout.write(f"Superuser {username!r} already exists — skipping.")
            return

        User.objects.create_superuser(
            username=username,
            email=email,
            password=password,
            role=User.Role.STAFF,
            is_verified=True,
        )
        self.stdout.write(self.style.SUCCESS(f"Created superuser {username!r}."))

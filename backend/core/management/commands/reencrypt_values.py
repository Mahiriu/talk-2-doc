"""Moves encrypted values onto the current ENCRYPTION_KEY.

    python manage.py reencrypt_values           # report only, changes nothing
    python manage.py reencrypt_values --apply   # re-encrypt and save

Values saved before ENCRYPTION_KEY was set were encrypted with the old
built-in key (core.encryption.DEV_KEY), which is public. This re-encrypts
them with ENCRYPTION_KEY, and also encrypts any of these values that were
saved as plain text. Values already on ENCRYPTION_KEY are left alone, so it
is safe to run more than once.

Covers the EMR fields in Emr.ENCRYPTED_FIELDS (and their copies kept in each
EMR revision) and doctor payout account numbers. Take a backup before
running it with --apply.
"""
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from core.encryption import DEV_KEY, PREFIX
from medical_records.models import Emr, EmrRevision
from payments.models import DoctorPayoutDetail, Payout

# (model, field) pairs holding one encrypted string each.
COLUMNS = [(Emr, name) for name in Emr.ENCRYPTED_FIELDS] + [
    (DoctorPayoutDetail, "account_number"),
    (Payout, "account_number"),
]


class Command(BaseCommand):
    help = "Re-encrypt values still on the old built-in key (or stored as plain text) with ENCRYPTION_KEY."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Save the changes (without it, only report).")

    def handle(self, *args, apply, **options):
        key = (settings.ENCRYPTION_KEY or "").strip()
        if not key:
            raise CommandError("ENCRYPTION_KEY is not set - there is no key to move the values to.")
        try:
            current = Fernet(key.encode("utf-8"))
        except ValueError:
            raise CommandError("ENCRYPTION_KEY is not a valid Fernet key.") from None
        if key.encode("utf-8") == DEV_KEY:
            raise CommandError("ENCRYPTION_KEY is the old built-in key. Set a new one first.")
        self.current = current
        self.legacy = Fernet(DEV_KEY)
        self.unreadable = []

        with transaction.atomic():
            for model, field in COLUMNS:
                self._column(model, field, apply)
            self._revisions(apply)

        if self.unreadable:
            self.stdout.write(self.style.WARNING(
                "Could not decrypt with either key (left unchanged): " + ", ".join(self.unreadable)
            ))
        if apply:
            self.stdout.write(self.style.SUCCESS("Saved."))
        else:
            self.stdout.write("Nothing was changed. Run again with --apply to save.")

    def _convert(self, value, where):
        """New stored value, or None if the value needs no change.
        Returns (new_value, kind) with kind "legacy" or "plain"."""
        if not value:
            return None, None
        if not value.startswith(PREFIX):
            return self._encrypt(value), "plain"
        token = value[len(PREFIX):].encode("utf-8")
        try:
            self.current.decrypt(token)
            return None, None
        except InvalidToken:
            pass
        try:
            plain = self.legacy.decrypt(token).decode("utf-8")
        except InvalidToken:
            self.unreadable.append(where)
            return None, None
        return self._encrypt(plain), "legacy"

    def _encrypt(self, plain):
        return PREFIX + self.current.encrypt(plain.encode("utf-8")).decode("utf-8")

    def _report(self, label, counts, apply):
        verb = "re-encrypted" if apply else "to re-encrypt"
        self.stdout.write(
            f"{label}: {counts['legacy']} on the old key, {counts['plain']} plain text ({verb})"
        )

    def _column(self, model, field, apply):
        counts = {"legacy": 0, "plain": 0}
        rows = model.objects.exclude(**{field: ""}).values_list("pk", field)
        for pk, value in rows.iterator():
            new, kind = self._convert(value, f"{model._meta.db_table}#{pk}")
            if new is None:
                continue
            counts[kind] += 1
            if apply:
                # update() skips auto_now, so "last edited" dates stay as they are.
                model.objects.filter(pk=pk).update(**{field: new})
        self._report(f"{model._meta.db_table}.{field}", counts, apply)

    def _revisions(self, apply):
        counts = {name: {"legacy": 0, "plain": 0} for name in Emr.ENCRYPTED_FIELDS}
        for pk, snap in EmrRevision.objects.values_list("pk", "snapshot").iterator():
            if not isinstance(snap, dict):
                continue
            changes = {}
            for name in Emr.ENCRYPTED_FIELDS:
                new, kind = self._convert(snap.get(name) or "", f"medical_records_emrrevision#{pk}.{name}")
                if new is not None:
                    changes[name] = new
                    counts[name][kind] += 1
            if changes and apply:
                EmrRevision.objects.filter(pk=pk).update(snapshot={**snap, **changes})
        for name in Emr.ENCRYPTED_FIELDS:
            self._report(f"medical_records_emrrevision.snapshot.{name}", counts[name], apply)

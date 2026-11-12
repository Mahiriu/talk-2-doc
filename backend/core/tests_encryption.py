import io
from datetime import date

from cryptography.fernet import Fernet
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase, override_settings

from accounts.models import Doctor, Patient, User
from core.encryption import DEV_KEY, PREFIX, decrypt_value, encrypt_value
from medical_records.models import Emr, EmrRevision
from medical_records.versions import changes_between, record_revision
from payments.models import DoctorPayoutDetail, Payout

KEY = Fernet.generate_key().decode()


def legacy_encrypt(plain):
    return PREFIX + Fernet(DEV_KEY).encrypt(plain.encode()).decode()


class EncryptionTests(SimpleTestCase):
    @override_settings(ENCRYPTION_KEY=KEY, DEBUG=False)
    def test_round_trip_with_key(self):
        stored = encrypt_value("note")
        self.assertTrue(stored.startswith(PREFIX))
        self.assertEqual(Fernet(KEY).decrypt(stored[len(PREFIX):].encode()), b"note")
        self.assertEqual(decrypt_value(stored), "note")

    @override_settings(ENCRYPTION_KEY="", DEBUG=False)
    def test_production_without_key_refuses(self):
        with self.assertRaises(ImproperlyConfigured):
            encrypt_value("note")
        with self.assertRaises(ImproperlyConfigured):
            decrypt_value(legacy_encrypt("note"))

    @override_settings(ENCRYPTION_KEY=DEV_KEY.decode())
    def test_dev_key_reads_old_values(self):
        # What local development (DEBUG=True, no ENCRYPTION_KEY) gets from settings.
        self.assertEqual(decrypt_value(legacy_encrypt("note")), "note")

    @override_settings(ENCRYPTION_KEY=KEY, DEBUG=False)
    def test_old_key_no_longer_accepted(self):
        stored = legacy_encrypt("note")
        with self.assertLogs("core.encryption", "ERROR"):
            self.assertEqual(decrypt_value(stored), stored)

    @override_settings(ENCRYPTION_KEY=KEY)
    def test_plain_and_empty_pass_through(self):
        self.assertEqual(decrypt_value("plain"), "plain")
        self.assertEqual(encrypt_value(""), "")
        self.assertEqual(decrypt_value(""), "")


@override_settings(ENCRYPTION_KEY=KEY, DEBUG=False)
class ReencryptCommandTests(TestCase):
    def setUp(self):
        doc_user = User.objects.create_user(username="d", email="d@t.com", password="x", role=User.Role.DOCTOR)
        pat_user = User.objects.create_user(username="p", email="p@t.com", password="x", role=User.Role.PATIENT)
        self.doctor = Doctor.objects.create(user=doc_user, verification_status=True)
        self.patient = Patient.objects.create(user=pat_user)

    def _emr(self, notes):
        return Emr.objects.create(doctor=self.doctor, patient=self.patient, name="R", visit_date=date(2026, 1, 1), notes=notes)

    def _run(self, *args):
        out = io.StringIO()
        call_command("reencrypt_values", *args, stdout=out)
        return out.getvalue()

    def test_dry_run_changes_nothing(self):
        stored = legacy_encrypt("old note")
        emr = self._emr(stored)
        out = self._run()
        self.assertIn("medical_records_emr.notes: 1 on the old key, 0 plain text", out)
        emr.refresh_from_db()
        self.assertEqual(emr.notes, stored)

    def test_apply_moves_everything_to_current_key(self):
        legacy = self._emr(legacy_encrypt("old note"))
        plain = self._emr("plain note")
        current_value = encrypt_value("new note")
        current = self._emr(current_value)
        empty = self._emr("")
        detail = DoctorPayoutDetail.objects.create(
            doctor=self.doctor, method=DoctorPayoutDetail.Method.GCASH, account_number=legacy_encrypt("0917"),
        )
        payout = Payout.objects.create(doctor=self.doctor, amount=100, account_number=legacy_encrypt("0917"))

        out = self._run("--apply")
        self.assertIn("Saved.", out)

        for obj in (legacy, plain, current, empty, detail, payout):
            obj.refresh_from_db()
        self.assertEqual(decrypt_value(legacy.notes), "old note")
        self.assertTrue(plain.notes.startswith(PREFIX))
        self.assertEqual(decrypt_value(plain.notes), "plain note")
        self.assertEqual(current.notes, current_value)  # untouched
        self.assertEqual(empty.notes, "")
        self.assertEqual(decrypt_value(detail.account_number), "0917")
        self.assertEqual(decrypt_value(payout.account_number), "0917")
        # Running again finds nothing left to do.
        self.assertIn("medical_records_emr.notes: 0 on the old key, 0 plain text", self._run())

    def test_revision_snapshots_and_history(self):
        emr = self._emr(legacy_encrypt("first"))
        record_revision(emr, EmrRevision.Kind.CREATED)
        Emr.objects.filter(pk=emr.pk).update(notes=legacy_encrypt("second"))
        emr.refresh_from_db()
        record_revision(emr, EmrRevision.Kind.EDITED)

        self._run("--apply")

        v1, v2 = EmrRevision.objects.filter(emr=emr).order_by("version")
        self.assertEqual(decrypt_value(v1.snapshot["notes"]), "first")
        self.assertEqual(decrypt_value(v2.snapshot["notes"]), "second")
        self.assertEqual(v1.snapshot["name"], "R")  # other snapshot fields kept
        changes = changes_between(v1.snapshot, v2.snapshot)
        self.assertEqual([(c["field"], c["before"], c["after"]) for c in changes], [("notes", "first", "second")])

    def test_unreadable_values_left_alone(self):
        foreign = PREFIX + Fernet(Fernet.generate_key()).encrypt(b"x").decode()
        emr = self._emr(foreign)
        out = self._run("--apply")
        self.assertIn(f"medical_records_emr#{emr.pk}", out)
        emr.refresh_from_db()
        self.assertEqual(emr.notes, foreign)

    def test_encrypts_plain_clinical_text_in_records_and_history(self):
        emr = Emr.objects.create(
            doctor=self.doctor, patient=self.patient, name="R", visit_date=date(2026, 1, 1),
            diagnosis="Migraine", chief_complaint="Headache", hpi_description="", review_of_systems="No fever",
            notes=encrypt_value("note"),
        )
        record_revision(emr, EmrRevision.Kind.CREATED)
        notes_before = emr.notes

        out = self._run("--apply")
        self.assertIn("medical_records_emr.diagnosis: 0 on the old key, 1 plain text", out)
        self.assertIn("medical_records_emrrevision.snapshot.diagnosis: 0 on the old key, 1 plain text", out)

        emr.refresh_from_db()
        for name, value in (("diagnosis", "Migraine"), ("chief_complaint", "Headache"), ("review_of_systems", "No fever")):
            self.assertTrue(getattr(emr, name).startswith(PREFIX), name)
            self.assertEqual(decrypt_value(getattr(emr, name)), value)
        self.assertEqual(emr.hpi_description, "")
        self.assertEqual(emr.notes, notes_before)  # already on the current key
        snap = EmrRevision.objects.get(emr=emr).snapshot
        self.assertEqual(decrypt_value(snap["diagnosis"]), "Migraine")
        self.assertEqual(snap["name"], "R")

    @override_settings(ENCRYPTION_KEY="")
    def test_refuses_without_key(self):
        with self.assertRaises(CommandError):
            self._run()

    @override_settings(ENCRYPTION_KEY=DEV_KEY.decode())
    def test_refuses_old_key_as_target(self):
        with self.assertRaises(CommandError):
            self._run()

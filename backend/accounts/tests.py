from django.utils import timezone
from ninja_jwt.tokens import RefreshToken
from accounts.deletion import account_uploads, delete_due_accounts
from accounts.api import CODE_MAX_PER_HOUR
from accounts.models import AccountDeletionLog, AccountDeletionRequest, Doctor, LoginOTP, Patient, TrustedDevice, User
from appointments.models import Appointment
from appointments.services import run_all_sweeps
from chats.models import ChatMessage, ChatParticipant, ChatThread
from core.models import ActivityLog
from medical_records.models import Emr
from notifications.models import Notification
from payments.fees import compute_fee_breakdown
from payments.models import DoctorEarning, Payment, PaymentTransaction, RefundRequest
import hashlib
import json
import os
import re
import shutil
import tempfile
from datetime import timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch

import requests
from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.signing import TimestampSigner
from django.test import TestCase, override_settings
from google.auth.exceptions import GoogleAuthError, TransportError

from doctors.testing import license_photo


def _emailed_code():
    return re.search(r"\b(\d{6})\b", mail.outbox[-1].body).group(1)


def _log_in(test, email, password="Password123!", url="/api/accounts/login"):
    """Password, then the emailed code. Returns the finished log in's JSON."""
    def post(path, body):
        return test.client.post(path, data=json.dumps(body), content_type="application/json")

    started = post(url, {"email": email, "password": password})
    test.assertEqual(started.status_code, 200, started.content)
    finished = post("/api/accounts/login/verify", {"challenge": started.json()["challenge"], "otp": _emailed_code()})
    test.assertEqual(finished.status_code, 200, finished.content)
    return finished.json()


class DoctorRegistrationPrcTests(TestCase):
    def _post_doctor(self, license_number, front=None):
        front = front or license_photo("front.jpg")
        back = license_photo("back.jpg")
        return self.client.post(
            "/api/accounts/register/doctor",
            data={
                "email": f"doc_{license_number}@example.com",
                "password": "Password123!",
                "first_name": "John",
                "last_name": "Doe",
                "date_of_birth": "1980-01-01",
                "phone": "09123456789",
                "practice_location": "NCR",
                "license_number": license_number,
                "registration_number": license_number,
                "registration_date": "2020-01-01",
                "expiry_date": "2027-01-01",
                "license_front": front,
                "license_back": back,
            },
        )

    def test_register_doctor_valid_7_digits_prc(self):
        resp = self._post_doctor("1234567")
        self.assertEqual(resp.status_code, 200)

    def test_register_doctor_rejects_license_number_already_registered(self):
        self.assertEqual(self._post_doctor("7654321").status_code, 200)
        # Same PRC number under a different account/email.
        resp = self.client.post(
            "/api/accounts/register/doctor",
            data={
                "email": "someone.else@example.com",
                "password": "Password123!",
                "first_name": "Jane",
                "last_name": "Roe",
                "date_of_birth": "1981-01-01",
                "phone": "09123456780",
                "practice_location": "NCR",
                "license_number": "7654321",
                "registration_number": "7654321",
                "registration_date": "2020-01-01",
                "expiry_date": "2027-01-01",
                "license_front": license_photo("front.jpg"),
                "license_back": license_photo("back.jpg"),
            },
        )
        self.assertEqual(resp.status_code, 409)
        self.assertIn("already registered", resp.json()["detail"])

    def test_register_doctor_rejects_over_7_digits_prc(self):
        resp = self._post_doctor("12345678")
        self.assertIn(resp.status_code, (400, 422))

    def test_register_doctor_rejects_letters_prc(self):
        resp = self._post_doctor("ABC1234")
        self.assertIn(resp.status_code, (400, 422))

    def test_register_doctor_rejects_non_image_license(self):
        fake = SimpleUploadedFile("front.jpg", b"not an image", content_type="image/jpeg")
        resp = self._post_doctor("1234567", front=fake)
        self.assertEqual(resp.status_code, 400)


class DoctorLicenseScanTests(TestCase):
    URL = "/api/accounts/register/doctor/scan-license"

    def setUp(self):
        cache.clear()  # the scan throttle keeps its count in the cache

    def _scan(self, front=None, back=None):
        return self.client.post(self.URL, data={
            "license_front": front or license_photo("front.jpg"),
            "license_back": back or license_photo("back.jpg"),
        })

    def _openai_reply(self, mock_requests, fields):
        mock_requests.post.return_value = MagicMock(
            ok=True,
            json=lambda: {"choices": [{"message": {"content": json.dumps(fields)}}]},
        )

    @patch("doctors.license_ocr.requests")
    def test_scan_returns_license_fields(self, mock_requests):
        self._openai_reply(mock_requests, {
            "is_prc_id": True, "registration_number": "0123456",
            "registration_date": "2024-03-15", "expiry_date": "2027-03-15",
            "first_name": "Juan", "last_name": "Dela Cruz", "profession": "Physician",
        })
        resp = self._scan()
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["is_prc_id"])
        self.assertEqual(data["registration_number"], "0123456")
        self.assertEqual(data["registration_date"], "2024-03-15")
        self.assertEqual(data["expiry_date"], "2027-03-15")

    @patch("doctors.license_ocr.requests")
    def test_scan_blanks_values_in_the_wrong_format(self, mock_requests):
        self._openai_reply(mock_requests, {
            "is_prc_id": True, "registration_number": "12345678",
            "registration_date": "15/03/2024", "expiry_date": "2027-03-15",
        })
        data = self._scan().json()
        self.assertEqual(data["registration_number"], "")
        self.assertEqual(data["registration_date"], "")
        self.assertEqual(data["expiry_date"], "2027-03-15")

    def test_scan_rejects_pdf(self):
        pdf = SimpleUploadedFile("front.pdf", b"%PDF-1.4 fake", content_type="application/pdf")
        self.assertEqual(self._scan(front=pdf).status_code, 400)

    def test_scan_rejects_tiny_image(self):
        tiny = license_photo("front.jpg", size=(150, 100))
        self.assertEqual(self._scan(front=tiny).status_code, 400)

    @patch("doctors.license_ocr.requests")
    def test_scan_returns_502_when_openai_fails(self, mock_requests):
        mock_requests.post.side_effect = requests.Timeout("timed out")
        self.assertEqual(self._scan().status_code, 502)


class EmailVerificationSubaddressTests(TestCase):
    def setUp(self):
        from accounts.models import User
        self.user = User.objects.create_user(
            username="talk2doc.capstone+patient2@gmail.com",
            email="talk2doc.capstone+patient2@gmail.com",
            password="Password123!",
            first_name="Jane",
            last_name="Doe",
            role=User.Role.PATIENT,
        )

    def test_verify_email_with_subaddress_token(self):
        from accounts.api import _generate_verification_token
        import json

        token = _generate_verification_token(self.user)
        self.assertIn("+", token)

        resp = self.client.post(
            "/api/accounts/verify-email",
            data=json.dumps({"token": token}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_verified)
        self.assertIsNotNone(self.user.email_verified_at)

    def test_verify_email_with_browser_decoded_spaces(self):
        from accounts.api import _generate_verification_token
        import json

        token = _generate_verification_token(self.user)
        token_with_spaces = token.replace("+", " ")
        self.assertIn(" ", token_with_spaces)

        resp = self.client.post(
            "/api/accounts/verify-email",
            data=json.dumps({"token": token_with_spaces}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_verified)

    def test_standard_email_verification(self):
        from accounts.models import User
        from accounts.api import _generate_verification_token
        import json

        std_user = User.objects.create_user(
            username="normal_patient@gmail.com",
            email="normal_patient@gmail.com",
            password="Password123!",
            first_name="Normal",
            last_name="Patient",
            role=User.Role.PATIENT,
        )
        token = _generate_verification_token(std_user)
        resp = self.client.post(
            "/api/accounts/verify-email",
            data=json.dumps({"token": token}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        std_user.refresh_from_db()
        self.assertTrue(std_user.is_verified)


def _auth_header(user):
    from ninja_jwt.tokens import RefreshToken

    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


class ActivityStatusTests(TestCase):
    def setUp(self):
        from accounts.models import Doctor, User

        self.doctor_user = User.objects.create_user(
            username="presence_doc@test.com", email="presence_doc@test.com", password="Password123!",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

    def _set_last_seen(self, user, when):
        from accounts.models import User

        User.objects.filter(pk=user.pk).update(last_seen_at=when)
        user.refresh_from_db()

    def test_user_is_offline_until_first_heartbeat(self):
        self.assertIsNone(self.doctor_user.last_seen_at)
        self.assertFalse(self.doctor_user.is_online)

    def test_heartbeat_marks_user_online(self):
        resp = self.client.post("/api/accounts/me/heartbeat", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        self.doctor_user.refresh_from_db()
        self.assertTrue(self.doctor_user.is_online)

    def test_heartbeat_requires_authentication(self):
        resp = self.client.post("/api/accounts/me/heartbeat")
        self.assertEqual(resp.status_code, 401)

    def test_heartbeat_does_not_bump_updated_at(self):
        before = self.doctor_user.updated_at
        self.client.post("/api/accounts/me/heartbeat", **_auth_header(self.doctor_user))
        self.doctor_user.refresh_from_db()
        self.assertEqual(self.doctor_user.updated_at, before)

    def test_user_goes_offline_once_the_online_window_lapses(self):
        from datetime import timedelta
        from django.utils import timezone
        from accounts.models import ONLINE_WINDOW

        self._set_last_seen(self.doctor_user, timezone.now() - ONLINE_WINDOW + timedelta(seconds=10))
        self.assertTrue(self.doctor_user.is_online)

        self._set_last_seen(self.doctor_user, timezone.now() - ONLINE_WINDOW - timedelta(seconds=1))
        self.assertFalse(self.doctor_user.is_online)

    def test_offline_endpoint_marks_user_offline_immediately(self):
        self.client.post("/api/accounts/me/heartbeat", **_auth_header(self.doctor_user))
        resp = self.client.post("/api/accounts/me/offline", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        self.doctor_user.refresh_from_db()
        self.assertFalse(self.doctor_user.is_online)

    def test_online_doctors_lookup_returns_only_online_ids(self):
        from datetime import timedelta
        from django.utils import timezone
        from accounts.models import Doctor, User, ONLINE_WINDOW

        stale_user = User.objects.create_user(
            username="presence_stale@test.com", email="presence_stale@test.com", password="Password123!",
            role=User.Role.DOCTOR,
        )
        stale_doctor = Doctor.objects.create(user=stale_user, verification_status=True)
        never_user = User.objects.create_user(
            username="presence_never@test.com", email="presence_never@test.com", password="Password123!",
            role=User.Role.DOCTOR,
        )
        never_doctor = Doctor.objects.create(user=never_user, verification_status=True)

        self._set_last_seen(self.doctor_user, timezone.now())
        self._set_last_seen(stale_user, timezone.now() - ONLINE_WINDOW - timedelta(minutes=5))

        # Public on purpose: the doctor list this decorates is open to guests too.
        resp = self.client.get(
            f"/api/accounts/doctors/online?ids={self.doctor.id},{stale_doctor.id},{never_doctor.id}"
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"online_ids": [self.doctor.id]})

    def test_online_doctors_lookup_tolerates_missing_and_malformed_ids(self):
        self.assertEqual(self.client.get("/api/accounts/doctors/online").json(), {"online_ids": []})
        resp = self.client.get("/api/accounts/doctors/online?ids=abc,,9x, ,-3")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"online_ids": []})

    def test_online_doctors_lookup_never_reports_unlisted_doctors(self):
        from django.utils import timezone
        from accounts.models import Doctor, User

        unverified_user = User.objects.create_user(
            username="presence_unverified@test.com", email="presence_unverified@test.com",
            password="Password123!", role=User.Role.DOCTOR,
        )
        unverified = Doctor.objects.create(user=unverified_user, verification_status=False)
        self._set_last_seen(unverified_user, timezone.now())

        resp = self.client.get(f"/api/accounts/doctors/online?ids={unverified.id}")
        self.assertEqual(resp.json(), {"online_ids": []})

    def test_doctor_profile_reports_is_online(self):
        from django.utils import timezone
        from doctors.models import ConsultationRate, DoctorAvailability
        from payments.models import DoctorPayoutDetail

        # Everything a doctor needs to be publicly listed (see list_doctors).
        ConsultationRate.objects.create(doctor=self.doctor, rate_amount=1000, duration_minutes=30)
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)
        DoctorAvailability.objects.create(
            doctor=self.doctor, day_of_week="monday", start_time="08:00:00", end_time="18:00:00", is_active=True,
        )

        resp = self.client.get(f"/api/accounts/doctors/{self.doctor.id}")
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(resp.json()["is_online"])

        self._set_last_seen(self.doctor_user, timezone.now())
        self.assertTrue(self.client.get(f"/api/accounts/doctors/{self.doctor.id}").json()["is_online"])
        listed = self.client.get("/api/accounts/doctors").json()["items"]
        self.assertEqual([d["is_online"] for d in listed if d["id"] == self.doctor.id], [True])


class UserGuideCompletionTests(TestCase):
    def setUp(self):
        from accounts.models import Patient, User

        self.user = User.objects.create_user(
            username="guide_patient@test.com", email="guide_patient@test.com", password="Password123!",
            first_name="Jane", last_name="Doe", role=User.Role.PATIENT, is_verified=True,
        )
        Patient.objects.create(user=self.user)

    def test_new_account_has_not_completed_the_guide(self):
        self.assertFalse(_log_in(self, "guide_patient@test.com")["user"]["guide_completed"])

    def test_guide_complete_is_recorded_once(self):
        resp = self.client.post("/api/accounts/me/guide-complete", **_auth_header(self.user))
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["guide_completed"])
        self.user.refresh_from_db()
        first_completed_at = self.user.guide_completed_at
        self.assertIsNotNone(first_completed_at)

        # Re-opening the guide later and finishing it again keeps the original timestamp.
        self.client.post("/api/accounts/me/guide-complete", **_auth_header(self.user))
        self.user.refresh_from_db()
        self.assertEqual(self.user.guide_completed_at, first_completed_at)
        self.assertTrue(self.client.get("/api/accounts/me", **_auth_header(self.user)).json()["guide_completed"])

    def test_guide_complete_requires_authentication(self):
        resp = self.client.post("/api/accounts/me/guide-complete")
        self.assertEqual(resp.status_code, 401)


# Hospital affiliations: a doctor lists the hospitals they practice at (one
# primary), and patients see them on the doctor search and the doctor's page.
class DoctorAffiliationTests(TestCase):
    URL = "/api/doctors/me/affiliations"

    def setUp(self):
        from accounts.models import Doctor, User
        from doctors.models import ConsultationRate, DoctorAvailability
        from payments.models import DoctorPayoutDetail

        self.doctor_user = User.objects.create_user(
            username="aff_doc@test.com", email="aff_doc@test.com", password="Password123!",
            first_name="Meredith", last_name="Grey", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(
            user=self.doctor_user, verification_status=True, specialization="Cardiology",
            practice_location="National Capital Region (NCR)",
        )
        # Everything a doctor needs to be publicly listed (see list_doctors).
        ConsultationRate.objects.create(doctor=self.doctor, rate_amount=1000, duration_minutes=30)
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)
        DoctorAvailability.objects.create(
            doctor=self.doctor, day_of_week="monday", start_time="08:00:00", end_time="18:00:00", is_active=True,
        )

    def _save(self, items, user=None):
        return self.client.put(
            self.URL, data=items, content_type="application/json", **_auth_header(user or self.doctor_user)
        )

    def test_saving_lists_primary_first_and_mirrors_it_onto_the_doctor(self):
        resp = self._save([
            {"hospital_name": "Mexico Community Hospital", "location": "Region III – Central Luzon"},
            {"hospital_name": "  St.  Luke's Medical Center ", "location": "National Capital Region (NCR)",
             "role": "Consultant", "is_primary": True},
        ])
        self.assertEqual(resp.status_code, 200)
        affiliations = resp.json()["affiliations"]
        self.assertEqual([a["hospital_name"] for a in affiliations],
                         ["St. Luke's Medical Center", "Mexico Community Hospital"])
        self.assertEqual([a["is_primary"] for a in affiliations], [True, False])
        self.assertEqual(affiliations[0]["role"], "Consultant")

        self.doctor.refresh_from_db()
        self.assertEqual(self.doctor.hospital_name, "St. Luke's Medical Center")
        self.assertEqual(self.doctor.practice_location, "National Capital Region (NCR)")

    def test_first_hospital_is_primary_when_none_is_marked(self):
        resp = self._save([
            {"hospital_name": "A Hospital", "location": "Region I – Ilocos Region"},
            {"hospital_name": "B Hospital", "location": "Region II – Cagayan Valley"},
        ])
        self.assertEqual([a["is_primary"] for a in resp.json()["affiliations"]], [True, False])

    def test_saving_replaces_the_previous_list(self):
        self._save([{"hospital_name": "Old Hospital", "location": "Region I – Ilocos Region"}])
        resp = self._save([{"hospital_name": "New Hospital", "location": "Region II – Cagayan Valley"}])
        self.assertEqual([a["hospital_name"] for a in resp.json()["affiliations"]], ["New Hospital"])
        self.assertEqual(self.doctor.affiliations.count(), 1)

    def test_removing_every_hospital_clears_the_name_but_keeps_the_region(self):
        self._save([{"hospital_name": "Only Hospital", "location": "Region III – Central Luzon"}])
        resp = self._save([])
        self.assertEqual(resp.status_code, 200)
        self.doctor.refresh_from_db()
        self.assertEqual(self.doctor.hospital_name, "")
        self.assertEqual(self.doctor.practice_location, "Region III – Central Luzon")

    def test_invalid_lists_are_rejected(self):
        region = "Region III – Central Luzon"
        too_many = [{"hospital_name": f"Hospital {i}", "location": region} for i in range(6)]
        self.assertEqual(self._save(too_many).status_code, 400)
        duplicate = [{"hospital_name": "Same", "location": region}, {"hospital_name": "same ", "location": region}]
        self.assertEqual(self._save(duplicate).status_code, 400)
        self.assertEqual(self._save([{"hospital_name": "No Region", "location": " "}]).status_code, 400)
        self.assertEqual(self._save([{"hospital_name": "   ", "location": region}]).status_code, 400)
        # Nothing was saved by any of the rejected attempts.
        self.assertEqual(self.doctor.affiliations.count(), 0)

    def test_only_doctors_can_save_affiliations(self):
        from accounts.models import Patient, User

        patient_user = User.objects.create_user(
            username="aff_pat@test.com", email="aff_pat@test.com", password="Password123!",
            first_name="Pat", last_name="Ient", role=User.Role.PATIENT,
        )
        Patient.objects.create(user=patient_user)
        resp = self._save([{"hospital_name": "X", "location": "Y"}], user=patient_user)
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(self.client.put(self.URL, data=[], content_type="application/json").status_code, 401)

    def test_patients_see_every_hospital_and_can_search_by_any_of_them(self):
        self._save([
            {"hospital_name": "St. Luke's Medical Center", "location": "National Capital Region (NCR)"},
            {"hospital_name": "Mexico Community Hospital", "location": "Region III – Central Luzon"},
        ])
        detail = self.client.get(f"/api/accounts/doctors/{self.doctor.id}").json()
        self.assertEqual([a["hospital_name"] for a in detail["affiliations"]],
                         ["St. Luke's Medical Center", "Mexico Community Hospital"])

        # The second hospital is not the primary one, but still finds the doctor.
        found = self.client.get("/api/accounts/doctors?search=Mexico Community").json()["items"]
        self.assertEqual([d["id"] for d in found], [self.doctor.id])
        self.assertEqual(self.client.get("/api/accounts/doctors?search=Nowhere Clinic").json()["items"], [])

    def test_region_filter_options_cover_every_hospital(self):
        self._save([
            {"hospital_name": "St. Luke's Medical Center", "location": "National Capital Region (NCR)"},
            {"hospital_name": "Mexico Community Hospital", "location": "Region III – Central Luzon"},
        ])
        options = self.client.get("/api/accounts/doctors/filter-options").json()
        self.assertIn("Region III – Central Luzon", options["locations"])
        self.assertIn({"specialization": "Cardiology", "location": "Region III – Central Luzon"},
                      options["combinations"])

    def test_hospital_suggestions_are_distinct_and_doctors_only(self):
        self._save([
            {"hospital_name": "St. Luke's Medical Center", "location": "National Capital Region (NCR)"},
            {"hospital_name": "Mexico Community Hospital", "location": "Region III – Central Luzon"},
        ])
        resp = self.client.get("/api/doctors/hospital-suggestions", **_auth_header(self.doctor_user))
        self.assertEqual(resp.json(), ["Mexico Community Hospital", "St. Luke's Medical Center"])
        self.assertEqual(self.client.get("/api/doctors/hospital-suggestions").status_code, 401)


# Languages a doctor consults in: picked on their profile, shown to patients.
class DoctorLanguagesTests(TestCase):
    URL = "/api/doctors/me/profile"

    def setUp(self):
        from accounts.models import Doctor, User
        from doctors.models import ConsultationRate, DoctorAvailability
        from payments.models import DoctorPayoutDetail

        self.doctor_user = User.objects.create_user(
            username="lang_doc@test.com", email="lang_doc@test.com", password="Password123!",
            first_name="Cristina", last_name="Yang", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        # Everything a doctor needs to be publicly listed (see list_doctors).
        ConsultationRate.objects.create(doctor=self.doctor, rate_amount=1000, duration_minutes=30)
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)
        DoctorAvailability.objects.create(
            doctor=self.doctor, day_of_week="monday", start_time="08:00:00", end_time="18:00:00", is_active=True,
        )

    def _save(self, languages):
        return self.client.patch(
            self.URL, data={"languages": languages}, content_type="application/json", **_auth_header(self.doctor_user)
        )

    def test_languages_are_saved_in_standard_order_without_duplicates(self):
        resp = self._save("Kapampangan, English,  Filipino (Tagalog), English")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["languages"], "English, Filipino (Tagalog), Kapampangan")

    def test_an_unknown_language_is_rejected(self):
        self._save("English")
        resp = self._save("English, Klingon")
        self.assertEqual(resp.status_code, 400)
        self.doctor.refresh_from_db()
        self.assertEqual(self.doctor.languages, "English")

    def test_languages_can_be_cleared_and_are_untouched_when_not_sent(self):
        self._save("English, Ilocano")
        other = self.client.patch(
            self.URL, data={"education": "UP Manila"}, content_type="application/json", **_auth_header(self.doctor_user)
        )
        self.assertEqual(other.json()["languages"], "English, Ilocano")
        self.assertEqual(self._save("").json()["languages"], "")

    def test_patients_see_the_doctors_languages(self):
        self._save("English, Cebuano (Bisaya)")
        detail = self.client.get(f"/api/accounts/doctors/{self.doctor.id}").json()
        self.assertEqual(detail["languages"], "English, Cebuano (Bisaya)")
        listed = self.client.get("/api/accounts/doctors").json()["items"]
        self.assertEqual(listed[0]["languages"], "English, Cebuano (Bisaya)")


class EmailChangeTests(TestCase):
    REQUEST_URL = "/api/accounts/me/change-email/request"
    CONFIRM_URL = "/api/accounts/me/change-email/confirm"

    def setUp(self):
        from accounts.models import Patient, User

        self.user = User.objects.create_user(
            username="old@test.com", email="old@test.com", password="Password123!",
            first_name="Juan", last_name="Cruz", role=User.Role.PATIENT, is_verified=True,
        )
        Patient.objects.create(user=self.user)

    def _request(self, new_email="new@test.com", password="Password123!", user=None):
        return self.client.post(
            self.REQUEST_URL,
            data=json.dumps({"new_email": new_email, "current_password": password}),
            content_type="application/json",
            **_auth_header(user or self.user),
        )

    def _confirm(self, otp, user=None):
        return self.client.post(
            self.CONFIRM_URL,
            data=json.dumps({"otp": otp}),
            content_type="application/json",
            **_auth_header(user or self.user),
        )

    def _sent_code(self):
        import re
        from django.core import mail

        return re.search(r"verification code is: (\d{6})", mail.outbox[-1].body).group(1)

    def test_code_goes_to_the_new_address_and_email_is_unchanged_until_confirmed(self):
        from django.core import mail

        resp = self._request()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(mail.outbox[-1].to, ["new@test.com"])
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "old@test.com")

    def test_confirming_the_code_switches_the_email_and_notifies_the_old_address(self):
        from django.core import mail

        self._request()
        resp = self._confirm(self._sent_code())
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["email"], "new@test.com")
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "new@test.com")
        self.assertEqual(self.user.username, "new@test.com")
        self.assertTrue(self.user.is_verified)
        self.assertIsNotNone(self.user.email_changed_at)
        self.assertEqual(mail.outbox[-1].to, ["old@test.com"])

    def test_wrong_password_is_rejected(self):
        resp = self._request(password="WrongPassword1!")
        self.assertEqual(resp.status_code, 400)

    def test_email_taken_by_another_account_is_rejected(self):
        from accounts.models import User

        User.objects.create_user(username="taken@test.com", email="taken@test.com", password="x", role=User.Role.PATIENT)
        resp = self._request(new_email="TAKEN@test.com")
        self.assertEqual(resp.status_code, 409)

    def test_same_email_is_rejected(self):
        resp = self._request(new_email="OLD@test.com")
        self.assertEqual(resp.status_code, 400)

    def _age_codes(self, seconds):
        from datetime import timedelta
        from accounts.models import EmailChangeRequest

        for row in EmailChangeRequest.objects.all():
            EmailChangeRequest.objects.filter(pk=row.pk).update(created_at=row.created_at - timedelta(seconds=seconds))

    def test_only_the_latest_code_works(self):
        self._request()
        first_code = self._sent_code()
        self._age_codes(61)
        self.assertEqual(self._request().status_code, 200)
        second_code = self._sent_code()
        if first_code != second_code:
            self.assertEqual(self._confirm(first_code).status_code, 400)
        self.assertEqual(self._confirm(second_code).status_code, 200)

    def test_a_new_code_needs_a_one_minute_wait(self):
        self._request()
        resp = self._request()
        self.assertEqual(resp.status_code, 429)
        self.assertIn("wait", resp.json()["detail"])

    def test_too_many_wrong_codes_discard_the_request(self):
        from accounts.models import EmailChangeRequest

        self._request()
        code = self._sent_code()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(EmailChangeRequest.MAX_ATTEMPTS):
            self._confirm(wrong)
        self.assertEqual(self._confirm(code).status_code, 400)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "old@test.com")

    def test_expired_code_is_rejected(self):
        from datetime import timedelta
        from django.utils import timezone
        from accounts.models import EmailChangeRequest

        self._request()
        EmailChangeRequest.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self._confirm(self._sent_code()).status_code, 400)

    def test_cooldown_blocks_a_second_change(self):
        self._request()
        self._confirm(self._sent_code())
        self.user.refresh_from_db()
        resp = self._request(new_email="newer@test.com")
        self.assertEqual(resp.status_code, 429)

    def test_cooldown_lapses_after_30_days(self):
        from datetime import timedelta
        from django.utils import timezone
        from accounts.models import EmailChangeRequest, User

        User.objects.filter(pk=self.user.pk).update(
            email_changed_at=timezone.now() - EmailChangeRequest.COOLDOWN - timedelta(minutes=1)
        )
        self.user.refresh_from_db()
        self.assertEqual(self._request().status_code, 200)

    def test_google_only_account_must_set_a_password_first(self):
        from accounts.models import User

        google_user = User.objects.create_user(
            username="g@test.com", email="g@test.com", role=User.Role.PATIENT,
            google_id="google-sub-1", auth_provider="google", is_verified=True,
        )
        google_user.set_unusable_password()
        google_user.save()
        resp = self._request(user=google_user)
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Google", resp.json()["detail"])

    def test_google_linked_account_with_password_is_unlinked_on_change(self):
        from accounts.models import User

        User.objects.filter(pk=self.user.pk).update(google_id="google-sub-2", auth_provider="google")
        self.user.refresh_from_db()
        self._request()
        self.assertEqual(self._confirm(self._sent_code()).status_code, 200)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.google_id)
        self.assertEqual(self.user.auth_provider, "email")

    def test_profile_update_no_longer_changes_email(self):
        resp = self.client.patch(
            "/api/accounts/patients/me/profile",
            data=json.dumps({"email": "sneaky@test.com", "first_name": "Juan"}),
            content_type="application/json",
            **_auth_header(self.user),
        )
        self.assertEqual(resp.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "old@test.com")

    def test_change_email_requires_authentication(self):
        resp = self.client.post(
            self.REQUEST_URL,
            data=json.dumps({"new_email": "new@test.com", "current_password": "Password123!"}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 401)

class PasswordSecurityTests(TestCase):
    def setUp(self):
        from accounts.models import Patient, User

        cache.clear()  # the per-IP throttle keeps its count in the cache
        self.user = User.objects.create_user(
            username="pw@test.com", email="pw@test.com", password="Password123!",
            first_name="Ana", last_name="Reyes", role=User.Role.PATIENT, is_verified=True,
        )
        Patient.objects.create(user=self.user)

    def _post(self, url, body=None, token=None):
        headers = {"HTTP_AUTHORIZATION": f"Bearer {token}"} if token else {}
        return self.client.post(url, data=json.dumps(body or {}), content_type="application/json", **headers)

    def _token(self):
        from ninja_jwt.tokens import RefreshToken

        return RefreshToken.for_user(self.user)

    def _sent_code(self):
        import re
        from django.core import mail

        return re.search(r"verification code is: (\d{6})", mail.outbox[-1].body).group(1)

    def _age_codes(self, seconds):
        from datetime import timedelta
        from accounts.models import PasswordResetOTP

        for row in PasswordResetOTP.objects.all():
            PasswordResetOTP.objects.filter(pk=row.pk).update(created_at=row.created_at - timedelta(seconds=seconds))

    def _logs(self, status=None):
        from core.models import ActivityLog

        logs = ActivityLog.objects.filter(user=self.user, action=ActivityLog.Action.CHANGED_PASSWORD)
        return logs.filter(status=status) if status else logs

    # --- change password + log out of other devices ---------------------------

    def test_change_password_is_logged_and_emailed(self):
        from django.core import mail

        resp = self._post("/api/accounts/me/change-password",
                          {"current_password": "Password123!", "new_password": "NewPass456!"},
                          str(self._token().access_token))
        self.assertEqual(resp.status_code, 200)
        self.assertNotIn("access", resp.json())
        self.assertEqual(self._logs().count(), 1)
        self.assertEqual(mail.outbox[-1].subject, "Your Talk2Doc password was changed")

    def test_wrong_current_password_is_logged_as_failed(self):
        from core.models import ActivityLog

        resp = self._post("/api/accounts/me/change-password",
                          {"current_password": "Wrong123!", "new_password": "NewPass456!"},
                          str(self._token().access_token))
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(self._logs(ActivityLog.Status.FAILED).count(), 1)

    def test_logging_out_other_devices_keeps_this_device_signed_in(self):
        from datetime import timedelta
        from accounts.models import User

        # The "other device" logged in a while ago.
        old = self._token()
        old.set_iat(at_time=old.current_time - timedelta(minutes=2))
        old_access = old.access_token
        old_access["iat"] = old["iat"]

        resp = self._post("/api/accounts/me/change-password",
                          {"current_password": "Password123!", "new_password": "NewPass456!", "logout_other_devices": True},
                          str(self._token().access_token))
        self.assertEqual(resp.status_code, 200)
        fresh = resp.json()

        # The other device is out — both its access token and its refresh.
        me = self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {old_access}")
        self.assertEqual(me.status_code, 401)
        refreshed = self._post("/api/token/refresh", {"refresh": str(old)})
        self.assertEqual(refreshed.status_code, 401)

        # This device carries on with the fresh tokens it was handed.
        me = self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {fresh['access']}")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(self._post("/api/token/refresh", {"refresh": fresh["refresh"]}).status_code, 200)
        self.assertIsNotNone(User.objects.get(pk=self.user.pk).sessions_revoked_at)

    def test_token_refresh_still_works_normally(self):
        resp = self._post("/api/token/refresh", {"refresh": str(self._token())})
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())

    # --- forgot password from Settings ----------------------------------------

    def test_settings_reset_sends_the_code_to_the_users_own_email(self):
        from django.core import mail

        resp = self._post("/api/accounts/me/password-reset/request", token=str(self._token().access_token))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(mail.outbox[-1].to, ["pw@test.com"])

    def test_settings_reset_sets_the_new_password(self):
        access = str(self._token().access_token)
        self._post("/api/accounts/me/password-reset/request", token=access)
        code = self._sent_code()
        self.assertEqual(self._post("/api/accounts/me/password-reset/verify", {"otp": code}, access).status_code, 200)
        resp = self._post("/api/accounts/me/password-reset/confirm",
                          {"otp": code, "new_password": "NewPass456!", "logout_other_devices": True}, access)
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewPass456!"))
        self.assertIn("logged out of other devices", self._logs().first().details)

    def test_settings_reset_requires_authentication(self):
        self.assertEqual(self._post("/api/accounts/me/password-reset/request").status_code, 401)

    # --- forgot password on the login page ------------------------------------

    def test_login_reset_sets_the_new_password_without_logging_in(self):
        self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"})
        code = self._sent_code()
        resp = self._post("/api/accounts/forgot-password/confirm",
                          {"email": "pw@test.com", "otp": code, "new_password": "NewPass456!", "logout_other_devices": True})
        self.assertEqual(resp.status_code, 200)
        self.assertNotIn("access", resp.json())
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewPass456!"))
        self.assertIsNotNone(self.user.sessions_revoked_at)

    def test_a_new_reset_code_needs_a_one_minute_wait(self):
        self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"})
        resp = self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"})
        self.assertEqual(resp.status_code, 429)

    def test_at_most_five_reset_codes_an_hour(self):
        for _ in range(5):
            self.assertEqual(self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"}).status_code, 200)
            self._age_codes(61)
        resp = self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"})
        self.assertEqual(resp.status_code, 429)
        self.assertIn("hour", resp.json()["detail"])

    def test_unknown_email_gets_the_same_reply(self):
        resp = self._post("/api/accounts/forgot-password/request", {"email": "nobody@test.com"})
        self.assertEqual(resp.status_code, 200)

    def test_too_many_wrong_reset_codes_discard_the_code(self):
        from accounts.models import PasswordResetOTP

        self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"})
        code = self._sent_code()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(PasswordResetOTP.MAX_ATTEMPTS):
            self._post("/api/accounts/forgot-password/verify-otp", {"email": "pw@test.com", "otp": wrong})
        resp = self._post("/api/accounts/forgot-password/verify-otp", {"email": "pw@test.com", "otp": code})
        self.assertEqual(resp.status_code, 400)

    def test_reset_requests_are_capped_per_ip(self):
        from accounts.models import User

        for i in range(10):
            User.objects.create_user(username=f"ip{i}@test.com", email=f"ip{i}@test.com", password="x", role=User.Role.PATIENT)
            self.assertEqual(self._post("/api/accounts/forgot-password/request", {"email": f"ip{i}@test.com"}).status_code, 200)
        resp = self._post("/api/accounts/forgot-password/request", {"email": "pw@test.com"})
        self.assertEqual(resp.status_code, 429)


class PublicListingTests(TestCase):
    """Who appears in the public doctor list, the doctor's own "why not"
    checklist, the admin switch, and duplicate-license detection."""

    def setUp(self):
        from accounts.models import Doctor, User
        self.doctor_user = User.objects.create_user(
            username="list_doc@test.com", email="list_doc@test.com", password="Password123!",
            first_name="Lia", last_name="Reyes", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.staff = User.objects.create_user(
            username="list_staff@test.com", email="list_staff@test.com", password="Password123!", role=User.Role.STAFF,
        )

    def _complete_profile(self, payout=True):
        from doctors.models import ConsultationRate, DoctorAvailability
        from payments.models import DoctorPayoutDetail
        ConsultationRate.objects.create(doctor=self.doctor, rate_amount=500, duration_minutes=30)
        DoctorAvailability.objects.create(
            doctor=self.doctor, day_of_week="monday", start_time="09:00:00", end_time="17:00:00", is_active=True,
        )
        if payout:
            DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)

    def _listed_ids(self):
        return [d["id"] for d in self.client.get("/api/accounts/doctors").json()["items"]]

    def _status(self):
        return self.client.get("/api/accounts/doctors/me/listing-status", **_auth_header(self.doctor_user)).json()

    def test_schedule_and_fee_without_payout_explains_why_not_listed(self):
        self._complete_profile(payout=False)
        self.assertNotIn(self.doctor.id, self._listed_ids())
        status = self._status()
        self.assertFalse(status["listed"])
        missing = {s["key"] for s in status["steps"] if not s["done"]}
        self.assertEqual(missing, {"payout"})
        self.assertEqual(status["missing"], ["Payout method turned on"])

    def test_steps_come_in_the_order_they_are_done(self):
        self.assertEqual([s["key"] for s in self._status()["steps"]], ["verified", "payout", "fee", "schedule"])

    def test_complete_profile_is_listed(self):
        self._complete_profile()
        self.assertIn(self.doctor.id, self._listed_ids())
        self.assertTrue(self._status()["listed"])

    def test_admin_can_hide_and_show_the_listing(self):
        from notifications.models import Notification
        self._complete_profile()
        url = f"/api/doctors/verifications/{self.doctor.id}/listing"
        resp = self.client.patch(url, data={"listed": False}, content_type="application/json", **_auth_header(self.staff))
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(resp.json()["is_listed"])
        self.assertNotIn(self.doctor.id, self._listed_ids())
        self.assertEqual([b["key"] for b in self._status()["blockers"]], ["hidden"])
        self.assertTrue(Notification.objects.filter(recipient=self.doctor_user, title__icontains="hidden").exists())
        self.client.patch(url, data={"listed": True}, content_type="application/json", **_auth_header(self.staff))
        self.assertIn(self.doctor.id, self._listed_ids())

    def test_admin_can_add_and_remove_the_beta_tester_badge(self):
        self._complete_profile()
        badge = lambda: next(d for d in self.client.get("/api/accounts/doctors").json()["items"] if d["id"] == self.doctor.id)["is_beta_tester"]
        self.assertTrue(badge())
        url = f"/api/doctors/verifications/{self.doctor.id}/beta-tester"
        resp = self.client.patch(url, data={"beta_tester": False}, content_type="application/json", **_auth_header(self.staff))
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(resp.json()["is_beta_tester"])
        self.assertFalse(badge())
        self.client.patch(url, data={"beta_tester": True}, content_type="application/json", **_auth_header(self.staff))
        self.assertTrue(badge())

    def test_doctor_sees_their_own_beta_tester_badge(self):
        url = "/api/doctors/me/profile"
        self.assertTrue(self.client.get(url, **_auth_header(self.doctor_user)).json()["is_beta_tester"])
        self.doctor.is_beta_tester = False
        self.doctor.save(update_fields=["is_beta_tester"])
        self.assertFalse(self.client.get(url, **_auth_header(self.doctor_user)).json()["is_beta_tester"])

    def test_only_staff_can_change_the_beta_tester_badge(self):
        resp = self.client.patch(
            f"/api/doctors/verifications/{self.doctor.id}/beta-tester", data={"beta_tester": False},
            content_type="application/json", **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 403)

    def test_migration_removes_the_badge_only_from_the_excluded_doctors(self):
        from importlib import import_module
        from django.apps import apps
        from accounts.models import Doctor, User

        def doctor(first, last):
            user = User.objects.create_user(
                username=f"{first}{last}@test.com", email=f"{first}{last}@test.com", password="x",
                role=User.Role.DOCTOR, first_name=first, last_name=last,
            )
            return Doctor.objects.create(user=user)

        reiann = doctor("Reiann Jacob", "David")
        davidson = doctor("Davidson", "Cruz")
        davidson_last = doctor("Ana", "Davidson")
        other_david = doctor("Maria", "David")

        import_module("accounts.migrations.0024_doctor_is_beta_tester").remove_badge_from_excluded_doctors(apps, None)

        flags = {d.id: d.is_beta_tester for d in Doctor.objects.all()}
        self.assertFalse(flags[reiann.id])
        self.assertFalse(flags[davidson.id])
        self.assertFalse(flags[davidson_last.id])
        self.assertTrue(flags[other_david.id])
        self.assertTrue(flags[self.doctor.id])

    def test_only_staff_can_change_the_listing(self):
        resp = self.client.patch(
            f"/api/doctors/verifications/{self.doctor.id}/listing", data={"listed": False},
            content_type="application/json", **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 403)

    def test_patients_cannot_read_a_listing_status(self):
        from accounts.models import User
        patient = User.objects.create_user(username="lp@test.com", email="lp@test.com", password="x", role=User.Role.PATIENT)
        resp = self.client.get("/api/accounts/doctors/me/listing-status", **_auth_header(patient))
        self.assertEqual(resp.status_code, 403)

    def test_admin_sees_accounts_sharing_a_license_number(self):
        from accounts.models import Doctor, User
        from doctors.models import DoctorLicense
        twin_user = User.objects.create_user(
            username="twin@test.com", email="twin@test.com", password="x", first_name="Lia", last_name="Reyes", role=User.Role.DOCTOR,
        )
        twin = Doctor.objects.create(user=twin_user)
        DoctorLicense.objects.create(doctor=self.doctor, license_number="0123456", registration_date="2020-01-01", valid_from="2020-01-01", expiry_date="2030-01-01", issuing_authority="PRC")
        DoctorLicense.objects.create(doctor=twin, license_number="0123456", registration_date="2018-01-01", valid_from="2018-01-01", expiry_date="2021-01-01", issuing_authority="PRC")
        detail = self.client.get(f"/api/doctors/verifications/{self.doctor.id}", **_auth_header(self.staff)).json()
        self.assertEqual([d["email"] for d in detail["duplicate_accounts"]], ["twin@test.com"])
        rows = self.client.get("/api/doctors/verifications", **_auth_header(self.staff)).json()["items"]
        flagged = {r["doctor_id"] for r in rows if r["duplicate_accounts"]}
        self.assertEqual(flagged, {self.doctor.id, twin.id})


class SignInFixesTests(TestCase):
    """Emails with stray spaces sign in; Google-only accounts get a clear
    message; refresh tokens rotate so active sessions keep going."""

    def setUp(self):
        from accounts.models import Patient, User

        self.user = User.objects.create_user(
            username="sign@test.com", email="sign@test.com", password="Password123!",
            first_name="Sol", last_name="Reyes", role=User.Role.PATIENT, is_verified=True,
        )
        Patient.objects.create(user=self.user)

    def _post(self, url, body):
        return self.client.post(url, data=json.dumps(body), content_type="application/json")

    def test_login_ignores_spaces_around_the_email(self):
        for email in ["sign@test.com ", " sign@test.com", "  SIGN@Test.com  "]:
            resp = self._post("/api/accounts/login", {"email": email, "password": "Password123!"})
            self.assertEqual(resp.status_code, 200, f"{email!r}: {resp.content}")
            self.assertTrue(resp.json()["otp_required"])

    def test_staff_login_ignores_spaces_around_the_email(self):
        from accounts.models import User

        User.objects.create_user(
            username="staff@test.com", email="staff@test.com", password="Password123!",
            role=User.Role.STAFF, is_verified=True,
        )
        resp = self._post("/api/accounts/staff/login", {"email": " staff@test.com ", "password": "Password123!"})
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_wrong_password_still_refused_and_logged(self):
        from core.models import ActivityLog

        resp = self._post("/api/accounts/login", {"email": "sign@test.com ", "password": "nope"})
        self.assertEqual(resp.status_code, 401)
        self.assertEqual(resp.json()["detail"], "Incorrect email or password. Check both, or use Forgot Password.")
        self.assertTrue(ActivityLog.objects.filter(user=self.user, action="failed_log_in").exists())

    def test_unknown_email_is_refused_and_counted_in_the_server_log(self):
        with self.assertLogs("accounts.api", level="WARNING") as logs:
            resp = self._post("/api/accounts/login", {"email": "nobody@test.com", "password": "x"})
        self.assertEqual(resp.status_code, 401)
        self.assertIn("login_failed_unknown_email", "\n".join(logs.output))
        self.assertNotIn("nobody@test.com", "\n".join(logs.output))

    def test_google_only_account_is_told_to_use_google(self):
        from accounts.models import User
        from core.models import ActivityLog

        google = User.objects.create_user(
            username="g@test.com", email="g@test.com", role=User.Role.PATIENT,
            auth_provider="google", is_verified=True,
        )
        resp = self._post("/api/accounts/login", {"email": "g@test.com", "password": "anything"})
        self.assertEqual(resp.status_code, 401)
        self.assertIn("signs in with Google", resp.json()["detail"])
        self.assertTrue(ActivityLog.objects.filter(user=google, action="failed_log_in").exists())

    def test_refresh_token_rotates_and_lasts_seven_days(self):
        from ninja_jwt.tokens import RefreshToken

        login = _log_in(self, "sign@test.com")
        first = RefreshToken(login["refresh"])
        self.assertEqual(first["exp"] - first["iat"], 7 * 24 * 3600)

        resp = self._post("/api/token/refresh", {"refresh": login["refresh"]})
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertIn("access", data)
        self.assertNotEqual(data["refresh"], login["refresh"])
        # The rotated token works in turn — an active session keeps extending.
        self.assertEqual(self._post("/api/token/refresh", {"refresh": data["refresh"]}).status_code, 200)

    def test_expired_refresh_token_is_refused(self):
        from datetime import timedelta
        from ninja_jwt.tokens import RefreshToken

        token = RefreshToken.for_user(self.user)
        token.set_exp(lifetime=-timedelta(seconds=1))
        resp = self._post("/api/token/refresh", {"refresh": str(token)})
        self.assertEqual(resp.status_code, 401)


class LoginCodeTests(TestCase):
    """A correct password isn't enough: staff enter an emailed code at every
    log in, patients and doctors unless the device is trusted (30 days)."""

    def setUp(self):
        self.patient = User.objects.create_user(
            username="otp@test.com", email="otp@test.com", password="Password123!",
            first_name="Sol", role=User.Role.PATIENT, is_verified=True,
        )
        Patient.objects.create(user=self.patient)
        self.doctor = User.objects.create_user(
            username="otpdoc@test.com", email="otpdoc@test.com", password="Password123!",
            role=User.Role.DOCTOR, is_verified=True,
        )
        Doctor.objects.create(user=self.doctor)
        self.staff = User.objects.create_user(
            username="otpstaff@test.com", email="otpstaff@test.com", password="Password123!",
            role=User.Role.STAFF, is_verified=True,
        )

    def _post(self, url, body):
        return self.client.post(url, data=json.dumps(body), content_type="application/json")

    def _start(self, email="otp@test.com", url="/api/accounts/login", **extra):
        resp = self._post(url, {"email": email, "password": "Password123!", **extra})
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def _verify(self, challenge, code, **extra):
        return self._post("/api/accounts/login/verify", {"challenge": challenge, "otp": code, **extra})

    def _wrong_code(self):
        return "000000" if _emailed_code() != "000000" else "111111"

    def test_password_alone_gives_no_session(self):
        for email, url in [
            ("otp@test.com", "/api/accounts/login"),
            ("otpdoc@test.com", "/api/accounts/login"),
            ("otpstaff@test.com", "/api/accounts/staff/login"),
        ]:
            data = self._start(email, url)
            self.assertTrue(data["otp_required"])
            self.assertIsNone(data["access"])
            self.assertIsNone(data["refresh"])
            self.assertIsNone(data["user"])
            self.assertEqual(mail.outbox[-1].to, [email])
        self.assertFalse(ActivityLog.objects.filter(action="successful_log_in").exists())

    def test_token_pair_endpoint_is_gone(self):
        resp = self._post("/api/token/pair", {"email": "otp@test.com", "username": "otp@test.com", "password": "Password123!"})
        self.assertEqual(resp.status_code, 404)

    def test_correct_code_starts_the_session_once(self):
        challenge = self._start()["challenge"]
        code = _emailed_code()
        resp = self._verify(challenge, code)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["user"]["email"], "otp@test.com")
        self.assertIsNone(resp.json()["trusted_device_token"])
        self.assertEqual(self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {resp.json()['access']}").status_code, 200)
        self.assertTrue(ActivityLog.objects.filter(user=self.patient, action="successful_log_in").exists())
        self.assertEqual(self._verify(challenge, code).status_code, 400)

    def test_wrong_code_is_refused_and_logged(self):
        challenge = self._start()["challenge"]
        self.assertEqual(self._verify(challenge, self._wrong_code()).status_code, 400)
        self.assertTrue(ActivityLog.objects.filter(user=self.patient, action="failed_log_in").exists())

    def test_too_many_wrong_codes_kill_the_code(self):
        challenge = self._start()["challenge"]
        code, wrong = _emailed_code(), self._wrong_code()
        for _ in range(LoginOTP.MAX_ATTEMPTS):
            self.assertEqual(self._verify(challenge, wrong).status_code, 400)
        self.assertEqual(self._verify(challenge, code).status_code, 400)

    def test_expired_code_is_refused(self):
        challenge = self._start()["challenge"]
        LoginOTP.objects.filter(user=self.patient).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self._verify(challenge, _emailed_code()).status_code, 400)

    def test_forged_or_expired_challenge_is_refused(self):
        challenge = self._start()["challenge"]
        code = _emailed_code()
        self.assertEqual(self._verify(f"{self.patient.pk}:forged:sig", code).status_code, 400)
        # A password reset signature for this user doesn't open the login step.
        self.assertEqual(self._verify(TimestampSigner(salt="talk2doc-password-reset").sign(str(self.patient.pk)), code).status_code, 400)
        with patch("accounts.api.LOGIN_CHALLENGE_TTL_MINUTES", -1):
            self.assertEqual(self._verify(challenge, code).status_code, 400)

    def test_suspended_after_the_password_step_is_refused(self):
        challenge = self._start()["challenge"]
        User.objects.filter(pk=self.patient.pk).update(is_suspended=True)
        self.assertEqual(self._verify(challenge, _emailed_code()).status_code, 403)

    def test_logging_in_again_right_away_keeps_the_first_code(self):
        self._start()
        code = _emailed_code()
        count = len(mail.outbox)
        challenge = self._start()["challenge"]
        self.assertEqual(len(mail.outbox), count)
        self.assertEqual(self._verify(challenge, code).status_code, 200)

    def test_resend_waits_a_minute_and_replaces_the_old_code(self):
        challenge = self._start()["challenge"]
        old = _emailed_code()
        self.assertEqual(self._post("/api/accounts/login/resend", {"challenge": challenge}).status_code, 429)

        LoginOTP.objects.filter(user=self.patient).update(created_at=timezone.now() - timedelta(seconds=61))
        self.assertEqual(self._post("/api/accounts/login/resend", {"challenge": challenge}).status_code, 200)
        new = _emailed_code()
        if new != old:
            self.assertEqual(self._verify(challenge, old).status_code, 400)
        self.assertEqual(self._verify(challenge, new).status_code, 200)

    def test_unused_codes_are_capped_per_hour_but_finished_log_ins_are_not(self):
        for _ in range(CODE_MAX_PER_HOUR + 1):
            _log_in(self, "otp@test.com")
            LoginOTP.objects.filter(user=self.patient).update(created_at=timezone.now() - timedelta(seconds=61))

        challenge = self._start()["challenge"]
        for _ in range(CODE_MAX_PER_HOUR - 1):
            LoginOTP.objects.filter(user=self.patient).update(created_at=timezone.now() - timedelta(seconds=61))
            self.assertEqual(self._post("/api/accounts/login/resend", {"challenge": challenge}).status_code, 200)
        LoginOTP.objects.filter(user=self.patient).update(created_at=timezone.now() - timedelta(seconds=61))
        self.assertEqual(self._post("/api/accounts/login/resend", {"challenge": challenge}).status_code, 429)

    @override_settings(DEBUG=False)
    def test_code_that_could_not_be_sent_is_not_kept(self):
        with patch("accounts.api.send_mail", side_effect=OSError("smtp down")):
            with self.assertLogs("accounts.api", level="ERROR"):
                resp = self._post("/api/accounts/login", {"email": "otp@test.com", "password": "Password123!"})
        self.assertEqual(resp.status_code, 502)
        self.assertFalse(LoginOTP.objects.filter(user=self.patient).exists())

    def _trust(self, email="otp@test.com"):
        challenge = self._start(email)["challenge"]
        resp = self._verify(challenge, _emailed_code(), trust_device=True)
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()["trusted_device_token"]

    def test_trusted_device_skips_the_code_for_patient_and_doctor(self):
        for email in ["otp@test.com", "otpdoc@test.com"]:
            token = self._trust(email)
            count = len(mail.outbox)
            data = self._start(email, trusted_device_token=token)
            self.assertFalse(data["otp_required"])
            self.assertEqual(data["user"]["email"], email)
            self.assertTrue(data["access"])
            self.assertEqual(len(mail.outbox), count)

    def test_trusted_token_is_stored_hashed_and_lasts_thirty_days(self):
        token = self._trust()
        device = TrustedDevice.objects.get(user=self.patient)
        self.assertNotEqual(device.token_hash, token)
        self.assertNotIn(token, device.token_hash)
        self.assertAlmostEqual(device.expires_at, timezone.now() + timedelta(days=30), delta=timedelta(minutes=1))

    def test_trusted_token_still_needs_the_password(self):
        token = self._trust()
        resp = self._post("/api/accounts/login", {"email": "otp@test.com", "password": "wrong", "trusted_device_token": token})
        self.assertEqual(resp.status_code, 401)

    def test_expired_trust_asks_for_the_code_again(self):
        token = self._trust()
        TrustedDevice.objects.filter(user=self.patient).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertTrue(self._start(trusted_device_token=token)["otp_required"])

    def test_another_accounts_or_made_up_token_is_not_trusted(self):
        token = self._trust("otpdoc@test.com")
        self.assertTrue(self._start(trusted_device_token=token)["otp_required"])
        self.assertTrue(self._start(trusted_device_token="made-up")["otp_required"])

    def test_changing_password_ends_trust_and_pending_codes(self):
        token = self._trust()
        challenge = self._start()["challenge"]
        code = _emailed_code()
        access = RefreshToken.for_user(self.patient).access_token
        resp = self.client.post(
            "/api/accounts/me/change-password",
            data=json.dumps({"current_password": "Password123!", "new_password": "NewPass456!"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {access}",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(TrustedDevice.objects.filter(user=self.patient).exists())
        self.assertEqual(self._verify(challenge, code).status_code, 400)
        again = self._post("/api/accounts/login", {"email": "otp@test.com", "password": "NewPass456!", "trusted_device_token": token})
        self.assertTrue(again.json()["otp_required"])

    def test_staff_can_never_trust_a_device(self):
        url = "/api/accounts/staff/login"
        challenge = self._start("otpstaff@test.com", url)["challenge"]
        resp = self._verify(challenge, _emailed_code(), trust_device=True)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIsNone(resp.json()["trusted_device_token"])
        self.assertFalse(TrustedDevice.objects.filter(user=self.staff).exists())

        # Even a trust row that somehow exists is ignored at the staff portal.
        token = "planted"
        TrustedDevice.objects.create(
            user=self.staff, token_hash=hashlib.sha256(token.encode()).hexdigest(),
            expires_at=timezone.now() + timedelta(days=30),
        )
        self.assertTrue(self._start("otpstaff@test.com", url, trusted_device_token=token)["otp_required"])

    def test_portals_stay_separate_before_any_code_is_sent(self):
        self.assertEqual(self._post("/api/accounts/login", {"email": "otpstaff@test.com", "password": "Password123!"}).status_code, 403)
        self.assertEqual(self._post("/api/accounts/staff/login", {"email": "otp@test.com", "password": "Password123!"}).status_code, 403)
        self.assertEqual(mail.outbox, [])


class CancelRegistrationTests(TestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(
            MEDIA_ROOT=media,
            STORAGES={
                "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
                "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
            },
        )
        override.enable()
        self.addCleanup(override.disable)
        self.media = media

    def _register_patient(self, email="typo@example.com"):
        resp = self.client.post(
            "/api/accounts/register/patient",
            data={
                "email": email,
                "password": "Password123!",
                "first_name": "Jane",
                "last_name": "Doe",
                "date_of_birth": "1990-01-01",
                "phone": "09123456789",
            },
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def _register_doctor(self, email="typo.doc@example.com"):
        resp = self.client.post(
            "/api/accounts/register/doctor",
            data={
                "email": email,
                "password": "Password123!",
                "first_name": "John",
                "last_name": "Doe",
                "date_of_birth": "1980-01-01",
                "phone": "09123456789",
                "practice_location": "NCR",
                "license_number": "1234567",
                "registration_number": "1234567",
                "registration_date": "2020-01-01",
                "expiry_date": "2027-01-01",
                "license_front": license_photo("front.jpg"),
                "license_back": license_photo("back.jpg"),
            },
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def _cancel(self, access):
        return self.client.post("/api/accounts/register/cancel", HTTP_AUTHORIZATION=f"Bearer {access}")

    def _stored_files(self):
        return [name for _, _, names in os.walk(self.media) for name in names]

    def test_patient_can_cancel_and_register_again_with_the_same_email(self):
        session = self._register_patient()
        self.assertEqual(self._cancel(session["access"]).status_code, 200)
        self.assertFalse(User.objects.filter(email="typo@example.com").exists())
        self._register_patient()

    def test_doctor_cancel_removes_files_and_staff_notification_and_frees_the_license(self):
        staff = User.objects.create_user(username="st", email="st@test.com", password="x", role=User.Role.STAFF)
        session = self._register_doctor()
        self.assertEqual(len(self._stored_files()), 2)
        self.assertEqual(Notification.objects.filter(recipient=staff).count(), 1)

        self.assertEqual(self._cancel(session["access"]).status_code, 200)

        self.assertEqual(self._stored_files(), [])
        self.assertEqual(Notification.objects.filter(recipient=staff).count(), 0)
        self._register_doctor(email="fixed.doc@example.com")

    def test_the_link_already_emailed_stops_working(self):
        from accounts.api import _generate_verification_token

        session = self._register_patient()
        token = _generate_verification_token(User.objects.get(email="typo@example.com"))
        self._cancel(session["access"])
        resp = self.client.post(
            "/api/accounts/verify-email",
            data=json.dumps({"token": token}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 400)

    def test_the_session_stops_working(self):
        session = self._register_patient()
        self._cancel(session["access"])
        resp = self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {session['access']}")
        self.assertEqual(resp.status_code, 401)

    def test_verified_account_is_kept(self):
        session = self._register_patient()
        User.objects.filter(email="typo@example.com").update(is_verified=True)
        self.assertEqual(self._cancel(session["access"]).status_code, 409)
        self.assertTrue(User.objects.filter(email="typo@example.com").exists())

    def test_suspended_account_is_kept(self):
        session = self._register_patient()
        User.objects.filter(email="typo@example.com").update(is_suspended=True)
        self.assertEqual(self._cancel(session["access"]).status_code, 401)
        self.assertTrue(User.objects.filter(email="typo@example.com").exists())

    def test_staff_account_is_kept(self):
        staff = User.objects.create_user(username="st", email="st@test.com", password="x", role=User.Role.STAFF)
        self.assertEqual(self._cancel(RefreshToken.for_user(staff).access_token).status_code, 409)
        self.assertTrue(User.objects.filter(pk=staff.pk).exists())

    def test_account_with_an_appointment_is_kept(self):
        session = self._register_patient()
        patient_user = User.objects.get(email="typo@example.com")
        doctor_user = User.objects.create_user(username="dr", email="dr@test.com", password="x", role=User.Role.DOCTOR)
        Appointment.objects.create(
            doctor=Doctor.objects.create(user=doctor_user),
            patient=patient_user.patient_profile,
            consultation_type="general",
            schedule_date=timezone.now().date(),
            schedule_time=timezone.now().time(),
        )
        self.assertEqual(self._cancel(session["access"]).status_code, 409)
        self.assertTrue(User.objects.filter(pk=patient_user.pk).exists())

    def test_needs_a_login(self):
        self.assertEqual(self.client.post("/api/accounts/register/cancel").status_code, 401)


@override_settings(GOOGLE_CLIENT_ID="test-client")
class GoogleSignInTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="ana@gmail.com", email="ana@gmail.com", password="Password123!",
            first_name="Ana", last_name="Reyes", role=User.Role.PATIENT,
        )
        Patient.objects.create(user=self.user)

    def _sign_in(self, google_says=None, error=None, role=None):
        google_says = {"email": "ana@gmail.com", "email_verified": True, "sub": "google-1", **(google_says or {})}
        with patch("accounts.api.google_id_token.verify_oauth2_token", return_value=google_says, side_effect=error) as verify:
            resp = self.client.post(
                "/api/accounts/google-auth", data=json.dumps({"credential": "x", "role": role}),
                content_type="application/json",
            )
        self.verify = verify
        return resp

    def test_unverified_account_becomes_verified(self):
        resp = self._sign_in()
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()["user"]["is_verified"])
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_verified)
        self.assertIsNotNone(self.user.email_verified_at)

    def test_a_password_set_before_google_proved_the_email_stops_working(self):
        # Issued a minute ago: revocation compares whole seconds, so that a
        # sign-in's own new tokens pass.
        before = RefreshToken.for_user(self.user).access_token
        before["iat"] = int(timezone.now().timestamp()) - 60
        self._sign_in()
        self.user.refresh_from_db()
        self.assertFalse(self.user.has_usable_password())
        self.assertEqual(self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {before}").status_code, 401)

    def test_the_tokens_from_that_sign_in_work(self):
        access = self._sign_in().json()["access"]
        self.assertEqual(self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {access}").status_code, 200)

    def test_verified_account_keeps_its_password(self):
        User.objects.filter(pk=self.user.pk).update(is_verified=True)
        self.assertEqual(self._sign_in().status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("Password123!"))

    def test_email_google_hasnt_confirmed_is_refused(self):
        self.assertEqual(self._sign_in({"email_verified": False}).status_code, 400)
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_verified)

    def test_not_reaching_google_says_so(self):
        with self.assertLogs("accounts.api", level="ERROR"):
            resp = self._sign_in(error=TransportError("timed out"))
        self.assertEqual(resp.status_code, 503)
        self.assertIn("couldn't reach Google", resp.json()["detail"])

    def test_bad_credentials_are_refused_not_a_server_error(self):
        for error in (ValueError("expired"), GoogleAuthError("wrong issuer")):
            self.assertEqual(self._sign_in(error=error).status_code, 400)

    def test_waiting_on_googles_keys_is_time_limited(self):
        self._sign_in()
        self.assertEqual(self.verify.call_args.args[1].keywords["timeout"], 10)

    def test_long_photo_address_fits(self):
        picture = "https://lh3.googleusercontent.com/a/" + "x" * 300
        self.assertEqual(self._sign_in({"picture": picture}).status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.profile_picture.name, picture)
        self.assertGreaterEqual(User._meta.get_field("profile_picture").max_length, len(picture))

    def test_no_account_on_the_login_page_says_sign_up(self):
        self.assertEqual(self._sign_in({"email": "new@gmail.com"}).status_code, 404)

    def test_a_google_photo_isnt_treated_as_our_file(self):
        self._sign_in({"picture": "https://lh3.googleusercontent.com/a/photo"})
        self.user.refresh_from_db()
        self.assertEqual(account_uploads(self.user), [])


class AccountDeletionTests(TestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(
            MEDIA_ROOT=media,
            STORAGES={
                "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
                "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
            },
        )
        override.enable()
        self.addCleanup(override.disable)
        self.media = media

        self.staff = User.objects.create_user(username="st", email="st@test.com", password="x", role=User.Role.STAFF)
        self.patient_user = User.objects.create_user(
            username="ana@test.com", email="ana@test.com", password="x", first_name="Ana", last_name="Reyes",
            role=User.Role.PATIENT, is_verified=True, phone="09171234567",
        )
        self.patient = Patient.objects.create(
            user=self.patient_user, id_front=SimpleUploadedFile("id.jpg", b"id-photo", content_type="image/jpeg"),
        )
        self.doctor_user = User.objects.create_user(
            username="ben@test.com", email="ben@test.com", password="x", first_name="Ben", last_name="Cruz",
            role=User.Role.DOCTOR, is_verified=True,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True, bio="About me")

    def _request(self, user, days_ago=1, status=AccountDeletionRequest.Status.PENDING):
        return AccountDeletionRequest.objects.create(
            user=user, reason="Leaving", status=status,
            scheduled_deletion_date=timezone.now() - timedelta(days=days_ago),
        )

    def _appointment(self, status=Appointment.Status.COMPLETED):
        return Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="Chest pain", status=status,
            schedule_date=timezone.now().date(), schedule_time=timezone.now().time(),
        )

    def _stored_files(self):
        return [name for _, _, names in os.walk(self.media) for name in names]

    def test_patient_records_go_and_the_payment_ledger_stays(self):
        appointment = self._appointment()
        Emr.objects.create(doctor=self.doctor, patient=self.patient, appointment=appointment, diagnosis="Flu")
        payment = Payment.objects.create(appointment=appointment, amount=110000, status=Payment.Status.PAID)
        PaymentTransaction.objects.create(kind=PaymentTransaction.Kind.CHARGE, amount=1100, payment=payment)
        request = self._request(self.patient_user)
        self.assertEqual(len(self._stored_files()), 1)

        self.assertEqual(delete_due_accounts(), 1)

        self.patient_user.refresh_from_db()
        appointment.refresh_from_db()
        request.refresh_from_db()
        self.assertEqual(self.patient_user.get_full_name(), "Deleted User")
        self.assertFalse(self.patient_user.is_active)
        self.assertEqual(self.patient_user.phone, "")
        self.assertFalse(Emr.objects.filter(patient=self.patient).exists())
        self.assertEqual(appointment.consultation_type, "Removed")
        self.assertTrue(PaymentTransaction.objects.filter(payment=payment).exists())
        self.assertEqual(self._stored_files(), [])
        self.assertEqual(request.status, AccountDeletionRequest.Status.COMPLETED)
        self.assertEqual(request.reason, "")
        self.assertEqual(mail.outbox[-1].to, ["ana@test.com"])

    def test_deleted_log_keeps_no_email_address(self):
        self._request(self.patient_user)
        delete_due_accounts()
        log = AccountDeletionLog.objects.get()
        self.assertNotIn("ana", log.email)
        self.assertEqual(log.role, User.Role.PATIENT)

    def test_email_can_register_again_and_old_session_ends(self):
        token = RefreshToken.for_user(self.patient_user)
        self._request(self.patient_user)
        delete_due_accounts()
        self.assertEqual(
            self.client.get("/api/accounts/me", HTTP_AUTHORIZATION=f"Bearer {token.access_token}").status_code, 401,
        )
        resp = self.client.post(
            "/api/accounts/register/patient",
            data={
                "email": "ana@test.com", "password": "Password123!", "first_name": "Ana", "last_name": "Reyes",
                "date_of_birth": "1990-01-01", "phone": "09171234567",
            },
        )
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_doctor_deletion_keeps_the_patients_records(self):
        appointment = self._appointment()
        record = Emr.objects.create(
            doctor=self.doctor, patient=self.patient, appointment=appointment,
            signed_by_name="Dr. Ben Cruz", signed_by_license="1234567",
        )
        self._request(self.doctor_user)

        self.assertEqual(delete_due_accounts(), 1)

        self.doctor.refresh_from_db()
        record.refresh_from_db()
        self.assertFalse(self.doctor.is_listed)
        self.assertFalse(self.doctor.verification_status)
        self.assertEqual(self.doctor.bio, "")
        self.assertEqual(record.signed_by_name, "Dr. Ben Cruz")

    def test_chats_go_for_a_deleted_account(self):
        thread = ChatThread.objects.create(user_low=self.patient_user, user_high=self.doctor_user)
        ChatParticipant.objects.create(thread=thread, user=self.patient_user)
        ChatParticipant.objects.create(thread=thread, user=self.doctor_user)
        ChatMessage.objects.create(thread=thread, sender=self.patient_user, message_text="Hello")
        self._request(self.patient_user)
        delete_due_accounts()
        self.assertFalse(ChatThread.objects.filter(pk=thread.pk).exists())

    def test_other_peoples_entries_stop_naming_them(self):
        ActivityLog.objects.create(user=self.doctor_user, action=ActivityLog.Action.UPDATED_PROFILE, details="Saw Ana Reyes")
        Notification.objects.create(
            recipient=self.doctor_user, notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
            title="Cancelled", body="Ana Reyes cancelled",
        )
        self._request(self.patient_user)
        delete_due_accounts()
        self.assertEqual(ActivityLog.objects.get(user=self.doctor_user).details, "Saw Deleted User")
        self.assertFalse(Notification.objects.filter(body__contains="Ana Reyes").exists())

    def test_not_due_cancelled_and_rejected_are_left_alone(self):
        self._request(self.patient_user, days_ago=-1)
        self._request(self.patient_user, status=AccountDeletionRequest.Status.CANCELLED)
        self._request(self.patient_user, status=AccountDeletionRequest.Status.REJECTED)
        self.assertEqual(delete_due_accounts(), 0)
        self.patient_user.refresh_from_db()
        self.assertTrue(self.patient_user.is_active)

    def test_unreviewed_and_approved_requests_both_run(self):
        self._request(self.patient_user, status=AccountDeletionRequest.Status.APPROVED)
        self._request(self.doctor_user, status=AccountDeletionRequest.Status.PENDING)
        self.assertEqual(delete_due_accounts(), 2)

    def _assert_on_hold(self, user):
        request = self._request(user)
        self.assertEqual(delete_due_accounts(), 0)
        delete_due_accounts()
        user.refresh_from_db()
        request.refresh_from_db()
        self.assertTrue(user.is_active)
        self.assertEqual(request.status, AccountDeletionRequest.Status.PENDING)
        # Told once, however many sweeps find it waiting.
        self.assertEqual(Notification.objects.filter(recipient=self.staff, title="Account deletion on hold").count(), 1)

    def test_open_appointment_holds_the_deletion(self):
        self._appointment(status=Appointment.Status.CONFIRMED)
        self._assert_on_hold(self.patient_user)

    def test_unsettled_refund_holds_the_deletion(self):
        appointment = self._appointment(status=Appointment.Status.CANCELLED)
        payment = Payment.objects.create(appointment=appointment, amount=100000)
        RefundRequest.objects.create(
            appointment=appointment, payment=payment, patient=self.patient, doctor=self.doctor, amount=1000,
            reason="x", status=RefundRequest.Status.APPROVED, disbursement_status=RefundRequest.DisbursementStatus.FAILED,
        )
        self._assert_on_hold(self.patient_user)

    def test_unpaid_earnings_hold_a_doctors_deletion(self):
        DoctorEarning.objects.create(
            appointment=self._appointment(), doctor=self.doctor, gross_amount=1000, platform_fee=0, net_amount=995,
            status=DoctorEarning.Status.PENDING,
        )
        self._assert_on_hold(self.doctor_user)

    def test_suspended_account_is_held(self):
        User.objects.filter(pk=self.patient_user.pk).update(is_suspended=True)
        self.patient_user.refresh_from_db()
        self._assert_on_hold(self.patient_user)

    def test_the_sweep_runs_it(self):
        self._request(self.patient_user)
        self.assertEqual(run_all_sweeps()["accounts_deleted"], 1)

    def test_one_failure_doesnt_stop_the_rest(self):
        self._request(self.patient_user)
        self._request(self.doctor_user)
        with patch("accounts.deletion._erase_patient", side_effect=RuntimeError("boom")):
            self.assertEqual(delete_due_accounts(), 1)
        self.patient_user.refresh_from_db()
        self.assertTrue(self.patient_user.is_active)


class FeePolicyTests(TestCase):
    # The worked example in the Terms of Service (Consultation, Platform, and
    # Transfer Fees); change the page if these rates or this result change.
    @override_settings(
        PLATFORM_FEE_RATE=Decimal("10"), TRANSFER_FEE_RATE=Decimal("1.5"), TAX_RATE=Decimal("12"),
        WITHHOLDING_TAX_RATE=Decimal("0.5"), PLATFORM_FEE_PAID_BY="patient", TRANSFER_FEE_PAID_BY="platform",
        TAX_BASE="platform_fee", TAX_PRICING="inclusive",
    )
    def test_terms_example(self):
        fees = compute_fee_breakdown(1000)
        self.assertEqual(fees["platform_fee_amount"], Decimal("100.00"))
        self.assertEqual(fees["tax_amount"], Decimal("10.71"))
        self.assertEqual(fees["total_amount"], Decimal("1100.00"))
        self.assertEqual(fees["transfer_fee_amount"], Decimal("16.50"))
        self.assertEqual(fees["withholding_tax"], Decimal("5.00"))
        self.assertEqual(fees["doctor_net"], Decimal("995.00"))


class LogoutAuditTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="lo", email="lo@test.com", password="x", role=User.Role.PATIENT)
        self.headers = {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(self.user).access_token}"}

    def _logged(self):
        return ActivityLog.objects.filter(user=self.user, action=ActivityLog.Action.LOGGED_OUT)

    def test_logging_out_is_recorded_and_marks_offline(self):
        User.objects.filter(pk=self.user.pk).update(last_seen_at=timezone.now())
        resp = self.client.post("/api/accounts/me/logout", **self.headers)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(self._logged().count(), 1)
        self.assertEqual(self._logged().first().module, "Authentication")
        self.user.refresh_from_db()
        self.assertIsNone(self.user.last_seen_at)

    def test_a_session_ending_by_itself_is_not_recorded(self):
        self.assertEqual(self.client.post("/api/accounts/me/offline", **self.headers).status_code, 200)
        self.assertEqual(self._logged().count(), 0)

    def test_needs_a_login(self):
        self.assertEqual(self.client.post("/api/accounts/me/logout").status_code, 401)

    def test_the_audit_log_can_filter_by_it(self):
        self.client.post("/api/accounts/me/logout", **self.headers)
        rows = self.client.get("/api/core/activity-logs?action=logged_out", **self.headers)
        self.assertEqual(rows.status_code, 200, rows.content)
        self.assertEqual(rows.json()["count"], 1)

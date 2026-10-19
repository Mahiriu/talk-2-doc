from datetime import date
import json
from django.test import TestCase
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, User
from doctors.models import DoctorLicense
from doctors.testing import license_photo


def _make_doctor_user(email="dr.test@example.com"):
    user = User.objects.create_user(
        username=email,
        email=email,
        password="Password123!",
        first_name="Test",
        last_name="Doctor",
        role=User.Role.DOCTOR,
    )
    Doctor.objects.create(user=user, practice_location="NCR")
    return user


class DoctorPrcValidationTests(TestCase):
    def setUp(self):
        self.user = _make_doctor_user()
        self.doctor = self.user.doctor_profile
        token = RefreshToken.for_user(self.user).access_token
        self.auth = {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_update_profile_prc_valid_7_digits(self):
        resp = self.client.patch(
            "/api/doctors/me/profile",
            data=json.dumps({"license_number": "1234567"}),
            content_type="application/json",
            **self.auth,
        )
        self.assertEqual(resp.status_code, 200)
        license = self.doctor.licenses.first()
        self.assertIsNotNone(license)
        self.assertEqual(license.license_number, "1234567")

    def test_update_profile_prc_valid_under_7_digits(self):
        resp = self.client.patch(
            "/api/doctors/me/profile",
            data=json.dumps({"license_number": "123456"}),
            content_type="application/json",
            **self.auth,
        )
        self.assertEqual(resp.status_code, 200)
        license = self.doctor.licenses.first()
        self.assertEqual(license.license_number, "123456")

    def test_update_profile_prc_rejects_more_than_7_digits(self):
        resp = self.client.patch(
            "/api/doctors/me/profile",
            data=json.dumps({"license_number": "12345678"}),
            content_type="application/json",
            **self.auth,
        )
        # Should be rejected (400 or 422 unprocessable entity)
        self.assertIn(resp.status_code, (400, 422))

    def test_update_profile_prc_rejects_letters(self):
        resp = self.client.patch(
            "/api/doctors/me/profile",
            data=json.dumps({"license_number": "PRC1234"}),
            content_type="application/json",
            **self.auth,
        )
        self.assertIn(resp.status_code, (400, 422))

    def test_create_license_valid_7_digits(self):
        front = license_photo("front.jpg")
        back = license_photo("back.jpg")
        resp = self.client.post(
            "/api/doctors/me/license",
            data={
                "license_number": "7654321",
                "registration_number": "7654321",
                "registration_date": "2024-01-01",
                "valid_from": "2024-01-01",
                "expiry_date": "2027-01-01",
                "issuing_authority": "PRC",
                "license_front": front,
                "license_back": back,
            },
            **self.auth,
        )
        self.assertEqual(resp.status_code, 200)

    def test_create_license_rejects_over_7_digits(self):
        front = license_photo("front.jpg")
        back = license_photo("back.jpg")
        resp = self.client.post(
            "/api/doctors/me/license",
            data={
                "license_number": "12345678",
                "registration_number": "12345678",
                "registration_date": "2024-01-01",
                "valid_from": "2024-01-01",
                "expiry_date": "2027-01-01",
                "issuing_authority": "PRC",
                "license_front": front,
                "license_back": back,
            },
            **self.auth,
        )
        self.assertIn(resp.status_code, (400, 422))


class LicenseNumberUniquenessTests(TestCase):
    """A PRC license number can belong to only one doctor; the same doctor
    can keep using theirs (e.g. on renewal)."""

    def setUp(self):
        self.user = _make_doctor_user("dr.one@example.com")
        self.doctor = self.user.doctor_profile
        self.auth = {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(self.user).access_token}"}
        other_user = _make_doctor_user("dr.two@example.com")
        DoctorLicense.objects.create(
            doctor=other_user.doctor_profile, license_number="1111111",
            registration_date=date(2024, 1, 1), valid_from=date(2024, 1, 1),
            expiry_date=date(2027, 1, 1), issuing_authority="PRC",
        )

    def _submit_license(self, number):
        return self.client.post(
            "/api/doctors/me/license",
            data={
                "license_number": number,
                "registration_number": number,
                "registration_date": "2024-01-01",
                "valid_from": "2024-01-01",
                "expiry_date": "2027-01-01",
                "issuing_authority": "PRC",
                "license_front": license_photo("front.jpg"),
                "license_back": license_photo("back.jpg"),
            },
            **self.auth,
        )

    def test_profile_update_rejects_another_doctors_number(self):
        resp = self.client.patch(
            "/api/doctors/me/profile",
            data=json.dumps({"license_number": "1111111"}),
            content_type="application/json",
            **self.auth,
        )
        self.assertEqual(resp.status_code, 409)

    def test_license_submission_rejects_another_doctors_number(self):
        self.assertEqual(self._submit_license("1111111").status_code, 409)

    def test_same_doctor_can_resubmit_their_own_number(self):
        self.assertEqual(self._submit_license("2222222").status_code, 200)
        self.assertEqual(self._submit_license("2222222").status_code, 200)
        self.assertEqual(self.doctor.licenses.filter(license_number="2222222").count(), 2)

    def test_blank_numbers_are_not_treated_as_duplicates(self):
        self.assertFalse(DoctorLicense.number_taken_by_another_doctor(""))

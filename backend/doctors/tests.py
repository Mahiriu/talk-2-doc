from datetime import date
import json
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, User
from doctors.models import DoctorLicense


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
        front = SimpleUploadedFile("front.jpg", b"image_content", content_type="image/jpeg")
        back = SimpleUploadedFile("back.jpg", b"image_content", content_type="image/jpeg")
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
        front = SimpleUploadedFile("front.jpg", b"image_content", content_type="image/jpeg")
        back = SimpleUploadedFile("back.jpg", b"image_content", content_type="image/jpeg")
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

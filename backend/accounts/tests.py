from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase


class DoctorRegistrationPrcTests(TestCase):
    def _post_doctor(self, license_number):
        front = SimpleUploadedFile("front.jpg", b"fake_front", content_type="image/jpeg")
        back = SimpleUploadedFile("back.jpg", b"fake_back", content_type="image/jpeg")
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

    def test_register_doctor_rejects_over_7_digits_prc(self):
        resp = self._post_doctor("12345678")
        self.assertIn(resp.status_code, (400, 422))

    def test_register_doctor_rejects_letters_prc(self):
        resp = self._post_doctor("ABC1234")
        self.assertIn(resp.status_code, (400, 422))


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


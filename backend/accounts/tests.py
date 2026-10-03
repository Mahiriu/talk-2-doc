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

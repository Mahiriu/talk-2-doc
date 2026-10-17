from django.test import TestCase
from ninja_jwt.tokens import RefreshToken
from accounts.models import Doctor, User
from doctors.models import DoctorLicense
from notifications.models import Notification


def _auth_header(user):
    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


class StaffVerificationNotificationTests(TestCase):
    def setUp(self):
        self.staff_user = User.objects.create_user(
            username="admin1",
            email="admin1@test.com",
            password="pass1234",
            first_name="Admin",
            last_name="User",
            role=User.Role.STAFF,
        )

        self.doctor_user = User.objects.create_user(
            username="doc_unverified",
            email="doc_unverified@test.com",
            password="pass1234",
            first_name="Jane",
            last_name="Smith",
            role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=False)
        self.license = DoctorLicense.objects.create(
            doctor=self.doctor,
            license_number="1234567",
            registration_number="1234567",
            registration_date="2024-01-01",
            valid_from="2024-01-01",
            expiry_date="2027-01-01",
        )

    def test_staff_notifications_include_unverified_doctor_requirements(self):
        # Staff calls GET /api/notifications/
        resp = self.client.get("/api/notifications/", **_auth_header(self.staff_user))
        self.assertEqual(resp.status_code, 200)

        items = resp.json().get("items", [])
        self.assertTrue(any(
            item.get("notification_type") == Notification.NotificationType.VERIFICATION_SUBMITTED
            and item.get("link") == f"/admin-verifications/{self.doctor.id}"
            and "Dr. Jane Smith" in item.get("body", "")
            for item in items
        ))

    def test_staff_unread_count_includes_unverified_doctor(self):
        resp = self.client.get("/api/notifications/unread-count", **_auth_header(self.staff_user))
        self.assertEqual(resp.status_code, 200)
        self.assertGreaterEqual(resp.json().get("count", 0), 1)

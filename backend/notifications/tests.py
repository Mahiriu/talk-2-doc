from datetime import time, timedelta

from django.utils import timezone

from accounts.models import Patient
from appointments.models import Appointment
from notifications.services import notify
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


class NotificationLinkAndUrgentTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(username="nd", email="nd@test.com", password="x", first_name="Ana", last_name="Cruz", role=User.Role.DOCTOR)
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(username="np", email="np@test.com", password="x", first_name="Mike", last_name="C.", role=User.Role.PATIENT)
        self.patient = Patient.objects.create(user=self.patient_user)
        self.today = timezone.localdate()

    def _appointment(self, on, status=Appointment.Status.COMPLETED):
        return Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="Checkup", schedule_date=on,
            schedule_time=time(10, 0), duration_minutes=30, status=status, is_paid=True,
        )

    def _list(self):
        resp = self.client.get("/api/notifications/", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def _notify(self, link="/appointments", **kwargs):
        kind = kwargs.pop("kind", Notification.NotificationType.APPOINTMENT_CONFIRMED)
        return notify(self.doctor_user, kind, "Title", link=link, **kwargs)

    def _link(self, n):
        return next(i["link"] for i in self._list()["items"] if i["id"] == str(n.id))

    def test_another_days_appointment_opens_its_own_page(self):
        past = self._appointment(self.today - timedelta(days=3))
        upcoming = self._appointment(self.today + timedelta(days=3), Appointment.Status.CONFIRMED)
        self.assertEqual(self._link(self._notify(related_appointment=past)), f"/appointments/{past.id}")
        self.assertEqual(self._link(self._notify(related_appointment=upcoming)), f"/appointments/{upcoming.id}")
        cancelled = self._appointment(self.today - timedelta(days=1), Appointment.Status.CANCELLED)
        self.assertEqual(self._link(self._notify("/appointments?tab=cancelled", related_appointment=cancelled)), f"/appointments/{cancelled.id}")

    def test_todays_appointment_keeps_its_link(self):
        today = self._appointment(self.today, Appointment.Status.CONFIRMED)
        self.assertEqual(self._link(self._notify(related_appointment=today)), "/appointments")

    def test_older_room_links_are_understood_without_the_appointment_recorded(self):
        past = self._appointment(self.today - timedelta(days=3))
        n = self._notify(f"/room/{past.id}", kind=Notification.NotificationType.MEET_STARTED)
        self.assertEqual(self._link(n), f"/appointments/{past.id}")

    def test_chat_messages_still_open_the_conversation(self):
        past = self._appointment(self.today - timedelta(days=3))
        n = self._notify(f"/room/{past.id}", kind=Notification.NotificationType.NEW_MESSAGE)
        self.assertEqual(self._link(n), f"/room/{past.id}")

    def test_old_notification_without_an_appointment_opens_past_appointments(self):
        n = self._notify()
        self.assertEqual(self._link(n), "/appointments")
        Notification.objects.filter(id=n.id).update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(self._link(n), "/appointments?tab=archive")

    def test_other_links_are_left_alone(self):
        past = self._appointment(self.today - timedelta(days=3))
        self.assertEqual(self._link(self._notify("/doctor-dashboard", related_appointment=past)), "/doctor-dashboard")

    def test_deleting_an_appointment_keeps_the_notification(self):
        past = self._appointment(self.today - timedelta(days=3))
        n = self._notify(related_appointment=past)
        past.delete()
        n.refresh_from_db()
        self.assertIsNone(n.related_appointment)

    def test_every_unread_urgent_is_listed_however_old(self):
        old = self._notify(is_urgent=True)
        Notification.objects.filter(id=old.id).update(created_at=timezone.now() - timedelta(days=30))
        for _ in range(100):
            self._notify()
        read = self._notify(is_urgent=True)
        Notification.objects.filter(id=read.id).update(is_read=True)
        data = self._list()
        self.assertEqual(data["stats"]["urgent"], 1)
        listed = [i for i in data["items"] if i["is_urgent"] and not i["is_read"]]
        self.assertEqual([i["id"] for i in listed], [str(old.id)])

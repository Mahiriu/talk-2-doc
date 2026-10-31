from django.test import SimpleTestCase
from core.text import title_case_name
from datetime import time
from decimal import Decimal
import json

from django.test import TestCase
from ninja_jwt.tokens import RefreshToken

from accounts.models import User, Doctor, Patient, AccountDeletionRequest
from doctors.models import ConsultationRate, DoctorAvailability
from payments.models import DoctorPayoutDetail
from notifications.models import Notification
from core.models import ActivityLog, SupportTicket


def _make_user(email, role, first_name="Test", last_name="User"):
    return User.objects.create_user(
        username=email,
        email=email,
        password="password123!",
        role=role,
        first_name=first_name,
        last_name=last_name,
        is_verified=True,
    )


class SupportTicketTests(TestCase):
    def setUp(self):
        self.staff_user = _make_user("admin@test.com", "staff", "Admin", "Staff")
        self.patient_user = _make_user("patient@test.com", "patient", "Juan", "Dela Cruz")
        self.doctor_user = _make_user("doctor@test.com", "doctor", "Maria", "Santos")

    def _auth(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_user_can_submit_support_ticket(self):
        resp = self.client.post(
            "/api/core/support-tickets",
            data=json.dumps({"subject": "Billing issue", "message": "My payment was double charged."}),
            content_type="application/json",
            **self._auth(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["subject"], "Billing issue")
        self.assertEqual(data["status"], "open")

        # Verify DB
        ticket = SupportTicket.objects.get(id=data["id"])
        self.assertEqual(ticket.user, self.patient_user)

        # Verify staff notification
        notif = Notification.objects.filter(
            recipient=self.staff_user,
            notification_type=Notification.NotificationType.SUPPORT_TICKET_SUBMITTED,
        ).first()
        self.assertIsNotNone(notif)
        self.assertIn("Billing issue", notif.body)

        # Verify activity log
        log = ActivityLog.objects.filter(
            user=self.patient_user,
            action=ActivityLog.Action.SUBMITTED_TICKET,
        ).first()
        self.assertIsNotNone(log)

    def test_staff_can_list_and_update_support_tickets(self):
        ticket = SupportTicket.objects.create(
            user=self.doctor_user,
            subject="Schedule sync question",
            message="How do I change recurring time slots?",
        )

        # Non-staff cannot access
        resp_forbidden = self.client.get(
            "/api/core/staff/support-tickets",
            **self._auth(self.patient_user),
        )
        self.assertEqual(resp_forbidden.status_code, 403)

        # Staff can list
        resp = self.client.get(
            "/api/core/staff/support-tickets",
            **self._auth(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(any(t["id"] == ticket.id for t in resp.json()))

        # Staff can update status and response
        patch_resp = self.client.patch(
            f"/api/core/staff/support-tickets/{ticket.id}",
            data=json.dumps({"status": "resolved", "admin_response": "Go to Doctor Schedule to edit."}),
            content_type="application/json",
            **self._auth(self.staff_user),
        )
        self.assertEqual(patch_resp.status_code, 200)
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, SupportTicket.Status.RESOLVED)
        self.assertEqual(ticket.admin_response, "Go to Doctor Schedule to edit.")


class DeletionNotificationTests(TestCase):
    def setUp(self):
        self.staff_user = _make_user("staff_del@test.com", "staff", "Staff", "Admin")
        self.patient_user = _make_user("pat_del@test.com", "patient", "Pedro", "Penduko")
        Patient.objects.create(user=self.patient_user)

    def _auth(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_deletion_request_and_cancellation_notify_staff(self):
        # Create deletion request
        resp = self.client.post(
            "/api/accounts/me/deletion-request",
            data=json.dumps({"reason": "Relocating abroad"}),
            content_type="application/json",
            **self._auth(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)

        notif_req = Notification.objects.filter(
            recipient=self.staff_user,
            notification_type=Notification.NotificationType.DELETION_REQUESTED,
        ).first()
        self.assertIsNotNone(notif_req)
        self.assertIn("Pedro Penduko", notif_req.body)

        # Cancel deletion request
        cancel_resp = self.client.post(
            "/api/accounts/me/cancel-deletion",
            data=json.dumps({"cancellation_reason": "Decided to keep using Talk2Doc"}),
            content_type="application/json",
            **self._auth(self.patient_user),
        )
        self.assertEqual(cancel_resp.status_code, 200)

        notif_cancel = Notification.objects.filter(
            recipient=self.staff_user,
            notification_type=Notification.NotificationType.DELETION_CANCELLED,
        ).first()
        self.assertIsNotNone(notif_cancel)
        self.assertIn("Pedro Penduko", notif_cancel.body)


class DoctorVisibilityAndSuspensionTests(TestCase):
    def setUp(self):
        self.doc_user = _make_user("vis_doc@test.com", "doctor", "Clara", "Reyes")
        self.doctor = Doctor.objects.create(
            user=self.doc_user,
            verification_status=True,
            specialization="Cardiology",
        )
        DoctorPayoutDetail.objects.create(
            doctor=self.doctor,
            method="bank",
            bank_name="BDO",
            account_number="1234567890",
            account_name="Dr. Clara Reyes",
            is_enabled=True,
        )

    def test_unconfigured_doctor_not_visible(self):
        # Doctor has payout enabled and verified, but NO rates and NO schedules
        resp = self.client.get("/api/accounts/doctors")
        self.assertEqual(resp.status_code, 200)
        items = resp.json().get("items", [])
        self.assertFalse(any(d["id"] == self.doctor.id for d in items))

        # Direct detail lookup also 404
        detail_resp = self.client.get(f"/api/accounts/doctors/{self.doctor.id}")
        self.assertEqual(detail_resp.status_code, 404)

        # Configure consultation rate
        ConsultationRate.objects.create(
            doctor=self.doctor,
            label="General Checkup",
            duration_minutes=30,
            rate_amount=500,
        )
        # Still not visible (missing schedule)
        resp2 = self.client.get("/api/accounts/doctors")
        items2 = resp2.json().get("items", [])
        self.assertFalse(any(d["id"] == self.doctor.id for d in items2))

        # Add active availability schedule
        DoctorAvailability.objects.create(
            doctor=self.doctor,
            day_of_week=DoctorAvailability.DayOfWeek.MONDAY,
            start_time=time(9, 0),
            end_time=time(17, 0),
            is_active=True,
        )

        # Now doctor is visible!
        resp3 = self.client.get("/api/accounts/doctors")
        items3 = resp3.json().get("items", [])
        self.assertTrue(any(d["id"] == self.doctor.id for d in items3))

        detail_resp3 = self.client.get(f"/api/accounts/doctors/{self.doctor.id}")
        self.assertEqual(detail_resp3.status_code, 200)

    def test_filter_options_only_include_bookable_doctors(self):
        self.doctor.practice_location = "Region III – Central Luzon"
        self.doctor.save()

        # Not bookable yet (no rates, no schedule) -> contributes no options
        resp = self.client.get("/api/accounts/doctors/filter-options")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"specializations": [], "locations": [], "combinations": []})

        ConsultationRate.objects.create(
            doctor=self.doctor,
            label="General Checkup",
            duration_minutes=30,
            rate_amount=500,
        )
        # Two slots: the joins must not duplicate the doctor's values
        for day in (DoctorAvailability.DayOfWeek.MONDAY, DoctorAvailability.DayOfWeek.TUESDAY):
            DoctorAvailability.objects.create(
                doctor=self.doctor,
                day_of_week=day,
                start_time=time(9, 0),
                end_time=time(17, 0),
                is_active=True,
            )

        resp2 = self.client.get("/api/accounts/doctors/filter-options")
        self.assertEqual(
            resp2.json(),
            {
                "specializations": ["Cardiology"],
                "locations": ["Region III – Central Luzon"],
                "combinations": [{"specialization": "Cardiology", "location": "Region III – Central Luzon"}],
            },
        )

        # Suspended doctors drop back out
        self.doc_user.is_suspended = True
        self.doc_user.save()
        resp3 = self.client.get("/api/accounts/doctors/filter-options")
        self.assertEqual(resp3.json(), {"specializations": [], "locations": [], "combinations": []})

    def test_suspended_doctor_hidden_and_forced_out(self):
        # Configure doctor fully
        ConsultationRate.objects.create(
            doctor=self.doctor,
            label="General Checkup",
            duration_minutes=30,
            rate_amount=500,
        )
        DoctorAvailability.objects.create(
            doctor=self.doctor,
            day_of_week=DoctorAvailability.DayOfWeek.MONDAY,
            start_time=time(9, 0),
            end_time=time(17, 0),
            is_active=True,
        )

        # Visible before suspension
        resp = self.client.get("/api/accounts/doctors")
        self.assertTrue(any(d["id"] == self.doctor.id for d in resp.json().get("items", [])))

        # Suspend doctor
        self.doc_user.is_suspended = True
        self.doc_user.suspension_reason = "Suspicious activity."
        self.doc_user.save()

        # Doctor is immediately hidden from patient listing and direct lookup
        resp_suspended = self.client.get("/api/accounts/doctors")
        self.assertFalse(any(d["id"] == self.doctor.id for d in resp_suspended.json().get("items", [])))

        detail_resp = self.client.get(f"/api/accounts/doctors/{self.doctor.id}")
        self.assertEqual(detail_resp.status_code, 404)

        # Doctor active token is immediately rejected with 401
        token = RefreshToken.for_user(self.doc_user).access_token
        auth_resp = self.client.get(
            "/api/core/activity-logs",
            HTTP_AUTHORIZATION=f"Bearer {token}",
        )
        self.assertEqual(auth_resp.status_code, 401)
        self.assertIn("suspended", auth_resp.json().get("detail", "").lower())

        # Unsuspend doctor
        self.doc_user.is_suspended = False
        self.doc_user.save()

        # Doctor is visible again!
        resp_unsuspended = self.client.get("/api/accounts/doctors")
        self.assertTrue(any(d["id"] == self.doctor.id for d in resp_unsuspended.json().get("items", [])))


class TitleCaseNameTests(SimpleTestCase):
    def test_names(self):
        for typed, expected in [
            ("mike c.", "Mike C."),
            ("MIKE C.", "Mike C."),
            ("  mike   c. ", "Mike C."),
            ("mIKE", "Mike"),
            ("o'brien", "O'Brien"),
            ("anne-marie", "Anne-Marie"),
            ("McDonald", "McDonald"),
            ("nu\u00f1ez", "Nu\u00f1ez"),
            ("JOSE RIZAL III", "Jose Rizal III"),
            ("jose rizal jr.", "Jose Rizal Jr."),
            ("", ""),
        ]:
            self.assertEqual(title_case_name(typed), expected, typed)
        self.assertEqual(title_case_name(None), "")

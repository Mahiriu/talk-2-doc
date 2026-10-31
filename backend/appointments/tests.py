import json
from unittest.mock import patch

import requests
from django.test import TestCase, override_settings
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import AccountDeletionRequest, Doctor, Patient, User
from appointments.models import Appointment, Review
from doctors.models import ConsultationRate, DoctorAvailability
from payments.models import DoctorPayoutDetail


def _next_weekday(weekday, after=None):
    """The next date (after today, or after `after`) falling on `weekday`
    (0 = Monday)."""
    from datetime import timedelta
    start = after or timezone.localdate()
    days = (weekday - start.weekday()) % 7 or 7
    return start + timedelta(days=days)


def _auth_header(user):
    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


class ReviewDisplayModeTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc1", email="doc1@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat1", email="pat1@test.com", password="pass1234",
            first_name="John", last_name="Doe", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.appointment1 = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="general",
            schedule_date=timezone.now().date(),
            schedule_time=timezone.now().time(),
            duration_minutes=30,
            is_paid=True,
            status=Appointment.Status.COMPLETED,
        )

    def test_review_model_display_mode_default_and_choices(self):
        review = Review.objects.create(
            appointment=self.appointment1,
            patient=self.patient,
            doctor=self.doctor,
            rating=5,
            comment="Great consult!",
        )
        self.assertEqual(review.display_mode, Review.DisplayMode.ANONYMOUS)
        self.assertEqual(Review.DisplayMode.choices, [
            ("anonymous", "Anonymous"),
            ("initials", "Initials"),
        ])

    def test_create_review_with_initials(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 5,
                "comment": "Very helpful doctor",
                "display_mode": "initials",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["display_mode"], "initials")
        self.assertEqual(data["rating"], 5)

        review = Review.objects.get(appointment=self.appointment1)
        self.assertEqual(review.display_mode, "initials")

    def test_create_review_with_anonymous(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 4,
                "comment": "Good visit",
                "display_mode": "anonymous",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["display_mode"], "anonymous")

        review = Review.objects.get(appointment=self.appointment1)
        self.assertEqual(review.display_mode, "anonymous")

    def test_create_review_default_display_mode_when_omitted(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 4,
                "comment": "Good visit",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["display_mode"], "anonymous")

    def test_create_review_rejects_invalid_display_mode(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 5,
                "comment": "Invalid mode",
                "display_mode": "public_full_name",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 400)

    def test_list_doctor_reviews_returns_display_mode(self):
        Review.objects.create(
            appointment=self.appointment1,
            patient=self.patient,
            doctor=self.doctor,
            rating=5,
            comment="Awesome",
            display_mode=Review.DisplayMode.INITIALS,
        )
        resp = self.client.get(f"/api/appointments/doctors/{self.doctor.id}/reviews")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        items = data.get("items", data) if isinstance(data, dict) else data
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["display_mode"], "initials")


class PatientDeletionBookingRestrictionTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc_test", email="doc_test@test.com", password="pass1234",
            first_name="Jane", last_name="Smith", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat_test", email="pat_test@test.com", password="pass1234",
            first_name="Bob", last_name="Taylor", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

    def test_pending_deletion_blocks_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("while your account deletion is scheduled", resp.json().get("detail", ""))

    def test_approved_deletion_blocks_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.APPROVED,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=25),
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("while your account deletion is scheduled", resp.json().get("detail", ""))

    def test_cancelled_deletion_does_not_block_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.CANCELLED,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=20),
            cancellation_reason="Changed my mind",
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        # Should NOT be blocked by the deletion check (may fail on dob or doctor config, but not deletion 403)
        detail = resp.json().get("detail", "")
        self.assertNotIn("while your account deletion is scheduled", detail)

    def test_rejected_deletion_does_not_block_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.REJECTED,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=20),
            admin_notes="Ongoing dispute",
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        # Should NOT be blocked by the deletion check
        detail = resp.json().get("detail", "")
        self.assertNotIn("while your account deletion is scheduled", detail)


class DoctorDeletionRestrictionTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc_del_test", email="doc_del_test@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(
            user=self.doctor_user,
            verification_status=True,
            practice_location="Metro Manila",
            specialization="Diagnostics",
        )
        self.rate = ConsultationRate.objects.create(
            doctor=self.doctor,
            rate_amount=1000,
            duration_minutes=30,
        )
        DoctorPayoutDetail.objects.create(
            doctor=self.doctor,
            method=DoctorPayoutDetail.Method.GCASH,
            account_name="Gregory House",
            account_number="09171234567",
            is_enabled=True,
        )
        DoctorAvailability.objects.create(
            doctor=self.doctor,
            day_of_week=timezone.now().strftime("%A").lower(),
            start_time="08:00:00",
            end_time="18:00:00",
            is_active=True,
        )

        self.patient_user = User.objects.create_user(
            username="pat_del_test", email="pat_del_test@test.com", password="pass1234",
            first_name="Lisa", last_name="Cuddy", role=User.Role.PATIENT,
            date_of_birth="1990-01-01",
        )
        self.patient = Patient.objects.create(user=self.patient_user)

    def test_doctor_with_pending_deletion_cannot_accept_appointment(self):
        appt = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_rate=self.rate,
            consultation_type="Checkup",
            schedule_date=timezone.now().date(),
            schedule_time="10:00:00",
            duration_minutes=30,
            consultation_fee=1000,
            status=Appointment.Status.PENDING,
        )
        AccountDeletionRequest.objects.create(
            user=self.doctor_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({"status": "confirmed"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("cannot accept appointments while your account deletion is scheduled", resp.json().get("detail", ""))

    def test_doctor_with_pending_deletion_cannot_be_booked_by_patient(self):
        AccountDeletionRequest.objects.create(
            user=self.doctor_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": self.rate.id,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("scheduled for deletion", resp.json().get("detail", ""))

    def test_doctor_with_pending_deletion_is_excluded_from_listings(self):
        # Before deletion request: doctor is in list
        resp = self.client.get("/api/accounts/doctors")
        self.assertEqual(resp.status_code, 200)
        items = resp.json().get("items", resp.json())
        doctor_ids = [d["id"] for d in items]
        self.assertIn(self.doctor.id, doctor_ids)

        # After deletion request: doctor is excluded
        del_req = AccountDeletionRequest.objects.create(
            user=self.doctor_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.get("/api/accounts/doctors")
        items = resp.json().get("items", resp.json())
        doctor_ids = [d["id"] for d in items]
        self.assertNotIn(self.doctor.id, doctor_ids)

        # Single doctor query also 404s
        resp_single = self.client.get(f"/api/accounts/doctors/{self.doctor.id}")
        self.assertEqual(resp_single.status_code, 404)

        # Once cancelled, doctor is visible again
        del_req.status = AccountDeletionRequest.Status.CANCELLED
        del_req.save()
        resp = self.client.get("/api/accounts/doctors")
        items = resp.json().get("items", resp.json())
        doctor_ids = [d["id"] for d in items]
        self.assertIn(self.doctor.id, doctor_ids)


class AppointmentConfirmationWorkflowTests(TestCase):
    def setUp(self):
        from datetime import date, time
        from payments.models import Payment

        self.doctor_user = User.objects.create_user(
            username="doc_wf", email="doc_wf@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)
        self.rate = ConsultationRate.objects.create(
            doctor=self.doctor, label="Checkup", rate_amount=1000, duration_minutes=30
        )
        DoctorAvailability.objects.create(
            doctor=self.doctor, day_of_week="monday", start_time=time(8, 0), end_time=time(18, 0), is_active=True
        )
        DoctorAvailability.objects.create(
            doctor=self.doctor, day_of_week="tuesday", start_time=time(8, 0), end_time=time(18, 0), is_active=True
        )

        self.patient_user = User.objects.create_user(
            username="pat_wf", email="pat_wf@test.com", password="pass1234",
            first_name="Jane", last_name="Doe", role=User.Role.PATIENT,
            date_of_birth=date(1995, 5, 10),
        )
        self.patient = Patient.objects.create(user=self.patient_user)

    def _make_appointment(self, status=Appointment.Status.PENDING_CONFIRMATION, schedule_date=None, schedule_time=None):
        from datetime import date, time, timedelta
        from payments.models import Payment
        d = schedule_date or (date.today() + timedelta(days=7))
        t = schedule_time or time(10, 0)
        appt = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_rate=self.rate,
            consultation_type="Checkup",
            schedule_date=d,
            schedule_time=t,
            duration_minutes=30,
            consultation_fee=1000,
            currency="PHP",
            status=status,
            is_paid=True,
        )
        Payment.objects.create(
            appointment=appt,
            amount=100000,
            currency="PHP",
            status=Payment.Status.PAID,
            provider="simulation",
            mode="simulation",
            paid_at=timezone.now(),
        )
        return appt

    def test_step2_doctor_accepts_appointment(self):
        appt = self._make_appointment()
        resp = self.client.post(
            f"/api/appointments/{appt.id}/accept",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CONFIRMED)

    def test_step2_doctor_rejects_refunds_automatically(self):
        from payments.models import Payment, RefundRequest
        appt = self._make_appointment()
        resp = self.client.post(
            f"/api/appointments/{appt.id}/reject",
            data=json.dumps({"reason": "Doctor in surgery"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.cancellation_reason, "Doctor in surgery")
        self.assertTrue(hasattr(appt, "refund_request"))
        self.assertEqual(appt.refund_request.status, RefundRequest.Status.APPROVED)
        self.assertTrue(appt.refund_request.is_automatic)
        self.assertEqual(appt.refund_request.reason_code, RefundRequest.ReasonCode.DOCTOR_DECLINED)
        self.assertEqual(appt.refund_request.disbursement_status, RefundRequest.DisbursementStatus.REFUNDED)
        payment = appt.payments.first()
        self.assertEqual(payment.status, Payment.Status.REFUNDED)
        # Payment and consultation statuses move together once refunded.
        self.assertEqual(appt.status, Appointment.Status.CANCELED_REFUNDED)

    def test_step3_patient_reschedule_flow_accepted(self):
        from datetime import date, time
        monday = _next_weekday(0)
        tuesday = monday + __import__('datetime').timedelta(days=1)
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED, schedule_date=monday, schedule_time=time(10, 0))

        # Patient requests reschedule to Tuesday 11:00
        resp = self.client.post(
            f"/api/appointments/{appt.id}/reschedule-request",
            data=json.dumps({
                "schedule_date": str(tuesday),
                "schedule_time": "11:00:00",
                "reason": "Need to move slot",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.PENDING_CONFIRMATION)
        self.assertTrue(appt.is_reschedule)
        self.assertEqual(appt.reschedule_date, tuesday)

        # Doctor accepts reschedule
        resp_doc = self.client.post(
            f"/api/appointments/{appt.id}/reschedule-review",
            data=json.dumps({"decision": "accept"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp_doc.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CONFIRMED)
        self.assertFalse(appt.is_reschedule)
        self.assertEqual(appt.schedule_date, tuesday)
        self.assertEqual(appt.schedule_time, time(11, 0))

    def test_step3_patient_reschedule_flow_rejected(self):
        from datetime import date, time
        monday = _next_weekday(0)
        tuesday = monday + __import__('datetime').timedelta(days=1)
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED, schedule_date=monday, schedule_time=time(10, 0))

        # Patient requests reschedule
        self.client.post(
            f"/api/appointments/{appt.id}/reschedule-request",
            data=json.dumps({
                "schedule_date": str(tuesday),
                "schedule_time": "11:00:00",
                "reason": "Change of plans",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        appt.refresh_from_db()

        # Doctor rejects reschedule
        resp_doc = self.client.post(
            f"/api/appointments/{appt.id}/reschedule-review",
            data=json.dumps({"decision": "reject", "reason": "Clinic is fully booked"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp_doc.status_code, 200)
        appt.refresh_from_db()
        # Reverts to original slot and confirmed
        self.assertEqual(appt.status, Appointment.Status.CONFIRMED)
        self.assertFalse(appt.is_reschedule)
        self.assertEqual(appt.schedule_date, monday)
        self.assertEqual(appt.schedule_time, time(10, 0))

    def test_step3_patient_cancellation_refunds_automatically(self):
        from payments.models import RefundRequest
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)

        resp_cancel = self.client.post(
            f"/api/appointments/{appt.id}/request-cancellation",
            data=json.dumps({"reason": "Personal emergency"}),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp_cancel.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appt.cancelled_by, Appointment.Party.PATIENT)
        self.assertEqual(appt.refund_request.reason_code, RefundRequest.ReasonCode.PATIENT_CANCELLED)
        self.assertEqual(appt.refund_request.status, RefundRequest.Status.APPROVED)
        self.assertEqual(appt.refund_request.disbursement_status, RefundRequest.DisbursementStatus.REFUNDED)

    def test_step3_legacy_cancellation_request_void_payment_refunds(self):
        from payments.models import RefundRequest
        appt = self._make_appointment(status=Appointment.Status.CANCELLATION_REQUESTED)
        resp_void = self.client.post(
            f"/api/appointments/{appt.id}/void-payment",
            data=json.dumps({"notes": "Approved full refund"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp_void.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appt.refund_request.reason_code, RefundRequest.ReasonCode.PATIENT_CANCELLATION_APPROVED)
        self.assertEqual(appt.refund_request.disbursement_status, RefundRequest.DisbursementStatus.REFUNDED)

    def test_step3_doctor_declines_cancellation_reverts_confirmed(self):
        # Cancellation requests only exist on bookings from before patients
        # could cancel directly.
        appt = self._make_appointment(status=Appointment.Status.CANCELLATION_REQUESTED)

        # Doctor declines cancellation
        resp_dec = self.client.post(
            f"/api/appointments/{appt.id}/decline-cancellation",
            data=json.dumps({"reason": "Too close to consultation time"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp_dec.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CONFIRMED)

    def test_step2_pending_confirmation_expiration_refunds_automatically(self):
        from datetime import date, time, timedelta
        from appointments.services import expire_stale_pending_confirmation
        from payments.models import RefundRequest

        # Appointment scheduled in past
        appt = self._make_appointment(
            status=Appointment.Status.PENDING_CONFIRMATION,
            schedule_date=timezone.now().date() - timedelta(days=1),
            schedule_time=time(9, 0),
        )
        count = expire_stale_pending_confirmation(doctor=self.doctor)
        self.assertEqual(count, 1)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appt.cancelled_by, Appointment.Party.SYSTEM)
        self.assertEqual(appt.refund_request.reason_code, RefundRequest.ReasonCode.BOOKING_EXPIRED)
        self.assertEqual(appt.refund_request.status, RefundRequest.Status.APPROVED)

    def test_patient_cannot_access_room_until_doctor_confirms(self):
        appt = self._make_appointment(status=Appointment.Status.PENDING_CONFIRMATION)
        resp = self.client.get(
            f"/api/appointments/{appt.id}",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertFalse(data["room_available"])
        self.assertFalse(data["meet_available"])

        # Doctor accepts appointment
        resp_acc = self.client.post(
            f"/api/appointments/{appt.id}/accept",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp_acc.status_code, 200)
        resp_after = self.client.get(
            f"/api/appointments/{appt.id}",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp_after.status_code, 200)
        data_after = resp_after.json()
        self.assertTrue(data_after["room_available"])

    def test_patient_cancellation_auto_refund_without_refund_reason(self):
        appt = self._make_appointment(status=Appointment.Status.PENDING)
        resp = self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({
                "status": "cancelled",
                "reason": "Family emergency",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appt.cancellation_reason, "Family emergency")
        self.assertTrue(hasattr(appt, "refund_request"))
        self.assertEqual(appt.refund_request.reason, "Family emergency")

    def test_patient_is_told_when_cancelling_before_the_doctor_confirms(self):
        from notifications.models import Notification
        appt = self._make_appointment(status=Appointment.Status.PENDING_CONFIRMATION)
        resp = self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({"status": "cancelled", "reason": "Busy"}),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)

        note = Notification.objects.get(
            recipient=self.patient_user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        )
        self.assertEqual(note.title, "Appointment cancelled")
        self.assertIn("refund", note.body)
        self.assertEqual(note.related_appointment, appt)
        # The doctor is still told as well.
        self.assertTrue(Notification.objects.filter(
            recipient=self.doctor_user,
            notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        ).exists())

    def test_patient_can_cancel_pending_confirmation_appointment(self):
        from payments.models import RefundRequest
        appt = self._make_appointment(status=Appointment.Status.PENDING_CONFIRMATION)
        appt.is_paid = True
        appt.save()

        resp = self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({"status": "cancelled", "reason": "Patient decided to cancel"}),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appt.cancellation_reason, "Patient decided to cancel")
        self.assertTrue(hasattr(appt, "refund_request"))
        self.assertEqual(appt.refund_request.status, RefundRequest.Status.APPROVED)


class AppointmentTabsTests(TestCase):
    def setUp(self):
        from datetime import time, timedelta
        from payments.models import Payment

        self.doctor_user = User.objects.create_user(
            username="tabs_doc", email="tabs_doc@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="tabs_pat", email="tabs_pat@test.com", password="pass1234",
            first_name="Jane", last_name="Doe", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.rate = ConsultationRate.objects.create(
            doctor=self.doctor, label="Checkup", duration_minutes=30, rate_amount=1000, currency="PHP"
        )

        today = timezone.localdate()
        self.today = today

        # 1. Upcoming: today (confirmed)
        self.appt_upcoming = self._create_appt(
            status=Appointment.Status.CONFIRMED,
            schedule_date=today + timedelta(days=2),
            schedule_time=time(14, 0),
        )
        # 2. Upcoming: in progress (live)
        self.appt_live = self._create_appt(
            status=Appointment.Status.IN_PROGRESS,
            schedule_date=today + timedelta(days=1),
            schedule_time=time(10, 0),
        )
        # 3. Upcoming as well: scheduled in 10 days, however far ahead it is
        self.appt_later = self._create_appt(
            status=Appointment.Status.CONFIRMED,
            schedule_date=today + timedelta(days=10),
            schedule_time=time(9, 0),
        )
        # 4. Archive: completed meeting
        self.appt_completed = self._create_appt(
            status=Appointment.Status.COMPLETED,
            schedule_date=today - timedelta(days=1),
            schedule_time=time(15, 0),
        )
        # 5. Cancelled: cancelled meeting
        self.appt_cancelled = self._create_appt(
            status=Appointment.Status.CANCELED_REFUNDED,
            schedule_date=today + timedelta(days=3),
            schedule_time=time(11, 0),
        )

    def _create_appt(self, status, schedule_date, schedule_time):
        from payments.models import Payment
        appt = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_rate=self.rate,
            consultation_type="Checkup",
            schedule_date=schedule_date,
            schedule_time=schedule_time,
            duration_minutes=30,
            consultation_fee=1000,
            currency="PHP",
            status=status,
            is_paid=True,
        )
        Payment.objects.create(
            appointment=appt,
            amount=100000,
            currency="PHP",
            status=Payment.Status.PAID,
            provider="simulation",
        )
        return appt

    def test_upcoming_tab_filtering_and_order(self):
        # Doctor view
        resp = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        ids = [item["id"] for item in items]
        self.assertIn(self.appt_upcoming.id, ids)
        self.assertIn(self.appt_live.id, ids)
        self.assertIn(self.appt_later.id, ids)
        self.assertNotIn(self.appt_completed.id, ids)
        self.assertNotIn(self.appt_cancelled.id, ids)
        # Live / in_progress meeting must be at the very top, then soonest first
        self.assertEqual(ids, [self.appt_live.id, self.appt_upcoming.id, self.appt_later.id])

        # Patient view
        resp_pat = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.patient_user))
        self.assertEqual(resp_pat.status_code, 200)
        pat_ids = [item["id"] for item in resp_pat.json()["items"]]
        self.assertIn(self.appt_upcoming.id, pat_ids)
        self.assertIn(self.appt_live.id, pat_ids)
        self.assertIn(self.appt_later.id, pat_ids)

    def test_upcoming_holds_every_active_status_however_far_ahead(self):
        from datetime import time, timedelta
        far = self.today + timedelta(days=60)
        request = self._create_appt(Appointment.Status.PENDING_CONFIRMATION, far, time(9, 0))
        cancelling = self._create_appt(Appointment.Status.CANCELLATION_REQUESTED, far, time(10, 0))

        resp = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.doctor_user))
        ids = [item["id"] for item in resp.json()["items"]]
        self.assertIn(request.id, ids)
        self.assertIn(cancelling.id, ids)

    def test_what_awaits_an_answer_can_be_asked_for_past_upcomings_first_page(self):
        # The doctor dashboard builds Pending Actions from both of these lists.
        from datetime import time, timedelta
        for hour in range(8, 18):
            self._create_appt(Appointment.Status.CONFIRMED, self.today + timedelta(days=4), time(hour, 0))
        request = self._create_appt(Appointment.Status.PENDING_CONFIRMATION, self.today + timedelta(days=60), time(9, 0))

        upcoming = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.doctor_user)).json()
        self.assertEqual(upcoming["count"], 14)
        self.assertNotIn(request.id, [item["id"] for item in upcoming["items"]])

        awaiting = self.client.get(
            "/api/appointments/?status=pending_confirmation,cancellation_requested", **_auth_header(self.doctor_user)
        ).json()
        self.assertEqual([item["id"] for item in awaiting["items"]], [request.id])

    def test_doctor_can_leave_todays_appointments_out_of_upcoming(self):
        from datetime import time, timedelta
        today_booking = self._create_appt(Appointment.Status.CONFIRMED, self.today, time(9, 0))
        today_request = self._create_appt(Appointment.Status.PENDING_CONFIRMATION, self.today, time(10, 0))
        tomorrow = self._create_appt(Appointment.Status.CONFIRMED, self.today + timedelta(days=1), time(9, 0))
        url = "/api/appointments/?tab=upcoming"

        full = [i["id"] for i in self.client.get(url, **_auth_header(self.doctor_user)).json()["items"]]
        self.assertIn(today_booking.id, full)

        ids = [i["id"] for i in self.client.get(f"{url}&exclude_today=true", **_auth_header(self.doctor_user)).json()["items"]]
        self.assertNotIn(today_booking.id, ids)
        self.assertNotIn(today_request.id, ids)
        self.assertIn(tomorrow.id, ids)
        # The session on the Today tab isn't listed twice, whatever its date.
        self.assertNotIn(self.appt_live.id, ids)

        # Patients have no Today tab, so their list never loses today's visits.
        pat = [i["id"] for i in self.client.get(f"{url}&exclude_today=true", **_auth_header(self.patient_user)).json()["items"]]
        self.assertIn(today_booking.id, pat)

    def test_every_appointment_is_on_upcoming_or_today_never_neither(self):
        from datetime import time, timedelta
        for days in (-1, 0, 1):
            self._create_appt(Appointment.Status.CANCELLATION_REQUESTED, self.today + timedelta(days=days), time(9, 0))
        upcoming = self.client.get(
            "/api/appointments/?tab=upcoming&exclude_today=true", **_auth_header(self.doctor_user)
        ).json()["items"]
        today = self.client.get("/api/queue/doctor", **_auth_header(self.doctor_user)).json()["timeline"]
        shown = [i["id"] for i in upcoming] + [r["id"] for r in today]
        everyone = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.doctor_user)).json()["items"]
        self.assertCountEqual(shown, [i["id"] for i in everyone])

    def test_retired_soon_tab_lists_nothing(self):
        # A page opened before the tab was retired must not see bookings twice.
        for user in (self.doctor_user, self.patient_user):
            resp = self.client.get("/api/appointments/?tab=soon", **_auth_header(user))
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.json(), {"items": [], "count": 0})

    def test_archive_tab_filtering(self):
        resp = self.client.get("/api/appointments/?tab=archive", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        ids = [item["id"] for item in items]
        self.assertIn(self.appt_completed.id, ids)
        self.assertNotIn(self.appt_upcoming.id, ids)
        self.assertNotIn(self.appt_later.id, ids)
        self.assertNotIn(self.appt_cancelled.id, ids)

    def test_cancelled_tab_filtering(self):
        resp = self.client.get("/api/appointments/?tab=cancelled", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        ids = [item["id"] for item in items]
        self.assertIn(self.appt_cancelled.id, ids)
        self.assertNotIn(self.appt_upcoming.id, ids)
        self.assertNotIn(self.appt_later.id, ids)
        self.assertNotIn(self.appt_completed.id, ids)

    def test_concluding_meeting_transfers_from_upcoming_to_archive(self):
        # Conclude live meeting
        self.appt_live.status = Appointment.Status.COMPLETED
        self.appt_live.save()

        # Check upcoming: live meeting is gone
        resp_up = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.doctor_user))
        ids_up = [item["id"] for item in resp_up.json()["items"]]
        self.assertNotIn(self.appt_live.id, ids_up)

        # Check archive: live meeting is now at the top of archive
        resp_arc = self.client.get("/api/appointments/?tab=archive", **_auth_header(self.doctor_user))
        items_arc = resp_arc.json()["items"]
        self.assertEqual(items_arc[0]["id"], self.appt_live.id)


class AppointmentActivityStatusTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="presence_doc", email="presence_doc@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="presence_pat", email="presence_pat@test.com", password="pass1234",
            first_name="Jane", last_name="Doe", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.appointment = self._create_appt(self.doctor, self.patient)

    def _create_appt(self, doctor, patient):
        return Appointment.objects.create(
            doctor=doctor,
            patient=patient,
            consultation_type="Checkup",
            schedule_date=timezone.localdate(),
            schedule_time=timezone.localtime().time(),
            duration_minutes=30,
            is_paid=True,
            status=Appointment.Status.CONFIRMED,
        )

    def _heartbeat(self, user):
        return self.client.post("/api/accounts/me/heartbeat", **_auth_header(user))

    def test_appointment_reports_each_party_activity_status(self):
        resp = self.client.get(f"/api/appointments/{self.appointment.id}", **_auth_header(self.patient_user))
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(resp.json()["doctor_is_online"])
        self.assertFalse(resp.json()["patient_is_online"])

        self._heartbeat(self.doctor_user)

        # The patient sees their doctor come online, in both the detail and list payloads.
        detail = self.client.get(f"/api/appointments/{self.appointment.id}", **_auth_header(self.patient_user)).json()
        self.assertTrue(detail["doctor_is_online"])
        self.assertFalse(detail["patient_is_online"])
        listed = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.patient_user)).json()["items"]
        self.assertEqual([a["doctor_is_online"] for a in listed], [True])

        # ...and the doctor sees the patient once they are online too.
        self._heartbeat(self.patient_user)
        detail = self.client.get(f"/api/appointments/{self.appointment.id}", **_auth_header(self.doctor_user)).json()
        self.assertTrue(detail["patient_is_online"])

    def test_presence_lookup_returns_status_for_own_appointments(self):
        self._heartbeat(self.doctor_user)

        resp = self.client.get(
            f"/api/appointments/presence?ids={self.appointment.id}", **_auth_header(self.patient_user)
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp.json(),
            [{"id": self.appointment.id, "doctor_is_online": True, "patient_is_online": False}],
        )

    def test_presence_lookup_goes_offline_after_logout(self):
        self._heartbeat(self.doctor_user)
        self.client.post("/api/accounts/me/offline", **_auth_header(self.doctor_user))

        resp = self.client.get(
            f"/api/appointments/presence?ids={self.appointment.id}", **_auth_header(self.patient_user)
        )
        self.assertFalse(resp.json()[0]["doctor_is_online"])

    def test_presence_lookup_hides_other_peoples_appointments(self):
        other_patient_user = User.objects.create_user(
            username="presence_other", email="presence_other@test.com", password="pass1234",
            role=User.Role.PATIENT,
        )
        other_patient = Patient.objects.create(user=other_patient_user)
        other_appointment = self._create_appt(self.doctor, other_patient)
        self._heartbeat(self.doctor_user)

        resp = self.client.get(
            f"/api/appointments/presence?ids={self.appointment.id},{other_appointment.id}",
            **_auth_header(self.patient_user),
        )
        self.assertEqual([row["id"] for row in resp.json()], [self.appointment.id])

    def test_presence_lookup_requires_authentication_and_tolerates_bad_ids(self):
        self.assertEqual(self.client.get(f"/api/appointments/presence?ids={self.appointment.id}").status_code, 401)

        resp = self.client.get("/api/appointments/presence?ids=abc,,", **_auth_header(self.patient_user))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), [])


class PatientCancellationRuleTests(TestCase):
    """Patients may cancel only within 24 hours of booking, and at most 3
    times per calendar month (appointments/services.py)."""

    setUp = AppointmentConfirmationWorkflowTests.setUp
    _make_appointment = AppointmentConfirmationWorkflowTests._make_appointment

    def _age(self, appt, hours):
        from datetime import timedelta
        Appointment.objects.filter(id=appt.id).update(created_at=timezone.now() - timedelta(hours=hours))
        appt.refresh_from_db()

    def _past_cancellation(self, when):
        from appointments.models import AppointmentStatusHistory
        appt = self._make_appointment(status=Appointment.Status.CANCELLED)
        h = AppointmentStatusHistory.objects.create(
            appointment=appt, changed_by=self.patient_user,
            old_status=Appointment.Status.CONFIRMED, new_status=Appointment.Status.CANCELLED, reason="x",
        )
        AppointmentStatusHistory.objects.filter(id=h.id).update(changed_at=when)

    def _cancel(self, appt, user=None):
        return self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({"status": "cancelled", "reason": "Can't make it"}),
            content_type="application/json",
            **_auth_header(user or self.patient_user),
        )

    def _request_cancel(self, appt):
        return self.client.post(
            f"/api/appointments/{appt.id}/request-cancellation",
            data=json.dumps({"reason": "Can't make it"}),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )

    def test_cancel_within_24_hours_of_booking_is_allowed(self):
        appt = self._make_appointment()
        self._age(appt, 23)
        self.assertEqual(self._cancel(appt).status_code, 200)
        appt.refresh_from_db()
        # Inside the window the refund is automatic, so a paid booking ends
        # up cancelled and refunded in one step.
        self.assertIn(appt.status, (Appointment.Status.CANCELLED, Appointment.Status.CANCELED_REFUNDED))

    def test_cancel_after_24_hours_of_booking_is_refused(self):
        appt = self._make_appointment()
        self._age(appt, 25)
        resp = self._cancel(appt)
        self.assertEqual(resp.status_code, 403)
        self.assertIn("within 24 hours of booking", resp.json()["detail"])
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.PENDING_CONFIRMATION)

    def test_request_cancellation_after_24_hours_is_refused(self):
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)
        self._age(appt, 30)
        resp = self._request_cancel(appt)
        self.assertEqual(resp.status_code, 403)
        self.assertIn("within 24 hours of booking", resp.json()["detail"])
        appt.refresh_from_db()
        self.assertEqual(appt.status, Appointment.Status.CONFIRMED)

    def test_doctor_can_still_cancel_after_24_hours(self):
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)
        self._age(appt, 72)
        self.assertEqual(self._cancel(appt, user=self.doctor_user).status_code, 200)

    def test_three_cancellations_per_calendar_month(self):
        from datetime import timedelta
        now = timezone.now()
        month_start = timezone.localtime(now).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        # last month's cancellations don't count
        for _ in range(3):
            self._past_cancellation(month_start - timedelta(days=2))
        # two this month: one left
        for _ in range(2):
            self._past_cancellation(now)
        first = self._make_appointment()
        self.assertEqual(self._cancel(first).status_code, 200)
        # that was the third this month
        second = self._make_appointment()
        resp = self._cancel(second)
        self.assertEqual(resp.status_code, 403)
        self.assertIn("allowed this month", resp.json()["detail"])

    def test_cancellation_status_reports_month_and_window(self):
        from datetime import timedelta
        resp = self.client.get("/api/appointments/cancellation-status", **_auth_header(self.patient_user))
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        today = timezone.localtime(timezone.now()).date()
        next_month = (today.replace(day=1) + timedelta(days=32)).replace(day=1)
        self.assertEqual(data["max"], 3)
        self.assertEqual(data["remaining"], 3)
        self.assertEqual(data["window_hours"], 24)
        self.assertEqual(data["refreshes_at"], next_month.isoformat())


class HistoryLogCancelRescheduleTests(TestCase):
    """Cancelling and rescheduling show up in the patient's History Log with
    the doctor and the appointment's date/time."""

    setUp = AppointmentConfirmationWorkflowTests.setUp
    _make_appointment = AppointmentConfirmationWorkflowTests._make_appointment

    def _logs(self, action=None):
        from core.models import ActivityLog
        qs = ActivityLog.objects.filter(user=self.patient_user).order_by("created_at", "id")
        return list(qs.filter(action=action) if action else qs)

    def _post(self, appt, path, user, body):
        resp = self.client.post(
            f"/api/appointments/{appt.id}/{path}",
            data=json.dumps(body),
            content_type="application/json",
            **_auth_header(user),
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp

    def _label(self, d, hhmm):
        from datetime import time
        from appointments.activity import slot_label
        h, m = map(int, hhmm.split(":"))
        return slot_label(d, time(h, m))

    def test_reschedule_request_and_accept_are_logged_with_both_slots(self):
        from datetime import time, timedelta
        monday = _next_weekday(0)
        tuesday = monday + timedelta(days=1)
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED, schedule_date=monday, schedule_time=time(10, 0))

        self._post(appt, "reschedule-request", self.patient_user,
                   {"schedule_date": str(tuesday), "schedule_time": "11:00:00", "reason": "Work trip"})
        self._post(appt, "reschedule-review", self.doctor_user, {"decision": "accept"})

        [requested] = self._logs("requested_reschedule")
        self.assertIn(f"from {self._label(monday, '10:00')} to {self._label(tuesday, '11:00')}", requested.details)
        self.assertIn("Dr. Gregory House", requested.details)
        self.assertIn("Reason: Work trip", requested.details)
        [moved] = self._logs("rescheduled_appointment")
        self.assertEqual(moved.status, "success")
        self.assertEqual(
            moved.details,
            f"Appointment with Dr. Gregory House moved from {self._label(monday, '10:00')} to {self._label(tuesday, '11:00')}.",
        )

    def test_declined_reschedule_is_logged_as_failed(self):
        from datetime import time, timedelta
        monday = _next_weekday(0)
        tuesday = monday + timedelta(days=1)
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED, schedule_date=monday, schedule_time=time(10, 0))
        self._post(appt, "reschedule-request", self.patient_user,
                   {"schedule_date": str(tuesday), "schedule_time": "11:00:00", "reason": "x"})
        self._post(appt, "reschedule-review", self.doctor_user, {"decision": "reject", "reason": "Full"})

        logs = self._logs("requested_reschedule")
        self.assertEqual([entry.status for entry in logs], ["success", "failed"])
        self.assertIn(f"to {self._label(tuesday, '11:00')}; it stays on {self._label(monday, '10:00')}", logs[1].details)
        self.assertEqual(self._logs("rescheduled_appointment"), [])

    def test_patient_cancellation_is_logged(self):
        from datetime import time
        monday = _next_weekday(0)
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED, schedule_date=monday, schedule_time=time(14, 30))
        self._post(appt, "request-cancellation", self.patient_user, {"reason": "Feeling better"})

        [log] = self._logs("cancelled_appointment")
        self.assertEqual(log.status, "warning")
        self.assertEqual(log.module, "Appointment")
        self.assertEqual(
            log.details,
            f"You cancelled your appointment with Dr. Gregory House on {self._label(monday, '14:30')}. Reason: Feeling better",
        )

    def test_declining_doctors_proposed_time_logs_proposal_and_cancellation(self):
        from datetime import time, timedelta
        monday = _next_weekday(0)
        tuesday = monday + timedelta(days=1)
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED, schedule_date=monday, schedule_time=time(10, 0))
        self._post(appt, "propose-reschedule", self.doctor_user,
                   {"schedule_date": str(tuesday), "schedule_time": "09:00:00", "reason": "Conference"})
        self._post(appt, "reschedule-response", self.patient_user, {"decision": "reject"})

        [proposed] = self._logs("requested_reschedule")
        self.assertTrue(proposed.details.startswith("Dr. Gregory House proposed moving your appointment"))
        [cancelled] = self._logs("cancelled_appointment")
        self.assertIn(self._label(monday, "10:00"), cancelled.details)
        self.assertIn(f"declined the proposed new time ({self._label(tuesday, '09:00')})", cancelled.details)

    def test_doctor_cancellation_is_logged_for_patient(self):
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)
        resp = self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({"status": "cancelled", "reason": "Emergency surgery"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        [log] = self._logs("cancelled_appointment")
        self.assertTrue(log.details.startswith("Dr. Gregory House cancelled your appointment on "))

    def test_unpaid_booking_expiry_leaves_no_record(self):
        from datetime import timedelta
        from appointments.services import expire_stale_pending_payment
        appt = self._make_appointment(status=Appointment.Status.PENDING_PAYMENT)
        appt.payments.all().delete()  # an unpaid hold
        Appointment.objects.filter(pk=appt.pk).update(created_at=timezone.now() - timedelta(hours=3), is_paid=False)
        expire_stale_pending_payment()
        self.assertFalse(Appointment.objects.filter(pk=appt.pk).exists())
        self.assertEqual(self._logs("cancelled_appointment"), [])

    def test_logs_are_listed_under_the_appointment_module(self):
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)
        self._post(appt, "request-cancellation", self.patient_user, {"reason": "r"})
        resp = self.client.get("/api/core/activity-logs?module=Appointment", **_auth_header(self.patient_user))
        self.assertEqual(resp.status_code, 200)
        self.assertIn("cancelled_appointment", [i["action"] for i in resp.json()["items"]])

    def test_backfill_uses_event_time_and_slot_and_fills_old_reschedule_rows(self):
        import importlib
        from datetime import date, time, timedelta
        from django.apps import apps
        from appointments.models import AppointmentStatusHistory as History
        from core.models import ActivityLog

        backfill = importlib.import_module("core.migrations.0009_backfill_cancel_reschedule_logs").backfill
        # Moved Jul 6 10:00 -> Jul 7 11:00, then cancelled by the patient.
        appt = self._make_appointment(
            status=Appointment.Status.CANCELLED, schedule_date=date(2026, 7, 7), schedule_time=time(11, 0)
        )
        t0 = timezone.now() - timedelta(days=10)
        events = [
            ("confirmed", "pending_confirmation", self.patient_user,
             "Patient requested reschedule to 2026-07-07 11:00:00. Note: Trip", t0),
            ("pending_confirmation", "confirmed", self.doctor_user,
             "Doctor accepted reschedule from 2026-07-06 10:00:00 to 2026-07-07 11:00:00", t0 + timedelta(hours=1)),
            ("confirmed", "cancelled", self.patient_user, "Patient cancelled: Sick", t0 + timedelta(days=1)),
        ]
        for old, new, by, reason, when in events:
            row = History.objects.create(appointment=appt, changed_by=by, old_status=old, new_status=new, reason=reason)
            History.objects.filter(pk=row.pk).update(changed_at=when)
        old_log = ActivityLog.objects.create(
            user=self.patient_user, action="rescheduled_appointment", details="Rescheduled with Dr. Gregory House"
        )
        ActivityLog.objects.filter(pk=old_log.pk).update(created_at=t0 + timedelta(hours=1, seconds=1))

        backfill(apps, None)

        [requested] = self._logs("requested_reschedule")
        self.assertEqual(requested.created_at, t0)
        self.assertIn("from Jul 6, 2026 at 10:00 AM to Jul 7, 2026 at 11:00 AM", requested.details)
        [moved] = self._logs("rescheduled_appointment")
        self.assertEqual(moved.pk, old_log.pk)
        self.assertIn("moved from Jul 6, 2026 at 10:00 AM to Jul 7, 2026 at 11:00 AM", moved.details)
        [cancelled] = self._logs("cancelled_appointment")
        self.assertEqual(cancelled.created_at, t0 + timedelta(days=1))
        self.assertIn("You cancelled your appointment with Dr. Gregory House on Jul 7, 2026 at 11:00 AM", cancelled.details)


class PatientConcernTests(TestCase):
    """"Describe your concern" takes up to 500 characters; invoices show a
    short, escaped version of it."""

    setUp = AppointmentConfirmationWorkflowTests.setUp
    _make_appointment = AppointmentConfirmationWorkflowTests._make_appointment

    def _book(self, concern):
        from datetime import time
        return self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": self.rate.id,
                "consultation_type": concern,
                "schedule_date": str(_next_weekday(0)),
                "schedule_time": time(10, 0).isoformat(),
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )

    def test_500_characters_are_kept(self):
        concern = ("My 5yo daughter has had a runny nose, nasal congestion and a dry cough. " * 10)[:500]
        resp = self._book(concern)
        self.assertEqual(resp.status_code, 200, resp.content)
        appt = Appointment.objects.get(id=resp.json()["id"])
        self.assertEqual(len(appt.consultation_type), len(" ".join(concern.split())))

    def test_more_than_500_is_refused_clearly(self):
        resp = self._book("x" * 501)
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["detail"], "Please keep your concern to 500 characters or fewer.")

    def test_spaces_and_newlines_are_tidied(self):
        resp = self._book("  Fever   since\n\nyesterday  ")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(Appointment.objects.get(id=resp.json()["id"]).consultation_type, "Fever since yesterday")

    def test_invoice_shortens_and_escapes_the_concern(self):
        from payments.invoice_service import build_invoice_data, generate_invoice_html, generate_invoice_pdf
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)
        appt.consultation_type = "Fever & cough <38C>, pain 7/10 <b>severe, " + "worse at night " * 40
        appt.save(update_fields=["consultation_type"])

        data = build_invoice_data(appt, appt.payments.first())
        self.assertLessEqual(len(data["consultation_type"]), 120)
        self.assertTrue(data["consultation_type"].endswith("…"))
        self.assertIn("Fever & cough <38C>", data["consultation_type"])  # plain text for the invoice page

        # The proof of payment doesn't print the concern at all.
        email = generate_invoice_html(data)
        self.assertNotIn("Fever", email)
        self.assertNotIn("<38C>", email)

        # Tag-like text ("<b>severe") used to crash ReportLab's Paragraph.
        pdf = generate_invoice_pdf(data)
        self.assertTrue(pdf.startswith(b"%PDF"))


@override_settings(PAYMENTS_MODE="simulation")
class BookingHoldTests(TestCase):
    """A booking is only a record once it's paid: until then it's a hidden
    hold that leaves nothing behind if the patient backs out, and the
    booking form's details wait on it until payment."""

    setUp = AppointmentConfirmationWorkflowTests.setUp

    HISTORY = {"allergies": "Penicillin", "nkda": False, "pharmacy": "Mercury Drug", "lmp": "2026-10-01"}

    def _book(self, **extra):
        from datetime import time
        body = {
            "doctor_id": self.doctor.id,
            "consultation_rate_id": self.rate.id,
            "consultation_type": "Headache for three days",
            "schedule_date": str(_next_weekday(0)),
            "schedule_time": time(10, 0).isoformat(),
            **extra,
        }
        return self.client.post("/api/appointments/", data=json.dumps(body), content_type="application/json",
                                **_auth_header(self.patient_user))

    def _checkout(self, appt_id):
        return self.client.post(f"/api/payments/appointments/{appt_id}/checkout", **_auth_header(self.patient_user))

    def _no_records(self):
        from core.models import ActivityLog
        from medical_records.models import PatientHealthHistory, PatientHealthHistoryChange
        from notifications.models import Notification
        from payments.models import Payment
        from appointments.models import AppointmentStatusHistory
        self.assertFalse(Appointment.objects.exists())
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(AppointmentStatusHistory.objects.exists())
        self.assertFalse(ActivityLog.objects.filter(user=self.patient_user).exists())
        self.assertFalse(Notification.objects.exists())
        self.assertFalse(PatientHealthHistory.objects.exists())
        self.assertFalse(PatientHealthHistoryChange.objects.exists())

    def test_unpaid_booking_is_hidden_and_saves_nothing_yet(self):
        from core.models import ActivityLog
        from medical_records.models import PatientHealthHistory
        resp = self._book(date_of_birth="1995-05-11", gender="Female", health_history=self.HISTORY)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.patient_user.refresh_from_db()
        self.assertEqual(str(self.patient_user.date_of_birth), "1995-05-10")
        self.assertEqual(self.patient_user.gender, "")
        self.assertFalse(PatientHealthHistory.objects.exists())
        self.assertFalse(ActivityLog.objects.filter(user=self.patient_user).exists())
        listed = self.client.get("/api/appointments/", **_auth_header(self.patient_user)).json()
        self.assertEqual(listed["count"], 0)

    def test_backing_out_deletes_the_booking_without_a_trace(self):
        appt_id = self._book(health_history=self.HISTORY).json()["id"]
        self.assertEqual(self._checkout(appt_id).status_code, 200)
        resp = self.client.delete(f"/api/appointments/{appt_id}/booking-hold", **_auth_header(self.patient_user))
        self.assertEqual(resp.json(), {"discarded": True})
        self._no_records()

    def test_an_expired_hold_is_deleted_without_a_trace(self):
        from datetime import timedelta
        from appointments.services import expire_stale_pending_payment
        appt_id = self._book().json()["id"]
        self._checkout(appt_id)
        Appointment.objects.filter(id=appt_id).update(created_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(expire_stale_pending_payment(), 1)
        self._no_records()

    def test_the_old_cancel_route_no_longer_turns_a_hold_into_a_record(self):
        appt_id = self._book().json()["id"]
        resp = self.client.patch(f"/api/appointments/{appt_id}/status", data=json.dumps({"status": "cancelled"}),
                                 content_type="application/json", **_auth_header(self.patient_user))
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(Appointment.objects.filter(status=Appointment.Status.CANCELLED).exists())

    def test_paying_completes_the_booking_and_saves_the_form_details(self):
        from core.models import ActivityLog
        from medical_records.models import PatientHealthHistory, PatientHealthHistoryChange
        appt_id = self._book(date_of_birth="1995-05-11", gender="Female", health_history=self.HISTORY).json()["id"]
        payment_id = self._checkout(appt_id).json()["payment_id"]
        resp = self.client.post(f"/api/payments/{payment_id}/simulate", data=json.dumps({"outcome": "paid"}),
                                content_type="application/json", **_auth_header(self.patient_user))
        self.assertTrue(resp.json()["is_paid"])

        self.patient_user.refresh_from_db()
        self.assertEqual((str(self.patient_user.date_of_birth), self.patient_user.gender), ("1995-05-11", "Female"))
        history = PatientHealthHistory.objects.get(patient=self.patient, doctor=self.doctor)
        self.assertEqual((history.allergies, history.pharmacy, str(history.lmp)), ("Penicillin", "Mercury Drug", "2026-10-01"))
        self.assertTrue(PatientHealthHistoryChange.objects.filter(history=history, field="allergies").exists())
        self.assertTrue(ActivityLog.objects.filter(user=self.patient_user, action="booked_appointment").exists())
        self.assertEqual(Appointment.objects.get(id=appt_id).booking_intake, {})

    def test_booking_form_dob_rules_match_the_profile(self):
        self.patient_user.date_of_birth = timezone.localdate().replace(year=timezone.localdate().year - 15)
        self.patient_user.save()
        resp = self._book(date_of_birth="1990-01-01")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("minor to adult", resp.json()["detail"])
        self.assertEqual(self._book(date_of_birth="2999-01-01").status_code, 400)

    def test_dob_from_the_form_is_enough_when_the_profile_has_none(self):
        self.patient_user.date_of_birth = None
        self.patient_user.save()
        self.assertEqual(self._book().status_code, 400)
        self.assertEqual(self._book(date_of_birth="1990-01-01").status_code, 200)

    @override_settings(PAYMENTS_MODE="test")
    @patch("payments.api.create_checkout_session")
    def test_checkout_needs_no_phone_number(self, create_session):
        create_session.return_value = {"id": "cs_1", "attributes": {"checkout_url": "https://pay.example/cs_1"}}
        appt_id = self._book().json()["id"]
        self.assertEqual(self._checkout(appt_id).status_code, 200)
        self.assertIsNone(create_session.call_args.kwargs["billing"])  # PayMongo asks for it on its page

        self.patient_user.phone = "09171234567"
        self.patient_user.save()
        Appointment.objects.get(id=appt_id).payments.all().delete()
        self._checkout(appt_id)
        self.assertEqual(create_session.call_args.kwargs["billing"]["phone"], "09171234567")

    @override_settings(PAYMENTS_MODE="test")
    @patch("payments.paymongo.expire_checkout_session")
    @patch("payments.paymongo.retrieve_checkout_session")
    @patch("payments.api.create_checkout_session")
    def test_an_online_checkout_is_closed_before_the_hold_is_deleted(self, create_session, retrieve, expire):
        create_session.return_value = {"id": "cs_2", "attributes": {"checkout_url": "https://pay.example/cs_2"}}
        appt_id = self._book().json()["id"]
        self._checkout(appt_id)
        url = f"/api/appointments/{appt_id}/booking-hold"

        # Provider unreachable: the hold is kept, so a late payment still has a booking.
        retrieve.side_effect = requests.ConnectionError()
        self.assertEqual(self.client.delete(url, **_auth_header(self.patient_user)).json(), {"discarded": False})
        self.assertTrue(Appointment.objects.filter(id=appt_id).exists())

        # Paid in the meantime: it becomes a real booking instead.
        retrieve.side_effect = None
        retrieve.return_value = {"attributes": {"status": "active", "payments": [{"attributes": {"status": "paid"}}]}}
        self.assertEqual(self.client.delete(url, **_auth_header(self.patient_user)).json(), {"discarded": False})
        self.assertTrue(Appointment.objects.get(id=appt_id).is_paid)
        expire.assert_not_called()

    @override_settings(PAYMENTS_MODE="test")
    @patch("payments.paymongo.expire_checkout_session")
    @patch("payments.paymongo.retrieve_checkout_session")
    @patch("payments.api.create_checkout_session")
    def test_an_unpaid_online_checkout_is_expired_then_deleted(self, create_session, retrieve, expire):
        create_session.return_value = {"id": "cs_3", "attributes": {"checkout_url": "https://pay.example/cs_3"}}
        retrieve.return_value = {"attributes": {"status": "active", "payments": []}}
        appt_id = self._book().json()["id"]
        self._checkout(appt_id)
        resp = self.client.delete(f"/api/appointments/{appt_id}/booking-hold", **_auth_header(self.patient_user))
        self.assertEqual(resp.json(), {"discarded": True})
        expire.assert_called_once_with("cs_3")
        self._no_records()


class PatientPhoneMaskingTests(TestCase):
    """The room and chat get the patient's phone only as a hint."""

    setUp = AppointmentConfirmationWorkflowTests.setUp
    _make_appointment = AppointmentConfirmationWorkflowTests._make_appointment

    def test_the_doctor_never_receives_the_full_number(self):
        self.patient_user.phone = "09876543210"
        self.patient_user.save()
        appt = self._make_appointment(status=Appointment.Status.CONFIRMED)
        data = self.client.get(f"/api/appointments/{appt.id}", **_auth_header(self.doctor_user)).json()
        self.assertEqual(data["patient_phone"], "09•••••3210")
        self.assertNotIn("09876543210", json.dumps(data))
        listed = self.client.get("/api/appointments/", **_auth_header(self.doctor_user)).json()
        self.assertNotIn("09876543210", json.dumps(listed))


@override_settings(PAYMENTS_MODE="simulation")
class SlotHoldTests(TestCase):
    """A slot only reads as booked once its booking is paid. Leaving checkout
    (by any back button) never blocks the patient who left, and another
    patient sees "on hold" rather than "booked" while someone else pays."""

    setUp = AppointmentConfirmationWorkflowTests.setUp

    def _other_patient(self):
        from datetime import date
        user = User.objects.create_user(
            username="pat_other", email="pat_other@test.com", password="pass1234",
            first_name="Bea", last_name="Lim", role=User.Role.PATIENT, date_of_birth=date(1990, 1, 1),
        )
        Patient.objects.create(user=user)
        return user

    def _book(self, user):
        from datetime import time
        return self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": self.rate.id,
                "consultation_type": "Headache",
                "schedule_date": str(_next_weekday(0)),
                "schedule_time": time(10, 0).isoformat(),
            }),
            content_type="application/json",
            **_auth_header(user),
        )

    def _slots(self, user):
        return self.client.get(
            f"/api/appointments/slots/?doctor={self.doctor.id}&date={_next_weekday(0)}", **_auth_header(user)
        ).json()

    def _pay(self, user, appt_id):
        payment_id = self.client.post(f"/api/payments/appointments/{appt_id}/checkout", **_auth_header(user)).json()["payment_id"]
        self.client.post(f"/api/payments/{payment_id}/simulate", data=json.dumps({"outcome": "paid"}),
                         content_type="application/json", **_auth_header(user))

    def test_my_own_unpaid_hold_never_shows_as_taken_to_me(self):
        self.assertEqual(self._book(self.patient_user).status_code, 200)
        self.assertEqual(self._slots(self.patient_user), [])

    def test_another_patient_sees_on_hold_not_booked(self):
        other = self._other_patient()
        self._book(self.patient_user)
        [slot] = self._slots(other)
        self.assertTrue(slot["held"])

    def test_coming_back_and_booking_the_same_slot_again_just_works(self):
        first = self._book(self.patient_user)
        second = self._book(self.patient_user)
        self.assertEqual(second.status_code, 200, second.content)
        self.assertFalse(Appointment.objects.filter(id=first.json()["id"]).exists())
        self.assertEqual(Appointment.objects.filter(patient=self.patient).count(), 1)

    def test_another_patient_is_told_it_is_on_hold(self):
        other = self._other_patient()
        self._book(self.patient_user)
        resp = self._book(other)
        self.assertEqual(resp.status_code, 409)
        self.assertIn("paying for this time", resp.json()["detail"])

    def test_a_paid_booking_reads_as_booked_for_everyone(self):
        other = self._other_patient()
        self._pay(self.patient_user, self._book(self.patient_user).json()["id"])
        for user in (self.patient_user, other):
            [slot] = self._slots(user)
            self.assertFalse(slot["held"])
        resp = self._book(other)
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["detail"], "This time slot is already booked")

    def test_returning_to_the_booking_page_releases_my_holds_with_that_doctor(self):
        other = self._other_patient()
        mine = self._book(self.patient_user).json()["id"]
        resp = self.client.delete(f"/api/appointments/booking-holds?doctor={self.doctor.id}", **_auth_header(self.patient_user))
        self.assertEqual(resp.json(), {"released": 1})
        self.assertFalse(Appointment.objects.filter(id=mine).exists())
        self.assertEqual(self._slots(other), [])  # free for everyone straight away

    def test_releasing_never_touches_paid_bookings_or_other_patients(self):
        other = self._other_patient()
        theirs = self._book(other).json()["id"]
        resp = self.client.delete(f"/api/appointments/booking-holds?doctor={self.doctor.id}", **_auth_header(self.patient_user))
        self.assertEqual(resp.json(), {"released": 0})
        self.assertTrue(Appointment.objects.filter(id=theirs).exists())
        self._pay(other, theirs)
        self.client.delete(f"/api/appointments/booking-holds?doctor={self.doctor.id}", **_auth_header(other))
        self.assertTrue(Appointment.objects.get(id=theirs).is_paid)

    @override_settings(PAYMENTS_MODE="test")
    @patch("payments.paymongo.retrieve_checkout_session", side_effect=requests.ConnectionError())
    @patch("payments.api.create_checkout_session")
    def test_a_checkout_that_cannot_be_closed_yet_is_explained(self, create_session, _retrieve):
        create_session.return_value = {"id": "cs_9", "attributes": {"checkout_url": "https://pay.example/cs_9"}}
        appt_id = self._book(self.patient_user).json()["id"]
        self.client.post(f"/api/payments/appointments/{appt_id}/checkout", **_auth_header(self.patient_user))
        self.assertEqual(self._slots(self.patient_user), [])
        resp = self._book(self.patient_user)
        self.assertEqual(resp.status_code, 409)
        self.assertIn("still closing", resp.json()["detail"])

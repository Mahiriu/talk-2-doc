import json
from django.test import TestCase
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
        # 3. Soon: scheduled in 10 days (> 7 days)
        self.appt_soon = self._create_appt(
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
        self.assertNotIn(self.appt_soon.id, ids)
        self.assertNotIn(self.appt_completed.id, ids)
        self.assertNotIn(self.appt_cancelled.id, ids)
        # Live / in_progress meeting must be at the very top
        self.assertEqual(items[0]["id"], self.appt_live.id)

        # Patient view
        resp_pat = self.client.get("/api/appointments/?tab=upcoming", **_auth_header(self.patient_user))
        self.assertEqual(resp_pat.status_code, 200)
        pat_ids = [item["id"] for item in resp_pat.json()["items"]]
        self.assertIn(self.appt_upcoming.id, pat_ids)
        self.assertIn(self.appt_live.id, pat_ids)
        self.assertNotIn(self.appt_soon.id, pat_ids)

    def test_soon_tab_filtering(self):
        resp = self.client.get("/api/appointments/?tab=soon", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        ids = [item["id"] for item in items]
        self.assertIn(self.appt_soon.id, ids)
        self.assertNotIn(self.appt_upcoming.id, ids)
        self.assertNotIn(self.appt_live.id, ids)
        self.assertNotIn(self.appt_completed.id, ids)
        self.assertNotIn(self.appt_cancelled.id, ids)

    def test_archive_tab_filtering(self):
        resp = self.client.get("/api/appointments/?tab=archive", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        ids = [item["id"] for item in items]
        self.assertIn(self.appt_completed.id, ids)
        self.assertNotIn(self.appt_upcoming.id, ids)
        self.assertNotIn(self.appt_soon.id, ids)
        self.assertNotIn(self.appt_cancelled.id, ids)

    def test_cancelled_tab_filtering(self):
        resp = self.client.get("/api/appointments/?tab=cancelled", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        ids = [item["id"] for item in items]
        self.assertIn(self.appt_cancelled.id, ids)
        self.assertNotIn(self.appt_upcoming.id, ids)
        self.assertNotIn(self.appt_soon.id, ids)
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

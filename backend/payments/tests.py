from datetime import date, time
from decimal import Decimal
import json
from unittest.mock import patch
import requests

from django.test import TestCase
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment
from notifications.models import Notification
from .api import _earnings_summary_for, _mark_paid
from .models import DoctorEarning, Payment, RefundRequest
from .paymongo import get_payment_id_from_checkout_session
from .services import record_earning, create_refund_request


def _make_user(email, role):
    return User.objects.create_user(
        username=email, email=email, password="pw12345", role=role,
        first_name="Test", last_name=role.capitalize(),
    )


class DoctorEarningsTests(TestCase):
    def setUp(self):
        self.doctor = Doctor.objects.create(user=_make_user("doc@test.com", "doctor"))
        self.patient = Patient.objects.create(user=_make_user("pat@test.com", "patient"))

    def _make_appointment(self, fee=1000, status=Appointment.Status.PENDING_PAYMENT):
        return Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="video",
            schedule_date=date(2026, 1, 1),
            schedule_time=time(9, 0),
            consultation_fee=fee,
            status=status,
        )

    def _make_paid_appointment(self, fee=1000):
        """Simulates a successful payment via the real _mark_paid path
        (appointment starts unpaid/PENDING_PAYMENT, same as a fresh booking)."""
        appointment = self._make_appointment(fee=fee)
        payment = Payment.objects.create(
            appointment=appointment, amount=fee * 100, status=Payment.Status.PENDING,
        )
        _mark_paid(payment)
        appointment.refresh_from_db()
        return appointment

    def test_successful_payment_earns_immediately(self):
        # Earning must appear the moment payment succeeds — no need for the
        # appointment to ever reach COMPLETED.
        appointment = self._make_paid_appointment(fee=1000)
        self.assertEqual(appointment.status, Appointment.Status.PENDING_CONFIRMATION)

        earning = DoctorEarning.objects.get(appointment=appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.PENDING)
        self.assertEqual(earning.platform_fee, Decimal("0.00"))
        self.assertEqual(earning.net_amount, Decimal("1000.00"))

        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["total_earned"], Decimal("1000.00"))
        self.assertEqual(summary["pending_payout"], Decimal("1000.00"))
        self.assertEqual(summary["paid_out"], Decimal("0.00"))
        self.assertEqual(summary["appointment_count"], 1)

    def test_appointment_completion_does_not_double_earn(self):
        appointment = self._make_paid_appointment(fee=1000)
        appointment.status = Appointment.Status.COMPLETED
        appointment.save()
        record_earning(appointment)  # end_meet no longer calls this, but confirm idempotency if it ever did

        self.assertEqual(DoctorEarning.objects.filter(appointment=appointment).count(), 1)

    def test_pending_or_failed_payment_never_earns(self):
        appointment = self._make_appointment(fee=1000, status=Appointment.Status.PENDING_PAYMENT)
        Payment.objects.create(appointment=appointment, amount=100000, status=Payment.Status.FAILED)

        self.assertFalse(DoctorEarning.objects.filter(appointment=appointment).exists())
        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["total_earned"], Decimal("0.00"))

    def test_late_payment_on_already_cancelled_appointment_never_earns(self):
        # Payment arrives after the appointment was already cancelled —
        # _mark_paid routes this to refund_pending and never sets is_paid.
        appointment = self._make_appointment(fee=1000, status=Appointment.Status.CANCELLED)
        payment = Payment.objects.create(
            appointment=appointment, amount=100000, status=Payment.Status.PENDING,
        )
        _mark_paid(payment)
        appointment.refresh_from_db()
        payment.refresh_from_db()

        self.assertFalse(appointment.is_paid)
        self.assertEqual(payment.status, Payment.Status.REFUND_PENDING)
        self.assertFalse(DoctorEarning.objects.filter(appointment=appointment).exists())

        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["total_earned"], Decimal("0.00"))

    def test_refund_voids_pending_earning_and_excludes_it_from_totals(self):
        appointment = self._make_paid_appointment(fee=1000)
        payment = appointment.payments.get()

        payment.status = Payment.Status.REFUNDED
        payment.save(update_fields=["status"])

        earning = DoctorEarning.objects.get(appointment=appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.VOID)

        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["total_earned"], Decimal("0.00"))
        self.assertEqual(summary["pending_payout"], Decimal("0.00"))
        self.assertEqual(summary["appointment_count"], 0)

    def test_refund_does_not_touch_already_paid_out_earning(self):
        appointment = self._make_paid_appointment(fee=1000)
        earning = DoctorEarning.objects.get(appointment=appointment)
        earning.status = DoctorEarning.Status.PAID
        earning.save(update_fields=["status"])

        payment = appointment.payments.get()
        payment.status = Payment.Status.REFUNDED
        payment.save(update_fields=["status"])

        earning.refresh_from_db()
        self.assertEqual(earning.status, DoctorEarning.Status.PAID)

        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["total_earned"], Decimal("1000.00"))
        self.assertEqual(summary["paid_out"], Decimal("1000.00"))


    def test_summary_sums_pending_and_paid_but_not_void(self):
        self._make_paid_appointment(fee=1000)
        paid_appt = self._make_paid_appointment(fee=500)
        DoctorEarning.objects.filter(appointment=paid_appt).update(status=DoctorEarning.Status.PAID)
        voided_appt = self._make_paid_appointment(fee=300)
        voided_payment = voided_appt.payments.get()
        voided_payment.status = Payment.Status.REFUNDED
        voided_payment.save(update_fields=["status"])

        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["pending_payout"], Decimal("1000.00"))
        self.assertEqual(summary["paid_out"], Decimal("500.00"))
        self.assertEqual(summary["total_earned"], Decimal("1500.00"))
        self.assertEqual(summary["appointment_count"], 2)


class RefundReviewTests(TestCase):
    def setUp(self):
        self.staff_user = _make_user("staff@test.com", "staff")
        self.doctor = Doctor.objects.create(user=_make_user("doc2@test.com", "doctor"))
        self.patient = Patient.objects.create(user=_make_user("pat2@test.com", "patient"))
        self.appointment = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="video",
            schedule_date=date(2026, 1, 1),
            schedule_time=time(9, 0),
            consultation_fee=500,
            status=Appointment.Status.CANCELLED,
            is_paid=True,
        )
        self.payment = Payment.objects.create(
            appointment=self.appointment,
            amount=50000,
            checkout_session_id="cs_live_real123",
            payment_intent_id="pi_live_real123",
            status=Payment.Status.PAID,
        )
        DoctorEarning.objects.create(
            appointment=self.appointment,
            doctor=self.doctor,
            gross_amount=Decimal("500.00"),
            platform_fee=Decimal("0.00"),
            net_amount=Decimal("500.00"),
            currency="PHP",
        )
        self.refund_request = create_refund_request(self.appointment, "Patient cancellation")

    def _auth_header(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    @patch("payments.api.get_payment_id_from_checkout_session", return_value="pay_test_paid_123")
    @patch("payments.api.create_refund", return_value={"id": "ref_123"})
    def test_approve_refund_success(self, mock_create_refund, mock_get_payment_id):
        resp = self.client.patch(
            f"/api/payments/refunds/{self.refund_request.id}/review",
            data=json.dumps({"decision": "approved", "staff_notes": ""}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["transfer_fee"], "0.00")
        self.assertEqual(data["net_refund_amount"], "500.00")
        self.refund_request.refresh_from_db()
        self.assertEqual(self.refund_request.status, RefundRequest.Status.APPROVED)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, Payment.Status.REFUNDED)
        earning = DoctorEarning.objects.get(appointment=self.appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.VOID)
        # Doctor's earnings summary must reflect the deduction (excluded void)
        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["total_earned"], Decimal("0.00"))
        self.assertEqual(summary["pending_payout"], Decimal("0.00"))
        # Notifications must be sent to both patient and doctor
        patient_notif = Notification.objects.filter(recipient=self.patient.user).latest("created_at")
        self.assertEqual(patient_notif.title, "Refund Successful")
        self.assertIn("successful", patient_notif.body)
        doctor_notif = Notification.objects.filter(recipient=self.doctor.user).latest("created_at")
        self.assertEqual(doctor_notif.title, "Refund Approved - Funds Deducted")
        self.assertIn("deducted from your earnings", doctor_notif.body)
        mock_create_refund.assert_called_once_with(
            amount=50000,
            payment_id="pay_test_paid_123",
            reason="requested_by_customer",
            notes=f"Refund approved for Appointment #{self.appointment.id}: Patient cancellation",
        )

    @patch("payments.api.get_payment_id_from_checkout_session", return_value="pay_test_paid_123")
    @patch("payments.api.create_refund")
    def test_approve_refund_paymongo_error_handled_as_http_400(self, mock_create_refund, mock_get_payment_id):
        mock_create_refund.side_effect = requests.exceptions.HTTPError("The amount you are trying to refund is higher than your remaining balance.")
        resp = self.client.patch(
            f"/api/payments/refunds/{self.refund_request.id}/review",
            data=json.dumps({"decision": "approved", "staff_notes": ""}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        # Must return clean 400 rather than crashing with 500 NameError
        self.assertEqual(resp.status_code, 400)
        data = resp.json()
        self.assertIn("The amount you are trying to refund is higher than your remaining balance", data.get("detail", ""))

    @patch("payments.api.get_payment_id_from_checkout_session", return_value="pay_test_paid_123")
    @patch("payments.api.create_refund")
    def test_approve_refund_already_refunded_proceeds(self, mock_create_refund, mock_get_payment_id):
        mock_create_refund.side_effect = requests.exceptions.HTTPError("The payment has already been refunded.")
        resp = self.client.patch(
            f"/api/payments/refunds/{self.refund_request.id}/review",
            data=json.dumps({"decision": "approved", "staff_notes": ""}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.refund_request.refresh_from_db()
        self.assertEqual(self.refund_request.status, RefundRequest.Status.APPROVED)

    def test_reject_refund_requires_notes(self):
        resp = self.client.patch(
            f"/api/payments/refunds/{self.refund_request.id}/review",
            data=json.dumps({"decision": "rejected", "staff_notes": ""}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 400)

    def test_reject_refund_success(self):
        resp = self.client.patch(
            f"/api/payments/refunds/{self.refund_request.id}/review",
            data=json.dumps({"decision": "rejected", "staff_notes": "Not eligible for refund"}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.refund_request.refresh_from_db()
        self.assertEqual(self.refund_request.status, RefundRequest.Status.REJECTED)
        self.assertEqual(self.refund_request.staff_notes, "Not eligible for refund")
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, Payment.Status.PAID)

    @patch("payments.api.get_payment_id_from_checkout_session", return_value="pay_test_paid_123")
    @patch("payments.api.create_refund", return_value={"id": "ref_123"})
    def test_refund_starts_pending_and_only_succeeds_on_admin_approval(self, mock_create_refund, mock_get_payment_id):
        # 1. Verify refund request starts in PENDING status
        self.assertEqual(self.refund_request.status, RefundRequest.Status.PENDING)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, Payment.Status.REFUND_PENDING)
        self.assertTrue(self.appointment.is_paid)

        # 2. Payouts owed must exclude this doctor's earning while refund is pending
        owed_resp = self.client.get("/api/payments/payouts/owed", **self._auth_header(self.staff_user))
        self.assertEqual(owed_resp.status_code, 200)
        owed_data = owed_resp.json()
        doc_owed = next((d for d in owed_data if d["doctor_id"] == self.doctor.id), None)
        self.assertIsNone(doc_owed)

        # 3. Only when admin approves does the refund succeed
        review_resp = self.client.patch(
            f"/api/payments/refunds/{self.refund_request.id}/review",
            data=json.dumps({"decision": "approved", "staff_notes": "Approved by admin"}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(review_resp.status_code, 200)

        # 4. Assert all post-approval state transitions
        self.refund_request.refresh_from_db()
        self.assertEqual(self.refund_request.status, RefundRequest.Status.APPROVED)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, Payment.Status.REFUNDED)
        self.appointment.refresh_from_db()
        self.assertFalse(self.appointment.is_paid)
        self.assertEqual(self.appointment.status, Appointment.Status.CANCELED_REFUNDED)
        earning = DoctorEarning.objects.get(appointment=self.appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.VOID)


class DoctorRefundsViewTests(TestCase):
    def setUp(self):
        self.doctor = Doctor.objects.create(user=_make_user("doc5@test.com", "doctor"))
        self.other_doctor = Doctor.objects.create(user=_make_user("doc6@test.com", "doctor"))
        self.patient = Patient.objects.create(user=_make_user("pat5@test.com", "patient"))

    def _auth_header(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def _make_paid_appointment(self, doctor):
        appointment = Appointment.objects.create(
            doctor=doctor,
            patient=self.patient,
            consultation_type="video",
            schedule_date=date(2026, 1, 1),
            schedule_time=time(9, 0),
            consultation_fee=500,
            status=Appointment.Status.CANCELLED,
            is_paid=True,
        )
        Payment.objects.create(appointment=appointment, amount=50000, status=Payment.Status.PAID)
        DoctorEarning.objects.create(
            appointment=appointment,
            doctor=doctor,
            gross_amount=Decimal("500.00"),
            platform_fee=Decimal("0.00"),
            net_amount=Decimal("500.00"),
        )
        return appointment

    def test_earning_is_on_hold_only_while_refund_is_pending(self):
        held = self._make_paid_appointment(self.doctor)
        self._make_paid_appointment(self.doctor)
        refund = create_refund_request(held, "Patient cancellation")

        resp = self.client.get("/api/payments/earnings", **self._auth_header(self.doctor.user))
        self.assertEqual(resp.status_code, 200)
        held_earning_id = DoctorEarning.objects.get(appointment=held).id
        on_hold = {row["id"]: row["on_hold"] for row in resp.json()}
        self.assertEqual(sum(on_hold.values()), 1)
        self.assertTrue(on_hold[held_earning_id])

        refund.status = RefundRequest.Status.REJECTED
        refund.save()
        resp = self.client.get("/api/payments/earnings", **self._auth_header(self.doctor.user))
        self.assertFalse(any(row["on_hold"] for row in resp.json()))

    def test_doctor_sees_only_their_own_refunds(self):
        mine = self._make_paid_appointment(self.doctor)
        theirs = self._make_paid_appointment(self.other_doctor)
        create_refund_request(
            mine,
            "Family emergency",
            cancelled_by=RefundRequest.CancelledBy.PATIENT,
            reason_code=RefundRequest.ReasonCode.PATIENT_CANCELLED,
        )
        create_refund_request(theirs, "Other")

        resp = self.client.get("/api/payments/earnings/refunds", **self._auth_header(self.doctor.user))
        self.assertEqual(resp.status_code, 200)
        rows = resp.json()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["appointment_id"], mine.id)
        self.assertEqual(rows[0]["cancelled_by"], "patient")
        self.assertEqual(rows[0]["reason_label"], "Patient cancelled the appointment")
        self.assertEqual(rows[0]["status"], "pending")
        # The patient's own wording is not exposed to the doctor here.
        self.assertNotIn("reason", rows[0])

    def test_refunds_endpoint_is_doctor_only(self):
        resp = self.client.get("/api/payments/earnings/refunds", **self._auth_header(self.patient.user))
        self.assertEqual(resp.status_code, 403)


class PaymongoPaymentIdResolutionTests(TestCase):
    @patch("payments.paymongo.retrieve_checkout_session")
    def test_get_payment_id_prefers_paid(self, mock_retrieve):
        mock_retrieve.return_value = {
            "attributes": {
                "payments": [
                    {"id": "pay_failed_1", "attributes": {"status": "failed"}},
                    {"id": "pay_paid_2", "attributes": {"status": "paid"}},
                ]
            }
        }
        payment_id = get_payment_id_from_checkout_session("cs_123")
        self.assertEqual(payment_id, "pay_paid_2")
class DoctorPayoutDetailsStaffTests(TestCase):
    def setUp(self):
        self.staff_user = _make_user("staff_payout@test.com", "staff")
        self.doctor = Doctor.objects.create(user=_make_user("doc_payout@test.com", "doctor"))

    def _auth_header(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_staff_can_view_doctor_payout_details(self):
        from payments.models import DoctorPayoutDetail
        from core.encryption import encrypt_value
        DoctorPayoutDetail.objects.create(
            doctor=self.doctor,
            method="gcash",
            is_enabled=True,
            account_name="Dr. Test",
            account_number=encrypt_value("09123456789"),
        )
        resp = self.client.get(
            f"/api/payments/doctors/{self.doctor.id}/payout-details",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(len(data), 3)
        gcash = next(d for d in data if d["method"] == "gcash")
        self.assertTrue(gcash["is_enabled"])
        self.assertEqual(gcash["account_name"], "Dr. Test")
        self.assertEqual(gcash["account_number"], "09123456789")


class TransactionFeeLogsTests(TestCase):
    def setUp(self):
        self.staff_user = _make_user("staff_fee@test.com", "staff")
        self.doctor = Doctor.objects.create(user=_make_user("doc_fee@test.com", "doctor"))
        self.patient = Patient.objects.create(user=_make_user("pat_fee@test.com", "patient"))
        self.appointment = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="video",
            schedule_date=date(2026, 1, 1),
            schedule_time=time(9, 0),
            consultation_fee=1000,
            status=Appointment.Status.CONFIRMED,
            is_paid=True,
        )
        self.payment = Payment.objects.create(
            appointment=self.appointment,
            amount=100000,
            checkout_session_id="cs_test_123",
            status=Payment.Status.PAID,
            paid_at=timezone.now(),
        )

    def _auth_header(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_staff_can_view_transaction_fee_logs(self):
        resp = self.client.get(
            "/api/payments/transaction-fee-logs",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn("total_gross_volume", data)
        self.assertIn("total_transfer_fees", data)
        self.assertIn("logs", data)
        self.assertGreaterEqual(len(data["logs"]), 1)
        first_log = data["logs"][0]
        self.assertEqual(first_log["transfer_fee"], "15.00")
        self.assertEqual(first_log["amount"], "1000.00")


class CreateDoctorPayoutTests(TestCase):
    def setUp(self):
        self.staff_user = _make_user("staff_payout_action@test.com", "staff")
        self.doctor = Doctor.objects.create(user=_make_user("doc_payout_action@test.com", "doctor"))
        self.patient = Patient.objects.create(user=_make_user("pat_payout_action@test.com", "patient"))
        from payments.models import DoctorPayoutDetail
        from core.encryption import encrypt_value
        DoctorPayoutDetail.objects.create(
            doctor=self.doctor,
            method="maya",
            is_enabled=True,
            account_name="Sample",
            account_number=encrypt_value("12345678901"),
        )
        self.appointment = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="video",
            schedule_date=date(2026, 1, 1),
            schedule_time=time(10, 0),
            consultation_fee=300,
            status=Appointment.Status.COMPLETED,
            is_paid=True,
        )
        self.earning = DoctorEarning.objects.create(
            appointment=self.appointment,
            doctor=self.doctor,
            gross_amount=Decimal("300.00"),
            platform_fee=Decimal("0.00"),
            net_amount=Decimal("300.00"),
            currency="PHP",
            status=DoctorEarning.Status.PENDING,
        )

    def _auth_header(self, user):
        token = RefreshToken.for_user(user).access_token
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_create_payout_successful(self):
        resp = self.client.post(
            "/api/payments/payouts",
            data=json.dumps({"doctor_id": self.doctor.id, "method": "maya"}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["amount"], "300.00")
        self.assertEqual(data["currency"], "PHP")
        self.assertEqual(data["method"], "maya")
        self.assertEqual(data["account_name"], "Sample")
        self.assertEqual(data["account_number"], "12345678901")
        self.earning.refresh_from_db()
        self.assertEqual(self.earning.status, DoctorEarning.Status.PAID)
        self.assertIsNotNone(self.earning.payout)

    def test_create_payout_excludes_pending_refund_and_errors_if_empty(self):
        from payments.models import RefundRequest
        self.payment = Payment.objects.create(
            appointment=self.appointment,
            amount=30000,
            checkout_session_id="cs_refund_test_payout",
            status=Payment.Status.REFUND_PENDING,
            paid_at=timezone.now(),
        )
        RefundRequest.objects.create(
            appointment=self.appointment,
            payment=self.payment,
            patient=self.patient,
            doctor=self.doctor,
            amount=300,
            currency="PHP",
            reason="Patient requested refund",
            status=RefundRequest.Status.PENDING,
        )
        resp = self.client.post(
            "/api/payments/payouts",
            data=json.dumps({"doctor_id": self.doctor.id, "method": "maya"}),
            content_type="application/json",
            **self._auth_header(self.staff_user),
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("no pending earnings", resp.json()["detail"].lower())


"""Payments, payout hold, fees and refunds — one test per agreed scenario
where it applies. PayMongo is always mocked; the suite runs in simulation
mode (see config/settings.py) unless a test overrides PAYMENTS_MODE."""
from datetime import date, datetime, time, timedelta
from decimal import Decimal
import json
from unittest.mock import patch
import requests

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment
from appointments.services import finish_session, run_all_sweeps
from doctors.models import ConsultationRate, DoctorAvailability
from notifications.models import Notification
from .api import _earnings_summary_for, _mark_paid
from .fees import compute_fee_breakdown
from .invoice_service import (
    EMAIL_LOGO_CID, build_invoice_data, generate_invoice_html, generate_invoice_pdf, invoice_fee_lines, invoice_tax_lines,
)
from .models import DoctorEarning, DoctorPayoutDetail, Payment, PaymentTransaction, RefundRequest
from .paymongo import get_payment_id_from_checkout_session
from .refunds import _mark_failed, approve_refund, open_refund, refund_amount_for, reject_refund, sync_refund
from .services import record_earning, release_due_earnings

Code = RefundRequest.ReasonCode
Disb = RefundRequest.DisbursementStatus


def _make_user(email, role):
    return User.objects.create_user(
        username=email, email=email, password="pw12345", role=role,
        first_name="Test", last_name=role.capitalize(),
    )


def _auth(user):
    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


def _local(dt):
    """(date, time) of an aware datetime in Manila time, for schedule fields."""
    local = timezone.localtime(dt)
    return local.date(), local.time().replace(second=0, microsecond=0)


class PaymentTestBase(TestCase):
    def setUp(self):
        self.staff = _make_user("staff@test.com", "staff")
        self.doctor = Doctor.objects.create(user=_make_user("doc@test.com", "doctor"), verification_status=True)
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True, account_name="Doc")
        self.patient = Patient.objects.create(user=_make_user("pat@test.com", "patient"))
        self.patient.user.phone = "09171234567"
        self.patient.user.save()

    def make_appointment(self, status=Appointment.Status.CONFIRMED, start=None, fee=1000, paid=True, mode="simulation"):
        start = start or (timezone.now() + timedelta(days=3))
        d, t = _local(start)
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, duration_minutes=30,
            consultation_fee=fee, currency="PHP", status=status, is_paid=paid,
        )
        if paid:
            payment = Payment.objects.create(
                appointment=appointment, amount=fee * 100, status=Payment.Status.PAID,
                provider="simulation" if mode == "simulation" else "paymongo", mode=mode,
                consultation_amount=fee, total_amount=fee, paid_at=timezone.now(),
                checkout_session_id="" if mode == "simulation" else "cs_abc",
                payment_method_used="simulation" if mode == "simulation" else "qrph",
            )
            PaymentTransaction.objects.create(kind="charge", amount=fee, mode=mode, payment=payment)
            record_earning(appointment, payment)
        return appointment

    def earning(self, appointment):
        return DoctorEarning.objects.get(appointment=appointment)


# --- Payout hold -----------------------------------------------------------

class PayoutHoldTests(PaymentTestBase):
    def _pay_through_checkout(self, fee=1000):
        d, t = _local(timezone.now() + timedelta(days=3))
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, consultation_fee=fee,
            status=Appointment.Status.PENDING_PAYMENT,
        )
        payment = Payment.objects.create(appointment=appointment, amount=fee * 100, status=Payment.Status.PENDING, mode="simulation")
        _mark_paid(payment)
        appointment.refresh_from_db()
        return appointment

    def test_payment_creates_an_earning_on_hold_not_payable(self):
        appointment = self._pay_through_checkout()
        self.assertEqual(appointment.status, Appointment.Status.PENDING_CONFIRMATION)
        earning = self.earning(appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.HELD)
        summary = _earnings_summary_for(self.doctor)
        self.assertEqual(summary["on_hold"], Decimal("1000.00"))
        self.assertEqual(summary["pending_payout"], Decimal("0.00"))

        owed = self.client.get("/api/payments/payouts/owed", **_auth(self.staff)).json()
        self.assertEqual(owed, [])
        resp = self.client.post("/api/payments/payouts", data=json.dumps({"doctor_id": self.doctor.id}),
                                content_type="application/json", **_auth(self.staff))
        self.assertEqual(resp.status_code, 400)

    def test_payment_records_receipt_number_and_ledger_charge(self):
        appointment = self._pay_through_checkout()
        payment = appointment.payments.get()
        self.assertTrue(payment.receipt_number.startswith("INV-"))
        self.assertIsNotNone(payment.receipt_issued_at)
        self.assertTrue(PaymentTransaction.objects.filter(payment=payment, kind="charge").exists())
        # Re-reading the receipt never renumbers or redates it.
        first = build_invoice_data(appointment, payment)
        second = build_invoice_data(appointment, payment)
        self.assertEqual(first["invoice_no"], second["invoice_no"])
        self.assertEqual(first["date_issued"], second["date_issued"])

    def test_record_earning_is_idempotent(self):
        appointment = self._pay_through_checkout()
        record_earning(appointment)
        self.assertEqual(DoctorEarning.objects.filter(appointment=appointment).count(), 1)

    def test_failed_payment_never_earns(self):
        d, t = _local(timezone.now() + timedelta(days=1))
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, consultation_fee=1000, status=Appointment.Status.PENDING_PAYMENT,
        )
        Payment.objects.create(appointment=appointment, amount=100000, status=Payment.Status.FAILED)
        self.assertFalse(DoctorEarning.objects.filter(appointment=appointment).exists())

    @override_settings(EARNING_RELEASE_DELAY_HOURS=48)
    def test_completed_session_releases_after_review_window(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=10))
        appointment.patient_joined_at = timezone.now()
        appointment.save()
        finish_session(appointment)
        self.assertEqual(appointment.status, Appointment.Status.COMPLETED)
        earning = self.earning(appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.HELD)
        self.assertIsNotNone(earning.release_after)

        DoctorEarning.objects.filter(pk=earning.pk).update(release_after=timezone.now() - timedelta(seconds=1))
        self.assertEqual(release_due_earnings(), 1)
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.PENDING)

    @override_settings(EARNING_RELEASE_DELAY_HOURS=0)
    def test_completed_session_releases_immediately_without_window(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=10))
        appointment.patient_joined_at = timezone.now()
        appointment.save()
        finish_session(appointment)
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.PENDING)

    def test_confirmed_but_not_held_session_never_released(self):
        appointment = self.make_appointment()
        DoctorEarning.objects.filter(appointment=appointment).update(release_after=timezone.now() - timedelta(days=1))
        release_due_earnings()
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.HELD)

    @override_settings(PLATFORM_FEE_RATE=Decimal("10"), PLATFORM_FEE_PAID_BY="doctor", EARNING_RELEASE_DELAY_HOURS=0)
    def test_payout_pays_net_not_gross(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=10))
        payment = appointment.payments.get()
        # Earning created before the fee was set; recreate it from a payment
        # whose snapshot has the 10% fee.
        DoctorEarning.objects.filter(appointment=appointment).delete()
        payment.platform_fee_rate = Decimal("10")
        payment.platform_fee_amount = Decimal("100.00")
        payment.platform_fee_paid_by = "doctor"
        payment.save()
        record_earning(appointment, payment)
        appointment.patient_joined_at = timezone.now()
        appointment.save()
        finish_session(appointment)

        resp = self.client.post("/api/payments/payouts", data=json.dumps({"doctor_id": self.doctor.id}),
                                content_type="application/json", **_auth(self.staff))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["amount"], "900.00")
        self.assertTrue(PaymentTransaction.objects.filter(kind="payout", amount=Decimal("900.00")).exists())

    def test_admin_recorded_refund_still_voids_earning(self):
        appointment = self.make_appointment()
        payment = appointment.payments.get()
        payment.status = Payment.Status.REFUNDED
        payment.save(update_fields=["status"])
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.VOID)


# --- Fees and tax ----------------------------------------------------------

class FeeTests(PaymentTestBase):
    def test_no_rates_set_means_every_line_is_zero(self):
        b = compute_fee_breakdown(1000)
        self.assertEqual(b["total_amount"], Decimal("1000.00"))
        self.assertEqual(b["platform_fee_amount"], Decimal("0.00"))
        self.assertEqual(b["tax_amount"], Decimal("0.00"))
        self.assertIsNone(b["platform_fee_rate"])
        self.assertFalse(b["rates_configured"])

    @override_settings(PLATFORM_FEE_RATE=Decimal("10"), PLATFORM_FEE_PAID_BY="patient",
                       TRANSFER_FEE_RATE=Decimal("2"), TRANSFER_FEE_PAID_BY="doctor",
                       TAX_RATE=Decimal("12"), TAX_BASE="platform_fee", TAX_PRICING="exclusive")
    def test_sample_rates(self):
        b = compute_fee_breakdown(1000)
        self.assertEqual(b["platform_fee_amount"], Decimal("100.00"))
        self.assertEqual(b["tax_base_amount"], Decimal("100.00"))
        self.assertEqual(b["tax_amount"], Decimal("12.00"))
        # Patient pays consultation + platform fee + tax; transfer fee is the
        # doctor's, charged on everything the patient paid (2% of 1112).
        self.assertEqual(b["total_amount"], Decimal("1112.00"))
        self.assertEqual(b["transfer_fee_amount"], Decimal("22.24"))
        self.assertEqual(b["doctor_net"], Decimal("977.76"))

    @override_settings(TAX_RATE=Decimal("12"), TAX_BASE="consultation", TAX_PRICING="inclusive")
    def test_inclusive_tax_is_extracted_not_added(self):
        b = compute_fee_breakdown(1120)
        self.assertEqual(b["tax_amount"], Decimal("120.00"))
        self.assertEqual(b["total_amount"], Decimal("1120.00"))

    @override_settings(PLATFORM_FEE_RATE=Decimal("10"), PLATFORM_FEE_PAID_BY="patient")
    def test_checkout_charges_the_snapshot_total_and_simulated_payment_completes(self):
        d, t = _local(timezone.now() + timedelta(days=2))
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, consultation_fee=1000, status=Appointment.Status.PENDING_PAYMENT,
        )
        resp = self.client.post(f"/api/payments/appointments/{appointment.id}/checkout", **_auth(self.patient.user))
        self.assertEqual(resp.status_code, 200)
        self.assertIn("/payment/simulate", resp.json()["checkout_url"])
        payment = Payment.objects.get(id=resp.json()["payment_id"])
        self.assertEqual(payment.mode, "simulation")
        self.assertEqual(payment.total_amount, Decimal("1100.00"))
        self.assertEqual(payment.amount, 110000)
        self.assertEqual(payment.platform_fee_rate, Decimal("10"))

        resp = self.client.post(f"/api/payments/{payment.id}/simulate", data=json.dumps({"outcome": "paid"}),
                                content_type="application/json", **_auth(self.patient.user))
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["is_paid"])

        # Receipt shows each fee line and the tax line, and renders as a PDF.
        data = build_invoice_data(appointment, Payment.objects.get(id=payment.id))
        labels = [label for label, _ in invoice_fee_lines(data)]
        self.assertTrue(any(label.startswith("Platform Fee (10%") for label in labels))
        self.assertTrue(any(label.startswith("Transfer Fee (rate not set") for label in labels))
        self.assertTrue(any(label.startswith("Tax (rate not set") for label in labels))
        self.assertEqual(data["gross_amount"], Decimal("1100.00"))
        self.assertTrue(data["is_test"])
        self.assertTrue(generate_invoice_pdf(data).startswith(b"%PDF"))

    @override_settings(PLATFORM_FEE_RATE=Decimal("10"), PLATFORM_FEE_PAID_BY="patient",
                       TRANSFER_FEE_RATE=Decimal("1.5"), TRANSFER_FEE_PAID_BY="platform",
                       TAX_RATE=Decimal("12"), TAX_BASE="platform_fee", TAX_PRICING="inclusive",
                       WITHHOLDING_TAX_RATE=Decimal("0.5"), REFUND_TRANSFER_FEE_PAID_BY="platform")
    def test_talk2doc_sample_calculation(self):
        """The P500 consultation from the sample payment calculation."""
        d, t = _local(timezone.now() + timedelta(days=2))
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, consultation_fee=500, status=Appointment.Status.PENDING_PAYMENT,
        )
        resp = self.client.post(f"/api/payments/appointments/{appointment.id}/checkout", **_auth(self.patient.user))
        payment = Payment.objects.get(id=resp.json()["payment_id"])
        self.assertEqual(payment.total_amount, Decimal("550.00"))
        self.assertEqual(payment.platform_fee_amount, Decimal("50.00"))
        self.assertEqual(payment.tax_amount, Decimal("5.36"))
        # The gateway's 1.5% is on the whole P550, absorbed by Talk2Doc.
        self.assertEqual(payment.transfer_fee_amount, Decimal("8.25"))

        self.client.post(f"/api/payments/{payment.id}/simulate", data=json.dumps({"outcome": "paid"}),
                         content_type="application/json", **_auth(self.patient.user))
        payment.refresh_from_db()

        earning = DoctorEarning.objects.get(appointment=appointment)
        self.assertEqual(earning.withholding_tax, Decimal("2.50"))
        self.assertEqual(earning.net_amount, Decimal("497.50"))

        data = build_invoice_data(appointment, payment)
        self.assertEqual(data["vat_exempt_sales"], Decimal("500.00"))
        self.assertEqual(data["vatable_sales"], Decimal("44.64"))
        self.assertEqual(data["tax_amount"], Decimal("5.36"))
        self.assertEqual(data["gross_amount"], Decimal("550.00"))
        self.assertEqual(invoice_fee_lines(data), [
            ("Consultation Fee", Decimal("500.00")),
            ("Transfer Fee (Free)", Decimal("0.00")),
            ("Platform Fee (10%)", Decimal("50.00")),
            ("\u00a0\u00a0\u00a0Includes VAT (12%)", Decimal("5.36")),
            ("Discount", Decimal("0.00")),
        ])
        self.assertEqual(invoice_tax_lines(data), [
            ("VAT-exempt sales", Decimal("500.00")),
            ("VATable sales", Decimal("44.64")),
            ("VAT (12%)", Decimal("5.36")),
        ])
        self.assertIn("TAX BREAKDOWN", generate_invoice_html(data))
        self.assertTrue(generate_invoice_pdf(data).startswith(b"%PDF"))

        # A full refund returns everything the patient paid.
        self.assertEqual(refund_amount_for(payment), Decimal("550.00"))

        # Admin dashboard: where the P550 went.
        summary = self.client.get("/api/payments/transaction-fee-logs", **_auth(self.staff)).json()
        log = next(l for l in summary["logs"] if l["appointment_id"] == appointment.id)
        self.assertEqual(log["amount"], "550.00")
        self.assertEqual(log["consultation_amount"], "500.00")
        self.assertEqual(log["platform_fee"], "50.00")
        self.assertEqual(log["tax_amount"], "5.36")
        self.assertEqual(log["transfer_fee"], "8.25")
        self.assertEqual(log["withholding_tax"], "2.50")
        self.assertEqual(log["doctor_net"], "497.50")
        self.assertEqual(log["talk2doc_net"], "36.39")
        self.assertEqual(summary["total_talk2doc_net"], "36.39")
        self.assertEqual(summary["total_withholding"], "2.50")
        self.assertEqual(summary["total_tax"], "5.36")

        # Doctor and admin earnings totals show the gross and the withholding.
        mine = self.client.get("/api/payments/earnings/summary", **_auth(self.doctor.user)).json()
        self.assertEqual(mine["total_gross"], "500.00")
        self.assertEqual(mine["withholding_tax"], "2.50")
        self.assertEqual(mine["total_earned"], "497.50")

        # A full refund costs Talk2Doc the gateway's fee and nothing else.
        appointment.status = Appointment.Status.CANCELLED
        appointment.save(update_fields=["status"])
        open_refund(appointment, reason="Doctor cancelled", reason_code=Code.DOCTOR_CANCELLED, cancelled_by="doctor")
        summary = self.client.get("/api/payments/transaction-fee-logs", **_auth(self.staff)).json()
        log = next(l for l in summary["logs"] if l["appointment_id"] == appointment.id)
        self.assertEqual(log["refunded_amount"], "550.00")
        self.assertEqual(log["talk2doc_net"], "-8.25")
        self.assertEqual(summary["total_withholding"], "0.00")
        self.assertEqual(summary["total_transfer_fees"], "8.25")

    def test_recalculate_fees_updates_past_test_payments(self):
        from io import StringIO
        from django.core.management import call_command

        old = self.make_appointment(fee=500)  # paid before any rate was set
        live = self.make_appointment(fee=500, mode="live")
        with override_settings(PLATFORM_FEE_RATE=Decimal("10"), PLATFORM_FEE_PAID_BY="patient",
                               TRANSFER_FEE_RATE=Decimal("1.5"), TRANSFER_FEE_PAID_BY="platform",
                               TAX_RATE=Decimal("12"), TAX_BASE="platform_fee", TAX_PRICING="inclusive",
                               WITHHOLDING_TAX_RATE=Decimal("0.5")):
            call_command("recalculate_fees", stdout=StringIO())
            self.assertEqual(old.payments.get().total_amount, Decimal("500.00"))  # preview changes nothing

            call_command("recalculate_fees", "--apply", stdout=StringIO())

        payment = old.payments.get()
        self.assertEqual(payment.total_amount, Decimal("550.00"))
        self.assertEqual(payment.transfer_fee_amount, Decimal("8.25"))
        self.assertEqual(self.earning(old).withholding_tax, Decimal("2.50"))
        self.assertEqual(self.earning(old).net_amount, Decimal("497.50"))
        # Live payments keep what was actually charged.
        self.assertEqual(live.payments.get().total_amount, Decimal("500.00"))

        # Payments mislabelled live can be included, but never on a live server.
        from django.core.management.base import CommandError
        with override_settings(PAYMENTS_MODE="live"):
            with self.assertRaises(CommandError):
                call_command("recalculate_fees", "--relabel-live-as-test", "--apply", stdout=StringIO())
        with override_settings(PLATFORM_FEE_RATE=Decimal("10"), PLATFORM_FEE_PAID_BY="patient"):
            call_command("recalculate_fees", "--relabel-live-as-test", "--apply", stdout=StringIO())
        payment = live.payments.get()
        self.assertEqual(payment.mode, "test")
        self.assertEqual(payment.total_amount, Decimal("550.00"))

    def test_recalculate_fees_adjusts_payouts_by_the_change_only(self):
        from io import StringIO
        from django.core.management import call_command
        from .models import Payout

        appointment = self.make_appointment(fee=500)
        earning = self.earning(appointment)
        # An older payout that records more than its linked earnings.
        payout = Payout.objects.create(doctor=self.doctor, amount=Decimal("1000.00"), currency="PHP")
        earning.payout = payout
        earning.save(update_fields=["payout"])

        with override_settings(WITHHOLDING_TAX_RATE=Decimal("0.5")):
            call_command("recalculate_fees", "--apply", stdout=StringIO())
            call_command("recalculate_fees", "--apply", stdout=StringIO())  # rerunning changes nothing

        payout.refresh_from_db()
        self.assertEqual(payout.amount, Decimal("997.50"))

    def test_fee_quote_and_config_endpoints(self):
        rate = ConsultationRate.objects.create(doctor=self.doctor, label="Checkup", rate_amount=800, duration_minutes=30)
        resp = self.client.get(f"/api/payments/fee-quote?consultation_rate_id={rate.id}", **_auth(self.patient.user))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["total_amount"], "800.00")
        config = self.client.get("/api/payments/config").json()
        self.assertEqual(config["mode"], "simulation")
        self.assertTrue(config["is_test"])

    def test_simulate_endpoint_refused_outside_simulation(self):
        appointment = self.make_appointment(paid=False, status=Appointment.Status.PENDING_PAYMENT)
        payment = Payment.objects.create(appointment=appointment, amount=100000, mode="simulation")
        with override_settings(PAYMENTS_MODE="test"):
            resp = self.client.post(f"/api/payments/{payment.id}/simulate", data=json.dumps({"outcome": "paid"}),
                                    content_type="application/json", **_auth(self.patient.user))
        self.assertEqual(resp.status_code, 400)


# --- Refund service --------------------------------------------------------

class RefundServiceTests(PaymentTestBase):
    def test_automatic_refund_in_simulation_settles_everything_together(self):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED)
        refund = open_refund(appointment, reason="Doctor cancelled", reason_code=Code.DOCTOR_CANCELLED, cancelled_by="doctor")
        self.assertEqual(refund.status, RefundRequest.Status.APPROVED)
        self.assertTrue(refund.is_automatic)
        self.assertEqual(refund.disbursement_status, Disb.REFUNDED)
        self.assertTrue(refund.refund_number.startswith("RF-"))
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appointment.payments.get().status, Payment.Status.REFUNDED)
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.VOID)
        # Ledger: refund is a new row linked to the original charge.
        charge = PaymentTransaction.objects.get(kind="charge", payment=appointment.payments.get())
        refund_row = PaymentTransaction.objects.get(kind="refund", refund=refund)
        self.assertEqual(refund_row.original, charge)
        self.assertEqual(charge.amount, refund_row.amount)

    def test_ledger_rows_cannot_be_edited_or_deleted(self):
        row = PaymentTransaction.objects.create(kind="charge", amount=1)
        with self.assertRaises(ValueError):
            row.save()
        with self.assertRaises(ValueError):
            row.delete()

    def test_review_refund_waits_for_admin_and_holds_earning(self):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED)
        refund = open_refund(appointment, reason="Hospitalised", reason_code=Code.PATIENT_EMERGENCY, cancelled_by="patient")
        self.assertEqual(refund.status, RefundRequest.Status.PENDING)
        self.assertEqual(refund.disbursement_status, Disb.NOT_STARTED)
        self.assertEqual(appointment.payments.get().status, Payment.Status.REFUND_PENDING)
        self.assertTrue(Notification.objects.filter(recipient=self.staff, notification_type="refund_requested").exists())

        approve_refund(refund, self.staff, "Medical certificate seen")
        refund.refresh_from_db()
        self.assertEqual(refund.disbursement_status, Disb.REFUNDED)

    def test_rejected_refund_after_cancellation_voids_earning_by_default(self):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED)
        refund = open_refund(appointment, reason="Late", reason_code=Code.PATIENT_EMERGENCY, cancelled_by="patient")
        reject_refund(refund, self.staff, "No proof")
        self.assertEqual(appointment.payments.get().status, Payment.Status.PAID)
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.VOID)
        refund.refresh_from_db()
        self.assertEqual(refund.disbursement_status, Disb.NOT_APPLICABLE)

    @override_settings(FORFEITED_FEE_GOES_TO="doctor")
    def test_rejected_refund_can_release_fee_to_doctor(self):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED)
        refund = open_refund(appointment, reason="Late", reason_code=Code.PATIENT_EMERGENCY, cancelled_by="patient")
        reject_refund(refund, self.staff, "No proof")
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.PENDING)

    @override_settings(PAYMENTS_MODE="test")
    @patch("payments.refunds.retrieve_refund")
    @patch("payments.refunds.create_refund")
    @patch("payments.refunds.get_payment_id_from_checkout_session", return_value="pay_123")
    def test_qrph_refund_awaits_claim_then_completes(self, _pid, mock_create, mock_retrieve):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED, mode="test")
        mock_create.return_value = {"id": "ref_1", "attributes": {"status": "processing", "transfer_link": "https://claim.example/abc"}}
        refund = open_refund(appointment, reason="Doctor declined", reason_code=Code.DOCTOR_DECLINED, cancelled_by="doctor")
        self.assertEqual(mock_create.call_args.kwargs["qrph"], True)
        self.assertEqual(mock_create.call_args.kwargs["amount"], 100000)
        self.assertEqual(refund.disbursement_status, Disb.AWAITING_CLAIM)
        self.assertEqual(refund.claim_link, "https://claim.example/abc")
        self.assertIsNotNone(refund.claim_expires_at)
        # Not refunded until PayMongo says the patient claimed it.
        self.assertEqual(appointment.payments.get().status, Payment.Status.REFUND_PENDING)
        self.assertTrue(Notification.objects.filter(recipient=self.patient.user, title="Your refund is ready to claim").exists())

        mock_retrieve.return_value = {"id": "ref_1", "attributes": {"status": "succeeded"}}
        sync_refund(refund, force=True)
        refund.refresh_from_db()
        self.assertEqual(refund.disbursement_status, Disb.REFUNDED)
        self.assertEqual(appointment.payments.get().status, Payment.Status.REFUNDED)

    @override_settings(PAYMENTS_MODE="test", REFUND_MAX_REISSUES=1)
    @patch("payments.refunds.retrieve_refund")
    @patch("payments.refunds.create_refund")
    @patch("payments.refunds.get_payment_id_from_checkout_session", return_value="pay_123")
    def test_expired_claim_link_is_reissued_once_then_goes_to_admin(self, _pid, mock_create, mock_retrieve):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED, mode="test")
        mock_create.return_value = {"id": "ref_1", "attributes": {"status": "processing", "transfer_link": "https://claim.example/1"}}
        refund = open_refund(appointment, reason="x", reason_code=Code.DOCTOR_NO_SHOW, cancelled_by="system")

        mock_retrieve.return_value = {"id": "ref_1", "attributes": {"status": "failed"}}
        mock_create.return_value = {"id": "ref_2", "attributes": {"status": "processing", "transfer_link": "https://claim.example/2"}}
        sync_refund(refund, force=True)
        refund.refresh_from_db()
        self.assertEqual(mock_create.call_count, 2)
        self.assertEqual(refund.disbursement_status, Disb.AWAITING_CLAIM)
        self.assertEqual(refund.claim_link, "https://claim.example/2")

        sync_refund(refund, force=True)
        refund.refresh_from_db()
        self.assertEqual(mock_create.call_count, 2)
        self.assertEqual(refund.disbursement_status, Disb.FAILED)

    @override_settings(PAYMENTS_MODE="test")
    @patch("payments.refunds.create_refund", side_effect=requests.HTTPError("Insufficient wallet balance"))
    @patch("payments.refunds.get_payment_id_from_checkout_session", return_value="pay_123")
    def test_paymongo_error_is_failed_not_fake_success_then_manual_transfer(self, _pid, _create):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED, mode="test")
        refund = open_refund(appointment, reason="x", reason_code=Code.DOCTOR_CANCELLED, cancelled_by="doctor")
        self.assertEqual(refund.disbursement_status, Disb.FAILED)
        self.assertIn("Insufficient wallet balance", refund.failure_reason)
        self.assertEqual(appointment.payments.get().status, Payment.Status.REFUND_PENDING)
        self.assertEqual(self.client.get("/api/payments/refunds/pending-count", **_auth(self.staff)).json()["count"], 1)

        resp = self.client.post(f"/api/payments/refunds/{refund.id}/mark-sent",
                                data=json.dumps({"reference": "GCASH-9988"}),
                                content_type="application/json", **_auth(self.staff))
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["disbursement_status"], "refunded")
        self.assertEqual(data["method"], "manual")
        self.assertEqual(data["manual_reference"], "GCASH-9988")
        self.assertEqual(appointment.payments.get().status, Payment.Status.REFUNDED)

    def test_payment_from_another_mode_is_not_sent_to_paymongo(self):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED, mode="live")
        with patch("payments.refunds.create_refund") as mock_create:
            refund = open_refund(appointment, reason="x", reason_code=Code.DOCTOR_CANCELLED, cancelled_by="doctor")
        mock_create.assert_not_called()
        self.assertEqual(refund.disbursement_status, Disb.FAILED)
        self.assertIn("live mode", refund.failure_reason)

    @override_settings(PAYMENTS_MODE="test")
    def test_refund_outside_paymongo_window_needs_manual_transfer(self):
        appointment = self.make_appointment(status=Appointment.Status.CANCELLED, mode="test")
        Payment.objects.filter(appointment=appointment).update(paid_at=timezone.now() - timedelta(days=31))
        with patch("payments.refunds.create_refund") as mock_create:
            refund = open_refund(appointment, reason="x", reason_code=Code.DOCTOR_CANCELLED, cancelled_by="doctor")
        mock_create.assert_not_called()
        self.assertEqual(refund.disbursement_status, Disb.FAILED)

    def test_late_payment_is_refunded_automatically(self):
        d, t = _local(timezone.now() + timedelta(days=1))
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, consultation_fee=1000, status=Appointment.Status.CANCELLED,
        )
        payment = Payment.objects.create(appointment=appointment, amount=100000, status=Payment.Status.PENDING, mode="simulation")
        _mark_paid(payment)
        appointment.refresh_from_db()
        self.assertFalse(appointment.is_paid)
        self.assertFalse(DoctorEarning.objects.filter(appointment=appointment).exists())
        self.assertEqual(appointment.refund_request.reason_code, Code.LATE_PAYMENT)
        self.assertEqual(appointment.refund_request.disbursement_status, Disb.REFUNDED)


# --- Staff refund endpoints --------------------------------------------------

class RefundReviewEndpointTests(PaymentTestBase):
    def setUp(self):
        super().setUp()
        self.appointment = self.make_appointment(status=Appointment.Status.CANCELLED)
        self.refund = open_refund(self.appointment, reason="Emergency", reason_code=Code.PATIENT_EMERGENCY, cancelled_by="patient")

    def _review(self, decision, notes=""):
        return self.client.patch(
            f"/api/payments/refunds/{self.refund.id}/review",
            data=json.dumps({"decision": decision, "staff_notes": notes}),
            content_type="application/json", **_auth(self.staff),
        )

    def test_approve(self):
        resp = self._review("approved")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "approved")
        self.assertEqual(data["disbursement_status"], "refunded")
        self.assertEqual(data["net_refund_amount"], "1000.00")
        self.assertEqual(data["transfer_fee"], "0.00")
        self.appointment.refresh_from_db()
        self.assertEqual(self.appointment.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertTrue(Notification.objects.filter(recipient=self.patient.user, title="Refund completed").exists())

    def test_reject_requires_notes(self):
        self.assertEqual(self._review("rejected").status_code, 400)

    def test_reject(self):
        resp = self._review("rejected", "Not eligible")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self.appointment.payments.get().status, Payment.Status.PAID)

    def test_needs_action_filter(self):
        resp = self.client.get("/api/payments/refunds?status=needs_action", **_auth(self.staff))
        self.assertEqual(resp.json()["count"], 1)

    def _badge_count(self):
        return self.client.get("/api/payments/refunds/pending-count", **_auth(self.staff)).json()["count"]

    def test_mark_read_clears_badge_but_refund_still_needs_action(self):
        self.assertEqual(self._badge_count(), 1)
        resp = self.client.post(f"/api/payments/refunds/{self.refund.id}/mark-read", **_auth(self.staff))
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(resp.json()["is_unread"])
        self.assertEqual(resp.json()["status"], "pending")
        self.assertEqual(self._badge_count(), 0)
        listed = self.client.get("/api/payments/refunds?status=needs_action", **_auth(self.staff))
        self.assertEqual(listed.json()["count"], 1)

    def test_mark_all_read(self):
        other = self.make_appointment(status=Appointment.Status.CANCELLED)
        open_refund(other, reason="Emergency", reason_code=Code.PATIENT_EMERGENCY, cancelled_by="patient")
        self.assertEqual(self._badge_count(), 2)
        resp = self.client.post("/api/payments/refunds/mark-all-read", **_auth(self.staff))
        self.assertEqual(resp.json()["updated"], 2)
        self.assertEqual(self._badge_count(), 0)

    def test_failed_transfer_is_unread_again(self):
        self.client.post(f"/api/payments/refunds/{self.refund.id}/mark-read", **_auth(self.staff))
        self.refund.status = RefundRequest.Status.APPROVED
        self.refund.save(update_fields=["status"])
        _mark_failed(self.refund, "Insufficient wallet balance")
        self.assertEqual(self._badge_count(), 1)

    def test_mark_read_is_staff_only(self):
        url = f"/api/payments/refunds/{self.refund.id}/mark-read"
        self.assertEqual(self.client.post(url, **_auth(self.patient.user)).status_code, 403)
        self.assertEqual(self.client.post("/api/payments/refunds/mark-all-read", **_auth(self.patient.user)).status_code, 403)
        self.assertEqual(self._badge_count(), 1)


class DoctorRefundsViewTests(PaymentTestBase):
    def test_earning_shows_on_hold_reason(self):
        appointment = self.make_appointment()
        open_refund(appointment, reason="x", reason_code=Code.SESSION_ISSUE, automatic=False)
        rows = self.client.get("/api/payments/earnings", **_auth(self.doctor.user)).json()
        self.assertTrue(rows[0]["on_hold"])
        self.assertEqual(rows[0]["hold_reason"], "Refund under review")

    def test_doctor_sees_only_their_own_refunds(self):
        other = Doctor.objects.create(user=_make_user("doc2@test.com", "doctor"))
        mine = self.make_appointment(status=Appointment.Status.CANCELLED)
        open_refund(mine, reason="Family emergency", reason_code=Code.PATIENT_CANCELLED, cancelled_by="patient")
        theirs = self.make_appointment(status=Appointment.Status.CANCELLED)
        theirs.doctor = other
        theirs.save()
        RefundRequest.objects.filter(appointment=theirs).delete()
        rows = self.client.get("/api/payments/earnings/refunds", **_auth(self.doctor.user)).json()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["cancelled_by"], "patient")
        self.assertEqual(rows[0]["reason_label"], "Patient cancelled the appointment")
        self.assertNotIn("reason", rows[0])

    def test_refunds_endpoint_is_doctor_only(self):
        resp = self.client.get("/api/payments/earnings/refunds", **_auth(self.patient.user))
        self.assertEqual(resp.status_code, 403)


# --- Appointment scenarios ---------------------------------------------------

class AppointmentPaymentScenarioTests(PaymentTestBase):
    def setUp(self):
        super().setUp()
        for day in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"):
            DoctorAvailability.objects.create(doctor=self.doctor, day_of_week=day, start_time=time(0, 0), end_time=time(23, 59), is_active=True)

    def _post(self, url, user, body=None):
        return self.client.post(url, data=json.dumps(body or {}), content_type="application/json", **_auth(user))

    def _patch(self, url, user, body=None):
        return self.client.patch(url, data=json.dumps(body or {}), content_type="application/json", **_auth(user))

    # Scenario 10 / 12: doctor doesn't start by start + grace.
    def test_doctor_no_show_is_refunded_automatically(self):
        appointment = self.make_appointment(start=timezone.now() - timedelta(minutes=20))
        run_all_sweeps()
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.DOCTOR_NO_SHOW)
        self.assertEqual(appointment.refund_request.reason_code, Code.DOCTOR_NO_SHOW)
        self.assertEqual(appointment.refund_request.disbursement_status, Disb.REFUNDED)
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.VOID)

    def test_doctor_still_inside_grace_is_left_alone(self):
        appointment = self.make_appointment(start=timezone.now() - timedelta(minutes=5))
        run_all_sweeps()
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CONFIRMED)

    # Scenario 11: patient never joins; doctor waited.
    def test_patient_no_show_no_refund_and_earning_held_for_review(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=20))
        appointment.meeting_started_at = timezone.now() - timedelta(minutes=19)
        appointment.save()
        resp = self._post(f"/api/appointments/{appointment.id}/mark-patient-no-show", self.doctor.user)
        self.assertEqual(resp.status_code, 200)
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.PATIENT_NO_SHOW)
        self.assertFalse(hasattr(appointment, "refund_request"))
        earning = self.earning(appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.HELD)
        self.assertIsNotNone(earning.release_after)
        self.assertIsNotNone(resp.json()["refund_review_available_until"])

    def test_no_show_refused_before_grace_or_if_patient_joined(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=5))
        resp = self._post(f"/api/appointments/{appointment.id}/mark-patient-no-show", self.doctor.user)
        self.assertEqual(resp.status_code, 400)
        Appointment.objects.filter(pk=appointment.pk).update(
            schedule_time=_local(timezone.now() - timedelta(minutes=30))[1],
            patient_joined_at=timezone.now(),
        )
        resp = self._post(f"/api/appointments/{appointment.id}/mark-patient-no-show", self.doctor.user)
        self.assertEqual(resp.status_code, 400)

    # Scenario 14: patient appeals a no-show.
    def test_no_show_appeal_holds_payout_then_admin_decides(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=20))
        finish_session(appointment)
        self.assertEqual(appointment.status, Appointment.Status.PATIENT_NO_SHOW)
        resp = self._post(f"/api/appointments/{appointment.id}/refund-review", self.patient.user, {"reason": "I was in the ER"})
        self.assertEqual(resp.status_code, 200)
        refund = RefundRequest.objects.get(appointment=appointment)
        self.assertEqual(refund.status, RefundRequest.Status.PENDING)
        self.assertEqual(refund.reason_code, Code.NO_SHOW_APPEAL)

        DoctorEarning.objects.filter(appointment=appointment).update(release_after=timezone.now() - timedelta(minutes=1))
        release_due_earnings()
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.HELD)

        reject_refund(refund, self.staff, "No proof")
        release_due_earnings()
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.PENDING)

    def test_review_request_closed_after_window(self):
        appointment = self.make_appointment(status=Appointment.Status.PATIENT_NO_SHOW, start=timezone.now() - timedelta(days=3))
        Appointment.objects.filter(pk=appointment.pk).update(meeting_ended_at=timezone.now() - timedelta(days=3))
        resp = self._post(f"/api/appointments/{appointment.id}/refund-review", self.patient.user, {"reason": "late"})
        self.assertEqual(resp.status_code, 400)

    # Scenario 21 + completion guard.
    def test_end_meet_completes_only_when_patient_joined(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=5))
        resp = self._patch(f"/api/appointments/{appointment.id}/end-meet", self.doctor.user)
        self.assertEqual(resp.status_code, 400)

        self._patch(f"/api/appointments/{appointment.id}/call-presence", self.patient.user, {"in_call": True})
        resp = self._patch(f"/api/appointments/{appointment.id}/end-meet", self.doctor.user)
        self.assertEqual(resp.status_code, 200)
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.COMPLETED)
        self.assertIsNotNone(appointment.patient_joined_at)
        self.assertIsNotNone(appointment.meeting_ended_at)

    # Scenario 22: nobody ended the session.
    def test_abandoned_session_is_auto_completed(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(hours=2))
        Appointment.objects.filter(pk=appointment.pk).update(
            meeting_started_at=timezone.now() - timedelta(hours=2), patient_joined_at=timezone.now() - timedelta(hours=2),
        )
        run_all_sweeps()
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.COMPLETED)

    def test_generic_status_endpoint_cannot_complete_or_patient_cancel_live_session(self):
        appointment = self.make_appointment()
        resp = self._patch(f"/api/appointments/{appointment.id}/status", self.doctor.user, {"status": "completed"})
        self.assertEqual(resp.status_code, 400)
        live = self.make_appointment(status=Appointment.Status.IN_PROGRESS, start=timezone.now() - timedelta(minutes=5))
        resp = self._patch(f"/api/appointments/{live.id}/status", self.patient.user, {"status": "cancelled", "reason": "x"})
        self.assertEqual(resp.status_code, 400)

    # Scenario 9: doctor cancels a confirmed booking.
    def test_doctor_cancel_refunds_automatically(self):
        appointment = self.make_appointment()
        resp = self._patch(f"/api/appointments/{appointment.id}/status", self.doctor.user, {"status": "cancelled", "reason": "Sick"})
        self.assertEqual(resp.status_code, 200)
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appointment.cancelled_by, Appointment.Party.DOCTOR)

    # Scenarios 7/8: past the 24h window only an emergency cancellation, reviewed.
    def test_late_cancel_needs_emergency_and_goes_to_review(self):
        appointment = self.make_appointment()
        Appointment.objects.filter(pk=appointment.pk).update(created_at=timezone.now() - timedelta(days=2))
        resp = self._post(f"/api/appointments/{appointment.id}/request-cancellation", self.patient.user, {"reason": "Changed mind"})
        self.assertEqual(resp.status_code, 403)
        resp = self._post(f"/api/appointments/{appointment.id}/request-cancellation", self.patient.user,
                          {"reason": "Hospitalised", "emergency": True})
        self.assertEqual(resp.status_code, 200)
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CANCELLED)
        self.assertEqual(appointment.refund_request.reason_code, Code.PATIENT_EMERGENCY)
        self.assertEqual(appointment.refund_request.status, RefundRequest.Status.PENDING)

    # Scenarios 18/19: doctor proposes a new time.
    def test_doctor_proposed_time_accepted_moves_the_booking(self):
        appointment = self.make_appointment()
        new_d, new_t = _local(timezone.now() + timedelta(days=5))
        resp = self._post(f"/api/appointments/{appointment.id}/propose-reschedule", self.doctor.user,
                          {"schedule_date": str(new_d), "schedule_time": new_t.strftime("%H:%M:%S"), "reason": "Conference"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["reschedule_requested_by"], "doctor")
        # The doctor can't "accept" their own proposal.
        resp = self._post(f"/api/appointments/{appointment.id}/reschedule-review", self.doctor.user, {"decision": "accept"})
        self.assertEqual(resp.status_code, 400)
        resp = self._post(f"/api/appointments/{appointment.id}/reschedule-response", self.patient.user, {"decision": "accept"})
        self.assertEqual(resp.status_code, 200)
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CONFIRMED)
        self.assertEqual(appointment.schedule_date, new_d)
        self.assertEqual(self.earning(appointment).status, DoctorEarning.Status.HELD)

    def test_doctor_proposed_time_declined_is_refunded(self):
        appointment = self.make_appointment()
        new_d, new_t = _local(timezone.now() + timedelta(days=5))
        self._post(f"/api/appointments/{appointment.id}/propose-reschedule", self.doctor.user,
                   {"schedule_date": str(new_d), "schedule_time": new_t.strftime("%H:%M:%S")})
        resp = self._post(f"/api/appointments/{appointment.id}/reschedule-response", self.patient.user, {"decision": "reject"})
        self.assertEqual(resp.status_code, 200)
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appointment.refund_request.reason_code, Code.DOCTOR_RESCHEDULE_DECLINED)

    def test_unanswered_doctor_proposal_is_cancelled_and_refunded(self):
        appointment = self.make_appointment(start=timezone.now() - timedelta(minutes=1))
        d, t = _local(timezone.now() + timedelta(days=1))
        Appointment.objects.filter(pk=appointment.pk).update(
            status=Appointment.Status.PENDING_CONFIRMATION, is_reschedule=True,
            reschedule_date=d, reschedule_time=t, reschedule_requested_by="doctor",
        )
        run_all_sweeps()
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CANCELED_REFUNDED)
        self.assertEqual(appointment.refund_request.reason_code, Code.DOCTOR_RESCHEDULE_UNANSWERED)

    # Scenario 17: patient's request never answered -> original slot stands.
    def test_unanswered_patient_reschedule_reverts_to_original_slot(self):
        appointment = self.make_appointment(start=timezone.now() - timedelta(minutes=1))
        d, t = _local(timezone.now() + timedelta(days=1))
        Appointment.objects.filter(pk=appointment.pk).update(
            status=Appointment.Status.PENDING_CONFIRMATION, is_reschedule=True,
            reschedule_date=d, reschedule_time=t, reschedule_requested_by="patient",
        )
        run_all_sweeps()
        appointment.refresh_from_db()
        self.assertEqual(appointment.status, Appointment.Status.CONFIRMED)
        self.assertFalse(appointment.is_reschedule)

    def test_appointment_response_exposes_refund_progress(self):
        appointment = self.make_appointment()
        self._patch(f"/api/appointments/{appointment.id}/status", self.doctor.user, {"status": "cancelled", "reason": "Sick"})
        data = self.client.get(f"/api/appointments/{appointment.id}", **_auth(self.patient.user)).json()
        self.assertEqual(data["refund_status"], "approved")
        self.assertEqual(data["refund_disbursement_status"], "refunded")
        self.assertEqual(data["refund_reason_code"], "doctor_cancelled")
        self.assertTrue(data["refund_is_automatic"])
        self.assertEqual(data["cancelled_by"], "doctor")

    def test_staff_can_run_sweeps(self):
        resp = self._post("/api/appointments/sweeps/run", self.staff)
        self.assertEqual(resp.status_code, 200)
        self.assertIn("doctor_no_shows", resp.json())
        self.assertEqual(self._post("/api/appointments/sweeps/run", self.patient.user).status_code, 403)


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
        self.assertEqual(get_payment_id_from_checkout_session("cs_123"), "pay_paid_2")


class DoctorPayoutDetailsStaffTests(TestCase):
    def test_staff_can_view_doctor_payout_details(self):
        from core.encryption import encrypt_value
        staff = _make_user("staff_payout@test.com", "staff")
        doctor = Doctor.objects.create(user=_make_user("doc_payout@test.com", "doctor"))
        DoctorPayoutDetail.objects.create(
            doctor=doctor, method="gcash", is_enabled=True,
            account_name="Dr. Test", account_number=encrypt_value("09123456789"),
        )
        data = self.client.get(f"/api/payments/doctors/{doctor.id}/payout-details", **_auth(staff)).json()
        self.assertEqual(len(data), 3)
        gcash = next(d for d in data if d["method"] == "gcash")
        self.assertTrue(gcash["is_enabled"])
        self.assertEqual(gcash["account_number"], "09123456789")


class PaymentEmailTests(PaymentTestBase):
    def _pay(self, **kwargs):
        d, t = _local(timezone.now() + timedelta(days=2))
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="video",
            schedule_date=d, schedule_time=t, consultation_fee=500,
            status=Appointment.Status.PENDING_PAYMENT, **kwargs,
        )
        resp = self.client.post(f"/api/payments/appointments/{appointment.id}/checkout", **_auth(self.patient.user))
        payment = Payment.objects.get(id=resp.json()["payment_id"])
        resp = self.client.post(f"/api/payments/{payment.id}/simulate", data=json.dumps({"outcome": "paid"}),
                                content_type="application/json", **_auth(self.patient.user))
        self.assertEqual(resp.status_code, 200)
        return payment

    def _assert_proof_of_payment_sent(self):
        message = next(m for m in mail.outbox if "Proof of Payment" in m.subject)
        self.assertEqual(message.to, [self.patient.user.email])
        filename, content, mimetype = message.attachments[0]
        self.assertTrue(filename.endswith(".pdf"))
        self.assertEqual(mimetype, "application/pdf")
        self.assertTrue(content.startswith(b"%PDF"))
        self._assert_logo_is_inside_the_email(message)

    def _assert_logo_is_inside_the_email(self, message):
        built = message.message()
        html_part = built.get_body(("html",))
        self.assertIn(f"cid:{EMAIL_LOGO_CID}", html_part.get_content())
        logo = next(part for part in built.walk() if part["Content-ID"] == f"<{EMAIL_LOGO_CID}>")
        self.assertEqual(logo.get_content_type(), "image/png")
        self.assertEqual(logo.get_content_disposition(), "inline")

    def test_paying_for_a_booking_emails_the_proof_of_payment_once(self):
        payment = self._pay()
        self._assert_proof_of_payment_sent()
        _mark_paid(payment)  # e.g. the webhook arriving after the redirect
        self.assertEqual(len([m for m in mail.outbox if "Proof of Payment" in m.subject]), 1)

    def test_paying_for_a_consult_now_visit_emails_the_proof_of_payment(self):
        self._pay(kind=Appointment.Kind.ON_DEMAND)
        self._assert_proof_of_payment_sent()

    def _released_earning(self):
        appointment = self.make_appointment(status=Appointment.Status.IN_PROGRESS,
                                            start=timezone.now() - timedelta(minutes=10), fee=500)
        appointment.patient_joined_at = timezone.now()
        appointment.save()
        finish_session(appointment)
        return appointment

    def _payout(self, **body):
        return self.client.post("/api/payments/payouts", data=json.dumps({"doctor_id": self.doctor.id, **body}),
                                content_type="application/json", **_auth(self.staff))

    @override_settings(WITHHOLDING_TAX_RATE=Decimal("0.5"), EARNING_RELEASE_DELAY_HOURS=0)
    def test_payout_emails_the_doctor_the_breakdown(self):
        from core.encryption import encrypt_value
        self.doctor.payout_details.update(account_number=encrypt_value("09171234567"))
        self._released_earning()
        mail.outbox.clear()

        resp = self._payout(reference="GC-123")
        self.assertEqual(resp.status_code, 200)

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.doctor.user.email])
        self.assertIn("\u20b1497.50", message.subject)
        self.assertTrue(message.subject.startswith("[TEST] "))
        html_body = message.alternatives[0][0]
        self.assertIn("PAYOUT CONFIRMATION", html_body)
        self._assert_logo_is_inside_the_email(message)
        self.assertIn("Test payout. No real money was sent.", html_body)
        for body in (message.body, message.alternatives[0][0]):
            self.assertIn("\u20b1500.00", body)
            self.assertIn("\u20b12.50", body)
            self.assertIn("\u20b1497.50", body)
            self.assertIn("GC-123", body)
            self.assertIn("ending in 4567", body)
            self.assertNotIn("09171234567", body)

    @override_settings(EARNING_RELEASE_DELAY_HOURS=0)
    def test_payout_still_goes_through_when_the_email_fails(self):
        self._released_earning()
        with patch("payments.invoice_service.EmailMultiAlternatives.send", side_effect=OSError("mail server down")):
            resp = self._payout()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(DoctorEarning.objects.get(doctor=self.doctor).status, DoctorEarning.Status.PAID)


class TransactionFeeLogsTests(PaymentTestBase):
    def test_fee_log_uses_saved_rate_not_a_hardcoded_one(self):
        appointment = self.make_appointment()
        data = self.client.get("/api/payments/transaction-fee-logs", **_auth(self.staff)).json()
        log = next(l for l in data["logs"] if l["appointment_id"] == appointment.id)
        self.assertEqual(log["transfer_fee"], "0.00")
        self.assertIsNone(log["fee_percent"])
        self.assertEqual(log["amount"], "1000.00")
        self.assertEqual(log["mode"], "simulation")

from datetime import date, time
from decimal import Decimal

from django.test import TestCase

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment
from .api import _earnings_summary_for, _mark_paid
from .models import DoctorEarning, Payment
from .services import record_earning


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
        self.assertEqual(appointment.status, Appointment.Status.CONFIRMED)

        earning = DoctorEarning.objects.get(appointment=appointment)
        self.assertEqual(earning.status, DoctorEarning.Status.PENDING)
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

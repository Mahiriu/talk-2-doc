import logging
import requests
from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.utils import timezone

from .constants import PLATFORM_FEE_PERCENT
from .models import DoctorEarning, Payment, RefundRequest
from .paymongo import (
    create_refund,
    get_payment_id_from_checkout_session,
    get_payment_id_from_payment_intent,
)

logger = logging.getLogger(__name__)


def record_earning(appointment):
    """Creates the doctor's earning row as soon as the patient's payment
    succeeds. Called from payments.api._mark_paid, right after it flips
    appointment.is_paid to True — never for a late/refund-pending payment
    (an already-cancelled appointment never reaches that branch). Guards on
    is_paid directly (rather than trusting the caller alone) so a mis-wired
    or future call site can't turn an unpaid appointment into an earning.
    Idempotent: safe to call more than once for the same appointment."""
    if not appointment.is_paid:
        return
    if DoctorEarning.objects.filter(appointment=appointment).exists():
        return

    gross = Decimal(appointment.consultation_fee)
    fee = (gross * Decimal(PLATFORM_FEE_PERCENT) / Decimal(100)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    DoctorEarning.objects.create(
        appointment=appointment,
        doctor=appointment.doctor,
        gross_amount=gross,
        platform_fee=fee,
        net_amount=gross - fee,
        currency=appointment.currency,
    )


def create_refund_request(appointment, reason, cancelled_by="", reason_code=""):
    """Creates the RefundRequest for a cancelled, paid appointment in PENDING status
    and flips its Payment to REFUND_PENDING. Refunds require explicit admin approval
    before funds are released and marked refunded. Idempotent and returns None if
    the appointment was never actually paid — nothing to refund.
    `cancelled_by` / `reason_code` record who ended the appointment and why, as
    determined by the calling code path (RefundRequest.CancelledBy / ReasonCode)."""
    if hasattr(appointment, "refund_request"):
        return appointment.refund_request

    payment = appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
    ).order_by("-created_at").first()
    if payment is None:
        return None

    fee = appointment.consultation_fee
    if fee is None and payment.amount:
        fee = Decimal(payment.amount) / Decimal(100)
    elif fee is None:
        fee = Decimal("0.00")

    refund_request = RefundRequest.objects.create(
        appointment=appointment,
        payment=payment,
        patient=appointment.patient,
        doctor=appointment.doctor,
        amount=fee,
        currency=appointment.currency,
        reason=reason,
        cancelled_by=cancelled_by,
        reason_code=reason_code,
        status=RefundRequest.Status.PENDING,
    )
    payment.status = Payment.Status.REFUND_PENDING
    payment.save(update_fields=["status", "updated_at"])
    return refund_request


def process_gateway_refund(appointment, reason="Doctor declined or cancelled", staff_user=None):
    """Releases funds back to patient's payment channel:
    - Finds the paid Payment for this appointment.
    - If live PayMongo credentials and an online transaction ID exist, calls create_refund API.
      Handles simulation, mock, test tokens, QR Ph, or already-refunded conditions cleanly.
    - Marks payment.status = Payment.Status.REFUNDED.
    - Voids any DoctorEarning for this appointment (earning.status = VOID).
    - Sets appointment.is_paid = False.
    - Creates or updates RefundRequest with status APPROVED.
    Returns the RefundRequest object."""
    payment = appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
    ).order_by("-created_at").first()

    if not payment:
        payment = appointment.payments.filter(status=Payment.Status.REFUNDED).first()
        if not payment:
            payment = appointment.payments.order_by("-created_at").first()

    if payment:
        is_simulation = bool(
            payment.provider in ("simulation", "test", "mock")
            or (payment.checkout_session_id and any(payment.checkout_session_id.startswith(p) for p in ("cs_test", "mock_", "sim_", "test_")))
            or (payment.payment_intent_id and any(payment.payment_intent_id.startswith(p) for p in ("pi_test", "pay_test", "mock_", "sim_", "test_")))
        )

        if not is_simulation and getattr(settings, "PAYMONGO_SECRET_KEY", ""):
            payment_id = None
            if payment.checkout_session_id:
                try:
                    payment_id = get_payment_id_from_checkout_session(payment.checkout_session_id)
                except Exception as exc:
                    logger.warning("Could not retrieve checkout session from PayMongo: %s", exc)

            if not payment_id and payment.payment_intent_id:
                if payment.payment_intent_id.startswith("pay_"):
                    payment_id = payment.payment_intent_id
                elif payment.payment_intent_id.startswith("pi_"):
                    try:
                        payment_id = get_payment_id_from_payment_intent(payment.payment_intent_id)
                    except Exception as exc:
                        logger.warning("Could not retrieve payment intent from PayMongo: %s", exc)

            if payment_id:
                refund_amount = payment.amount or int((appointment.consultation_fee or 0) * 100)
                refund_notes = f"Refund for Appointment #{appointment.id}: {reason}"[:250]
                try:
                    create_refund(
                        amount=refund_amount,
                        payment_id=payment_id,
                        reason="requested_by_customer",
                        notes=refund_notes,
                    )
                except requests.HTTPError as exc:
                    err_str = str(exc).lower()
                    if "already been refunded" in err_str or "already refunded" in err_str:
                        logger.info("Payment %s already refunded in PayMongo gateway.", payment_id)
                    elif "qrph" in err_str or "not allowed for payments with source type" in err_str:
                        logger.info("Payment %s is QR Ph; processed in ledger.", payment_id)
                    else:
                        logger.warning("PayMongo refund error for payment %s: %s", payment_id, exc)
                except Exception as exc:
                    logger.warning("Gateway error during refund for appointment %s: %s", appointment.id, exc)

        payment.status = Payment.Status.REFUNDED
        payment.save(update_fields=["status", "updated_at"])

    earning = DoctorEarning.objects.filter(appointment=appointment).first()
    if earning and earning.status != DoctorEarning.Status.VOID:
        earning.status = DoctorEarning.Status.VOID
        earning.save(update_fields=["status"])

    appointment.is_paid = False
    appointment.save(update_fields=["is_paid", "updated_at"])

    refund_request = getattr(appointment, "refund_request", None)
    if not refund_request and payment:
        refund_request = RefundRequest.objects.create(
            appointment=appointment,
            payment=payment,
            patient=appointment.patient,
            doctor=appointment.doctor,
            amount=appointment.consultation_fee or 0,
            currency=appointment.currency,
            reason=reason,
            status=RefundRequest.Status.APPROVED,
            reviewed_by=staff_user,
            reviewed_at=timezone.now(),
        )
    elif refund_request:
        refund_request.status = RefundRequest.Status.APPROVED
        if staff_user and not refund_request.reviewed_by:
            refund_request.reviewed_by = staff_user
        if not refund_request.reviewed_at:
            refund_request.reviewed_at = timezone.now()
        refund_request.save(update_fields=["status", "reviewed_by", "reviewed_at"])

    return refund_request

import logging
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from appointments.models import Appointment
from .fees import compute_fee_breakdown
from .models import DoctorEarning, Payment, PaymentTransaction, RefundRequest
from .policy import earning_release_delay

logger = logging.getLogger(__name__)

# Appointment outcomes after which the doctor is owed their earning: the
# session took place, or the doctor attended and the patient didn't.
EARNING_RELEASE_STATUSES = (Appointment.Status.COMPLETED, Appointment.Status.PATIENT_NO_SHOW)


def apply_fee_snapshot(payment, consultation_fee):
    """Saves the fee/tax lines in force right now onto a new payment and sets
    the amount PayMongo charges. Returns the full breakdown."""
    breakdown = compute_fee_breakdown(consultation_fee)
    for field in (
        "consultation_amount", "platform_fee_rate", "platform_fee_amount", "platform_fee_paid_by",
        "transfer_fee_rate", "transfer_fee_amount", "transfer_fee_paid_by",
        "tax_rate", "tax_base", "tax_base_amount", "tax_amount", "tax_pricing", "total_amount",
    ):
        setattr(payment, field, breakdown[field])
    return breakdown


def payment_total(payment):
    """Pesos the patient paid. Older payments made before fee snapshots only
    have `amount` (centavos)."""
    if payment.total_amount:
        return Decimal(payment.total_amount)
    return Decimal(payment.amount or 0) / Decimal(100)


def record_earning(appointment, payment=None):
    """Creates the doctor's earning when the patient's payment succeeds — ON
    HOLD. It only becomes payable once the session completes or the patient
    is marked a no-show (see schedule_earning_release), so no doctor is paid
    for a consultation that hasn't happened.
    Guards on is_paid so a mis-wired call site can't turn an unpaid
    appointment into an earning. Idempotent."""
    if not appointment.is_paid:
        return None
    existing = DoctorEarning.objects.filter(appointment=appointment).first()
    if existing:
        return existing

    if payment is None:
        payment = appointment.payments.filter(status=Payment.Status.PAID).order_by("-created_at").first()

    if payment is not None and payment.consultation_amount:
        # Use the figures saved at checkout, so the doctor's side matches the
        # patient's receipt even if rates changed since.
        gross = Decimal(payment.consultation_amount)
        platform_cut = Decimal(payment.platform_fee_amount) if payment.platform_fee_paid_by == "doctor" else Decimal("0.00")
        transfer_cut = Decimal(payment.transfer_fee_amount) if payment.transfer_fee_paid_by == "doctor" else Decimal("0.00")
        withholding = compute_fee_breakdown(gross)["withholding_tax"]
    else:
        breakdown = compute_fee_breakdown(appointment.consultation_fee)
        gross = breakdown["consultation_amount"]
        platform_cut = breakdown["platform_fee_amount"] if breakdown["platform_fee_paid_by"] == "doctor" else Decimal("0.00")
        transfer_cut = breakdown["transfer_fee_amount"] if breakdown["transfer_fee_paid_by"] == "doctor" else Decimal("0.00")
        withholding = breakdown["withholding_tax"]

    return DoctorEarning.objects.create(
        appointment=appointment,
        doctor=appointment.doctor,
        gross_amount=gross,
        platform_fee=platform_cut,
        transfer_fee=transfer_cut,
        withholding_tax=withholding,
        net_amount=gross - platform_cut - transfer_cut - withholding,
        currency=appointment.currency,
        status=DoctorEarning.Status.HELD,
    )


def schedule_earning_release(appointment):
    """Called when the session completes or the patient is marked a no-show:
    the earning becomes payable after the review window
    (EARNING_RELEASE_DELAY_HOURS), or straight away when that is 0."""
    earning = DoctorEarning.objects.filter(appointment=appointment, status=DoctorEarning.Status.HELD).first()
    if earning is None:
        return None
    if earning.release_after is None:
        # Set once, when the session ends; a rejected review doesn't restart it.
        earning.release_after = timezone.now() + earning_release_delay()
        earning.save(update_fields=["release_after"])
    release_due_earnings(appointment=appointment)
    earning.refresh_from_db()
    return earning


def release_earning_now(appointment):
    """Makes a held earning payable straight away (e.g. a forfeited fee the
    policy gives to the doctor)."""
    earning = DoctorEarning.objects.filter(appointment=appointment, status=DoctorEarning.Status.HELD).first()
    if earning is None:
        return None
    now = timezone.now()
    earning.status = DoctorEarning.Status.PENDING
    earning.release_after = now
    earning.released_at = now
    earning.save(update_fields=["status", "release_after", "released_at"])
    return earning


def hold_earning(appointment):
    """Pulls a not-yet-paid-out earning back on hold (e.g. while a refund is
    reviewed). Returns the earning, or None if it was already paid out."""
    earning = DoctorEarning.objects.filter(appointment=appointment).first()
    if earning is None or earning.status == DoctorEarning.Status.PAID:
        return None
    if earning.status == DoctorEarning.Status.PENDING:
        earning.status = DoctorEarning.Status.HELD
        earning.released_at = None
        earning.save(update_fields=["status", "released_at"])
    return earning


def void_earning(appointment):
    earning = DoctorEarning.objects.filter(appointment=appointment).first()
    if earning is None:
        return None
    if earning.status == DoctorEarning.Status.PAID:
        # Paid out before the refund: needs a manual deduction. The release
        # delay normally prevents this.
        logger.warning("Refund on appointment %s whose earning was already paid out.", appointment.id)
        return earning
    if earning.status != DoctorEarning.Status.VOID:
        earning.status = DoctorEarning.Status.VOID
        earning.save(update_fields=["status"])
    return earning


def release_due_earnings(appointment=None):
    """Makes HELD earnings payable once their release time has passed, the
    session outcome allows it, and no refund review is open on them."""
    now = timezone.now()
    due = DoctorEarning.objects.filter(
        status=DoctorEarning.Status.HELD,
        release_after__isnull=False,
        release_after__lte=now,
        appointment__status__in=EARNING_RELEASE_STATUSES,
    ).exclude(
        appointment__refund_request__status=RefundRequest.Status.PENDING,
    ).exclude(
        # An approved refund still going out — it'll be voided when it lands.
        Q(appointment__refund_request__status=RefundRequest.Status.APPROVED)
        & ~Q(appointment__refund_request__disbursement_status=RefundRequest.DisbursementStatus.NOT_APPLICABLE),
    )
    if appointment is not None:
        due = due.filter(appointment=appointment)
    count = 0
    for earning in due:
        earning.status = DoctorEarning.Status.PENDING
        earning.released_at = now
        earning.save(update_fields=["status", "released_at"])
        count += 1
    return count


def issue_receipt_number(payment):
    """Numbers and dates the receipt once, at payment. Re-opening the
    receipt later always shows the same number and date."""
    if payment.receipt_number:
        return payment.receipt_number
    issued = payment.paid_at or timezone.now()
    payment.receipt_issued_at = issued
    payment.receipt_number = f"INV-{timezone.localtime(issued).year}-{payment.id:05d}"
    payment.save(update_fields=["receipt_number", "receipt_issued_at", "updated_at"])
    return payment.receipt_number


def record_transaction(kind, amount, *, payment=None, refund=None, payout=None, original=None,
                       reference="", description="", currency="PHP", mode=None):
    """Adds one row to the append-only ledger."""
    if mode is None:
        mode = payment.mode if payment is not None else (refund.payment.mode if refund is not None else "live")
    return PaymentTransaction.objects.create(
        kind=kind,
        amount=Decimal(amount),
        currency=currency,
        mode=mode,
        payment=payment,
        refund=refund,
        payout=payout,
        original=original,
        reference=reference[:255],
        description=description[:255],
    )


def charge_transaction_for(payment):
    return PaymentTransaction.objects.filter(payment=payment, kind=PaymentTransaction.Kind.CHARGE).first()

from decimal import Decimal, ROUND_HALF_UP

from .constants import PLATFORM_FEE_PERCENT
from .models import DoctorEarning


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

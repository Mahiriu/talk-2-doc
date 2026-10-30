"""Splits a consultation fee into the lines shown at checkout and on
receipts: platform fee, transfer fee, tax and the patient's total, plus what
the doctor nets. Every rate is optional (None = not decided yet) and counts
as zero, so the lines exist now and fill in once the BIR values are set."""
from decimal import Decimal, ROUND_HALF_UP

from .policy import setting

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


def _money(value):
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def _percent_of(base, rate):
    if not rate:
        return ZERO
    return _money(Decimal(base) * Decimal(rate) / Decimal(100))


def _choice(name, allowed, default):
    value = (setting(name, default) or default).strip().lower()
    return value if value in allowed else default


def compute_fee_breakdown(consultation_fee):
    consultation = _money(consultation_fee or 0)

    platform_rate = setting("PLATFORM_FEE_RATE")
    transfer_rate = setting("TRANSFER_FEE_RATE")
    tax_rate = setting("TAX_RATE")
    withholding_rate = setting("WITHHOLDING_TAX_RATE")

    platform_paid_by = _choice("PLATFORM_FEE_PAID_BY", ("doctor", "patient"), "doctor")
    transfer_paid_by = _choice("TRANSFER_FEE_PAID_BY", ("platform", "doctor", "patient"), "platform")
    tax_base_kind = _choice("TAX_BASE", ("none", "platform_fee", "consultation", "subtotal"), "none")
    tax_pricing = _choice("TAX_PRICING", ("exclusive", "inclusive"), "exclusive")

    platform_fee = _percent_of(consultation, platform_rate)
    # The gateway charges its fee on everything the patient pays. When the
    # patient pays that fee too, the consultation is the base so the fee
    # doesn't depend on itself; otherwise it's set below, once the total is known.
    transfer_fee = _percent_of(consultation, transfer_rate) if transfer_paid_by == "patient" else ZERO

    patient_fees = ZERO
    if platform_paid_by == "patient":
        patient_fees += platform_fee
    if transfer_paid_by == "patient":
        patient_fees += transfer_fee

    tax_base_amount = {
        "none": ZERO,
        "platform_fee": platform_fee,
        "consultation": consultation,
        "subtotal": consultation + patient_fees,
    }[tax_base_kind]

    if not tax_rate or tax_base_kind == "none":
        tax_amount = ZERO
    elif tax_pricing == "inclusive":
        # Already inside the base: extract it rather than add it.
        tax_amount = _money(tax_base_amount * Decimal(tax_rate) / (Decimal(100) + Decimal(tax_rate)))
    else:
        tax_amount = _percent_of(tax_base_amount, tax_rate)

    total = consultation + patient_fees + (tax_amount if tax_pricing == "exclusive" else ZERO)
    if transfer_paid_by != "patient":
        transfer_fee = _percent_of(total, transfer_rate)

    doctor_deductions = ZERO
    if platform_paid_by == "doctor":
        doctor_deductions += platform_fee
    if transfer_paid_by == "doctor":
        doctor_deductions += transfer_fee
    withholding_tax = _percent_of(consultation - doctor_deductions, withholding_rate)

    return {
        "consultation_amount": consultation,
        "platform_fee_rate": platform_rate,
        "platform_fee_amount": platform_fee,
        "platform_fee_paid_by": platform_paid_by,
        "transfer_fee_rate": transfer_rate,
        "transfer_fee_amount": transfer_fee,
        "transfer_fee_paid_by": transfer_paid_by,
        "tax_rate": tax_rate,
        "tax_base": tax_base_kind,
        "tax_base_amount": tax_base_amount,
        "tax_amount": tax_amount,
        "tax_pricing": tax_pricing,
        "total_amount": total,
        # Not stored on the payment — the earning keeps the doctor's side.
        "doctor_deductions": doctor_deductions,
        "withholding_tax_rate": withholding_rate,
        "withholding_tax": withholding_tax,
        "doctor_net": consultation - doctor_deductions - withholding_tax,
        "rates_configured": any(r is not None for r in (platform_rate, transfer_rate, tax_rate)),
    }


def to_centavos(amount):
    return int((Decimal(amount) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))

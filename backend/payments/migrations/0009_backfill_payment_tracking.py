from decimal import Decimal

from django.db import migrations

SIMULATED_PREFIXES = ("mock_", "sim_", "test_")


def backfill(apps, schema_editor):
    """Brings rows made before fee snapshots, the payout hold and refund
    tracking in line with the new rules."""
    Payment = apps.get_model("payments", "Payment")
    DoctorEarning = apps.get_model("payments", "DoctorEarning")
    RefundRequest = apps.get_model("payments", "RefundRequest")
    PaymentTransaction = apps.get_model("payments", "PaymentTransaction")

    for payment in Payment.objects.all():
        simulated = payment.provider in ("simulation", "test", "mock") or any(
            (payment.checkout_session_id or "").startswith(p) for p in SIMULATED_PREFIXES
        )
        payment.mode = "simulation" if simulated else "live"
        pesos = (Decimal(payment.amount or 0) / Decimal(100)).quantize(Decimal("0.01"))
        payment.total_amount = pesos
        payment.consultation_amount = pesos
        payment.platform_fee_paid_by = payment.platform_fee_paid_by or "doctor"
        payment.transfer_fee_paid_by = payment.transfer_fee_paid_by or "platform"
        payment.tax_base = payment.tax_base or "none"
        payment.tax_pricing = payment.tax_pricing or "exclusive"
        if payment.paid_at and not payment.receipt_number:
            payment.receipt_issued_at = payment.paid_at
            payment.receipt_number = f"INV-{payment.paid_at.year}-{payment.id:05d}"
        payment.save()

        if payment.paid_at and not PaymentTransaction.objects.filter(payment=payment, kind="charge").exists():
            PaymentTransaction.objects.create(
                kind="charge", amount=pesos, currency=payment.currency, mode=payment.mode,
                payment=payment, reference=payment.checkout_session_id or "",
                description=f"Payment for appointment #{payment.appointment_id} (backfilled)",
                created_at=payment.paid_at,
            )

    # Payout hold: an earning is only payable once its session took place.
    DoctorEarning.objects.filter(status="pending").exclude(
        appointment__status__in=["completed", "patient_no_show"]
    ).update(status="held")
    for earning in DoctorEarning.objects.filter(status="pending").select_related("appointment"):
        earning.released_at = earning.appointment.updated_at
        earning.save(update_fields=["released_at"])

    for refund in RefundRequest.objects.select_related("payment"):
        if refund.status == "rejected":
            refund.disbursement_status = "not_applicable"
        elif refund.status == "approved" and refund.payment.status == "refunded":
            # Recorded as refunded before money tracking existed; how it was
            # sent isn't known.
            refund.disbursement_status = "refunded"
            refund.processed_at = refund.reviewed_at
            if refund.reviewed_at and not refund.refund_number:
                refund.refund_number = f"RF-{refund.reviewed_at.year}-{refund.id:05d}"
        else:
            refund.disbursement_status = "not_started"
        refund.save()

        if refund.disbursement_status == "refunded" and not PaymentTransaction.objects.filter(refund=refund).exists():
            charge = PaymentTransaction.objects.filter(payment=refund.payment, kind="charge").first()
            PaymentTransaction.objects.create(
                kind="refund", amount=refund.amount, currency=refund.currency, mode=refund.payment.mode,
                payment=refund.payment, refund=refund, original=charge,
                description=f"Refund for appointment #{refund.appointment_id} (backfilled)",
                created_at=refund.processed_at or refund.requested_at,
            )


class Migration(migrations.Migration):

    dependencies = [
        ("appointments", "0009_no_show_statuses_and_session_tracking"),
        ("payments", "0008_payment_fees_refund_tracking_ledger"),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]

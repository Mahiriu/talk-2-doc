from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from payments.models import DoctorEarning, Payment, Payout
from payments.policy import MODE_LIVE, payments_mode
from payments.refunds import refund_amount_for
from payments.services import apply_fee_snapshot, payment_total

CENT = Decimal("0.01")


class Command(BaseCommand):
    help = (
        "Re-applies the fee and tax settings in force now to past test/simulation "
        "payments, and to their doctor earnings, refunds and payouts, so older "
        "records match the current fees. Live payments are never touched. Only "
        "shows the changes unless --apply is given. The append-only transaction "
        "ledger keeps the amounts originally recorded."
    )

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Save the changes (default: preview only).")
        parser.add_argument(
            "--relabel-live-as-test", action="store_true",
            help="First mark payments labelled live as test payments. Payments made before the mode "
                 "was tracked were all labelled live; only allowed when this server uses a PayMongo "
                 "test key, so no real-money payment exists here.",
        )

    def handle(self, *args, apply=False, relabel_live_as_test=False, **options):
        if relabel_live_as_test and payments_mode() == MODE_LIVE:
            raise CommandError("This server takes real payments (live mode); refusing to relabel live payments.")

        payments = (
            Payment.objects.filter(
                status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING, Payment.Status.REFUNDED],
            )
            .exclude(mode="live")
            .select_related("appointment")
            .order_by("id")
        )
        # Payout id -> change in the net it paid. Adjusted by the change only:
        # older payouts can hold more than the earnings linked to them.
        payout_changes = {}

        with transaction.atomic():
            if relabel_live_as_test:
                relabelled = Payment.objects.filter(mode="live").update(mode="test")
                self.stdout.write(f"Relabelled {relabelled} payment(s) from live to test.")

            for payment in payments:
                appointment = payment.appointment
                consultation = Decimal(
                    payment.consultation_amount or appointment.consultation_fee or payment_total(payment)
                )
                before = payment_total(payment)
                breakdown = apply_fee_snapshot(payment, consultation)
                payment.save(update_fields=[
                    "consultation_amount", "platform_fee_rate", "platform_fee_amount", "platform_fee_paid_by",
                    "transfer_fee_rate", "transfer_fee_amount", "transfer_fee_paid_by",
                    "tax_rate", "tax_base", "tax_base_amount", "tax_amount", "tax_pricing", "total_amount",
                ])
                line = f"Payment #{payment.id} (appt #{appointment.id}, {payment.status}): {before:,.2f} -> {payment.total_amount:,.2f}"

                earning = DoctorEarning.objects.filter(appointment=appointment).first()
                if earning is not None:
                    old_net = Decimal(earning.net_amount)
                    platform_cut = breakdown["platform_fee_amount"] if breakdown["platform_fee_paid_by"] == "doctor" else Decimal("0.00")
                    transfer_cut = breakdown["transfer_fee_amount"] if breakdown["transfer_fee_paid_by"] == "doctor" else Decimal("0.00")
                    earning.gross_amount = breakdown["consultation_amount"]
                    earning.platform_fee = platform_cut
                    earning.transfer_fee = transfer_cut
                    earning.withholding_tax = breakdown["withholding_tax"]
                    earning.net_amount = earning.gross_amount - platform_cut - transfer_cut - earning.withholding_tax
                    earning.save(update_fields=["gross_amount", "platform_fee", "transfer_fee", "withholding_tax", "net_amount"])
                    line += f" | doctor net {earning.net_amount:,.2f}"
                    if earning.payout_id:
                        change = earning.net_amount - old_net
                        payout_changes[earning.payout_id] = payout_changes.get(earning.payout_id, Decimal("0.00")) + change

                for refund in payment.refund_requests.all():
                    refund.amount = refund_amount_for(payment)
                    refund.save(update_fields=["amount"])
                    line += f" | refund {refund.amount:,.2f}"

                self.stdout.write(line)

            for payout in Payout.objects.filter(id__in=[pid for pid, change in payout_changes.items() if change]):
                new_amount = (payout.amount + payout_changes[payout.id]).quantize(CENT)
                self.stdout.write(f"Payout #{payout.id}: {payout.amount:,.2f} -> {new_amount:,.2f}")
                payout.amount = new_amount
                payout.save(update_fields=["amount"])

            count = payments.count()
            if apply:
                self.stdout.write(self.style.SUCCESS(f"Updated {count} payment(s)."))
            else:
                transaction.set_rollback(True)
                self.stdout.write(self.style.WARNING(f"Preview only: {count} payment(s) would change. Run with --apply to save."))

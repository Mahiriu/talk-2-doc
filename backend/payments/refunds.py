"""The one place refunds are created, approved, sent and settled.

Every cancellation/no-show path calls open_refund() with a reason code. The
code decides whether policy refunds automatically (doctor's or system's
fault, or a patient cancelling inside their window) or waits for an admin
(emergencies, no-show appeals, session problems). Sending the money:

- simulation mode: nothing leaves the app; the refund completes instantly.
- test/live mode, QR Ph: PayMongo's QR Ph refunds API returns a claim link the
  patient opens (valid 3 days). The refund only counts as refunded once
  PayMongo reports it succeeded.
- any failure (PayMongo error, outside the 30-day window, payment made on a
  different rail): marked FAILED for an admin to send manually and record the
  reference. It is never reported as refunded when no money moved.
"""
import logging
from decimal import Decimal

import requests
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from appointments.models import Appointment, AppointmentStatusHistory
from notifications.models import Notification
from notifications.services import notify
from .models import Payment, PaymentTransaction, RefundRequest
from .paymongo import (
    create_refund,
    get_payment_id_from_checkout_session,
    get_payment_id_from_payment_intent,
    retrieve_refund,
)
from .policy import (
    MODE_SIMULATION,
    payments_mode,
    refund_claim_link_lifetime,
    refund_window,
    setting,
)
from .services import (
    charge_transaction_for,
    hold_earning,
    payment_total,
    record_transaction,
    release_earning_now,
    schedule_earning_release,
    void_earning,
)

logger = logging.getLogger(__name__)

Code = RefundRequest.ReasonCode
Disb = RefundRequest.DisbursementStatus

# Refunded without an admin: the patient isn't at fault, or cancelled inside
# their allowed window.
AUTOMATIC_REASON_CODES = {
    Code.PATIENT_CANCELLED,
    Code.PATIENT_CANCELLATION_APPROVED,
    Code.DOCTOR_CANCELLED,
    Code.DOCTOR_DECLINED,
    Code.BOOKING_EXPIRED,
    Code.DOCTOR_NO_SHOW,
    Code.DOCTOR_RESCHEDULE_DECLINED,
    Code.DOCTOR_RESCHEDULE_UNANSWERED,
    Code.LATE_PAYMENT,
}

# Appointment outcomes where no session took place.
_NO_SESSION_STATUSES = (
    Appointment.Status.CANCELLED,
    Appointment.Status.CANCELLATION_REQUESTED,
    Appointment.Status.CANCELED_REFUNDED,
    Appointment.Status.DOCTOR_NO_SHOW,
)

_OPEN_DISBURSEMENT = (Disb.PROCESSING, Disb.AWAITING_CLAIM)


def _paid_payment(appointment):
    return appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
    ).order_by("-created_at").first()


def refund_amount_for(payment):
    total = payment_total(payment)
    if setting("REFUND_TRANSFER_FEE_PAID_BY", "platform") == "patient":
        total -= Decimal(payment.transfer_fee_amount or 0)
    return max(total, Decimal("0.00"))


def money_label(amount, currency="PHP"):
    value = f"{Decimal(amount):,.2f}"
    return f"₱{value}" if currency == "PHP" else f"{currency} {value}"


def patient_refund_note(refund_request):
    """One sentence for the patient-facing notification of whatever
    cancelled their appointment."""
    if refund_request is None:
        return ""
    if refund_request.status == RefundRequest.Status.PENDING:
        return "A refund request has been sent to our team for review."
    if refund_request.disbursement_status == Disb.REFUNDED:
        return f"Your {money_label(refund_request.amount, refund_request.currency)} refund has been completed."
    if refund_request.disbursement_status == Disb.AWAITING_CLAIM:
        return "Your refund is ready — open Appointments to claim it."
    return "Your full refund is being processed."


def open_refund(appointment, *, reason, reason_code, cancelled_by="", automatic=None):
    """Creates the refund for a paid appointment and, when policy allows,
    approves and sends it immediately. Returns the RefundRequest, or None if
    nothing was paid. Idempotent: an appointment has at most one refund."""
    existing = getattr(appointment, "refund_request", None)
    if existing is not None:
        return existing

    payment = _paid_payment(appointment)
    if payment is None:
        return None

    if automatic is None:
        automatic = reason_code in AUTOMATIC_REASON_CODES
    now = timezone.now()

    with transaction.atomic():
        refund_request = RefundRequest.objects.create(
            appointment=appointment,
            payment=payment,
            patient=appointment.patient,
            doctor=appointment.doctor,
            amount=refund_amount_for(payment),
            currency=payment.currency or appointment.currency,
            reason=reason,
            cancelled_by=cancelled_by,
            reason_code=reason_code,
            is_automatic=automatic,
            status=RefundRequest.Status.APPROVED if automatic else RefundRequest.Status.PENDING,
            reviewed_at=now if automatic else None,
        )
        payment.status = Payment.Status.REFUND_PENDING
        payment.save(update_fields=["status", "updated_at"])
        # Nothing goes to the doctor while a refund is open on it.
        hold_earning(appointment)

    if automatic:
        process_refund(refund_request)
    else:
        _notify_staff_review_needed(refund_request)
    refund_request.refresh_from_db()
    return refund_request


def approve_refund(refund_request, staff_user, staff_notes=""):
    refund_request.status = RefundRequest.Status.APPROVED
    refund_request.staff_notes = (staff_notes or "").strip()
    refund_request.reviewed_by = staff_user
    refund_request.reviewed_at = timezone.now()
    refund_request.save(update_fields=["status", "staff_notes", "reviewed_by", "reviewed_at"])
    process_refund(refund_request)
    refund_request.refresh_from_db()
    return refund_request


def reject_refund(refund_request, staff_user, staff_notes):
    """Declines the refund. The patient's payment stands. The doctor's
    earning follows the session outcome: a completed session or patient
    no-show is released as normal; when no session took place, the
    FORFEITED_FEE_GOES_TO policy decides."""
    with transaction.atomic():
        refund_request.status = RefundRequest.Status.REJECTED
        refund_request.disbursement_status = Disb.NOT_APPLICABLE
        refund_request.staff_notes = (staff_notes or "").strip()
        refund_request.reviewed_by = staff_user
        refund_request.reviewed_at = timezone.now()
        refund_request.save(update_fields=[
            "status", "disbursement_status", "staff_notes", "reviewed_by", "reviewed_at",
        ])
        payment = refund_request.payment
        payment.status = Payment.Status.PAID
        payment.save(update_fields=["status", "updated_at"])

        appointment = refund_request.appointment
        if appointment.status not in _NO_SESSION_STATUSES:
            # Completed session or patient no-show: normal release rules.
            schedule_earning_release(appointment)
        elif setting("FORFEITED_FEE_GOES_TO", "platform") == "doctor":
            release_earning_now(appointment)
        else:
            void_earning(appointment)
    return refund_request


def process_refund(refund_request):
    """Sends an approved refund's money back. Safe to call again on a FAILED
    refund (admin "retry")."""
    if refund_request.status != RefundRequest.Status.APPROVED:
        return refund_request
    if refund_request.disbursement_status in (Disb.REFUNDED,) + _OPEN_DISBURSEMENT:
        return refund_request

    payment = refund_request.payment
    mode = payments_mode()

    if payment.mode == MODE_SIMULATION or mode == MODE_SIMULATION:
        if payment.mode != MODE_SIMULATION:
            return _mark_failed(refund_request, (
                f"This payment was made in {payment.mode} mode but the app is running in simulation "
                "mode, so it can't be refunded through PayMongo. Send it manually."
            ))
        refund_request.method = RefundRequest.Method.SIMULATION
        refund_request.attempts += 1
        refund_request.save(update_fields=["method", "attempts"])
        return complete_refund(refund_request, reference=f"SIM-RF-{refund_request.id}")

    if payment.mode != mode:
        return _mark_failed(refund_request, (
            f"This payment was made in {payment.mode} mode but the app is running in {mode} mode; "
            "PayMongo can't refund it from here. Send it manually."
        ))

    paid_at = payment.paid_at or payment.created_at
    if paid_at and timezone.now() - paid_at > refund_window():
        return _mark_failed(refund_request, (
            f"More than {refund_window().days} days since payment, outside PayMongo's refund window. "
            "Send it manually."
        ))

    paymongo_payment_id = _paymongo_payment_id(payment)
    if not paymongo_payment_id:
        return _mark_failed(refund_request, "Couldn't find this payment on PayMongo. Send it manually.")

    qrph = _is_qrph(payment)
    centavos = int((Decimal(refund_request.amount) * 100).quantize(Decimal("1")))
    try:
        data = create_refund(
            amount=centavos,
            payment_id=paymongo_payment_id,
            reason="requested_by_customer",
            notes=f"Refund for appointment #{refund_request.appointment_id}: {refund_request.get_reason_code_display() or refund_request.reason}",
            qrph=qrph,
        )
    except requests.RequestException as exc:
        logger.warning("PayMongo refund failed for refund request %s: %s", refund_request.id, exc)
        refund_request.attempts += 1
        refund_request.save(update_fields=["attempts"])
        return _mark_failed(refund_request, f"PayMongo refused the refund: {exc}")

    refund_request.attempts += 1
    refund_request.method = RefundRequest.Method.PAYMONGO_QRPH if qrph else RefundRequest.Method.PAYMONGO
    refund_request.gateway_refund_id = data.get("id", "") or ""
    refund_request.failure_reason = ""
    refund_request.last_synced_at = timezone.now()
    refund_request.save(update_fields=["attempts", "method", "gateway_refund_id", "failure_reason", "last_synced_at"])
    return _apply_gateway_state(refund_request, data)


def sync_refund(refund_request, force=False):
    """Asks PayMongo where an in-flight refund is. Throttled per refund."""
    if refund_request.disbursement_status not in _OPEN_DISBURSEMENT or not refund_request.gateway_refund_id:
        return refund_request
    now = timezone.now()
    interval = setting("REFUND_SYNC_INTERVAL_SECONDS", 60)
    if not force and refund_request.last_synced_at and (now - refund_request.last_synced_at).total_seconds() < interval:
        return refund_request

    refund_request.last_synced_at = now
    refund_request.save(update_fields=["last_synced_at"])
    try:
        data = retrieve_refund(
            refund_request.gateway_refund_id,
            qrph=refund_request.method == RefundRequest.Method.PAYMONGO_QRPH,
        )
    except requests.RequestException as exc:
        logger.warning("Couldn't check refund %s with PayMongo: %s", refund_request.id, exc)
        data = None

    if data:
        return _apply_gateway_state(refund_request, data)

    # No answer from PayMongo: a claim link past its lifetime is treated as
    # expired so it can be re-issued.
    if refund_request.claim_expires_at and now > refund_request.claim_expires_at:
        return _handle_gateway_failure(refund_request, "The refund claim link expired before it was claimed.")
    return refund_request


def sync_open_refunds():
    count = 0
    for refund_request in RefundRequest.objects.filter(
        status=RefundRequest.Status.APPROVED, disbursement_status__in=_OPEN_DISBURSEMENT,
    ).select_related("payment", "appointment"):
        sync_refund(refund_request)
        count += 1
    return count


def mark_refund_sent_manually(refund_request, staff_user, reference, notes=""):
    """An admin sent the money outside PayMongo and records its reference."""
    if refund_request.status != RefundRequest.Status.APPROVED:
        raise ValueError("Only an approved refund can be marked as sent.")
    if refund_request.disbursement_status == Disb.REFUNDED:
        raise ValueError("This refund is already completed.")
    refund_request.method = RefundRequest.Method.MANUAL
    refund_request.manual_reference = reference.strip()
    if notes:
        refund_request.staff_notes = "\n".join(filter(None, [refund_request.staff_notes, notes.strip()]))
    if refund_request.reviewed_by is None:
        refund_request.reviewed_by = staff_user
    refund_request.save(update_fields=["method", "manual_reference", "staff_notes", "reviewed_by"])
    return complete_refund(refund_request, reference=refund_request.manual_reference)


def complete_refund(refund_request, reference=""):
    """The money is back with the patient: settle every status together —
    refund, payment, appointment and the doctor's earning — and log it."""
    now = timezone.now()
    with transaction.atomic():
        refund_request = RefundRequest.objects.select_for_update().get(pk=refund_request.pk)
        if refund_request.disbursement_status == Disb.REFUNDED:
            return refund_request
        refund_request.disbursement_status = Disb.REFUNDED
        refund_request.processed_at = now
        refund_request.failure_reason = ""
        if not refund_request.refund_number:
            refund_request.refund_number = f"RF-{timezone.localtime(now).year}-{refund_request.id:05d}"
        refund_request.save(update_fields=["disbursement_status", "processed_at", "failure_reason", "refund_number"])

        payment = refund_request.payment
        payment.status = Payment.Status.REFUNDED
        payment.save(update_fields=["status", "updated_at"])

        appointment = refund_request.appointment
        void_earning(appointment)
        old_status = appointment.status
        appointment.is_paid = False
        if old_status in (Appointment.Status.CANCELLED, Appointment.Status.CANCELLATION_REQUESTED):
            appointment.status = Appointment.Status.CANCELED_REFUNDED
        appointment.save(update_fields=["is_paid", "status", "updated_at"])
        if appointment.status != old_status:
            AppointmentStatusHistory.objects.create(
                appointment=appointment,
                changed_by=refund_request.reviewed_by,
                old_status=old_status,
                new_status=appointment.status,
                reason=f"Refund completed: {refund_request.get_reason_code_display() or refund_request.reason}",
            )

        record_transaction(
            PaymentTransaction.Kind.REFUND,
            refund_request.amount,
            payment=payment,
            refund=refund_request,
            original=charge_transaction_for(payment),
            reference=reference or refund_request.gateway_refund_id,
            description=f"Refund {refund_request.refund_number} for appointment #{appointment.id}",
            currency=refund_request.currency,
        )

    _notify_refund_completed(refund_request)
    return refund_request


def _apply_gateway_state(refund_request, data):
    attrs = (data or {}).get("attributes", {}) or {}
    status = (attrs.get("status") or "").lower()
    link = attrs.get("transfer_link") or ""

    if status == "succeeded":
        return complete_refund(refund_request, reference=refund_request.gateway_refund_id)
    if status == "failed":
        return _handle_gateway_failure(refund_request, "PayMongo reported the refund failed (the claim link may have expired or been declined).")

    was_awaiting = refund_request.disbursement_status == Disb.AWAITING_CLAIM
    new_link = False
    if link:
        new_link = link != refund_request.claim_link
        refund_request.claim_link = link
        if new_link or not refund_request.claim_expires_at:
            refund_request.claim_expires_at = timezone.now() + refund_claim_link_lifetime()
        refund_request.disbursement_status = Disb.AWAITING_CLAIM
    else:
        refund_request.disbursement_status = Disb.PROCESSING
    refund_request.save(update_fields=["claim_link", "claim_expires_at", "disbursement_status"])

    if refund_request.disbursement_status == Disb.AWAITING_CLAIM and (not was_awaiting or new_link):
        _notify_claim_ready(refund_request)
    return refund_request


def _handle_gateway_failure(refund_request, message):
    """Re-issues the refund (a fresh claim link) up to REFUND_MAX_REISSUES
    times, then hands it to an admin."""
    reissues_used = max(refund_request.attempts - 1, 0)
    if reissues_used < setting("REFUND_MAX_REISSUES", 1):
        refund_request.disbursement_status = Disb.NOT_STARTED
        refund_request.claim_link = ""
        refund_request.claim_expires_at = None
        refund_request.failure_reason = message
        refund_request.save(update_fields=["disbursement_status", "claim_link", "claim_expires_at", "failure_reason"])
        return process_refund(refund_request)
    return _mark_failed(refund_request, message)


def _mark_failed(refund_request, message):
    refund_request.disbursement_status = Disb.FAILED
    refund_request.failure_reason = message
    # New problem, so it counts as unread again even if it was marked read.
    refund_request.staff_read_at = None
    refund_request.save(update_fields=["disbursement_status", "failure_reason", "staff_read_at"])
    for staff_user in User.objects.filter(role=User.Role.STAFF):
        notify(
            recipient=staff_user,
            notification_type=Notification.NotificationType.REFUND_REQUESTED,
            title="Refund needs a manual transfer",
            body=f"Refund #{refund_request.id} ({money_label(refund_request.amount, refund_request.currency)}) couldn't be sent automatically: {message}"[:500],
            link=f"/admin-refunds/{refund_request.id}",
            is_urgent=True,
        )
    return refund_request


def _paymongo_payment_id(payment):
    payment_id = None
    if payment.checkout_session_id:
        try:
            payment_id = get_payment_id_from_checkout_session(payment.checkout_session_id)
        except requests.RequestException as exc:
            logger.warning("Could not retrieve checkout session %s: %s", payment.checkout_session_id, exc)
    if not payment_id and payment.payment_intent_id:
        if payment.payment_intent_id.startswith("pay_"):
            payment_id = payment.payment_intent_id
        elif payment.payment_intent_id.startswith("pi_"):
            payment_id = get_payment_id_from_payment_intent(payment.payment_intent_id)
    return payment_id


def _is_qrph(payment):
    method = (payment.payment_method_used or "").lower()
    if method:
        return method == "qrph"
    # Not recorded: assume QR Ph when that is the only method checkout offers.
    return setting("PAYMONGO_PAYMENT_METHOD_TYPES", ["qrph"]) == ["qrph"]


def _notify_staff_review_needed(refund_request):
    appointment = refund_request.appointment
    for staff_user in User.objects.filter(role=User.Role.STAFF):
        notify(
            recipient=staff_user,
            notification_type=Notification.NotificationType.REFUND_REQUESTED,
            title=f"Refund review needed ({refund_request.get_reason_code_display() or 'Refund request'})"[:255],
            body=(
                f"Appointment #{appointment.id} with Dr. {appointment.doctor.user.get_full_name()}: "
                f"{money_label(refund_request.amount, refund_request.currency)} refund is waiting for review."
            ),
            link=f"/admin-refunds/{refund_request.id}",
            is_urgent=True,
        )


def _notify_claim_ready(refund_request):
    expires = timezone.localtime(refund_request.claim_expires_at).strftime("%B %d, %Y %I:%M %p") if refund_request.claim_expires_at else ""
    notify(
        recipient=refund_request.patient.user,
        notification_type=Notification.NotificationType.REFUND_APPROVED,
        title="Your refund is ready to claim",
        body=(
            f"Open Appointments and use \"Claim refund\" to choose where your "
            f"{money_label(refund_request.amount, refund_request.currency)} goes"
            + (f" before {expires}." if expires else ".")
        ),
        link="/appointments?tab=cancelled",
        related_appointment=refund_request.appointment,
        is_urgent=True,
    )


def _notify_refund_completed(refund_request):
    appointment = refund_request.appointment
    doctor_label = f"Dr. {appointment.doctor.user.get_full_name()}"
    amount = money_label(refund_request.amount, refund_request.currency)
    notify(
        recipient=refund_request.patient.user,
        notification_type=Notification.NotificationType.REFUND_APPROVED,
        title="Refund completed",
        body=f"Your {amount} refund for your consultation with {doctor_label} has been completed.",
        link="/appointments?tab=cancelled",
        related_appointment=appointment,
        is_urgent=True,
    )
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.REFUND_APPROVED,
        title="Consultation refunded",
        body=f"The {amount} payment from {appointment.patient.user.get_full_name()} was refunded and won't be paid out.",
        link="/doctor-dashboard",
    )

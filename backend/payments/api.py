import json
import logging
from ninja import Router
from ninja.errors import HttpError
from ninja.pagination import paginate, PageNumberPagination
from core.auth import JWTAuth
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from django.db import transaction
from django.db.models import Sum, Count, Q
from datetime import timedelta
from decimal import Decimal

from accounts.models import Doctor
from appointments.models import Appointment, AppointmentStatusHistory
from appointments.booking_holds import apply_booking_intake
from appointments.queue import after_paid, enqueue_paid
from doctors.models import ConsultationRate
from notifications.models import Notification
from notifications.services import notify
from .constants import UNPAID_TTL_MINUTES
from .fees import compute_fee_breakdown, to_centavos
from .models import Payment, DoctorPayoutDetail, DoctorEarning, Payout, PaymentTransaction, RefundRequest
from .paymongo import (
    create_checkout_session,
    payment_method_from_session,
    retrieve_checkout_session,
    verify_webhook_signature,
)
from .policy import MODE_SIMULATION, payments_mode
from .refunds import (
    approve_refund,
    mark_refund_sent_manually,
    money_label,
    open_refund,
    process_refund,
    reject_refund,
    sync_refund,
)
from .services import apply_fee_snapshot, issue_receipt_number, payment_total, record_earning, record_transaction
from .invoice_service import build_invoice_data, generate_invoice_pdf, send_invoice_email, send_payout_email
from core.encryption import encrypt_value, decrypt_value
from core.models import ActivityLog
from core.services import log_activity
from .schemas import (
    InvoiceOutSchema,
    CheckoutOutSchema, PaymentStatusOutSchema, PaymentsConfigOutSchema, FeeQuoteOutSchema, SimulatePaymentInSchema,
    PayoutMethodsInSchema, PayoutMethodSchema, DoctorPaymentMethodOutSchema,
    EarningOutSchema, DoctorRefundOutSchema, EarningsSummaryOutSchema, StaffDoctorEarningsSchema,
    OwedDoctorSchema, PayoutCreateSchema, PayoutOutSchema,
    RefundRequestOutSchema, RefundReviewInSchema, RefundMarkSentInSchema,
    TransactionFeeLogOutSchema, TransactionFeeSummaryOutSchema,
)

"""
API Endpoints

GET     /config                                 public      Payment mode (test/simulation/live) for the test banner
GET     /fee-quote?consultation_rate_id=        patient     Fee/tax lines a booking would be charged
POST    /appointments/{id}/checkout             patient     Start (or resume) paying for an appointment
POST    /{payment_id}/simulate                  patient     Simulation mode only: finish a fake checkout
GET	    /payout-details	                        doctor	    View own payout methods
PUT	    /payout-details	                        doctor	    Set/update own payout methods
GET	    /doctors/{id}/payment-methods           patient     Which methods this doctor accepts
GET	    /earnings	                            doctor	    View own earnings
GET	    /earnings/summary                      doctor      View own earnings totals
GET	    /payouts/owed	                        staff	    Who's owed what (released earnings only)
GET	    /payouts/overall                       staff       Overall earnings of every verified doctor
GET	    /doctors/{id}/earnings-summary          staff       One doctor's earnings totals
GET	    /doctors/{id}/earnings                 staff       One doctor's individual earnings
POST	/payouts	                            staff	    Record a payout to a doctor
GET	    /payouts	                            staff	    Payout history
GET	    /refunds	                            staff	    List refund requests (?status=, ?disbursement_status=)
GET	    /refunds/pending-count                  staff	    Count of unread refunds needing staff action
POST    /refunds/mark-all-read                  staff       Mark every refund needing staff action as read
GET	    /refunds/{id}	                        staff	    View one refund request
POST    /refunds/{id}/mark-read                 staff       Mark one refund as read
PATCH	/refunds/{id}/review	                staff	    Approve/reject a refund request
POST    /refunds/{id}/retry                     staff       Try sending a failed refund through PayMongo again
POST    /refunds/{id}/sync                      staff       Check an in-flight refund with PayMongo now
POST    /refunds/{id}/mark-sent                 staff       Record a refund sent manually (with its reference)
"""

logger = logging.getLogger(__name__)

router = Router(auth=JWTAuth())

@router.post("/appointments/{appointment_id}/checkout", response=CheckoutOutSchema)
def start_checkout(request, appointment_id: int):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can pay for appointments")
    
    appointment = Appointment.objects.filter(
        id=appointment_id, patient__user=request.user
    ).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    
    if appointment.is_paid:
        raise HttpError(400, "This appointment is already paid")
    if appointment.status == Appointment.Status.CANCELLED:
        raise HttpError(400, "This appointment was cancelled")
    if appointment.status == Appointment.Status.PENDING_CONFIRMATION:
        raise HttpError(400, "Your doctor hasn't accepted this request yet. You can pay once they do.")
    # A booking request is paid for once the doctor accepts it; a "Consult
    # now" visit (pending_payment) is paid for to join the queue.
    if appointment.status not in (Appointment.Status.AWAITING_PAYMENT, Appointment.Status.PENDING_PAYMENT):
        raise HttpError(400, "This appointment can't be paid for")
    if appointment.status == Appointment.Status.AWAITING_PAYMENT and (
        appointment.payment_due_at and timezone.now() >= appointment.payment_due_at
    ):
        raise HttpError(400, "The time to pay for this booking has passed, so it's being cancelled.")
    if not appointment.consultation_fee:
        raise HttpError(400, "This appointment has no fee to pay")

    mode = payments_mode()
    recent_cutoff = timezone.now() - timedelta(minutes=UNPAID_TTL_MINUTES)
    payment = (
        appointment.payments.filter(status=Payment.Status.PENDING, created_at__gte=recent_cutoff, mode=mode)
        .exclude(checkout_url="")
        .order_by("-created_at")
        .first()
    )
    if payment:
        return {"checkout_url": payment.checkout_url, "payment_id": payment.id}

    # An accepted booking can be paid for over several hours, so an earlier
    # checkout may still be open: close it before starting another, so the
    # patient can never pay twice.
    if mode != MODE_SIMULATION and _close_open_checkouts(appointment) == "paid":
        raise HttpError(400, "This appointment is already paid")

    doctor_label = f"Dr. {appointment.doctor.user.first_name} {appointment.doctor.user.last_name}".strip()
    patient_user = appointment.patient.user

    payment = Payment(
        appointment=appointment,
        currency=appointment.currency,
        status=Payment.Status.PENDING,
        mode=mode,
        provider="simulation" if mode == MODE_SIMULATION else "paymongo",
    )
    breakdown = apply_fee_snapshot(payment, appointment.consultation_fee)
    amount_centavos = to_centavos(breakdown["total_amount"])
    payment.amount = amount_centavos
    payment.save()

    if mode == MODE_SIMULATION:
        # No PayMongo: send the patient to the app's own fake checkout page.
        payment.checkout_session_id = f"sim_cs_{payment.id}"
        payment.checkout_url = (
            f"{settings.FRONTEND_URL}/payment/simulate?appointment={appointment_id}&payment={payment.id}"
        )
        payment.save(update_fields=["checkout_session_id", "checkout_url", "updated_at"])
        return {"checkout_url": payment.checkout_url, "payment_id": payment.id}

    try:
        session = create_checkout_session(
            amount=amount_centavos,
            currency=appointment.currency,
            name=f"Consultation with {doctor_label}",
            description=f"Appointment #{appointment_id} on {appointment.schedule_date}",
            reference_number=f"appt-{appointment_id}-pay-{payment.id}",
            success_url=f"{settings.FRONTEND_URL}/payment/success?appointment={appointment_id}",
            cancel_url=f"{settings.FRONTEND_URL}/payment/cancel?appointment={appointment_id}",
            # Prefilled when the patient has a phone number on file. Without
            # one, no billing is sent and PayMongo's checkout page asks for
            # the details itself (e-wallets need a phone number).
            billing=(
                {
                    "name": f"{patient_user.first_name} {patient_user.last_name}".strip(),
                    "phone": patient_user.phone.strip(),
                }
                if (patient_user.phone or "").strip()
                else None
            ),

        )
    except Exception:
        payment.status = Payment.Status.FAILED
        payment.save(update_fields=["status", "updated_at"])
        raise HttpError(502, "Could not reach the payment provider. Please try again.")
    
    attrs = session.get("attributes", {})
    payment.checkout_session_id = session.get("id", "")
    payment.checkout_url = attrs.get("checkout_url", "")
    intent = attrs.get("payment_intent") or {}
    payment.payment_intent_id = intent.get("id","") if isinstance(intent, dict) else ""
    payment.save(update_fields=["checkout_session_id", "checkout_url", "payment_intent_id", "updated_at"])

    return {"checkout_url": payment.checkout_url, "payment_id": payment.id}

def _close_open_checkouts(appointment):
    """Closes this appointment's unfinished PayMongo checkouts. Returns "paid"
    if one turned out to be paid (it's recorded as paid here), else "closed"."""
    from appointments.booking_holds import _close_checkout

    pending = appointment.payments.filter(status=Payment.Status.PENDING).exclude(checkout_session_id="")
    for payment in pending.exclude(mode=MODE_SIMULATION):
        outcome = _close_checkout(payment)
        if outcome == "paid":
            _mark_paid(payment)
            return "paid"
        if outcome == "closed":
            payment.status = Payment.Status.FAILED
            payment.save(update_fields=["status", "updated_at"])
        else:
            raise HttpError(502, "Could not reach the payment provider. Please try again.")
    return "closed"


@router.get("/appointments/{appointment_id}/status", response=PaymentStatusOutSchema)
def payment_status(request, appointment_id: int):
    appointment = Appointment.objects.filter(
        id=appointment_id, patient__user=request.user
    ).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if not appointment.is_paid and payments_mode() != MODE_SIMULATION:
        _sync_from_paymongo(appointment)

    return {
        "appointment_id": appointment_id,
        "is_paid": appointment.is_paid,
        "status": appointment.status,
        "kind": appointment.kind,
    }



def _invoice_payment(appointment):
    """The payment a receipt is for. A refund doesn't remove the receipt —
    it stays available, with the refund shown on it."""
    payment = appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING, Payment.Status.REFUNDED]
    ).exclude(paid_at__isnull=True).order_by("-paid_at", "-id").first()
    if not payment:
        raise HttpError(400, "Invoice is not available for unpaid appointments")
    return payment


@router.get("/appointments/{appointment_id}/invoice", response=InvoiceOutSchema)
def get_invoice(request, appointment_id: int):
    appointment = Appointment.objects.filter(id=appointment_id).select_related("doctor__user", "patient__user").first()
    if not appointment:
        raise HttpError(404, "Appointment not found")
        
    if request.user.role == "patient" and appointment.patient.user != request.user:
        raise HttpError(403, "Forbidden")
    elif request.user.role == "doctor" and appointment.doctor.user != request.user:
        raise HttpError(403, "Forbidden")
        
    payment = _invoice_payment(appointment)
        
    return build_invoice_data(appointment, payment)


@router.get("/appointments/{appointment_id}/invoice/pdf")
def download_invoice_pdf(request, appointment_id: int):
    appointment = Appointment.objects.filter(id=appointment_id).select_related("doctor__user", "patient__user").first()
    if not appointment:
        raise HttpError(404, "Appointment not found")
        
    if request.user.role == "patient" and appointment.patient.user != request.user:
        raise HttpError(403, "Forbidden")
    elif request.user.role == "doctor" and appointment.doctor.user != request.user:
        raise HttpError(403, "Forbidden")
        
    payment = _invoice_payment(appointment)
        
    invoice_data = build_invoice_data(appointment, payment)
    pdf_bytes = generate_invoice_pdf(invoice_data)

    response = HttpResponse(pdf_bytes, content_type="application/pdf")
    response["Content-Disposition"] = f'attachment; filename="{invoice_data["invoice_no"]}.pdf"'
    return response


@router.post("/appointments/{appointment_id}/invoice/send-email")
def resend_invoice_email(request, appointment_id: int):
    appointment = Appointment.objects.filter(id=appointment_id).select_related("doctor__user", "patient__user").first()
    if not appointment:
        raise HttpError(404, "Appointment not found")
        
    if request.user.role == "patient" and appointment.patient.user != request.user:
        raise HttpError(403, "Forbidden")
    elif request.user.role == "doctor" and appointment.doctor.user != request.user:
        raise HttpError(403, "Forbidden")
        
    payment = _invoice_payment(appointment)
        
    sent = send_invoice_email(appointment, payment)
    if not sent:
        raise HttpError(500, "Failed to send invoice email")
    return {"success": True, "message": "Invoice email sent successfully"}


def _sync_from_paymongo(appointment):
    """Best-effort fallback for when PayMongo's webhook can't reach us (e.g.
    a local dev server with no public URL registered as the webhook
    endpoint): ask PayMongo directly whether the pending checkout session
    was paid, and mark it paid here if so. The webhook remains the primary,
    faster path when it is reachable."""
    payment = appointment.payments.filter(
        status=Payment.Status.PENDING, mode=payments_mode()
    ).order_by("-created_at").first()
    if payment is None or not payment.checkout_session_id:
        return
    try:
        session = retrieve_checkout_session(payment.checkout_session_id)
    except Exception:
        return
    session_payments = session.get("attributes", {}).get("payments") or []
    if any(p.get("attributes", {}).get("status") == "paid" for p in session_payments):
        _mark_paid(payment, method_used=payment_method_from_session(session))
        appointment.refresh_from_db()

@router.post("/webhook", auth=None)
def paymongo_webhook(request):
    signature = request.headers.get("Paymongo-Signature","")
    if not verify_webhook_signature(request.body, signature):
        raise HttpError(400, "Invalid signature")

    event = json.loads(request.body.decode())
    attributes = event.get("data", {}).get("attributes", {})
    event_type = attributes.get("type", "")

    if event_type not in ("checkout_session.payment.paid", "payment.paid"):
        return {"received": True}
    
    resource = attributes.get("data", {})
    session_id = resource.get("id", "")
    payment = Payment.objects.filter(checkout_session_id=session_id).first()
    if payment is None:
        return {"received": True}
    
    _mark_paid(payment, method_used=payment_method_from_session(resource))
    return {"received": True}


@router.post("/{payment_id}/simulate", response=PaymentStatusOutSchema)
def simulate_payment(request, payment_id: int, data: SimulatePaymentInSchema):
    """Simulation mode's stand-in for PayMongo's hosted checkout: the fake
    checkout page posts here with the outcome the tester picked."""
    if payments_mode() != MODE_SIMULATION:
        raise HttpError(400, "Simulated payments are only available in simulation mode")
    payment = Payment.objects.filter(
        id=payment_id, appointment__patient__user=request.user, mode=MODE_SIMULATION
    ).select_related("appointment").first()
    if payment is None:
        raise HttpError(404, "Payment not found")
    if data.outcome == "paid":
        _mark_paid(payment, method_used="simulation")
    elif data.outcome == "failed":
        if payment.status == Payment.Status.PENDING:
            payment.status = Payment.Status.FAILED
            payment.save(update_fields=["status", "updated_at"])
    else:
        raise HttpError(400, "outcome must be 'paid' or 'failed'")
    appointment = payment.appointment
    appointment.refresh_from_db()
    return {"appointment_id": appointment.id, "is_paid": appointment.is_paid, "status": appointment.status}


def _mark_paid(payment, method_used=""):
    with transaction.atomic():
        payment = Payment.objects.select_for_update().get(pk=payment.pk)
        if payment.status in (
            Payment.Status.PAID,
            Payment.Status.REFUND_PENDING,
            Payment.Status.REFUNDED,
        ):
            return payment.status == Payment.Status.PAID

        appointment = payment.appointment
        is_late = appointment.status == Appointment.Status.CANCELLED
        # Paying for a request the doctor accepted confirms it.
        confirms_booking = appointment.status == Appointment.Status.AWAITING_PAYMENT
        completes_booking = appointment.status == Appointment.Status.PENDING_PAYMENT or confirms_booking

        payment.status = Payment.Status.REFUND_PENDING if is_late else Payment.Status.PAID
        payment.paid_at = timezone.now()
        if method_used:
            payment.payment_method_used = method_used[:30]
        if not payment.total_amount:
            # Checkout started before fee snapshots existed.
            payment.total_amount = Decimal(payment.amount or 0) / Decimal(100)
            payment.consultation_amount = payment.total_amount
        payment.save()
        issue_receipt_number(payment)
        record_transaction(
            PaymentTransaction.Kind.CHARGE,
            payment_total(payment),
            payment=payment,
            reference=payment.checkout_session_id,
            description=f"Payment for appointment #{appointment.id}",
            currency=payment.currency,
        )

        joins_queue = completes_booking and appointment.kind == Appointment.Kind.ON_DEMAND
        if not is_late:
            old_status = appointment.status
            appointment.is_paid = True
            appointment.paid_at = timezone.now()
            if confirms_booking:
                appointment.status = Appointment.Status.CONFIRMED
            elif appointment.status == Appointment.Status.PENDING_PAYMENT and not joins_queue:
                appointment.status = Appointment.Status.PENDING_CONFIRMATION
            appointment.save()
            record_earning(appointment, payment)
            if joins_queue:
                # A "Consult now" visit goes into the doctor's queue instead
                # of waiting for them to confirm a time (appointments/queue.py).
                enqueue_paid(appointment)
            elif old_status != appointment.status:
                AppointmentStatusHistory.objects.create(
                    appointment=appointment,
                    changed_by=None,
                    old_status=old_status,
                    new_status=appointment.status,
                    reason=(
                        "Payment received - appointment confirmed"
                        if confirms_booking
                        else "Payment received - pending doctor confirmation"
                    ),
                )

    if is_late:
        # The slot was already released, so the money goes straight back.
        refund_request = open_refund(
            appointment,
            reason="Payment arrived after the booking had expired",
            reason_code=RefundRequest.ReasonCode.LATE_PAYMENT,
            cancelled_by=RefundRequest.CancelledBy.SYSTEM,
        )
        _notify_late_payment(appointment, refund_request)
        return False

    if completes_booking and not joins_queue:
        # The booking is complete only now: save the details from the
        # booking form and log it (appointments/booking_holds.py). A queue
        # visit does this in after_paid, once it's sure to stay in line.
        try:
            apply_booking_intake(appointment)
        except Exception:
            logger.exception("Couldn't apply booking details for appointment %s", appointment.id)

    if joins_queue:
        after_paid(appointment)
    elif confirms_booking:
        _notify_booking_paid(appointment)
    else:
        _notify_payment_confirmed(appointment)

    try:
        send_invoice_email(appointment, payment)
    except Exception as exc:
        logger.exception("Failed to send invoice email for appointment %s: %s", appointment.id, exc)

    return True


def _fee_label(appointment):
    if appointment.currency == "PHP":
        return f"₱{appointment.consultation_fee}"
    return f"{appointment.currency} {appointment.consultation_fee}"

def _notify_payment_confirmed(appointment):
    patient = appointment.patient.user
    patient_name = f"{patient.first_name} {patient.last_name}".strip()
    fee_label = _fee_label(appointment)

    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="New Appointment Awaiting Confirmation",
        body=f"{patient_name} booked and paid for a consultation on {appointment.schedule_date}. Please review and confirm.",
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payment received",
        body=f"Payment of {fee_label} received from {patient_name} for consultation.",
        link="/appointments",
        related_appointment=appointment,
    )

    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payment received",
        body=f"Your payment was received. Your appointment on {appointment.schedule_date} is pending doctor confirmation.",
        link="/appointments",
        related_appointment=appointment,
    )
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Proof of Payment Sent to Email",
        body=f"Your proof of payment has been sent to your registered email ({patient.email}).",
        link="",
    )


def _notify_booking_paid(appointment):
    """The patient paid for a request the doctor had accepted: it's confirmed."""
    patient = appointment.patient.user
    when = f"{appointment.schedule_date} at {appointment.schedule_time.strftime('%I:%M %p').lstrip('0')}"
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Appointment paid and confirmed",
        body=f"{patient.get_full_name()} paid {_fee_label(appointment)} for the consultation on {when}. It's confirmed.",
        link="/appointments",
        related_appointment=appointment,
    )
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
        title="Appointment confirmed",
        body=f"Your payment was received. Your appointment on {when} is confirmed.",
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Proof of Payment Sent to Email",
        body=f"Your proof of payment has been sent to your registered email ({patient.email}).",
        link="",
    )


def _notify_late_payment(appointment, refund_request=None):
    from .refunds import patient_refund_note
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payment arrived late — refund on the way",
        body=(
            f"Your booking on {appointment.schedule_date} was already cancelled when your "
            f"payment of {_fee_label(appointment)} arrived, so the slot was released. "
            f"{patient_refund_note(refund_request) or 'You will be refunded in full.'}"
        ),
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )

def _require_role(request, role):
    if request.user.role != role:
        raise HttpError(403, f"Only {role}s can do this")


@router.get("/config", response=PaymentsConfigOutSchema, auth=None)
def payments_config(request):
    """Lets the frontend show a "test mode" banner and the fee lines."""
    breakdown = compute_fee_breakdown(0)
    return {
        "mode": payments_mode(),
        "is_test": payments_mode() != "live",
        "rates_configured": breakdown["rates_configured"],
    }


@router.get("/fee-quote", response=FeeQuoteOutSchema)
def fee_quote(request, consultation_rate_id: int = None, amount: Decimal = None):
    """The fee/tax lines a booking would be charged right now, for the
    checkout summary. Pass the consultation rate being booked (or a raw
    amount)."""
    currency = "PHP"
    if consultation_rate_id is not None:
        rate = ConsultationRate.objects.filter(id=consultation_rate_id).first()
        if rate is None:
            raise HttpError(404, "Consultation rate not found")
        amount = rate.rate_amount
        currency = rate.currency
    if amount is None:
        raise HttpError(400, "Pass consultation_rate_id or amount")
    return {**compute_fee_breakdown(amount), "currency": currency}

# for doctor (managing of own payout methods) — always returns all 3 methods
# (GCash/Maya/Bank), merging in the doctor's saved rows so the frontend can
# render a fixed set of toggles instead of a variable-length list.
def _all_methods_for(doctor):
    saved = {d.method: d for d in doctor.payout_details.all()}
    out = []
    for value, label in DoctorPayoutDetail.Method.choices:
        detail = saved.get(value)
        out.append({
            "method": value,
            "label": label,
            "is_enabled": detail.is_enabled if detail else False,
            "account_name": detail.account_name if detail else "",
            "account_number": decrypt_value(detail.account_number) if detail else "",
            "bank_name": detail.bank_name if detail else "",
        })
    return out

@router.get("/transaction-fee-logs", response=TransactionFeeSummaryOutSchema)
def list_transaction_fee_logs(request):
    _require_role(request, "staff")
    payments = (
        Payment.objects.filter(status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING, Payment.Status.REFUNDED])
        .select_related(
            "appointment__patient__user", "appointment__doctor__user",
            "appointment__earning", "appointment__refund_request",
        )
        .order_by("-paid_at", "-created_at")
    )

    cent = Decimal("0.01")
    logs = []
    totals = {key: Decimal("0.00") for key in (
        "gross", "transfer", "platform", "tax", "withholding", "doctor_net", "talk2doc_net",
    )}

    for p in payments:
        appt = p.appointment
        patient_user = getattr(appt.patient, "user", None) if appt and appt.patient else None
        patient_name = patient_user.get_full_name() if patient_user else "Patient"

        doctor_user = getattr(appt.doctor, "user", None) if appt and appt.doctor else None
        doctor_name = doctor_user.get_full_name() if doctor_user else "Doctor"

        amount_pesos = payment_total(p).quantize(cent)
        # Fees and tax saved on the payment at checkout.
        transfer_fee = Decimal(p.transfer_fee_amount or 0).quantize(cent)
        platform_fee = Decimal(p.platform_fee_amount or 0).quantize(cent)
        tax_amount = Decimal(p.tax_amount or 0).quantize(cent)
        consultation = Decimal(p.consultation_amount or amount_pesos).quantize(cent)

        # Where the money went: the doctor's net and the withholding tax come
        # from their earning (voided = the doctor gets nothing), the VAT goes
        # to the BIR and the transfer fee to the gateway; Talk2Doc keeps the rest.
        earning = getattr(appt, "earning", None) if appt else None
        refunded_amount = Decimal("0.00")
        if p.status == Payment.Status.REFUNDED:
            refund = getattr(appt, "refund_request", None) if appt else None
            refunded_amount = Decimal(refund.amount if refund and refund.amount is not None else amount_pesos)
            withholding = doctor_net = Decimal("0.00")
            tax_amount = Decimal("0.00")  # reversed with the refund
        elif earning is not None and earning.status == DoctorEarning.Status.VOID:
            withholding = doctor_net = Decimal("0.00")
        elif earning is not None:
            withholding = Decimal(earning.withholding_tax)
            doctor_net = Decimal(earning.net_amount)
        else:
            withholding = Decimal("0.00")
            doctor_net = consultation
        talk2doc_net = amount_pesos - refunded_amount - doctor_net - withholding - tax_amount - transfer_fee

        # The gateway keeps its fee even on a refund, so it always counts.
        totals["transfer"] += transfer_fee
        totals["talk2doc_net"] += talk2doc_net
        if p.status != Payment.Status.REFUNDED:
            totals["gross"] += amount_pesos
            totals["platform"] += platform_fee
            totals["tax"] += tax_amount
            totals["withholding"] += withholding
            totals["doctor_net"] += doctor_net

        method_raw = (p.payment_method_used or p.provider or "").lower()
        if method_raw == "qrph" or method_raw == "paymongo":
            payment_method = "PayMongo (QR Ph)"
        elif method_raw == "gcash":
            payment_method = "GCash"
        elif method_raw in ("maya", "paymaya"):
            payment_method = "Maya"
        elif method_raw in ("simulation", "mock", "test"):
            payment_method = "Simulation (Test)"
        else:
            payment_method = "PayMongo (QR Ph / E-Wallet)"

        logs.append({
            "id": p.id,
            "appointment_id": appt.id if appt else 0,
            "patient_name": patient_name,
            "doctor_name": doctor_name,
            "amount": amount_pesos,
            "fee_percent": float(p.transfer_fee_rate) if p.transfer_fee_rate is not None else None,
            "transfer_fee": transfer_fee,
            "platform_fee": platform_fee,
            "tax_amount": tax_amount,
            "consultation_amount": consultation,
            "withholding_tax": withholding,
            "doctor_net": doctor_net,
            "refunded_amount": refunded_amount,
            "talk2doc_net": talk2doc_net,
            "mode": p.mode,
            "payment_method": payment_method,
            "status": p.status,
            "paid_at": p.paid_at or p.created_at,
            "created_at": p.created_at,
            "currency": p.currency or "PHP",
        })

    return {
        "total_gross_volume": totals["gross"],
        "total_transfer_fees": totals["transfer"],
        "total_platform_fees": totals["platform"],
        "total_tax": totals["tax"],
        "total_withholding": totals["withholding"],
        "total_doctor_net": totals["doctor_net"],
        "total_talk2doc_net": totals["talk2doc_net"],
        "transaction_count": len([l for l in logs if l["status"] != Payment.Status.REFUNDED]),
        "currency": "PHP",
        "logs": logs,
    }

@router.get("/payout-details", response=list[PayoutMethodSchema])
def get_payout_details(request):
    _require_role(request, "doctor")
    return _all_methods_for(request.user.doctor_profile)

@router.put("/payout-details", response=list[PayoutMethodSchema])
def set_payout_details(request, data: PayoutMethodsInSchema):
    _require_role(request, "doctor")
    doctor = request.user.doctor_profile
    valid_methods = {value for value, _ in DoctorPayoutDetail.Method.choices}

    for entry in data.methods:
        if entry.method not in valid_methods:
            raise HttpError(400, f"Unknown payment method '{entry.method}'")
        if entry.is_enabled:
            if not (entry.account_name or "").strip() or not (entry.account_number or "").strip():
                raise HttpError(400, f"Account name and number are required to enable {entry.method}")
            if entry.method == DoctorPayoutDetail.Method.BANK and not (entry.bank_name or "").strip():
                raise HttpError(400, "Bank name is required to enable Bank Transfer")

    with transaction.atomic():
        for entry in data.methods:
            DoctorPayoutDetail.objects.update_or_create(
                doctor=doctor,
                method=entry.method,
                defaults={
                    "is_enabled": entry.is_enabled,
                    "account_name": entry.account_name or "",
                    "account_number": encrypt_value(entry.account_number) if entry.account_number else "",
                    "bank_name": entry.bank_name or "",
                },
            )
    return _all_methods_for(doctor)

# for patients and staff — gates PatientBooking's payment-channel step. Only exposes
# which methods are enabled, never the doctor's account details.
@router.get("/doctors/{doctor_id}/payment-methods", response=list[DoctorPaymentMethodOutSchema])
def doctor_payment_methods(request, doctor_id: int):
    if request.user.role not in ("patient", "staff"):
        raise HttpError(403, "Only patients and staff can do this")
    doctor = Doctor.objects.filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return [
        {"method": m["method"], "label": m["label"], "is_enabled": m["is_enabled"]}
        for m in _all_methods_for(doctor)
    ]

# for staff — view a doctor's configured payout details from their Settings
@router.get("/doctors/{doctor_id}/payout-details", response=list[PayoutMethodSchema])
def doctor_payout_details(request, doctor_id: int):
    _require_role(request, "staff")
    doctor = Doctor.objects.filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return _all_methods_for(doctor)

# for doctors (viewing of earnings)
@router.get("/earnings", response=list[EarningOutSchema])
def my_earnings(request):
    _require_role(request, "doctor")
    return DoctorEarning.objects.filter(doctor=request.user.doctor_profile).select_related("appointment__refund_request")

def _earnings_summary_for(doctor):
    """Net amounts (what the doctor is actually owed after any deductions),
    split by where each earning is: on hold (session not done yet, or still in
    its review window), available for payout, or paid out."""
    rows = DoctorEarning.objects.filter(doctor=doctor).exclude(status=DoctorEarning.Status.VOID)
    totals = rows.aggregate(
        held=Sum("net_amount", filter=Q(status=DoctorEarning.Status.HELD)),
        pending=Sum("net_amount", filter=Q(status=DoctorEarning.Status.PENDING)),
        paid=Sum("net_amount", filter=Q(status=DoctorEarning.Status.PAID)),
        gross=Sum("gross_amount"),
        platform_fee=Sum("platform_fee"),
        transfer_fee=Sum("transfer_fee"),
        withholding_tax=Sum("withholding_tax"),
        count=Count("id"),
    )
    # SQLite's SUM drops the decimal places; put them back.
    totals = {key: Decimal(value or 0).quantize(Decimal("0.01")) if key != "count" else value
              for key, value in totals.items()}
    held, pending, paid = totals["held"], totals["pending"], totals["paid"]
    currency = rows.values_list("currency", flat=True).first() or "PHP"
    return {
        # Consultation fees before deductions; total_earned is what's left
        # after the fees the doctor bears and the withholding tax.
        "total_gross": totals["gross"],
        "platform_fee": totals["platform_fee"],
        "transfer_fee": totals["transfer_fee"],
        "withholding_tax": totals["withholding_tax"],
        "total_earned": held + pending + paid,
        "on_hold": held,
        "pending_payout": pending,
        "paid_out": paid,
        "currency": currency,
        "appointment_count": totals["count"] or 0,
    }

@router.get("/earnings/summary", response=EarningsSummaryOutSchema)
def my_earnings_summary(request):
    _require_role(request, "doctor")
    return _earnings_summary_for(request.user.doctor_profile)

# for doctors (refunds on their own cancelled/declined/expired paid appointments)
@router.get("/earnings/refunds", response=list[DoctorRefundOutSchema])
def my_refunds(request):
    _require_role(request, "doctor")
    return RefundRequest.objects.filter(doctor=request.user.doctor_profile).select_related(
        "appointment", "patient__user"
    )

# for staff (see who is owed to pay them out, also for viewing of history)

def _payable_earnings(doctor=None):
    """Released earnings only: the session completed (or the patient didn't
    show) and its review window has passed. HELD earnings never qualify."""
    pending_refund_app_ids = RefundRequest.objects.filter(
        status=RefundRequest.Status.PENDING
    ).values_list("appointment_id", flat=True)
    qs = DoctorEarning.objects.filter(status=DoctorEarning.Status.PENDING).exclude(
        appointment_id__in=pending_refund_app_ids
    )
    if doctor is not None:
        qs = qs.filter(doctor=doctor)
    return qs

@router.get("/payouts/owed", response=list[OwedDoctorSchema])
def payouts_owed(request):
    _require_role(request, "staff")
    rows = (
        _payable_earnings()
        .values("doctor", "currency")
        .annotate(
            total_owed=Sum("net_amount"),
            gross_amount=Sum("gross_amount"),
            platform_fee=Sum("platform_fee"),
            transfer_fee=Sum("transfer_fee"),
            withholding_tax=Sum("withholding_tax"),
            pending_count=Count("id"),
        )
    )
    out = []
    for r in rows:
        doctor = Doctor.objects.select_related("user").get(id=r["doctor"])
        detail = doctor.payout_details.filter(is_enabled=True).first()
        out.append({
            "doctor_id": doctor.id,
            "doctor_name": doctor.user.get_full_name(),
            "specialization": doctor.specialization or "",
            "profile_picture": doctor.user.profile_picture.url if (doctor.user and doctor.user.profile_picture) else None,
            "pending_count": r["pending_count"],
            "total_owed": r["total_owed"],
            "gross_amount": r["gross_amount"],
            "platform_fee": r["platform_fee"],
            "transfer_fee": r["transfer_fee"],
            "withholding_tax": r["withholding_tax"],
            "currency": r["currency"],
            "has_payout_detail": bool(detail),
            "payout_method": detail.get_method_display() if detail else None,
            "account_name": detail.account_name if detail else None,
            "account_number": decrypt_value(detail.account_number) if (detail and detail.account_number) else None,
            "bank_name": detail.bank_name if detail else None,
        })
    return out

@router.get("/payouts/overall", response=list[StaffDoctorEarningsSchema])
def overall_earnings(request):
    _require_role(request, "staff")
    doctors = Doctor.objects.filter(verification_status=True).select_related("user")
    out = []
    for doctor in doctors:
        summary = _earnings_summary_for(doctor)
        out.append({
            "doctor_id": doctor.id,
            "doctor_name": doctor.user.get_full_name(),
            "specialization": doctor.specialization or "",
            "profile_picture": doctor.user.profile_picture.url if doctor.user.profile_picture else None,
            **summary,
        })
    return out

@router.get("/doctors/{doctor_id}/earnings-summary", response=StaffDoctorEarningsSchema)
def doctor_earnings_summary(request, doctor_id: int):
    _require_role(request, "staff")
    doctor = Doctor.objects.filter(id=doctor_id).select_related("user").first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    summary = _earnings_summary_for(doctor)
    return {
        "doctor_id": doctor.id,
        "doctor_name": doctor.user.get_full_name(),
        "specialization": doctor.specialization or "",
        "profile_picture": doctor.user.profile_picture.url if doctor.user.profile_picture else None,
        **summary,
    }

@router.get("/doctors/{doctor_id}/earnings", response=list[EarningOutSchema])
def doctor_earnings(request, doctor_id: int):
    _require_role(request, "staff")
    doctor = Doctor.objects.filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    return DoctorEarning.objects.filter(doctor=doctor).select_related("appointment__refund_request")

@router.post("/payouts", response=PayoutOutSchema)
def create_payout(request, data: PayoutCreateSchema):
    _require_role(request, "staff")
    doctor = Doctor.objects.filter(id=data.doctor_id).select_related("user").first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")

    with transaction.atomic():
        earnings = list(_payable_earnings(doctor).select_for_update())
        if not earnings:
            raise HttpError(400, "This doctor has no earnings released for payout yet")

        # Net, not gross: platform/transfer fees and withholding the doctor
        # bears are kept back.
        total = sum((e.net_amount for e in earnings), Decimal("0.00"))
        if data.method:
            detail = doctor.payout_details.filter(is_enabled=True, method=data.method).first() or doctor.payout_details.filter(is_enabled=True).first()
        else:
            detail = doctor.payout_details.filter(is_enabled=True).first()

        payout = Payout.objects.create(
            doctor=doctor,
            amount=total,
            currency=earnings[0].currency,
            status=Payout.Status.COMPLETED,
            paid_at=timezone.now(),
            method=detail.method if detail else "",
            account_name=detail.account_name if detail else "",
            account_number=detail.account_number if detail else "",
            reference=data.reference or "",
            notes=data.notes or "",
            created_by=request.user,
        )
        for e in earnings:
            e.status = DoctorEarning.Status.PAID
            e.payout = payout
            e.save(update_fields=["status", "payout"])
        record_transaction(
            PaymentTransaction.Kind.PAYOUT,
            total,
            payout=payout,
            reference=payout.reference,
            description=f"Payout #{payout.id} to Dr. {doctor.user.get_full_name()} for {len(earnings)} consultation(s)",
            currency=payout.currency,
            mode=payments_mode(),
        )

    method_str = f" to your {detail.get_method_display()}" if detail else ""
    notify(
        recipient=doctor.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payout sent",
        body=f"Your payout of {total} {payout.currency} has been sent{method_str} for {len(earnings)} consultation(s).",
        link="/appointments",
    )
    send_payout_email(payout, earnings)
    return payout


@router.get("/payouts", response=list[PayoutOutSchema])
def list_payouts(request):
    _require_role(request, "staff")
    return Payout.objects.select_related("doctor__user").all()


_REFUND_RELATED = ("appointment", "payment", "patient__user", "doctor__user", "reviewed_by")


def _staff_refund(id):
    refund_request = RefundRequest.objects.select_related(*_REFUND_RELATED).filter(id=id).first()
    if refund_request is None:
        raise HttpError(404, "Refund request not found")
    return refund_request


def _needs_staff_action():
    """Waiting for a decision, or approved but the money couldn't be sent."""
    return Q(status=RefundRequest.Status.PENDING) | Q(
        status=RefundRequest.Status.APPROVED, disbursement_status=RefundRequest.DisbursementStatus.FAILED
    )


@router.get("/refunds", response=list[RefundRequestOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_refund_requests(request, status: str = None, disbursement_status: str = None):
    _require_role(request, "staff")
    qs = RefundRequest.objects.select_related(*_REFUND_RELATED).order_by("-requested_at")
    if status == "needs_action":
        qs = qs.filter(_needs_staff_action())
    elif status:
        qs = qs.filter(status=status)
    if disbursement_status:
        qs = qs.filter(disbursement_status=disbursement_status)
    return qs


@router.get("/refunds/pending-count")
def refund_pending_count(request):
    # For the staff-header badge (mirrors notifications/api.py's unread_count):
    # refunds still awaiting a decision, plus approved ones whose money
    # couldn't go out automatically and need a manual transfer. Ones marked
    # read drop off the badge but stay under the needs_action filter.
    _require_role(request, "staff")
    return {"count": RefundRequest.objects.filter(_needs_staff_action(), staff_read_at__isnull=True).count()}


@router.post("/refunds/mark-all-read")
def mark_all_refunds_read(request):
    _require_role(request, "staff")
    updated = RefundRequest.objects.filter(_needs_staff_action(), staff_read_at__isnull=True).update(
        staff_read_at=timezone.now()
    )
    return {"updated": updated}


@router.get("/refunds/{id}", response=RefundRequestOutSchema)
def get_refund_request(request, id: int):
    _require_role(request, "staff")
    sync_refund(_staff_refund(id))
    return _staff_refund(id)


@router.post("/refunds/{id}/mark-read", response=RefundRequestOutSchema)
def mark_refund_read(request, id: int):
    _require_role(request, "staff")
    refund_request = _staff_refund(id)
    if refund_request.staff_read_at is None:
        refund_request.staff_read_at = timezone.now()
        refund_request.save(update_fields=["staff_read_at"])
    return refund_request


@router.patch("/refunds/{id}/review", response=RefundRequestOutSchema)
def review_refund_request(request, id: int, data: RefundReviewInSchema):
    _require_role(request, "staff")
    refund_request = _staff_refund(id)

    if refund_request.status != RefundRequest.Status.PENDING:
        raise HttpError(400, "This refund request has already been reviewed")

    if data.decision not in (RefundRequest.Status.APPROVED, RefundRequest.Status.REJECTED):
        raise HttpError(400, "decision must be 'approved' or 'rejected'")

    if data.decision == RefundRequest.Status.REJECTED and not (data.staff_notes or "").strip():
        raise HttpError(400, "staff_notes is required when rejecting")

    patient_user = refund_request.patient.user
    patient_name = patient_user.get_full_name()
    doctor_user = refund_request.doctor.user
    doctor_label = f"Dr. {doctor_user.get_full_name()}"
    fee_label = money_label(refund_request.amount, refund_request.currency)

    if data.decision == RefundRequest.Status.APPROVED:
        refund_request = approve_refund(refund_request, request.user, data.staff_notes)
        log_activity(
            request.user,
            ActivityLog.Action.APPROVED_REFUND,
            f"Approved refund of {fee_label} for {patient_name} ({doctor_label})",
            ActivityLog.Status.SUCCESS,
        )
        # Completion/claim-link notifications come from the refund service
        # once money actually moves; this one just reports the decision.
        notify(
            recipient=patient_user,
            notification_type=Notification.NotificationType.REFUND_APPROVED,
            title="Refund approved",
            body=f"Your {fee_label} refund for your consultation with {doctor_label} was approved.",
            link="/appointments?tab=cancelled",
            related_appointment=refund_request.appointment,
            is_urgent=True,
        )
    else:
        refund_request = reject_refund(refund_request, request.user, data.staff_notes)
        log_activity(
            request.user,
            ActivityLog.Action.REJECTED_REFUND,
            f"Rejected refund of {fee_label} for {patient_name} ({doctor_label}): {refund_request.staff_notes}",
            ActivityLog.Status.WARNING,
        )
        request_date = timezone.localtime(refund_request.requested_at).strftime("%B %d, %Y")
        notify(
            recipient=patient_user,
            notification_type=Notification.NotificationType.REFUND_REJECTED,
            title="Refund request declined",
            body=f"Your refund request for your consultation with {doctor_label} was declined. Reason: {refund_request.staff_notes}"[:500],
            link="/appointments",
            related_appointment=refund_request.appointment,
            is_urgent=True,
        )
        notify(
            recipient=doctor_user,
            notification_type=Notification.NotificationType.REFUND_REJECTED,
            title="Refund request declined",
            body=f"The refund request from {patient_name} (requested {request_date}) was declined.",
            link="/appointments",
            related_appointment=refund_request.appointment,
        )

    return _staff_refund(refund_request.id)


@router.post("/refunds/{id}/retry", response=RefundRequestOutSchema)
def retry_refund(request, id: int):
    _require_role(request, "staff")
    refund_request = _staff_refund(id)
    if refund_request.status != RefundRequest.Status.APPROVED:
        raise HttpError(400, "Only an approved refund can be sent")
    if refund_request.disbursement_status != RefundRequest.DisbursementStatus.FAILED:
        raise HttpError(400, "Only a failed refund can be retried")
    refund_request.disbursement_status = RefundRequest.DisbursementStatus.NOT_STARTED
    refund_request.save(update_fields=["disbursement_status"])
    process_refund(refund_request)
    return _staff_refund(id)


@router.post("/refunds/{id}/sync", response=RefundRequestOutSchema)
def sync_refund_now(request, id: int):
    _require_role(request, "staff")
    sync_refund(_staff_refund(id), force=True)
    return _staff_refund(id)


@router.post("/refunds/{id}/mark-sent", response=RefundRequestOutSchema)
def mark_refund_sent(request, id: int, data: RefundMarkSentInSchema):
    _require_role(request, "staff")
    refund_request = _staff_refund(id)
    reference = (data.reference or "").strip()
    if not reference:
        raise HttpError(400, "Enter the GCash/bank reference number of the transfer")
    try:
        mark_refund_sent_manually(refund_request, request.user, reference, data.notes or "")
    except ValueError as exc:
        raise HttpError(400, str(exc))
    log_activity(
        request.user,
        ActivityLog.Action.APPROVED_REFUND,
        f"Recorded manual refund of {money_label(refund_request.amount, refund_request.currency)} (ref {reference})",
        ActivityLog.Status.SUCCESS,
    )
    return _staff_refund(id)

import json
from ninja import Router
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.conf import settings
from django.utils import timezone
from django.db import transaction
from datetime import timedelta

from appointments.models import Appointment, AppointmentStatusHistory
from notifications.models import Notification
from notifications.services import notify
from .constants import UNPAID_TTL_MINUTES
from .models import Payment
from .paymongo import create_checkout_session, retrieve_checkout_session, verify_webhook_signature
from .schemas import CheckoutOutSchema, PaymentStatusOutSchema

"""
API Endpoints

POST  /appointments/{id}/checkout  - patient starts paying; returns a PayMongo checkout URL
GET   /appointments/{id}/status    - patient polls whether the appointment is paid yet
POST  /webhook                     - PayMongo calls this when a payment settles (no auth; signature-verified)
"""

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
    if not appointment.consultation_fee:
        raise HttpError(400, "This appointment has no fee to pay")
    
    recent_cutoff = timezone.now() - timedelta(minutes=UNPAID_TTL_MINUTES)
    payment = (
        appointment.payments.filter(status=Payment.Status.PENDING, created_at__gte=recent_cutoff)
        .exclude(checkout_url="")
        .order_by("-created_at")
        .first()
    )
    if payment:
        return {"checkout_url": payment.checkout_url, "payment_id": payment.id}

    
    amount_centavos = appointment.consultation_fee * 100
    doctor_label = f"Dr. {appointment.doctor.user.first_name} {appointment.doctor.user.last_name}".strip()

    payment = Payment.objects.create(
        appointment=appointment,
        amount=amount_centavos,
        currency=appointment.currency,
        status=Payment.Status.PENDING,
    )

    try:
        session = create_checkout_session(
            amount=amount_centavos,
            currency=appointment.currency,
            name=f"Consultation with {doctor_label}",
            description=f"Appointment #{appointment_id} on {appointment.schedule_date}",
            reference_number=f"appt-{appointment_id}-pay-{payment.id}",
            success_url=f"{settings.FRONTEND_URL}/payment/success?appointment={appointment_id}",
            cancel_url=f"{settings.FRONTEND_URL}/payment/cancel?appointment={appointment_id}",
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

@router.get("/appointments/{appointment_id}/status", response=PaymentStatusOutSchema)
def payment_status(request, appointment_id: int):
    appointment = Appointment.objects.filter(
        id=appointment_id, patient__user=request.user
    ).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if not appointment.is_paid:
        _sync_from_paymongo(appointment)

    return {
        "appointment_id": appointment_id,
        "is_paid": appointment.is_paid,
        "status": appointment.status,
    }


def _sync_from_paymongo(appointment):
    """Best-effort fallback for when PayMongo's webhook can't reach us (e.g.
    a local dev server with no public URL registered as the webhook
    endpoint): ask PayMongo directly whether the pending checkout session
    was paid, and mark it paid here if so. The webhook remains the primary,
    faster path when it is reachable."""
    payment = appointment.payments.filter(status=Payment.Status.PENDING).order_by("-created_at").first()
    if payment is None or not payment.checkout_session_id:
        return
    try:
        session = retrieve_checkout_session(payment.checkout_session_id)
    except Exception:
        return
    session_payments = session.get("attributes", {}).get("payments") or []
    if any(p.get("attributes", {}).get("status") == "paid" for p in session_payments):
        _mark_paid(payment)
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
    
    _mark_paid(payment)
    return {"received": True}

def _mark_paid(payment):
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

        payment.status = Payment.Status.REFUND_PENDING if is_late else Payment.Status.PAID
        payment.paid_at = timezone.now()
        payment.save(update_fields=["status", "paid_at", "updated_at"])

        if not is_late:
            old_status = appointment.status
            appointment.is_paid = True
            appointment.paid_at = timezone.now()
            if appointment.status == Appointment.Status.PENDING_PAYMENT:
                appointment.status = Appointment.Status.CONFIRMED
            appointment.save()

            if old_status != appointment.status:
                AppointmentStatusHistory.objects.create(
                    appointment=appointment,
                    changed_by=None,
                    old_status=old_status,
                    new_status=appointment.status,
                    reason="Payment Confirmed",
                )

    if is_late:
        _notify_late_payment(appointment)
        return False

    _notify_payment_confirmed(appointment)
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
        title="New Appointment",
        body=f"{patient_name} booked and paid for a consultation on {appointment.schedule_date}.",
        link="/appointments",
    )
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payment received",
        body=f"Payment of {fee_label} received from {patient_name} for consultation.",
        link="/appointments",
    )
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
        title="Appointment confirmed",
        body=f"Your payment was received and your appointment on {appointment.schedule_date} is confirmed.",
        link="/appointments",
    )


def _notify_late_payment(appointment):
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payment arrived late — refund on the way",
        body=(
            f"Your booking on {appointment.schedule_date} was already cancelled when your "
            f"payment of {_fee_label(appointment)} arrived, so the slot was released. "
            f"We'll refund you in full."
        ),
        link="/appointments",
        is_urgent=True,
    )
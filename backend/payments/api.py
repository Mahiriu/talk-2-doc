import json
from ninja import Router
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.conf import settings
from django.utils import timezone
from django.db import transaction
from django.db.models import Sum, Count
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP

from accounts.models import Doctor
from appointments.models import Appointment, AppointmentStatusHistory
from notifications.models import Notification
from notifications.services import notify
from .constants import UNPAID_TTL_MINUTES, PLATFORM_FEE_PERCENT
from .models import Payment, DoctorPayoutDetail, DoctorEarning, Payout
from .paymongo import create_checkout_session, retrieve_checkout_session, verify_webhook_signature
from .schemas import (
    CheckoutOutSchema, PaymentStatusOutSchema,
    PayoutDetailInSchema, PayoutDetailOutSchema,
    EarningOutSchema, OwedDoctorSchema, PayoutCreateSchema, PayoutOutSchema,
)

"""
API Endpoints

GET	    /payout-details	    doctor	    View own payout info
PUT	    /payout-details	    doctor	    Set/update own payout info
GET	    /earnings	        doctor	    View own earnings
GET	    /payouts/owed	    staff	    Who's owed what
POST	/payouts	        staff	    Record a payout to a doctor
GET	    /payouts	        staff	    Payout history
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
    patient_user = appointment.patient.user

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
            billing={
                "name": f"{patient_user.first_name} {patient_user.last_name}".strip(),
                "email": patient_user.email,
                "phone": patient_user.phone or "",
            },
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

def _record_earning(appointment):
    # one earning per appointment, even if _mark_paid is re-run.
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

def _require_role(request, role):
    if request.user.role != role:
        raise HttpError(403, f"Only {role}s can do this")
    
# for doctor (managing of own payout details)
@router.get("/payout-details", response=PayoutDetailOutSchema)
def get_payout_details(request):
    _require_role(request, "doctor")
    detail = getattr(request.user.doctor_profile, "payout_detail", None)
    if detail is None:
        raise HttpError(404, "No payout details set yet")
    return detail

@router.put("/payout-details", response=PayoutDetailOutSchema)
def set_payout_details(request, data: PayoutDetailInSchema):
    _require_role(request, "doctor")
    detail, _ = DoctorPayoutDetail.objects.update_or_create(
        doctor=request.user.doctor_profile,
        defaults={
            "method": data.method,
            "account_name": data.account_name,
            "account_number": data.account_number,
            "bank_name": data.bank_name or "",
        },
    )
    return detail

# for doctors (viewing of earnings)
@router.get("/earnings", response=list[EarningOutSchema])
def my_earnings(request):
    _require_role(request, "doctor")
    return DoctorEarning.objects.filter(doctor=request.user.doctor_profile).select_related("appointment")

# for staff (see who is owed to pay them out, also for viewing of history)

@router.get("/payouts/owed", response=list[OwedDoctorSchema])
def payouts_owed(request):
    _require_role(request, "staff")
    rows = (
        DoctorEarning.objects.filter(status=DoctorEarning.Status.PENDING)
        .values("doctor", "currency")
        .annotate(total_owed=Sum("net_amount"), pending_count=Count("id"))
    )
    out = []
    for r in rows:
        doctor = Doctor.objects.select_related("user").get(id=r["doctor"])
        out.append({
            "doctor_id": doctor.id,
            "doctor_name": doctor.user.get_full_name(),
            "pending_count": r["pending_count"],
            "total_owed": r["total_owed"],
            "currency": r["currency"],
            "has_payout_detail": hasattr(doctor, "payout_detail"),
        })
    return out

@router.post("/payouts", response=PayoutOutSchema)
def create_payout(request, data: PayoutCreateSchema):
    _require_role(request, "staff")
    doctor = Doctor.objects.filter(id=data.doctor_id).select_related("user").first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")

    with transaction.atomic():
        earnings = list(
            DoctorEarning.objects.select_for_update().filter(
                doctor=doctor, status=DoctorEarning.Status.PENDING
            )
        )
        if not earnings:
            raise HttpError(400, "This doctor has no pending earnings")

        total = sum((e.net_amount for e in earnings), Decimal("0.00"))
        detail = getattr(doctor, "payout_detail", None)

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

    notify(
        recipient=doctor.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payout sent",
        body=f"You've been paid {total} {payout.currency} for {len(earnings)} consultation(s).",
        link="/appointments",
    )
    return payout


@router.get("/payouts", response=list[PayoutOutSchema])
def list_payouts(request):
    _require_role(request, "staff")
    return Payout.objects.select_related("doctor__user").all()


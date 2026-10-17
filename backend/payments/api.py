import json
import logging
import requests
from ninja import Router
from ninja.errors import HttpError
from ninja.pagination import paginate, PageNumberPagination
from ninja_jwt.authentication import JWTAuth
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from django.db import transaction
from django.db.models import Sum, Count, Q
from datetime import timedelta, datetime
from decimal import Decimal, ROUND_HALF_UP

from accounts.models import Doctor
from appointments.models import Appointment, AppointmentStatusHistory
from notifications.models import Notification
from notifications.services import notify
from .constants import UNPAID_TTL_MINUTES, PLATFORM_FEE_PERCENT
from .models import Payment, DoctorPayoutDetail, DoctorEarning, Payout, RefundRequest
from .paymongo import (
    create_checkout_session,
    retrieve_checkout_session,
    verify_webhook_signature,
    create_refund,
    get_payment_id_from_checkout_session,
    get_payment_id_from_payment_intent,
)
from .services import record_earning
from .invoice_service import build_invoice_data, generate_invoice_pdf, send_invoice_email
from core.encryption import encrypt_value, decrypt_value
from core.models import ActivityLog
from core.services import log_activity
from .schemas import (
    InvoiceOutSchema,
    CheckoutOutSchema, PaymentStatusOutSchema,
    PayoutMethodsInSchema, PayoutMethodSchema, DoctorPaymentMethodOutSchema,
    EarningOutSchema, DoctorRefundOutSchema, EarningsSummaryOutSchema, StaffDoctorEarningsSchema,
    OwedDoctorSchema, PayoutCreateSchema, PayoutOutSchema,
    RefundRequestOutSchema, RefundReviewInSchema,
    TransactionFeeLogOutSchema, TransactionFeeSummaryOutSchema,
)

"""
API Endpoints

GET	    /payout-details	                        doctor	    View own payout methods
PUT	    /payout-details	                        doctor	    Set/update own payout methods
GET	    /doctors/{id}/payment-methods           patient     Which methods this doctor accepts
GET	    /earnings	                            doctor	    View own earnings
GET	    /earnings/summary                      doctor      View own earnings totals
GET	    /payouts/owed	                        staff	    Who's owed what
GET	    /payouts/overall                       staff       Overall earnings of every verified doctor
GET	    /doctors/{id}/earnings-summary          staff       One doctor's earnings totals
GET	    /doctors/{id}/earnings                 staff       One doctor's individual earnings
POST	/payouts	                            staff	    Record a payout to a doctor
GET	    /payouts	                            staff	    Payout history
GET	    /refunds	                            staff	    List refund requests (?status=)
GET	    /refunds/pending-count                  staff	    Count of not-yet-reviewed refund requests
GET	    /refunds/{id}	                        staff	    View one refund request
PATCH	/refunds/{id}/review	                staff	    Approve/reject a refund request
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
    if not appointment.consultation_fee:
        raise HttpError(400, "This appointment has no fee to pay")
    if not (appointment.patient.user.phone or "").strip():
        raise HttpError(400, "Please add a phone number to your profile before paying — GCash, GrabPay, and Maya all require one.")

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



@router.get("/appointments/{appointment_id}/invoice", response=InvoiceOutSchema)
def get_invoice(request, appointment_id: int):
    appointment = Appointment.objects.filter(id=appointment_id).select_related("doctor__user", "patient__user").first()
    if not appointment:
        raise HttpError(404, "Appointment not found")
        
    if request.user.role == "patient" and appointment.patient.user != request.user:
        raise HttpError(403, "Forbidden")
    elif request.user.role == "doctor" and appointment.doctor.user != request.user:
        raise HttpError(403, "Forbidden")
        
    payment = appointment.payments.filter(status=Payment.Status.PAID).first()
    if not payment:
        raise HttpError(400, "Invoice is not available for unpaid appointments")
        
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
        
    payment = appointment.payments.filter(status=Payment.Status.PAID).first()
    if not payment:
        raise HttpError(400, "Invoice is not available for unpaid appointments")
        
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
        
    payment = appointment.payments.filter(status=Payment.Status.PAID).first()
    if not payment:
        raise HttpError(400, "Invoice is not available for unpaid appointments")
        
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
                appointment.status = Appointment.Status.PENDING_CONFIRMATION
            appointment.save()
            record_earning(appointment)

            if old_status != appointment.status:
                AppointmentStatusHistory.objects.create(
                    appointment=appointment,
                    changed_by=None,
                    old_status=old_status,
                    new_status=appointment.status,
                    reason="Payment received - pending doctor confirmation",
                )

    if is_late:
        _notify_late_payment(appointment)
        return False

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
        is_urgent=True,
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
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payment received",
        body=f"Your payment was received. Your appointment on {appointment.schedule_date} is pending doctor confirmation.",
        link="/appointments",
    )
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Invoice Sent to Email",
        body=f"Your consultation invoice has been sent to your registered email ({patient.email}).",
        link="",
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
        Payment.objects.filter(status__in=[Payment.Status.PAID, Payment.Status.REFUNDED])
        .select_related("appointment__patient__user", "appointment__doctor__user")
        .order_by("-paid_at", "-created_at")
    )

    logs = []
    total_gross = Decimal("0.00")
    total_fees = Decimal("0.00")

    for p in payments:
        appt = p.appointment
        patient_user = getattr(appt.patient, "user", None) if appt and appt.patient else None
        patient_name = patient_user.get_full_name() if patient_user else "Patient"

        doctor_user = getattr(appt.doctor, "user", None) if appt and appt.doctor else None
        doctor_name = doctor_user.get_full_name() if doctor_user else "Doctor"

        amount_pesos = (Decimal(p.amount) / Decimal(100)).quantize(Decimal("0.01"))
        transfer_fee = (amount_pesos * Decimal("0.015")).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

        if p.status == Payment.Status.PAID:
            total_gross += amount_pesos
            total_fees += transfer_fee

        provider_raw = (p.provider or "").lower()
        if provider_raw in ("paymongo", "qrph"):
            payment_method = "PayMongo (QR Ph)"
        elif provider_raw == "gcash":
            payment_method = "GCash"
        elif provider_raw == "maya":
            payment_method = "Maya"
        elif provider_raw in ("simulation", "mock", "test"):
            payment_method = "Simulation (Test)"
        else:
            payment_method = "PayMongo (QR Ph / E-Wallet)"

        logs.append({
            "id": p.id,
            "appointment_id": appt.id if appt else 0,
            "patient_name": patient_name,
            "doctor_name": doctor_name,
            "amount": amount_pesos,
            "fee_percent": 1.5,
            "transfer_fee": transfer_fee,
            "payment_method": payment_method,
            "status": p.status,
            "paid_at": p.paid_at or p.created_at,
            "created_at": p.created_at,
            "currency": p.currency or "PHP",
        })

    return {
        "total_gross_volume": total_gross,
        "total_transfer_fees": total_fees,
        "transaction_count": len([l for l in logs if l["status"] == Payment.Status.PAID]),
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
    rows = DoctorEarning.objects.filter(doctor=doctor).exclude(status=DoctorEarning.Status.VOID)
    totals = rows.aggregate(
        pending=Sum("gross_amount", filter=Q(status=DoctorEarning.Status.PENDING)),
        paid=Sum("gross_amount", filter=Q(status=DoctorEarning.Status.PAID)),
        count=Count("id"),
    )
    pending = totals["pending"] or Decimal("0.00")
    paid = totals["paid"] or Decimal("0.00")
    currency = rows.values_list("currency", flat=True).first() or "PHP"
    return {
        "total_earned": pending + paid,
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

@router.get("/payouts/owed", response=list[OwedDoctorSchema])
def payouts_owed(request):
    _require_role(request, "staff")
    pending_refund_app_ids = RefundRequest.objects.filter(
        status=RefundRequest.Status.PENDING
    ).values_list("appointment_id", flat=True)
    rows = (
        DoctorEarning.objects.filter(status=DoctorEarning.Status.PENDING)
        .exclude(appointment_id__in=pending_refund_app_ids)
        .values("doctor", "currency")
        .annotate(total_owed=Sum("gross_amount"), pending_count=Count("id"))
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
        pending_refund_app_ids = RefundRequest.objects.filter(
            status=RefundRequest.Status.PENDING
        ).values_list("appointment_id", flat=True)
        earnings = list(
            DoctorEarning.objects.select_for_update().filter(
                doctor=doctor, status=DoctorEarning.Status.PENDING
            ).exclude(
                appointment_id__in=pending_refund_app_ids
            )
        )
        if not earnings:
            raise HttpError(400, "This doctor has no pending earnings")

        total = sum((e.gross_amount for e in earnings), Decimal("0.00"))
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

    method_str = f" to your {detail.get_method_display()}" if detail else ""
    notify(
        recipient=doctor.user,
        notification_type=Notification.NotificationType.PAYMENT_RECEIVED,
        title="Payout sent",
        body=f"Your payout of {total} {payout.currency} has been sent{method_str} for {len(earnings)} consultation(s).",
        link="/appointments",
    )
    return payout


@router.get("/payouts", response=list[PayoutOutSchema])
def list_payouts(request):
    _require_role(request, "staff")
    return Payout.objects.select_related("doctor__user").all()


def _refund_fee_label(refund_request):
    if refund_request.currency == "PHP":
        return f"₱{refund_request.amount}"
    return f"{refund_request.currency} {refund_request.amount}"


@router.get("/refunds", response=list[RefundRequestOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_refund_requests(request, status: str = None):
    _require_role(request, "staff")
    qs = RefundRequest.objects.select_related(
        "appointment", "patient__user", "doctor__user"
    ).order_by("-requested_at")
    if status:
        qs = qs.filter(status=status)
    return qs


@router.get("/refunds/pending-count")
def refund_pending_count(request):
    # For the staff-header badge (mirrors notifications/api.py's unread_count).
    # Only PENDING requests count — the badge is meant to reflect requests
    # still awaiting a decision, and it drops back down as soon as each one
    # is approved or rejected via review_refund_request below.
    _require_role(request, "staff")
    return {"count": RefundRequest.objects.filter(status=RefundRequest.Status.PENDING).count()}


@router.get("/refunds/{id}", response=RefundRequestOutSchema)
def get_refund_request(request, id: int):
    _require_role(request, "staff")
    refund_request = RefundRequest.objects.select_related(
        "appointment", "patient__user", "doctor__user"
    ).filter(id=id).first()
    if refund_request is None:
        raise HttpError(404, "Refund request not found")
    return refund_request


@router.patch("/refunds/{id}/review", response=RefundRequestOutSchema)
def review_refund_request(request, id: int, data: RefundReviewInSchema):
    _require_role(request, "staff")
    refund_request = RefundRequest.objects.select_related(
        "appointment", "payment", "patient__user", "doctor__user"
    ).filter(id=id).first()
    if refund_request is None:
        raise HttpError(404, "Refund request not found")

    if refund_request.status != RefundRequest.Status.PENDING:
        raise HttpError(400, "This refund request has already been reviewed")

    if data.decision not in (RefundRequest.Status.APPROVED, RefundRequest.Status.REJECTED):
        raise HttpError(400, "decision must be 'approved' or 'rejected'")

    if data.decision == RefundRequest.Status.REJECTED and not (data.staff_notes or "").strip():
        raise HttpError(400, "staff_notes is required when rejecting")

    patient_user = getattr(refund_request.patient, "user", None) if refund_request.patient else None
    patient_name = patient_user.get_full_name() if patient_user else "Patient"
    doctor_user = getattr(refund_request.doctor, "user", None) if refund_request.doctor else None
    doctor_label = f"Dr. {doctor_user.get_full_name()}" if doctor_user else "Doctor"
    fee_label = _refund_fee_label(refund_request)
    request_date = timezone.localtime(refund_request.requested_at).strftime("%B %d, %Y") if refund_request.requested_at else "recent"

    if data.decision == RefundRequest.Status.APPROVED:
        # Option B: Automated via PayMongo Refund API (One-click in Talk2Doc)
        # When staff clicks "Approve Refund", backend calls PayMongo's POST /v1/refunds
        payment = refund_request.payment
        is_simulation = bool(
            payment and (
                payment.provider in ("simulation", "test", "mock")
                or (payment.checkout_session_id and any(payment.checkout_session_id.startswith(p) for p in ("cs_test", "mock_", "sim_", "test_")))
                or (payment.payment_intent_id and any(payment.payment_intent_id.startswith(p) for p in ("pi_test", "pay_test", "mock_", "sim_", "test_")))
            )
        )

        if is_simulation:
            logger.info("Simulation payment detected for refund request %s. Approving refund directly in Talk2Doc ledger.", id)
        elif getattr(settings, "PAYMONGO_SECRET_KEY", "") and payment:
            # Only attempt automated PayMongo refund if an online payment ID exists
            if payment.checkout_session_id or payment.payment_intent_id:
                payment_id = None
                if payment.checkout_session_id:
                    try:
                        payment_id = get_payment_id_from_checkout_session(payment.checkout_session_id)
                    except Exception as exc:
                        logger.warning("Could not retrieve checkout session from PayMongo (may be simulated): %s", exc)

                if not payment_id and payment.payment_intent_id:
                    if payment.payment_intent_id.startswith("pay_"):
                        payment_id = payment.payment_intent_id
                    elif payment.payment_intent_id.startswith("pi_"):
                        try:
                            payment_id = get_payment_id_from_payment_intent(payment.payment_intent_id)
                        except Exception as exc:
                            logger.warning("Could not retrieve payment intent from PayMongo: %s", exc)

                if not payment_id:
                    logger.info("No online payment ID found for refund request %s. Approving in Talk2Doc ledger.", id)
                else:
                    refund_amount = payment.amount or int(refund_request.amount * 100)
                    refund_notes = f"Refund approved for Appointment #{refund_request.appointment_id}: {refund_request.reason}"[:250]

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
                            logger.info("Payment %s was already refunded in PayMongo. Proceeding with approval in Talk2Doc.", payment_id)
                        elif "qrph" in err_str or "not allowed for payments with source type" in err_str:
                            logger.info(
                                "Payment %s is a QR Ph transaction (InstaPay rail) which does not support automated API reversals. "
                                "Approving refund in Talk2Doc ledger for manual disbursement.",
                                payment_id,
                            )
                        elif "not found" in err_str or "resource_not_found" in err_str or "test" in err_str or "sandbox" in err_str:
                            logger.info(
                                "Payment %s not found in live PayMongo gateway (simulation/sandbox transaction). "
                                "Approving refund in Talk2Doc ledger.",
                                payment_id,
                            )
                        else:
                            raise HttpError(400, f"Refund request could not be processed: {exc}")
                    except Exception as exc:
                        logger.warning("Gateway communication error (%s) on refund request %s; processing in ledger.", exc, id)

        refund_request.status = RefundRequest.Status.APPROVED
        refund_request.staff_notes = (data.staff_notes or "").strip()
        refund_request.reviewed_by = request.user
        refund_request.reviewed_at = timezone.now()
        refund_request.save()
        if refund_request.payment:
            refund_request.payment.status = Payment.Status.REFUNDED
            refund_request.payment.save()

        # Deduct from doctor's earnings: void any DoctorEarning for this appointment
        # so it no longer counts towards the doctor's pending payout or total earnings.
        earning = DoctorEarning.objects.filter(appointment=refund_request.appointment).first()
        if not earning and refund_request.payment:
            earning = DoctorEarning.objects.filter(appointment=refund_request.payment.appointment).first()
        if earning and earning.status != DoctorEarning.Status.VOID:
            earning.status = DoctorEarning.Status.VOID
            earning.save(update_fields=["status"])

        # Update appointment status to CANCELED_REFUNDED and is_paid to False
        appointment = refund_request.appointment
        if appointment:
            old_status = appointment.status
            appointment.is_paid = False
            appointment.status = Appointment.Status.CANCELED_REFUNDED
            appointment.save(update_fields=["is_paid", "status", "updated_at"])
            if old_status != Appointment.Status.CANCELED_REFUNDED:
                AppointmentStatusHistory.objects.create(
                    appointment=appointment,
                    old_status=old_status,
                    new_status=Appointment.Status.CANCELED_REFUNDED,
                    changed_by=request.user,
                    reason=f"Refund approved: {refund_request.reason}",
                )

        try:
            log_activity(
                request.user,
                ActivityLog.Action.APPROVED_REFUND,
                f"Approved refund of {refund_request.currency} {refund_request.amount} for {patient_name} ({doctor_label})",
                ActivityLog.Status.SUCCESS,
            )
        except Exception as exc:
            logger.warning("Could not log activity for refund approval: %s", exc)

        try:
            if patient_user:
                notify(
                    recipient=patient_user,
                    notification_type=Notification.NotificationType.REFUND_APPROVED,
                    title="Refund Successful",
                    body=f"Your {fee_label} refund for your consultation with {doctor_label} was successful.",
                    link="/appointments",
                    is_urgent=True,
                )
            if doctor_user:
                notify(
                    recipient=doctor_user,
                    notification_type=Notification.NotificationType.REFUND_APPROVED,
                    title="Refund Approved - Funds Deducted",
                    body=f"A refund of {fee_label} for {patient_name} has been approved and deducted from your earnings.",
                    link="/doctor-dashboard",
                    is_urgent=True,
                )
        except Exception as exc:
            logger.warning("Could not send notifications for refund approval: %s", exc)
    else:
        refund_request.status = RefundRequest.Status.REJECTED
        refund_request.staff_notes = (data.staff_notes or "").strip()
        refund_request.reviewed_by = request.user
        refund_request.reviewed_at = timezone.now()
        refund_request.save()

        if refund_request.payment:
            refund_request.payment.status = Payment.Status.PAID
            refund_request.payment.save()

        try:
            log_activity(
                request.user,
                ActivityLog.Action.REJECTED_REFUND,
                f"Rejected refund of {refund_request.currency} {refund_request.amount} for {patient_name} ({doctor_label}): {refund_request.staff_notes}",
                ActivityLog.Status.WARNING,
            )
        except Exception as exc:
            logger.warning("Could not log activity for refund rejection: %s", exc)

        try:
            if patient_user:
                notify(
                    recipient=patient_user,
                    notification_type=Notification.NotificationType.REFUND_REJECTED,
                    title="Refund request declined",
                    body=f"Your refund request for your consultation with {doctor_label} was declined. Reason: {refund_request.staff_notes}",
                    link="/appointments",
                    is_urgent=True,
                )
            if doctor_user:
                notify(
                    recipient=doctor_user,
                    notification_type=Notification.NotificationType.REFUND_REJECTED,
                    title="Refund request declined",
                    body=f"The refund request from {patient_name} (requested {request_date}) was declined. No change to your earnings.",
                    link="/appointments",
                )
        except Exception as exc:
            logger.warning("Could not send notifications for refund rejection: %s", exc)

    return refund_request


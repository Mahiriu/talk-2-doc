import html
import io
import logging
import os
from datetime import datetime, timedelta, date
from decimal import Decimal

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.utils import timezone

from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable, Image as RLImage
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

from appointments.models import Appointment
from core.encryption import decrypt_value
from .models import DoctorPayoutDetail, Payment
from .policy import MODE_LIVE, payments_mode
from .refunds import money_label

logger = logging.getLogger(__name__)


def get_logo_path() -> str | None:
    """Finds the absolute path to logo.png across backend or frontend directories."""
    candidates = [
        os.path.join(os.path.dirname(__file__), "assets", "logo.png"),
        os.path.join(str(settings.BASE_DIR), "payments", "assets", "logo.png"),
        os.path.join(str(settings.BASE_DIR.parent), "frontend", "src", "assets", "logo.png"),
        os.path.join(str(settings.BASE_DIR.parent), "frontend", "public", "logo.png"),
    ]
    for candidate in candidates:
        if os.path.exists(candidate):
            return candidate
    return None


_PAID_BY_NOTE = {
    "doctor": "deducted from the doctor's fee",
}

_TAX_BASE_LABELS = {
    "none": "Not applied",
    "platform_fee": "Platform fee",
    "consultation": "Consultation fee",
    "subtotal": "Consultation fee + fees",
}


def _rate_label(rate):
    if rate is None:
        return "rate not set"
    return f"{Decimal(rate).normalize():f}%"


def invoice_fee_lines(invoice_data: dict) -> list:
    """The receipt's money lines, in order, as (label, amount) pairs. Every
    fee and the tax always appear — at 0.00 while their rate isn't set — so
    the layout is final before the BIR values are known."""
    d = invoice_data
    lines = [("Consultation Fee", Decimal(d["consultation_fee"]))]

    for name, rate_key, amount_key, paid_by_key in (
        ("Transfer Fee", "transfer_fee_rate", "transfer_fee_amount", "transfer_fee_paid_by"),
        ("Platform Fee", "platform_fee_rate", "platform_fee_amount", "platform_fee_paid_by"),
    ):
        amount = Decimal(d[amount_key])
        paid_by = d[paid_by_key]
        # The platform covering a fee costs the patient nothing, so it's free to them.
        is_free = paid_by == "platform" and d[rate_key] is not None
        label = f"{name} (Free)" if is_free else f"{name} ({_rate_label(d[rate_key])})"
        if paid_by != "patient":
            # Shown for transparency, but not part of what the patient paid.
            note = _PAID_BY_NOTE.get(paid_by, "")
            if amount and note:
                label = f"{label}, {note}"
            amount = Decimal("0.00")
        lines.append((label, amount))

    if d["tax_pricing"] == "inclusive" and d["tax_base"] != "none" and d["tax_rate"] is not None:
        # Already inside the fee above, so it's set in under it rather than
        # reading as another charge.
        tax_label = f"\u00a0\u00a0\u00a0Includes VAT ({_rate_label(d['tax_rate'])})"
    else:
        tax_label = f"Tax ({_rate_label(d['tax_rate'])} of {Decimal(d['tax_base_amount']):,.2f}"
        tax_label += f", {d['tax_base_label'].lower()})" if d["tax_base"] != "none" else ")"
    lines.append((tax_label, Decimal(d["tax_amount"])))
    lines.append(("Discount", Decimal(d["discount"])))
    return lines


def invoice_tax_lines(invoice_data: dict) -> list:
    """The receipt's tax breakdown under the total, as (label, amount) pairs:
    the three add up to the total paid. Always shown, at 0.00 VAT while no
    tax rate is set."""
    d = invoice_data
    return [
        ("VAT-exempt sales", Decimal(d["vat_exempt_sales"])),
        ("VATable sales", Decimal(d["vatable_sales"])),
        (f"VAT ({_rate_label(d['tax_rate'])})", Decimal(d["tax_amount"])),
    ]


# The patient's concern can be up to 500 characters; an invoice line shows a
# short version of it.
INVOICE_REASON_MAX = 120


def _invoice_reason(text) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= INVOICE_REASON_MAX else text[: INVOICE_REASON_MAX - 1].rstrip() + "…"


# Text the patient typed. Escaped where it's written into the email's HTML
# and ReportLab's Paragraph markup: a "<" or "&" in it ("fever & cough")
# would otherwise break the PDF or end up as markup in the email. Not
# escaped in invoice_data itself, which the invoice page also shows as text.
_PATIENT_FREE_TEXT = ("consultation_type", "patient_address")


def _escape_free_text(invoice_data: dict) -> dict:
    data = dict(invoice_data)
    for key in _PATIENT_FREE_TEXT:
        data[key] = html.escape(str(data.get(key) or ""), quote=False)
    return data


def build_invoice_data(appointment: Appointment, payment: Payment = None) -> dict:
    """
    Extracts and standardizes consultation invoice data from an Appointment
    and its associated Payment. Amounts, fee and tax lines, the receipt
    number and its issue date all come from what was saved at payment time,
    so the receipt reads the same every time it's opened.
    """
    from .services import issue_receipt_number, payment_total

    if payment is None:
        payment = (
            appointment.payments.filter(status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING, Payment.Status.REFUNDED])
            .order_by("-paid_at", "-id")
            .first()
        )

    # Doctor PRC License (if available)
    prc = ""
    license_obj = appointment.doctor.licenses.first()
    if license_obj:
        prc = license_obj.license_number

    now = timezone.localtime()
    payment_id = payment.id if payment else appointment.id

    if payment and not payment.receipt_number and payment.paid_at:
        issue_receipt_number(payment)
    invoice_no = payment.receipt_number if payment and payment.receipt_number else f"INV-{now.year}-{payment_id:05d}"
    issued_at = timezone.localtime(payment.receipt_issued_at) if payment and payment.receipt_issued_at else now

    if payment:
        total_paid = payment_total(payment)
    else:
        total_paid = Decimal(appointment.consultation_fee or 0)
    consultation_fee = Decimal(payment.consultation_amount) if payment and payment.consultation_amount else total_paid

    # Compute time slot
    start_time = appointment.schedule_time
    duration = appointment.duration_minutes or 30
    end_dt = datetime.combine(appointment.schedule_date, start_time) + timedelta(minutes=duration)
    time_slot = f"{start_time.strftime('%I:%M %p')} - {end_dt.time().strftime('%I:%M %p')}"

    method_used = (payment.payment_method_used if payment else "") or ""
    if method_used == "qrph" or (not method_used and payment and payment.provider == "paymongo"):
        payment_method = "QR Ph"
    elif method_used == "simulation" or (payment and payment.provider == "simulation"):
        payment_method = "Simulated payment (test)"
    else:
        payment_method = method_used.upper() if method_used else "GCash / E-Wallet"

    doctor_name = appointment.doctor.user.get_full_name() or "Doctor"
    patient_name = appointment.patient.user.get_full_name() or "Patient"

    tax_base = (payment.tax_base if payment else "") or "none"
    tax_amount = Decimal(payment.tax_amount) if payment else Decimal("0.00")
    tax_base_amount = Decimal(payment.tax_base_amount) if payment else Decimal("0.00")
    tax_pricing = (payment.tax_pricing if payment else "") or "exclusive"
    # VATable sales are net of VAT: when the tax is already inside its base,
    # take it out.
    vatable_sales = Decimal("0.00")
    if tax_amount:
        vatable_sales = tax_base_amount - tax_amount if tax_pricing == "inclusive" else tax_base_amount

    refund = getattr(appointment, "refund_request", None)
    if refund is not None and refund.payment_id != (payment.id if payment else None):
        refund = None

    return {
        "invoice_no": invoice_no,
        "date_issued": issued_at.date(),
        "time_issued": issued_at.strftime("%I:%M %p %Z"),
        "is_test": bool(payment and payment.mode != "live"),
        "doctor_name": doctor_name,
        "doctor_specialization": appointment.doctor.specialization or "General Medicine",
        "doctor_prc": prc or "N/A",
        "doctor_ptr": "N/A",
        "doctor_tin": "N/A",
        "doctor_clinic": appointment.doctor.practice_location or "N/A",
        "patient_name": patient_name,
        "patient_email": appointment.patient.user.email,
        "patient_contact": getattr(appointment.patient.user, "phone", "") or "N/A",
        "patient_address": getattr(appointment.patient.user, "address", "") or "N/A",
        "appointment_ref": f"APPT-{appointment.id:04d}",
        "consultation_date": appointment.schedule_date,
        "time_slot": time_slot,
        "consultation_type": _invoice_reason(appointment.consultation_type) or "Online Medical Consultation",
        "unit_price": consultation_fee,
        "payment_method": payment_method,
        "payment_provider": "Simulation" if payment and payment.mode == "simulation" else "PayMongo Gateway",
        "payment_intent_id": (payment.payment_intent_id if payment and payment.payment_intent_id else "N/A"),
        "transaction_ref": f"appt-{appointment.id}-pay-{payment_id}",
        "paid_timestamp": (payment.paid_at if payment and payment.paid_at else now),
        "consultation_fee": consultation_fee,
        "platform_fee_rate": payment.platform_fee_rate if payment else None,
        "platform_fee_amount": Decimal(payment.platform_fee_amount) if payment else Decimal("0.00"),
        "platform_fee_paid_by": (payment.platform_fee_paid_by if payment else "") or "doctor",
        "transfer_fee_rate": payment.transfer_fee_rate if payment else None,
        "transfer_fee_amount": Decimal(payment.transfer_fee_amount) if payment else Decimal("0.00"),
        "transfer_fee_paid_by": (payment.transfer_fee_paid_by if payment else "") or "platform",
        "tax_rate": payment.tax_rate if payment else None,
        "tax_base": tax_base,
        "tax_base_label": _TAX_BASE_LABELS.get(tax_base, tax_base),
        "tax_base_amount": tax_base_amount,
        "tax_amount": tax_amount,
        "tax_pricing": tax_pricing,
        "gross_amount": total_paid,
        # VAT-able vs exempt follows the tax lines: whatever the tax was
        # applied to is VAT-able, the rest (less the VAT itself) exempt.
        "vatable_sales": vatable_sales,
        "vat_exempt_sales": total_paid - vatable_sales - tax_amount,
        "discount": Decimal("0.00"),
        "refund_status": refund.disbursement_status if refund else None,
        "refund_number": (refund.refund_number or None) if refund else None,
        "refund_amount": refund.amount if refund else None,
        "refund_processed_at": refund.processed_at if refund else None,
        "refund_method": refund.get_method_display() if refund and refund.method else None,
        "refund_reference": (refund.manual_reference or refund.gateway_refund_id or None) if refund else None,
    }


def _format_date(val) -> str:
    if isinstance(val, (date, datetime)):
        return val.strftime("%B %d, %Y")
    return str(val)


def _format_datetime(val) -> str:
    if isinstance(val, datetime):
        if timezone.is_aware(val):
            val = timezone.localtime(val)
        return val.strftime("%B %d, %Y, %I:%M %p")
    return str(val)


# Set into each email rather than linked, so the logo shows on first open: a
# linked image can appear broken until the mail app has fetched it.
EMAIL_LOGO_CID = "talk2doc-logo"
EMAIL_LOGO_PATH = os.path.join(os.path.dirname(__file__), "assets", "logo-email.png")

# Phones: one column and larger text. Email apps without media query support
# keep the two-column desktop layout.
EMAIL_PHONE_STYLES = """
    @media only screen and (max-width: 600px) {
      .t2d-outer { padding: 12px 8px !important; }
      .t2d-pad { padding: 20px 18px !important; }
      .t2d-col { display: block !important; width: 100% !important; box-sizing: border-box; text-align: left !important; }
      .t2d-gap { display: none !important; }
      .t2d-next { padding-top: 18px !important; }
      .t2d-col p.t2d-label, .t2d-rows td.t2d-label { font-size: 12px !important; line-height: 18px !important; }
      .t2d-name { font-size: 17px !important; }
      .t2d-text, .t2d-text p { font-size: 14px !important; line-height: 22px !important; }
      .t2d-rows td { font-size: 14px !important; line-height: 28px !important; }
      .t2d-total { font-size: 15px !important; }
      .t2d-small { font-size: 12px !important; line-height: 18px !important; }
    }
"""


class BrandedEmail(EmailMultiAlternatives):
    """An HTML email with the logo inside it, referenced as cid:EMAIL_LOGO_CID."""

    def message(self, **kwargs):
        msg = super().message(**kwargs)
        with open(EMAIL_LOGO_PATH, "rb") as logo:
            msg.get_body(("html",)).add_related(
                logo.read(), maintype="image", subtype="png", cid=f"<{EMAIL_LOGO_CID}>",
                disposition="inline", filename="talk2doc-logo.png",
            )
        return msg


def generate_invoice_html(invoice_data: dict) -> str:
    """
    Renders an HTML email layout matching frontend/src/templates/InvoiceTemplate.jsx.
    Includes the official Talk2Doc icon and consultation details.
    """
    invoice_data = _escape_free_text(invoice_data)
    gross_fmt = f"&#8369;{Decimal(invoice_data['gross_amount']):,.2f}"
    fee_rows_html = "".join(
        f"""<tr>
                        <td>{label}:</td>
                        <td align="right" style="white-space: nowrap; padding-left: 12px;">&#8369;{amount:,.2f}</td>
                      </tr>"""
        for label, amount in invoice_fee_lines(invoice_data)
    )
    tax_rows_html = "".join(
        f"""<tr>
                        <td>{label}:</td>
                        <td align="right" style="white-space: nowrap; padding-left: 12px;">&#8369;{amount:,.2f}</td>
                      </tr>"""
        for label, amount in invoice_tax_lines(invoice_data)
    )
    test_banner_html = (
        """<p style="margin: 0 0 16px 0; font-size: 11px; color: #6b7280;">Test payment. No real money was charged.</p>"""
        if invoice_data.get("is_test") else ""
    )
    refund_html = ""
    if invoice_data.get("refund_status") == "refunded":
        refund_html = f"""<div style="margin-top: 16px; padding: 10px 14px; background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; font-size: 12px; color: #065f46;">
                <strong>Refunded</strong> &mdash; Refund No. {invoice_data.get('refund_number') or 'N/A'}: &#8369;{Decimal(invoice_data['refund_amount']):,.2f}
                returned on {_format_datetime(invoice_data['refund_processed_at'])} via {invoice_data.get('refund_method') or 'refund'}.
              </div>"""
    elif invoice_data.get("refund_status") in ("not_started", "processing", "awaiting_claim", "failed"):
        refund_html = """<div style="margin-top: 16px; padding: 10px 14px; background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; font-size: 12px; color: #92400e;"><strong>Refund in progress</strong> for this payment.</div>"""

    date_issued_str = _format_date(invoice_data["date_issued"])
    consult_date_str = _format_date(invoice_data["consultation_date"])
    paid_time_str = _format_datetime(invoice_data["paid_timestamp"])

    provider_badge = invoice_data["payment_provider"].split()[0].upper()

    html = f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Proof of Payment - Talk2Doc</title>
  <style>{EMAIL_PHONE_STYLES}  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f1f5f9;">
    <tr>
      <td class="t2d-outer" align="center" style="padding: 24px 12px;">
        <!-- Main Container -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 680px; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          
          <!-- Top Accent Bar -->
          <tr>
            <td style="background-color: #2bb673; height: 6px; line-height: 6px; font-size: 6px;">&nbsp;</td>
          </tr>

          <!-- Content Wrapper -->
          <tr>
            <td class="t2d-pad" style="padding: 32px 32px 32px 32px;">

              {test_banner_html}

              <!-- Header Table with Official Talk2Doc Icon -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom: 1px solid #e5e7eb; padding-bottom: 24px; margin-bottom: 24px;">
                <tr>
                  <td class="t2d-col" valign="top" style="vertical-align: top;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td width="44" style="width: 44px; min-width: 44px; height: 44px; vertical-align: middle; text-align: center;">
                          <img src="cid:{EMAIL_LOGO_CID}" alt="" width="40" height="40" style="width: 40px; min-width: 40px; height: 40px; border: 0; display: block;" />
                        </td>
                        <td style="padding-left: 12px; vertical-align: middle; white-space: nowrap;">
                          <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #111827; letter-spacing: -0.5px;">Talk2Doc</h1>
                          <p style="margin: 2px 0 0 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 1px;">TELEHEALTH PLATFORM</p>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td class="t2d-col t2d-next t2d-text" valign="top" align="right" style="vertical-align: top; text-align: right;">
                    <div style="margin-bottom: 8px;"><span style="display: inline-block; background-color: #0f172a; border: 1px solid #64748b; color: #ffffff; font-size: 10px; font-weight: 800; padding: 4px 10px; letter-spacing: 0.5px;">PROOF OF PAYMENT</span></div>
                    <p style="margin: 0; font-size: 12px; line-height: 17px; color: #111827;"><strong>Reference No:</strong> {invoice_data['invoice_no']}</p>
                    <p style="margin: 0; font-size: 12px; line-height: 17px; color: #111827;"><strong>Date Issued:</strong> {date_issued_str}</p>
                    <p style="margin: 0; font-size: 12px; line-height: 17px; color: #111827;"><strong>Time:</strong> {invoice_data['time_issued']}</p>
                  </td>
                </tr>
              </table>

              <!-- Paid By & Payment For -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom: 1px solid #e5e7eb; padding-bottom: 20px; margin-bottom: 24px;">
                <tr>
                  <td class="t2d-col" width="45%" valign="top" style="vertical-align: top;">
                    <p class="t2d-label" style="margin: 0 0 6px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">PAID BY</p>
                    <h3 class="t2d-name" style="margin: 0; font-size: 15px; font-weight: 700; color: #111827;">{invoice_data['patient_name']}</h3>
                  </td>
                  <td class="t2d-col t2d-next t2d-text" width="55%" valign="top" align="right" style="vertical-align: top; text-align: right;">
                    <p class="t2d-label" style="margin: 0 0 6px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">PAYMENT FOR</p>
                    <p style="margin: 0 0 2px 0; font-size: 13px; font-weight: 700; color: #111827;">Online consultation with {invoice_data['doctor_name']}</p>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">{invoice_data['doctor_specialization']}</p>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #111827;"><strong>Appointment:</strong> <strong style="color: #15803d;">{invoice_data['appointment_ref']}</strong></p>
                    <p style="margin: 0; font-size: 12px; color: #111827;"><strong>Schedule:</strong> {consult_date_str}, {invoice_data['time_slot']}</p>
                  </td>
                </tr>
              </table>

              <!-- Payment Breakdown & Totals -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 28px;">
                <tr>
                  <td class="t2d-col t2d-text" width="48%" valign="top" style="vertical-align: top;">
                    <div style="background-color: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px;">
                      <p style="margin: 0 0 8px 0; font-size: 11px; font-weight: 700; color: #111827;">PAYMENT BREAKDOWN &nbsp;&nbsp;<span style="color: #15803d;">[PAID VIA {provider_badge}]</span></p>
                      <p style="margin: 0; font-size: 11px; line-height: 17px; color: #6b7280;"><strong>Payment Method:</strong> {invoice_data['payment_method']}</p>
                      <p style="margin: 0; font-size: 11px; line-height: 17px; color: #6b7280;"><strong>Payment Provider:</strong> {invoice_data['payment_provider']}</p>
                      <p style="margin: 0; font-size: 11px; line-height: 17px; color: #6b7280;"><strong>Transaction Ref:</strong> {invoice_data['transaction_ref']}</p>
                      <p style="margin: 0; font-size: 11px; line-height: 17px; color: #6b7280;"><strong>Paid Timestamp:</strong> {paid_time_str}</p>
                    </div>
                  </td>
                  <td class="t2d-gap" width="4%" style="width: 4%;">&nbsp;</td>
                  <td class="t2d-col t2d-next" width="48%" valign="top" style="vertical-align: top;">
                    <table class="t2d-rows" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 12px; line-height: 22px; color: #4b5563;">
                      {fee_rows_html}
                    </table>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #111827; border-bottom: 2px solid #111827; margin-top: 10px; padding: 8px 0;">
                      <tr>
                        <td class="t2d-total" style="font-size: 13px; font-weight: 700; color: #111827; letter-spacing: 0.3px;">TOTAL AMOUNT PAID:</td>
                        <td align="right" style="font-size: 18px; font-weight: 800; color: #15803d; white-space: nowrap; padding-left: 12px;">{gross_fmt}</td>
                      </tr>
                    </table>
                    <table class="t2d-rows" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 11px; line-height: 18px; color: #4b5563; margin-top: 10px;">
                      <tr>
                        <td class="t2d-label" colspan="2" style="font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.5px;">TAX BREAKDOWN</td>
                      </tr>
                      {tax_rows_html}
                    </table>
                  </td>
                </tr>
              </table>

              {refund_html}

              <!-- Notice -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #e5e7eb; padding-top: 20px;">
                <tr>
                  <td valign="top" style="vertical-align: top;">
                    <p style="margin: 0 0 2px 0; font-size: 11px; font-weight: 700; color: #111827;">Notice to Patient:</p>
                    <p class="t2d-small" style="margin: 0 0 4px 0; font-size: 10px; color: #6b7280; line-height: 14px;">This is a system-generated proof of payment from Talk2Doc Telehealth Platform. It is not a BIR-registered official receipt or invoice.</p>
                    <p class="t2d-small" style="margin: 0; font-size: 10px; color: #6b7280;">Thank you for trusting Talk2Doc for your telehealth care.</p>
                  </td>
                </tr>
              </table>

              <!-- PDF Attachment Notice -->
              <div style="text-align: center; margin-top: 32px; padding: 14px 20px; background-color: #f8fafc; border-radius: 8px; border: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 12px; color: #475569; font-weight: 500;">
                  A copy of your proof of payment has been attached to this email as a downloadable PDF file.
                </p>
              </div>

            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return html


def _draw_pdf_background(canvas_obj, doc):
    """Draws a subtle 'PAID' watermark across the page."""
    canvas_obj.saveState()
    canvas_obj.setFont("Helvetica-Bold", 60)
    canvas_obj.setFillColor(colors.HexColor("#2bb673"), alpha=0.08)
    canvas_obj.rotate(25)
    canvas_obj.drawString(330, 380, "PAID")
    canvas_obj.restoreState()


def generate_invoice_pdf(invoice_data: dict) -> bytes:
    """
    Generates the proof-of-payment PDF matching frontend/src/templates/InvoiceTemplate.jsx
    using ReportLab. Includes the official Talk2Doc logo image.
    """
    invoice_data = _escape_free_text(invoice_data)
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=32,
        bottomMargin=32,
    )

    styles = getSampleStyleSheet()

    c_green = colors.HexColor("#2bb673")
    c_ink = colors.HexColor("#111827")
    c_mute = colors.HexColor("#6b7280")
    c_border = colors.HexColor("#e5e7eb")
    c_bg = colors.HexColor("#f8fafc")

    title_style = ParagraphStyle(
        "DocTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=20,
        leading=24,
        textColor=c_ink,
    )
    subtitle_style = ParagraphStyle(
        "DocSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8,
        leading=10,
        textColor=c_mute,
    )
    body_style = ParagraphStyle(
        "BodyDark",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        leading=13,
        textColor=c_ink,
    )
    body_mute = ParagraphStyle(
        "BodyMute",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        leading=11,
        textColor=c_mute,
    )
    heading_style = ParagraphStyle(
        "HeadingSmall",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=11,
        leading=14,
        textColor=c_ink,
    )
    section_label = ParagraphStyle(
        "SectionLabel",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8,
        leading=10,
        textColor=c_mute,
    )

    story = []

    if invoice_data.get("is_test"):
        story.append(
            Paragraph(
                "Test payment. No real money was charged.",
                ParagraphStyle("TestNote", fontName="Helvetica", fontSize=8,
                               textColor=colors.HexColor("#6b7280"), spaceAfter=8),
            )
        )

    # 1. Header Table with Official Logo
    logo_path = get_logo_path()
    if logo_path:
        logo_elem = RLImage(logo_path, width=38, height=38)
        brand_cell = Table(
            [
                [
                    logo_elem,
                    [
                        Paragraph("<b>Talk2Doc</b>", title_style),
                        Spacer(1, 2),
                        Paragraph("TELEHEALTH PLATFORM", subtitle_style),
                    ],
                ]
            ],
            colWidths=[46, 214],
        )
        brand_cell.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 0),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ]
            )
        )
        left_header = [brand_cell]
    else:
        left_header = [
            Paragraph("<b>Talk2Doc</b>", title_style),
            Spacer(1, 2),
            Paragraph("TELEHEALTH PLATFORM", subtitle_style),
        ]

    date_issued_str = _format_date(invoice_data["date_issued"])
    # White on a dark pill, like the web and email versions.
    badge = Table(
        [[Paragraph("<b>PROOF OF PAYMENT</b>", ParagraphStyle(
            "Badge", fontName="Helvetica-Bold", fontSize=8, leading=10, textColor=colors.white,
        ))]],
        colWidths=[104],
        hAlign="RIGHT",
    )
    badge.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#0f172a")),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    right_header = [
        badge,
        Spacer(1, 6),
        Paragraph(
            f"<b>Reference No:</b> {invoice_data['invoice_no']}",
            ParagraphStyle(
                "Meta1",
                fontName="Helvetica",
                fontSize=8,
                leading=11,
                alignment=2,
                textColor=c_ink,
            ),
        ),
        Paragraph(
            f"<b>Date Issued:</b> {date_issued_str}",
            ParagraphStyle(
                "Meta2",
                fontName="Helvetica",
                fontSize=8,
                leading=11,
                alignment=2,
                textColor=c_ink,
            ),
        ),
        Paragraph(
            f"<b>Time:</b> {invoice_data['time_issued']}",
            ParagraphStyle(
                "Meta3",
                fontName="Helvetica",
                fontSize=8,
                leading=11,
                alignment=2,
                textColor=c_ink,
            ),
        ),
    ]

    header_table = Table([[left_header, right_header]], colWidths=[260, 260])
    header_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(header_table)
    story.append(
        HRFlowable(
            width="100%", thickness=1, color=c_border, spaceBefore=4, spaceAfter=10
        )
    )

    # 2. Paid By & Payment For
    consult_date_str = _format_date(invoice_data["consultation_date"])
    right = lambda name, parent: ParagraphStyle(name, parent=parent, alignment=2)
    paid_by_col = [
        Paragraph("PAID BY", section_label),
        Spacer(1, 3),
        Paragraph(f"<b>{invoice_data['patient_name']}</b>", heading_style),
    ]
    payment_for_col = [
        Paragraph("PAYMENT FOR", right("SecR", section_label)),
        Spacer(1, 3),
        Paragraph(f"<b>Online consultation with {invoice_data['doctor_name']}</b>", right("ForDoc", body_style)),
        Paragraph(invoice_data["doctor_specialization"], right("ForSpec", body_mute)),
        Paragraph(
            f"<b>Appointment:</b> <font color='#2bb673'><b>{invoice_data['appointment_ref']}</b></font>",
            right("ApptRef", body_style),
        ),
        Paragraph(f"<b>Schedule:</b> {consult_date_str}, {invoice_data['time_slot']}", right("ApptD", body_style)),
    ]

    parties_table = Table([[paid_by_col, payment_for_col]], colWidths=[220, 300])
    parties_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(parties_table)
    story.append(
        HRFlowable(
            width="100%", thickness=1, color=c_border, spaceBefore=8, spaceAfter=10
        )
    )

    # 3. Payment Breakdown & Totals (2 columns)
    gross_str = f"PHP {Decimal(invoice_data['gross_amount']):,.2f}"
    provider_pill = invoice_data["payment_provider"].split()[0].upper()
    paid_time_str = _format_datetime(invoice_data["paid_timestamp"])

    pay_details = [
        Paragraph(
            f"<b>PAYMENT BREAKDOWN</b> &nbsp;&nbsp; <font color='#2bb673'><b>[PAID VIA {provider_pill}]</b></font>",
            ParagraphStyle(
                "PBH", fontName="Helvetica-Bold", fontSize=8, textColor=c_ink
            ),
        ),
        Spacer(1, 4),
        Paragraph(
            f"<b>Payment Method:</b> {invoice_data['payment_method']}", body_mute
        ),
        Paragraph(
            f"<b>Payment Provider:</b> {invoice_data['payment_provider']}", body_mute
        ),
        Paragraph(
            f"<b>Transaction Ref:</b> {invoice_data['transaction_ref']}", body_mute
        ),
        Paragraph(f"<b>Paid Timestamp:</b> {paid_time_str}", body_mute),
    ]
    pay_card = Table([[pay_details]], colWidths=[245])
    pay_card.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), c_bg),
                ("BOX", (0, 0), (-1, -1), 0.5, c_border),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )

    fee_rows = [
        [
            Paragraph(f"{label}:", body_mute),
            Paragraph(
                f"PHP {amount:,.2f}", ParagraphStyle(f"FL{i}", parent=body_style, alignment=2)
            ),
        ]
        for i, (label, amount) in enumerate(invoice_fee_lines(invoice_data))
    ]
    total_row = len(fee_rows)

    tot_details = fee_rows + [
        [
            Paragraph(
                "<b>TOTAL AMOUNT PAID:</b>",
                ParagraphStyle(
                    "TotL",
                    fontName="Helvetica-Bold",
                    fontSize=9,
                    textColor=c_ink,
                ),
            ),
            Paragraph(
                f"<b>{gross_str}</b>",
                ParagraphStyle(
                    "TotV",
                    fontName="Helvetica-Bold",
                    fontSize=13,
                    textColor=c_green,
                    alignment=2,
                ),
            ),
        ],
    ]
    tax_heading_row = len(tot_details)
    tot_details += [
        [Paragraph("<b>TAX BREAKDOWN</b>", body_mute), ""],
    ] + [
        [
            Paragraph(f"{label}:", body_mute),
            Paragraph(
                f"PHP {amount:,.2f}", ParagraphStyle(f"TL{i}", parent=body_mute, alignment=2)
            ),
        ]
        for i, (label, amount) in enumerate(invoice_tax_lines(invoice_data))
    ]
    tot_table = Table(tot_details, colWidths=[175, 85])
    tot_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 2),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ("LINEABOVE", (0, total_row), (-1, total_row), 1, c_ink),
                ("LINEBELOW", (0, total_row), (-1, total_row), 1.5, c_ink),
                ("TOPPADDING", (0, total_row), (-1, total_row), 5),
                ("BOTTOMPADDING", (0, total_row), (-1, total_row), 5),
                ("TOPPADDING", (0, tax_heading_row), (-1, tax_heading_row), 8),
            ]
        )
    )

    summary_table = Table([[pay_card, tot_table]], colWidths=[255, 265])
    summary_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(summary_table)
    story.append(Spacer(1, 16))

    # Refund linked to this receipt (the original charge stays on record).
    if invoice_data.get("refund_status") == "refunded":
        story.append(
            Paragraph(
                f"<b>REFUNDED</b> &nbsp; Refund No. {invoice_data.get('refund_number') or 'N/A'}: "
                f"PHP {Decimal(invoice_data['refund_amount']):,.2f} returned on "
                f"{_format_datetime(invoice_data['refund_processed_at'])} via {invoice_data.get('refund_method') or 'refund'}.",
                ParagraphStyle("RefundNote", parent=body_style, textColor=colors.HexColor("#065f46"),
                               backColor=colors.HexColor("#ecfdf5"), borderPadding=6, spaceAfter=12),
            )
        )
    elif invoice_data.get("refund_status") in ("not_started", "processing", "awaiting_claim", "failed"):
        story.append(
            Paragraph(
                "<b>Refund in progress</b> for this payment.",
                ParagraphStyle("RefundPending", parent=body_style, textColor=colors.HexColor("#92400e"),
                               backColor=colors.HexColor("#fffbeb"), borderPadding=6, spaceAfter=12),
            )
        )

    # 4. Footer notice
    notice = [
        Paragraph(
            "<b>Notice to Patient:</b>",
            ParagraphStyle(
                "NP",
                fontName="Helvetica-Bold",
                fontSize=8,
                textColor=c_ink,
            ),
        ),
        Spacer(1, 2),
        Paragraph(
            "This is a system-generated proof of payment from Talk2Doc Telehealth Platform. It is not a BIR-registered official receipt or invoice.",
            body_mute,
        ),
        Paragraph(
            "Thank you for trusting Talk2Doc for your telehealth care.",
            body_mute,
        ),
    ]

    footer_table = Table([[notice]], colWidths=[520])
    footer_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("LINEABOVE", (0, 0), (-1, -1), 0.5, c_border),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(footer_table)

    doc.build(story, onFirstPage=_draw_pdf_background)
    pdf_bytes = buffer.getvalue()
    buffer.close()
    return pdf_bytes


def send_invoice_email(appointment: Appointment, payment: Payment = None) -> bool:
    """
    Constructs the consultation invoice, renders the HTML email with 'Download Invoice' button,
    generates the PDF attachment, and sends the email to the patient with embedded logo.
    """
    try:
        invoice_data = build_invoice_data(appointment, payment)
        recipient_email = invoice_data["patient_email"]
        if not recipient_email:
            logger.warning("Cannot send invoice email: patient has no email address for appointment %s", appointment.id)
            return False

        html_message = generate_invoice_html(invoice_data)
        pdf_bytes = generate_invoice_pdf(invoice_data)

        # Plain text fallback
        text_message = (
            f"Hi {invoice_data['patient_name']},\n\n"
            f"Thank you for your payment for appointment {invoice_data['appointment_ref']}.\n\n"
            f"Your proof of payment ({invoice_data['invoice_no']}) has been generated "
            f"and is attached to this email as a PDF file.\n\n"
            f"— Talk2Doc Team"
        )

        subject = f"{'[TEST] ' if invoice_data.get('is_test') else ''}Proof of Payment {invoice_data['invoice_no']} - Talk2Doc"

        email = BrandedEmail(
            subject=subject,
            body=text_message,
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[recipient_email],
        )
        email.attach_alternative(html_message, "text/html")

        # Attach PDF invoice (strictly the only attachment)
        email.attach(
            filename=f"{invoice_data['invoice_no']}.pdf",
            content=pdf_bytes,
            mimetype="application/pdf",
        )

        email.send(fail_silently=False)
        logger.info(
            "Successfully sent invoice email %s with PDF attachment to %s",
            invoice_data["invoice_no"],
            recipient_email,
        )
        return True

    except Exception:
        logger.exception(
            "Failed to generate/send invoice email for appointment %s",
            getattr(appointment, "id", "unknown"),
        )
        return False


def generate_payout_html(data: dict) -> str:
    """The payout email, in the same layout as the proof of payment email."""
    frontend_url = getattr(settings, "FRONTEND_URL", "https://www.talk2doc.online").rstrip("/")
    test_banner_html = (
        """<p style="margin: 0 0 16px 0; font-size: 11px; color: #6b7280;">Test payout. No real money was sent.</p>"""
        if data["is_test"] else ""
    )
    amount_rows_html = "".join(
        f"""<tr>
                        <td style="padding: 4px 0;">{html.escape(label)}:</td>
                        <td align="right" style="padding: 4px 0 4px 12px; white-space: nowrap;">{html.escape(value)}</td>
                      </tr>"""
        for label, value in data["amount_rows"]
    )
    transfer_rows_html = "".join(
        f"""<tr>
                          <td>{html.escape(label)}:</td>
                          <td align="right"><strong>{html.escape(value)}</strong></td>
                        </tr>"""
        for label, value in data["transfer_rows"]
    )

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Payout Confirmation - Talk2Doc</title>
  <style>{EMAIL_PHONE_STYLES}  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f1f5f9;">
    <tr>
      <td class="t2d-outer" align="center" style="padding: 24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 680px; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <tr>
            <td style="background-color: #2bb673; height: 6px; line-height: 6px; font-size: 6px;">&nbsp;</td>
          </tr>
          <tr>
            <td class="t2d-pad" style="padding: 32px;">

              {test_banner_html}

              <!-- Header -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom: 1px solid #e5e7eb; padding-bottom: 24px; margin-bottom: 24px;">
                <tr>
                  <td class="t2d-col" valign="top" style="vertical-align: top;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td width="44" style="width: 44px; min-width: 44px; height: 44px; vertical-align: middle; text-align: center;">
                          <img src="cid:{EMAIL_LOGO_CID}" alt="" width="40" height="40" style="width: 40px; min-width: 40px; height: 40px; border: 0; display: block;" />
                        </td>
                        <td style="padding-left: 12px; vertical-align: middle; white-space: nowrap;">
                          <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #111827; letter-spacing: -0.5px;">Talk2Doc</h1>
                          <p style="margin: 2px 0 0 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 1px;">TELEHEALTH PLATFORM</p>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td class="t2d-col t2d-next t2d-text" valign="top" align="right" style="vertical-align: top; text-align: right;">
                    <div style="margin-bottom: 8px;"><span style="display: inline-block; background-color: #0f172a; border: 1px solid #64748b; color: #ffffff; font-size: 10px; font-weight: 800; padding: 4px 10px; letter-spacing: 0.5px;">PAYOUT CONFIRMATION</span></div>
                    <p style="margin: 0; font-size: 12px; line-height: 17px; color: #111827;"><strong>Payout No:</strong> {data['payout_no']}</p>
                    <p style="margin: 0; font-size: 12px; line-height: 17px; color: #111827;"><strong>Date Sent:</strong> {data['date_sent']}</p>
                  </td>
                </tr>
              </table>

              <!-- Paid To -->
              <p style="margin: 0 0 6px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">PAID TO</p>
              <h3 style="margin: 0 0 24px 0; font-size: 15px; font-weight: 700; color: #111827;">Dr. {html.escape(data['doctor_name'])}</h3>

              <!-- Transfer Details & Totals -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 28px;">
                <tr>
                  <td class="t2d-col" width="48%" valign="top" style="vertical-align: top;">
                    <div style="background-color: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px;">
                      <p style="margin: 0 0 10px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.5px;">TRANSFER DETAILS</p>
                      <table class="t2d-rows" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 11px; line-height: 18px; color: #4b5563;">
                        {transfer_rows_html}
                      </table>
                    </div>
                  </td>
                  <td class="t2d-gap" width="4%" style="width: 4%;">&nbsp;</td>
                  <td class="t2d-col t2d-next" width="48%" valign="top" style="vertical-align: top;">
                    <table class="t2d-rows" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 12px; line-height: 18px; color: #4b5563;">
                      {amount_rows_html}
                    </table>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #111827; border-bottom: 2px solid #111827; margin-top: 10px; padding: 8px 0;">
                      <tr>
                        <td class="t2d-total" style="font-size: 13px; font-weight: 700; color: #111827; letter-spacing: 0.3px;">NET AMOUNT SENT:</td>
                        <td align="right" style="font-size: 18px; font-weight: 800; color: #15803d; white-space: nowrap; padding-left: 12px;">{html.escape(data['amount'])}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Notice -->
              <div style="border-top: 1px solid #e5e7eb; padding-top: 20px;">
                <p style="margin: 0 0 2px 0; font-size: 11px; font-weight: 700; color: #111827;">Notice to Doctor:</p>
                <p class="t2d-small" style="margin: 0 0 4px 0; font-size: 10px; color: #6b7280; line-height: 14px;">This is a system-generated payout confirmation from Talk2Doc Telehealth Platform. It is not a BIR Form 2307.</p>
                <p class="t2d-small" style="margin: 0; font-size: 10px; color: #6b7280;">Thank you for caring for patients on Talk2Doc.</p>
              </div>

              <div style="text-align: center; margin-top: 32px; padding: 14px 20px; background-color: #f8fafc; border-radius: 8px; border: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 12px; color: #475569; font-weight: 500;">
                  See your earnings on your <a href="{frontend_url}/appointments" style="color: #15803d; font-weight: 700;">Talk2Doc dashboard</a>.
                </p>
              </div>

            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def send_payout_email(payout, earnings) -> bool:
    """Tells the doctor their payout was sent: the amount, how it breaks down,
    and where it went. A failure is logged, not raised, because the payout has
    already been recorded by then."""
    try:
        user = payout.doctor.user
        if not user.email:
            logger.warning("Cannot send payout email: doctor has no email address for payout %s", payout.id)
            return False

        currency = payout.currency
        gross = sum((e.gross_amount for e in earnings), Decimal("0.00"))
        fees = sum((e.platform_fee + e.transfer_fee for e in earnings), Decimal("0.00"))
        withholding = sum((e.withholding_tax for e in earnings), Decimal("0.00"))

        amount_rows = [("Consultations", str(len(earnings))), ("Gross fees", money_label(gross, currency))]
        if fees:
            amount_rows.append(("Fees deducted", money_label(fees, currency)))
        amount_rows.append(("Withholding tax", money_label(withholding, currency)))

        transfer_rows = []
        if payout.method:
            method = dict(DoctorPayoutDetail.Method.choices).get(payout.method, payout.method)
            account = decrypt_value(payout.account_number)
            transfer_rows.append(("Sent to", f"{method} ending in {account[-4:]}" if account else method))
        if payout.reference:
            transfer_rows.append(("Reference", payout.reference))
        date_sent = _format_date(timezone.localtime(payout.paid_at))

        name = user.get_full_name() or "Doctor"
        amount = money_label(payout.amount, currency)
        is_test = payments_mode() != MODE_LIVE
        details = "\n".join(
            f"{label}: {value}"
            for label, value in amount_rows + [("Net amount sent", amount)] + transfer_rows + [("Date sent", date_sent)]
        )
        text_message = (
            f"Hi Dr. {name},\n\n"
            f"Your payout of {amount} has been sent.\n\n{details}\n\n"
            f"See your earnings on Talk2Doc: {settings.FRONTEND_URL}/appointments\n\n"
            f"\u2014 Talk2Doc Team"
        )
        html_message = generate_payout_html({
            "is_test": is_test,
            "payout_no": f"PO-{payout.id:05d}",
            "date_sent": date_sent,
            "doctor_name": name,
            "amount": amount,
            "amount_rows": amount_rows,
            "transfer_rows": transfer_rows,
        })

        email = BrandedEmail(
            subject=f"{'[TEST] ' if is_test else ''}Payout of {amount} sent - Talk2Doc",
            body=text_message,
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[user.email],
        )
        email.attach_alternative(html_message, "text/html")
        email.send(fail_silently=False)
        logger.info("Successfully sent payout email for payout %s", payout.id)
        return True

    except Exception:
        logger.exception("Failed to send payout email for payout %s", getattr(payout, "id", "unknown"))
        return False

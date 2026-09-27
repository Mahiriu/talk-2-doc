import io
import logging
import os
from datetime import datetime, timedelta, date
from decimal import Decimal
from email.mime.image import MIMEImage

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
from .models import Payment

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


def build_invoice_data(appointment: Appointment, payment: Payment = None) -> dict:
    """
    Extracts and standardizes consultation invoice data from an Appointment
    and its associated Payment.
    """
    if payment is None:
        payment = (
            appointment.payments.filter(status=Payment.Status.PAID)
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

    if payment and payment.amount:
        amount_pesos = Decimal(payment.amount) / Decimal(100)
    else:
        amount_pesos = Decimal(appointment.consultation_fee or 0)

    # Compute time slot
    start_time = appointment.schedule_time
    duration = appointment.duration_minutes or 30
    end_dt = datetime.combine(appointment.schedule_date, start_time) + timedelta(minutes=duration)
    time_slot = f"{start_time.strftime('%I:%M %p')} - {end_dt.time().strftime('%I:%M %p')}"

    provider_raw = payment.provider if payment else "paymongo"
    payment_method = "GCash / E-Wallet" if provider_raw == "paymongo" else provider_raw

    doctor_name = appointment.doctor.user.get_full_name() or "Doctor"
    patient_name = appointment.patient.user.get_full_name() or "Patient"

    return {
        "invoice_no": f"INV-{now.year}-{payment_id:05d}",
        "date_issued": now.date(),
        "time_issued": now.strftime("%I:%M %p %Z"),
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
        "consultation_type": appointment.consultation_type or "Online Medical Consultation",
        "unit_price": amount_pesos,
        "payment_method": payment_method,
        "payment_provider": "PayMongo Gateway",
        "payment_intent_id": (payment.payment_intent_id if payment and payment.payment_intent_id else "N/A"),
        "transaction_ref": f"appt-{appointment.id}-pay-{payment_id}",
        "paid_timestamp": (payment.paid_at if payment and payment.paid_at else now),
        "gross_amount": amount_pesos,
        "vatable_sales": Decimal("0.00"),
        "vat_exempt_sales": amount_pesos,
        "discount": Decimal("0.00"),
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


def generate_invoice_html(invoice_data: dict) -> str:
    """
    Renders an HTML email layout matching frontend/src/templates/InvoiceTemplate.jsx.
    Includes the official Talk2Doc icon and consultation details.
    """
    gross_fmt = f"&#8369;{Decimal(invoice_data['gross_amount']):,.2f}"
    unit_fmt = f"&#8369;{Decimal(invoice_data['unit_price']):,.2f}"
    disc_fmt = f"&#8369;{Decimal(invoice_data['discount']):,.2f}"

    date_issued_str = _format_date(invoice_data["date_issued"])
    consult_date_str = _format_date(invoice_data["consultation_date"])
    paid_time_str = _format_datetime(invoice_data["paid_timestamp"])

    doctor_parts = invoice_data["doctor_name"].split()
    if len(doctor_parts) > 1:
        initials = "".join(f"{p[0]}." for p in doctor_parts[:-1])
        doctor_sig = f"{initials} {doctor_parts[-1]}"
    else:
        doctor_sig = invoice_data["doctor_name"]

    provider_badge = invoice_data["payment_provider"].split()[0].upper()

    prc_row = ""
    if invoice_data.get("doctor_prc") and invoice_data["doctor_prc"] != "N/A":
        prc_row = f"<p style='margin: 0 0 3px 0; font-size: 12px; color: #6b7280;'>PRC License No.: {invoice_data['doctor_prc']}</p>"

    html = f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Consultation Invoice - Talk2Doc</title>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td align="center">
        <!-- Main Container -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 680px; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          
          <!-- Top Accent Bar -->
          <tr>
            <td style="background-color: #2bb673; height: 6px; line-height: 6px; font-size: 6px;">&nbsp;</td>
          </tr>

          <!-- Content Wrapper -->
          <tr>
            <td style="padding: 32px 32px 32px 32px;">

              <!-- Header Table with Official Talk2Doc Icon -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom: 1px solid #e5e7eb; padding-bottom: 24px; margin-bottom: 24px;">
                <tr>
                  <td valign="top" style="vertical-align: top;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="width: 44px; height: 44px; vertical-align: middle; text-align: center;">
                          <img src="cid:talk2doc_logo" alt="Talk2Doc Logo" width="40" height="40" style="width: 40px; height: 40px; max-width: 40px; max-height: 40px; object-fit: contain; border-radius: 8px; display: block;" />
                        </td>
                        <td style="padding-left: 12px; vertical-align: middle;">
                          <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #111827; letter-spacing: -0.5px;">Talk2Doc</h1>
                          <p style="margin: 2px 0 0 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 1px;">TELEHEALTH PLATFORM</p>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td valign="top" align="right" style="vertical-align: top; text-align: right;">
                    <span style="display: inline-block; background-color: #0f172a; color: #ffffff; font-size: 10px; font-weight: 800; padding: 4px 10px; border-radius: 4px; letter-spacing: 0.5px;">CONSULTATION INVOICE</span>
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="font-size: 12px; line-height: 18px; color: #374151; margin-top: 10px;">
                      <tr>
                        <td align="right" style="color: #6b7280; padding-right: 6px;">Invoice No:</td>
                        <td align="left"><strong>{invoice_data['invoice_no']}</strong></td>
                      </tr>
                      <tr>
                        <td align="right" style="color: #6b7280; padding-right: 6px;">Date Issued:</td>
                        <td align="left"><strong>{date_issued_str}</strong></td>
                      </tr>
                      <tr>
                        <td align="right" style="color: #6b7280; padding-right: 6px;">Time:</td>
                        <td align="left"><strong>{invoice_data['time_issued']}</strong></td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Doctor Details -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 24px;">
                <tr>
                  <td>
                    <h2 style="margin: 0 0 4px 0; font-size: 16px; font-weight: 700; color: #111827;">{invoice_data['doctor_name']}</h2>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">Specialization: {invoice_data['doctor_specialization']}</p>
                    {prc_row}
                    <p style="margin: 0; font-size: 12px; color: #6b7280;">Clinic: {invoice_data['doctor_clinic']}</p>
                  </td>
                </tr>
              </table>

              <!-- Patient & Appointment Details -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; padding: 20px 0; margin-bottom: 24px;">
                <tr>
                  <td width="55%" valign="top" style="vertical-align: top;">
                    <p style="margin: 0 0 6px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">BILLED TO (PATIENT)</p>
                    <h3 style="margin: 0 0 4px 0; font-size: 15px; font-weight: 700; color: #111827;">{invoice_data['patient_name']}</h3>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">Email: {invoice_data['patient_email']}</p>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">Contact: {invoice_data['patient_contact']}</p>
                    <p style="margin: 0; font-size: 12px; color: #6b7280;">Address: {invoice_data['patient_address']}</p>
                  </td>
                  <td width="45%" valign="top" align="right" style="vertical-align: top; text-align: right;">
                    <p style="margin: 0 0 6px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">APPOINTMENT DETAILS</p>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">Ref: <strong style="color: #2bb673;">{invoice_data['appointment_ref']}</strong></p>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">Consultation Date: <strong>{consult_date_str}</strong></p>
                    <p style="margin: 0 0 3px 0; font-size: 12px; color: #6b7280;">Time Slot: <strong>{invoice_data['time_slot']}</strong></p>
                    <p style="margin: 0; font-size: 12px; color: #6b7280;">Type: <strong>{invoice_data['consultation_type']}</strong></p>
                  </td>
                </tr>
              </table>

              <!-- Line Items Table -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 24px;">
                <thead>
                  <tr style="border-bottom: 1px solid #e5e7eb;">
                    <th align="left" style="padding: 8px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">ITEM DESCRIPTION</th>
                    <th align="center" style="padding: 8px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">QTY</th>
                    <th align="right" style="padding: 8px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">UNIT PRICE</th>
                    <th align="right" style="padding: 8px 0; font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.8px;">AMOUNT</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style="border-bottom: 1px dashed #e5e7eb;">
                    <td style="padding: 16px 0;">
                      <strong style="font-size: 14px; color: #111827;">Online Medical Consultation</strong>
                      <p style="margin: 2px 0 0 0; font-size: 11px; color: #6b7280;">{invoice_data['consultation_type']} with {invoice_data['doctor_name']}</p>
                    </td>
                    <td align="center" style="padding: 16px 0; font-size: 13px; color: #111827;">1</td>
                    <td align="right" style="padding: 16px 0; font-size: 13px; color: #111827;">{unit_fmt}</td>
                    <td align="right" style="padding: 16px 0; font-size: 14px; font-weight: 700; color: #111827;">{gross_fmt}</td>
                  </tr>
                </tbody>
              </table>

              <!-- Payment Breakdown & Totals -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 28px;">
                <tr>
                  <td width="48%" valign="top" style="vertical-align: top;">
                    <div style="background-color: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 10px;">
                        <tr>
                          <td style="font-size: 10px; font-weight: 700; color: #6b7280; letter-spacing: 0.5px;">PAYMENT<br>BREAKDOWN</td>
                          <td align="right">
                            <span style="display: inline-block; background-color: #dcfce7; color: #15803d; font-size: 9px; font-weight: 800; padding: 3px 6px; border-radius: 4px;">PAID VIA<br>{provider_badge}</span>
                          </td>
                        </tr>
                      </table>
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 11px; line-height: 18px; color: #4b5563;">
                        <tr>
                          <td>Payment Method:</td>
                          <td align="right"><strong>{invoice_data['payment_method']}</strong></td>
                        </tr>
                        <tr>
                          <td>Provider:</td>
                          <td align="right"><strong>{invoice_data['payment_provider']}</strong></td>
                        </tr>
                        <tr>
                          <td>Payment Intent:</td>
                          <td align="right"><span style="font-family: monospace; font-size: 10px;">{invoice_data['payment_intent_id']}</span></td>
                        </tr>
                        <tr>
                          <td>Transaction Ref:</td>
                          <td align="right"><span style="font-family: monospace; font-size: 10px;">{invoice_data['transaction_ref']}</span></td>
                        </tr>
                        <tr>
                          <td>Paid Timestamp:</td>
                          <td align="right"><strong>{paid_time_str}</strong></td>
                        </tr>
                      </table>
                    </div>
                  </td>
                  <td width="4%" style="width: 4%;">&nbsp;</td>
                  <td width="48%" valign="top" style="vertical-align: top;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 12px; line-height: 22px; color: #4b5563;">
                      <tr>
                        <td>Consultation Fee:</td>
                        <td align="right">{unit_fmt}</td>
                      </tr>
                      <tr>
                        <td>Discount:</td>
                        <td align="right">{disc_fmt}</td>
                      </tr>
                    </table>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #111827; border-bottom: 2px solid #111827; margin-top: 10px; padding: 8px 0;">
                      <tr>
                        <td style="font-size: 13px; font-weight: 700; color: #111827; letter-spacing: 0.3px;">TOTAL AMOUNT PAID:</td>
                        <td align="right" style="font-size: 18px; font-weight: 800; color: #2bb673;">{gross_fmt}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Notice and Doctor Signature -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top: 1px solid #e5e7eb; padding-top: 20px;">
                <tr>
                  <td width="65%" valign="bottom" style="vertical-align: bottom;">
                    <p style="margin: 0 0 2px 0; font-size: 11px; font-weight: 700; color: #111827;">Notice to Patient:</p>
                    <p style="margin: 0 0 4px 0; font-size: 10px; color: #6b7280; line-height: 14px;">This is a system-generated electronic consultation invoice issued by Talk2Doc Telehealth Platform.</p>
                    <p style="margin: 0; font-size: 10px; color: #6b7280;">Thank you for trusting Talk2Doc for your telehealth care.</p>
                  </td>
                  <td width="35%" valign="bottom" align="center" style="vertical-align: bottom; text-align: center;">
                    <p style="margin: 0 0 4px 0; font-size: 15px; font-style: italic; font-weight: bold; font-family: Georgia, serif; color: #111827;">{doctor_sig}</p>
                    <div style="border-top: 1px solid #9ca3af; width: 150px; margin: 0 auto; padding-top: 4px; font-size: 10px; color: #6b7280;">Physician's Signature</div>
                  </td>
                </tr>
              </table>

              <!-- PDF Attachment Notice -->
              <div style="text-align: center; margin-top: 32px; padding: 14px 20px; background-color: #f8fafc; border-radius: 8px; border: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 12px; color: #475569; font-weight: 500;">
                  A copy of your consultation invoice has been attached to this email as a downloadable PDF file.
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
    Generates a clean consultation invoice PDF matching frontend/src/templates/InvoiceTemplate.jsx
    using ReportLab. Includes the official Talk2Doc logo image.
    """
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
    right_header = [
        Paragraph(
            "<font color='white'><b>CONSULTATION INVOICE</b></font>",
            ParagraphStyle(
                "Badge",
                fontName="Helvetica-Bold",
                fontSize=8,
                leading=10,
                textColor=colors.white,
                alignment=2,
            ),
        ),
        Spacer(1, 4),
        Paragraph(
            f"<b>Invoice No:</b> {invoice_data['invoice_no']}",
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

    # 2. Doctor Information
    doc_info = [
        Paragraph(f"<b>{invoice_data['doctor_name']}</b>", heading_style),
        Spacer(1, 2),
        Paragraph(
            f"Specialization: {invoice_data['doctor_specialization']}", body_mute
        ),
    ]
    if invoice_data.get("doctor_prc") and invoice_data["doctor_prc"] != "N/A":
        doc_info.append(Paragraph(f"PRC License No.: {invoice_data['doctor_prc']}", body_mute))
    doc_info.append(Paragraph(f"Clinic: {invoice_data['doctor_clinic']}", body_mute))

    story.extend(doc_info)
    story.append(
        HRFlowable(
            width="100%", thickness=0.5, color=c_border, spaceBefore=6, spaceAfter=8
        )
    )

    # 3. Patient & Appointment Row
    patient_col = [
        Paragraph("BILLED TO (PATIENT)", section_label),
        Spacer(1, 3),
        Paragraph(f"<b>{invoice_data['patient_name']}</b>", heading_style),
        Spacer(1, 2),
        Paragraph(f"Email: {invoice_data['patient_email']}", body_mute),
        Paragraph(f"Contact: {invoice_data['patient_contact']}", body_mute),
        Paragraph(f"Address: {invoice_data['patient_address']}", body_mute),
    ]

    consult_date_str = _format_date(invoice_data["consultation_date"])
    appt_col = [
        Paragraph(
            "APPOINTMENT DETAILS",
            ParagraphStyle("SecR", parent=section_label, alignment=2),
        ),
        Spacer(1, 3),
        Paragraph(
            f"<b>Ref:</b> <font color='#2bb673'><b>{invoice_data['appointment_ref']}</b></font>",
            ParagraphStyle("ApptRef", parent=body_style, alignment=2),
        ),
        Paragraph(
            f"<b>Consultation Date:</b> {consult_date_str}",
            ParagraphStyle("ApptD", parent=body_style, alignment=2),
        ),
        Paragraph(
            f"<b>Time Slot:</b> {invoice_data['time_slot']}",
            ParagraphStyle("ApptT", parent=body_style, alignment=2),
        ),
        Paragraph(
            f"<b>Type:</b> {invoice_data['consultation_type']}",
            ParagraphStyle("ApptTyp", parent=body_style, alignment=2),
        ),
    ]

    patient_table = Table([[patient_col, appt_col]], colWidths=[260, 260])
    patient_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(patient_table)
    story.append(
        HRFlowable(
            width="100%", thickness=1, color=c_border, spaceBefore=8, spaceAfter=10
        )
    )

    # 4. Line Items Table
    unit_str = f"PHP {Decimal(invoice_data['unit_price']):,.2f}"
    gross_str = f"PHP {Decimal(invoice_data['gross_amount']):,.2f}"

    line_headers = [
        Paragraph("<b>ITEM DESCRIPTION</b>", section_label),
        Paragraph(
            "<b>QTY</b>", ParagraphStyle("QtyH", parent=section_label, alignment=1)
        ),
        Paragraph(
            "<b>UNIT PRICE</b>",
            ParagraphStyle("PriceH", parent=section_label, alignment=2),
        ),
        Paragraph(
            "<b>AMOUNT</b>", ParagraphStyle("AmtH", parent=section_label, alignment=2)
        ),
    ]

    item_desc = [
        Paragraph("<b>Online Medical Consultation</b>", body_style),
        Paragraph(
            f"{invoice_data['consultation_type']} with {invoice_data['doctor_name']}",
            body_mute,
        ),
    ]

    line_row = [
        item_desc,
        Paragraph("1", ParagraphStyle("Qty", parent=body_style, alignment=1)),
        Paragraph(unit_str, ParagraphStyle("UP", parent=body_style, alignment=2)),
        Paragraph(
            f"<b>{gross_str}</b>",
            ParagraphStyle("Tot", parent=body_style, alignment=2),
        ),
    ]

    items_table = Table([line_headers, line_row], colWidths=[280, 50, 95, 95])
    items_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, 0), 1, c_border),
                ("LINEBELOW", (0, 1), (-1, 1), 0.5, c_border),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(items_table)
    story.append(Spacer(1, 10))

    # 5. Payment Breakdown & Totals (2 columns)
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
            f"<b>Payment Intent ID:</b> {invoice_data['payment_intent_id']}", body_mute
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

    disc_str = f"PHP {Decimal(invoice_data['discount']):,.2f}"

    tot_details = [
        [
            Paragraph("Consultation Fee:", body_mute),
            Paragraph(
                unit_str, ParagraphStyle("GA", parent=body_style, alignment=2)
            ),
        ],
        [
            Paragraph("Discount:", body_mute),
            Paragraph(
                disc_str, ParagraphStyle("DS", parent=body_style, alignment=2)
            ),
        ],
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
    tot_table = Table(tot_details, colWidths=[140, 120])
    tot_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 2),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ("LINEABOVE", (0, 2), (-1, 2), 1, c_ink),
                ("LINEBELOW", (0, 2), (-1, 2), 1.5, c_ink),
                ("TOPPADDING", (0, 2), (-1, 2), 5),
                ("BOTTOMPADDING", (0, 2), (-1, 2), 5),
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

    # 6. Footer (Notice and Doctor Signature)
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
            "This is a system-generated electronic consultation invoice issued by Talk2Doc Telehealth Platform.",
            body_mute,
        ),
        Paragraph(
            "Thank you for trusting Talk2Doc for your telehealth care.",
            body_mute,
        ),
    ]

    doctor_parts = invoice_data["doctor_name"].split()
    if len(doctor_parts) > 1:
        initials = "".join(f"{p[0]}." for p in doctor_parts[:-1])
        doctor_sig = f"{initials} {doctor_parts[-1]}"
    else:
        doctor_sig = invoice_data["doctor_name"]

    sig = [
        Paragraph(
            f"<i><b>{doctor_sig}</b></i>",
            ParagraphStyle(
                "Sig",
                fontName="Times-BoldItalic",
                fontSize=13,
                textColor=c_ink,
                alignment=1,
            ),
        ),
        HRFlowable(
            width=150,
            thickness=0.8,
            color=c_mute,
            spaceBefore=3,
            spaceAfter=3,
            hAlign="CENTER",
        ),
        Paragraph(
            "Physician's Signature",
            ParagraphStyle(
                "SigLbl",
                fontName="Helvetica",
                fontSize=7,
                textColor=c_mute,
                alignment=1,
            ),
        ),
    ]

    footer_table = Table([[notice, sig]], colWidths=[340, 180])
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
            f"Your consultation invoice ({invoice_data['invoice_no']}) has been generated "
            f"and is attached to this email as a PDF file.\n\n"
            f"— Talk2Doc Team"
        )

        subject = f"Consultation Invoice {invoice_data['invoice_no']} - Talk2Doc"

        email = EmailMultiAlternatives(
            subject=subject,
            body=text_message,
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[recipient_email],
        )
        email.attach_alternative(html_message, "text/html")

        # Attach official logo as inline MIMEImage (Content-ID: <talk2doc_logo>)
        logo_path = get_logo_path()
        if logo_path and os.path.exists(logo_path):
            with open(logo_path, "rb") as f:
                logo_bytes = f.read()
            img = MIMEImage(logo_bytes)
            img.add_header("Content-ID", "<talk2doc_logo>")
            img.add_header("Content-Disposition", "inline", filename="logo.png")
            email.attach(img)

        # Attach PDF invoice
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

import logging
from django.conf import settings
from django.core.mail import send_mail
from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from core.auth import JWTAuth
from ninja_jwt.tokens import AccessToken
from django.db.models import Q
from accounts.models import User
from notifications.models import Notification
from notifications.services import notify

logger = logging.getLogger(__name__)
from .models import ActivityLog, SupportTicket
from .schemas import (
    ActivityLogOutSchema,
    SupportTicketCreateSchema,
    SupportTicketUpdateSchema,
    SupportTicketOutSchema,
)
from .services import log_activity
from .encryption import decrypt_value

router = Router()

"""
API Endpoints

GET /activity-logs  - list the logged-in user's own Audit/History Log entries
                       (paginated; optional action/module/search/date filters)
"""


@router.get("/activity-logs", response=list[ActivityLogOutSchema], auth=JWTAuth())
@paginate(PageNumberPagination, page_size=10)
def list_activity_logs(
    request,
    action: str = None,
    module: str = None,
    search: str = None,
    date_from: str = None,
    date_to: str = None,
):
    # This is a personal activity log — every row's user is the signed-in
    # account itself, never another user's.
    qs = ActivityLog.objects.filter(user=request.user)

    if action:
        qs = qs.filter(action=action)
    if module:
        # `module` is derived from `action`, not a DB column, so translate it
        # to the matching set of actions instead of filtering in Python
        # (which would break the paginator's count).
        matching = [a for a, m in ActivityLog.ACTION_MODULE.items() if m == module]
        qs = qs.filter(action__in=matching)
    if search:
        qs = qs.filter(details__icontains=search)
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)

    return qs

import io
from django.http import HttpResponse
from django.utils import timezone
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors


@router.get("/backup", auth=JWTAuth())
def download_backup(request):
    user = request.user
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=36,
        leftMargin=36,
        topMargin=36,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "DocTitle",
        parent=styles["Title"],
        fontSize=20,
        leading=24,
        textColor=colors.HexColor("#0d9488"),
        alignment=0,
    )
    subtitle_style = ParagraphStyle(
        "DocSubtitle",
        parent=styles["Normal"],
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#64748b"),
    )
    h2_style = ParagraphStyle(
        "DocH2",
        parent=styles["Heading2"],
        fontSize=13,
        leading=17,
        textColor=colors.HexColor("#1e293b"),
        spaceBefore=12,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "DocBody",
        parent=styles["Normal"],
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#334155"),
    )
    bold_label = ParagraphStyle(
        "DocBold",
        parent=body_style,
        fontName="Helvetica-Bold",
        textColor=colors.HexColor("#1e293b"),
    )

    story = []

    # Header
    story.append(Paragraph("Talk2Doc - Medical & Health Summary", title_style))
    story.append(Paragraph(f"Exported on {timezone.now().strftime('%B %d, %Y at %I:%M %p')}", subtitle_style))
    story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#cbd5e1"), spaceBefore=8, spaceAfter=14))

    # User Profile Section
    story.append(Paragraph("Account Information", h2_style))
    user_info = [
        [Paragraph("Full Name:", bold_label), Paragraph(user.get_full_name() or "N/A", body_style)],
        [Paragraph("Email Address:", bold_label), Paragraph(user.email, body_style)],
        [Paragraph("Contact Number:", bold_label), Paragraph(user.phone or "N/A", body_style)],
        [Paragraph("Date of Birth:", bold_label), Paragraph(str(user.date_of_birth) if user.date_of_birth else "N/A", body_style)],
        [Paragraph("Role:", bold_label), Paragraph(user.role.capitalize(), body_style)],
    ]
    t = Table(user_info, colWidths=[130, 410])
    t.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3),
        ('TOPPADDING', (0,0), (-1,-1), 2),
    ]))
    story.append(t)
    story.append(Spacer(1, 10))

    if user.role == "patient":
        from medical_records.models import Emr
        records = (
            Emr.objects.filter(patient__user=user)
            .select_related("doctor__user")
            .prefetch_related("prescriptions")
            .order_by("-visit_date", "-created_at")
        )

        story.append(Paragraph("Prescription and Clinical Summaries", h2_style))
        if not records.exists():
            story.append(Paragraph("No consultation records found on file.", body_style))
        else:
            for emr in records:
                doc_name = f"Dr. {emr.doctor.user.get_full_name()}" if emr.doctor and emr.doctor.user else "Consulting Doctor"
                visit_d = emr.visit_date or (emr.appointment.schedule_date if emr.appointment else emr.created_at.date())

                decrypted_notes = decrypt_value(emr.notes) if emr.notes else "None"
                from xml.sax.saxutils import escape as xml_escape
                safe_notes = xml_escape(decrypted_notes).replace("\n", "<br/>")

                emr_data = [
                    [Paragraph("Visit Date:", bold_label), Paragraph(str(visit_d), body_style)],
                    [Paragraph("Doctor:", bold_label), Paragraph(f"{doc_name} ({emr.doctor.specialization or 'General Practice'})", body_style)],
                    [Paragraph("Chief Complaint:", bold_label), Paragraph(decrypt_value(emr.chief_complaint) or "None specified", body_style)],
                    [Paragraph("Diagnosis:", bold_label), Paragraph(decrypt_value(emr.diagnosis) or "None noted", body_style)],
                    [Paragraph("Clinical Notes:", bold_label), Paragraph(safe_notes or "None", body_style)],
                ]

                prescriptions = list(emr.prescriptions.filter(voided_at__isnull=True))
                if prescriptions:
                    rx_items = []
                    for rx in prescriptions:
                        med_name = xml_escape(rx.medication_name or "N/A")
                        dosage = xml_escape(rx.dosage or "N/A")
                        freq_str = f"{rx.frequency} for {rx.duration}" if rx.duration and rx.duration not in str(rx.frequency) else (rx.frequency or "N/A")
                        freq = xml_escape(freq_str)
                        instructions = xml_escape(rx.instructions or "None")
                        rx_items.append(
                            f"<b>Medicine Name:</b> {med_name}<br/>"
                            f"<b>Dosage:</b> {dosage}<br/>"
                            f"<b>Frequency:</b> {freq}<br/>"
                            f"<b>Instructions:</b> {instructions}"
                        )
                    emr_data.append([
                        Paragraph("Prescriptions:", bold_label),
                        Paragraph("<br/><br/>".join(rx_items), body_style),
                    ])

                table = Table(emr_data, colWidths=[130, 410])
                table.setStyle(TableStyle([
                    ('BACKGROUND', (0,0), (-1,-1), colors.HexColor("#f8fafc")),
                    ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor("#e2e8f0")),
                    ('VALIGN', (0,0), (-1,-1), 'TOP'),
                    ('TOPPADDING', (0,0), (-1,-1), 4),
                    ('BOTTOMPADDING', (0,0), (-1,-1), 4),
                    ('LEFTPADDING', (0,0), (-1,-1), 8),
                    ('RIGHTPADDING', (0,0), (-1,-1), 8),
                ]))
                story.append(table)
                story.append(Spacer(1, 8))
    elif user.role == "doctor":
        from medical_records.models import Emr
        records = Emr.objects.filter(doctor__user=user).select_related("patient__user").order_by("-created_at")
        story.append(Paragraph(f"Consultation History ({records.count()})", h2_style))
        for emr in records[:30]:
            p_name = emr.patient.user.get_full_name() if emr.patient and emr.patient.user else "Patient"
            story.append(Paragraph(f"• {emr.visit_date or emr.created_at.date()}: Consultation with {p_name} — Diagnosis: {decrypt_value(emr.diagnosis) or 'N/A'}", body_style))
            story.append(Spacer(1, 3))
    else:
        story.append(Paragraph("System administrator data export completed.", body_style))

    doc.build(story)
    buffer.seek(0)

    safe_name = f"{user.first_name}_{user.last_name}".strip().replace(" ", "_") or "patient"
    filename = f"Talk2Doc_Medical_Summary_{safe_name}.pdf"
    response = HttpResponse(buffer.getvalue(), content_type="application/pdf")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


# ---------------------------------------------------------------------------
# Support Tickets (User Submission & Staff Management)
# ---------------------------------------------------------------------------

def _require_staff(request):
    if not request.user.is_authenticated or request.user.role != User.Role.STAFF:
        raise HttpError(403, "Staff access required")


@router.post("/support-tickets", response=SupportTicketOutSchema)
def create_support_ticket(request, data: SupportTicketCreateSchema):
    message = (data.message or "").strip()
    if not message:
        raise HttpError(400, "Message or concern is required.")

    # Determine user if authenticated via Bearer token or request.user
    user = None
    if getattr(request, "user", None) and request.user.is_authenticated:
        user = request.user
    else:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1].strip()
            try:
                access = AccessToken(token)
                user_id = access.get("user_id")
                if user_id:
                    user = User.objects.filter(id=user_id).first()
            except Exception:
                pass

    email = (data.email or "").strip()
    if not email and user:
        email = user.email

    if not email:
        raise HttpError(400, "Email address is required.")

    if not user:
        user = User.objects.filter(email__iexact=email).first()

    name = f"{data.first_name.strip()} {data.last_name.strip()}".strip()
    if not name and user:
        name = user.get_full_name() or user.email
    if not name:
        name = email

    phone = (data.phone or "").strip()
    if not phone and user and user.phone:
        phone = user.phone

    subject = (data.subject or "").strip()
    if not subject:
        subject = f"Query from {name}"

    ticket = SupportTicket.objects.create(
        user=user,
        name=name,
        email=email,
        phone=phone[:11],
        subject=subject,
        message=message,
        status=SupportTicket.Status.OPEN,
    )

    if user:
        log_activity(
            user,
            ActivityLog.Action.SUBMITTED_TICKET,
            f"Submitted support inquiry #{ticket.id}: {subject}",
            ActivityLog.Status.SUCCESS,
        )

    user_display = name or email
    role_label = user.role.capitalize() if user else "Visitor"
    for staff_user in User.objects.filter(role=User.Role.STAFF):
        notify(
            recipient=staff_user,
            notification_type=Notification.NotificationType.SUPPORT_TICKET_SUBMITTED,
            title="Support Query Received",
            body=f"[{role_label}] {user_display}: {subject}",
            link="/admin-settings?section=support_queries",
            is_urgent=True,
        )

    return ticket


@router.get("/my-support-tickets", response=list[SupportTicketOutSchema], auth=JWTAuth())
def list_my_support_tickets(request):
    return SupportTicket.objects.filter(Q(user=request.user) | Q(email__iexact=request.user.email)).select_related("user").order_by("-created_at")


@router.get("/staff/support-tickets", response=list[SupportTicketOutSchema], auth=JWTAuth())
def list_staff_support_tickets(request, status: str = None, search: str = None):
    _require_staff(request)
    qs = SupportTicket.objects.select_related("user").order_by("-created_at")

    if status and status != "all":
        qs = qs.filter(status=status)

    if search:
        qs = qs.filter(
            Q(subject__icontains=search) |
            Q(message__icontains=search) |
            Q(name__icontains=search) |
            Q(email__icontains=search) |
            Q(phone__icontains=search) |
            Q(user__email__icontains=search) |
            Q(user__first_name__icontains=search) |
            Q(user__last_name__icontains=search)
        )

    return qs


@router.patch("/staff/support-tickets/{ticket_id}", response=SupportTicketOutSchema, auth=JWTAuth())
def update_staff_support_ticket(request, ticket_id: int, data: SupportTicketUpdateSchema):
    _require_staff(request)
    ticket = SupportTicket.objects.select_related("user").filter(id=ticket_id).first()
    if not ticket:
        raise HttpError(404, "Support query not found")

    if data.status is not None:
        if data.status not in SupportTicket.Status.values:
            raise HttpError(400, f"Invalid status: {data.status}")
        ticket.status = data.status

    admin_replied = False
    if data.admin_response is not None:
        new_resp = data.admin_response.strip()
        if new_resp and new_resp != ticket.admin_response:
            admin_replied = True
        ticket.admin_response = new_resp

    ticket.save()

    # "admins can reply which can notify the user as well"
    if admin_replied:
        # 1. In-app notification if user account exists
        target_user = ticket.user or User.objects.filter(email__iexact=ticket.email).first()
        if target_user:
            notify(
                recipient=target_user,
                notification_type=Notification.NotificationType.SUPPORT_TICKET_SUBMITTED,
                title="Response to Your Support Inquiry",
                body=f"Support reply regarding '{ticket.subject}': {ticket.admin_response[:120]}",
                link="/notifications",
                is_urgent=False,
            )

        # 2. Email alert to the user's email address
        recipient_email = ticket.email or (ticket.user.email if ticket.user else None)
        if recipient_email:
            try:
                user_name = ticket.name or (target_user.get_full_name() if target_user else "Valued User")
                subject = f"Talk2Doc Support: Response to '{ticket.subject}'"
                body = (
                    f"Hello {user_name},\n\n"
                    f"Our administrative support team has responded to your inquiry:\n\n"
                    f"Subject: {ticket.subject}\n"
                    f"Status: {ticket.get_status_display()}\n\n"
                    f"Support Team Response:\n"
                    f"{ticket.admin_response}\n\n"
                    f"---\n"
                    f"Talk2Doc Healthcare Support Team"
                )
                send_mail(
                    subject=subject,
                    message=body,
                    from_email=settings.DEFAULT_FROM_EMAIL,
                    recipient_list=[recipient_email],
                    fail_silently=True,
                )
            except Exception as e:
                logger.warning("Failed to send support response email to %s: %s", recipient_email, e)

    return ticket

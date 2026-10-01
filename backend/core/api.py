from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja_jwt.authentication import JWTAuth
from .models import ActivityLog
from .schemas import ActivityLogOutSchema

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

        story.append(Paragraph(f"Medical Records & Clinical Summaries ({records.count()})", h2_style))
        if not records.exists():
            story.append(Paragraph("No consultation records found on file.", body_style))
        else:
            for emr in records:
                doc_name = f"Dr. {emr.doctor.user.get_full_name()}" if emr.doctor and emr.doctor.user else "Consulting Doctor"
                visit_d = emr.visit_date or (emr.appointment.schedule_date if emr.appointment else emr.created_at.date())

                emr_data = [
                    [Paragraph("Visit Date:", bold_label), Paragraph(str(visit_d), body_style)],
                    [Paragraph("Doctor:", bold_label), Paragraph(f"{doc_name} ({emr.doctor.specialization or 'General Practice'})", body_style)],
                    [Paragraph("Chief Complaint:", bold_label), Paragraph(emr.chief_complaint or "None specified", body_style)],
                    [Paragraph("Diagnosis:", bold_label), Paragraph(emr.diagnosis or "None noted", body_style)],
                    [Paragraph("Clinical Notes:", bold_label), Paragraph(emr.notes or "None", body_style)],
                ]

                prescriptions = list(emr.prescriptions.all())
                if prescriptions:
                    rx_items = [
                        f"• <b>{rx.medication_name}</b> - {rx.dosage}, {rx.frequency} for {rx.duration} ({rx.instructions or 'As directed'})"
                        for rx in prescriptions
                    ]
                    emr_data.append([Paragraph("Prescriptions:", bold_label), Paragraph("<br/>".join(rx_items), body_style)])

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
            story.append(Paragraph(f"• {emr.visit_date or emr.created_at.date()}: Consultation with {p_name} — Diagnosis: {emr.diagnosis or 'N/A'}", body_style))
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

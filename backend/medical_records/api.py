from ninja import Router, File
from ninja.files import UploadedFile
from ninja.errors import HttpError
from ninja.pagination import paginate, PageNumberPagination
from core.auth import JWTAuth
from django.db.models import Count, OuterRef, Q, Subquery
from django.db import transaction
from django.utils import timezone
from appointments.models import Appointment
from accounts.models import Doctor, Patient
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from core.text import title_case_name
from .models import (
    Emr, EmrRevision, Prescription, PrescriptionFile, PatientHealthHistory, PatientHealthHistoryChange, LabRequest, Referral,
    PrescriptionTemplate, PrescriptionTemplateItem,
)
from .prescription_files import checked_file_type
from .prescription_options import TemplateError, as_prescription, clean_items, clean_template, clean_text
from .lab_tests import LAB_TESTS
from .review_of_systems import clean_ros_checklist
from .versions import HISTORY_FIELDS, changes_between, record_revision, update_health_history
from .schemas import (
    EmrCreateSchema, EmrUpdateSchema, EmrOutSchema, EmrAmendmentSchema, EmrRevisionOutSchema,
    VoidItemSchema, HealthHistoryChangeOutSchema,
    PrescriptionTemplateInSchema, PrescriptionTemplateOutSchema, TemplateFavoriteSchema, ApplyTemplateSchema,
    PrescriptionCreateSchema, PrescriptionOutSchema, PrescriptionFileOutSchema,
    LabRequestCreateSchema, LabRequestOutSchema,
    ReferralCreateSchema, ReferralOutSchema,
    PatientListOutSchema, PatientDetailOutSchema,
    PatientHealthHistoryInSchema, PatientHealthHistoryOutSchema,
    EmrExportOutSchema, EmrExportVisitSchema,
    _age_from_dob,
)
from core.encryption import decrypt_value, encrypt_value

# Fields copied straight across from the create/update schemas onto the Emr
# model — every SOAP-form field except appointment_id/patient_id (used to
# look up the appointment/patient), visit_date (needs to fall back to the
# appointment's date on create — see create_emr), and social_history (a
# nested schema, handled separately since it needs .dict() to become plain
# JSON).
_DIRECT_EMR_FIELDS = [
    "name",
    "patient_type", "facility", "room", "pharmacy",
    "is_pregnant", "is_breastfeeding", "lmp",
    "chief_complaint", "hpi_onset", "hpi_description", "hpi_severity",
    "hpi_worse_when", "hpi_better_when",
    "allergies", "nkda", "past_medical_surgical",
    "review_of_systems", "diagnosis", "notes",
]

"""
API Endpoints

POST   /emr                              - doctor creates an EMR for one of their appointments
GET    /me/emr                           - list my EMRs (doctor or patient)
GET    /emr/{id}                         - view one EMR
PATCH  /emr/{id}                         - doctor edits a draft EMR (a signed one is locked)
POST   /emr/{id}/sign                    - doctor signs a draft, locking it
POST   /emr/{id}/amendments              - doctor corrects a signed EMR, giving a reason
GET    /emr/{id}/revisions               - every version of an EMR and what changed (patients: from signing on)
GET    /patient-health-history/changes   - who changed which health-history field, and when

POST   /emr/{emr_id}/prescriptions       - doctor adds a prescription to an EMR
GET    /emr/{emr_id}/prescriptions       - list prescriptions for an EMR
DELETE /prescriptions/{id}               - doctor removes a prescription from a draft
POST   /prescriptions/{id}/void          - doctor voids a prescription on a signed EMR

POST   /emr/{emr_id}/lab-requests        - doctor requests lab tests for an EMR's patient
GET    /emr/{emr_id}/lab-requests        - list lab requests for an EMR
GET    /me/lab-requests                  - list my lab requests (doctor or patient)
DELETE /lab-requests/{id}                - doctor removes a lab request from a draft
POST   /lab-requests/{id}/void           - doctor voids a lab request on a signed EMR

POST   /emr/{emr_id}/referrals           - doctor refers the EMR's patient elsewhere
GET    /emr/{emr_id}/referrals           - list referrals for an EMR
GET    /me/referrals                     - list my referrals (doctor or patient)
DELETE /referrals/{id}                   - doctor removes a referral from a draft

GET    /prescription-templates           - doctor's own templates (?search=, ?favorites=true)
POST   /prescription-templates           - doctor creates a template
GET    /prescription-templates/{id}      - one template
PUT    /prescription-templates/{id}      - doctor edits a template
DELETE /prescription-templates/{id}      - doctor deletes a template
POST   /prescription-templates/{id}/duplicate - copy of a template ("… (copy)")
POST   /prescription-templates/{id}/favorite  - star / unstar
POST   /emr/{emr_id}/prescriptions/from-template - add a template's reviewed medicines to an EMR
POST   /referrals/{id}/void              - doctor voids a referral on a signed EMR

GET    /patients                         - doctor lists the patients they treat (paginated)
GET    /patients/{id}                    - doctor views one patient's aggregated record

"""

router = Router(auth=JWTAuth())

def _require_doctor(request):
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can perform this action")
    return request.user.doctor_profile

def _get_accessible_emr(request, id):
    if request.user.role == "doctor":
        emr = Emr.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        emr = Emr.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Not authorized")

    if emr is None:
        raise HttpError(404, "EMR not found")
    return emr


# Every field an EMR edit or amendment may change.
_EDITABLE_EMR_FIELDS = [*_DIRECT_EMR_FIELDS, "visit_date", "social_history", "ros_checklist"]
_LOCKED_MESSAGE = "This record is signed and locked. Add an amendment to correct it."


def _clean_ros(value):
    try:
        return clean_ros_checklist(value.dict() if hasattr(value, "dict") else value)
    except ValueError:
        raise HttpError(400, "One of the review of systems items isn't on the list. Please refresh and try again.")


def _check_severity(data):
    if data.hpi_severity is not None and not (1 <= data.hpi_severity <= 10):
        raise HttpError(400, "Severity must be between 1 and 10")


def _apply_emr_changes(emr, data):
    """Sets every field the request gave a value for and returns the names
    of those that actually changed (notes compared decrypted)."""
    changed = []
    for name in _EDITABLE_EMR_FIELDS:
        value = getattr(data, name, None)
        if value is None:
            continue
        if name == "social_history":
            value = value.dict()
        elif name == "ros_checklist":
            value = _clean_ros(value)
        current = getattr(emr, name)
        if name in Emr.ENCRYPTED_FIELDS:
            if decrypt_value(current or "") == value:
                continue
            value = encrypt_value(value) if value else value
        elif current == value:
            continue
        setattr(emr, name, value)
        changed.append(name)
    return changed


def _is_latest_emr(emr):
    latest = Emr.objects.filter(doctor=emr.doctor, patient=emr.patient).order_by("-created_at", "-id").first()
    return latest is not None and latest.id == emr.id


def _sync_history_from_emr(emr, fields, user):
    """Copies the record's health-history fields that changed back onto the
    patient's history — only from the doctor's latest record, so correcting
    an older visit never replaces today's allergies with that visit's."""
    fields = [f for f in fields if f in HISTORY_FIELDS]
    if fields and _is_latest_emr(emr):
        update_health_history(
            emr.patient, emr.doctor, {f: getattr(emr, f) for f in fields},
            PatientHealthHistoryChange.Source.EMR, user,
        )


def _mark_amended(emr, request):
    license = emr.doctor.licenses.order_by("-created_at").first()
    emr.amended_at = timezone.now()
    emr.amended_by_name = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    emr.amended_by_license = license.license_number if license else ""
    emr.save()


def _record_label(emr):
    patient_name = emr.patient.user.get_full_name() or emr.patient.user.email
    return f"medical record #{emr.id} for {patient_name}"


def _version_for_item_change(request, emr, change):
    """Adding or removing a prescription, lab request or referral is a new
    version of the record. On a signed record it's an amendment: the record
    is marked amended and the doctor's audit log says so."""
    if not emr.signed_at:
        record_revision(emr, EmrRevision.Kind.EDITED, request.user, change)
        return
    _mark_amended(emr, request)
    record_revision(emr, EmrRevision.Kind.AMENDED, request.user, change)
    log_activity(request.user, ActivityLog.Action.AMENDED_MEDICAL_RECORD, f"{change} on {_record_label(emr)}"[:255])


def _void_item(request, model, id, data, noun, related):
    doctor = _require_doctor(request)
    item = model.objects.select_related("emr__patient__user").filter(id=id, emr__doctor=doctor).first()
    if item is None:
        raise HttpError(404, f"{noun.capitalize()} not found")
    if not item.emr.signed_at:
        raise HttpError(400, f"This record is still a draft. Remove the {noun} instead.")
    if item.voided_at:
        raise HttpError(400, f"This {noun} is already voided.")
    reason = (data.reason or "").strip()
    if not reason:
        raise HttpError(400, f"Say why you're voiding this {noun}.")

    emr = item.emr
    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    item.voided_at = timezone.now()
    item.void_reason = reason
    item.voided_by_name = doctor_label
    item.save(update_fields=["voided_at", "void_reason", "voided_by_name"])
    record_revision(emr, EmrRevision.Kind.VOIDED, request.user, f"{noun.capitalize()} voided: {reason}")
    log_activity(
        request.user,
        ActivityLog.Action.AMENDED_MEDICAL_RECORD,
        f"Voided a {noun} on {_record_label(emr)}: {reason}"[:255],
    )
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title=f"{noun.capitalize()} voided",
        body=f"{doctor_label} voided a {noun} on your medical record. Reason: {reason}"[:500],
        link="/patient-profile?tab=notes",
    )
    return model.objects.select_related(*related).get(id=item.id)


def _hide_voided_from_patients(request, qs):
    return qs.filter(voided_at__isnull=True) if request.user.role == "patient" else qs

# Patient Health History
@router.get("/patient-health-history", response=PatientHealthHistoryOutSchema | None)
def get_patient_health_history(request, doctor_id: int | None = None, patient_id: int | None = None):
    if request.user.role == "patient":
        patient = getattr(request.user, "patient_profile", None)
        if not patient:
            raise HttpError(404, "Patient profile not found")
        if not doctor_id:
            raise HttpError(400, "doctor_id is required")

        history = PatientHealthHistory.objects.filter(patient=patient, doctor_id=doctor_id).first()
        if history:
            return history

        fallback = PatientHealthHistory.objects.filter(patient=patient).order_by("-updated_at").first()
        if fallback:
            return fallback

        latest_emr = Emr.objects.filter(patient=patient, doctor_id=doctor_id).order_by("-created_at").first()
        if not latest_emr:
            latest_emr = Emr.objects.filter(patient=patient).order_by("-created_at").first()
        if latest_emr:
            history, _ = PatientHealthHistory.objects.get_or_create(
                patient=patient,
                doctor_id=doctor_id,
                defaults={
                    "pharmacy": latest_emr.pharmacy,
                    "room": latest_emr.room,
                    "is_pregnant": latest_emr.is_pregnant,
                    "is_breastfeeding": latest_emr.is_breastfeeding,
                    "lmp": latest_emr.lmp,
                    "allergies": latest_emr.allergies,
                    "nkda": latest_emr.nkda,
                    "past_medical_surgical": latest_emr.past_medical_surgical,
                    "social_history": latest_emr.social_history,
                },
            )
            return history
        return None

    elif request.user.role == "doctor":
        doctor = getattr(request.user, "doctor_profile", None)
        if not doctor:
            raise HttpError(404, "Doctor profile not found")
        if not patient_id:
            raise HttpError(400, "patient_id is required")
        return _history_for_doctor(doctor, patient_id)

    raise HttpError(403, "Not authorized")


def _history_for_doctor(doctor, patient_id):
    """The patient's health history as this doctor sees it: their own copy, or
    else the most recently updated one, or else started from their latest record."""
    history = PatientHealthHistory.objects.filter(doctor=doctor, patient_id=patient_id).first()
    if history:
        return history

    fallback = PatientHealthHistory.objects.filter(patient_id=patient_id).order_by("-updated_at").first()
    if fallback:
        return fallback

    latest_emr = Emr.objects.filter(patient_id=patient_id, doctor=doctor).order_by("-created_at").first()
    if latest_emr:
        history, _ = PatientHealthHistory.objects.get_or_create(
            patient_id=patient_id,
            doctor=doctor,
            defaults={
                "pharmacy": latest_emr.pharmacy,
                "room": latest_emr.room,
                "is_pregnant": latest_emr.is_pregnant,
                "is_breastfeeding": latest_emr.is_breastfeeding,
                "lmp": latest_emr.lmp,
                "allergies": latest_emr.allergies,
                "nkda": latest_emr.nkda,
                "past_medical_surgical": latest_emr.past_medical_surgical,
                "social_history": latest_emr.social_history,
            },
        )
        return history
    return None


@router.post("/patient-health-history", response=PatientHealthHistoryOutSchema)
def save_patient_health_history(request, data: PatientHealthHistoryInSchema):
    if request.user.role == "patient":
        patient = getattr(request.user, "patient_profile", None)
        if not patient:
            raise HttpError(404, "Patient profile not found")
        if not data.doctor_id:
            raise HttpError(400, "doctor_id is required")
        doctor = Doctor.objects.filter(id=data.doctor_id).first()
        if not doctor:
            raise HttpError(404, "Doctor not found")
    elif request.user.role == "doctor":
        doctor = getattr(request.user, "doctor_profile", None)
        if not doctor:
            raise HttpError(404, "Doctor profile not found")
        if not data.patient_id:
            raise HttpError(400, "patient_id is required")
        patient = Patient.objects.filter(id=data.patient_id).first()
        if not patient:
            raise HttpError(404, "Patient not found")
    else:
        raise HttpError(403, "Not authorized")

    history_fields = {
        "pharmacy": data.pharmacy,
        "room": data.room,
        "is_pregnant": data.is_pregnant,
        "is_breastfeeding": data.is_breastfeeding,
        "lmp": data.lmp,
        "allergies": data.allergies,
        "nkda": data.nkda,
        "past_medical_surgical": data.past_medical_surgical,
        "social_history": data.social_history.dict() if hasattr(data.social_history, "dict") else data.social_history,
    }

    history = update_health_history(
        patient,
        doctor,
        history_fields,
        PatientHealthHistoryChange.Source.PATIENT if request.user.role == "patient" else PatientHealthHistoryChange.Source.DOCTOR,
        request.user,
    )

    # Sync into any active unsigned draft EMRs between this patient and doctor
    draft_emrs = Emr.objects.filter(patient=patient, doctor=doctor, signed_at__isnull=True)
    for draft in draft_emrs:
        for k, v in history_fields.items():
            setattr(draft, k, v)
        draft.save()

    return history


@router.get("/patient-health-history/changes", response=list[HealthHistoryChangeOutSchema])
def list_health_history_changes(request, doctor_id: int | None = None, patient_id: int | None = None):
    if request.user.role == "doctor":
        if not patient_id:
            raise HttpError(400, "patient_id is required")
        qs = PatientHealthHistoryChange.objects.filter(
            history__doctor__user=request.user, history__patient_id=patient_id
        )
    elif request.user.role == "patient":
        if not doctor_id:
            raise HttpError(400, "doctor_id is required")
        qs = PatientHealthHistoryChange.objects.filter(
            history__patient__user=request.user, history__doctor_id=doctor_id
        )
    else:
        raise HttpError(403, "Not authorized")
    return qs[:50]

# EMR
@router.post("/emr", response=EmrOutSchema)
def create_emr(request, data: EmrCreateSchema):
    doctor = _require_doctor(request)
    _check_severity(data)
    ros_checklist = _clean_ros(data.ros_checklist)

    appointment = None
    if data.appointment_id is not None:
        appointment = Appointment.objects.filter(id=data.appointment_id, doctor=doctor).first()
        if appointment is None:
            raise HttpError(404, "Appointment not found")
        if hasattr(appointment, "emr"):
            raise HttpError(409, "This appointment already has an EMR")
        if appointment.status in (
            Appointment.Status.CANCELLED,
            Appointment.Status.CANCELED_REFUNDED,
            Appointment.Status.CANCELLATION_REQUESTED,
        ):
            raise HttpError(400, "Cannot create an EMR for a cancelled appointment.")
        if appointment.status != Appointment.Status.COMPLETED:
            raise HttpError(400, "EMRs can only be produced after a successful, concluded consultation.")
        patient = appointment.patient
    elif data.patient_id is not None:
        # Standalone EMR — not tied to a booked appointment (doctor's "Add
        # EMR" with no meeting, or an AI Scribe insert). Still requires the
        # doctor to have actually treated this patient at least once in a concluded meeting.
        patient = Patient.objects.filter(
            id=data.patient_id,
            appointments__doctor=doctor,
            appointments__status=Appointment.Status.COMPLETED,
        ).distinct().first()
        if patient is None:
            raise HttpError(400, "EMRs can only be produced after a successful, concluded consultation with this patient.")
    else:
        raise HttpError(400, "Either appointment_id or patient_id is required")

    fields = {name: getattr(data, name) for name in _DIRECT_EMR_FIELDS}
    for name in Emr.ENCRYPTED_FIELDS:
        if fields.get(name):
            fields[name] = encrypt_value(fields[name])

    social_dict = data.social_history.dict()
    history = PatientHealthHistory.objects.filter(patient=patient, doctor=doctor).first()
    if not history:
        history = PatientHealthHistory.objects.filter(patient=patient).order_by("-updated_at").first()
    if history:
        for attr in ["pharmacy", "room", "is_pregnant", "is_breastfeeding", "lmp", "allergies", "nkda", "past_medical_surgical"]:
            if not fields.get(attr) and getattr(history, attr) is not None:
                fields[attr] = getattr(history, attr)
        if not any(social_dict.values()) and history.social_history:
            social_dict = history.social_history

    emr = Emr.objects.create(
        appointment=appointment,
        doctor=doctor,
        patient=patient,
        visit_date=data.visit_date or (appointment.schedule_date if appointment else None),
        social_history=social_dict,
        ros_checklist=ros_checklist,
        **fields,
    )
    record_revision(emr, EmrRevision.Kind.CREATED, request.user)
    _sync_history_from_emr(emr, HISTORY_FIELDS, request.user)

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    consult_note = f" from your consultation on {appointment.schedule_date}" if appointment else ""
    notify(
        recipient=patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="Medical record updated",
        body=f"{doctor_label} added a new medical record{consult_note}.",
        link="/patient-profile?tab=notes",
    )

    return emr

@router.get("/me/emr", response=list[EmrOutSchema])
def list_my_emr(request):
    qs = Emr.objects.select_related("doctor__user").order_by("-created_at")
    if request.user.role == "doctor":
        return qs.filter(doctor__user=request.user)
    return qs.filter(patient__user=request.user)

@router.get("/emr/{id}", response=EmrOutSchema)
def get_emr(request, id: int):
    emr = _get_accessible_emr(request, id)
    if request.user.role == "doctor":
        patient_name = emr.patient.user.get_full_name() or emr.patient.user.email
        log_activity(
            request.user,
            ActivityLog.Action.VIEWED_MEDICAL_RECORD,
            f"Viewed medical record #{emr.id} for {patient_name}".strip(),
        )
    elif request.user.role == "patient":
        doctor_name = f"Dr. {emr.doctor.user.get_full_name()}".strip() or "Doctor"
        log_activity(
            request.user,
            ActivityLog.Action.VIEWED_MEDICAL_RECORD,
            f"Viewed medical record #{emr.id} from {doctor_name}".strip(),
        )
    return emr


@router.get("/emr/{id}/export", response=EmrExportOutSchema)
def export_emr(request, id: int):
    """Everything the doctor's PDF copy of a signed record shows, read fresh at
    download time: the record and all its items (voided ones too, as they stay
    on a signed record), plus the patient's current health history."""
    doctor = _require_doctor(request)
    emr = Emr.objects.select_related("appointment", "doctor__user", "patient__user").filter(id=id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")
    if not emr.signed_at:
        raise HttpError(400, "Sign this record before downloading it.")

    other_visits = (
        Emr.objects.filter(doctor=doctor, patient=emr.patient, signed_at__isnull=False)
        .exclude(id=emr.id)
        .select_related("appointment")
        .prefetch_related("prescriptions")
    )
    patient_name = emr.patient.user.get_full_name() or emr.patient.user.email
    log_activity(
        request.user,
        ActivityLog.Action.VIEWED_MEDICAL_RECORD,
        f"Downloaded medical record #{emr.id} for {patient_name}".strip(),
    )
    return {
        "emr": emr,
        "visit_date": emr.visit_date or (emr.appointment.schedule_date if emr.appointment_id else None),
        "consultation_type": emr.appointment.consultation_type if emr.appointment_id else "",
        "doctor_specialization": (doctor.specialization or "").split(",")[0].strip(),
        "doctor_facility": emr.facility or doctor.hospital_name or "Talk2Doc teleconsultation",
        "prescriptions": emr.prescriptions.select_related("emr__doctor__user").order_by("created_at", "id"),
        "prescription_files": emr.prescription_files.select_related("emr__doctor__user").order_by("created_at", "id"),
        "lab_requests": emr.lab_requests.select_related(*_LAB_REQUEST_RELATED).order_by("created_at", "id"),
        "referrals": emr.referrals.select_related(*_REFERRAL_RELATED).order_by("created_at", "id"),
        "revisions": emr.revisions.filter(kind__in=[EmrRevision.Kind.AMENDED, EmrRevision.Kind.VOIDED]),
        "health_history": _history_for_doctor(doctor, emr.patient_id),
        "other_visits": sorted(other_visits, key=EmrExportVisitSchema.resolve_visit_date, reverse=True),
        "generated_at": timezone.now(),
    }


@router.patch("/emr/{id}", response=EmrOutSchema)
def update_emr(request, id: int, data: EmrUpdateSchema):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")
    if emr.signed_at:
        raise HttpError(409, _LOCKED_MESSAGE)
    _check_severity(data)

    changed = _apply_emr_changes(emr, data)
    if not changed:
        return emr
    emr.save()
    record_revision(emr, EmrRevision.Kind.EDITED, request.user)
    _sync_history_from_emr(emr, changed, request.user)

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="Medical record updated",
        body=f"{doctor_label} updated your medical record.",
        link="/patient-profile?tab=notes",
    )

    return emr

@router.post("/emr/{id}/sign", response=EmrOutSchema)
def sign_emr(request, id: int, signature: UploadedFile = File(...)):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")
    if emr.signed_at:
        raise HttpError(409, "This record is already signed.")

    if not signature.content_type or not signature.content_type.startswith("image/"):
        raise HttpError(400, "Signature must be an image")

    license = doctor.licenses.order_by("-created_at").first()
    emr.signature_image = signature
    emr.signed_at = timezone.now()
    emr.signed_by_name = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    emr.signed_by_license = license.license_number if license else ""
    emr.save()
    record_revision(emr, EmrRevision.Kind.SIGNED, request.user)

    doctor_label = emr.signed_by_name
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="Medical record signed",
        body=f"{doctor_label} signed and finalized your medical record.",
        link="/patient-profile?tab=notes",
    )

    return emr


@router.post("/emr/{id}/amendments", response=EmrOutSchema)
def amend_emr(request, id: int, data: EmrAmendmentSchema):
    """Corrects a signed record. The original signature stays; the record
    shows it was amended, by whom and why, and every version is kept."""
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")
    if not emr.signed_at:
        raise HttpError(400, "This record is still a draft. Edit it directly; amendments are for signed records.")
    reason = (data.reason or "").strip()
    if not reason:
        raise HttpError(400, "Say why you're amending this record.")
    _check_severity(data)
    if data.diagnosis is not None and not data.diagnosis.strip():
        raise HttpError(400, "A signed record needs a diagnosis.")

    with transaction.atomic():
        changed = _apply_emr_changes(emr, data)
        if not changed:
            raise HttpError(400, "Nothing was changed.")
        _mark_amended(emr, request)
        record_revision(emr, EmrRevision.Kind.AMENDED, request.user, reason)
    _sync_history_from_emr(emr, changed, request.user)

    log_activity(
        request.user,
        ActivityLog.Action.AMENDED_MEDICAL_RECORD,
        f"Amended {_record_label(emr)}: {reason}"[:255],
    )
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="Medical record amended",
        body=f"{emr.amended_by_name} amended your signed medical record. Reason: {reason}"[:500],
        link="/patient-profile?tab=notes",
    )
    return emr


@router.get("/emr/{id}/revisions", response=list[EmrRevisionOutSchema])
def list_emr_revisions(request, id: int):
    """Newest first, each with what changed from the version before it.
    Patients see the record from signing on, not the doctor's drafts."""
    emr = _get_accessible_emr(request, id)
    revisions = list(emr.revisions.all())
    previous = None
    for revision in revisions:
        revision.changes = changes_between(previous.snapshot if previous else None, revision.snapshot)
        previous = revision
    if request.user.role == "patient":
        revisions = [r for r in revisions if r.kind in EmrRevision.PATIENT_VISIBLE]
    return list(reversed(revisions))

# Prescriptions
@router.post("/emr/{emr_id}/prescriptions", response=PrescriptionOutSchema)
def add_prescription(request, emr_id: int, data: PrescriptionCreateSchema):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=emr_id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")

    prescription = Prescription.objects.create(
        emr=emr,
        medication_name=data.medication_name,
        dosage=data.dosage,
        frequency=data.frequency,
        duration=data.duration,
        instructions=data.instructions,
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="New prescription added",
        body=f"{doctor_label} prescribed {prescription.medication_name} for you.",
        link=f"/patient-profile?tab=prescription&visit={emr.id}",
    )
    log_activity(
        request.user,
        ActivityLog.Action.UPLOADED_PRESCRIPTION_RESULT,
        f"Uploaded prescription for {prescription.medication_name}",
    )
    _version_for_item_change(request, emr, f"Added prescription: {prescription.medication_name}")

    return prescription

@router.get("/emr/{emr_id}/prescriptions", response=list[PrescriptionOutSchema])
def list_prescriptions(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return _hide_voided_from_patients(request, emr.prescriptions.select_related("emr__doctor__user").order_by("-created_at"))

@router.delete("/prescriptions/{id}")
def delete_prescription(request, id: int):
    doctor = _require_doctor(request)
    prescription = Prescription.objects.filter(id=id, emr__doctor=doctor).first()
    if prescription is None:
        raise HttpError(404, "Prescription not found")
    if prescription.emr.signed_at:
        raise HttpError(409, "This record is signed. Void the prescription instead.")
    emr = prescription.emr
    label = prescription.medication_name
    prescription.delete()
    _version_for_item_change(request, emr, f"Removed prescription {label}")
    return {"success": True}


# Prescriptions uploaded as a picture or a document
@router.post("/emr/{emr_id}/prescription-files", response=PrescriptionFileOutSchema)
def upload_prescription_file(request, emr_id: int, file: UploadedFile = File(...)):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=emr_id, doctor=doctor).select_related("doctor__user", "patient__user").first()
    if emr is None:
        raise HttpError(404, "EMR not found")

    file_type = checked_file_type(file)
    name = (file.name or "prescription").strip()[-255:]
    uploaded = PrescriptionFile(emr=emr, file_name=name, file_type=file_type, file_size=file.size)
    uploaded.file.save(name, file, save=False)
    uploaded.save()

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="New prescription added",
        body=f"{doctor_label} uploaded a prescription for you.",
        link=f"/patient-profile?tab=prescription&visit={emr.id}",
    )
    log_activity(
        request.user,
        ActivityLog.Action.UPLOADED_PRESCRIPTION_RESULT,
        f"Uploaded prescription file {name}"[:255],
    )
    _version_for_item_change(request, emr, f"Uploaded prescription: {name}")
    return uploaded


@router.get("/emr/{emr_id}/prescription-files", response=list[PrescriptionFileOutSchema])
def list_prescription_files(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return _hide_voided_from_patients(request, emr.prescription_files.select_related("emr__doctor__user"))


@router.delete("/prescription-files/{id}")
def delete_prescription_file(request, id: int):
    doctor = _require_doctor(request)
    uploaded = PrescriptionFile.objects.select_related("emr").filter(id=id, emr__doctor=doctor).first()
    if uploaded is None:
        raise HttpError(404, "File not found")
    emr = uploaded.emr
    if emr.signed_at:
        raise HttpError(409, "This record is signed. Void the file instead.")
    label = uploaded.file_name
    uploaded.file.delete(save=False)
    uploaded.delete()
    _version_for_item_change(request, emr, f"Removed uploaded prescription {label}")
    return {"success": True}


@router.post("/prescription-files/{id}/void", response=PrescriptionFileOutSchema)
def void_prescription_file(request, id: int, data: VoidItemSchema):
    return _void_item(request, PrescriptionFile, id, data, "prescription file", ("emr__doctor__user",))


@router.post("/prescriptions/{id}/void", response=PrescriptionOutSchema)
def void_prescription(request, id: int, data: VoidItemSchema):
    return _void_item(request, Prescription, id, data, "prescription", ("emr__doctor__user",))

# Lab requests
_LAB_REQUEST_RELATED = ("emr__doctor__user", "emr__patient__user", "emr__appointment")


@router.post("/emr/{emr_id}/lab-requests", response=LabRequestOutSchema)
def add_lab_request(request, emr_id: int, data: LabRequestCreateSchema):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=emr_id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")

    unknown = [code for code in data.tests if code not in LAB_TESTS]
    if unknown:
        raise HttpError(400, "One of the selected tests isn't on the list. Please refresh and try again.")
    # Keep the catalogue's order and drop repeats.
    tests = [code for code in LAB_TESTS if code in set(data.tests)]
    other_tests = data.other_tests.strip()
    if not tests and not other_tests:
        raise HttpError(400, "Choose at least one test, or type one under Other tests.")
    if data.priority not in LabRequest.Priority.values:
        raise HttpError(400, "Priority must be routine or urgent.")

    lab_request = LabRequest.objects.create(
        emr=emr,
        tests=tests,
        other_tests=other_tests[:255],
        clinical_impression=data.clinical_impression.strip(),
        preparation=data.preparation.strip(),
        priority=data.priority,
    )

    count = len(tests) + (1 if other_tests else 0)
    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="New lab request" if data.priority != "urgent" else "Urgent lab request",
        body=f"{doctor_label} requested {count} lab {'test' if count == 1 else 'tests'} for you.",
        link=f"/patient-profile?tab=labs&item={lab_request.id}",
    )
    _version_for_item_change(request, emr, f"Added lab request {lab_request.reference}")
    return LabRequest.objects.select_related(*_LAB_REQUEST_RELATED).get(id=lab_request.id)


@router.get("/emr/{emr_id}/lab-requests", response=list[LabRequestOutSchema])
def list_lab_requests(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return _hide_voided_from_patients(request, emr.lab_requests.select_related(*_LAB_REQUEST_RELATED))


@router.get("/me/lab-requests", response=list[LabRequestOutSchema])
def list_my_lab_requests(request):
    rows = LabRequest.objects.select_related(*_LAB_REQUEST_RELATED)
    if request.user.role == "doctor":
        return rows.filter(emr__doctor__user=request.user)
    if request.user.role == "patient":
        return rows.filter(emr__patient__user=request.user, voided_at__isnull=True)
    raise HttpError(403, "Not authorized")


@router.delete("/lab-requests/{id}")
def delete_lab_request(request, id: int):
    doctor = _require_doctor(request)
    lab_request = LabRequest.objects.filter(id=id, emr__doctor=doctor).first()
    if lab_request is None:
        raise HttpError(404, "Lab request not found")
    if lab_request.emr.signed_at:
        raise HttpError(409, "This record is signed. Void the lab request instead.")
    emr = lab_request.emr
    label = lab_request.reference
    lab_request.delete()
    _version_for_item_change(request, emr, f"Removed lab request {label}")
    return {"success": True}


@router.post("/lab-requests/{id}/void", response=LabRequestOutSchema)
def void_lab_request(request, id: int, data: VoidItemSchema):
    return _void_item(request, LabRequest, id, data, "lab request", _LAB_REQUEST_RELATED)


# Referrals
_REFERRAL_RELATED = ("emr__doctor__user", "emr__patient__user", "emr__appointment")


@router.post("/emr/{emr_id}/referrals", response=ReferralOutSchema)
def add_referral(request, emr_id: int, data: ReferralCreateSchema):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=emr_id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")

    facility = data.receiving_facility.strip()
    if not facility:
        raise HttpError(400, "Enter where you're referring the patient.")
    if data.category not in Referral.Category.values:
        raise HttpError(400, "Choose Outpatient or Emergency.")
    if any(r not in Referral.REASONS for r in data.reasons):
        raise HttpError(400, "One of the reasons isn't on the list. Please refresh and try again.")
    reasons = [r for r in Referral.REASONS if r in set(data.reasons)]
    if not reasons and not data.reason_details.strip():
        raise HttpError(400, "Choose at least one reason for the referral.")
    contact = data.receiving_contact.strip()
    if contact and not (contact.isdigit() and len(contact) <= 11):
        raise HttpError(400, "The contact number can only have digits, up to 11.")
    referral = Referral.objects.create(
        emr=emr,
        category=data.category,
        receiving_facility=facility[:200],
        receiving_doctor=data.receiving_doctor.strip()[:150],
        receiving_address=data.receiving_address.strip()[:255],
        receiving_contact=contact,
        reasons=reasons,
        reason_details=data.reason_details.strip(),
        working_impression=data.working_impression.strip(),
        chief_complaint=data.chief_complaint.strip(),
        clinical_history=data.clinical_history.strip(),
        treatment_given=data.treatment_given.strip(),
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    emergency = data.category == Referral.Category.EMERGENCY
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="Emergency referral" if emergency else "New referral",
        body=(
            f"{doctor_label} referred you to {facility}."
            + (" Please go as soon as possible." if emergency else " Download the referral form to bring with you.")
        ),
        link=f"/patient-profile?tab=referrals&item={referral.id}",
    )
    _version_for_item_change(request, emr, f"Added referral {referral.reference} to {facility}")
    return Referral.objects.select_related(*_REFERRAL_RELATED).get(id=referral.id)


@router.get("/emr/{emr_id}/referrals", response=list[ReferralOutSchema])
def list_referrals(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return _hide_voided_from_patients(request, emr.referrals.select_related(*_REFERRAL_RELATED))


@router.get("/me/referrals", response=list[ReferralOutSchema])
def list_my_referrals(request):
    rows = Referral.objects.select_related(*_REFERRAL_RELATED)
    if request.user.role == "doctor":
        return rows.filter(emr__doctor__user=request.user)
    if request.user.role == "patient":
        return rows.filter(emr__patient__user=request.user, voided_at__isnull=True)
    raise HttpError(403, "Not authorized")


@router.delete("/referrals/{id}")
def delete_referral(request, id: int):
    doctor = _require_doctor(request)
    referral = Referral.objects.filter(id=id, emr__doctor=doctor).first()
    if referral is None:
        raise HttpError(404, "Referral not found")
    if referral.emr.signed_at:
        raise HttpError(409, "This record is signed. Void the referral instead.")
    emr = referral.emr
    label = referral.reference
    referral.delete()
    _version_for_item_change(request, emr, f"Removed referral {label}")
    return {"success": True}


@router.post("/referrals/{id}/void", response=ReferralOutSchema)
def void_referral(request, id: int, data: VoidItemSchema):
    return _void_item(request, Referral, id, data, "referral", _REFERRAL_RELATED)


# Patients (doctor's own patient list / detail)
@router.get("/patients", response=list[PatientListOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_my_patients(request, search: str = None, status: str = None):
    doctor = _require_doctor(request)
    mine = Appointment.objects.filter(doctor=doctor, patient=OuterRef("pk"))
    qs = (
        Patient.objects.filter(appointments__doctor=doctor)
        .distinct()
        .select_related("user")
        .annotate(
            latest_date=Subquery(mine.order_by("-schedule_date", "-schedule_time").values("schedule_date")[:1]),
            latest_type=Subquery(mine.order_by("-schedule_date", "-schedule_time").values("consultation_type")[:1]),
            appt_count=Count("appointments", filter=Q(appointments__doctor=doctor)),
        )
        .order_by("user__last_name", "user__first_name")
    )

    if search:
        qs = qs.filter(
            Q(user__first_name__icontains=search) | Q(user__last_name__icontains=search)
        )

    if status == "new":
        qs = qs.filter(appt_count=1)
    elif status == "returning":
        qs = qs.filter(appt_count__gt=1)

    return qs

@router.get("/patients/{id}", response=PatientDetailOutSchema)
def get_my_patient(request, id: int):
    doctor = _require_doctor(request)
    patient = (
        Patient.objects.select_related("user")
        .filter(id=id, appointments__doctor=doctor)
        .distinct()
        .first()
    )
    if patient is None:
        raise HttpError(404, "Patient not found")

    patient_name = patient.user.get_full_name() or patient.user.email
    log_activity(
        request.user,
        ActivityLog.Action.VIEWED_MEDICAL_RECORD,
        f"Viewed medical records for {patient_name}".strip(),
    )

    doctor_appointments = Appointment.objects.filter(doctor=doctor, patient=patient)
    last_appointment = doctor_appointments.order_by("-schedule_date", "-schedule_time").first()
    appt_count = doctor_appointments.count()

    latest_emr = (
        Emr.objects.filter(doctor=doctor, patient=patient)
        .select_related("appointment", "doctor__user")
        .order_by("-created_at")
        .first()
    )
    encounters = (
        Emr.objects.filter(doctor=doctor, patient=patient)
        .select_related("appointment")
        .order_by("-created_at")
    )

    return {
        "id": patient.id,
        "first_name": title_case_name(patient.user.first_name),
        "last_name": title_case_name(patient.user.last_name),
        "age": _age_from_dob(patient.user.date_of_birth),
        "gender": patient.user.gender,
        "phone": patient.user.phone,
        "address": patient.user.address,
        "profile_picture": patient.user.profile_picture.url if patient.user.profile_picture else None,
        "status": "New Patient" if appt_count <= 1 else "Returning",
        "last_consultation": last_appointment.schedule_date if last_appointment else None,
        "latest_emr": latest_emr,
        "encounters": list(encounters),
        "prescriptions": (
            list(latest_emr.prescriptions.filter(voided_at__isnull=True).select_related("emr__doctor__user"))
            if latest_emr else []
        ),
    }


# ---------------------------------------------------------------------------
# Prescription templates — each doctor's own reusable sets of medicines
# ("My Prescriptions"). Choices and validation: prescription_options.py.
# ---------------------------------------------------------------------------
def _template_or_404(doctor, id):
    template = PrescriptionTemplate.objects.prefetch_related("items").filter(id=id, doctor=doctor).first()
    if template is None:
        raise HttpError(404, "Template not found")
    return template


def _clean_template_input(doctor, data, exclude_id=None):
    try:
        name, condition, notes = clean_template(data.name, data.condition, data.notes)
        items = clean_items([item.dict() for item in data.items])
    except TemplateError as err:
        raise HttpError(400, str(err))
    taken = PrescriptionTemplate.objects.filter(doctor=doctor, name__iexact=name).exclude(id=exclude_id).exists()
    if taken:
        raise HttpError(409, f'You already have a template named "{name}". Choose another name.')
    return name, condition, notes, items


def _save_template_items(template, items):
    template.items.all().delete()
    PrescriptionTemplateItem.objects.bulk_create(
        [PrescriptionTemplateItem(template=template, position=i, **line) for i, line in enumerate(items)]
    )


@router.get("/prescription-templates", response=list[PrescriptionTemplateOutSchema])
def list_prescription_templates(request, search: str = "", favorites: bool = False):
    doctor = _require_doctor(request)
    qs = PrescriptionTemplate.objects.filter(doctor=doctor).prefetch_related("items")
    term = clean_text(search)
    if term:
        qs = qs.filter(
            Q(name__icontains=term) | Q(condition__icontains=term) | Q(items__medication_name__icontains=term)
        ).distinct()
    if favorites:
        qs = qs.filter(is_favorite=True)
    return qs


@router.post("/prescription-templates", response=PrescriptionTemplateOutSchema)
def create_prescription_template(request, data: PrescriptionTemplateInSchema):
    doctor = _require_doctor(request)
    name, condition, notes, items = _clean_template_input(doctor, data)
    with transaction.atomic():
        template = PrescriptionTemplate.objects.create(
            doctor=doctor, name=name, condition=condition, notes=notes,
            adult_only=data.adult_only, is_favorite=data.is_favorite,
        )
        _save_template_items(template, items)
    return _template_or_404(doctor, template.id)


@router.get("/prescription-templates/{id}", response=PrescriptionTemplateOutSchema)
def get_prescription_template(request, id: int):
    return _template_or_404(_require_doctor(request), id)


@router.put("/prescription-templates/{id}", response=PrescriptionTemplateOutSchema)
def update_prescription_template(request, id: int, data: PrescriptionTemplateInSchema):
    doctor = _require_doctor(request)
    template = _template_or_404(doctor, id)
    name, condition, notes, items = _clean_template_input(doctor, data, exclude_id=template.id)
    with transaction.atomic():
        template.name, template.condition, template.notes = name, condition, notes
        template.adult_only, template.is_favorite = data.adult_only, data.is_favorite
        template.save()
        _save_template_items(template, items)
    return _template_or_404(doctor, template.id)


@router.delete("/prescription-templates/{id}")
def delete_prescription_template(request, id: int):
    _template_or_404(_require_doctor(request), id).delete()
    return {"success": True}


@router.post("/prescription-templates/{id}/duplicate", response=PrescriptionTemplateOutSchema)
def duplicate_prescription_template(request, id: int):
    doctor = _require_doctor(request)
    source = _template_or_404(doctor, id)
    taken = {n.lower() for n in PrescriptionTemplate.objects.filter(doctor=doctor).values_list("name", flat=True)}
    copy_number = 1
    while True:
        suffix = " (copy)" if copy_number == 1 else f" (copy {copy_number})"
        name = source.name[: 80 - len(suffix)].rstrip() + suffix
        if name.lower() not in taken:
            break
        copy_number += 1
    with transaction.atomic():
        copy = PrescriptionTemplate.objects.create(
            doctor=doctor, name=name, condition=source.condition, notes=source.notes,
            adult_only=source.adult_only, is_favorite=False,
        )
        PrescriptionTemplateItem.objects.bulk_create([
            PrescriptionTemplateItem(
                template=copy, position=item.position, medication_name=item.medication_name,
                dose_amount=item.dose_amount, dose_unit=item.dose_unit, frequency=item.frequency,
                duration_value=item.duration_value, duration_unit=item.duration_unit, instructions=item.instructions,
            )
            for item in source.items.all()
        ])
    return _template_or_404(doctor, copy.id)


@router.post("/prescription-templates/{id}/favorite", response=PrescriptionTemplateOutSchema)
def set_prescription_template_favorite(request, id: int, data: TemplateFavoriteSchema):
    doctor = _require_doctor(request)
    template = _template_or_404(doctor, id)
    template.is_favorite = data.is_favorite
    template.save(update_fields=["is_favorite", "updated_at"])
    return template


@router.post("/emr/{emr_id}/prescriptions/from-template", response=list[PrescriptionOutSchema])
def add_prescriptions_from_template(request, emr_id: int, data: ApplyTemplateSchema):
    """Adds the medicines of a template, as the doctor reviewed them for this
    patient, in one go: one notification and one entry in the record's
    history (an amendment if the record is signed), not one per medicine."""
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=emr_id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")
    template = None
    if data.template_id is not None:
        template = PrescriptionTemplate.objects.filter(id=data.template_id, doctor=doctor).first()
        if template is None:
            raise HttpError(404, "Template not found")
    try:
        lines = clean_items([item.dict() for item in data.items])
    except TemplateError as err:
        raise HttpError(400, str(err))

    with transaction.atomic():
        created = [Prescription.objects.create(emr=emr, **as_prescription(line)) for line in lines]

    names = [p.medication_name for p in created]
    listed = names[0] if len(names) == 1 else ", ".join(names[:-1]) + f" and {names[-1]}"
    source = f' from template "{template.name}"' if template else ""
    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="New prescription added" if len(names) == 1 else "New prescriptions added",
        body=f"{doctor_label} prescribed {listed} for you."[:500],
        link=f"/patient-profile?tab=prescription&visit={emr.id}",
    )
    log_activity(
        request.user,
        ActivityLog.Action.UPLOADED_PRESCRIPTION_RESULT,
        f"Uploaded prescriptions{source}: {', '.join(names)}"[:255],
    )
    _version_for_item_change(request, emr, f"Added prescriptions{source}: {', '.join(names)}"[:500])
    return Prescription.objects.filter(id__in=[p.id for p in created]).select_related("emr__doctor__user").order_by("id")

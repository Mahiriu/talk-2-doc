from ninja import Router, File
from ninja.files import UploadedFile
from ninja.errors import HttpError
from ninja.pagination import paginate, PageNumberPagination
from core.auth import JWTAuth
from django.db.models import Count, OuterRef, Q, Subquery
from django.utils import timezone
from appointments.models import Appointment
from accounts.models import Doctor, Patient
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from .models import Emr, Prescription, PatientHealthHistory, LabRequest, Referral
from .lab_tests import LAB_TESTS
from .schemas import (
    EmrCreateSchema, EmrUpdateSchema, EmrOutSchema,
    PrescriptionCreateSchema, PrescriptionOutSchema,
    LabRequestCreateSchema, LabRequestOutSchema,
    ReferralCreateSchema, ReferralOutSchema,
    PatientListOutSchema, PatientDetailOutSchema,
    PatientHealthHistoryInSchema, PatientHealthHistoryOutSchema,
    _age_from_dob,
)
from core.encryption import encrypt_value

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
PATCH  /emr/{id}                         - doctor updates an EMR (bumps current_version)

POST   /emr/{emr_id}/prescriptions       - doctor adds a prescription to an EMR
GET    /emr/{emr_id}/prescriptions       - list prescriptions for an EMR
DELETE /prescriptions/{id}               - doctor removes a prescription

POST   /emr/{emr_id}/lab-requests        - doctor requests lab tests for an EMR's patient
GET    /emr/{emr_id}/lab-requests        - list lab requests for an EMR
GET    /me/lab-requests                  - list my lab requests (doctor or patient)
DELETE /lab-requests/{id}                - doctor removes a lab request

POST   /emr/{emr_id}/referrals           - doctor refers the EMR's patient elsewhere
GET    /emr/{emr_id}/referrals           - list referrals for an EMR
GET    /me/referrals                     - list my referrals (doctor or patient)
DELETE /referrals/{id}                   - doctor removes a referral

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

    raise HttpError(403, "Not authorized")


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

    history, _ = PatientHealthHistory.objects.update_or_create(
        patient=patient,
        doctor=doctor,
        defaults=history_fields,
    )

    # Sync into any active unsigned draft EMRs between this patient and doctor
    draft_emrs = Emr.objects.filter(patient=patient, doctor=doctor, signed_at__isnull=True)
    for draft in draft_emrs:
        for k, v in history_fields.items():
            setattr(draft, k, v)
        draft.save()

    return history

# EMR
@router.post("/emr", response=EmrOutSchema)
def create_emr(request, data: EmrCreateSchema):
    doctor = _require_doctor(request)

    if data.hpi_severity is not None and not (1 <= data.hpi_severity <= 10):
        raise HttpError(400, "Severity must be between 1 and 10")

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
    if "notes" in fields and fields["notes"]:
        fields["notes"] = encrypt_value(fields["notes"])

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
        **fields,
    )

    PatientHealthHistory.objects.update_or_create(
        patient=patient,
        doctor=doctor,
        defaults={
            "pharmacy": emr.pharmacy,
            "room": emr.room,
            "is_pregnant": emr.is_pregnant,
            "is_breastfeeding": emr.is_breastfeeding,
            "lmp": emr.lmp,
            "allergies": emr.allergies,
            "nkda": emr.nkda,
            "past_medical_surgical": emr.past_medical_surgical,
            "social_history": emr.social_history,
        },
    )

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

@router.patch("/emr/{id}", response=EmrOutSchema)
def update_emr(request, id: int, data: EmrUpdateSchema):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")

    if data.hpi_severity is not None and not (1 <= data.hpi_severity <= 10):
        raise HttpError(400, "Severity must be between 1 and 10")

    for name in _DIRECT_EMR_FIELDS:
        value = getattr(data, name)
        if value is not None:
            if name == "notes" and value:
                value = encrypt_value(value)
            setattr(emr, name, value)
    if data.visit_date is not None:
        emr.visit_date = data.visit_date
    if data.social_history is not None:
        emr.social_history = data.social_history.dict()
    emr.current_version += 1
    emr.save()

    PatientHealthHistory.objects.update_or_create(
        patient=emr.patient,
        doctor=emr.doctor,
        defaults={
            "pharmacy": emr.pharmacy,
            "room": emr.room,
            "is_pregnant": emr.is_pregnant,
            "is_breastfeeding": emr.is_breastfeeding,
            "lmp": emr.lmp,
            "allergies": emr.allergies,
            "nkda": emr.nkda,
            "past_medical_surgical": emr.past_medical_surgical,
            "social_history": emr.social_history,
        },
    )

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

    if not signature.content_type or not signature.content_type.startswith("image/"):
        raise HttpError(400, "Signature must be an image")

    license = doctor.licenses.order_by("-created_at").first()
    emr.signature_image = signature
    emr.signed_at = timezone.now()
    emr.signed_by_name = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    emr.signed_by_license = license.license_number if license else ""
    emr.current_version += 1
    emr.save()

    doctor_label = emr.signed_by_name
    notify(
        recipient=emr.patient.user,
        notification_type=Notification.NotificationType.MEDICAL_RECORD_UPDATED,
        title="Medical record signed",
        body=f"{doctor_label} signed and finalized your medical record.",
        link="/patient-profile?tab=notes",
    )

    return emr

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

    return prescription

@router.get("/emr/{emr_id}/prescriptions", response=list[PrescriptionOutSchema])
def list_prescriptions(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return emr.prescriptions.select_related("emr__doctor__user").order_by("-created_at")

@router.delete("/prescriptions/{id}")
def delete_prescription(request, id: int):
    doctor = _require_doctor(request)
    prescription = Prescription.objects.filter(id=id, emr__doctor=doctor).first()
    if prescription is None:
        raise HttpError(404, "Prescription not found")
    prescription.delete()
    return {"success": True}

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
    return LabRequest.objects.select_related(*_LAB_REQUEST_RELATED).get(id=lab_request.id)


@router.get("/emr/{emr_id}/lab-requests", response=list[LabRequestOutSchema])
def list_lab_requests(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return emr.lab_requests.select_related(*_LAB_REQUEST_RELATED)


@router.get("/me/lab-requests", response=list[LabRequestOutSchema])
def list_my_lab_requests(request):
    rows = LabRequest.objects.select_related(*_LAB_REQUEST_RELATED)
    if request.user.role == "doctor":
        return rows.filter(emr__doctor__user=request.user)
    if request.user.role == "patient":
        return rows.filter(emr__patient__user=request.user)
    raise HttpError(403, "Not authorized")


@router.delete("/lab-requests/{id}")
def delete_lab_request(request, id: int):
    doctor = _require_doctor(request)
    lab_request = LabRequest.objects.filter(id=id, emr__doctor=doctor).first()
    if lab_request is None:
        raise HttpError(404, "Lab request not found")
    lab_request.delete()
    return {"success": True}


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
    return Referral.objects.select_related(*_REFERRAL_RELATED).get(id=referral.id)


@router.get("/emr/{emr_id}/referrals", response=list[ReferralOutSchema])
def list_referrals(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return emr.referrals.select_related(*_REFERRAL_RELATED)


@router.get("/me/referrals", response=list[ReferralOutSchema])
def list_my_referrals(request):
    rows = Referral.objects.select_related(*_REFERRAL_RELATED)
    if request.user.role == "doctor":
        return rows.filter(emr__doctor__user=request.user)
    if request.user.role == "patient":
        return rows.filter(emr__patient__user=request.user)
    raise HttpError(403, "Not authorized")


@router.delete("/referrals/{id}")
def delete_referral(request, id: int):
    doctor = _require_doctor(request)
    referral = Referral.objects.filter(id=id, emr__doctor=doctor).first()
    if referral is None:
        raise HttpError(404, "Referral not found")
    referral.delete()
    return {"success": True}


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
        "first_name": patient.user.first_name,
        "last_name": patient.user.last_name,
        "age": _age_from_dob(patient.user.date_of_birth),
        "gender": patient.user.gender,
        "phone": patient.user.phone,
        "address": patient.user.address,
        "profile_picture": patient.user.profile_picture.url if patient.user.profile_picture else None,
        "status": "New Patient" if appt_count <= 1 else "Returning",
        "last_consultation": last_appointment.schedule_date if last_appointment else None,
        "latest_emr": latest_emr,
        "encounters": list(encounters),
        "prescriptions": list(latest_emr.prescriptions.select_related("emr__doctor__user")) if latest_emr else [],
    }

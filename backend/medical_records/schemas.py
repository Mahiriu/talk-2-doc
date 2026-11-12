from ninja import Schema
from datetime import date, datetime
from core.text import mask_phone, title_case_name


def _age_from_dob(dob):
    if dob is None:
        return None
    today = date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


# Social history — nested shape stored as JSON on Emr.
class SocialHistorySchema(Schema):
    tobacco_packs_per_day: str = ""
    tobacco_years: str = ""
    alcohol_drinks_per: str = ""
    alcohol_period: str = ""  # "day" or "month"
    drugs: str = ""


# Review of systems checklist — see medical_records/review_of_systems.py.
class RosChecklistSchema(Schema):
    positive: dict[str, list[str]] = {}
    normal: list[str] = []


class PatientHealthHistoryInSchema(Schema):
    doctor_id: int | None = None
    patient_id: int | None = None
    pharmacy: str = ""
    room: str = ""
    is_pregnant: bool | None = None
    is_breastfeeding: bool | None = None
    lmp: date | None = None
    allergies: str = ""
    nkda: bool = False
    past_medical_surgical: str = ""
    social_history: SocialHistorySchema = SocialHistorySchema()


class PatientHealthHistoryOutSchema(Schema):
    id: int
    patient_id: int
    doctor_id: int
    pharmacy: str
    room: str
    is_pregnant: bool | None
    is_breastfeeding: bool | None
    lmp: date | None
    allergies: str
    nkda: bool
    past_medical_surgical: str
    social_history: SocialHistorySchema
    updated_at: datetime


# EMR
class EmrCreateSchema(Schema):
    # Exactly one of these must be given — appointment_id for the existing
    # "write up this specific booked visit" flow, patient_id for a
    # standalone record (doctor's "Add EMR" with no meeting, or an AI Scribe
    # insert). See create_emr.
    appointment_id: int | None = None
    patient_id: int | None = None
    name: str = ""
    visit_date: date | None = None
    patient_type: str = ""
    facility: str = ""
    room: str = ""
    pharmacy: str = ""
    is_pregnant: bool | None = None
    is_breastfeeding: bool | None = None
    lmp: date | None = None
    chief_complaint: str = ""
    hpi_onset: str = ""
    hpi_description: str = ""
    hpi_severity: int | None = None
    hpi_worse_when: str = ""
    hpi_better_when: str = ""
    allergies: str = ""
    nkda: bool = False
    past_medical_surgical: str = ""
    review_of_systems: str = ""
    ros_checklist: RosChecklistSchema = RosChecklistSchema()
    social_history: SocialHistorySchema = SocialHistorySchema()
    diagnosis: str = ""
    notes: str = ""

class EmrUpdateSchema(Schema):
    name: str | None = None
    visit_date: date | None = None
    patient_type: str | None = None
    facility: str | None = None
    room: str | None = None
    pharmacy: str | None = None
    is_pregnant: bool | None = None
    is_breastfeeding: bool | None = None
    lmp: date | None = None
    chief_complaint: str | None = None
    hpi_onset: str | None = None
    hpi_description: str | None = None
    hpi_severity: int | None = None
    hpi_worse_when: str | None = None
    hpi_better_when: str | None = None
    allergies: str | None = None
    nkda: bool | None = None
    past_medical_surgical: str | None = None
    review_of_systems: str | None = None
    ros_checklist: RosChecklistSchema | None = None
    social_history: SocialHistorySchema | None = None
    diagnosis: str | None = None
    notes: str | None = None


# A correction to a signed record: any of the update fields, plus why.
class EmrAmendmentSchema(EmrUpdateSchema):
    reason: str


class VoidItemSchema(Schema):
    reason: str


class RevisionChangeSchema(Schema):
    field: str
    label: str
    before: str
    after: str


class EmrRevisionOutSchema(Schema):
    id: int
    version: int
    kind: str
    kind_label: str
    reason: str
    changed_by_name: str
    created_at: datetime
    changes: list[RevisionChangeSchema] = []

    @staticmethod
    def resolve_kind_label(obj):
        return obj.get_kind_display()


class HealthHistoryChangeOutSchema(Schema):
    id: int
    field: str
    field_label: str
    old_value: str
    new_value: str
    source: str
    source_label: str
    changed_by_name: str
    created_at: datetime

    @staticmethod
    def resolve_field_label(obj):
        from .versions import FIELD_LABELS
        return FIELD_LABELS.get(obj.field, obj.field)

    @staticmethod
    def resolve_source_label(obj):
        return obj.get_source_display()

from core.encryption import decrypt_value

class EmrOutSchema(Schema):
    id: int
    appointment_id: int | None
    doctor_id: int
    doctor_name: str
    doctor_license_number: str
    doctor_ptr_number: str = ""
    patient_id: int
    patient_name: str
    patient_birthdate: date | None
    patient_age: int | None
    patient_gender: str
    name: str
    visit_date: date | None
    patient_type: str
    facility: str
    room: str
    pharmacy: str
    is_pregnant: bool | None
    is_breastfeeding: bool | None
    lmp: date | None
    chief_complaint: str
    hpi_onset: str
    hpi_description: str
    hpi_severity: int | None
    hpi_worse_when: str
    hpi_better_when: str
    allergies: str
    nkda: bool
    past_medical_surgical: str
    review_of_systems: str
    ros_checklist: RosChecklistSchema
    social_history: SocialHistorySchema
    diagnosis: str
    notes: str
    signature_url: str | None
    signed_at: datetime | None
    signed_by_name: str
    signed_by_license: str
    amended_at: datetime | None
    amended_by_name: str
    amended_by_license: str
    current_version: int
    created_at: datetime
    updated_at: datetime

    @staticmethod
    def resolve_chief_complaint(obj):
        return decrypt_value(obj.chief_complaint)

    @staticmethod
    def resolve_hpi_description(obj):
        return decrypt_value(obj.hpi_description)

    @staticmethod
    def resolve_review_of_systems(obj):
        return decrypt_value(obj.review_of_systems)

    @staticmethod
    def resolve_diagnosis(obj):
        return decrypt_value(obj.diagnosis)

    @staticmethod
    def resolve_notes(obj):
        return decrypt_value(obj.notes)

    @staticmethod
    def resolve_doctor_name(obj):
        return title_case_name(f"Dr. {obj.doctor.user.first_name} {obj.doctor.user.last_name}")

    @staticmethod
    def resolve_doctor_license_number(obj):
        license = obj.doctor.licenses.order_by("-created_at").first()
        return license.license_number if license else ""

    @staticmethod
    def resolve_doctor_ptr_number(obj):
        license = obj.doctor.licenses.order_by("-created_at").first()
        return license.registration_number if (license and license.registration_number) else ""

    @staticmethod
    def resolve_patient_name(obj):
        return title_case_name(f"{obj.patient.user.first_name} {obj.patient.user.last_name}")

    @staticmethod
    def resolve_patient_birthdate(obj):
        return obj.patient.user.date_of_birth

    @staticmethod
    def resolve_patient_age(obj):
        return _age_from_dob(obj.patient.user.date_of_birth)

    @staticmethod
    def resolve_patient_gender(obj):
        return obj.patient.user.gender

    @staticmethod
    def resolve_signature_url(obj):
        return obj.signature_image.url if obj.signature_image else None

# Prescription
class PrescriptionCreateSchema(Schema):
    medication_name: str
    dosage: str
    frequency: str
    duration: str
    instructions: str = ""

class PrescriptionOutSchema(Schema):
    id: int
    emr_id: int
    doctor_name: str
    medication_name: str
    dosage: str
    frequency: str
    duration: str
    instructions: str
    voided_at: datetime | None
    void_reason: str
    created_at: datetime

    @staticmethod
    def resolve_doctor_name(obj):
        return f"Dr. {obj.emr.doctor.user.first_name} {obj.emr.doctor.user.last_name}".strip()


class PrescriptionFileOutSchema(Schema):
    id: int
    emr_id: int
    doctor_name: str
    file_name: str
    file_type: str
    file_size: int
    is_image: bool
    url: str
    voided_at: datetime | None
    void_reason: str
    created_at: datetime

    @staticmethod
    def resolve_doctor_name(obj):
        return title_case_name(f"Dr. {obj.emr.doctor.user.first_name} {obj.emr.doctor.user.last_name}")

    @staticmethod
    def resolve_is_image(obj):
        return obj.file_type.startswith("image/")

    @staticmethod
    def resolve_url(obj):
        return obj.file.url


# Lab requests
class LabRequestCreateSchema(Schema):
    tests: list[str] = []
    other_tests: str = ""
    clinical_impression: str = ""
    preparation: str = ""
    priority: str = "routine"


class LabRequestOutSchema(Schema):
    id: int
    reference: str
    emr_id: int
    visit_date: date | None
    doctor_name: str
    doctor_license_number: str
    doctor_ptr_number: str
    patient_name: str
    patient_age: int | None
    patient_gender: str
    patient_birthdate: date | None
    tests: list[str]
    test_labels: list[str]
    other_tests: str
    clinical_impression: str
    preparation: str
    priority: str
    signature_url: str | None
    signed_at: datetime | None
    voided_at: datetime | None
    void_reason: str
    created_at: datetime

    @staticmethod
    def resolve_visit_date(obj):
        return obj.emr.visit_date or (obj.emr.appointment.schedule_date if obj.emr.appointment_id else None)

    @staticmethod
    def resolve_doctor_name(obj):
        u = obj.emr.doctor.user
        return title_case_name(f"Dr. {u.first_name} {u.last_name}")

    @staticmethod
    def resolve_doctor_license_number(obj):
        lic = obj.emr.doctor.licenses.order_by("-created_at").first()
        return lic.license_number if lic else ""

    @staticmethod
    def resolve_doctor_ptr_number(obj):
        lic = obj.emr.doctor.licenses.order_by("-created_at").first()
        return lic.registration_number if (lic and lic.registration_number) else ""

    @staticmethod
    def resolve_patient_name(obj):
        u = obj.emr.patient.user
        return title_case_name(f"{u.first_name} {u.last_name}")

    @staticmethod
    def resolve_patient_age(obj):
        return _age_from_dob(obj.emr.patient.user.date_of_birth)

    @staticmethod
    def resolve_patient_gender(obj):
        return obj.emr.patient.user.gender or ""

    @staticmethod
    def resolve_patient_birthdate(obj):
        return obj.emr.patient.user.date_of_birth

    @staticmethod
    def resolve_test_labels(obj):
        from .lab_tests import test_labels
        return test_labels(obj.tests)

    @staticmethod
    def resolve_signature_url(obj):
        return obj.emr.signature_image.url if obj.emr.signature_image else None

    @staticmethod
    def resolve_signed_at(obj):
        return obj.emr.signed_at


# Referrals
class ReferralCreateSchema(Schema):
    category: str = "outpatient"
    receiving_facility: str
    receiving_doctor: str = ""
    receiving_address: str = ""
    receiving_contact: str = ""
    reasons: list[str] = []
    reason_details: str = ""
    working_impression: str = ""
    chief_complaint: str = ""
    clinical_history: str = ""
    treatment_given: str = ""


class ReferralOutSchema(Schema):
    id: int
    reference: str
    emr_id: int
    visit_date: date | None
    category: str
    receiving_facility: str
    receiving_doctor: str
    receiving_address: str
    receiving_contact: str
    reasons: list[str]
    reason_labels: list[str]
    reason_details: str
    working_impression: str
    chief_complaint: str
    clinical_history: str
    treatment_given: str
    # referring side
    doctor_name: str
    doctor_specialization: str
    doctor_facility: str
    doctor_facility_location: str
    doctor_contact: str
    doctor_license_number: str
    # patient
    patient_name: str
    patient_age: int | None
    patient_gender: str
    patient_birthdate: date | None
    patient_address: str
    patient_contact: str
    signature_url: str | None
    signed_at: datetime | None
    voided_at: datetime | None
    void_reason: str
    created_at: datetime

    @staticmethod
    def resolve_visit_date(obj):
        return obj.emr.visit_date or (obj.emr.appointment.schedule_date if obj.emr.appointment_id else None)

    @staticmethod
    def resolve_reason_labels(obj):
        return [obj.REASONS[r] for r in obj.reasons if r in obj.REASONS]

    @staticmethod
    def resolve_doctor_name(obj):
        u = obj.emr.doctor.user
        return title_case_name(f"Dr. {u.first_name} {u.last_name}")

    @staticmethod
    def resolve_doctor_specialization(obj):
        return (obj.emr.doctor.specialization or "").split(",")[0].strip()

    @staticmethod
    def resolve_doctor_facility(obj):
        return obj.emr.doctor.hospital_name or "Talk2Doc teleconsultation"

    @staticmethod
    def resolve_doctor_facility_location(obj):
        return obj.emr.doctor.practice_location or ""

    @staticmethod
    def resolve_doctor_contact(obj):
        # Masked, like the patient's number in the room: consultations happen in
        # the app, so the doctor's personal number never leaves the server.
        return mask_phone(obj.emr.doctor.user.phone) or obj.emr.doctor.user.email

    @staticmethod
    def resolve_doctor_license_number(obj):
        lic = obj.emr.doctor.licenses.order_by("-created_at").first()
        return lic.license_number if lic else ""

    @staticmethod
    def resolve_patient_name(obj):
        u = obj.emr.patient.user
        return title_case_name(f"{u.first_name} {u.last_name}")

    @staticmethod
    def resolve_patient_age(obj):
        return _age_from_dob(obj.emr.patient.user.date_of_birth)

    @staticmethod
    def resolve_patient_gender(obj):
        return obj.emr.patient.user.gender or ""

    @staticmethod
    def resolve_patient_birthdate(obj):
        return obj.emr.patient.user.date_of_birth

    @staticmethod
    def resolve_patient_address(obj):
        return obj.emr.patient.user.address or ""

    @staticmethod
    def resolve_patient_contact(obj):
        return obj.emr.patient.user.phone or ""

    @staticmethod
    def resolve_signature_url(obj):
        return obj.emr.signature_image.url if obj.emr.signature_image else None

    @staticmethod
    def resolve_signed_at(obj):
        return obj.emr.signed_at


# The doctor's PDF copy of a signed record (GET /emr/{id}/export).
class EmrExportVisitSchema(Schema):
    id: int
    visit_date: date | None
    title: str
    diagnosis: str
    medicines: list[str]

    @staticmethod
    def resolve_visit_date(obj):
        if obj.visit_date:
            return obj.visit_date
        return obj.appointment.schedule_date if obj.appointment_id else obj.signed_at.date()

    @staticmethod
    def resolve_title(obj):
        return obj.name or (obj.appointment.consultation_type if obj.appointment_id else "")

    @staticmethod
    def resolve_diagnosis(obj):
        return decrypt_value(obj.diagnosis)

    @staticmethod
    def resolve_medicines(obj):
        return [
            " ".join(part for part in (rx.medication_name, rx.dosage) if part)
            for rx in obj.prescriptions.all()
            if rx.voided_at is None
        ]


class EmrExportOutSchema(Schema):
    emr: EmrOutSchema
    visit_date: date | None
    consultation_type: str
    doctor_specialization: str
    doctor_facility: str
    prescriptions: list[PrescriptionOutSchema]
    prescription_files: list[PrescriptionFileOutSchema]
    lab_requests: list[LabRequestOutSchema]
    referrals: list[ReferralOutSchema]
    revisions: list[EmrRevisionOutSchema]
    health_history: PatientHealthHistoryOutSchema | None
    other_visits: list[EmrExportVisitSchema]
    generated_at: datetime


# Patients (doctor's own patient list / detail)
class PatientListOutSchema(Schema):
    id: int
    ref: str
    first_name: str
    last_name: str
    age: int | None
    profile_picture: str | None
    status: str
    latest_date: date | None
    latest_type: str | None

    @staticmethod
    def resolve_ref(obj):
        return f"{obj.id:06d}"

    @staticmethod
    def resolve_first_name(obj):
        return title_case_name(obj.user.first_name)

    @staticmethod
    def resolve_last_name(obj):
        return title_case_name(obj.user.last_name)

    @staticmethod
    def resolve_age(obj):
        return _age_from_dob(obj.user.date_of_birth)

    @staticmethod
    def resolve_profile_picture(obj):
        if not obj.user.profile_picture:
            return None
        # A Google sign-in stores the photo as a full URL, not an uploaded
        # file — same handling as the other profile-picture resolvers.
        val = str(obj.user.profile_picture)
        if val.startswith("http"):
            return val
        return obj.user.profile_picture.url

    @staticmethod
    def resolve_status(obj):
        return "New Patient" if getattr(obj, "appt_count", 0) <= 1 else "Returning"


class EncounterOutSchema(Schema):
    id: int
    appointment_id: int | None
    name: str
    consultation_type: str
    schedule_date: date | None
    diagnosis: str
    current_version: int
    signed_at: datetime | None
    amended_at: datetime | None

    # Standalone EMRs (appointment is None — see medical_records.api.create_emr)
    # have no consultation_type/schedule_date of their own, so this and
    # resolve_schedule_date below fall back to the record's own name/visit_date.
    @staticmethod
    def resolve_consultation_type(obj):
        return obj.appointment.consultation_type if obj.appointment_id else (obj.name or "Standalone Record")

    @staticmethod
    def resolve_schedule_date(obj):
        return obj.appointment.schedule_date if obj.appointment_id else obj.visit_date

    @staticmethod
    def resolve_diagnosis(obj):
        return decrypt_value(obj.diagnosis)


class PatientDetailOutSchema(Schema):
    id: int
    first_name: str
    last_name: str
    age: int | None
    gender: str
    phone: str
    address: str
    profile_picture: str | None
    status: str
    last_consultation: date | None
    latest_emr: EmrOutSchema | None
    encounters: list[EncounterOutSchema]
    prescriptions: list[PrescriptionOutSchema]


# Prescription templates. Numbers arrive as text or numbers so a bad value
# gets prescription_options.py's plain message instead of a generic 422.
class TemplateItemInSchema(Schema):
    medication_name: str = ""
    dose_amount: float | str | None = None
    dose_unit: str = ""
    frequency: str = ""
    duration_value: int | str | None = None
    duration_unit: str = ""
    instructions: str = ""


class PrescriptionTemplateInSchema(Schema):
    name: str = ""
    condition: str = ""
    notes: str = ""
    adult_only: bool = False
    is_favorite: bool = False
    items: list[TemplateItemInSchema] = []


class TemplateFavoriteSchema(Schema):
    is_favorite: bool


class ApplyTemplateSchema(Schema):
    # The template the lines came from (for the record's history), and the
    # lines as the doctor reviewed them for this patient.
    template_id: int | None = None
    items: list[TemplateItemInSchema] = []


class PrescriptionTemplateItemOutSchema(Schema):
    id: int
    position: int
    medication_name: str
    dose_amount: str
    dose_unit: str
    frequency: str
    duration_value: int
    duration_unit: str
    instructions: str
    # How it reads on a prescription: "500 mg", "Twice a day", "7 days".
    dose_text: str
    frequency_label: str
    duration_text: str

    @staticmethod
    def resolve_dose_amount(obj):
        from .prescription_options import _number
        return _number(obj.dose_amount)

    @staticmethod
    def resolve_dose_text(obj):
        from .prescription_options import dose_text
        return dose_text(obj.dose_amount, obj.dose_unit)

    @staticmethod
    def resolve_frequency_label(obj):
        from .prescription_options import FREQUENCIES
        return FREQUENCIES.get(obj.frequency, obj.frequency)

    @staticmethod
    def resolve_duration_text(obj):
        from .prescription_options import duration_text
        return duration_text(obj.duration_value, obj.duration_unit)


class PrescriptionTemplateOutSchema(Schema):
    id: int
    name: str
    condition: str
    notes: str
    adult_only: bool
    is_favorite: bool
    created_at: datetime
    updated_at: datetime
    items: list[PrescriptionTemplateItemOutSchema]

    @staticmethod
    def resolve_items(obj):
        return list(obj.items.all())

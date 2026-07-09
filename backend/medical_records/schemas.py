from ninja import Schema
from datetime import date, datetime


def _age_from_dob(dob):
    if dob is None:
        return None
    today = date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


# EMR
class EmrCreateSchema(Schema):
    appointment_id: int
    diagnosis: str = ""
    treatment_plan: str = ""
    notes: str = ""

class EmrUpdateSchema(Schema):
    diagnosis: str | None = None
    treatment_plan: str | None = None
    notes: str | None = None

class EmrOutSchema(Schema):
    id: int
    appointment_id: int
    doctor_id: int
    doctor_name: str
    patient_id: int
    diagnosis: str
    treatment_plan: str
    notes: str
    current_version: int
    created_at: datetime
    updated_at: datetime

    @staticmethod
    def resolve_doctor_name(obj):
        return f"Dr. {obj.doctor.user.first_name} {obj.doctor.user.last_name}".strip()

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
    created_at: datetime

    @staticmethod
    def resolve_doctor_name(obj):
        return f"Dr. {obj.emr.doctor.user.first_name} {obj.emr.doctor.user.last_name}".strip()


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
        return obj.user.first_name

    @staticmethod
    def resolve_last_name(obj):
        return obj.user.last_name

    @staticmethod
    def resolve_age(obj):
        return _age_from_dob(obj.user.date_of_birth)

    @staticmethod
    def resolve_profile_picture(obj):
        return obj.user.profile_picture.url if obj.user.profile_picture else None

    @staticmethod
    def resolve_status(obj):
        return "New Patient" if getattr(obj, "appt_count", 0) <= 1 else "Returning"


class EncounterOutSchema(Schema):
    id: int
    appointment_id: int
    consultation_type: str
    schedule_date: date
    diagnosis: str
    current_version: int

    @staticmethod
    def resolve_consultation_type(obj):
        return obj.appointment.consultation_type

    @staticmethod
    def resolve_schedule_date(obj):
        return obj.appointment.schedule_date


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

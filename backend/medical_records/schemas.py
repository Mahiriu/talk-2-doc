from ninja import Schema
from datetime import datetime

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
    patient_id: int
    diagnosis: str
    treatment_plan: str
    notes: str
    current_version: int
    created_at: datetime
    updated_at: datetime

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
    medication_name: str
    dosage: str
    frequency: str
    duration: str
    instructions: str
    created_at: datetime

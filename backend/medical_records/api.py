from ninja import Router
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from appointments.models import Appointment
from .models import Emr, Prescription
from .schemas import (
    EmrCreateSchema, EmrUpdateSchema, EmrOutSchema,
    PrescriptionCreateSchema, PrescriptionOutSchema,
)

"""
API Endpoints

POST   /emr                              - doctor creates an EMR for one of their appointments
GET    /me/emr                           - list my EMRs (doctor or patient)
GET    /emr/{id}                         - view one EMR
PATCH  /emr/{id}                         - doctor updates an EMR (bumps current_version)

POST   /emr/{emr_id}/prescriptions       - doctor adds a prescription to an EMR
GET    /emr/{emr_id}/prescriptions       - list prescriptions for an EMR
DELETE /prescriptions/{id}               - doctor removes a prescription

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

# EMR
@router.post("/emr", response=EmrOutSchema)
def create_emr(request, data: EmrCreateSchema):
    doctor = _require_doctor(request)
    appointment = Appointment.objects.filter(id=data.appointment_id, doctor=doctor).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if hasattr(appointment, "emr"):
        raise HttpError(409, "This appointment already has an EMR")

    emr = Emr.objects.create(
        appointment=appointment,
        doctor=doctor,
        patient=appointment.patient,
        diagnosis=data.diagnosis,
        treatment_plan=data.treatment_plan,
        notes=data.notes,
    )
    return emr

@router.get("/me/emr", response=list[EmrOutSchema])
def list_my_emr(request):
    if request.user.role == "doctor":
        return Emr.objects.filter(doctor__user=request.user).order_by("-created_at")
    return Emr.objects.filter(patient__user=request.user).order_by("-created_at")

@router.get("/emr/{id}", response=EmrOutSchema)
def get_emr(request, id: int):
    return _get_accessible_emr(request, id)

@router.patch("/emr/{id}", response=EmrOutSchema)
def update_emr(request, id: int, data: EmrUpdateSchema):
    doctor = _require_doctor(request)
    emr = Emr.objects.filter(id=id, doctor=doctor).first()
    if emr is None:
        raise HttpError(404, "EMR not found")

    if data.diagnosis is not None:
        emr.diagnosis = data.diagnosis
    if data.treatment_plan is not None:
        emr.treatment_plan = data.treatment_plan
    if data.notes is not None:
        emr.notes = data.notes
    emr.current_version += 1
    emr.save()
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
    return prescription

@router.get("/emr/{emr_id}/prescriptions", response=list[PrescriptionOutSchema])
def list_prescriptions(request, emr_id: int):
    emr = _get_accessible_emr(request, emr_id)
    return emr.prescriptions.order_by("-created_at")

@router.delete("/prescriptions/{id}")
def delete_prescription(request, id: int):
    doctor = _require_doctor(request)
    prescription = Prescription.objects.filter(id=id, emr__doctor=doctor).first()
    if prescription is None:
        raise HttpError(404, "Prescription not found")
    prescription.delete()
    return {"success": True}

from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from accounts.models import Doctor
from .models import Appointment
from .schemas import AppointmentCreateSchema, AppointmentOutSchema


router = Router(auth=JWTAuth())

@router.post("/", response=AppointmentOutSchema)
def create_appointment(request, data: AppointmentCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can book appointments")
    
    doctor = Doctor.objects.filter(id=data.doctor_id, verification_status=True).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    
    appointment = Appointment.objects.create(
        doctor=doctor,
        patient=request.user.patient_profile,
        consultation_type=data.consultation_type,
        schedule_date=data.schedule_date,
        schedule_time=data.schedule_time,
        duration_minutes=data.duration_minutes,
    )

    return appointment


@router.get("/", response=list[AppointmentOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_appointments(request):
    if request.user.role == "doctor":
        return Appointment.objects.filter(doctor__user=request.user).order_by("-schedule_date", "-schedule_time")
    return Appointment.objects.filter(patient__user=request.user).order_by("-schedule_date", "-schedule_time")


@router.get("/{id}", response=AppointmentOutSchema)
def get_appointment(request, id: int):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    else:
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    return appointment

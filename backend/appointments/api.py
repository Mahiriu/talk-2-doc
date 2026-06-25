from datetime import datetime, timedelta
from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from accounts.models import Doctor
from .models import Appointment, AppointmentStatusHistory, Review
from .schemas import( 
    AppointmentCreateSchema, AppointmentOutSchema, AppointmentStatusUpdateSchema,
    AppointmentStatusHistoryOutSchema, ReviewCreateSchema, ReviewOutSchema
)

"""
API Endpoints

POST   /                          - patient books an appointment
GET    /                          - list my appointments (doctor or patient)
GET    /{id}                      - view one appointment
PATCH  /{id}/status                - confirm/cancel/complete an appointment
GET    /{id}/status-history        - view status change history for an appointment
POST   /{id}/review                - patient leaves a review for a completed appointment
GET    /doctors/{doctor_id}/reviews - public: list a doctor's reviews

"""

router = Router(auth=JWTAuth())

# Which statuses an appointment can legally move to, from its current status.
ALLOWED_TRANSITIONS = {
    Appointment.Status.PENDING: {Appointment.Status.CONFIRMED, Appointment.Status.CANCELLED},
    Appointment.Status.CONFIRMED: {Appointment.Status.COMPLETED, Appointment.Status.CANCELLED},
    Appointment.Status.CANCELLED: set(),
    Appointment.Status.COMPLETED: set(),
}

PATIENT_ALLOWED_NEW_STATUSES = {Appointment.Status.CANCELLED}

def _compute_end_time(schedule_date, schedule_time, duration_minutes):
    start_dt = datetime.combine(schedule_date, schedule_time)
    end_dt = start_dt + timedelta(minutes=duration_minutes)
    
    # Not sure pa here, depends if ano time range natin sa apppointments.
    if end_dt.date() != schedule_date:
        raise HttpError(400, "Appointment cannot extend past midnight - pick an earlier time or shorter duration")
    return end_dt.time()

def _has_conflict(doctor, schedule_date, start_time, end_time):
    candidates = Appointment.objects.filter(
        doctor=doctor,
        schedule_date=schedule_date,
        status__in=[Appointment.Status.PENDING, Appointment.Status.CONFIRMED],
    )
    for appt in candidates:
        existing_start = appt.schedule_time
        existing_end = (
            datetime.combine(schedule_date, appt.schedule_time) + timedelta(minutes=appt.duration_minutes)
        ).time()
        if start_time < existing_end and existing_start < end_time:
            return True
    return False

@router.post("/", response=AppointmentOutSchema)
def create_appointment(request, data: AppointmentCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can book appointments")
    
    doctor = Doctor.objects.filter(id=data.doctor_id, verification_status=True).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    
    rate = doctor.consultation_rates.filter(id=data.doctor_id, verification_status=True).first()
    if doctor is None:
        raise HttpError(404, "Consultation rate not found for this doctor")
    
    end_time = _compute_end_time(data.schedule_date, data.schedule_time, rate.duration_minutes)

    day_name = data.schedule_date.strftime("%A").lower()
    is_available = doctor.availability_slots.filter(
        day_of_week=day_name,
        is_active=True,
        start_time__lte=data.schedule_time,
        end_time__gte=end_time,
    ).exists()
    if not is_available:
        raise HttpError(400, "Doctor is not available at the selected date/time")
    
    if _has_conflict(doctor, data.schedule_date, data.schedule_time, end_time):
        raise HttpError(409, "This time slot is already booked")

    appointment = Appointment.objects.create(
        doctor=doctor,
        patient=request.user.patient_profile,
        consultation_rate=rate,
        consultation_type=data.consultation_type,
        schedule_date=data.schedule_date,
        schedule_time=data.schedule_time,
        duration_minutes=data.duration_minutes,
        consultation_fee=rate.rate_amount,
        currency=rate.currency,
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

@router.patch("/{id}/status", response=AppointmentOutSchema)
def update_status(request, id: int, data: AppointmentStatusUpdateSchema):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can updated appointment status")
    
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    
    old_status = appointment.status
    new_status = data.status

    if new_status not in ALLOWED_TRANSITIONS.get(old_status, set()):
        raise HttpError(400, f"Cannot change status from '{old_status}' to '{new_status}'")
    
    if request.user.role == "patient" and new_status not in PATIENT_ALLOWED_NEW_STATUSES:
        raise HttpError(403, "Patients can ony cancel appointments")

    if new_status == Appointment.Status.CANCELLED and not data.reason:
        raise HttpError(400, "A cancellation reason is required")
    
    appointment.status = new_status
    if new_status == Appointment.Status.CANCELLED:
        appointment.cancellation_reason = data.reason
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=new_status,
        reason=data.reason,
    )

    return appointment

@router.get("/{id}/status-history", response=list[AppointmentStatusHistoryOutSchema])
def get_status_history(request, id: int):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    else:
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()

    if appointment is None:
        raise HttpError(404, "Appointment not found")
    return appointment.status_history.order_by("-changed_at")

@router.post("/{id}/review", response=ReviewOutSchema)
def create_review(request, id: int, data: ReviewCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can leave a review")
    
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    
    if appointment.status != Appointment.Status.COMPLETED:
        raise HttpError(400, "You can only review a completed appointment")
    
    if hasattr(appointment,"review"):
        raise HttpError(409, "This appointment has already been reviewed")

    review = Review.objects.create(
        appointment=appointment,
        patient=appointment.patient,
        doctor=appointment.doctor,
        rating=data.rating,
        comment=data.comment
    )
    return review

@router.get("/doctors/{doctor_id}/reviews", response=list[ReviewOutSchema], auth=None)
def list_doctor_reviews(request, doctor_id: int):
    return Review.objects.filter(doctor_id=doctor_id).order_by("-created_at")
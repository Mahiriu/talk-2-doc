from datetime import datetime, timedelta, time, date
from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.db.models import Q
from django.utils import timezone
from accounts.models import Doctor
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from payments.models import Payment
from .models import Appointment, AppointmentStatusHistory, Review
from .schemas import(
    AppointmentCreateSchema, AppointmentOutSchema, AppointmentDetailOutSchema, AppointmentStatusUpdateSchema,
    AppointmentStatusHistoryOutSchema, ReviewCreateSchema, ReviewOutSchema, SlotOutSchema, _is_meet_available,
)

"""
API Endpoints

POST   /                          - patient books an appointment
GET    /                          - list my appointments (doctor or patient)
GET    /{id}                      - view one appointment
PATCH  /{id}/status                - confirm/cancel/complete an appointment
PATCH  /{id}/start-meet            - doctor starts the scheduled meet (pending/confirmed -> in_progress)
PATCH  /{id}/end-meet               - doctor ends the meet (in_progress -> completed)
GET    /{id}/status-history        - view status change history for an appointment
POST   /{id}/review                - patient leaves a review for a completed appointment
GET    /doctors/{doctor_id}/reviews - public: list a doctor's reviews

"""

router = Router(auth=JWTAuth())

# Which statuses an appointment can legally move to, from its current status.
ALLOWED_TRANSITIONS = {
    Appointment.Status.PENDING_PAYMENT: {Appointment.Status.CANCELLED},
    Appointment.Status.PENDING: {Appointment.Status.CONFIRMED, Appointment.Status.IN_PROGRESS, Appointment.Status.CANCELLED},
    Appointment.Status.CONFIRMED: {Appointment.Status.IN_PROGRESS, Appointment.Status.COMPLETED, Appointment.Status.CANCELLED},
    Appointment.Status.IN_PROGRESS: {Appointment.Status.COMPLETED, Appointment.Status.CANCELLED},
    Appointment.Status.CANCELLED: set(),
    Appointment.Status.COMPLETED: set(),
}

PATIENT_ALLOWED_NEW_STATUSES = {Appointment.Status.CANCELLED}

def _compute_schedule_end(schedule_date, schedule_time, duration_minutes):
    """Returns (end_date, end_time), allowing the appointment to roll into the next day."""
    start_dt = datetime.combine(schedule_date, schedule_time)
    end_dt = start_dt + timedelta(minutes=duration_minutes)
    return end_dt.date(), end_dt.time()


def _is_doctor_available(doctor, schedule_date, schedule_time, end_date, end_time):
    if end_date == schedule_date:
        day_name = schedule_date.strftime("%A").lower()
        return doctor.availability_slots.filter(
            day_of_week=day_name, is_active=True,
            start_time__lte=schedule_time, end_time__gte=end_time,
        ).exists()

    # Crosses midnight: the doctor needs a slot running to the end of the start
    # day, AND a slot starting at the very beginning of the next day.
    start_day_name = schedule_date.strftime("%A").lower()
    end_day_name = end_date.strftime("%A").lower()

    covers_until_midnight = doctor.availability_slots.filter(
        day_of_week=start_day_name, is_active=True,
        start_time__lte=schedule_time, end_time__gte=time(23, 59),
    ).exists()
    covers_from_midnight = doctor.availability_slots.filter(
        day_of_week=end_day_name, is_active=True,
        start_time__lte=time(0, 0), end_time__gte=end_time,
    ).exists()
    return covers_until_midnight and covers_from_midnight


def _has_conflict(doctor, schedule_date, schedule_time, end_date, end_time):
    """Checks real overlap using full datetimes, so midnight rollover can't cause a false negative."""
    new_start = datetime.combine(schedule_date, schedule_time)
    new_end = datetime.combine(end_date, end_time)

    # An existing appointment up to a day before/after could still spill into this window.
    nearby_dates = [schedule_date - timedelta(days=1), schedule_date, schedule_date + timedelta(days=1)]
    candidates = Appointment.objects.filter(
        doctor=doctor,
        schedule_date__in=nearby_dates,
        status__in=[Appointment.Status.PENDING_PAYMENT, Appointment.Status.PENDING, Appointment.Status.CONFIRMED],
    )

    for appt in candidates:
        existing_start = datetime.combine(appt.schedule_date, appt.schedule_time)
        existing_end = existing_start + timedelta(minutes=appt.duration_minutes)
        if new_start < existing_end and existing_start < new_end:
            return True
    return False

@router.post("/", response=AppointmentOutSchema)
def create_appointment(request, data: AppointmentCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can book appointments")
    
    doctor = Doctor.objects.filter(id=data.doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")

    if not doctor.verification_status:
        # Belt-and-suspenders: the patient listing already excludes unverified
        # doctors, but a stale/shared link could still point at a doctor_id
        # directly.
        raise HttpError(400, "This doctor is not yet available for booking")

    rate = doctor.consultation_rates.filter(id=data.consultation_rate_id).first()
    if rate is None:
        raise HttpError(404, "Consultation rate not found for this doctor")
    
    end_date, end_time = _compute_schedule_end(data.schedule_date, data.schedule_time, rate.duration_minutes)

    if not _is_doctor_available(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(400, "Doctor is not available at the selected date/time")

    if _has_conflict(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(409, "This time slot is already booked")

    appointment = Appointment.objects.create(
        doctor=doctor,
        patient=request.user.patient_profile,
        consultation_rate=rate,
        consultation_type=data.consultation_type,
        schedule_date=data.schedule_date,
        schedule_time=data.schedule_time,
        duration_minutes=rate.duration_minutes,
        consultation_fee=rate.rate_amount,
        currency=rate.currency,
        # Booking creates an UNPAID appointment; the patient pays next, and the
        # PayMongo webhook is what flips it to confirmed + is_paid=True.
        status=Appointment.Status.PENDING_PAYMENT,
    )

    doctor_label = f"Dr. {doctor.user.first_name} {doctor.user.last_name}".strip()
    log_activity(request.user, ActivityLog.Action.BOOKED_APPOINTMENT, f"Appointment with {doctor_label}")

    return appointment


@router.get("/", response=list[AppointmentOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_appointments(request, patient_id: int = None, search: str = None, status: str = None):
    # Status filters accept a single value or a comma-separated list (e.g.
    # "pending,confirmed") so the frontend can group statuses into buckets.
    statuses = [s for s in status.split(",") if s] if status else None

    if request.user.role == "doctor":
        # Only paid appointments are visible to the doctor.
        qs = Appointment.objects.select_related("patient__user").filter(doctor__user=request.user, is_paid=True)
        if patient_id:
            qs = qs.filter(patient_id=patient_id)
        if search:
            qs = qs.filter(
                Q(patient__user__first_name__icontains=search) | Q(patient__user__last_name__icontains=search)
            )
        if statuses:
            qs = qs.filter(status__in=statuses)
        return qs.order_by("-schedule_date", "-schedule_time")
    elif request.user.role != "patient":
        raise HttpError(403, "Only doctors and patients can access appointments")

    qs = Appointment.objects.select_related("patient__user").filter(patient__user=request.user)
    if statuses:
        qs = qs.filter(status__in=statuses)
    else:
        # Unpaid bookings are limbo until the PayMongo webhook confirms them
        # (or the 15-min expiry cancels them), so a failed/abandoned payment
        # shouldn't surface as a real appointment. An explicit status filter can
        # still request them (e.g. a payment-status view).
        qs = qs.exclude(status=Appointment.Status.PENDING_PAYMENT)
    return qs.order_by("-schedule_date", "-schedule_time")


@router.get("/slots/", response=list[SlotOutSchema], auth=None)
def list_available_slots(request, doctor: int, date: date):
    doctor_obj = Doctor.objects.filter(id=doctor).first()
    if doctor_obj is None:
        raise HttpError(404, "Doctor not found")

    # Generate candidate slots from each active availability window for this
    # weekday, chunked by that window's own session length — mirrors the
    # booking page's slot builder, but done authoritatively server-side.
    day_name = date.strftime("%A").lower()
    availability = doctor_obj.availability_slots.filter(day_of_week=day_name, is_active=True)

    candidates = []
    seen = set()
    for slot in availability:
        duration = slot.session_length_minutes or 30
        cur = slot.start_time.hour * 60 + slot.start_time.minute
        end = slot.end_time.hour * 60 + slot.end_time.minute
        while cur + duration <= end:
            if cur not in seen:
                seen.add(cur)
                candidates.append((cur, cur + duration))
            cur += duration
    candidates.sort()

    # Occupied windows for this doctor around this date — a booking on the day
    # before/after could still spill in. Same statuses that block a new booking
    # in _has_conflict (pending_payment holds the slot too).
    nearby = [date - timedelta(days=1), date, date + timedelta(days=1)]
    booked = Appointment.objects.filter(
        doctor=doctor_obj,
        schedule_date__in=nearby,
        status__in=[
            Appointment.Status.PENDING_PAYMENT,
            Appointment.Status.PENDING,
            Appointment.Status.CONFIRMED,
        ],
    )
    occupied = [
        (
            datetime.combine(a.schedule_date, a.schedule_time),
            datetime.combine(a.schedule_date, a.schedule_time) + timedelta(minutes=a.duration_minutes),
        )
        for a in booked
    ]

    now = datetime.now()
    out = []
    for start_min, end_min in candidates:
        s_dt = datetime.combine(date, time(start_min // 60, start_min % 60))
        e_dt = datetime.combine(date, time(end_min // 60, end_min % 60))
        # Taken if it overlaps any occupied window; also unavailable if in the past.
        taken = any(s_dt < o_end and o_start < e_dt for o_start, o_end in occupied)
        out.append({
            "start_time": s_dt.time(),
            "end_time": e_dt.time(),
            "available": (not taken) and s_dt >= now,
        })
    return out


@router.get("/{id}", response=AppointmentDetailOutSchema)
def get_appointment(request, id: int):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can access appointments")

    if appointment is None:
        raise HttpError(404, "Appointment not found")
    return appointment

@router.patch("/{id}/status", response=AppointmentDetailOutSchema)
def update_status(request, id: int, data: AppointmentStatusUpdateSchema):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can update appointment status")
    
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    
    old_status = appointment.status
    new_status = data.status

    if new_status not in ALLOWED_TRANSITIONS.get(old_status, set()):
        raise HttpError(400, f"Cannot change status from '{old_status}' to '{new_status}'")
    
    if request.user.role == "patient" and new_status not in PATIENT_ALLOWED_NEW_STATUSES:
        raise HttpError(403, "Patients can only cancel appointments")

    if (
        request.user.role == "doctor"
        and new_status == Appointment.Status.CONFIRMED
        and not appointment.doctor.verification_status
    ):
        raise HttpError(403, "Only verified doctors can accept appointments")

    if new_status == Appointment.Status.CANCELLED and not data.reason:
        raise HttpError(400, "A cancellation reason is required")
    
    appointment.status = new_status
    if new_status == Appointment.Status.CANCELLED:
        appointment.cancellation_reason = data.reason
    appointment.save()

    if new_status == Appointment.Status.CANCELLED:
        appointment.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED)

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=new_status,
        reason=data.reason,
    )

    if new_status == Appointment.Status.CANCELLED:
        if request.user.role == "patient":
            actor_label = f"{request.user.first_name} {request.user.last_name}".strip()
            notify(
                recipient=appointment.doctor.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"{actor_label} cancelled their appointment on {appointment.schedule_date}.",
                link="/appointments",
                is_urgent=True,
            )
        else:
            actor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
            notify(
                recipient=appointment.patient.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"{actor_label} cancelled your appointment on {appointment.schedule_date}.",
                link="/appointments",
                is_urgent=True,
            )
    elif new_status == Appointment.Status.CONFIRMED and request.user.role == "doctor":
        doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Appointment confirmed",
            body=f"{doctor_label} confirmed your appointment on {appointment.schedule_date}.",
            link="/appointments",
        )

    return appointment

@router.patch("/{id}/start-meet", response=AppointmentDetailOutSchema)
def start_meet(request, id: int):
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can start the meet")

    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if not appointment.doctor.verification_status:
        raise HttpError(403, "Only verified doctors can join a meet")

    if not appointment.is_paid:
        raise HttpError(400, "This appointment has not been paid for")

    if appointment.status not in (Appointment.Status.PENDING, Appointment.Status.CONFIRMED):
        raise HttpError(400, f"Cannot start a meet from status '{appointment.status}'")

    if not _is_meet_available(appointment):
        raise HttpError(400, "It's not yet time for this appointment")

    old_status = appointment.status
    appointment.status = Appointment.Status.IN_PROGRESS
    appointment.meeting_started_at = timezone.now()
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=appointment.status,
        reason="Meeting started",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.MEET_STARTED,
        title="Consultation started",
        body=f"{doctor_label} started your consultation — join now.",
        link=f"/room/{appointment.id}",
        is_urgent=True,
    )
    return appointment

@router.patch("/{id}/end-meet", response=AppointmentDetailOutSchema)
def end_meet(request, id: int):
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can end the meet")

    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if appointment.status != Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "This meeting is not in progress")

    appointment.status = Appointment.Status.COMPLETED
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=Appointment.Status.IN_PROGRESS,
        new_status=appointment.status,
        reason="Meeting ended",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_COMPLETED,
        title="Consultation ended",
        body=f"Your consultation with {doctor_label} has ended.",
        link="/appointments",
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

    patient_name = f"{request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.NEW_REVIEW,
        title="New review",
        body=f"{patient_name} left a {data.rating}-star review for your consultation.",
        link="/doctor-profile",
    )

    return review

@router.get("/doctors/{doctor_id}/reviews", response=list[ReviewOutSchema], auth=None)
def list_doctor_reviews(request, doctor_id: int):
    return Review.objects.filter(doctor_id=doctor_id).order_by("-created_at")
"""HTTP side of the "Consult now" queue (rules live in queue.py).

Public:   GET  /queue/open?ids=          which listed doctors can see someone today
          GET  /queue/doctors/{id}        one doctor's queue, for the join page
Patient:  POST /queue/doctors/{id}/join   unpaid hold -> checkout (payments)
          GET  /queue/mine                their current place, if any
          GET  /queue/entries/{id}        one queue visit's status
          POST /queue/entries/{id}/leave  leave before being called (refunded)
Doctor:   GET  /queue/doctor              their queue
          POST /queue/doctor/call-next    call the first patient in
          POST /queue/doctor/entries/{id}/remove
"""
from datetime import date, datetime

from django.utils import timezone
from ninja import Field, Router, Schema
from ninja.errors import HttpError

from accounts.models import Doctor
from core.auth import JWTAuth

from . import queue, scheduling
from medical_records.schemas import PatientHealthHistoryInSchema

from .api import CONCERN_MAX_LENGTH, _check_doctor_bookable, _check_patient_may_book
from .booking_holds import build_intake
from .models import Appointment
from .schemas import AppointmentOutSchema

router = Router(auth=JWTAuth())
S = Appointment.Status


# --- schemas ------------------------------------------------------------------

class OpenQueueOut(Schema):
    doctor_id: int
    waiting: int
    spots_left: int
    estimated_wait_minutes: int


class DoctorQueueInfoOut(Schema):
    doctor_id: int
    doctor_name: str
    profile_picture: str | None
    accepting: bool
    # Why not, when accepting is false: said to a patient part-way through booking.
    not_accepting_reason: str
    waiting: int
    spots_left: int
    estimated_wait_minutes: int
    consultation_rate_id: int | None
    fee: int | None
    currency: str
    duration_minutes: int | None
    call_join_minutes: int


class JoinIn(Schema):
    consultation_type: str
    # The same patient details the booking wizard sends for a scheduled
    # booking; held on the visit and saved only once it's paid.
    date_of_birth: date | None = None
    gender: str | None = Field(None, max_length=10)
    health_history: PatientHealthHistoryInSchema | None = None


class JoinOut(Schema):
    appointment_id: int


class QueueEntryOut(Schema):
    id: int
    doctor_id: int
    doctor_name: str
    doctor_is_beta_tester: bool
    status: str
    consultation_type: str
    position: int | None
    waiting: int
    estimated_wait_minutes: int | None
    queued_at: datetime | None
    called_at: datetime | None
    join_deadline: datetime | None
    cancellation_reason: str
    refund_note: str
    fee: int | None
    currency: str
    call_join_minutes: int


class DoctorQueuePatientOut(Schema):
    id: int
    position: int
    patient_name: str
    patient_age: int | None
    patient_gender: str
    concern: str
    queued_at: datetime
    waited_minutes: int


class TimelineRowOut(Schema):
    id: int
    # "scheduled" (a booking) or "on_demand" (from the queue).
    kind: str
    status: str
    patient_name: str
    patient_age: int | None
    patient_gender: str
    patient_profile_picture: str | None
    concern: str
    consultation_fee: int | None
    currency: str
    # When they're due: the booked time, or an estimate for the queue.
    when: datetime
    estimated: bool
    late: bool
    position: int | None
    waited_minutes: int | None
    is_next: bool
    # The whole booking, for its card on the Today tab. Someone still waiting in
    # the queue has none: the doctor gets the rest once they're called in.
    appointment: AppointmentOutSchema | None


class HoursOut(Schema):
    start: datetime
    end: datetime


class DoctorQueueOut(Schema):
    # Today's schedule, which is what sizes the queue.
    hours: list[HoursOut]
    session_minutes: int | None
    total_slots: int
    open_slots: int
    waiting: int
    # Whether patients can join right now, and why not.
    accepting: bool
    not_accepting_reason: str
    can_call_reason: str
    busy: bool
    current_session_id: int | None
    entries: list[DoctorQueuePatientOut]
    # Today's patients in the order they'd be seen: the live session, then
    # bookings and people in the queue together.
    timeline: list[TimelineRowOut]


class RemoveIn(Schema):
    reason: str


class CalledOut(Schema):
    appointment_id: int


# --- helpers --------------------------------------------------------------------

def _minutes(td):
    return int(td.total_seconds() // 60)


def _doctor_name(doctor):
    return f"Dr. {doctor.user.first_name} {doctor.user.last_name}".strip()


def _age(dob):
    if not dob:
        return None
    today = timezone.localdate()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def _entry(appointment):
    from payments.refunds import patient_refund_note

    doctor = appointment.doctor
    position = queue.position_of(appointment)
    deadline = None
    if appointment.status == S.IN_PROGRESS and appointment.called_at and not appointment.patient_joined_at:
        deadline = appointment.called_at + queue.CALL_JOIN_TIMEOUT
    return {
        "id": appointment.id,
        "doctor_id": doctor.id,
        "doctor_name": _doctor_name(doctor),
        "doctor_is_beta_tester": doctor.is_beta_tester,
        "status": appointment.status,
        "consultation_type": appointment.consultation_type,
        "position": position,
        "waiting": queue.waiting(doctor).count(),
        "estimated_wait_minutes": queue.estimate_minutes(doctor, position - 1) if position else None,
        "queued_at": appointment.queued_at,
        "called_at": appointment.called_at,
        "join_deadline": deadline,
        "cancellation_reason": appointment.cancellation_reason or "",
        "refund_note": patient_refund_note(getattr(appointment, "refund_request", None)),
        "fee": appointment.consultation_fee,
        "currency": appointment.currency,
        "call_join_minutes": _minutes(queue.CALL_JOIN_TIMEOUT),
    }


def _patient(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can join a queue")
    patient = getattr(request.user, "patient_profile", None)
    if patient is None:
        raise HttpError(404, "Patient profile not found")
    return patient


def _doctor(request):
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors have a queue")
    doctor = getattr(request.user, "doctor_profile", None)
    if doctor is None:
        raise HttpError(404, "Doctor profile not found")
    return doctor


def _my_entry(request, id):
    appointment = Appointment.objects.select_related("doctor__user").filter(
        id=id, patient__user=request.user, kind=Appointment.Kind.ON_DEMAND,
    ).first()
    if appointment is None:
        raise HttpError(404, "Queue visit not found")
    return appointment


# --- public ---------------------------------------------------------------------

@router.get("/open", response=list[OpenQueueOut], auth=None)
def open_queues(request, ids: str = ""):
    doctor_ids = [int(p) for p in ids.split(",") if p.strip().isdigit()][:200]
    if not doctor_ids:
        return []
    queue.sweep_queues()
    out = []
    for doctor in Doctor.objects.filter(id__in=doctor_ids).select_related("user"):
        if not queue.is_accepting(doctor):
            continue
        count = queue.waiting(doctor).count()
        out.append({
            "doctor_id": doctor.id,
            "waiting": count,
            "spots_left": queue.spots_left(doctor),
            "estimated_wait_minutes": queue.estimate_minutes(doctor, count),
        })
    return out


@router.get("/doctors/{doctor_id}", response=DoctorQueueInfoOut, auth=None)
def doctor_queue_info(request, doctor_id: int):
    doctor = Doctor.objects.select_related("user").filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    queue.sweep_queues(doctor)
    doctor.refresh_from_db()
    rate = queue.queue_rate(doctor)
    count = queue.waiting(doctor).count()
    picture = doctor.user.profile_picture
    return {
        "doctor_id": doctor.id,
        "doctor_name": _doctor_name(doctor),
        "profile_picture": picture.url if picture else None,
        "accepting": queue.is_accepting(doctor),
        "not_accepting_reason": queue.not_accepting_reason(doctor) or "",
        "waiting": count,
        "spots_left": queue.spots_left(doctor),
        "estimated_wait_minutes": queue.estimate_minutes(doctor, count),
        "consultation_rate_id": rate.id if rate else None,
        "fee": rate.rate_amount if rate else None,
        "currency": rate.currency if rate else "PHP",
        "duration_minutes": rate.duration_minutes if rate else None,
        "call_join_minutes": _minutes(queue.CALL_JOIN_TIMEOUT),
    }


# --- patient --------------------------------------------------------------------

@router.post("/doctors/{doctor_id}/join", response=JoinOut)
def join_queue(request, doctor_id: int, data: JoinIn):
    patient = _patient(request)
    concern = " ".join((data.consultation_type or "").split())
    if not concern:
        raise HttpError(400, "Please describe your concern.")
    if len(concern) > CONCERN_MAX_LENGTH:
        raise HttpError(400, f"Please keep your concern to {CONCERN_MAX_LENGTH} characters or fewer.")
    _check_patient_may_book(request.user, data.date_of_birth)
    doctor = Doctor.objects.select_related("user").filter(id=doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    _check_doctor_bookable(doctor)
    queue.sweep_queues(doctor)
    doctor.refresh_from_db()
    try:
        hold = queue.create_hold(doctor, patient, concern, build_intake(data))
    except queue.QueueError as exc:
        raise HttpError(409, str(exc))
    return {"appointment_id": hold.id}


@router.get("/mine", response=QueueEntryOut | None)
def my_queue_entry(request):
    _patient(request)
    current = (
        Appointment.objects.select_related("doctor__user")
        .filter(patient__user=request.user, kind=Appointment.Kind.ON_DEMAND, status__in=[S.QUEUED, S.IN_PROGRESS])
        .order_by("-created_at")
        .first()
    )
    if current is None:
        return None
    queue.sweep_queues(current.doctor)
    current.refresh_from_db()
    if current.status not in (S.QUEUED, S.IN_PROGRESS):
        return None
    return _entry(current)


@router.get("/entries/{id}", response=QueueEntryOut)
def queue_entry(request, id: int):
    appointment = _my_entry(request, id)
    queue.sweep_queues(appointment.doctor)
    appointment.refresh_from_db()
    return _entry(appointment)


@router.post("/entries/{id}/leave", response=QueueEntryOut)
def leave_queue(request, id: int):
    appointment = _my_entry(request, id)
    try:
        queue.leave(appointment, request.user)
    except queue.QueueError as exc:
        raise HttpError(400, str(exc))
    appointment.refresh_from_db()
    return _entry(appointment)


# --- doctor ---------------------------------------------------------------------

def _timeline(doctor):
    now = scheduling.local_now()
    aware = lambda naive: timezone.make_aware(naive, timezone.get_current_timezone())

    def row(appt, when, **extra):
        user = appt.patient.user
        return {
            "id": appt.id,
            "kind": appt.kind,
            "status": appt.status,
            "patient_name": f"{user.first_name} {user.last_name}".strip(),
            "patient_age": _age(user.date_of_birth),
            "patient_gender": user.gender or "",
            "patient_profile_picture": AppointmentOutSchema.resolve_patient_profile_picture(appt),
            "concern": appt.consultation_type,
            "consultation_fee": appt.consultation_fee,
            "currency": appt.currency,
            "when": when,
            "estimated": False,
            "late": False,
            "position": None,
            "waited_minutes": None,
            "is_next": False,
            "appointment": None if appt.status == S.QUEUED else appt,
            **extra,
        }

    rows = []
    # Everything AppointmentOutSchema reads, so this list is polled without a
    # query per row.
    booked = Appointment.objects.filter(
        doctor=doctor, status__in=scheduling.UPCOMING_BOOKED_STATUSES, schedule_date=now.date(),
    ).select_related("doctor__user", "patient__user", "refund_request", "scribe_transcript", "emr", "review")
    for appt in booked:
        start = datetime.combine(appt.schedule_date, appt.schedule_time)
        rows.append(row(appt, aware(start), late=start <= now))

    lined_up = list(queue.waiting(doctor).select_related("patient__user"))
    starts = scheduling.plan_visits(doctor, len(lined_up), now)
    nxt = queue.next_patient(doctor)
    for i, (appt, start) in enumerate(zip(lined_up, starts), start=1):
        rows.append(row(
            appt, aware(start), estimated=True, position=i,
            waited_minutes=_minutes(timezone.now() - appt.queued_at),
            is_next=bool(nxt and nxt.id == appt.id),
        ))
    # A booking and someone in the queue due together: the booking comes first.
    rows.sort(key=lambda r: (r["when"], r["estimated"]))

    live = scheduling.live_session(doctor)
    if live:
        rows.insert(0, row(live, live.meeting_started_at or aware(now)))
    return rows


def _doctor_queue(doctor):
    queue.sweep_queues(doctor)
    doctor.refresh_from_db()
    now = timezone.now()
    current = Appointment.objects.filter(doctor=doctor, status=S.IN_PROGRESS).order_by("-meeting_started_at").first()
    entries = []
    for i, appt in enumerate(queue.waiting(doctor).select_related("patient__user"), start=1):
        user = appt.patient.user
        entries.append({
            "id": appt.id,
            "position": i,
            "patient_name": f"{user.first_name} {user.last_name}".strip(),
            "patient_age": _age(user.date_of_birth),
            "patient_gender": user.gender or "",
            "concern": appt.consultation_type,
            "queued_at": appt.queued_at,
            "waited_minutes": _minutes(now - appt.queued_at),
        })
    aware = lambda naive: timezone.make_aware(naive, timezone.get_current_timezone())
    slots = scheduling.today_slots(doctor)
    # Touching slots merge into one stretch of hours: 10:00-12:00, not four rows.
    hours = []
    for start, end in slots:
        if hours and hours[-1][1] == start:
            hours[-1][1] = end
        else:
            hours.append([start, end])
    return {
        "hours": [{"start": aware(start), "end": aware(end)} for start, end in hours],
        "session_minutes": int((slots[0][1] - slots[0][0]).total_seconds() // 60) if slots else None,
        "total_slots": len(slots),
        # What patients see as slots left: people in line have taken theirs.
        "open_slots": max(0, queue.spots_left(doctor)),
        "waiting": len(entries),
        "accepting": queue.is_accepting(doctor),
        "not_accepting_reason": queue.not_accepting_reason(doctor) or "",
        "can_call_reason": queue.why_cant_call(doctor) or "",
        "busy": current is not None,
        "current_session_id": current.id if current else None,
        "entries": entries,
        "timeline": _timeline(doctor),
    }


@router.get("/doctor", response=DoctorQueueOut)
def get_doctor_queue(request):
    return _doctor_queue(_doctor(request))


@router.post("/doctor/call-next", response=CalledOut)
def call_next_patient(request):
    doctor = _doctor(request)
    queue.sweep_queues(doctor)
    try:
        appointment = queue.call_next(doctor, request.user)
    except queue.QueueError as exc:
        raise HttpError(409, str(exc))
    return {"appointment_id": appointment.id}


@router.post("/doctor/entries/{id}/remove", response=DoctorQueueOut)
def remove_from_queue(request, id: int, data: RemoveIn):
    doctor = _doctor(request)
    appointment = Appointment.objects.filter(id=id, doctor=doctor, kind=Appointment.Kind.ON_DEMAND).first()
    if appointment is None:
        raise HttpError(404, "Queue entry not found")
    try:
        queue.remove(appointment, request.user, data.reason)
    except queue.QueueError as exc:
        raise HttpError(400, str(exc))
    return _doctor_queue(doctor)

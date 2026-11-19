from datetime import datetime, timedelta, time, date
from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from core.auth import JWTAuth
from django.db.models import Q, Case, When, Value, IntegerField
from django.utils import timezone
from accounts.models import AccountDeletionRequest, Doctor, User
from notifications.models import Notification
from notifications.services import notify
from .booking_holds import build_intake, discard_booking_hold, drop_booking_intake, release_my_holds, validate_intake_dob
from .queue import reserved_spans, time_is_reserved
from .scheduling import UPCOMING_BOOKED_STATUSES, has_conflict as _has_conflict, live_session, occupied_minutes, schedule_end as _compute_schedule_end
from .activity import log_cancelled, log_reschedule_not_accepted, log_reschedule_requested, log_rescheduled, slot_label
from payments.models import Payment, RefundRequest
from payments.policy import earning_release_delay, max_unpaid_bookings
from payments.refunds import open_refund, patient_refund_note
from telehealth.scribe_jobs import delete_parts as delete_scribe_audio
from telehealth.services import delete_room_for_appointment, delete_scribe_for_appointment
from .models import Appointment, AppointmentStatusHistory, Review
from .services import (
    appointment_start,
    expire_stale_pending_payment,
    expire_stale_pending_confirmation,
    expire_unpaid_confirmed,
    finish_session,
    get_patient_cancellation_status,
    patient_cancellation_window_open,
    patient_has_joined,
    patient_no_show_available_at,
    payment_deadline,
    run_all_sweeps,
    unpaid_booking_requests,
    PATIENT_CANCELLATION_WINDOW_HOURS,
)
from .schemas import (
    AppointmentCreateSchema, AppointmentOutSchema, AppointmentDetailOutSchema, AppointmentStatusUpdateSchema,
    AppointmentStatusHistoryOutSchema, BookedSlotOutSchema, CallPresenceUpdateSchema, CancellationStatusOutSchema,
    ReviewCreateSchema, ReviewOutSchema, ScribeConsentUpdateSchema, _is_meet_available,
    RejectAppointmentSchema, RescheduleRequestSchema, RescheduleReviewSchema, CancellationRequestSchema, VoidPaymentSchema,
    AppointmentPresenceOutSchema, RescheduleResponseSchema, RefundReviewRequestSchema,
)

"""
API Endpoints

POST   /                          - patient requests an appointment (pending_confirmation, paid for once accepted)
GET    /slots/                     - booked time slots for a doctor on a date (for the booking calendar)
GET    /                          - list my appointments (doctor or patient)
GET    /presence                  - activity status of both parties for the given appointment ids (?ids=1,2,3)
POST   /sweeps/run                - staff: run every time-based rule now (expiry, no-shows, auto-complete, payouts, refunds)
GET    /{id}                      - view one appointment
POST   /{id}/accept               - doctor accepts initial booking (pending_confirmation -> awaiting_payment, or
                                    -> confirmed if it was paid before the doctor's answer)
POST   /{id}/reject               - doctor declines initial booking (pending_confirmation -> cancelled, refund if paid)
POST   /{id}/reschedule-request   - patient requests reschedule (confirmed -> pending_confirmation, is_reschedule=True)
POST   /{id}/reschedule-review    - doctor accepts or declines a patient's reschedule
POST   /{id}/propose-reschedule   - doctor proposes a new time (confirmed -> pending_confirmation, patient answers)
POST   /{id}/reschedule-response  - patient accepts or declines the doctor's proposed time (decline = automatic refund)
POST   /{id}/request-cancellation - patient cancels a confirmed booking (inside 24h of booking = automatic refund;
                                    after that only as an emergency, refund reviewed by an admin)
POST   /{id}/void-payment         - doctor approves a legacy cancellation request (automatic refund)
POST   /{id}/decline-cancellation - doctor declines a legacy cancellation request (cancellation_requested -> confirmed)
PATCH  /{id}/status                - cancel (patient or doctor); refunds follow the same rules as above
PATCH  /{id}/start-meet            - doctor starts the scheduled meet (confirmed -> in_progress)
PATCH  /{id}/end-meet               - doctor ends the meet (in_progress -> completed, or patient_no_show if they never joined)
POST   /{id}/mark-patient-no-show  - doctor records that the patient never joined after the grace period
POST   /{id}/refund-review         - patient asks an admin to review a no-show or a problem with a completed session
PATCH  /{id}/scribe-consent         - patient grants/denies AI Scribe permission for this consultation
PATCH  /{id}/call-presence          - caller reports whether their own call view is currently open
GET    /{id}/status-history        - view status change history for an appointment
POST   /{id}/review                - patient leaves a review for a completed appointment
GET    /doctors/{doctor_id}/reviews - public: list a doctor's reviews (paginated, optional ?rating= filter)

"""

router = Router(auth=JWTAuth())

# Longest "Describe your concern" a patient can send (Appointment.consultation_type).
CONCERN_MAX_LENGTH = 500

# Which statuses an appointment can legally move to through PATCH /status.
# Starting and finishing a session only go through start-meet/end-meet (they
# record who joined), so the payout hold can't be skipped from here.
ALLOWED_TRANSITIONS = {
    # An unpaid booking isn't cancelled: backing out deletes it, leaving no
    # record (DELETE /{id}/booking-hold, see booking_holds.py).
    Appointment.Status.PENDING_PAYMENT: set(),
    # Queue entries move only through the queue endpoints (queue_api.py).
    Appointment.Status.QUEUED: set(),
    Appointment.Status.PENDING: {Appointment.Status.CONFIRMED, Appointment.Status.CANCELLED},
    Appointment.Status.PENDING_CONFIRMATION: {Appointment.Status.CONFIRMED, Appointment.Status.CANCELLED},
    # Confirmed only by paying for it (payments/api.py).
    Appointment.Status.AWAITING_PAYMENT: {Appointment.Status.CANCELLED},
    Appointment.Status.CONFIRMED: {Appointment.Status.CANCELLED},
    Appointment.Status.CANCELLATION_REQUESTED: {Appointment.Status.CONFIRMED, Appointment.Status.CANCELLED},
    Appointment.Status.IN_PROGRESS: {Appointment.Status.CANCELLED},
    Appointment.Status.CANCELLED: set(),
    Appointment.Status.CANCELED_REFUNDED: set(),
    Appointment.Status.COMPLETED: set(),
    Appointment.Status.DOCTOR_NO_SHOW: set(),
    Appointment.Status.PATIENT_NO_SHOW: set(),
}

PATIENT_ALLOWED_NEW_STATUSES = {Appointment.Status.CANCELLED}

# Outcomes where no consultation took place (shown under the Cancelled tab).
NOT_HELD_STATUSES = [
    Appointment.Status.CANCELLED,
    Appointment.Status.CANCELED_REFUNDED,
    Appointment.Status.DOCTOR_NO_SHOW,
    Appointment.Status.PATIENT_NO_SHOW,
]


def _doctor_label(user):
    return f"Dr. {user.first_name} {user.last_name}".strip()


def _has_paid(appointment):
    return appointment.is_paid or appointment.payments.filter(
        status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING]
    ).exists()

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


# Told to a patient choosing a time someone in the doctor's queue will take.
SLOT_RESERVED_MESSAGE = (
    "This time is being kept for a patient already waiting to see this doctor. Please pick a later time."
)
# Told to a patient choosing a time someone else is paying for right now.
SLOT_ON_HOLD_MESSAGE = (
    "Another patient is paying for this time right now. It frees up within a few minutes "
    "if they don't finish, or you can pick another time."
)


def _check_patient_may_book(user, date_of_birth=None):
    """Who may book (or join a doctor's queue): no account deletion pending,
    a date of birth on file or given, and guardian consent for a minor.
    `date_of_birth` is the one typed into the booking form, if any."""
    has_scheduled_deletion = user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()
    if has_scheduled_deletion:
        raise HttpError(
            403,
            "You cannot book consultations while your account deletion is scheduled. "
            "Please cancel your account deletion request in Settings to book an appointment."
        )

    # The booking form's date of birth (saved to the profile once paid —
    # see booking_holds.py) counts for the checks below.
    try:
        validate_intake_dob(user, date_of_birth)
    except ValueError as exc:
        raise HttpError(400, str(exc))

    patient = getattr(user, "patient_profile", None)
    if patient:
        dob = date_of_birth or user.date_of_birth
        if not dob:
            raise HttpError(400, "Please update your date of birth in your profile before booking an appointment.")
        today = timezone.localdate()
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        is_minor = age < 18
        consent = getattr(patient, "parental_consent", None)
        if is_minor and (consent is None or not consent.consent_given):
            raise HttpError(403, "Parental or legal guardian consent is required before booking consultations for minor patients.")


def _check_doctor_bookable(doctor):
    doctor_has_scheduled_deletion = doctor.user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()
    if doctor_has_scheduled_deletion:
        raise HttpError(400, "This doctor is not available for booking as their account is scheduled for deletion")

    if not doctor.verification_status:
        # Belt-and-suspenders: the patient listing already excludes unverified
        # doctors, but a stale/shared link could still point at a doctor_id
        # directly.
        raise HttpError(400, "This doctor is not yet available for booking")

    if not doctor.payout_details.filter(is_enabled=True).exists():
        # Same belt-and-suspenders reasoning as above: the listing already
        # hides doctors with no enabled payout method, but a stale link
        # could still point straight at this doctor_id.
        raise HttpError(400, "This doctor hasn't set up a payment method yet")


@router.post("/", response=AppointmentOutSchema)
def create_appointment(request, data: AppointmentCreateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can book appointments")
    # Tidy the patient's concern (trim, collapse runs of spaces/newlines) and
    # hold it to the length the booking form allows.
    data.consultation_type = " ".join((data.consultation_type or "").split())
    if len(data.consultation_type) > CONCERN_MAX_LENGTH:
        raise HttpError(400, f"Please keep your concern to {CONCERN_MAX_LENGTH} characters or fewer.")

    _check_patient_may_book(request.user, data.date_of_birth)

    doctor = Doctor.objects.filter(id=data.doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")
    _check_doctor_bookable(doctor)

    # Requests cost nothing until the doctor accepts, so each patient may only
    # hold so many times at once.
    waiting = unpaid_booking_requests(request.user.patient_profile).count()
    if waiting >= max_unpaid_bookings():
        raise HttpError(
            409,
            f"You have {waiting} booking requests waiting for a doctor or for your payment. "
            "Pay for or cancel one of them before making another.",
        )

    rate = doctor.consultation_rates.filter(id=data.consultation_rate_id).first()
    if rate is None:
        raise HttpError(404, "Consultation rate not found for this doctor")

    day_name = data.schedule_date.strftime("%A").lower()
    avail_slot = doctor.availability_slots.filter(
        day_of_week=day_name, is_active=True,
        start_time__lte=data.schedule_time, end_time__gt=data.schedule_time,
    ).first()
    duration = avail_slot.session_length_minutes if (avail_slot and avail_slot.session_length_minutes) else rate.duration_minutes
    end_date, end_time = _compute_schedule_end(data.schedule_date, data.schedule_time, duration)

    if not _is_doctor_available(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(400, "Doctor is not available at the selected date/time")

    # Coming back to a slot this patient left at checkout (any back button)
    # must not count against them: their earlier attempt goes first.
    release_my_holds(request.user, doctor)
    if _has_conflict(doctor, data.schedule_date, data.schedule_time, end_date, end_time, include_holds=False):
        raise HttpError(409, "This time slot is already booked")
    if time_is_reserved(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        raise HttpError(409, SLOT_RESERVED_MESSAGE)
    if _has_conflict(doctor, data.schedule_date, data.schedule_time, end_date, end_time):
        still_mine = Appointment.objects.filter(
            doctor=doctor, patient__user=request.user, status=Appointment.Status.PENDING_PAYMENT
        ).exists()
        raise HttpError(
            409,
            "Your earlier payment attempt is still closing. Please try again in a minute."
            if still_mine
            else SLOT_ON_HOLD_MESSAGE,
        )

    appointment = Appointment.objects.create(
        doctor=doctor,
        patient=request.user.patient_profile,
        consultation_rate=rate,
        consultation_type=data.consultation_type,
        schedule_date=data.schedule_date,
        schedule_time=data.schedule_time,
        duration_minutes=duration,
        consultation_fee=rate.rate_amount,
        currency=rate.currency,
        # A request for the doctor to accept or decline. The patient pays only
        # once it's accepted (awaiting_payment), so a declined or expired
        # request needs no refund. The form's details are saved, and the
        # booking logged, once it's paid (booking_holds.py).
        status=Appointment.Status.PENDING_CONFIRMATION,
        booking_intake=build_intake(data),
    )
    _notify_booking_requested(appointment)
    return appointment


def _notify_booking_requested(appointment):
    patient = appointment.patient.user
    when = f"{appointment.schedule_date} at {appointment.schedule_time.strftime('%I:%M %p').lstrip('0')}"
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="New Appointment Request",
        body=f"{patient.get_full_name()} requested a consultation on {when}. Accept or decline it; they pay once you accept.",
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    notify(
        recipient=patient,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="Booking request sent",
        body=(
            f"Your request for {when} was sent to {_doctor_label(appointment.doctor.user)}. "
            "You'll pay once they accept it, so nothing has been charged yet."
        ),
        link="/appointments",
        related_appointment=appointment,
    )


@router.delete("/{id}/booking-hold")
def discard_my_booking_hold(request, id: int):
    """The patient backed out before paying: the unpaid booking is deleted,
    leaving no record. `discarded` is false if it was paid in the meantime
    (it's then a real booking) or couldn't be released yet (it expires on
    its own shortly)."""
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        return {"discarded": True}  # already gone
    return {"discarded": discard_booking_hold(appointment)}


@router.delete("/booking-holds")
def release_my_booking_holds(request, doctor: int = None):
    """The booking page calls this whenever it opens: if the patient is back
    here, they left any checkout unpaid (the browser's Back button tells the
    server nothing), so that hold is released straight away."""
    if request.user.role != "patient":
        return {"released": 0}
    doctor_obj = Doctor.objects.filter(id=doctor).first() if doctor else None
    return {"released": release_my_holds(request.user, doctor_obj)}


@router.get("/slots/", response=list[BookedSlotOutSchema])
def list_booked_slots(request, doctor: int, date: date):
    doctor_obj = Doctor.objects.filter(id=doctor).first()
    if doctor_obj is None:
        raise HttpError(404, "Doctor not found")

    expire_stale_pending_payment(doctor_obj)
    expire_stale_pending_confirmation(doctor_obj)
    expire_unpaid_confirmed(doctor_obj)

    active_statuses = [
        Appointment.Status.PENDING_PAYMENT,
        Appointment.Status.PENDING,
        Appointment.Status.PENDING_CONFIRMATION,
        Appointment.Status.AWAITING_PAYMENT,
        Appointment.Status.CONFIRMED,
        Appointment.Status.CANCELLATION_REQUESTED,
        Appointment.Status.IN_PROGRESS,
    ]
    regular = Appointment.objects.filter(
        doctor=doctor_obj,
        schedule_date=date,
        status__in=active_statuses,
    ).exclude(
        kind=Appointment.Kind.ON_DEMAND, status=Appointment.Status.PENDING_PAYMENT
    ).exclude(
        # The patient's own unpaid attempt never blocks them.
        patient__user=request.user, status=Appointment.Status.PENDING_PAYMENT
    )
    rescheduled = Appointment.objects.filter(
        doctor=doctor_obj,
        is_reschedule=True,
        reschedule_date=date,
        status__in=active_statuses,
    )
    # Times kept for people in the doctor's queue read as on hold too.
    reserved = reserved_spans(doctor_obj) if date == timezone.localdate() else []
    slots = [
        {"schedule_time": start.time(), "duration_minutes": int((end - start).total_seconds() // 60), "held": True}
        for start, end in reserved
    ] + [
        {
            "schedule_time": a.schedule_time,
            # A live session may be running over: its time isn't offered yet.
            "duration_minutes": occupied_minutes(a),
            # Unpaid: someone else is at checkout. Not a booking yet.
            "held": a.status == Appointment.Status.PENDING_PAYMENT,
        }
        for a in regular
    ]
    for a in rescheduled:
        if a.reschedule_time:
            slots.append({"schedule_time": a.reschedule_time, "duration_minutes": a.duration_minutes})
    return slots


@router.get("/cancellation-status", response=CancellationStatusOutSchema)
def get_cancellation_status(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients have a monthly cancellation limit")
    return get_patient_cancellation_status(request.user.patient_profile)


def _ensure_patient_can_cancel(appointment):
    """The two rules on a patient cancelling (or asking to cancel) a booked
    appointment: within 24 hours of paying for it, and at most 3 a month."""
    if not patient_cancellation_window_open(appointment):
        paid = timezone.localtime(appointment.paid_at or appointment.created_at).strftime("%B %d, %Y at %I:%M %p")
        raise HttpError(
            403,
            f"Appointments can only be cancelled within {PATIENT_CANCELLATION_WINDOW_HOURS} hours of paying. "
            f"This one was paid for on {paid}.",
        )
    cancellation_status = get_patient_cancellation_status(appointment.patient)
    if cancellation_status["limit_reached"]:
        refresh_label = cancellation_status["refreshes_at"].strftime("%B %d, %Y")
        raise HttpError(
            403,
            f"You've used all {cancellation_status['max']} cancellations allowed this month. "
            f"This limit refreshes on {refresh_label}.",
        )


# A cancelled appointment whose refund was approved this long ago is
# considered fully settled and drops out of both the active list and the
# Archive entirely (not just moved) — there's nothing left for either side to
# act on, and the record still exists in the DB for anyone with a direct link.
REFUND_HIDE_GRACE = timedelta(days=2)


def _hide_settled_cancellations(qs):
    cutoff = timezone.now() - REFUND_HIDE_GRACE
    # Settled = the money actually went back, not just "approved" (an
    # automatic refund is approved instantly but may still await a claim).
    return qs.exclude(
        status__in=NOT_HELD_STATUSES,
        refund_request__disbursement_status=RefundRequest.DisbursementStatus.REFUNDED,
        refund_request__processed_at__lt=cutoff,
    )


@router.get("/", response=list[AppointmentOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_appointments(request, patient_id: int = None, search: str = None, status: str = None, tab: str = None, exclude_today: bool = False):
    run_all_sweeps()
    # Status filters accept a single value or a comma-separated list (e.g.
    # "pending,confirmed") so the frontend can group statuses into buckets.
    statuses = [s for s in status.split(",") if s] if status else None

    if request.user.role == "doctor":
        # The doctor sees paid appointments, and booking requests (paid for
        # after they accept) — never a "Consult now" checkout still in progress.
        qs = Appointment.objects.select_related("doctor__user", "patient__user", "refund_request", "scribe_transcript").filter(
            doctor__user=request.user
        ).filter(
            Q(is_paid=True)
            | Q(payments__status__in=[Payment.Status.PAID, Payment.Status.REFUND_PENDING, Payment.Status.REFUNDED])
            | Q(status=Appointment.Status.CANCELED_REFUNDED)
            | (Q(kind=Appointment.Kind.SCHEDULED) & ~Q(status=Appointment.Status.PENDING_PAYMENT))
        ).exclude(
            # Patients waiting in the doctor's queue show on the Today tab
            # (GET /queue/doctor) until they're called in.
            status=Appointment.Status.QUEUED
        ).distinct()
        if patient_id:
            qs = qs.filter(patient_id=patient_id)
        if search:
            qs = qs.filter(
                Q(patient__user__first_name__icontains=search) | Q(patient__user__last_name__icontains=search)
            )
    elif request.user.role == "patient":
        # Unpaid booking holds aren't bookings yet (booking_holds.py).
        qs = Appointment.objects.select_related("doctor__user", "patient__user", "refund_request", "review").filter(
            patient__user=request.user
        ).exclude(status=Appointment.Status.PENDING_PAYMENT)
        if search:
            qs = qs.filter(
                Q(doctor__user__first_name__icontains=search) | Q(doctor__user__last_name__icontains=search)
            )
    else:
        raise HttpError(403, "Only doctors and patients can access appointments")

    if tab == "upcoming":
        active_statuses = [
            # A patient's own "Consult now" place in line shows with their
            # upcoming visits (doctors see their queue on its own page).
            *([Appointment.Status.QUEUED] if request.user.role == "patient" else []),
            Appointment.Status.CONFIRMED,
            Appointment.Status.IN_PROGRESS,
            Appointment.Status.PENDING_CONFIRMATION,
            Appointment.Status.AWAITING_PAYMENT,
            Appointment.Status.PENDING,
            Appointment.Status.CANCELLATION_REQUESTED,
        ]
        qs = qs.filter(status__in=active_statuses)
        if exclude_today and request.user.role == "doctor":
            # Exactly what the doctor's Today tab shows (_timeline in
            # queue_api.py), so nothing ends up on neither list.
            on_today_tab = Q(schedule_date=timezone.localdate(), status__in=UPCOMING_BOOKED_STATUSES)
            live = live_session(request.user.doctor_profile)
            if live:
                on_today_tab |= Q(id=live.id)
            qs = qs.exclude(on_today_tab)
        return qs.order_by(
            Case(
                When(status=Appointment.Status.IN_PROGRESS, then=Value(0)),
                default=Value(1),
                output_field=IntegerField(),
            ),
            "schedule_date",
            "schedule_time",
            "-updated_at",
        )
    elif tab == "soon":
        # Retired: Upcoming now holds every future booking. A page opened
        # before that change may still ask for this tab; it must not list
        # those bookings a second time, or fall through to the plain list below.
        return qs.none()
    elif tab == "archive":
        qs = qs.filter(status=Appointment.Status.COMPLETED)
        return qs.order_by("-updated_at", "-schedule_date", "-schedule_time")
    elif tab == "cancelled":
        qs = qs.filter(status__in=NOT_HELD_STATUSES)
        return qs.order_by("-updated_at", "-schedule_date", "-schedule_time")
    else:
        qs = _hide_settled_cancellations(qs)
        if statuses:
            qs = qs.filter(status__in=statuses)
        elif request.user.role == "doctor" and not patient_id:
            cutoff = date.today() - timedelta(days=3)
            qs = qs.exclude(Q(status=Appointment.Status.COMPLETED, schedule_date__lt=cutoff))
        elif request.user.role == "patient":
            cutoff = date.today() - timedelta(days=3)
            qs = qs.exclude(Q(status=Appointment.Status.COMPLETED, schedule_date__lt=cutoff))
        return qs.order_by("-schedule_date", "-schedule_time")


# Activity status for a page of appointments, so the list can keep its online
# dots fresh without refetching (and re-rendering) every appointment. Scoped
# to the caller's own appointments, so presence is only ever visible to the
# other party of a booking. NOTE: must stay registered before "/{id}" below,
# which would otherwise swallow "presence" as an id.
@router.post("/sweeps/run")
def run_sweeps_now(request):
    """Staff/testing: apply every time-based rule immediately instead of
    waiting for someone to load an appointment page."""
    if request.user.role != "staff":
        raise HttpError(403, "Only staff can run the sweeps")
    return run_all_sweeps()


MAX_PRESENCE_IDS = 100

@router.get("/presence", response=list[AppointmentPresenceOutSchema])
def list_appointment_presence(request, ids: str = ""):
    appointment_ids = [int(part) for part in ids.split(",") if part.strip().isdigit()][:MAX_PRESENCE_IDS]
    if not appointment_ids:
        return []
    return Appointment.objects.select_related("doctor__user", "patient__user").filter(
        Q(doctor__user=request.user) | Q(patient__user=request.user),
        id__in=appointment_ids,
    )


@router.get("/{id}", response=AppointmentDetailOutSchema)
def get_appointment(request, id: int):
    # The waiting patient polls this, so a doctor who doesn't show is caught
    # (and the patient refunded) without anyone else opening the app.
    run_all_sweeps()
    qs = Appointment.objects.select_related(
        "doctor__user",
        "patient__user",
        "emr",
        "refund_request",
        "review",
        "scribe_transcript",
    )
    if request.user.role == "doctor":
        appointment = qs.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = qs.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can access appointments")

    if appointment is None:
        raise HttpError(404, "Appointment not found")
    return appointment


@router.post("/{id}/accept", response=AppointmentDetailOutSchema)
def accept_appointment(request, id: int):
    """Step 2 Path A: Doctor accepts initial appointment booking.
    A request not yet paid for moves to AWAITING_PAYMENT, with the deadline
    the patient has to pay by (it's confirmed once paid). One paid before the
    doctor's answer — the old order — is CONFIRMED straight away."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can accept appointments")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if not appointment.doctor.verification_status:
        raise HttpError(403, "Only verified doctors can accept appointments")
    if appointment.status not in (Appointment.Status.PENDING_CONFIRMATION, Appointment.Status.PENDING):
        raise HttpError(400, f"Cannot accept appointment in status '{appointment.status}'")
    if appointment.is_reschedule:
        raise HttpError(400, "Please use the reschedule review endpoint for reschedule requests")

    paid = _has_paid(appointment)
    if not paid and timezone.now() >= appointment_start(appointment):
        raise HttpError(400, "This request's time has already passed, so it can't be accepted.")

    old_status = appointment.status
    if paid:
        appointment.status = Appointment.Status.CONFIRMED
        appointment.save()
    else:
        appointment.status = Appointment.Status.AWAITING_PAYMENT
        appointment.payment_due_at = payment_deadline(appointment)
        appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=appointment.status,
        reason="Doctor accepted appointment" if paid else "Doctor accepted appointment - awaiting payment",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    time_str = appointment.schedule_time.strftime("%I:%M %p").lstrip("0")
    if paid:
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Appointment confirmed",
            body=f"{doctor_label} confirmed your appointment on {appointment.schedule_date} at {time_str}.",
            link="/appointments",
            related_appointment=appointment,
            is_urgent=True,
        )
    else:
        due = timezone.localtime(appointment.payment_due_at)
        due_label = due.strftime("%I:%M %p").lstrip("0")
        if due.date() != timezone.localdate():
            due_label += f" on {due.date()}"
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Accepted — please pay to confirm",
            body=(
                f"{doctor_label} accepted your appointment on {appointment.schedule_date} at {time_str}. "
                f"Pay by {due_label} to confirm it; unpaid bookings are cancelled at the deadline."
            ),
            link="/appointments",
            related_appointment=appointment,
            is_urgent=True,
        )
    return appointment


@router.post("/{id}/reject", response=AppointmentDetailOutSchema)
def reject_appointment(request, id: int, data: RejectAppointmentSchema):
    """Step 2 Path B: Doctor declines the initial booking. A request isn't paid
    for until it's accepted, so usually nothing is owed; a booking paid before
    the doctor's answer is refunded automatically (the patient isn't at fault)."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can reject appointments")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status not in (Appointment.Status.PENDING_CONFIRMATION, Appointment.Status.PENDING):
        raise HttpError(400, f"Cannot reject appointment in status '{appointment.status}'")
    if appointment.is_reschedule:
        raise HttpError(400, "Please use the reschedule review endpoint for reschedule requests")

    reason = data.reason or "Doctor unavailable at scheduled time"

    old_status = appointment.status
    appointment.status = Appointment.Status.CANCELLED
    appointment.cancellation_reason = reason
    appointment.cancelled_by = Appointment.Party.DOCTOR
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CANCELLED,
        reason=f"Doctor declined appointment: {reason}",
    )
    paid = _has_paid(appointment)
    log_cancelled(appointment, Appointment.Party.DOCTOR, f"Doctor declined the booking: {reason}", unpaid=not paid)
    if not paid:
        drop_booking_intake(appointment)

    refund_request = open_refund(
        appointment,
        reason=f"Doctor declined appointment: {reason}",
        reason_code=RefundRequest.ReasonCode.DOCTOR_DECLINED,
        cancelled_by=RefundRequest.CancelledBy.DOCTOR,
    )

    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Appointment declined",
        body=f"{_doctor_label(request.user)} was unable to accept your appointment on {appointment.schedule_date}. {patient_refund_note(refund_request)}".strip(),
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    appointment.refresh_from_db()
    return appointment


@router.post("/{id}/reschedule-request", response=AppointmentDetailOutSchema)
def request_reschedule(request, id: int, data: RescheduleRequestSchema):
    """Step 3 Branch 1: Patient requests a reschedule for a confirmed appointment.
    Updates status to PENDING_CONFIRMATION with is_reschedule=True.
    Payment remains attached ($0 extra fee)."""
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can request a reschedule")
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, "Only confirmed appointments can be rescheduled")

    _check_new_slot(appointment, data.schedule_date, data.schedule_time)

    old_status = appointment.status
    appointment.status = Appointment.Status.PENDING_CONFIRMATION
    appointment.is_reschedule = True
    appointment.reschedule_date = data.schedule_date
    appointment.reschedule_time = data.schedule_time
    appointment.reschedule_reason = data.reason
    appointment.reschedule_requested_by = Appointment.Party.PATIENT
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.PENDING_CONFIRMATION,
        reason=f"Patient requested reschedule to {data.schedule_date} {data.schedule_time}. Note: {data.reason}",
    )
    log_reschedule_requested(appointment, Appointment.Party.PATIENT, data.reason)

    patient_name = request.user.get_full_name()
    time_str = data.schedule_time.strftime("%I:%M %p").lstrip("0")
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="Reschedule Request",
        body=f"{patient_name} requested to reschedule their appointment to {data.schedule_date} at {time_str}.",
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    return appointment


def _check_new_slot(appointment, new_date, new_time):
    doctor = appointment.doctor
    rate = appointment.consultation_rate
    duration = rate.duration_minutes if rate else appointment.duration_minutes
    end_date, end_time = _compute_schedule_end(new_date, new_time, duration)
    new_start = timezone.make_aware(datetime.combine(new_date, new_time), timezone.get_current_timezone())
    if new_start <= timezone.now():
        raise HttpError(400, "Pick a time in the future")
    if not _is_doctor_available(doctor, new_date, new_time, end_date, end_time):
        raise HttpError(400, "Doctor is not available at the selected date/time")
    if _has_conflict(doctor, new_date, new_time, end_date, end_time, exclude_appointment_id=appointment.id, include_holds=False):
        raise HttpError(409, "This time slot is already booked")
    if time_is_reserved(doctor, new_date, new_time, end_date, end_time):
        raise HttpError(409, SLOT_RESERVED_MESSAGE)
    if _has_conflict(doctor, new_date, new_time, end_date, end_time, exclude_appointment_id=appointment.id):
        raise HttpError(409, SLOT_ON_HOLD_MESSAGE)
    return end_date, end_time


def _move_to_reschedule_slot(appointment):
    """Moves a confirmed appointment onto its pending reschedule slot."""
    old_date, old_time = appointment.schedule_date, appointment.schedule_time
    appointment.schedule_date = appointment.reschedule_date
    appointment.schedule_time = appointment.reschedule_time
    _clear_reschedule(appointment)
    appointment.status = Appointment.Status.CONFIRMED
    appointment.save()
    return old_date, old_time


def _clear_reschedule(appointment):
    appointment.reschedule_date = None
    appointment.reschedule_time = None
    appointment.is_reschedule = False
    appointment.reschedule_reason = ""
    appointment.reschedule_requested_by = ""


@router.post("/{id}/reschedule-review", response=AppointmentDetailOutSchema)
def review_reschedule(request, id: int, data: RescheduleReviewSchema):
    """Step 3 Branch 1 Doctor Review (patient-requested reschedules):
    - If Accept: UPDATE SLOT & CONFIRM. Old slot frees up, new slot locks in.
    - If Reject: REVERT TO ORIGINAL SLOT. Booking stays valid at original time."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can review reschedule requests")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.PENDING_CONFIRMATION or not appointment.is_reschedule:
        raise HttpError(400, "No pending reschedule request found for this appointment")
    if appointment.reschedule_requested_by == Appointment.Party.DOCTOR:
        raise HttpError(400, "You proposed this new time; the patient has to answer it")

    doctor = appointment.doctor
    doctor_label = _doctor_label(request.user)

    if data.decision == "accept":
        rate = appointment.consultation_rate
        duration = rate.duration_minutes if rate else appointment.duration_minutes
        end_date, end_time = _compute_schedule_end(appointment.reschedule_date, appointment.reschedule_time, duration)

        if _has_conflict(doctor, appointment.reschedule_date, appointment.reschedule_time, end_date, end_time, exclude_appointment_id=appointment.id):
            raise HttpError(409, "The requested time slot has already been taken by another booking")

        old_date, old_time = _move_to_reschedule_slot(appointment)
        new_date, new_time = appointment.schedule_date, appointment.schedule_time

        AppointmentStatusHistory.objects.create(
            appointment=appointment,
            changed_by=request.user,
            old_status=Appointment.Status.PENDING_CONFIRMATION,
            new_status=Appointment.Status.CONFIRMED,
            reason=f"Doctor accepted reschedule from {old_date} {old_time} to {new_date} {new_time}",
        )
        log_rescheduled(appointment, old_date, old_time)

        time_str = new_time.strftime("%I:%M %p").lstrip("0")
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Reschedule accepted",
            body=f"{doctor_label} accepted your reschedule request. Your appointment is confirmed for {new_date} at {time_str}.",
            link="/appointments",
            related_appointment=appointment,
            is_urgent=True,
        )
    elif data.decision == "reject":
        rejected_date = appointment.reschedule_date
        rejected_time = appointment.reschedule_time
        _clear_reschedule(appointment)
        appointment.status = Appointment.Status.CONFIRMED
        appointment.save()

        AppointmentStatusHistory.objects.create(
            appointment=appointment,
            changed_by=request.user,
            old_status=Appointment.Status.PENDING_CONFIRMATION,
            new_status=Appointment.Status.CONFIRMED,
            reason=f"Doctor declined reschedule to {rejected_date} {rejected_time}. Reverted to original slot.",
        )
        log_reschedule_not_accepted(appointment, rejected_date, rejected_time)

        time_str = appointment.schedule_time.strftime("%I:%M %p").lstrip("0")
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Reschedule request declined",
            body=f"{doctor_label} was unable to accept your reschedule request. Your appointment remains confirmed for {appointment.schedule_date} at {time_str}.",
            link="/appointments",
            related_appointment=appointment,
        )
    else:
        raise HttpError(400, "Decision must be 'accept' or 'reject'")

    return appointment


@router.post("/{id}/propose-reschedule", response=AppointmentDetailOutSchema)
def propose_reschedule(request, id: int, data: RescheduleRequestSchema):
    """Doctor proposes a new time for a confirmed appointment. The patient
    accepts (payment carries over) or declines (treated as the doctor
    cancelling: automatic full refund). Unanswered by the earlier of the two
    times, it's cancelled and refunded the same way."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can propose a new time")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, "Only confirmed appointments can be rescheduled")

    _check_new_slot(appointment, data.schedule_date, data.schedule_time)

    appointment.status = Appointment.Status.PENDING_CONFIRMATION
    appointment.is_reschedule = True
    appointment.reschedule_date = data.schedule_date
    appointment.reschedule_time = data.schedule_time
    appointment.reschedule_reason = data.reason
    appointment.reschedule_requested_by = Appointment.Party.DOCTOR
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=Appointment.Status.CONFIRMED,
        new_status=Appointment.Status.PENDING_CONFIRMATION,
        reason=f"Doctor proposed a new time: {data.schedule_date} {data.schedule_time}. Note: {data.reason}",
    )
    log_reschedule_requested(appointment, Appointment.Party.DOCTOR, data.reason)

    time_str = data.schedule_time.strftime("%I:%M %p").lstrip("0")
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_REQUEST,
        title="Your doctor proposed a new time",
        body=(
            f"{_doctor_label(request.user)} asked to move your appointment to {data.schedule_date} at {time_str}. "
            "Accept it, or decline for a full refund."
        ),
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    return appointment


@router.post("/{id}/reschedule-response", response=AppointmentDetailOutSchema)
def respond_to_reschedule(request, id: int, data: RescheduleResponseSchema):
    """Patient answers a doctor-proposed new time."""
    if request.user.role != "patient":
        raise HttpError(403, "Only the patient can answer a proposed time")
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if not (
        appointment.status == Appointment.Status.PENDING_CONFIRMATION
        and appointment.is_reschedule
        and appointment.reschedule_requested_by == Appointment.Party.DOCTOR
    ):
        raise HttpError(400, "There's no proposed time from your doctor to answer")

    doctor_user = appointment.doctor.user
    patient_name = request.user.get_full_name()

    if data.decision == "accept":
        rate = appointment.consultation_rate
        duration = rate.duration_minutes if rate else appointment.duration_minutes
        end_date, end_time = _compute_schedule_end(appointment.reschedule_date, appointment.reschedule_time, duration)
        if _has_conflict(appointment.doctor, appointment.reschedule_date, appointment.reschedule_time, end_date, end_time, exclude_appointment_id=appointment.id):
            raise HttpError(409, "That time has since been taken. Please decline and book again.")

        old_date, old_time = _move_to_reschedule_slot(appointment)
        AppointmentStatusHistory.objects.create(
            appointment=appointment,
            changed_by=request.user,
            old_status=Appointment.Status.PENDING_CONFIRMATION,
            new_status=Appointment.Status.CONFIRMED,
            reason=f"Patient accepted the doctor's new time: {old_date} {old_time} -> {appointment.schedule_date} {appointment.schedule_time}",
        )
        log_rescheduled(appointment, old_date, old_time)
        notify(
            recipient=doctor_user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="New time accepted",
            body=f"{patient_name} accepted your proposed time: {appointment.schedule_date} at {appointment.schedule_time.strftime('%I:%M %p').lstrip('0')}.",
            link="/appointments",
            related_appointment=appointment,
            is_urgent=True,
        )
        return appointment

    if data.decision != "reject":
        raise HttpError(400, "Decision must be 'accept' or 'reject'")

    reason = (data.reason or "").strip() or "Patient declined the doctor's proposed new time"
    declined_date, declined_time = appointment.reschedule_date, appointment.reschedule_time
    _clear_reschedule(appointment)
    appointment.status = Appointment.Status.CANCELLED
    appointment.cancellation_reason = reason
    appointment.cancelled_by = Appointment.Party.DOCTOR
    appointment.save()
    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=Appointment.Status.PENDING_CONFIRMATION,
        new_status=Appointment.Status.CANCELLED,
        reason=reason,
    )
    log_cancelled(
        appointment,
        Appointment.Party.PATIENT,
        f"You declined the proposed new time ({slot_label(declined_date, declined_time)}): {reason}",
    )
    refund_request = open_refund(
        appointment,
        reason=reason,
        reason_code=RefundRequest.ReasonCode.DOCTOR_RESCHEDULE_DECLINED,
        cancelled_by=RefundRequest.CancelledBy.DOCTOR,
    )
    notify(
        recipient=doctor_user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Proposed time declined",
        body=f"{patient_name} declined your proposed new time, so the appointment was cancelled and refunded.",
        link="/appointments?tab=cancelled",
        related_appointment=appointment,
        is_urgent=True,
    )
    appointment.refresh_from_db()
    return appointment


@router.post("/{id}/request-cancellation", response=AppointmentDetailOutSchema)
def request_cancellation(request, id: int, data: CancellationRequestSchema):
    """Step 3 Branch 2: Patient cancels a confirmed booking.
    - Within 24 hours of paying (and under the monthly limit): cancelled at
      once and refunded automatically — no doctor approval step.
    - After that, only as an emergency: cancelled, and the refund goes to an
      admin for review."""
    if request.user.role != "patient":
        raise HttpError(403, "Only patients can request cancellation")
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, "Only confirmed appointments can be cancelled here")
    if not (data.reason or "").strip():
        raise HttpError(400, "A cancellation reason is required")

    emergency = bool(data.emergency) and not patient_cancellation_window_open(appointment)
    if emergency:
        reason_code = RefundRequest.ReasonCode.PATIENT_EMERGENCY
    else:
        _ensure_patient_can_cancel(appointment)
        reason_code = RefundRequest.ReasonCode.PATIENT_CANCELLED

    old_status = appointment.status
    appointment.status = Appointment.Status.CANCELLED
    appointment.cancellation_reason = data.reason
    appointment.cancelled_by = Appointment.Party.PATIENT
    appointment.save()
    delete_scribe_for_appointment(appointment)

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CANCELLED,
        reason=f"{'Emergency cancellation' if emergency else 'Patient cancelled'}: {data.reason}",
    )
    log_cancelled(appointment, Appointment.Party.PATIENT, f"{'Emergency: ' if emergency else ''}{data.reason}")

    refund_request = open_refund(
        appointment,
        reason=data.reason,
        reason_code=reason_code,
        cancelled_by=RefundRequest.CancelledBy.PATIENT,
    )

    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Emergency cancellation" if emergency else "Appointment cancelled",
        body=f"{request.user.get_full_name()} cancelled their appointment on {appointment.schedule_date}. Reason: {data.reason}"[:500],
        link="/appointments?tab=cancelled",
        related_appointment=appointment,
        is_urgent=True,
    )
    notify(
        recipient=request.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Appointment cancelled",
        body=f"Your appointment on {appointment.schedule_date} was cancelled. {patient_refund_note(refund_request)}".strip(),
        link="/appointments?tab=cancelled",
        related_appointment=appointment,
    )
    appointment.refresh_from_db()
    return appointment


@router.post("/{id}/void-payment", response=AppointmentDetailOutSchema)
def void_payment(request, id: int, data: VoidPaymentSchema):
    """Doctor approves a cancellation request made before patients could
    cancel directly (CANCELLATION_REQUESTED), or cancels a confirmed booking
    themselves. Either way the patient is refunded automatically."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can void payment")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status not in (Appointment.Status.CANCELLATION_REQUESTED, Appointment.Status.CONFIRMED):
        raise HttpError(400, f"Cannot void payment for appointment in status '{appointment.status}'")

    reason = appointment.cancellation_reason or data.notes or "Doctor voided payment upon cancellation"
    # Voiding from CONFIRMED (no patient request on file) is the doctor
    # cancelling on their own; otherwise the patient asked first.
    if appointment.status == Appointment.Status.CANCELLATION_REQUESTED:
        cancelled_by = RefundRequest.CancelledBy.PATIENT
        reason_code = RefundRequest.ReasonCode.PATIENT_CANCELLATION_APPROVED
    else:
        cancelled_by = RefundRequest.CancelledBy.DOCTOR
        reason_code = RefundRequest.ReasonCode.DOCTOR_CANCELLED

    old_status = appointment.status
    appointment.status = Appointment.Status.CANCELLED
    appointment.cancelled_by = cancelled_by
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CANCELLED,
        reason=f"Doctor approved cancellation: {reason}",
    )
    log_cancelled(appointment, cancelled_by, reason)

    refund_request = open_refund(appointment, reason=reason, reason_code=reason_code, cancelled_by=cancelled_by)

    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Cancellation approved",
        body=f"{_doctor_label(request.user)} approved your cancellation. {patient_refund_note(refund_request)}".strip(),
        link="/appointments",
        related_appointment=appointment,
        is_urgent=True,
    )
    appointment.refresh_from_db()
    return appointment


@router.post("/{id}/decline-cancellation", response=AppointmentDetailOutSchema)
def decline_cancellation(request, id: int, data: RejectAppointmentSchema):
    """Doctor declines cancellation request; reverts status back to CONFIRMED."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only doctors can decline cancellation requests")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.CANCELLATION_REQUESTED:
        raise HttpError(400, "This appointment does not have a pending cancellation request")

    old_status = appointment.status
    appointment.status = Appointment.Status.CONFIRMED
    appointment.save()

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=Appointment.Status.CONFIRMED,
        reason=f"Doctor declined cancellation request: {data.reason}",
    )

    doctor_label = f"Dr. {request.user.first_name} {request.user.last_name}".strip()
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
        title="Cancellation request declined",
        body=f"{doctor_label} declined your cancellation request. Your appointment remains confirmed for {appointment.schedule_date}.",
        link="/appointments",
        related_appointment=appointment,
    )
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

    if new_status == Appointment.Status.COMPLETED:
        raise HttpError(400, "End the consultation from the call to mark it completed")
    if new_status == Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "Start the consultation from the call")

    if new_status not in ALLOWED_TRANSITIONS.get(old_status, set()):
        raise HttpError(400, f"Cannot change status from '{old_status}' to '{new_status}'")

    if request.user.role == "patient" and new_status not in PATIENT_ALLOWED_NEW_STATUSES:
        raise HttpError(403, "Patients can only cancel appointments")

    if request.user.role == "patient" and old_status == Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "A consultation that has already started can't be cancelled. Leave the call instead, or ask for a review afterwards if something went wrong.")

    paid = _has_paid(appointment)
    # Withdrawing a booking not paid for yet isn't cancelling a booked
    # appointment: no 24-hour window and no monthly limit.
    if new_status == Appointment.Status.CANCELLED and request.user.role == "patient" and paid:
        _ensure_patient_can_cancel(appointment)

    if request.user.role == "doctor" and new_status == Appointment.Status.CONFIRMED:
        if not appointment.doctor.verification_status:
            raise HttpError(403, "Only verified doctors can accept appointments")
        doctor_has_scheduled_deletion = request.user.deletion_requests.filter(
            status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
        ).exists()
        if doctor_has_scheduled_deletion:
            raise HttpError(
                403,
                "You cannot accept appointments while your account deletion is scheduled. "
                "Please cancel your account deletion request in Settings to accept appointments."
            )

    if new_status == Appointment.Status.CONFIRMED and not paid:
        # A request is accepted through POST /{id}/accept, which asks the
        # patient to pay; it's confirmed once they have.
        raise HttpError(400, "Accept the request instead: it's confirmed once the patient pays.")

    if new_status == Appointment.Status.CANCELLED and not data.reason:
        raise HttpError(400, "A cancellation reason is required")

    is_cancelling_paid = new_status == Appointment.Status.CANCELLED and paid

    appointment.status = new_status
    if new_status == Appointment.Status.CANCELLED:
        appointment.cancellation_reason = data.reason
        appointment.cancelled_by = Appointment.Party.PATIENT if request.user.role == "patient" else Appointment.Party.DOCTOR
    appointment.save()

    if new_status == Appointment.Status.CANCELLED:
        appointment.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED)
        if not paid:
            drop_booking_intake(appointment)
        if old_status == Appointment.Status.IN_PROGRESS:
            delete_room_for_appointment(appointment)
        delete_scribe_for_appointment(appointment)

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=new_status,
        reason=data.reason,
    )
    if new_status == Appointment.Status.CANCELLED:
        log_cancelled(
            appointment,
            appointment.cancelled_by,
            data.reason,
            unpaid=not paid,
        )

    # A patient cancelling inside their window, or a doctor cancelling, is
    # refunded automatically (see payments.refunds).
    refund_request = None
    if is_cancelling_paid:
        refund_reason_text = data.refund_reason or data.reason or f"{request.user.role.capitalize()} cancelled appointment"
        if request.user.role == "patient":
            cancelled_by = RefundRequest.CancelledBy.PATIENT
            reason_code = RefundRequest.ReasonCode.PATIENT_CANCELLED
        else:
            cancelled_by = RefundRequest.CancelledBy.DOCTOR
            reason_code = RefundRequest.ReasonCode.DOCTOR_CANCELLED
        refund_request = open_refund(
            appointment, reason=refund_reason_text, reason_code=reason_code, cancelled_by=cancelled_by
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
                related_appointment=appointment,
                is_urgent=True,
            )
            notify(
                recipient=request.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"Your appointment on {appointment.schedule_date} was cancelled. {patient_refund_note(refund_request)}".strip(),
                link="/appointments?tab=cancelled",
                related_appointment=appointment,
            )
        else:
            notify(
                recipient=appointment.patient.user,
                notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
                title="Appointment cancelled",
                body=f"{_doctor_label(request.user)} cancelled your appointment on {appointment.schedule_date}. {patient_refund_note(refund_request)}".strip(),
                link="/appointments",
                related_appointment=appointment,
                is_urgent=True,
            )
    elif new_status == Appointment.Status.CONFIRMED and request.user.role == "doctor":
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_CONFIRMED,
            title="Appointment confirmed",
            body=f"{_doctor_label(request.user)} confirmed your appointment on {appointment.schedule_date}.",
            link="/appointments",
            related_appointment=appointment,
        )

    appointment.refresh_from_db()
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

    if appointment.status != Appointment.Status.CONFIRMED:
        raise HttpError(400, f"Cannot start a meet from status '{appointment.status}'")

    if not _is_meet_available(appointment):
        raise HttpError(400, "It's not yet time for this appointment")

    current = live_session(appointment.doctor, exclude_appointment_id=appointment.id)
    if current:
        name = f"{current.patient.user.first_name} {current.patient.user.last_name}".strip()
        raise HttpError(409, f"Finish your current consultation with {name} first.")

    old_status = appointment.status
    now = timezone.now()
    appointment.status = Appointment.Status.IN_PROGRESS
    appointment.meeting_started_at = now
    if appointment.doctor_joined_at is None:
        appointment.doctor_joined_at = now
    appointment.save()
    delete_scribe_for_appointment(appointment)

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=old_status,
        new_status=appointment.status,
        reason="Meeting started",
    )

    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.MEET_STARTED,
        title="Consultation started",
        body=f"{_doctor_label(request.user)} started your consultation — join now.",
        link=f"/room/{appointment.id}",
        related_appointment=appointment,
        is_urgent=True,
    )
    return appointment

@router.patch("/{id}/end-meet", response=AppointmentDetailOutSchema)
def end_meet(request, id: int):
    """Ends the session. It only counts as COMPLETED (and releases the
    doctor's payout after the review window) if the patient actually joined;
    if they never did, it's recorded as a patient no-show — allowed only once
    the grace period after the start time has passed."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can end the meet")

    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if appointment.status != Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "This meeting is not in progress")

    if not patient_has_joined(appointment) and timezone.now() < patient_no_show_available_at(appointment):
        available = timezone.localtime(patient_no_show_available_at(appointment)).strftime("%I:%M %p").lstrip("0")
        raise HttpError(
            400,
            f"The patient hasn't joined yet. Please wait — if they still haven't joined by {available}, "
            "ending the call records it as a patient no-show.",
        )

    finish_session(appointment, changed_by=request.user)
    _notify_session_outcome(appointment, request.user)
    return appointment


@router.post("/{id}/mark-patient-no-show", response=AppointmentDetailOutSchema)
def mark_patient_no_show(request, id: int):
    """The doctor started the session and waited out the grace period; the
    patient never joined. No refund (the patient may ask for a review), and
    the doctor's earning is released after the review window."""
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can mark a no-show")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status != Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "Start the consultation and wait in the call before marking a no-show")
    if patient_has_joined(appointment):
        raise HttpError(400, "The patient joined this consultation, so it can't be marked a no-show")
    if timezone.now() < patient_no_show_available_at(appointment):
        available = timezone.localtime(patient_no_show_available_at(appointment)).strftime("%I:%M %p").lstrip("0")
        raise HttpError(400, f"You can mark a no-show from {available}, once the grace period is over")

    finish_session(appointment, changed_by=request.user, reason="Doctor marked the patient as a no-show")
    _notify_session_outcome(appointment, request.user)
    return appointment


def _notify_session_outcome(appointment, doctor_user):
    doctor_label = _doctor_label(doctor_user)
    if appointment.status == Appointment.Status.COMPLETED:
        notify(
            recipient=appointment.patient.user,
            notification_type=Notification.NotificationType.APPOINTMENT_COMPLETED,
            title="Consultation ended",
            body=f"Your consultation with {doctor_label} has ended.",
            link="/appointments",
            related_appointment=appointment,
        )
        return
    hours = int(earning_release_delay().total_seconds() // 3600)
    notify(
        recipient=appointment.patient.user,
        notification_type=Notification.NotificationType.APPOINTMENT_CANCELLED,
        title="Missed consultation",
        body=(
            f"You didn't join your {appointment.schedule_date} consultation with {doctor_label}, so it was recorded as "
            f"a no-show and the fee isn't refundable. If you had an emergency or a technical problem, you can ask "
            f"for a review from Appointments within {hours} hours."
        ),
        link="/appointments?tab=cancelled",
        related_appointment=appointment,
        is_urgent=True,
    )


@router.post("/{id}/refund-review", response=AppointmentDetailOutSchema)
def request_refund_review(request, id: int, data: RefundReviewRequestSchema):
    """Patient asks an admin to review a patient no-show (e.g. an emergency)
    or a problem with a completed session. Only inside the review window,
    while the doctor's earning is still on hold — so an approved refund
    never has to be clawed back from a payout."""
    if request.user.role != "patient":
        raise HttpError(403, "Only the patient can ask for a review")
    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if appointment.status not in (Appointment.Status.PATIENT_NO_SHOW, Appointment.Status.COMPLETED):
        raise HttpError(400, "A review can only be asked for a missed or completed consultation")
    if hasattr(appointment, "refund_request"):
        raise HttpError(409, "A refund has already been requested for this appointment")
    if not (data.reason or "").strip():
        raise HttpError(400, "Tell us what happened")
    ended = appointment.meeting_ended_at or appointment.updated_at
    if timezone.now() > ended + earning_release_delay():
        raise HttpError(400, "The review window for this consultation has closed")

    reason_code = (
        RefundRequest.ReasonCode.NO_SHOW_APPEAL
        if appointment.status == Appointment.Status.PATIENT_NO_SHOW
        else RefundRequest.ReasonCode.SESSION_ISSUE
    )
    refund_request = open_refund(
        appointment,
        reason=data.reason.strip(),
        reason_code=reason_code,
        cancelled_by="",
        automatic=False,
    )
    if refund_request is None:
        raise HttpError(400, "There is no payment on this appointment to review")

    AppointmentStatusHistory.objects.create(
        appointment=appointment,
        changed_by=request.user,
        old_status=appointment.status,
        new_status=appointment.status,
        reason=f"Patient asked for a refund review: {data.reason.strip()}",
    )
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.REFUND_REQUESTED,
        title="Refund review requested",
        body=f"{request.user.get_full_name()} asked for a review of the {appointment.schedule_date} consultation. Its payout is on hold until an admin decides.",
        link="/appointments",
        related_appointment=appointment,
    )
    appointment.refresh_from_db()
    return appointment

@router.patch("/{id}/scribe-consent", response=AppointmentDetailOutSchema)
def set_scribe_consent(request, id: int, data: ScribeConsentUpdateSchema):
    if request.user.role != "patient":
        raise HttpError(403, "Only the patient can grant or deny AI Scribe consent")

    appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if data.consent not in (Appointment.ScribeConsent.ACCEPTED, Appointment.ScribeConsent.DECLINED):
        raise HttpError(400, "Consent must be 'accepted' or 'declined'")

    appointment.ai_scribe_consent = data.consent
    appointment.save(update_fields=["ai_scribe_consent", "updated_at"])

    if data.consent == Appointment.ScribeConsent.DECLINED:
        # Consent withdrawn: drop any call audio already uploaded for AI Scribe.
        delete_scribe_audio(appointment)

    patient_label = f"{request.user.first_name} {request.user.last_name}".strip()
    accepted = data.consent == Appointment.ScribeConsent.ACCEPTED
    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.SCRIBE_CONSENT_RESPONSE,
        title="AI Scribe permission granted" if accepted else "AI Scribe permission declined",
        body=(
            f"{patient_label} allowed AI Scribe for this consultation."
            if accepted
            else f"{patient_label} declined AI Scribe for this consultation."
        ),
        link=f"/room/{appointment.id}",
        related_appointment=appointment,
        is_urgent=True,
    )
    return appointment


@router.patch("/{id}/call-presence", response=AppointmentDetailOutSchema)
def set_call_presence(request, id: int, data: CallPresenceUpdateSchema):
    # Each side only ever reports its own presence — a doctor can't flip the
    # patient's flag and vice versa — so this doubles as a lightweight
    # heartbeat the other party's poll picks up to show/hide that
    # participant's call tile.
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
    else:
        raise HttpError(403, "Only doctors and patients can report call presence")

    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if appointment.status != Appointment.Status.IN_PROGRESS:
        # Nothing to track once the meet isn't live — avoid a stray flag
        # lingering true after the meeting has ended or been cancelled.
        return appointment

    # The first time each side really opens the call is kept as evidence for
    # the no-show / completed decision.
    now = timezone.now()
    # Saves only this side's fields: both sides report at about the same time
    # when they join, and writing the whole row could put the other side's
    # flag back to "not in call" while they're connected.
    if request.user.role == "doctor":
        appointment.doctor_in_call = data.in_call
        if data.in_call and appointment.doctor_joined_at is None:
            appointment.doctor_joined_at = now
        fields = ["doctor_in_call", "doctor_joined_at"]
    else:
        appointment.patient_in_call = data.in_call
        if data.in_call and appointment.patient_joined_at is None:
            appointment.patient_joined_at = now
        fields = ["patient_in_call", "patient_joined_at"]
    appointment.save(update_fields=[*fields, "updated_at"])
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

    if not (1 <= data.rating <= 5):
        raise HttpError(400, "Rating must be between 1 and 5")

    display_mode = data.display_mode or Review.DisplayMode.ANONYMOUS
    if display_mode not in Review.DisplayMode.values:
        raise HttpError(400, "display_mode must be 'anonymous' or 'initials'")

    review = Review.objects.create(
        appointment=appointment,
        patient=appointment.patient,
        doctor=appointment.doctor,
        rating=data.rating,
        comment=data.comment,
        display_mode=display_mode,
    )

    if display_mode == Review.DisplayMode.ANONYMOUS:
        reviewer_label = "An anonymous patient"
    elif display_mode == Review.DisplayMode.INITIALS:
        first = (request.user.first_name or "").strip()
        last = (request.user.last_name or "").strip()
        parts = []
        if first:
            parts.append(f"{first[0].upper()}.")
        if last:
            parts.append(f"{last[0].upper()}.")
        reviewer_label = f"A patient ({' '.join(parts)})" if parts else "An anonymous patient"
    else:
        reviewer_label = f"{request.user.first_name} {request.user.last_name}".strip() or "A patient"

    notify(
        recipient=appointment.doctor.user,
        notification_type=Notification.NotificationType.NEW_REVIEW,
        title="New review",
        body=f"{reviewer_label} left a {data.rating}-star review for your consultation.",
        link="/doctor-profile",
    )

    return review

@router.get("/doctors/{doctor_id}/reviews", response=list[ReviewOutSchema], auth=None)
@paginate(PageNumberPagination, page_size=5)
def list_doctor_reviews(request, doctor_id: int, rating: int = None):
    qs = Review.objects.select_related("patient__user").filter(doctor_id=doctor_id)
    if rating is not None:
        qs = qs.filter(rating=rating)
    return qs.order_by("-created_at")
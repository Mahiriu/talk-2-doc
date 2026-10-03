from datetime import datetime, timedelta, time, date
from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.db.models import Q
from django.utils import timezone
from accounts.models import AccountDeletionRequest, Doctor, User
from notifications.models import Notification
from notifications.services import notify
from core.models import ActivityLog
from core.services import log_activity
from payments.models import Payment, RefundRequest
from payments.services import create_refund_request
from telehealth.services import delete_room_for_appointment
from .models import Appointment, AppointmentStatusHistory, Review
from .services import expire_stale_pending_payment, get_patient_cancellation_status
from .schemas import(
    AppointmentCreateSchema, AppointmentOutSchema, AppointmentDetailOutSchema, AppointmentStatusUpdateSchema,
    AppointmentStatusHistoryOutSchema, BookedSlotOutSchema, CallPresenceUpdateSchema, CancellationStatusOutSchema,
    ReviewCreateSchema, ReviewOutSchema, ScribeConsentUpdateSchema, _is_meet_available,
)

"""
API Endpoints

POST   /                          - patient books an appointment
GET    /slots/                     - booked time slots for a doctor on a date (for the booking calendar)
GET    /                          - list my appointments (doctor or patient)
GET    /{id}                      - view one appointment
PATCH  /{id}/status                - confirm/cancel/complete an appointment
PATCH  /{id}/start-meet            - doctor starts the scheduled meet (pending/confirmed -> in_progress)
PATCH  /{id}/end-meet               - doctor ends the meet (in_progress -> completed)
PATCH  /{id}/scribe-consent         - patient grants/denies AI Scribe permission for this consultation
PATCH  /{id}/call-presence          - caller reports whether their own call view is currently open
GET    /{id}/status-history        - view status change history for an appointment
POST   /{id}/review                - patient leaves a review for a completed appointment
GET    /doctors/{doctor_id}/reviews - public: list a doctor's reviews (paginated, optional ?rating= filter)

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
    # Self-healing: an abandoned/unpaid booking shouldn't keep blocking this
    # doctor's slot forever, so stale pending_payment appointments are expired
    # before conflicts are checked.
    expire_stale_pending_payment(doctor)

    new_start = datetime.combine(schedule_date, schedule_time)
    new_end = datetime.combine(end_date, end_time)

    # An existing appointment up to a day before/after could still spill into this window.
    nearby_dates = [schedule_date - timedelta(days=1), schedule_date, schedule_date + timedelta(days=1)]
    candidates = Appointment.objects.filter(
        doctor=doctor,
        schedule_date__in=nearby_dates,
        status__in=[
            Appointment.Status.PENDING_PAYMENT,
            Appointment.Status.PENDING,
            Appointment.Status.CONFIRMED,
            Appointment.Status.IN_PROGRESS,
            Appointment.Status.COMPLETED,
        ],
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

    has_scheduled_deletion = request.user.deletion_requests.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED]
    ).exists()
    if has_scheduled_deletion:
        raise HttpError(
            403,
            "You cannot book consultations while your account deletion is scheduled. "
            "Please cancel your account deletion request in Settings to book an appointment."
        )

    patient = getattr(request.user, "patient_profile", None)
    if patient:
        dob = request.user.date_of_birth
        if not dob:
            raise HttpError(400, "Please update your date of birth in your profile before booking an appointment.")
        today = timezone.localdate()
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        is_minor = age < 18
        consent = getattr(patient, "parental_consent", None)
        if is_minor and (consent is None or not consent.consent_given):
            raise HttpError(403, "Parental or legal guardian consent is required before booking consultations for minor patients.")

    doctor = Doctor.objects.filter(id=data.doctor_id).first()
    if doctor is None:
        raise HttpError(404, "Doctor not found")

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


@router.get("/slots/", response=list[BookedSlotOutSchema])
def list_booked_slots(request, doctor: int, date: date):
    doctor_obj = Doctor.objects.filter(id=doctor).first()
    if doctor_obj is None:
        raise HttpError(404, "Doctor not found")

    expire_stale_pending_payment(doctor_obj)

    return Appointment.objects.filter(
        doctor=doctor_obj,
        schedule_date=date,
        status__in=[
            Appointment.Status.PENDING_PAYMENT,
            Appointment.Status.PENDING,
            Appointment.Status.CONFIRMED,
            Appointment.Status.IN_PROGRESS,
            Appointment.Status.COMPLETED,
        ],
    )


@router.get("/cancellation-status", response=CancellationStatusOutSchema)
def get_cancellation_status(request):
    if request.user.role != "patient":
        raise HttpError(403, "Only patients have a weekly cancellation limit")
    return get_patient_cancellation_status(request.user.patient_profile)


# A cancelled appointment whose refund was approved this long ago is
# considered fully settled and drops out of both the active list and the
# Archive entirely (not just moved) — there's nothing left for either side to
# act on, and the record still exists in the DB for anyone with a direct link.
REFUND_HIDE_GRACE = timedelta(days=2)


def _hide_settled_cancellations(qs):
    cutoff = timezone.now() - REFUND_HIDE_GRACE
    return qs.exclude(
        status=Appointment.Status.CANCELLED,
        refund_request__status=RefundRequest.Status.APPROVED,
        refund_request__reviewed_at__lt=cutoff,
    )


@router.get("/", response=list[AppointmentOutSchema])
@paginate(PageNumberPagination, page_size=10)
def list_appointments(request, patient_id: int = None, search: str = None, status: str = None):
    # Status filters accept a single value or a comma-separated list (e.g.
    # "pending,confirmed") so the frontend can group statuses into buckets.
    statuses = [s for s in status.split(",") if s] if status else None

    if request.user.role == "doctor":
        # Only paid appointments are visible to the doctor.
        qs = Appointment.objects.select_related("patient__user", "refund_request", "scribe_transcript").filter(doctor__user=request.user, is_paid=True)
        qs = _hide_settled_cancellations(qs)
        if patient_id:
            qs = qs.filter(patient_id=patient_id)
        if search:
            qs = qs.filter(
                Q(patient__user__first_name__icontains=search) | Q(patient__user__last_name__icontains=search)
            )
        if statuses:
            qs = qs.filter(status__in=statuses)
        elif not patient_id:
            # Completed consultations remain visible in active appointments for 3 days
            # post-consultation so doctor and patient can communicate. Only archived once
            # older than the 3-day buffer window.
            cutoff = date.today() - timedelta(days=3)
            qs = qs.exclude(Q(status=Appointment.Status.COMPLETED, schedule_date__lt=cutoff))
        return qs.order_by("-schedule_date", "-schedule_time")
    elif request.user.role != "patient":
        raise HttpError(403, "Only doctors and patients can access appointments")

    qs = Appointment.objects.select_related("patient__user", "refund_request", "review").filter(patient__user=request.user)
    qs = _hide_settled_cancellations(qs)
    if statuses:
        qs = qs.filter(status__in=statuses)
    else:
        # Completed appointments stay in the active list for 3 days so patients can message the doctor.
        # Once older than 3 days, they move to Archive.
        cutoff = date.today() - timedelta(days=3)
        qs = qs.exclude(
            Q(status=Appointment.Status.PENDING_PAYMENT)
            | Q(status=Appointment.Status.COMPLETED, schedule_date__lt=cutoff)
        )
    return qs.order_by("-schedule_date", "-schedule_time")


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
        new_status == Appointment.Status.CANCELLED
        and request.user.role == "patient"
        and old_status != Appointment.Status.PENDING_PAYMENT
    ):
        cancellation_status = get_patient_cancellation_status(appointment.patient)
        if cancellation_status["limit_reached"]:
            refresh_label = cancellation_status["refreshes_at"].strftime("%B %d, %Y")
            raise HttpError(
                403,
                f"You've used all {cancellation_status['max']} cancellations allowed this week. "
                f"This limit refreshes on {refresh_label}.",
            )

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

    if new_status == Appointment.Status.CANCELLED and not data.reason:
        raise HttpError(400, "A cancellation reason is required")

    # A patient cancelling a consultation they already paid for must also
    # explain why they want it refunded — requesting the refund is folded
    # into this same cancellation step rather than being a separate action.
    is_patient_cancelling_paid = (
        new_status == Appointment.Status.CANCELLED
        and request.user.role == "patient"
        and appointment.payments.filter(status=Payment.Status.PAID).exists()
    )
    if is_patient_cancelling_paid and not data.refund_reason:
        raise HttpError(400, "A refund reason is required")

    appointment.status = new_status
    if new_status == Appointment.Status.CANCELLED:
        appointment.cancellation_reason = data.reason
    appointment.save()

    if new_status == Appointment.Status.CANCELLED:
        appointment.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED)
        if old_status == Appointment.Status.IN_PROGRESS:
            delete_room_for_appointment(appointment)

    refund_request = None
    if is_patient_cancelling_paid:
        refund_request = create_refund_request(appointment, data.refund_reason)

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
            if refund_request:
                fee_label = f"₱{refund_request.amount}" if refund_request.currency == "PHP" else f"{refund_request.currency} {refund_request.amount}"
                for staff_user in User.objects.filter(role=User.Role.STAFF):
                    notify(
                        recipient=staff_user,
                        notification_type=Notification.NotificationType.REFUND_REQUESTED,
                        title="Refund requested",
                        body=f"{actor_label} requested a {fee_label} refund from Dr. {appointment.doctor.user.get_full_name()}.",
                        link=f"/admin-refunds/{refund_request.id}",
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
    # The meeting is over for both sides regardless of who was still marked
    # present, so their call views should read as "not in call" once it ends.
    appointment.doctor_in_call = False
    appointment.patient_in_call = False
    appointment.save()
    delete_room_for_appointment(appointment)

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
    appointment.save()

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

    if request.user.role == "doctor":
        appointment.doctor_in_call = data.in_call
    else:
        appointment.patient_in_call = data.in_call
    appointment.save()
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
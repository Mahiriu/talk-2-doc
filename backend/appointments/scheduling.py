"""One answer to "is this doctor free, and until when?".

Booked appointments and "Consult now" walk-ins are the same Appointment rows
sharing one doctor's time, so every rule that depends on that time reads it
from here: booking and rescheduling, the slots patients see, Start Meeting,
calling the next walk-in, the wait estimate, and the doctor no-show rule.

Times are naive local datetimes, matching schedule_date/schedule_time.
"""
from datetime import datetime, timedelta

from django.db.models import Max
from django.utils import timezone

from .models import Appointment

S = Appointment.Status

# Everything that takes up the doctor's time. A waiting walk-in doesn't: it
# has no time until the doctor calls it in.
OCCUPYING_STATUSES = [
    S.PENDING_PAYMENT,
    S.PENDING,
    S.PENDING_CONFIRMATION,
    S.CONFIRMED,
    S.CANCELLATION_REQUESTED,
    S.IN_PROGRESS,
]
# Booked visits the doctor still owes, in the order they're due.
UPCOMING_BOOKED_STATUSES = [S.PENDING, S.PENDING_CONFIRMATION, S.CONFIRMED, S.CANCELLATION_REQUESTED]

# A session still running is assumed to last at least this much longer, since
# nobody knows when it will really end: a time right after it isn't offered.
LIVE_SESSION_MIN_REMAINING = timedelta(minutes=10)


def local_now():
    return timezone.localtime(timezone.now()).replace(tzinfo=None)


def schedule_end(schedule_date, schedule_time, duration_minutes):
    """Returns (end_date, end_time), allowing the appointment to roll into the next day."""
    end = datetime.combine(schedule_date, schedule_time) + timedelta(minutes=duration_minutes)
    return end.date(), end.time()


def _occupying(doctor, exclude_appointment_id=None, include_holds=True):
    qs = Appointment.objects.filter(doctor=doctor, status__in=OCCUPYING_STATUSES).exclude(
        # A "Consult now" join still in checkout has no time slot yet.
        kind=Appointment.Kind.ON_DEMAND, status=S.PENDING_PAYMENT,
    )
    if exclude_appointment_id:
        qs = qs.exclude(id=exclude_appointment_id)
    if not include_holds:
        qs = qs.exclude(status=S.PENDING_PAYMENT)
    return qs


def session_end(appointment, now=None, allow_for_overrun=True):
    """When this appointment's time is over. A live session may have started
    late, so it counts until it has really had its length; it may also run
    over, so (unless told otherwise) it counts for a while yet."""
    start = datetime.combine(appointment.schedule_date, appointment.schedule_time)
    end = start + timedelta(minutes=appointment.duration_minutes)
    if appointment.status == S.IN_PROGRESS:
        now = now or local_now()
        if appointment.meeting_started_at:
            started = timezone.localtime(appointment.meeting_started_at).replace(tzinfo=None)
            end = max(end, started + timedelta(minutes=appointment.duration_minutes))
        end = max(end, now + LIVE_SESSION_MIN_REMAINING if allow_for_overrun else now)
    return end


def occupied_minutes(appointment, now=None):
    """How long the slot list should treat this appointment as taking."""
    start = datetime.combine(appointment.schedule_date, appointment.schedule_time)
    return max(appointment.duration_minutes, round((session_end(appointment, now) - start).total_seconds() / 60))


def has_conflict(doctor, schedule_date, schedule_time, end_date, end_time, exclude_appointment_id=None, include_holds=True):
    """Whether this time overlaps anything else on the doctor's calendar.
    include_holds=False counts only real bookings, not unpaid holds."""
    from .services import expire_stale_pending_confirmation, expire_stale_pending_payment

    expire_stale_pending_payment(doctor)
    expire_stale_pending_confirmation(doctor)

    now = local_now()
    new_start = datetime.combine(schedule_date, schedule_time)
    new_end = datetime.combine(end_date, end_time)

    for appt in _occupying(doctor, exclude_appointment_id, include_holds):
        start = datetime.combine(appt.schedule_date, appt.schedule_time)
        if new_start < session_end(appt, now) and start < new_end:
            return True
        if appt.is_reschedule and appt.reschedule_date and appt.reschedule_time:
            moved = datetime.combine(appt.reschedule_date, appt.reschedule_time)
            if new_start < moved + timedelta(minutes=appt.duration_minutes) and moved < new_end:
                return True
    return False


def live_session(doctor, exclude_appointment_id=None):
    """The session this doctor is in right now, if any."""
    qs = Appointment.objects.filter(doctor=doctor, status=S.IN_PROGRESS)
    if exclude_appointment_id:
        qs = qs.exclude(id=exclude_appointment_id)
    return qs.order_by("-meeting_started_at", "-id").select_related("patient__user").first()


def overdue_booking(doctor, now=None):
    """A confirmed booking whose time has come that hasn't been started."""
    now = now or local_now()
    candidates = Appointment.objects.filter(
        doctor=doctor, status=S.CONFIRMED, meeting_started_at__isnull=True, schedule_date__lte=now.date(),
    ).order_by("schedule_date", "schedule_time")
    for appt in candidates:
        if datetime.combine(appt.schedule_date, appt.schedule_time) <= now:
            return appt
    return None


def _commitments(doctor, now):
    """The doctor's booked time from now on, as sorted (start, end). A booking
    already due but not started is still owed, so it counts from now."""
    spans = []
    for appt in _occupying(doctor).exclude(status=S.IN_PROGRESS):
        start = datetime.combine(appt.schedule_date, appt.schedule_time)
        end = start + timedelta(minutes=appt.duration_minutes)
        if start < now:
            if appt.status != S.CONFIRMED:
                continue
            start, end = now, now + timedelta(minutes=appt.duration_minutes)
        spans.append((start, end))
    return sorted(spans)


def plan_visits(doctor, count, minutes, now=None):
    """When `count` walk-ins of about `minutes` each could be seen, working
    around the live session and every booking: bookings come first, so a
    visit only goes into a gap it fits."""
    now = now or local_now()
    live = live_session(doctor)
    cursor = session_end(live, now, allow_for_overrun=False) if live else now
    commitments = _commitments(doctor, now)
    length = timedelta(minutes=minutes)
    starts = []
    for _ in range(count):
        for start, end in commitments:
            if cursor + length <= start:
                break  # fits before this booking
            if end > cursor:
                cursor = end
        starts.append(cursor)
        cursor += length
    return starts


def no_show_deadline(appointment, now=None):
    """When a booked session the doctor hasn't started counts as their no-show:
    the grace period after its time, or after the consultation that kept them
    busy, but never past the hard limit, so a patient can't wait forever."""
    from payments.policy import doctor_late_limit, doctor_no_show_grace

    start = timezone.make_aware(
        datetime.combine(appointment.schedule_date, appointment.schedule_time), timezone.get_current_timezone()
    )
    grace = doctor_no_show_grace()
    limit = start + max(doctor_late_limit(), grace)
    if live_session(appointment.doctor, exclude_appointment_id=appointment.id):
        return limit
    last_ended = (
        Appointment.objects.filter(doctor=appointment.doctor, meeting_ended_at__gte=start)
        .exclude(id=appointment.id)
        .aggregate(latest=Max("meeting_ended_at"))["latest"]
    )
    return min((last_ended or start) + grace, limit)

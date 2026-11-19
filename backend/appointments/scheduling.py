"""One answer to "is this doctor free, and until when?".

Booked appointments and "Consult now" walk-ins are the same Appointment rows
sharing one doctor's time, so every rule that depends on that time reads it
from here: booking and rescheduling, the slots patients see, Start Meeting,
calling the next patient in, the queue's size and wait, and the doctor no-show
rule.

Times are naive local datetimes, matching schedule_date/schedule_time.
"""
from datetime import datetime, timedelta

from django.db.models import Max
from django.utils import timezone

from .models import Appointment

S = Appointment.Status

# Everything that takes up the doctor's time. Someone waiting in the queue
# doesn't: they have no time until the doctor calls them in.
OCCUPYING_STATUSES = [
    S.PENDING_PAYMENT,
    S.PENDING,
    S.PENDING_CONFIRMATION,
    S.AWAITING_PAYMENT,
    S.CONFIRMED,
    S.CANCELLATION_REQUESTED,
    S.IN_PROGRESS,
]
# Booked visits the doctor still owes, in the order they're due.
UPCOMING_BOOKED_STATUSES = [
    S.PENDING, S.PENDING_CONFIRMATION, S.AWAITING_PAYMENT, S.CONFIRMED, S.CANCELLATION_REQUESTED,
]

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


def today_slots(doctor, now=None):
    """Today's sessions from the doctor's schedule, as sorted (start, end): the
    same slots the booking calendar offers. 10:00-12:00 at 30 minutes is 4."""
    now = now or local_now()
    windows = doctor.availability_slots.filter(day_of_week=now.strftime("%A").lower(), is_active=True)
    slots = {}
    for window in windows:
        length = timedelta(minutes=window.session_length_minutes or 30)
        cursor = datetime.combine(now.date(), window.start_time)
        end = datetime.combine(now.date(), window.end_time)
        while cursor + length <= end:
            slots[cursor] = cursor + length
            cursor += length
    return sorted(slots.items())


def open_slots(doctor, now=None):
    """Today's slots nobody has yet: not over, and not taken by a booking, an
    unpaid hold or a session. A slot already under way still counts while less
    than half of it has gone. Patients in the queue aren't removed here: they
    take these slots, first in line first."""
    now = now or local_now()
    taken = []
    for appt in _occupying(doctor):
        start = datetime.combine(appt.schedule_date, appt.schedule_time)
        taken.append((start, session_end(appt, now)))
        if appt.is_reschedule and appt.reschedule_date and appt.reschedule_time:
            moved = datetime.combine(appt.reschedule_date, appt.reschedule_time)
            taken.append((moved, moved + timedelta(minutes=appt.duration_minutes)))

    def is_open(start, end):
        half = (end - start) / 2
        if now >= start + half:
            return False
        # A consultation running a few minutes into the next slot doesn't use it up.
        return not any(min(end, t_end) - max(start, t_start) >= half for t_start, t_end in taken)

    return [(start, end) for start, end in today_slots(doctor, now) if is_open(start, end)]


def plan_visits(doctor, count, now=None):
    """When the next `count` patients in the queue would be seen: each takes the
    next open slot. Past the last slot, they'd be at the end of the day."""
    now = now or local_now()
    slots = open_slots(doctor, now)
    starts = [max(start, now) for start, _ in slots[:count]]
    last = slots[-1][1] if slots else now
    return starts + [last] * (count - len(starts))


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

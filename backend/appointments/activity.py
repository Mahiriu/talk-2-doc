"""History Log (patient) entries for cancelled and rescheduled appointments.

Every entry names the doctor and the appointment's own date and time (old and
new, for a move), so the patient can tell which booking it was about; the
row's created_at is when it happened. Entries go to the patient's log whoever
acted (the patient, the doctor or an automatic rule).

The *_entry builders only format text, so core's backfill migration (0009)
can reuse them to write the same wording for past events.
"""

from datetime import datetime

from core.models import ActivityLog
from core.services import log_activity

from .models import Appointment

Action = ActivityLog.Action
Status = ActivityLog.Status


def slot_label(day, at):
    """date + time -> "Oct 24, 2026 at 11:00 AM" (either may be missing)."""
    if not day:
        return "an unknown date"
    text = f"{day:%b} {day.day}, {day.year}"
    if at:
        text += " at " + datetime.combine(day, at).strftime("%I:%M %p").lstrip("0")
    return text


def doctor_name(appointment):
    user = appointment.doctor.user
    return f"Dr. {user.first_name} {user.last_name}".strip()


def _with_reason(text, reason):
    reason = (reason or "").strip()
    return f"{text}. Reason: {reason}" if reason else f"{text}."


# --- text builders: (action, details, status) ---------------------------------

def cancelled_entry(doctor, day, at, by, reason="", unpaid=False):
    """`by` is an Appointment.Party value: who cancelled it."""
    when = slot_label(day, at)
    if unpaid:
        text = f"Unpaid booking with {doctor} on {when} was cancelled"
    elif by == Appointment.Party.PATIENT:
        text = f"You cancelled your appointment with {doctor} on {when}"
    elif by == Appointment.Party.DOCTOR:
        text = f"{doctor} cancelled your appointment on {when}"
    else:
        text = f"Your appointment with {doctor} on {when} was cancelled automatically"
    return Action.CANCELLED_APPOINTMENT, _with_reason(text, reason), Status.WARNING


def reschedule_requested_entry(doctor, old_day, old_at, new_day, new_at, by, reason=""):
    """A new time was asked for and is waiting on the other side's answer."""
    old, new = slot_label(old_day, old_at), slot_label(new_day, new_at)
    if by == Appointment.Party.DOCTOR:
        return (
            Action.REQUESTED_RESCHEDULE,
            _with_reason(f"{doctor} proposed moving your appointment from {old} to {new}", reason),
            Status.WARNING,
        )
    return (
        Action.REQUESTED_RESCHEDULE,
        _with_reason(f"Asked {doctor} to move your appointment from {old} to {new}", reason),
        Status.SUCCESS,
    )


def rescheduled_entry(doctor, old_day, old_at, new_day, new_at):
    text = f"Appointment with {doctor} moved from {slot_label(old_day, old_at)} to {slot_label(new_day, new_at)}."
    return Action.RESCHEDULED_APPOINTMENT, text, Status.SUCCESS


def reschedule_not_accepted_entry(doctor, new_day, new_at, kept_day, kept_at, expired=False):
    """A patient's request was declined (or never answered); the appointment
    stays on its original slot."""
    new, kept = slot_label(new_day, new_at), slot_label(kept_day, kept_at)
    if expired:
        target = f"to {new} " if new_day else ""
        text = f"Your request to move {target}wasn't answered by {doctor} in time; appointment stays on {kept}."
    else:
        text = f"{doctor} declined moving your appointment to {new}; it stays on {kept}."
    return Action.REQUESTED_RESCHEDULE, text, Status.FAILED


# --- live logging --------------------------------------------------------------

def _log(appointment, entry):
    action, details, status = entry
    return log_activity(appointment.patient.user, action, details, status)


def log_cancelled(appointment, by, reason="", *, unpaid=False):
    return _log(appointment, cancelled_entry(
        doctor_name(appointment), appointment.schedule_date, appointment.schedule_time, by, reason, unpaid
    ))


def log_reschedule_requested(appointment, by, reason=""):
    """Call after reschedule_date/time are set on the appointment."""
    return _log(appointment, reschedule_requested_entry(
        doctor_name(appointment),
        appointment.schedule_date, appointment.schedule_time,
        appointment.reschedule_date, appointment.reschedule_time,
        by, reason,
    ))


def log_rescheduled(appointment, old_date, old_time):
    """Call once the appointment sits on its new slot (schedule_date/time)."""
    return _log(appointment, rescheduled_entry(
        doctor_name(appointment), old_date, old_time, appointment.schedule_date, appointment.schedule_time
    ))


def log_reschedule_not_accepted(appointment, new_date, new_time, *, expired=False):
    return _log(appointment, reschedule_not_accepted_entry(
        doctor_name(appointment), new_date, new_time, appointment.schedule_date, appointment.schedule_time, expired
    ))

"""Writes History Log entries for appointments cancelled or rescheduled before
those events were logged, from AppointmentStatusHistory, each stamped with
the moment it happened (changed_at). The older "Rescheduled with Dr. X" rows
get the dates filled in instead of a duplicate being added.

The slot an event was about is rebuilt by walking each appointment's history
backwards from its current slot, undoing every move ("from A to B") on the
way, so a cancellation after a reschedule shows the new slot and one before
it the old slot.
"""

import re
from datetime import date, time, timedelta

from django.db import migrations

from appointments.activity import (
    cancelled_entry,
    reschedule_not_accepted_entry,
    reschedule_requested_entry,
    rescheduled_entry,
)

_D = r"(\d{4}-\d{2}-\d{2})"
_T = r"(\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)"
MOVED = re.compile(rf"(?:from |: ){_D} {_T} (?:to|->) {_D} {_T}")
REQUESTED = re.compile(rf"^Patient requested reschedule to {_D} {_T}\.(?: Note: (.*))?", re.S)
PROPOSED = re.compile(rf"^Doctor proposed a new time: {_D} {_T}\.(?: Note: (.*))?", re.S)
DECLINED = re.compile(rf"^Doctor declined reschedule to {_D} {_T}\.")
EXPIRED = "Reschedule request not answered before the original time"


def _d(text):
    return date.fromisoformat(text)


def _t(text):
    return time.fromisoformat(text)


def backfill(apps, schema_editor):
    ActivityLog = apps.get_model("core", "ActivityLog")
    History = apps.get_model("appointments", "AppointmentStatusHistory")

    rows = (
        History.objects.select_related("appointment__doctor__user", "appointment__patient__user")
        .filter(new_status__in=["cancelled", "confirmed", "pending_confirmation"])
        .order_by("appointment_id", "changed_at", "id")
    )
    by_appt = {}
    for row in rows:
        by_appt.setdefault(row.appointment_id, []).append(row)

    for history in by_appt.values():
        appt = history[0].appointment
        patient_user = appt.patient.user
        doctor = f"Dr. {appt.doctor.user.first_name} {appt.doctor.user.last_name}".strip()

        # Slot in effect at each event, newest first.
        slot = (appt.schedule_date, appt.schedule_time)
        slot_at = {}
        for row in reversed(history):
            moved = MOVED.search(row.reason or "") if row.new_status == "confirmed" else None
            if moved and "accepted" in row.reason:
                slot = (_d(moved[1]), _t(moved[2]))
            slot_at[row.id] = slot

        for row in history:
            reason = row.reason or ""
            day, at = slot_at[row.id]
            entry = None

            if row.new_status == "cancelled":
                if row.changed_by_id is None:
                    by = "system"
                elif row.changed_by_id == patient_user.id:
                    by = "patient"
                else:
                    by = appt.cancelled_by or "doctor"
                entry = cancelled_entry(doctor, day, at, by, reason, unpaid=row.old_status == "pending_payment")
            elif m := (REQUESTED.match(reason) or PROPOSED.match(reason)):
                by = "patient" if reason.startswith("Patient") else "doctor"
                entry = reschedule_requested_entry(doctor, day, at, _d(m[1]), _t(m[2]), by, m[3] or "")
            elif (m := MOVED.search(reason)) and "accepted" in reason:
                entry = rescheduled_entry(doctor, _d(m[1]), _t(m[2]), _d(m[3]), _t(m[4]))
                # Rows written before this change say only "Rescheduled with
                # Dr. X": give the matching one its dates instead.
                old = ActivityLog.objects.filter(
                    user=patient_user,
                    action="rescheduled_appointment",
                    details__startswith="Rescheduled with",
                    created_at__range=(row.changed_at - timedelta(minutes=2), row.changed_at + timedelta(minutes=2)),
                ).first()
                if old:
                    ActivityLog.objects.filter(pk=old.pk).update(details=entry[1][:255])
                    continue
            elif m := DECLINED.match(reason):
                entry = reschedule_not_accepted_entry(doctor, _d(m[1]), _t(m[2]), day, at)
            elif reason.startswith(EXPIRED):
                entry = reschedule_not_accepted_entry(doctor, None, None, day, at, expired=True)

            if entry:
                action, details, status = entry
                log = ActivityLog.objects.create(user=patient_user, action=action, details=details[:255], status=status)
                # created_at is auto_now_add, so the real time is set afterwards.
                ActivityLog.objects.filter(pk=log.pk).update(created_at=row.changed_at)


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0008_activitylog_cancel_reschedule_actions"),
        ("appointments", "0009_no_show_statuses_and_session_tracking"),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]

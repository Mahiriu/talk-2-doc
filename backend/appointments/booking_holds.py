"""The details from the booking form are saved only once the booking is paid.

The date of birth, sex and health history the patient typed in wait on the
appointment (`booking_intake`) instead of being written to their profile, and
`apply_booking_intake` saves them, and logs the booking, when payment goes
through. A scheduled booking is a request first (pending_confirmation, then
awaiting_payment once the doctor accepts), paid for after the doctor accepts;
if it ends unpaid, `drop_booking_intake` clears the details it held.

A "Consult now" visit pays first: until then its row (status pending_payment)
is just a hold that never appears in anyone's lists, logs or notifications.
When the patient backs out, or the hold expires unpaid, `discard_booking_hold`
deletes it outright — nothing is left behind.
"""
import logging

import requests
from django.db import transaction
from django.utils import timezone

from core.models import ActivityLog
from core.services import log_activity

from .models import Appointment

logger = logging.getLogger(__name__)


def _age_on(dob, today):
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def validate_intake_dob(user, dob):
    """Same rules as editing the date of birth on the profile, checked when
    booking so a payment is never taken for details that can't be saved."""
    if dob is None:
        return
    today = timezone.localdate()
    if dob > today:
        raise ValueError("Date of birth cannot be in the future.")
    if user.date_of_birth and _age_on(user.date_of_birth, today) < 18 <= _age_on(dob, today):
        raise ValueError("Updating birth date from minor to adult status requires administrative review.")


def build_intake(data):
    """The booking form's patient details, stored on the hold as JSON."""
    intake = {}
    if data.date_of_birth is not None:
        intake["date_of_birth"] = data.date_of_birth.isoformat()
    if data.gender:
        intake["gender"] = data.gender
    if data.health_history is not None:
        intake["health_history"] = data.health_history.model_dump(mode="json", exclude={"doctor_id", "patient_id"})
    return intake


def apply_booking_intake(appointment):
    """Runs once, when the booking is paid: saves the patient details from
    the booking form and logs the booking."""
    from datetime import date

    from medical_records.models import Emr, PatientHealthHistoryChange
    from medical_records.schemas import PatientHealthHistoryInSchema
    from medical_records.versions import update_health_history

    intake = appointment.booking_intake or {}
    user = appointment.patient.user
    profile_fields = []
    if intake.get("date_of_birth"):
        dob = date.fromisoformat(intake["date_of_birth"])
        if dob != user.date_of_birth:
            user.date_of_birth = dob
            profile_fields.append("date_of_birth")
    if intake.get("gender") and intake["gender"] != user.gender:
        user.gender = intake["gender"]
        profile_fields.append("gender")
    if profile_fields:
        user.save(update_fields=profile_fields)
        log_activity(user, ActivityLog.Action.UPDATED_PROFILE, "Updated profile information", ActivityLog.Status.WARNING)

    if "health_history" in intake:
        values = PatientHealthHistoryInSchema(**intake["health_history"]).model_dump(exclude={"doctor_id", "patient_id"})
        update_health_history(
            appointment.patient, appointment.doctor, values,
            PatientHealthHistoryChange.Source.PATIENT, user,
        )
        # Same as saving it from the form: keep unsigned drafts in step.
        for draft in Emr.objects.filter(patient=appointment.patient, doctor=appointment.doctor, signed_at__isnull=True):
            for field, value in values.items():
                setattr(draft, field, value)
            draft.save()

    doctor = appointment.doctor.user
    log_activity(user, ActivityLog.Action.BOOKED_APPOINTMENT, f"Appointment with Dr. {doctor.first_name} {doctor.last_name}".strip())

    if intake:
        appointment.booking_intake = {}
        appointment.save(update_fields=["booking_intake", "updated_at"])


def drop_booking_intake(appointment):
    """A booking request ended without being paid for: the patient details it
    held were never saved to their records, and aren't kept either."""
    if appointment.booking_intake:
        appointment.booking_intake = {}
        appointment.save(update_fields=["booking_intake", "updated_at"])


def _close_checkout(payment):
    """Makes sure an online checkout for this hold can't be paid any more.
    Returns "closed", "paid" (it was paid in the meantime) or "unknown" (the
    payment provider couldn't be reached — keep the hold and try later)."""
    from payments.paymongo import expire_checkout_session, retrieve_checkout_session

    try:
        session = retrieve_checkout_session(payment.checkout_session_id)
    except requests.HTTPError as exc:
        if getattr(exc.response, "status_code", None) == 404:
            return "closed"
        return "unknown"
    except Exception:
        return "unknown"
    attrs = session.get("attributes", {})
    if any(p.get("attributes", {}).get("status") == "paid" for p in attrs.get("payments") or []):
        return "paid"
    if attrs.get("status") != "active":
        return "closed"
    try:
        expire_checkout_session(payment.checkout_session_id)
    except Exception:
        return "unknown"
    return "closed"


def release_my_holds(user, doctor=None):
    """Deletes this patient's unpaid holds (with one doctor, or all of them):
    they came back from checkout without paying, by whatever route. Returns
    how many were released; one that was paid after all, or whose checkout
    can't be closed yet, stays."""
    holds = Appointment.objects.filter(
        patient__user=user, status=Appointment.Status.PENDING_PAYMENT, is_paid=False
    )
    if doctor is not None:
        holds = holds.filter(doctor=doctor)
    return sum(1 for hold in holds if discard_booking_hold(hold))


def discard_booking_hold(appointment):
    """Deletes an unpaid booking hold and its unfinished payment attempts.
    Returns True when it was deleted; False when it was kept — because it
    was paid after all (then it's marked paid here), or because its online
    checkout couldn't be confirmed closed yet (a later sweep retries, so a
    late payment always has a booking to land on or be refunded from)."""
    from payments.api import _mark_paid
    from payments.policy import MODE_SIMULATION
    from payments.models import Payment

    if appointment.status != Appointment.Status.PENDING_PAYMENT or appointment.is_paid:
        return False

    for payment in appointment.payments.filter(status=Payment.Status.PENDING).exclude(checkout_session_id=""):
        if payment.mode == MODE_SIMULATION:
            continue
        outcome = _close_checkout(payment)
        if outcome == "paid":
            _mark_paid(payment)
            return False
        if outcome == "unknown":
            logger.warning("Kept booking hold %s: couldn't confirm its checkout is closed", appointment.id)
            return False

    with transaction.atomic():
        locked = Appointment.objects.select_for_update().filter(
            id=appointment.id, status=Appointment.Status.PENDING_PAYMENT, is_paid=False
        ).first()
        if locked is None:
            return False
        if locked.payments.exclude(status__in=[Payment.Status.PENDING, Payment.Status.FAILED]).exists():
            return False  # money moved after all — never delete that
        locked.delete()  # its payment attempts go with it
    return True

"""Carries out account deletions once their 30-day grace period is over.

The request is made in Settings; until the date it can be cancelled by the
user or rejected by staff. Nothing runs on a schedule on the hosting plan, so
this is one of the lazy sweeps (appointments.services.run_all_sweeps).

The user row itself stays, emptied of anything personal, and can't sign in
any more. Deleting it outright isn't possible: payments are an append-only
ledger that has to stay for tax purposes, and they hang off the appointment.

  * Patient: medical records, health history, AI Scribe text, IDs and chats
    go. Their appointments and payments stay with the details removed.
  * Doctor: license, payout details, schedule and profile go. The records of
    the patients they treated stay, as those belong to the patient.

A deletion waits while something is still open (see `_on_hold_reason`), and
staff are told once, because it may need them to act.
"""
import logging

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from appointments.models import Appointment, AppointmentStatusHistory, Review
from chats.models import ChatMessage, ChatThread
from core.models import ActivityLog, SupportTicket
from doctors.models import ConsultationRate, DoctorAvailability, DoctorLicense, DoctorVerificationDocument
from medical_records.models import Emr, PatientHealthHistory, PrescriptionFile, PrescriptionTemplate
from notifications.models import Notification
from notifications.services import notify
from payments.models import DoctorEarning, DoctorPayoutDetail, RefundRequest
from telehealth.services import delete_scribe_for_appointment

from .models import (
    AccountDeletionLog,
    AccountDeletionRequest,
    Doctor,
    DoctorAffiliation,
    EmailChangeRequest,
    LoginOTP,
    ParentalConsent,
    Patient,
    PasswordResetOTP,
    TrustedDevice,
    User,
)

logger = logging.getLogger(__name__)

DELETED_NAME = "Deleted User"
FINISHED_APPOINTMENTS = [
    Appointment.Status.CANCELLED,
    Appointment.Status.CANCELED_REFUNDED,
    Appointment.Status.COMPLETED,
    Appointment.Status.DOCTOR_NO_SHOW,
    Appointment.Status.PATIENT_NO_SHOW,
]
ON_HOLD_TITLE = "Account deletion on hold"


def stored_files(files):
    """(storage, name) pairs for the given file fields, skipping empty ones and
    a Google photo, which is only an address and isn't ours to delete. Taken
    before the rows go, since deleting a row leaves its file behind."""
    return [(file.storage, file.name) for file in files if file and not file.name.startswith("http")]


def account_uploads(user):
    """The files an account uploaded for itself: picture, IDs and licenses."""
    files = [user.profile_picture]
    patient = getattr(user, "patient_profile", None)
    if patient:
        files += [patient.id_front, patient.id_back]
        consent = getattr(patient, "parental_consent", None)
        if consent:
            files += [consent.id_image_front, consent.id_image_back]
    doctor = getattr(user, "doctor_profile", None)
    if doctor:
        for license in doctor.licenses.all():
            files += [license.license_image, license.license_image_back]
        files += [document.file for document in doctor.verification_documents.all()]
    return stored_files(files)


def delete_stored_files(files, user_id):
    for storage, name in files:
        try:
            storage.delete(name)
        except Exception:
            logger.exception("Failed to delete a file of deleted account %s", user_id)


def _on_hold_reason(user):
    """What has to finish before this account can go, or None. Deleting now
    would lose a consultation, a refund or money owed to a doctor."""
    if user.is_suspended:
        return "the account is suspended"
    appointments = Appointment.objects.filter(Q(patient__user=user) | Q(doctor__user=user))
    if appointments.exclude(status__in=FINISHED_APPOINTMENTS).exists():
        return "an appointment is still open"
    refunds = RefundRequest.objects.filter(Q(patient__user=user) | Q(doctor__user=user))
    unsettled = refunds.filter(status=RefundRequest.Status.PENDING) | refunds.filter(
        status=RefundRequest.Status.APPROVED
    ).exclude(disbursement_status__in=[RefundRequest.DisbursementStatus.REFUNDED, RefundRequest.DisbursementStatus.NOT_APPLICABLE])
    if unsettled.exists():
        return "a refund hasn't been settled"
    earnings = DoctorEarning.objects.filter(doctor__user=user)
    if earnings.exclude(status__in=[DoctorEarning.Status.PAID, DoctorEarning.Status.VOID]).exists():
        return "the doctor still has earnings to be paid out"
    return None


def _tell_staff_on_hold(user, reason):
    name = user.get_full_name() or user.email
    body = f"{user.role.capitalize()} {name}'s account deletion is due but is waiting because {reason}."
    if Notification.objects.filter(title=ON_HOLD_TITLE, body=body).exists():
        return
    for staff_user in User.objects.filter(Q(role=User.Role.STAFF) | Q(is_superuser=True)).distinct():
        notify(
            recipient=staff_user,
            notification_type=Notification.NotificationType.DELETION_REQUESTED,
            title=ON_HOLD_TITLE,
            body=body,
            link="/admin-settings?section=deletion_requests",
            is_urgent=True,
        )


def _erase_patient(patient):
    appointments = Appointment.objects.filter(patient=patient)
    records = Emr.objects.filter(patient=patient)
    files = stored_files(
        [record.signature_image for record in records]
        + [item.file for item in PrescriptionFile.objects.filter(emr__in=records)]
    )
    for appointment in appointments:
        delete_scribe_for_appointment(appointment)
    records.delete()
    PatientHealthHistory.objects.filter(patient=patient).delete()
    Notification.objects.filter(related_appointment__in=appointments).delete()
    AppointmentStatusHistory.objects.filter(appointment__in=appointments).update(reason="")
    appointments.update(consultation_type="Removed", booking_intake={}, cancellation_reason="", reschedule_reason="")
    RefundRequest.objects.filter(patient=patient).update(reason="Removed", staff_notes="", claim_link="")
    Review.objects.filter(patient=patient).update(comment="")
    ParentalConsent.objects.filter(patient=patient).delete()
    Patient.objects.filter(pk=patient.pk).update(id_type="", id_front=None, id_back=None)
    return files


def _erase_doctor(doctor):
    Notification.objects.filter(
        notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
        link=f"/admin-verifications/{doctor.id}",
    ).delete()
    for rows in (
        DoctorLicense, DoctorVerificationDocument, DoctorPayoutDetail, DoctorAvailability,
        ConsultationRate, DoctorAffiliation, PrescriptionTemplate,
    ):
        rows.objects.filter(doctor=doctor).delete()
    Doctor.objects.filter(pk=doctor.pk).update(
        credentials="", specialization="", languages="", work_experience_years=None, bio="", education="",
        practice_location="", hospital_name="", verification_status=False, is_listed=False,
    )


def _erase_mentions(name, email):
    """Other people's notifications and audit entries that name this person."""
    terms = [term for term in (name, email) if term]
    for term in terms:
        Notification.objects.filter(Q(title__icontains=term) | Q(body__icontains=term)).delete()
        for entry in ActivityLog.objects.filter(details__icontains=term):
            entry.details = entry.details.replace(term, DELETED_NAME)
            entry.save(update_fields=["details"])


def _erase_user(user):
    name, email = user.get_full_name(), user.email
    threads = ChatThread.objects.filter(participants__user=user)
    files = stored_files(message.attachment for message in ChatMessage.objects.filter(thread__in=threads))
    threads.delete()
    user.notifications.all().delete()
    user.activity_logs.all().delete()
    PasswordResetOTP.objects.filter(user=user).delete()
    LoginOTP.objects.filter(user=user).delete()
    TrustedDevice.objects.filter(user=user).delete()
    EmailChangeRequest.objects.filter(user=user).delete()
    SupportTicket.objects.filter(Q(user=user) | Q(email__iexact=email)).delete()
    _erase_mentions(name, email)

    placeholder = f"deleted-{user.id}@deleted.talk2doc.invalid"
    user.email = user.username = placeholder
    user.first_name, user.last_name = DELETED_NAME.split()
    user.suffix = user.gender = user.phone = user.address = user.suspension_reason = ""
    user.date_of_birth = None
    user.profile_picture = None
    user.google_id = None
    user.auth_provider = "email"
    user.last_seen_at = None
    user.is_active = False
    user.is_verified = False
    # Ends any session still open, for sign-in and for token refresh alike.
    user.sessions_revoked_at = timezone.now()
    user.set_unusable_password()
    user.save()
    return files


def _send_deleted_email(email, name):
    try:
        send_mail(
            "Your Talk2Doc account has been deleted",
            f"Hi {name or 'there'},\n\n"
            "Your Talk2Doc account has been deleted, as you requested. You can register again with "
            "this email address at any time.\n\n"
            "— Talk2Doc",
            settings.DEFAULT_FROM_EMAIL,
            [email],
            fail_silently=False,
        )
    except Exception:
        logger.exception("Failed to send the account deleted email")


def _carry_out(request_id):
    with transaction.atomic():
        # Locked so two sweeps at once can't both act on the same request.
        request = AccountDeletionRequest.objects.select_for_update().filter(
            id=request_id,
            status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED],
        ).first()
        if request is None:
            return False
        user = request.user
        reason = _on_hold_reason(user)
        if reason:
            _tell_staff_on_hold(user, reason)
            return False

        email, first_name, role = user.email, user.first_name, user.role
        files = account_uploads(user)
        patient = getattr(user, "patient_profile", None)
        doctor = getattr(user, "doctor_profile", None)
        if patient:
            files += _erase_patient(patient)
        if doctor:
            _erase_doctor(doctor)
        files += _erase_user(user)

        AccountDeletionRequest.objects.filter(user=user).update(reason="", cancellation_reason="", admin_notes="")
        AccountDeletionRequest.objects.filter(pk=request.pk).update(status=AccountDeletionRequest.Status.COMPLETED)
        AccountDeletionLog.objects.create(email=user.email, role=role, reason="Requested by the account holder")

    delete_stored_files(files, user.id)
    _send_deleted_email(email, first_name)
    logger.info("Account %s deleted after its grace period", user.id)
    return True


def delete_due_accounts():
    """Every deletion whose date has come. One failing never stops the rest,
    or the appointment page that happened to trigger this sweep."""
    due = AccountDeletionRequest.objects.filter(
        status__in=[AccountDeletionRequest.Status.PENDING, AccountDeletionRequest.Status.APPROVED],
        request_type=AccountDeletionRequest.RequestType.DELETION,
        scheduled_deletion_date__lte=timezone.now(),
        user__role__in=[User.Role.PATIENT, User.Role.DOCTOR],
    ).values_list("id", flat=True)
    count = 0
    for request_id in list(due):
        try:
            if _carry_out(request_id):
                count += 1
        except Exception:
            logger.exception("Failed to carry out account deletion request %s", request_id)
    return count

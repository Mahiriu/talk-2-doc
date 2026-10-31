from django.db import models
from accounts.models import User


class Notification(models.Model):
    class NotificationType(models.TextChoices):
        APPOINTMENT_REQUEST = "appointment_request", "New Appointment Request"
        APPOINTMENT_CONFIRMED = "appointment_confirmed", "Appointment Confirmed"
        APPOINTMENT_CANCELLED = "appointment_cancelled", "Appointment Cancelled"
        APPOINTMENT_COMPLETED = "appointment_completed", "Appointment Completed"
        PAYMENT_RECEIVED = "payment_received", "Payment Received"
        NEW_MESSAGE = "new_message", "New Message"
        MEET_STARTED = "meet_started", "Consultation Started"
        MEDICAL_RECORD_UPDATED = "medical_record_updated", "Medical Record Updated"
        NEW_REVIEW = "new_review", "New Review"
        VERIFICATION_REVIEWED = "verification_reviewed", "Account Verification"
        VERIFICATION_SUBMITTED = "verification_submitted", "Verification Requested"
        VERIFICATION_DOCUMENT_UPDATED = "verification_document_updated", "Verification Document Updated"
        LICENSE_RENEWED = "license_renewed", "Medical License Renewed"
        REFUND_REQUESTED = "refund_requested", "Refund Requested"
        REFUND_APPROVED = "refund_approved", "Refund Approved"
        REFUND_REJECTED = "refund_rejected", "Refund Rejected"
        SCRIBE_CONSENT_RESPONSE = "scribe_consent_response", "AI Scribe Consent Response"
        DELETION_REQUESTED = "deletion_requested", "Account Deletion Requested"
        DELETION_CANCELLED = "deletion_cancelled", "Account Deletion Cancelled"
        DELETION_REJECTED = "deletion_rejected", "Account Deletion Rejected"
        DELETION_APPROVED = "deletion_approved", "Account Deletion Approved"
        SUPPORT_TICKET_SUBMITTED = "support_ticket_submitted", "Support Ticket Submitted"

    recipient = models.ForeignKey(User, on_delete=models.CASCADE, related_name="notifications")
    notification_type = models.CharField(max_length=30, choices=NotificationType.choices)
    title = models.CharField(max_length=255)
    body = models.CharField(max_length=500, blank=True)
    link = models.CharField(max_length=255, blank=True)
    is_urgent = models.BooleanField(default=False)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    # Set only for NEW_MESSAGE notifications, so opening that chat thread can
    # mark the matching notification(s) read instead of leaving the bell
    # badge stuck until the recipient visits the Notifications page.
    related_thread = models.ForeignKey(
        "chats.ChatThread", null=True, blank=True, on_delete=models.CASCADE, related_name="notifications"
    )
    # The appointment this is about, so a notification about another day can
    # open that appointment (see notifications.api._open_link).
    related_appointment = models.ForeignKey(
        "appointments.Appointment", null=True, blank=True, on_delete=models.SET_NULL, related_name="notifications"
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.notification_type} -> {self.recipient_id}: {self.title}"

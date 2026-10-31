from django.db import models
from accounts.models import User


class ActivityLog(models.Model):
    # This is the complete, product-specified action vocabulary for the
    # Audit Logs (doctor) / History Logs (patient) page — every entry must be
    # one of these, never a bespoke one-off string. A given role only ever
    # produces the subset of actions it can actually trigger (e.g. a doctor
    # never books an appointment), so the shared list naturally splits by
    # role at read time without needing separate per-role vocabularies.
    class Action(models.TextChoices):
        BOOKED_APPOINTMENT = "booked_appointment", "Booked Appointment"
        RESCHEDULED_APPOINTMENT = "rescheduled_appointment", "Rescheduled Appointment"
        REQUESTED_RESCHEDULE = "requested_reschedule", "Reschedule Request"
        CANCELLED_APPOINTMENT = "cancelled_appointment", "Cancelled Appointment"
        UPLOADED_PRESCRIPTION_RESULT = "uploaded_prescription_result", "Upload Prescription result"
        UPDATED_PROFILE = "updated_profile", "Updated Profile"
        FAILED_LOG_IN = "failed_log_in", "Failed Log In"
        SUCCESSFUL_LOG_IN = "successful_log_in", "Successful Log In"
        LOGGED_OUT = "logged_out", "Logged Out"
        CHANGED_PASSWORD = "changed_password", "Changed Password"
        VIEWED_MEDICAL_RECORD = "viewed_medical_record", "Viewed Medical Record"
        AMENDED_MEDICAL_RECORD = "amended_medical_record", "Amended Medical Record"
        APPROVED_VERIFICATION = "approved_verification", "Approved Doctor Verification"
        REJECTED_VERIFICATION = "rejected_verification", "Rejected Doctor Verification"
        REQUESTED_REQUIREMENTS = "requested_requirements", "Requested Requirements"
        APPROVED_REFUND = "approved_refund", "Approved Refund"
        REJECTED_REFUND = "rejected_refund", "Rejected Refund"
        SUSPENDED_USER = "suspended_user", "Suspended User Account"
        UNSUSPENDED_USER = "unsuspended_user", "Unsuspended User Account"
        REVIEWED_DELETION = "reviewed_deletion", "Reviewed Deletion Request"
        CANCELLED_DELETION = "cancelled_deletion", "Cancelled Deletion Request"
        SUBMITTED_TICKET = "submitted_ticket", "Submitted Support Ticket"

    class Status(models.TextChoices):
        SUCCESS = "success", "Success"
        FAILED = "failed", "Failed"
        WARNING = "warning", "Warning"

    # "Module" groups actions for the page's filter dropdown. It's derived
    # from `action` rather than stored, so there's one place that can never
    # drift out of sync with the action vocabulary above.
    ACTION_MODULE = {
        Action.BOOKED_APPOINTMENT: "Appointment",
        Action.RESCHEDULED_APPOINTMENT: "Appointment",
        Action.REQUESTED_RESCHEDULE: "Appointment",
        Action.CANCELLED_APPOINTMENT: "Appointment",
        Action.UPLOADED_PRESCRIPTION_RESULT: "Prescription",
        Action.UPDATED_PROFILE: "Profile",
        Action.FAILED_LOG_IN: "Authentication",
        Action.SUCCESSFUL_LOG_IN: "Authentication",
        Action.LOGGED_OUT: "Authentication",
        Action.CHANGED_PASSWORD: "Authentication",
        Action.VIEWED_MEDICAL_RECORD: "Medical Record",
        Action.AMENDED_MEDICAL_RECORD: "Medical Record",
        Action.APPROVED_VERIFICATION: "Verification",
        Action.REJECTED_VERIFICATION: "Verification",
        Action.REQUESTED_REQUIREMENTS: "Verification",
        Action.APPROVED_REFUND: "Refund",
        Action.REJECTED_REFUND: "Refund",
        Action.SUSPENDED_USER: "User Management",
        Action.UNSUSPENDED_USER: "User Management",
        Action.REVIEWED_DELETION: "User Management",
        Action.CANCELLED_DELETION: "User Management",
        Action.SUBMITTED_TICKET: "Support",
    }

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="activity_logs")
    action = models.CharField(max_length=50, choices=Action.choices)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SUCCESS)
    details = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def module(self):
        return self.ACTION_MODULE.get(self.action, "")

    def __str__(self):
        return f"{self.action} by user #{self.user_id}"


class SupportTicket(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        IN_PROGRESS = "in_progress", "In Progress"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"

    user = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True, related_name="support_tickets")
    name = models.CharField(max_length=150, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    phone = models.CharField(max_length=20, blank=True, default="")
    subject = models.CharField(max_length=200, blank=True, default="")
    message = models.TextField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    admin_response = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        ident = self.user.email if self.user else (self.email or self.name or "Visitor")
        return f"Ticket #{self.id}: {self.subject} ({ident})"

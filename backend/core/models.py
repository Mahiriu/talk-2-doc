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
        VIEWED_PRESCRIPTION = "viewed_prescription", "Viewed Prescription"
        UPLOADED_PRESCRIPTION_RESULT = "uploaded_prescription_result", "Upload Prescription result"
        VIEWED_MEDICAL_RECORD = "viewed_medical_record", "Viewed Medical Record"
        UPDATED_PROFILE = "updated_profile", "Updated Profile"
        FAILED_LOG_IN = "failed_log_in", "Failed Log In"
        SUCCESSFUL_LOG_IN = "successful_log_in", "Successful Log In"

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
        Action.VIEWED_PRESCRIPTION: "Prescription",
        Action.UPLOADED_PRESCRIPTION_RESULT: "Prescription",
        Action.VIEWED_MEDICAL_RECORD: "Records",
        Action.UPDATED_PROFILE: "Profile",
        Action.FAILED_LOG_IN: "Authentication",
        Action.SUCCESSFUL_LOG_IN: "Authentication",
    }

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="activity_logs")
    action = models.CharField(max_length=40, choices=Action.choices)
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

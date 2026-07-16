from django.db import models
from appointments.models import Appointment

class Payment(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        FAILED = "failed", "Failed"
        REFUND_PENDING = "refund_pending", "Refund Pending"
        REFUNDED = "refunded", "Refunded"

    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="payments")
    # Stored in centavos (PayMongo's unit) = the appointment fee in pesos * 100.
    amount = models.IntegerField()
    currency = models.CharField(max_length=10, default="PHP")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    provider = models.CharField(max_length=20, default="paymongo")
    # Paymongo checkout session id and the hosted page URL we send the patient to.
    checkout_session_id = models.CharField(max_length=255, blank=True)
    checkout_url = models.URLField(max_length=500, blank=True)
    payment_intent_id = models.CharField(max_length=255, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Payment #{self.id} for Appointment #{self.appointment.id} ({self.status})"
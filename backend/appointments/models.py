from django.db import models
from accounts.models import Doctor, Patient

# Create your models here.
class Appointment(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        CANCELLED = "cancelled", "Cancelled"
        COMPLETED = "completed", "Completed"
    
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="appointments")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="appointments")
    consultation_type = models.CharField(max_length=100)
    schedule_date = models.DateField()
    schedule_time = models.TimeField()
    duration_minutes = models.IntegerField(default=30)
    consultation_fee = models.IntegerField(null=True, blank=True)
    currency = models.CharField(max_length=10, default="PHP")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    cancellation_reason = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    

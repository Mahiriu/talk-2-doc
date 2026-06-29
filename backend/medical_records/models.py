from django.db import models
from accounts.models import Doctor, Patient
from appointments.models import Appointment


class Emr(models.Model):
    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="emr")
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="emr_records")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="emr_records")
    diagnosis = models.TextField(blank=True)
    treatment_plan = models.TextField(blank=True)
    notes = models.TextField(blank=True)
    current_version = models.IntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"EMR #{self.id} - {self.patient.user.get_full_name()} ({self.appointment.schedule_date})"


class Prescription(models.Model):
    emr = models.ForeignKey(Emr, on_delete=models.CASCADE, related_name="prescriptions")
    medication_name = models.CharField(max_length=150)
    dosage = models.CharField(max_length=100)
    frequency = models.CharField(max_length=50)
    duration = models.CharField(max_length=50)
    instructions = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.medication_name} ({self.dosage}) - EMR# {self.emr_id}"

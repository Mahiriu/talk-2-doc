from django.db import models
from accounts.models import Doctor, Patient
from appointments.models import Appointment


class Emr(models.Model):
    class PatientType(models.TextChoices):
        NEW = "new", "New"
        ESTABLISHED = "established", "Established"

    # Null when this EMR was created standalone (doctor's "Add EMR", or an
    # AI Scribe insert) rather than from a specific booked appointment — see
    # medical_records.api.create_emr. doctor/patient are stored directly
    # (not just derived through appointment) specifically so a standalone
    # record still has an unambiguous owner/subject.
    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="emr", null=True, blank=True)
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="emr_records")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="emr_records")

    # Doctor-facing label for this record (e.g. "Follow-up — right knee") and
    # the date it covers. For an appointment-linked EMR these default to the
    # appointment's own date/consultation type if left blank (see
    # create_emr) — for a standalone one they're the only date/title it has.
    name = models.CharField(max_length=150, blank=True)
    visit_date = models.DateField(null=True, blank=True)

    # Header — mirrors the clinic's paper intake form.
    patient_type = models.CharField(max_length=20, choices=PatientType.choices, blank=True)
    facility = models.CharField(max_length=150, blank=True)
    room = models.CharField(max_length=50, blank=True)
    pharmacy = models.CharField(max_length=150, blank=True)
    is_pregnant = models.BooleanField(null=True, blank=True)
    is_breastfeeding = models.BooleanField(null=True, blank=True)
    lmp = models.DateField(null=True, blank=True)

    # Chief complaint / history of present illness
    chief_complaint = models.TextField(blank=True)
    hpi_onset = models.CharField(max_length=150, blank=True)
    hpi_description = models.TextField(blank=True)
    hpi_severity = models.PositiveSmallIntegerField(null=True, blank=True)
    hpi_worse_when = models.CharField(max_length=150, blank=True)
    hpi_better_when = models.CharField(max_length=150, blank=True)

    # Allergies
    allergies = models.TextField(blank=True)
    nkda = models.BooleanField(default=False)

    # Medications / history
    past_medical_surgical = models.TextField(blank=True)
    review_of_systems = models.TextField(blank=True)

    # social_history keys: tobacco_packs_per_day, tobacco_years,
    # alcohol_drinks_per, alcohol_period ("day"/"month"), drugs
    social_history = models.JSONField(default=dict, blank=True)

    # Assessment & plan
    diagnosis = models.TextField(blank=True)
    notes = models.TextField(blank=True)

    # Digital signature — the doctor signs once; the same signature is shown
    # for both "Clinical Staff Signature" and "Provider Signature" on the
    # rendered form, since this app has no separate clinical-staff role.
    signature_image = models.ImageField(upload_to="emr_signatures/", blank=True, null=True)
    signed_at = models.DateTimeField(null=True, blank=True)
    signed_by_name = models.CharField(max_length=150, blank=True)
    signed_by_license = models.CharField(max_length=100, blank=True)

    current_version = models.IntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        date = self.appointment.schedule_date if self.appointment_id else self.visit_date
        return f"EMR #{self.id} - {self.patient.user.get_full_name()} ({date})"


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


class LabRequest(models.Model):
    """Laboratory tests a doctor asks the patient to have done, attached to
    the visit's EMR the same way prescriptions are. `tests` holds codes from
    medical_records/lab_tests.py; anything not on that list goes in
    `other_tests`."""

    class Priority(models.TextChoices):
        ROUTINE = "routine", "Routine"
        URGENT = "urgent", "Urgent"

    emr = models.ForeignKey(Emr, on_delete=models.CASCADE, related_name="lab_requests")
    tests = models.JSONField(default=list, blank=True)
    other_tests = models.CharField(max_length=255, blank=True)
    # Why the tests are needed (usually the visit's diagnosis or impression).
    clinical_impression = models.TextField(blank=True)
    # What the patient should do beforehand, e.g. fasting.
    preparation = models.TextField(blank=True)
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.ROUTINE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def reference(self):
        return f"LR-{self.id:06d}" if self.id else ""

    def __str__(self):
        return f"{self.reference} - EMR# {self.emr_id}"


class Referral(models.Model):
    """A doctor referring the patient to another facility or specialist,
    attached to the visit's EMR like prescriptions and lab requests. The
    referring doctor, the patient's details and the doctor's signature come
    from the EMR and the accounts; this keeps what the doctor writes."""

    class Category(models.TextChoices):
        OUTPATIENT = "outpatient", "Outpatient"
        EMERGENCY = "emergency", "Emergency"

    REASONS = {
        "consultation": "Consultation",
        "diagnostics": "Diagnostics",
        "treatment": "Treatment / procedure",
        "others": "Others",
    }

    emr = models.ForeignKey(Emr, on_delete=models.CASCADE, related_name="referrals")
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.OUTPATIENT)
    # Where the patient is sent.
    receiving_facility = models.CharField(max_length=200)
    receiving_doctor = models.CharField(max_length=150, blank=True)
    receiving_address = models.CharField(max_length=255, blank=True)
    receiving_contact = models.CharField(max_length=60, blank=True)
    # Why: codes from REASONS, plus free text.
    reasons = models.JSONField(default=list, blank=True)
    reason_details = models.TextField(blank=True)
    working_impression = models.TextField(blank=True)
    # Clinical summary for the receiving doctor.
    chief_complaint = models.TextField(blank=True)
    clinical_history = models.TextField(blank=True)
    # {"bp", "hr", "rr", "o2", "temp", "weight"} — each optional text.
    vital_signs = models.JSONField(default=dict, blank=True)
    findings = models.TextField(blank=True)
    treatment_given = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def reference(self):
        return f"RF-{self.id:06d}" if self.id else ""

    def __str__(self):
        return f"{self.reference} - EMR# {self.emr_id}"


class PatientHealthHistory(models.Model):
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="health_histories")
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="patient_health_histories")

    pharmacy = models.CharField(max_length=150, blank=True)
    room = models.CharField(max_length=50, blank=True)
    is_pregnant = models.BooleanField(null=True, blank=True)
    is_breastfeeding = models.BooleanField(null=True, blank=True)
    lmp = models.DateField(null=True, blank=True)

    allergies = models.TextField(blank=True)
    nkda = models.BooleanField(default=False)

    past_medical_surgical = models.TextField(blank=True)
    social_history = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["patient", "doctor"], name="unique_patient_doctor_health_history")
        ]

    def __str__(self):
        return f"Health History: {self.patient.user.get_full_name()} with Dr. {self.doctor.user.get_full_name()}"

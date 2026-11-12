import os
import uuid

from django.db import models
from accounts.models import Doctor, Patient, User
from appointments.models import Appointment


class Emr(models.Model):
    class PatientType(models.TextChoices):
        NEW = "new", "New"
        ESTABLISHED = "established", "Established"

    # Free-text clinical fields stored encrypted (core.encryption). Read them
    # through decrypt_value; nothing may filter or search on them.
    ENCRYPTED_FIELDS = ("chief_complaint", "hpi_description", "review_of_systems", "diagnosis", "notes")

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
    # Free-text ROS findings ("Other findings" on the form); the checklist
    # itself is ros_checklist — see medical_records/review_of_systems.py.
    review_of_systems = models.TextField(blank=True)
    ros_checklist = models.JSONField(default=dict, blank=True)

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

    # Once signed, a record is locked: corrections are amendments (with a
    # reason), and every version is kept in EmrRevision. These name the
    # latest amendment; the original signature above never changes.
    amended_at = models.DateTimeField(null=True, blank=True)
    amended_by_name = models.CharField(max_length=150, blank=True)
    amended_by_license = models.CharField(max_length=100, blank=True)

    # The version number of the latest EmrRevision.
    current_version = models.IntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        date = self.appointment.schedule_date if self.appointment_id else self.visit_date
        return f"EMR #{self.id} - {self.patient.user.get_full_name()} ({date})"


class EmrRevision(models.Model):
    """One version of an EMR: its clinical content right after a change,
    who made the change, and why. Version 1 is the record as created."""

    class Kind(models.TextChoices):
        CREATED = "created", "Created"
        EDITED = "edited", "Draft saved"
        SIGNED = "signed", "Signed"
        AMENDED = "amended", "Amended"
        VOIDED = "voided", "Item voided"

    # Changes a patient can see: the record from signing on. Draft saves
    # before that are the doctor's working copy.
    PATIENT_VISIBLE = (Kind.SIGNED, Kind.AMENDED, Kind.VOIDED)

    emr = models.ForeignKey(Emr, on_delete=models.CASCADE, related_name="revisions")
    version = models.PositiveIntegerField()
    kind = models.CharField(max_length=10, choices=Kind.choices)
    reason = models.TextField(blank=True)
    # Field values (notes stay encrypted, as on Emr) plus the record's
    # prescriptions / lab requests / referrals — see medical_records/versions.py.
    snapshot = models.JSONField(default=dict)
    changed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    changed_by_name = models.CharField(max_length=150, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["version", "id"]
        constraints = [models.UniqueConstraint(fields=["emr", "version"], name="unique_emr_revision_version")]

    def __str__(self):
        return f"EMR #{self.emr_id} v{self.version} ({self.kind})"


class VoidableItem(models.Model):
    """Prescriptions, lab requests and referrals on a signed record aren't
    deleted: they're voided with a reason and stay on the record, hidden
    from the patient's lists."""

    voided_at = models.DateTimeField(null=True, blank=True)
    void_reason = models.TextField(blank=True)
    voided_by_name = models.CharField(max_length=150, blank=True)

    class Meta:
        abstract = True


class Prescription(VoidableItem):
    emr = models.ForeignKey(Emr, on_delete=models.CASCADE, related_name="prescriptions")
    medication_name = models.CharField(max_length=150)
    dosage = models.CharField(max_length=100)
    frequency = models.CharField(max_length=50)
    duration = models.CharField(max_length=50)
    instructions = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.medication_name} ({self.dosage}) - EMR# {self.emr_id}"


def prescription_file_path(instance, filename):
    """Stored under a random name (the original is kept in file_name), so a
    file's address can't be guessed from what it was called."""
    ext = os.path.splitext(filename)[1].lower()[:10]
    return f"prescription_files/{instance.emr_id}/{uuid.uuid4().hex}{ext}"


class PrescriptionFile(VoidableItem):
    """A prescription the doctor uploaded as a picture or a document (a photo
    of a handwritten slip, say), alongside any typed ones."""

    emr = models.ForeignKey(Emr, on_delete=models.CASCADE, related_name="prescription_files")
    file = models.FileField(upload_to=prescription_file_path)
    file_name = models.CharField(max_length=255)
    file_type = models.CharField(max_length=100)
    file_size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta(VoidableItem.Meta):
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.file_name} - EMR# {self.emr_id}"


class LabRequest(VoidableItem):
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

    class Meta(VoidableItem.Meta):
        ordering = ["-created_at"]

    @property
    def reference(self):
        return f"LR-{self.id:06d}" if self.id else ""

    def __str__(self):
        return f"{self.reference} - EMR# {self.emr_id}"


class Referral(VoidableItem):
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
    treatment_given = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta(VoidableItem.Meta):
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


class PatientHealthHistoryChange(models.Model):
    """One field of a PatientHealthHistory changing: what it was, what it
    became, who changed it and from where. Patients edit their own history
    while booking and doctors through the EMR, so the log shows which."""

    class Source(models.TextChoices):
        PATIENT = "patient", "Patient"
        DOCTOR = "doctor", "Doctor"
        EMR = "emr", "Medical record"

    history = models.ForeignKey(PatientHealthHistory, on_delete=models.CASCADE, related_name="changes")
    field = models.CharField(max_length=50)
    old_value = models.TextField(blank=True)
    new_value = models.TextField(blank=True)
    source = models.CharField(max_length=10, choices=Source.choices)
    changed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    changed_by_name = models.CharField(max_length=150, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.field} changed on history #{self.history_id}"


class PrescriptionTemplate(models.Model):
    """A doctor's reusable set of medicines for one condition ("Uncomplicated
    UTI (adult)"). Private to that doctor. Applying it to an EMR adds its
    medicines as ordinary prescriptions, after the doctor reviews them."""

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="prescription_templates")
    name = models.CharField(max_length=80)
    condition = models.CharField(max_length=80)
    notes = models.TextField(blank=True)
    # Warn when applied to a patient under 18.
    adult_only = models.BooleanField(default=False)
    is_favorite = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_favorite", "name"]

    def __str__(self):
        return f"{self.name} (Dr. {self.doctor.user.get_full_name()})"


class PrescriptionTemplateItem(models.Model):
    """One medicine in a template, kept structured (amount + unit, a fixed
    frequency, a duration) so it can be edited and checked; it's written out
    as text ("500 mg", "Twice a day", "7 days") when applied. Choices and
    validation: medical_records/prescription_options.py."""

    template = models.ForeignKey(PrescriptionTemplate, on_delete=models.CASCADE, related_name="items")
    position = models.PositiveSmallIntegerField(default=0)
    medication_name = models.CharField(max_length=120)
    dose_amount = models.DecimalField(max_digits=9, decimal_places=3)
    dose_unit = models.CharField(max_length=20)
    frequency = models.CharField(max_length=30)
    duration_value = models.PositiveSmallIntegerField()
    duration_unit = models.CharField(max_length=10)
    instructions = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return f"{self.medication_name} - template #{self.template_id}"

from django.db import models
from accounts.models import Doctor, User


# Create your models here.
class DoctorLicense(models.Model):
    class VerificationStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        VERIFIED = "verified", "Verified"
        REJECTED = "rejected", "Rejected"
        EXPIRED = "expired", "Expired"

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="licenses")
    license_number = models.CharField(max_length=100)
    registration_number = models.CharField(max_length=100, blank=True, default="")
    license_image = models.FileField(upload_to="doctor_licenses/", blank=True)
    license_image_back = models.FileField(upload_to="doctor_licenses/", blank=True)
    registration_date = models.DateField()
    valid_from = models.DateField()
    expiry_date = models.DateField()
    issuing_authority = models.CharField(max_length=100)
    verification_status = models.CharField(max_length=20, choices=VerificationStatus.choices, default=VerificationStatus.PENDING)
    verification_data = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.license_number}({self.doctor.user.get_full_name()})"

    @classmethod
    def number_taken_by_another_doctor(cls, license_number, doctor=None):
        """A PRC license number belongs to one doctor. Not a DB unique
        constraint because a renewal adds a new row for the same doctor with
        the same number; blank numbers (no license submitted yet) are exempt."""
        number = (license_number or "").strip()
        if not number:
            return False
        rows = cls.objects.filter(license_number=number)
        if doctor is not None:
            rows = rows.exclude(doctor=doctor)
        return rows.exists()

class DoctorIdentityVerification(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        NEEDS_MORE_INFO = "needs_more_info", "Needs More Info"

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="identity_verifications")
    license = models.ForeignKey(DoctorLicense, on_delete=models.CASCADE, related_name="identity_verifications")
    reviewed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="reviewed_verifications")
    submitted_selfie_url = models.CharField(max_length=255)
    submitted_id_image_url = models.CharField(max_length=255)
    face_match_score = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    review_notes = models.TextField(blank=True)
    # Codes from doctors.requirements.REQUIREMENT_CHOICES that staff flagged
    # when status == needs_more_info, so the doctor's UI can show targeted
    # "what you can do" actions instead of just a free-text note.
    requested_requirements = models.JSONField(default=list, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Verification #{self.id} - {self.doctor.user.get_full_name()} ({self.status})"
    
class DoctorVerificationDocument(models.Model):
    class DocumentType(models.TextChoices):
        # LICENSE_CERTIFICATE / LICENSE_ID kept for backward compatibility with
        # existing rows; no longer offered as upload choices (the license
        # photos now come from registration, and PRC_ID supersedes LICENSE_ID).
        LICENSE_CERTIFICATE = "license_certificate", "Medical License Certificate"
        LICENSE_ID = "license_id", "Medical License ID"
        NATIONAL_ID = "national_id", "National ID (PhilSys)"
        PASSPORT = "passport", "Passport"
        DRIVERS_LICENSE = "drivers_license", "Driver's License"
        PRC_ID = "prc_id", "PRC ID"
        VOTERS_ID = "voters_id", "Voter's ID"

    # The set of document types a doctor can pick from the "valid ID" dropdown
    # when submitting for verification.
    VALID_ID_TYPES = (
        DocumentType.NATIONAL_ID,
        DocumentType.PASSPORT,
        DocumentType.DRIVERS_LICENSE,
        DocumentType.PRC_ID,
        DocumentType.VOTERS_ID,
    )

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="verification_documents")
    document_type = models.CharField(max_length=30, choices=DocumentType.choices)
    file = models.FileField(upload_to="doctor_verification_docs/")
    original_filename = models.CharField(max_length=255, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        # Re-uploading the same document type replaces it (update_or_create in
        # the view) rather than accumulating duplicate rows.
        unique_together = [("doctor", "document_type")]

    def __str__(self):
        return f"{self.document_type} ({self.doctor.user.get_full_name()})"


class DoctorAvailability(models.Model):
    class DayOfWeek(models.TextChoices):
        MONDAY = "monday", "Monday"
        TUESDAY = "tuesday", "Tuesday"
        WEDNESDAY = "wednesday", "Wednesday"
        THURSDAY = "thursday", "Thursday"
        FRIDAY = "friday", "Friday"
        SATURDAY = "saturday", "Saturday"
        SUNDAY = "sunday", "Sunday"

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="availability_slots")
    day_of_week = models.CharField(max_length=20, choices=DayOfWeek.choices)
    start_time = models.TimeField()
    end_time = models.TimeField()
    session_length_minutes = models.IntegerField(default=30)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.doctor.user.get_full_name()} - {self.day_of_week} {self.start_time}-{self.end_time}"

class ConsultationRate(models.Model):
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="consultation_rates")
    label = models.CharField(max_length=100)
    duration_minutes = models.IntegerField()
    rate_amount = models.IntegerField()
    currency = models.CharField(max_length=10, default="PHP")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.label} - {self.rate_amount} {self.currency} ({self.doctor.user.get_full_name()})"
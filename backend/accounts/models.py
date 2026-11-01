from core.text import title_case_name
from datetime import timedelta

from django.db import models
from django.contrib.auth.models import AbstractUser
from django.core.validators import RegexValidator
from django.utils import timezone


phone_validator = RegexValidator(
    regex=r"^09\d{9}$",
    message="Phone number must be an 11-digit Philippine mobile number starting with 09 (e.g. 09123456789).",
)

# How long after its last heartbeat an account still counts as "online". The
# frontend pings every 45s while the app is open (see usePresenceHeartbeat),
# so this tolerates one late or dropped ping before the status flips to
# offline. Logging out clears last_seen_at, so that flips it immediately.
ONLINE_WINDOW = timedelta(seconds=120)


def online_cutoff():
    return timezone.now() - ONLINE_WINDOW


class User(AbstractUser):
    class Role(models.TextChoices):
        PATIENT = "patient", "Patient"
        DOCTOR = "doctor", "Doctor"
        STAFF = "staff", "Staff"

    email = models.EmailField(unique=True)
    google_id = models.CharField(max_length=255, null=True, blank=True)
    auth_provider = models.CharField(max_length=20, default="email")
    role = models.CharField(max_length=10, choices=Role.choices)
    is_verified = models.BooleanField(default=False)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    suffix = models.CharField(max_length=10, blank=True)
    gender = models.CharField(max_length=10, blank=True)
    date_of_birth = models.DateField(null=True, blank=True)
    phone = models.CharField(max_length=11, blank=True, validators=[phone_validator])
    address = models.CharField(max_length=255, blank=True)
    # Longer than an upload's path needs: a Google sign-in stores the full
    # address of the photo Google gives us, which can pass the usual 100.
    profile_picture = models.ImageField(upload_to="profile_pictures/", blank=True, null=True, max_length=500)
    is_suspended = models.BooleanField(default=False)
    suspension_reason = models.CharField(max_length=255, blank=True)
    suspended_at = models.DateTimeField(null=True, blank=True)
    # Activity status: stamped by POST /accounts/me/heartbeat, cleared on logout.
    last_seen_at = models.DateTimeField(null=True, blank=True)
    # Set the first time the user finishes or skips the User Guide tour, so it
    # only auto-opens once per account (not once per browser).
    guide_completed_at = models.DateTimeField(null=True, blank=True)
    # Stamped by POST /accounts/me/change-email/confirm. Drives the cooldown
    # between email changes (EmailChangeRequest.COOLDOWN).
    email_changed_at = models.DateTimeField(null=True, blank=True)
    # "Log out of other devices": login tokens issued before this moment are
    # rejected by core.auth.JWTAuth and by token refresh.
    sessions_revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        self.first_name = title_case_name(self.first_name)
        self.last_name = title_case_name(self.last_name)
        super().save(*args, **kwargs)

    @property
    def is_online(self):
        return bool(self.last_seen_at and self.last_seen_at >= online_cutoff())

    @property
    def email_change_available_at(self):
        """When this account may next change its email, or None if it can
        right now."""
        if self.email_changed_at is None:
            return None
        available_at = self.email_changed_at + EmailChangeRequest.COOLDOWN
        return available_at if available_at > timezone.now() else None


# Languages a doctor can list on their profile: English plus the major
# languages of the Philippines. Mirrored in the frontend's
# constants/languages.js — keep the two lists the same.
LANGUAGE_CHOICES = [
    "English",
    "Filipino (Tagalog)",
    "Cebuano (Bisaya)",
    "Ilocano",
    "Hiligaynon (Ilonggo)",
    "Bikol",
    "Waray",
    "Kapampangan",
    "Pangasinan",
    "Kinaray-a",
    "Chavacano",
    "Maranao",
    "Maguindanaon",
    "Tausug",
]


def clean_languages(value):
    """Normalizes a comma-separated language string: known languages only,
    no duplicates, in the standard order. Raises ValueError naming anything
    that is not on the list."""
    picked = [part.strip() for part in (value or "").split(",") if part.strip()]
    unknown = [p for p in picked if p not in LANGUAGE_CHOICES]
    if unknown:
        raise ValueError(f"Unknown language: {', '.join(unknown)}")
    return ", ".join(lang for lang in LANGUAGE_CHOICES if lang in picked)


class Doctor(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="doctor_profile")
    credentials = models.CharField(max_length=100, blank=True)
    # One or more specializations, stored comma-separated (e.g.
    # "Cardiology, Internal Medicine") — sized to hold every option at once.
    specialization = models.CharField(max_length=500, blank=True)
    # Languages the doctor can hold a consultation in, stored comma-separated
    # like specialization (e.g. "English, Filipino, Kapampangan"). The choices
    # offered are LANGUAGE_CHOICES below.
    languages = models.CharField(max_length=300, blank=True)
    work_experience_years = models.IntegerField(null=True, blank=True)
    bio = models.TextField(blank=True)
    education = models.CharField(max_length=100, blank=True)
    # practice_location / hospital_name mirror the doctor's PRIMARY hospital
    # affiliation (see DoctorAffiliation.sync_primary), so everything that
    # already reads these two keeps working. A doctor with no affiliations
    # can still set practice_location on its own.
    practice_location = models.CharField(max_length=255, blank=True)
    hospital_name = models.CharField(max_length=255, blank=True)
    verification_status = models.BooleanField(default=False)
    # Talk2Doc can hide a doctor from the public list (e.g. a duplicate
    # account) without suspending them; see accounts/listing.py.
    is_listed = models.BooleanField(default=True)
    # Shows the "Beta tester" badge wherever patients see this doctor's name.
    # Talk2Doc adds or removes it from the admin portal.
    is_beta_tester = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)


# A hospital or clinic a doctor practices at. A doctor can list several
# (up to MAX_PER_DOCTOR); exactly one is the primary, shown first everywhere
# and mirrored onto Doctor.hospital_name / Doctor.practice_location.
class DoctorAffiliation(models.Model):
    MAX_PER_DOCTOR = 5

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="affiliations")
    hospital_name = models.CharField(max_length=255)
    # A region label from the frontend's PH_REGIONS list, same as
    # Doctor.practice_location.
    location = models.CharField(max_length=255)
    role = models.CharField(max_length=120, blank=True)
    is_primary = models.BooleanField(default=False)
    position = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-is_primary", "position", "id"]

    def __str__(self):
        return f"{self.hospital_name} ({self.location})"

    @staticmethod
    def sync_primary(doctor):
        primary = doctor.affiliations.filter(is_primary=True).first()
        if primary is None:
            # No affiliations left: there is no hospital to show. The region
            # is left as it was, since a doctor may practice without one.
            doctor.hospital_name = ""
        else:
            doctor.hospital_name = primary.hospital_name
            doctor.practice_location = primary.location
        doctor.save(update_fields=["hospital_name", "practice_location", "updated_at"])


class Patient(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="patient_profile")
    id_type = models.CharField(max_length=50, blank=True, default="")
    id_front = models.ImageField(upload_to="patient_ids/", null=True, blank=True)
    id_back = models.ImageField(upload_to="patient_ids/", null=True, blank=True)


class ParentalConsent(models.Model):
    class FamilyRole(models.TextChoices):
        PARENT = "parent", "Parent"
        LEGAL_GUARDIAN = "legal_guardian", "Legal Guardian"
        GRANDPARENT = "grandparent", "Grandparent"
        SIBLING = "sibling", "Sibling"
        OTHER_RELATIVE = "other_relative", "Other Relative"

    class IdType(models.TextChoices):
        NATIONAL_ID = "national_id", "National ID (PhilSys)"
        PASSPORT = "passport", "Passport"
        DRIVERS_LICENSE = "drivers_license", "Driver's License"
        VOTERS_ID = "voters_id", "Voter's ID"
        UMID = "umid", "UMID"
        POSTAL_ID = "postal_id", "Postal ID"

    patient = models.OneToOneField(Patient, on_delete=models.CASCADE, related_name="parental_consent")
    guardian_name = models.CharField(max_length=150)
    family_role = models.CharField(max_length=20, choices=FamilyRole.choices)
    id_type = models.CharField(max_length=20, choices=IdType.choices)
    id_image_front = models.FileField(upload_to="parental_consents/")
    id_image_back = models.FileField(upload_to="parental_consents/")
    consent_given = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Parental consent for {self.patient.user.get_full_name()} ({self.guardian_name})"


class Staff(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="staff_profile")


class PasswordResetOTP(models.Model):
    # Backs the "Forgot Password" flow (request code -> verify code -> set
    # new password). code_hash uses Django's password hasher rather than
    # storing the 6-digit code in plaintext, even though it's short-lived.
    MAX_ATTEMPTS = 5

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_reset_otps")
    code_hash = models.CharField(max_length=128)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def is_valid(self):
        return self.consumed_at is None and self.expires_at > timezone.now()


class LoginOTP(models.Model):
    # The emailed code asked for after a correct password at log in. Hashed
    # like PasswordResetOTP.code_hash. A used code's row is deleted, so only
    # codes that were never used count towards the hourly limit on sending
    # them - logging in often can't lock anyone out.
    MAX_ATTEMPTS = 5

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="login_otps")
    code_hash = models.CharField(max_length=128)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class TrustedDevice(models.Model):
    # A browser that may skip the login code for a while (patients and doctors
    # only). The browser keeps the random token and only its SHA-256 is stored;
    # it still needs the correct password alongside it. The lifetime is fixed:
    # using the device doesn't extend it.
    LIFETIME = timedelta(days=30)

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="trusted_devices")
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)


class EmailChangeRequest(models.Model):
    # Backs the "Change email" flow in Settings (request code -> confirm
    # code). The account email only changes once the code sent to new_email
    # is confirmed, so a typo can never lock anyone out of their account.
    # code_hash is hashed like PasswordResetOTP.code_hash.
    COOLDOWN = timedelta(days=30)
    MAX_ATTEMPTS = 5

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_change_requests")
    new_email = models.EmailField()
    code_hash = models.CharField(max_length=128)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def is_valid(self):
        return self.consumed_at is None and self.expires_at > timezone.now()


class AccountDeletionLog(models.Model):
    # Snapshot fields rather than a FK to User: by the time a deletion is
    # logged, the User row it refers to is already gone.
    email = models.EmailField()
    role = models.CharField(max_length=10, choices=User.Role.choices)
    deleted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="account_deletions_performed")
    deleted_at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=255, blank=True)


class AccountDeletionRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending (30-day grace period)"
        CANCELLED = "cancelled", "Cancelled by User"
        APPROVED = "approved", "Approved by Admin"
        REJECTED = "rejected", "Rejected by Admin"
        COMPLETED = "completed", "Completed"

    class RequestType(models.TextChoices):
        DELETION = "deletion", "Account Deletion"
        DEACTIVATION = "deactivation", "Account Deactivation"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="deletion_requests")
    request_type = models.CharField(max_length=20, choices=RequestType.choices, default=RequestType.DELETION)
    reason = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    scheduled_deletion_date = models.DateTimeField()
    cancellation_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="reviewed_deletion_requests")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    admin_notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.request_type} request for {self.user.email} ({self.status})"



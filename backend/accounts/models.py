from django.db import models
from django.contrib.auth.models import AbstractUser
from django.core.validators import RegexValidator
from django.utils import timezone


phone_validator = RegexValidator(
    regex=r"^09\d{9}$",
    message="Phone number must be an 11-digit Philippine mobile number starting with 09 (e.g. 09123456789).",
)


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
    profile_picture = models.ImageField(upload_to="profile_pictures/", blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class Doctor(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="doctor_profile")
    credentials = models.CharField(max_length=100, blank=True)
    specialization = models.CharField(max_length=100, blank=True)
    work_experience_years = models.IntegerField(null=True, blank=True)
    bio = models.TextField(blank=True)
    education = models.CharField(max_length=100, blank=True)
    practice_location = models.CharField(max_length=255, blank=True)
    verification_status = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)


class Patient(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="patient_profile")


class Staff(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="staff_profile")


class PasswordResetOTP(models.Model):
    # Backs the "Forgot Password" flow (request code -> verify code -> set
    # new password). code_hash uses Django's password hasher rather than
    # storing the 6-digit code in plaintext, even though it's short-lived.
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_reset_otps")
    code_hash = models.CharField(max_length=128)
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

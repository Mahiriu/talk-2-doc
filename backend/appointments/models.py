from django.db import models
from django.core.validators import MinValueValidator, MaxValueValidator
from accounts.models import Doctor, Patient, User
from doctors.models import ConsultationRate

# Create your models here.
class Appointment(models.Model):
    class Status(models.TextChoices):
        PENDING_PAYMENT = "pending_payment", "Pending Payment"
        PENDING = "pending", "Pending"
        PENDING_CONFIRMATION = "pending_confirmation", "Pending Confirmation"
        # The doctor accepted a booking request; the patient pays next, by
        # payment_due_at, and only then is it confirmed (payments/api.py).
        AWAITING_PAYMENT = "awaiting_payment", "Awaiting Payment"
        CONFIRMED = "confirmed", "Confirmed"
        CANCELLATION_REQUESTED = "cancellation_requested", "Cancellation Requested"
        IN_PROGRESS = "in_progress", "In Progress"
        CANCELLED = "cancelled", "Cancelled"
        CANCELED_REFUNDED = "canceled_refunded", "Canceled & Refunded"
        COMPLETED = "completed", "Completed"
        # The doctor never started the session by the grace period: patient
        # is refunded automatically.
        DOCTOR_NO_SHOW = "doctor_no_show", "Doctor No-Show"
        # The doctor started the session and waited, the patient never joined:
        # no refund (unless an admin approves an appeal).
        PATIENT_NO_SHOW = "patient_no_show", "Patient No-Show"
        # Paid and waiting in the doctor's "Consult now" queue; becomes
        # in_progress when the doctor calls them (appointments/queue.py).
        QUEUED = "queued", "In Queue"

    class Kind(models.TextChoices):
        SCHEDULED = "scheduled", "Scheduled"
        # Joined a doctor's queue instead of booking a time.
        ON_DEMAND = "on_demand", "Consult Now"

    class Party(models.TextChoices):
        PATIENT = "patient", "Patient"
        DOCTOR = "doctor", "Doctor"
        SYSTEM = "system", "System"

    class ScribeConsent(models.TextChoices):
        NOT_REQUESTED = "not_requested", "Not Requested"
        ACCEPTED = "accepted", "Accepted"
        DECLINED = "declined", "Declined"

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="appointments")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="appointments")
    consultation_rate = models.ForeignKey(ConsultationRate, on_delete=models.SET_NULL, null=True, blank=True, related_name="appointments")
    # The patient's own description of their concern ("Describe your
    # concern" when booking), up to CONCERN_MAX_LENGTH characters.
    consultation_type = models.CharField(max_length=500)
    # Patient details typed into the booking form (date of birth, sex, health
    # history), held here until the booking is paid for and only then saved
    # to the patient's records — see appointments/booking_holds.py.
    booking_intake = models.JSONField(default=dict, blank=True)
    schedule_date = models.DateField()
    schedule_time = models.TimeField()
    duration_minutes = models.IntegerField(default=30)
    consultation_fee = models.IntegerField(null=True, blank=True)
    currency = models.CharField(max_length=10, default="PHP")
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.PENDING)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.SCHEDULED)
    # Queue only: when payment cleared (the place in line — first paid, first
    # served) and when the doctor called them in. schedule_date/time hold
    # the call time once called.
    queued_at = models.DateTimeField(null=True, blank=True)
    called_at = models.DateTimeField(null=True, blank=True)
    is_reschedule = models.BooleanField(default=False)
    reschedule_date = models.DateField(null=True, blank=True)
    reschedule_time = models.TimeField(null=True, blank=True)
    reschedule_reason = models.TextField(blank=True)
    # Who proposed the pending reschedule: the patient (doctor reviews) or the
    # doctor (patient accepts or declines). Blank on older rows = patient.
    reschedule_requested_by = models.CharField(max_length=20, choices=Party.choices, blank=True)
    cancellation_reason = models.TextField(blank=True)
    cancelled_by = models.CharField(max_length=20, choices=Party.choices, blank=True)
    is_paid = models.BooleanField(default=False)
    paid_at = models.DateTimeField(null=True, blank=True)
    # Set when the doctor accepts an unpaid request (awaiting_payment): the
    # patient pays by then or the booking is cancelled (expire_unpaid_confirmed).
    payment_due_at = models.DateTimeField(null=True, blank=True)
    meeting_started_at = models.DateTimeField(null=True, blank=True)
    meeting_ended_at = models.DateTimeField(null=True, blank=True)
    # First time each side actually opened the call — the evidence behind a
    # no-show decision and the "completed" guard.
    doctor_joined_at = models.DateTimeField(null=True, blank=True)
    patient_joined_at = models.DateTimeField(null=True, blank=True)
    # Patient's answer to "may the doctor use AI Scribe during this call?" —
    # asked once per appointment right before the patient joins the meet.
    ai_scribe_consent = models.CharField(max_length=20, choices=ScribeConsent.choices, default=ScribeConsent.NOT_REQUESTED)
    # Whether each side currently has the call view open. Set by the
    # /call-presence endpoint as each party's CallStub mounts/unmounts, and
    # polled by the other side so a participant's tile can vanish/reappear
    # as they leave and rejoin without ending the whole meeting.
    doctor_in_call = models.BooleanField(default=False)
    patient_in_call = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.patient.user.get_full_name()} with {self.doctor.user.get_full_name()} ({self.schedule_date} {self.schedule_time})"
    
class AppointmentStatusHistory(models.Model):
    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="status_history")
    changed_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="appointment_status_changes"
    )
    old_status = models.CharField(max_length=50)
    new_status = models.CharField(max_length=50)
    reason = models.TextField(blank=True)
    changed_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Appointment #{self.appointment_id}: {self.old_status} -> {self.new_status}"
    
class Review(models.Model):
    class DisplayMode(models.TextChoices):
        ANONYMOUS = "anonymous", "Anonymous"
        INITIALS = "initials", "Initials"

    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="review")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="reviews_written")
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="reviews_received")
    rating = models.IntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    comment = models.TextField(blank=True)
    display_mode = models.CharField(
        max_length=20,
        choices=DisplayMode.choices,
        default=DisplayMode.ANONYMOUS,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.rating}/5 - {self.doctor.user.get_full_name()} by {self.patient.user.get_full_name()}"

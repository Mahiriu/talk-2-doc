from django.db import models
from django.utils import timezone
from appointments.models import Appointment
from accounts.models import Doctor, Patient, User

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
    # Which rail the payment was made on (payments.policy.MODE_*). A refund can
    # only go back through the same rail — a test key can't see live payments.
    mode = models.CharField(max_length=20, default="live")
    # e.g. "qrph", "gcash" — as reported by PayMongo once paid. Decides which
    # refund endpoint is used.
    payment_method_used = models.CharField(max_length=30, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    # Fee/tax figures saved at checkout (pesos). Receipts read these, so a
    # later change to the configured rates never alters an existing receipt.
    # A null rate means "not set yet" at the time of payment.
    consultation_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    platform_fee_rate = models.DecimalField(max_digits=6, decimal_places=3, null=True, blank=True)
    platform_fee_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    platform_fee_paid_by = models.CharField(max_length=20, blank=True)
    transfer_fee_rate = models.DecimalField(max_digits=6, decimal_places=3, null=True, blank=True)
    transfer_fee_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    transfer_fee_paid_by = models.CharField(max_length=20, blank=True)
    tax_rate = models.DecimalField(max_digits=6, decimal_places=3, null=True, blank=True)
    tax_base = models.CharField(max_length=20, blank=True)
    tax_base_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    tax_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    tax_pricing = models.CharField(max_length=20, blank=True)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)

    # Numbered and dated once, when the payment succeeds, so the receipt
    # reads the same every time it is opened.
    receipt_number = models.CharField(max_length=30, blank=True)
    receipt_issued_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Payment #{self.id} for Appointment #{self.appointment.id} ({self.status})"

    def save(self, *args, **kwargs):
        # Safety net for a refund recorded straight in Django admin: flipping
        # status to REFUNDED voids the earning it produced, so a refunded
        # consultation can't be paid out. The app's own refund flow
        # (payments.refunds) voids it explicitly as well.
        is_new = self.pk is None
        if not is_new:
            previous_status = Payment.objects.filter(pk=self.pk).values_list("status", flat=True).first()
        super().save(*args, **kwargs)
        if not is_new and previous_status != self.status and self.status == Payment.Status.REFUNDED:
            earning = DoctorEarning.objects.filter(appointment=self.appointment).exclude(
                status=DoctorEarning.Status.PAID
            ).first()
            if earning and earning.status != DoctorEarning.Status.VOID:
                earning.status = DoctorEarning.Status.VOID
                earning.save(update_fields=["status"])

class DoctorPayoutDetail(models.Model):
    class Method(models.TextChoices):
        GCASH = "gcash", "GCash"
        MAYA = "maya", "Maya"
        BANK = "bank", "Bank Transfer"

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="payout_details")
    method = models.CharField(max_length=20, choices=Method.choices)
    is_enabled = models.BooleanField(default=False)
    account_name = models.CharField(max_length=255, blank=True)
    account_number = models.CharField(max_length=255, blank=True)
    bank_name = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("doctor", "method")

    def __str__(self):
        return f"Payout details for {self.doctor.user.get_full_name()} ({self.method})"

class Payout(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="payouts")
    amount = models.DecimalField(max_digits=10, decimal_places=2)  # pesos, sum of the bundled net earnings
    currency = models.CharField(max_length=10, default="PHP")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.COMPLETED)
    method = models.CharField(max_length=20, blank=True)
    account_name = models.CharField(max_length=255, blank=True)
    account_number = models.CharField(max_length=255, blank=True)
    reference = models.CharField(max_length=255, blank=True)  # A1: the GCash/bank ref you type in. A2: disbursement id
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="payouts_created")
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Payout #{self.id} to {self.doctor.user.get_full_name()} ({self.amount} {self.currency})"

class DoctorEarning(models.Model):
    class Status(models.TextChoices):
        # Paid by the patient but the session hasn't happened (or its review
        # window hasn't passed) — never included in a payout.
        HELD = "held", "On Hold"
        # Released: the session completed (or the patient didn't show) and can
        # be paid out. Value kept as "pending" for existing rows.
        PENDING = "pending", "Available for Payout"
        PAID = "paid", "Paid"            # included in a completed payout
        VOID = "void", "Void"            # cancelled/refunded, no longer owed

    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="earning")
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="earnings")
    gross_amount = models.DecimalField(max_digits=10, decimal_places=2)    # consultation fee
    platform_fee = models.DecimalField(max_digits=10, decimal_places=2)     # platform cut deducted from the doctor
    transfer_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)    # gateway fee deducted from the doctor
    withholding_tax = models.DecimalField(max_digits=10, decimal_places=2, default=0)  # withheld from the payout
    net_amount = models.DecimalField(max_digits=10, decimal_places=2)       # what the doctor is owed
    currency = models.CharField(max_length=10, default="PHP")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.HELD)
    # When a HELD earning becomes payable (set once the session completes or
    # the patient is marked a no-show).
    release_after = models.DateTimeField(null=True, blank=True)
    released_at = models.DateTimeField(null=True, blank=True)
    payout = models.ForeignKey(Payout, on_delete=models.SET_NULL, null=True, blank=True, related_name="earnings")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Earning #{self.id} - {self.doctor.user.get_full_name()} ({self.net_amount} {self.currency})"


class RefundRequest(models.Model):
    # The review decision. Automatic refunds are created already APPROVED.
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    # Where the money is — separate from the decision above, so "approved"
    # never reads as "the patient has been paid".
    class DisbursementStatus(models.TextChoices):
        NOT_STARTED = "not_started", "Not Started"
        PROCESSING = "processing", "Processing"
        AWAITING_CLAIM = "awaiting_claim", "Awaiting Patient Claim"
        REFUNDED = "refunded", "Refunded"
        FAILED = "failed", "Failed - Needs Manual Transfer"
        NOT_APPLICABLE = "not_applicable", "Not Applicable"

    class Method(models.TextChoices):
        PAYMONGO_QRPH = "paymongo_qrph", "PayMongo (QR Ph claim link)"
        PAYMONGO = "paymongo", "PayMongo (original payment method)"
        MANUAL = "manual", "Manual transfer by admin"
        SIMULATION = "simulation", "Simulation (no money moved)"

    class CancelledBy(models.TextChoices):
        PATIENT = "patient", "Patient"
        DOCTOR = "doctor", "Doctor"
        SYSTEM = "system", "System"
        ADMIN = "admin", "Admin"

    # What actually happened, set by the code path that created the request
    # (never typed in by a user) — the free-text `reason` below is whatever
    # the patient/doctor wrote.
    class ReasonCode(models.TextChoices):
        PATIENT_CANCELLED = "patient_cancelled", "Patient cancelled the appointment"
        PATIENT_CANCELLATION_APPROVED = "patient_cancellation_approved", "Patient requested cancellation, approved by the doctor"
        PATIENT_EMERGENCY = "patient_emergency", "Patient cancelled late due to an emergency"
        DOCTOR_CANCELLED = "doctor_cancelled", "Doctor cancelled the appointment"
        DOCTOR_DECLINED = "doctor_declined", "Doctor declined the booking request"
        BOOKING_EXPIRED = "booking_expired", "Doctor did not respond to the booking request in time"
        DOCTOR_NO_SHOW = "doctor_no_show", "Doctor did not attend the scheduled session"
        DOCTOR_RESCHEDULE_DECLINED = "doctor_reschedule_declined", "Patient declined the doctor's proposed new time"
        DOCTOR_RESCHEDULE_UNANSWERED = "doctor_reschedule_unanswered", "Doctor's proposed new time was not answered in time"
        LATE_PAYMENT = "late_payment", "Payment arrived after the booking had expired"
        NO_SHOW_APPEAL = "no_show_appeal", "Patient appealed a no-show"
        SESSION_ISSUE = "session_issue", "Patient reported a problem with the session"

    # One request per appointment, ever — this is what makes duplicate
    # refund requests impossible without any extra guard logic.
    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="refund_request")
    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name="refund_requests")
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="refund_requests")
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="refund_requests")
    # Pesos going back to the patient: the full total they paid, unless the
    # refund-fee policy (REFUND_TRANSFER_FEE_PAID_BY) says otherwise.
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=10, default="PHP")
    reason = models.TextField()
    # Blank on rows where it couldn't be determined.
    cancelled_by = models.CharField(max_length=20, choices=CancelledBy.choices, blank=True)
    reason_code = models.CharField(max_length=40, choices=ReasonCode.choices, blank=True)
    # True when policy approved it without an admin (e.g. the doctor didn't
    # show); False when it waited for review.
    is_automatic = models.BooleanField(default=False)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    staff_notes = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="reviewed_refund_requests")
    requested_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    disbursement_status = models.CharField(
        max_length=20, choices=DisbursementStatus.choices, default=DisbursementStatus.NOT_STARTED
    )
    method = models.CharField(max_length=20, choices=Method.choices, blank=True)
    gateway_refund_id = models.CharField(max_length=255, blank=True)
    # QR Ph only: the link the patient opens to choose where the money goes.
    claim_link = models.URLField(max_length=500, blank=True)
    claim_expires_at = models.DateTimeField(null=True, blank=True)
    # The GCash/bank reference an admin types in after a manual transfer.
    manual_reference = models.CharField(max_length=255, blank=True)
    failure_reason = models.TextField(blank=True)
    attempts = models.PositiveIntegerField(default=0)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    # Refund document number, assigned once the money has actually gone back.
    refund_number = models.CharField(max_length=30, blank=True)
    # When staff marked it read; only clears the header badge, the refund still
    # needs action. Shared by all staff, and reset if a transfer later fails.
    staff_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-requested_at"]

    def __str__(self):
        return f"Refund #{self.id} for Appointment #{self.appointment_id} ({self.status})"


class PaymentTransaction(models.Model):
    """Append-only money ledger. A refund or payout never edits the charge
    it relates to — it is a new row pointing at it (`original`)."""
    class Kind(models.TextChoices):
        CHARGE = "charge", "Charge"
        REFUND = "refund", "Refund"
        PAYOUT = "payout", "Payout"

    kind = models.CharField(max_length=20, choices=Kind.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2)  # pesos, always positive
    currency = models.CharField(max_length=10, default="PHP")
    mode = models.CharField(max_length=20, default="live")
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, null=True, blank=True, related_name="transactions")
    refund = models.ForeignKey(RefundRequest, on_delete=models.PROTECT, null=True, blank=True, related_name="transactions")
    payout = models.ForeignKey(Payout, on_delete=models.PROTECT, null=True, blank=True, related_name="transactions")
    original = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="reversals")
    reference = models.CharField(max_length=255, blank=True)
    description = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.get_kind_display()} {self.amount} {self.currency} ({self.created_at:%Y-%m-%d})"

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Payment transactions are append-only; record a new entry instead.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Payment transactions are append-only and cannot be deleted.")

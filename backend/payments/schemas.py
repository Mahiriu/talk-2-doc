from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional
from ninja import Schema

class CheckoutOutSchema(Schema):
    checkout_url: str
    payment_id: int

class PaymentStatusOutSchema(Schema):
    appointment_id: int
    is_paid: bool
    status: str
    kind: str = "scheduled"

class SimulatePaymentInSchema(Schema):
    outcome: str  # "paid" or "failed"

class PaymentsConfigOutSchema(Schema):
    mode: str            # "test" | "simulation" | "live"
    is_test: bool        # anything but live: no real money moves
    rates_configured: bool

class FeeQuoteOutSchema(Schema):
    currency: str
    consultation_amount: Decimal
    platform_fee_rate: Optional[Decimal] = None
    platform_fee_amount: Decimal
    platform_fee_paid_by: str
    transfer_fee_rate: Optional[Decimal] = None
    transfer_fee_amount: Decimal
    transfer_fee_paid_by: str
    tax_rate: Optional[Decimal] = None
    tax_base: str
    tax_base_amount: Decimal
    tax_amount: Decimal
    tax_pricing: str
    total_amount: Decimal
    rates_configured: bool

class PayoutMethodInItem(Schema):
    method: str
    is_enabled: bool = False
    account_name: Optional[str] = ""
    account_number: Optional[str] = ""
    bank_name: Optional[str] = ""

class PayoutMethodsInSchema(Schema):
    methods: list[PayoutMethodInItem]

class PayoutMethodSchema(Schema):
    method: str
    label: str
    is_enabled: bool
    account_name: str
    account_number: str
    bank_name: str

class DoctorPaymentMethodOutSchema(Schema):
    method: str
    label: str
    is_enabled: bool

class EarningsSummaryOutSchema(Schema):
    total_gross: Decimal = Decimal("0.00")      # consultation fees before deductions
    platform_fee: Decimal = Decimal("0.00")     # deducted from the doctor
    transfer_fee: Decimal = Decimal("0.00")     # deducted from the doctor
    withholding_tax: Decimal = Decimal("0.00")  # withheld for the BIR
    total_earned: Decimal
    on_hold: Decimal = Decimal("0.00")  # paid by patients, session not done / still in review window
    pending_payout: Decimal             # released, waiting for the next payout
    paid_out: Decimal
    currency: str
    appointment_count: int

class StaffDoctorEarningsSchema(Schema):
    doctor_id: int
    doctor_name: str
    specialization: str
    profile_picture: Optional[str] = None
    total_gross: Decimal = Decimal("0.00")      # consultation fees before deductions
    platform_fee: Decimal = Decimal("0.00")     # deducted from the doctor
    transfer_fee: Decimal = Decimal("0.00")     # deducted from the doctor
    withholding_tax: Decimal = Decimal("0.00")  # withheld for the BIR
    total_earned: Decimal
    on_hold: Decimal = Decimal("0.00")
    pending_payout: Decimal
    paid_out: Decimal
    currency: str
    appointment_count: int

class EarningOutSchema(Schema):
    id: int
    appointment_id: int
    amount: Optional[Decimal] = None
    gross_amount: Decimal
    platform_fee: Decimal
    transfer_fee: Decimal
    withholding_tax: Decimal
    net_amount: Decimal
    currency: str
    status: str
    # True while the earning can't be paid out: the session hasn't happened
    # or finished its review window, or a refund on it is being reviewed.
    on_hold: bool = False
    hold_reason: str = ""
    release_after: Optional[datetime] = None
    released_at: Optional[datetime] = None
    created_at: datetime

    @staticmethod
    def resolve_amount(obj):
        return obj.gross_amount

    @staticmethod
    def resolve_on_hold(obj):
        if obj.status == "held":
            return True
        refund_request = getattr(obj.appointment, "refund_request", None)
        return (
            obj.status == "pending"
            and refund_request is not None
            and refund_request.status == "pending"
        )

    @staticmethod
    def resolve_hold_reason(obj):
        refund_request = getattr(obj.appointment, "refund_request", None)
        if refund_request is not None and refund_request.status == "pending":
            return "Refund under review"
        if obj.status != "held":
            return ""
        if obj.release_after:
            return "In review window"
        return "Consultation not completed yet"

# A doctor's view of a refund on one of their appointments. Deliberately
# leaves out the patient's free-text reason and the admin's notes.
class DoctorRefundOutSchema(Schema):
    id: int
    appointment_id: int
    patient_name: str
    schedule_date: date
    amount: Decimal
    currency: str
    cancelled_by: str
    reason_code: str
    reason_label: str
    status: str
    disbursement_status: str
    is_automatic: bool
    requested_at: datetime
    reviewed_at: Optional[datetime] = None
    processed_at: Optional[datetime] = None

    @staticmethod
    def resolve_patient_name(obj):
        return obj.patient.user.get_full_name()

    @staticmethod
    def resolve_schedule_date(obj):
        return obj.appointment.schedule_date

    @staticmethod
    def resolve_reason_label(obj):
        return obj.get_reason_code_display() if obj.reason_code else ""

class OwedDoctorSchema(Schema):
    doctor_id: int
    doctor_name: str
    specialization: Optional[str] = ""
    profile_picture: Optional[str] = None
    pending_count: int
    total_owed: Decimal
    gross_amount: Decimal = Decimal("0.00")
    platform_fee: Decimal = Decimal("0.00")
    transfer_fee: Decimal = Decimal("0.00")
    withholding_tax: Decimal = Decimal("0.00")
    currency: str
    has_payout_detail: bool
    payout_method: Optional[str] = None
    account_name: Optional[str] = None
    account_number: Optional[str] = None
    bank_name: Optional[str] = None

class PayoutCreateSchema(Schema):
    doctor_id: int
    reference: Optional[str] = None
    notes: Optional[str] = None
    method: Optional[str] = None

from core.encryption import decrypt_value

class PayoutOutSchema(Schema):
    id: int
    amount: Decimal
    currency: str
    status: str
    method: str
    account_name: str
    account_number: str
    reference: str
    paid_at: Optional[datetime] = None
    created_at: datetime
    
    @staticmethod
    def resolve_account_number(obj):
        return decrypt_value(obj.account_number)

class RefundRequestOutSchema(Schema):
    id: int
    appointment_id: int
    patient_id: int
    patient_name: str
    doctor_id: int
    doctor_name: str
    amount: Decimal
    amount_paid: Decimal
    currency: str
    reason: str
    cancellation_reason: str
    cancelled_by: str
    reason_code: str
    reason_label: str
    schedule_date: date
    appointment_status: str
    status: str
    is_automatic: bool
    staff_notes: str
    reviewed_by_name: Optional[str] = None
    requested_at: datetime
    reviewed_at: Optional[datetime] = None
    # Where the money is (separate from the approve/reject decision above).
    disbursement_status: str
    disbursement_label: str
    method: str
    method_label: str
    gateway_refund_id: str
    claim_link: str
    claim_expires_at: Optional[datetime] = None
    manual_reference: str
    failure_reason: str
    attempts: int
    processed_at: Optional[datetime] = None
    refund_number: str
    payment_mode: str
    payment_receipt_number: str
    # Transfer fee kept back from the refund (only when REFUND_TRANSFER_FEE_PAID_BY
    # is "patient"); the rest is what the patient gets back.
    fee_percent: Optional[float] = None
    transfer_fee: Decimal = Decimal("0.00")
    net_refund_amount: Decimal = Decimal("0.00")
    # Counted on the staff header badge until someone marks it read.
    is_unread: bool = False

    @staticmethod
    def resolve_is_unread(obj):
        needs_action = obj.status == obj.Status.PENDING or (
            obj.status == obj.Status.APPROVED and obj.disbursement_status == obj.DisbursementStatus.FAILED
        )
        return needs_action and obj.staff_read_at is None

    @staticmethod
    def resolve_patient_name(obj):
        return obj.patient.user.get_full_name()

    @staticmethod
    def resolve_doctor_name(obj):
        return obj.doctor.user.get_full_name()

    @staticmethod
    def resolve_cancellation_reason(obj):
        return obj.appointment.cancellation_reason

    @staticmethod
    def resolve_reason_label(obj):
        return obj.get_reason_code_display() if obj.reason_code else ""

    @staticmethod
    def resolve_schedule_date(obj):
        return obj.appointment.schedule_date

    @staticmethod
    def resolve_appointment_status(obj):
        return obj.appointment.status

    @staticmethod
    def resolve_reviewed_by_name(obj):
        return obj.reviewed_by.get_full_name() if obj.reviewed_by else None

    @staticmethod
    def resolve_disbursement_label(obj):
        return obj.get_disbursement_status_display()

    @staticmethod
    def resolve_method_label(obj):
        return obj.get_method_display() if obj.method else ""

    @staticmethod
    def resolve_amount_paid(obj):
        from .services import payment_total
        return payment_total(obj.payment).quantize(Decimal("0.01"))

    @staticmethod
    def resolve_payment_mode(obj):
        return obj.payment.mode

    @staticmethod
    def resolve_payment_receipt_number(obj):
        return obj.payment.receipt_number

    @staticmethod
    def resolve_fee_percent(obj):
        rate = obj.payment.transfer_fee_rate
        return float(rate) if rate is not None else None

    @staticmethod
    def resolve_transfer_fee(obj):
        from .services import payment_total
        return (payment_total(obj.payment) - Decimal(obj.amount)).quantize(Decimal("0.01"))

    @staticmethod
    def resolve_net_refund_amount(obj):
        return Decimal(str(obj.amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

class RefundReviewInSchema(Schema):
    decision: str
    staff_notes: Optional[str] = ""

class RefundMarkSentInSchema(Schema):
    reference: str
    notes: Optional[str] = ""

class InvoiceOutSchema(Schema):
    invoice_no: str
    date_issued: date
    time_issued: str
    is_test: bool = False
    doctor_name: str
    doctor_specialization: str
    doctor_prc: str
    doctor_ptr: str
    doctor_tin: str
    doctor_clinic: str
    patient_name: str
    patient_email: str
    patient_contact: str
    patient_address: str
    appointment_ref: str
    consultation_date: date
    time_slot: str
    consultation_type: str
    unit_price: Decimal
    payment_method: str
    payment_provider: str
    payment_intent_id: str
    transaction_ref: str
    paid_timestamp: Optional[datetime] = None
    # Fee and tax lines, saved on the payment at checkout. A None rate means
    # it hadn't been set yet; the line still shows (as 0.00).
    consultation_fee: Decimal
    platform_fee_rate: Optional[Decimal] = None
    platform_fee_amount: Decimal
    platform_fee_paid_by: str
    transfer_fee_rate: Optional[Decimal] = None
    transfer_fee_amount: Decimal
    transfer_fee_paid_by: str
    tax_rate: Optional[Decimal] = None
    tax_base: str
    tax_base_label: str
    tax_base_amount: Decimal
    tax_amount: Decimal
    tax_pricing: str
    gross_amount: Decimal
    vatable_sales: Decimal
    vat_exempt_sales: Decimal
    discount: Decimal
    # Refund document linked to this receipt, once a refund has gone out.
    refund_status: Optional[str] = None
    refund_number: Optional[str] = None
    refund_amount: Optional[Decimal] = None
    refund_processed_at: Optional[datetime] = None
    refund_method: Optional[str] = None
    refund_reference: Optional[str] = None

class TransactionFeeLogOutSchema(Schema):
    id: int
    appointment_id: int
    patient_name: str
    doctor_name: str
    amount: Decimal
    fee_percent: Optional[float] = None  # None = transfer fee rate not set yet
    transfer_fee: Decimal
    platform_fee: Decimal = Decimal("0.00")
    tax_amount: Decimal = Decimal("0.00")
    consultation_amount: Decimal = Decimal("0.00")
    withholding_tax: Decimal = Decimal("0.00")
    doctor_net: Decimal = Decimal("0.00")
    refunded_amount: Decimal = Decimal("0.00")
    talk2doc_net: Decimal = Decimal("0.00")  # what Talk2Doc keeps; negative when a refund cost it the gateway fee
    mode: str = "live"
    payment_method: str
    status: str
    paid_at: Optional[datetime] = None
    created_at: datetime
    currency: str = "PHP"

class TransactionFeeSummaryOutSchema(Schema):
    total_gross_volume: Decimal
    total_transfer_fees: Decimal
    total_platform_fees: Decimal = Decimal("0.00")
    total_tax: Decimal = Decimal("0.00")
    total_withholding: Decimal = Decimal("0.00")
    total_doctor_net: Decimal = Decimal("0.00")
    total_talk2doc_net: Decimal = Decimal("0.00")
    transaction_count: int
    currency: str = "PHP"
    logs: list[TransactionFeeLogOutSchema]

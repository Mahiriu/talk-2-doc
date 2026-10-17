from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional
from ninja import Schema
from .constants import PLATFORM_FEE_PERCENT

class CheckoutOutSchema(Schema):
    checkout_url: str
    payment_id: int

class PaymentStatusOutSchema(Schema):
    appointment_id: int
    is_paid: bool
    status: str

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
    total_earned: Decimal
    pending_payout: Decimal
    paid_out: Decimal
    currency: str
    appointment_count: int

class StaffDoctorEarningsSchema(Schema):
    doctor_id: int
    doctor_name: str
    specialization: str
    profile_picture: Optional[str] = None
    total_earned: Decimal
    pending_payout: Decimal
    paid_out: Decimal
    currency: str
    appointment_count: int

class EarningOutSchema(Schema):
    id: int
    amount: Optional[Decimal] = None
    gross_amount: Decimal
    platform_fee: Decimal
    net_amount: Decimal
    currency: str
    status: str
    # True while a refund for this appointment is awaiting admin review —
    # the earning is held back from payouts until it's decided.
    on_hold: bool = False
    created_at: datetime

    @staticmethod
    def resolve_amount(obj):
        return obj.gross_amount

    @staticmethod
    def resolve_on_hold(obj):
        refund_request = getattr(obj.appointment, "refund_request", None)
        return (
            obj.status == "pending"
            and refund_request is not None
            and refund_request.status == "pending"
        )

# A doctor's view of a refund on one of their appointments. Deliberately
# leaves out the patient's free-text reason and the admin's notes.
class DoctorRefundOutSchema(Schema):
    id: int
    appointment_id: int
    patient_name: str
    schedule_date: date
    amount: int
    currency: str
    cancelled_by: str
    reason_code: str
    reason_label: str
    status: str
    requested_at: datetime
    reviewed_at: Optional[datetime] = None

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
    amount: int
    currency: str
    reason: str
    cancellation_reason: str
    cancelled_by: str
    reason_code: str
    reason_label: str
    schedule_date: date
    status: str
    staff_notes: str
    requested_at: datetime
    reviewed_at: Optional[datetime] = None
    fee_percent: float = 0.0
    transfer_fee: Decimal = Decimal("0.00")
    net_refund_amount: Decimal = Decimal("0.00")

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
    def resolve_transfer_fee(obj):
        return Decimal("0.00")

    @staticmethod
    def resolve_net_refund_amount(obj):
        return Decimal(str(obj.amount)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

class RefundReviewInSchema(Schema):
    decision: str
    staff_notes: Optional[str] = ""
class InvoiceOutSchema(Schema):
    invoice_no: str
    date_issued: date
    time_issued: str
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
    gross_amount: Decimal
    vatable_sales: Decimal
    vat_exempt_sales: Decimal
    discount: Decimal

class TransactionFeeLogOutSchema(Schema):
    id: int
    appointment_id: int
    patient_name: str
    doctor_name: str
    amount: Decimal
    fee_percent: float = 1.5
    transfer_fee: Decimal
    payment_method: str
    status: str
    paid_at: Optional[datetime] = None
    created_at: datetime
    currency: str = "PHP"

class TransactionFeeSummaryOutSchema(Schema):
    total_gross_volume: Decimal
    total_transfer_fees: Decimal
    transaction_count: int
    currency: str = "PHP"
    logs: list[TransactionFeeLogOutSchema]

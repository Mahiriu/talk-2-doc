from decimal import Decimal
from typing import Optional
from ninja import Schema

class CheckoutOutSchema(Schema):
    checkout_url: str
    payment_id: int

class PaymentStatusOutSchema(Schema):
    appointment_id: int
    is_paid: bool
    status: str

class PayoutDetailInSchema(Schema):
    method: str
    account_name: str
    account_number: str
    bank_name: Optional[str] = None

class PayoutDetailOutSchema(Schema):
    method: str
    account_name: str
    account_number: str
    bank_name: str

class EarningOutSchema(Schema):
    id: int
    gross_amount: Decimal
    platform_fee: Decimal
    net_amount: Decimal
    currency: str
    status: str
    created_at: str

class OwedDoctorSchema(Schema):
    doctor_id: int
    doctor_name: str
    pending_count: int
    total_owed: Decimal
    currency: str
    has_payout_detail: bool

class PayoutCreateSchema(Schema):
    doctor_id: int
    reference: Optional[str] = None
    notes: Optional[str] = None

class PayoutOutSchema(Schema):
    id: int
    amount: Decimal
    currency: str
    status: str
    method: str
    account_name: str
    account_number: str
    reference: str
    paid_at: Optional[str] = None
    created_at: str

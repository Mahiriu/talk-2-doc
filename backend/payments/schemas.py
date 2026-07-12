from ninja import Schema

class CheckoutOutSchema(Schema):
    checkout_url: str
    payment_id: int

class PaymentStatusOutSchema(Schema):
    appointment_id: int
    is_paid: bool
    status: str

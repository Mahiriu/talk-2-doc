import base64
import hashlib
import hmac
import requests
from django.conf import settings

PAYMONGO_API_BASE = "https://api.paymongo.com/v1"

def _auth_header():
    token = base64.b64encode(f"{settings.PAYMONGO_SECRET_KEY}:".encode()).decode()
    return {"Authorization": f"Basic {token}", "Content-Type": "application/json"}

<<<<<<< HEAD
def create_checkout_session(*, amount, currency, name, description, reference_number, success_url, cancel_url, billing=None):
=======
def create_checkout_session(*, amount, currency, name, description,
                            reference_number, success_url, cancel_url,
                            billing=None):
    payment_method_types = getattr(
        settings, "PAYMONGO_PAYMENT_METHOD_TYPES", ["qrph"]
    )
>>>>>>> feature/payments
    payload = {
        "data": {
            "attributes": {
                "line_items": [
                    {"currency": currency, "amount": amount, "name": name, "quantity": 1}
                ],
                "payment_method_types": payment_method_types,
                "description": description,
                "reference_number": reference_number,
                "success_url": success_url,
                "cancel_url": cancel_url,
            }
        }
    }
<<<<<<< HEAD
    # gcash/grab_pay/paymaya all require a phone number to complete payment
    # on PayMongo's own hosted page — passing it here just pre-fills that
    # field instead of leaving it blank for the patient to retype.
=======
>>>>>>> feature/payments
    if billing:
        payload["data"]["attributes"]["billing"] = billing
    response = requests.post(
        f"{PAYMONGO_API_BASE}/checkout_sessions",
        json=payload,
        headers=_auth_header(),
        timeout=30,
    )
    response.raise_for_status()
    return response.json()["data"]

def retrieve_checkout_session(session_id):
    response = requests.get(
        f"{PAYMONGO_API_BASE}/checkout_sessions/{session_id}",
        headers=_auth_header(),
        timeout=30,
    )
    response.raise_for_status()
    return response.json()["data"]

def verify_webhook_signature(raw_body, signature_header):
    if not signature_header or not settings.PAYMONGO_WEBHOOK_SECRET:
        return False

    parts = {}
    for piece in signature_header.split(","):
        key, _, value = piece.partition("=")
        parts[key.strip()] = value.strip()

    timestamp = parts.get("t")
    if timestamp is None:
        return False

    signed = f"{timestamp}.{raw_body.decode()}"
    expected = hmac.new(
        settings.PAYMONGO_WEBHOOK_SECRET.encode(),
        signed.encode(),
        hashlib.sha256,
    ).hexdigest()

    provided = parts.get("te") or parts.get("li") or ""
    return hmac.compare_digest(expected, provided)


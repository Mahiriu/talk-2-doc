import base64
import hashlib
import hmac
import requests
from django.conf import settings

PAYMONGO_API_BASE = "https://api.paymongo.com/v1"

def _auth_header():
    token = base64.b64encode(f"{settings.PAYMONGO_SECRET_KEY}:".encode()).decode()
    return {"Authorization": f"Basic {token}", "Content-Type": "application/json"}

def create_checkout_session(*, amount, currency, name, description,
                            reference_number, success_url, cancel_url,
                            billing=None):
    payment_method_types = getattr(
        settings, "PAYMONGO_PAYMENT_METHOD_TYPES", ["qrph"]
    )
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


def create_refund(*, amount, payment_id, reason="requested_by_customer", notes=None):
    """
    Calls PayMongo's POST /v1/refunds endpoint (Option B automated refunds).
    Amount must be an integer in centavos (e.g. 50000 for PHP 500.00).
    """
    payload = {
        "data": {
            "attributes": {
                "amount": int(amount),
                "payment_id": payment_id,
                "reason": reason,
            }
        }
    }
    if notes:
        payload["data"]["attributes"]["notes"] = str(notes)[:250]

    response = requests.post(
        f"{PAYMONGO_API_BASE}/refunds",
        json=payload,
        headers=_auth_header(),
        timeout=30,
    )
    if not response.ok:
        error_msg = f"PayMongo refund request failed (HTTP {response.status_code})"
        try:
            err_json = response.json()
            errors = err_json.get("errors") or []
            if errors and isinstance(errors, list):
                details = [e.get("detail") for e in errors if e.get("detail")]
                if details:
                    error_msg = "; ".join(details)
        except Exception:
            if response.text:
                error_msg = response.text[:200]
        raise requests.HTTPError(error_msg, response=response)

    return response.json().get("data", {})


def retrieve_payment_intent(payment_intent_id):
    response = requests.get(
        f"{PAYMONGO_API_BASE}/payment_intents/{payment_intent_id}",
        headers=_auth_header(),
        timeout=30,
    )
    response.raise_for_status()
    return response.json()["data"]


def get_payment_id_from_payment_intent(payment_intent_id):
    """
    Retrieves the payment intent from PayMongo and extracts the payment_id (pay_...).
    Prefers payments with status == 'paid'.
    """
    if not payment_intent_id:
        return None
    try:
        intent_data = retrieve_payment_intent(payment_intent_id)
    except Exception:
        return None
    payments = intent_data.get("attributes", {}).get("payments") or []
    for p in payments:
        if isinstance(p, dict):
            status = p.get("attributes", {}).get("status")
            if status == "paid":
                pid = p.get("id")
                if pid and str(pid).startswith("pay_"):
                    return str(pid)
    for p in payments:
        if isinstance(p, dict):
            pid = p.get("id")
            if pid and str(pid).startswith("pay_"):
                return str(pid)
    return None


def get_payment_id_from_checkout_session(session_id):
    """
    Retrieves the checkout session from PayMongo and extracts the payment_id (pay_...).
    Prefers payments with status == 'paid'.
    """
    if not session_id:
        return None
    session_data = retrieve_checkout_session(session_id)
    payments = session_data.get("attributes", {}).get("payments") or []
    # 1. Look for payment with status "paid" first
    for p in payments:
        if isinstance(p, dict):
            status = p.get("attributes", {}).get("status")
            if status == "paid":
                pid = p.get("id")
                if pid and str(pid).startswith("pay_"):
                    return str(pid)
    # 2. Check any entry or nested data with a pay_ ID
    for p in payments:
        if isinstance(p, dict):
            pid = p.get("id")
            if pid and str(pid).startswith("pay_"):
                return str(pid)
            data_dict = p.get("data")
            if isinstance(data_dict, dict) and data_dict.get("id", "").startswith("pay_"):
                return str(data_dict["id"])

    # 3. Fallback: check if the session has a payment_intent that contains the payment
    intent = session_data.get("attributes", {}).get("payment_intent")
    if isinstance(intent, dict):
        intent_id = intent.get("id")
        if intent_id and str(intent_id).startswith("pi_"):
            return get_payment_id_from_payment_intent(intent_id)

    return None



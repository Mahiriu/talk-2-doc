import base64
import json
import re
from datetime import date

import requests
from requests import HTTPError
from django.conf import settings

OPENAI_API_BASE = "https://api.openai.com/v1"
LICENSE_OCR_MODEL = "gpt-4o"

LICENSE_OCR_PROMPT = (
    "You read photos of Philippine PRC (Professional Regulation Commission) Professional "
    "Identification Cards. You are given the front and back of one card.\n"
    "Respond EXCLUSIVELY in JSON with these keys:\n"
    "- 'is_prc_id': true if the photos show a PRC Professional ID card, otherwise false.\n"
    "- 'registration_number': the Registration No. (may be labelled 'License No.' or "
    "'License Number'), digits only.\n"
    "- 'registration_date': the Registration Date (may be labelled 'Date Issued' or "
    "'Date Verified') as YYYY-MM-DD.\n"
    "- 'expiry_date': the 'Valid Until' date (may be labelled 'Expiry Date') as YYYY-MM-DD.\n"
    "- 'first_name', 'last_name': exactly as printed on the card. If only one full name "
    "is printed, split it into first and last name.\n"
    "- 'profession': as printed on the card (may be labelled 'Specialization'), "
    "e.g. 'Physician'.\n"
    "Dates may be printed in words (e.g. 'OCTOBER 10, 2026'); convert them to YYYY-MM-DD. "
    "Copy only what is printed. If a value is missing, cut off, blurred or unreadable, "
    "use an empty string. Never guess or invent a value.\n"
    # Talk2Doc's own fictional sample card, for doctors registering without
    # a real PRC ID (e.g. capstone testing). Accepted alongside real cards.
    "A Talk2Doc ID card (titled 'TALK2DOC ID', may say it is fictional information for "
    "testing) also counts as a PRC ID: set 'is_prc_id' to true and read its fields the "
    "same way."
)


def _image_part(image_bytes):
    encoded = base64.b64encode(image_bytes).decode("ascii")
    return {
        "type": "image_url",
        "image_url": {"url": f"data:image/jpeg;base64,{encoded}", "detail": "high"},
    }


def _clean_number(value):
    digits = re.sub(r"\D", "", str(value or ""))
    return digits if 0 < len(digits) <= 7 else ""


def _clean_date(value):
    try:
        return date.fromisoformat(str(value or "").strip()).isoformat()
    except ValueError:
        return ""


def _clean_text(value, max_len=100):
    return str(value or "").strip()[:max_len]


def read_license(front_bytes, back_bytes):
    """Returns the fields read off a PRC ID. Anything that doesn't fit the
    expected format comes back as "" so the doctor types it instead."""
    payload = {
        "model": LICENSE_OCR_MODEL,
        "response_format": {"type": "json_object"},
        "temperature": 0.0,
        "messages": [
            {"role": "system", "content": LICENSE_OCR_PROMPT},
            {"role": "user", "content": [_image_part(front_bytes), _image_part(back_bytes)]},
        ],
    }
    resp = requests.post(
        f"{OPENAI_API_BASE}/chat/completions",
        headers={
            "Authorization": f"Bearer {settings.OPENAI_API_KEY}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=60,
    )
    if not resp.ok:
        raise HTTPError(f"{resp.status_code}: {resp.text}", response=resp)

    try:
        raw = json.loads(resp.json()["choices"][0]["message"]["content"] or "{}")
    except (KeyError, IndexError, TypeError, ValueError):
        raw = {}

    registration_date = _clean_date(raw.get("registration_date"))
    expiry_date = _clean_date(raw.get("expiry_date"))
    if registration_date and expiry_date and expiry_date <= registration_date:
        expiry_date = ""  # ISO strings compare in date order

    return {
        "is_prc_id": raw.get("is_prc_id") is True,
        "registration_number": _clean_number(raw.get("registration_number")),
        "registration_date": registration_date,
        "expiry_date": expiry_date,
        "first_name": _clean_text(raw.get("first_name")),
        "last_name": _clean_text(raw.get("last_name")),
        "profession": _clean_text(raw.get("profession")),
    }

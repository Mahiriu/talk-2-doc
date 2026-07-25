import logging
from datetime import timedelta

import requests
from django.conf import settings
from django.utils import timezone

from .models import TelehealthRoom

logger = logging.getLogger(__name__)

DAILY_API_BASE = "https://api.daily.co/v1"
# Safety-net TTL on the Daily room itself, independent of the meeting
# tokens handed to each participant: if end_meet's cleanup call ever fails
# to reach Daily, the room self-destructs on their side instead of lingering
# (and burning free-tier minutes) forever.
ROOM_TTL_HOURS = 6
MEETING_TOKEN_TTL_HOURS = 6


def _headers():
    return {
        "Authorization": f"Bearer {settings.DAILY_API_KEY}",
        "Content-Type": "application/json",
    }


def _get_remote_room(room_name):
    resp = requests.get(f"{DAILY_API_BASE}/rooms/{room_name}", headers=_headers(), timeout=10)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    return resp.json()


def _create_remote_room(room_name):
    exp = int((timezone.now() + timedelta(hours=ROOM_TTL_HOURS)).timestamp())
    payload = {
        "name": room_name,
        "privacy": "private",
        "properties": {
            "exp": exp,
            "eject_at_room_exp": True,
            "enable_chat": False,
        },
    }
    resp = requests.post(f"{DAILY_API_BASE}/rooms", headers=_headers(), json=payload, timeout=10)
    resp.raise_for_status()
    return resp.json()


def _delete_remote_room(room_name):
    resp = requests.delete(f"{DAILY_API_BASE}/rooms/{room_name}", headers=_headers(), timeout=10)
    if resp.status_code not in (200, 404):
        resp.raise_for_status()


def create_meeting_token(room_name, user_name, is_owner):
    exp = int((timezone.now() + timedelta(hours=MEETING_TOKEN_TTL_HOURS)).timestamp())
    payload = {
        "properties": {
            "room_name": room_name,
            "user_name": user_name,
            "is_owner": is_owner,
            "exp": exp,
        }
    }
    resp = requests.post(f"{DAILY_API_BASE}/meeting-tokens", headers=_headers(), json=payload, timeout=10)
    resp.raise_for_status()
    return resp.json()["token"]


def get_or_create_room_for_appointment(appointment):
    """Idempotent: whichever participant calls /token first creates the
    Daily room, the other reuses it via the same TelehealthRoom row."""
    room, _created = TelehealthRoom.objects.get_or_create(
        appointment=appointment,
        defaults={"room_name": f"t2d-appt-{appointment.id}"},
    )

    if room.room_url:
        return room

    remote = _get_remote_room(room.room_name) or _create_remote_room(room.room_name)
    room.room_url = remote["url"]
    room.save(update_fields=["room_url"])
    return room


def delete_room_for_appointment(appointment):
    room = TelehealthRoom.objects.filter(appointment=appointment).first()
    if room is None:
        return
    try:
        _delete_remote_room(room.room_name)
    except requests.RequestException:
        # Don't let a Daily API hiccup block the appointment's own status
        # transition (end_meet/cancel) — the room's own exp is the fallback.
        logger.warning("Failed to delete Daily room %s for appointment %s", room.room_name, appointment.id)
    room.delete()

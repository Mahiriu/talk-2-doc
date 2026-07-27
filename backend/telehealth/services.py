import time

import jwt
from django.conf import settings

from .models import TelehealthRoom

# How long a joined participant's session token stays valid. Generous enough
# to cover a doctor starting late plus the full appointment, short enough
# that a leaked token doesn't stay usable indefinitely.
SESSION_TOKEN_TTL_SECONDS = 6 * 60 * 60

ROLE_HOST = 1
ROLE_PARTICIPANT = 0


def create_session_token(session_name, user_identity, is_owner):
    """Signs a Zoom Video SDK session JWT. Unlike Daily's API-key model, Zoom
    Video SDK needs no server-to-server call to "create" anything — the
    signature itself (app_key + tpc + role_type, HS256-signed with the SDK
    secret) is what the client SDK checks when joining, and the session comes
    into existence the moment the first signed participant joins it."""
    if not settings.ZOOM_VIDEO_SDK_KEY or not settings.ZOOM_VIDEO_SDK_SECRET:
        raise RuntimeError("Zoom Video SDK credentials are not configured")
    now = int(time.time())
    payload = {
        "app_key": settings.ZOOM_VIDEO_SDK_KEY,
        "tpc": session_name,
        "role_type": ROLE_HOST if is_owner else ROLE_PARTICIPANT,
        "user_identity": user_identity,
        "version": 1,
        "iat": now,
        "exp": now + SESSION_TOKEN_TTL_SECONDS,
    }
    return jwt.encode(payload, settings.ZOOM_VIDEO_SDK_SECRET, algorithm="HS256")


def get_or_create_room_for_appointment(appointment):
    """Idempotent: whichever participant calls /token first creates the
    TelehealthRoom row that pins down this appointment's session name; the
    other side reuses the same row so both tokens carry the same `tpc` and
    land in the same Zoom session."""
    room, _created = TelehealthRoom.objects.get_or_create(
        appointment=appointment,
        defaults={"room_name": f"t2d-appt-{appointment.id}"},
    )
    return room


def delete_room_for_appointment(appointment):
    """Zoom Video SDK has no persistent room to tear down remotely — the
    session simply ends once every participant leaves — so this only clears
    our own record, ensuring a reopened appointment gets a fresh room row."""
    TelehealthRoom.objects.filter(appointment=appointment).delete()

import logging
from datetime import timedelta

from django.conf import settings
from livekit import api

from .models import TelehealthRoom

logger = logging.getLogger(__name__)

# How long a joined participant's access token stays valid. Generous enough
# to cover a doctor starting late plus the full appointment, short enough
# that a leaked token doesn't stay usable indefinitely.
SESSION_TOKEN_TTL = timedelta(hours=6)


def create_room_token(room_name, identity, is_owner, display_name=None):
    """Signs a LiveKit access token. Like Zoom's Video SDK before it, this
    needs no server-to-server call to "create" anything first — the room
    comes into existence the moment the first token-holder connects, and
    LiveKit tears it down automatically once every participant has left.
    That means signing never depends on LiveKit's servers being reachable;
    only the actual join (done client-side, later) does.

    `identity` must be unique to the person: LiveKit disconnects a participant
    when someone else connects to the room with the same identity."""
    if not settings.LIVEKIT_URL or not settings.LIVEKIT_API_KEY or not settings.LIVEKIT_API_SECRET:
        raise RuntimeError("LiveKit credentials are not configured")

    grants = api.VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=True,
        can_subscribe=True,
        can_publish_data=True,
        room_admin=is_owner,
    )
    try:
        return (
            api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
            .with_identity(identity)
            .with_name(display_name or identity)
            .with_grants(grants)
            .with_ttl(SESSION_TOKEN_TTL)
            .to_jwt()
        )
    except Exception:
        # Signing is local (no network call), so this only fires on a
        # malformed identity/room name or a corrupted secret — not on
        # connectivity issues. Surfaced as the same 503 a real LiveKit
        # outage would produce, since the caller can't tell the difference
        # and shouldn't need to.
        logger.exception("Failed to sign LiveKit access token for room %s", room_name)
        raise RuntimeError("Failed to sign LiveKit access token")


def get_or_create_room_for_appointment(appointment):
    """Idempotent: whichever participant calls /token first creates the
    TelehealthRoom row that pins down this appointment's LiveKit room name;
    the other side reuses the same row so both tokens carry the same `room`
    and land in the same session."""
    room, _created = TelehealthRoom.objects.get_or_create(
        appointment=appointment,
        defaults={"room_name": f"t2d-appt-{appointment.id}"},
    )
    return room


def delete_room_for_appointment(appointment):
    """LiveKit has no persistent room to tear down remotely — it closes on
    its own once every participant disconnects — so this only clears our
    own record, ensuring a reopened appointment gets a fresh room row."""
    TelehealthRoom.objects.filter(appointment=appointment).delete()


def delete_scribe_for_appointment(appointment):
    """Clears any existing AI Scribe transcript and notes for the appointment
    so a new consultation session starts with a clean slate."""
    from .models import ScribeTranscript
    from .scribe_jobs import delete_parts
    delete_parts(appointment)  # any stored call audio, too
    ScribeTranscript.objects.filter(appointment=appointment).delete()


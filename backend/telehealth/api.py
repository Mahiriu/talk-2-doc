import re

import requests
from django.conf import settings
from django.utils import timezone
from ninja import File, Form, Router
from ninja.errors import HttpError
from ninja.files import UploadedFile
from core.auth import JWTAuth

from appointments.models import Appointment
from . import scribe_jobs
from .models import ScribeAudioPart, ScribeTranscript
from .openai_client import synthesize_notes
from .schemas import RoomTokenOutSchema, ScribePartOutSchema, ScribeTranscriptOutSchema
from .services import create_room_token, get_or_create_room_for_appointment

"""
API Endpoints

POST   /appointments/{id}/token             - get a LiveKit access token to join this appointment's call
POST   /connection-test/token               - get a LiveKit access token for the caller's own pre-call test room
POST   /appointments/{id}/scribe/transcript  - doctor uploads the recorded call audio, gets it transcribed
POST   /appointments/{id}/scribe/notes       - doctor generates a clinical note draft from the stored transcript
GET    /appointments/{id}/scribe             - doctor fetches the stored transcript/notes for this appointment

"""

router = Router(auth=JWTAuth())


@router.post("/appointments/{id}/token", response=RoomTokenOutSchema)
def get_call_token(request, id: int):
    if request.user.role == "doctor":
        appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
        is_doctor = True
        user = appointment.doctor.user if appointment else None
    elif request.user.role == "patient":
        appointment = Appointment.objects.filter(id=id, patient__user=request.user).first()
        is_doctor = False
        user = appointment.patient.user if appointment else None
    else:
        raise HttpError(403, "Only doctors and patients can join a call")

    if appointment is None:
        raise HttpError(404, "Appointment not found")

    if appointment.status != Appointment.Status.IN_PROGRESS:
        raise HttpError(400, "This meeting is not currently in progress")

    room = get_or_create_room_for_appointment(appointment)
    user_name = f"{user.first_name} {user.last_name}".strip() or user.email
    # The account id, not the name: a doctor and a patient who share a name
    # would otherwise keep disconnecting each other from the room.
    identity = f"user-{user.id}"
    try:
        token = create_room_token(room.room_name, identity, is_doctor, display_name=user_name)
    except RuntimeError:
        raise HttpError(503, "Video calling is temporarily unavailable")

    return {
        "livekit_url": settings.LIVEKIT_URL,
        "room_name": room.room_name,
        "token": token,
        "identity": identity,
        "is_owner": is_doctor,
    }


@router.post("/connection-test/token", response=RoomTokenOutSchema)
def get_connection_test_token(request):
    # Backs the waiting room's "test camera, mic & connection" check. Each
    # user gets a throwaway room of their own, so the test exercises the same
    # path to LiveKit as a real call without touching any appointment's room
    # (or needing the meet to have started).
    if request.user.role not in ("doctor", "patient"):
        raise HttpError(403, "Only doctors and patients can test a call connection")

    room_name = f"t2d-conntest-{request.user.id}"
    identity = f"conntest-{request.user.id}"
    try:
        token = create_room_token(room_name, identity, False)
    except RuntimeError:
        raise HttpError(503, "Video calling is temporarily unavailable")

    return {
        "livekit_url": settings.LIVEKIT_URL,
        "room_name": room_name,
        "token": token,
        "identity": identity,
        "is_owner": False,
    }


def _get_doctor_appointment(request, id, require_scribe_consent=True):
    if request.user.role != "doctor":
        raise HttpError(403, "Only the doctor can use AI Scribe for this appointment")
    appointment = Appointment.objects.filter(id=id, doctor__user=request.user).first()
    if appointment is None:
        raise HttpError(404, "Appointment not found")
    if require_scribe_consent and appointment.ai_scribe_consent != Appointment.ScribeConsent.ACCEPTED:
        raise HttpError(403, "Patient has not granted consent for AI Scribe recording.")
    return appointment


# Call audio arrives in ~10-minute segments during the call; at 48 kbps one is
# ~4 MB. OpenAI rejects files over 25 MB, and 24 segments is a 4-hour call.
SCRIBE_MAX_PARTS = 24
SCRIBE_MAX_PART_BYTES = 24 * 1024 * 1024
_SESSION_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")


def _check_scribe_window(appointment):
    if appointment.status not in (Appointment.Status.IN_PROGRESS, Appointment.Status.COMPLETED):
        raise HttpError(400, "AI Scribe is only available during or after the meet")


def _save_part(appointment, session, index, file):
    if not _SESSION_RE.match(session or ""):
        raise HttpError(400, "Invalid recording session")
    if index < 0 or index >= SCRIBE_MAX_PARTS:
        raise HttpError(400, "The recording is longer than AI Scribe can take (4 hours).")
    if not file.size:
        raise HttpError(400, "That part of the recording was empty")
    if file.size > SCRIBE_MAX_PART_BYTES:
        raise HttpError(413, "That part of the recording is too large")
    existing = ScribeAudioPart.objects.filter(appointment=appointment, session=session, index=index).first()
    if existing is None and ScribeAudioPart.objects.filter(appointment=appointment).count() >= SCRIBE_MAX_PARTS:
        raise HttpError(400, "The recording is longer than AI Scribe can take (4 hours).")
    if existing:  # a retried upload replaces the earlier copy
        existing.audio.delete(save=False)
        existing.delete()
    return ScribeAudioPart.objects.create(
        appointment=appointment, session=session, index=index, audio=file,
        content_type=(file.content_type or "")[:100], size=file.size,
    )


def _start_processing(appointment):
    parts = scribe_jobs.ordered_parts(appointment)
    if not parts:
        raise HttpError(400, "No call audio was received for AI Scribe")
    transcript, _ = ScribeTranscript.objects.get_or_create(appointment=appointment)
    scribe_jobs.mark_stale(transcript)
    if transcript.status == ScribeTranscript.Status.PROCESSING and transcript.processing_started_at:
        return transcript  # already running: just report progress
    transcript.status = ScribeTranscript.Status.PROCESSING
    transcript.error_message = ""
    transcript.notes_text = ""
    transcript.parts_total = len(parts)
    transcript.parts_done = sum(1 for p in parts if p.transcribed)
    transcript.processing_started_at = timezone.now()
    transcript.save()
    scribe_jobs.start(transcript)
    transcript.refresh_from_db()
    return transcript


@router.post("/appointments/{id}/scribe/parts", response=ScribePartOutSchema)
def upload_scribe_part(request, id: int, session: Form[str], index: Form[int], file: UploadedFile = File(...)):
    """One ~10-minute segment of the call audio, uploaded while the call is
    still going. `session` identifies one recording run in the browser."""
    appointment = _get_doctor_appointment(request, id)
    _check_scribe_window(appointment)
    _save_part(appointment, session, index, file)
    return {"index": index, "parts_received": ScribeAudioPart.objects.filter(appointment=appointment).count()}


@router.post("/appointments/{id}/scribe/process", response=ScribeTranscriptOutSchema)
def process_scribe_audio(request, id: int):
    """Starts (or, after a failure, retries) transcription and note drafting
    in the background. Returns at once with status "processing"; poll
    GET /scribe for progress and the result."""
    appointment = _get_doctor_appointment(request, id)
    _check_scribe_window(appointment)
    return _start_processing(appointment)


@router.post("/appointments/{id}/scribe/transcript", response=ScribeTranscriptOutSchema)
def upload_scribe_audio(request, id: int, file: UploadedFile = File(...)):
    """Older single-file upload: the whole call as one recording. Stored as
    a one-segment session and processed the same way (in the background)."""
    appointment = _get_doctor_appointment(request, id)
    _check_scribe_window(appointment)
    scribe_jobs.delete_parts(appointment)
    _save_part(appointment, "single-upload", 0, file)
    return _start_processing(appointment)


@router.post("/appointments/{id}/scribe/notes", response=ScribeTranscriptOutSchema)
def generate_scribe_notes(request, id: int):
    appointment = _get_doctor_appointment(request, id)

    transcript = ScribeTranscript.objects.filter(appointment=appointment).first()
    if transcript is None or not transcript.transcript_text:
        raise HttpError(400, "No transcript available yet — upload the call audio first")

    try:
        # Inside a web request, so bounded below gunicorn's 120 s limit.
        transcript.notes_text = synthesize_notes(transcript.transcript_text, timeout=(10, 100))
    except requests.RequestException as exc:
        raise HttpError(502, scribe_jobs.friendly_error(exc))
    transcript.save(update_fields=["notes_text", "updated_at"])
    return transcript


@router.get("/appointments/{id}/scribe", response=ScribeTranscriptOutSchema)
def get_scribe_transcript(request, id: int):
    appointment = _get_doctor_appointment(request, id)

    transcript = ScribeTranscript.objects.filter(appointment=appointment).first()
    if transcript is None:
        raise HttpError(404, "No AI Scribe transcript for this appointment yet")
    return scribe_jobs.mark_stale(transcript)

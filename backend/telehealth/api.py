import requests
from django.conf import settings
from ninja import File, Router
from ninja.errors import HttpError
from ninja.files import UploadedFile
from ninja_jwt.authentication import JWTAuth

from appointments.models import Appointment
from .models import ScribeTranscript
from .openai_client import synthesize_notes, transcribe_audio
from .schemas import RoomTokenOutSchema, ScribeTranscriptOutSchema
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
    try:
        token = create_room_token(room.room_name, user_name, is_doctor)
    except RuntimeError:
        raise HttpError(503, "Video calling is temporarily unavailable")

    return {
        "livekit_url": settings.LIVEKIT_URL,
        "room_name": room.room_name,
        "token": token,
        "identity": user_name,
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


@router.post("/appointments/{id}/scribe/transcript", response=ScribeTranscriptOutSchema)
def upload_scribe_audio(request, id: int, file: UploadedFile = File(...)):
    appointment = _get_doctor_appointment(request, id)

    if appointment.status not in (Appointment.Status.IN_PROGRESS, Appointment.Status.COMPLETED):
        raise HttpError(400, "AI Scribe is only available during or after the meet")

    try:
        transcript_text = transcribe_audio(file.read(), file.name, file.content_type)
    except requests.RequestException as exc:
        raise HttpError(502, f"Transcription failed: {exc}")
    transcript, _created = ScribeTranscript.objects.update_or_create(
        appointment=appointment,
        defaults={"transcript_text": transcript_text, "notes_text": ""},
    )
    return transcript


@router.post("/appointments/{id}/scribe/notes", response=ScribeTranscriptOutSchema)
def generate_scribe_notes(request, id: int):
    appointment = _get_doctor_appointment(request, id)

    transcript = ScribeTranscript.objects.filter(appointment=appointment).first()
    if transcript is None or not transcript.transcript_text:
        raise HttpError(400, "No transcript available yet — upload the call audio first")

    try:
        transcript.notes_text = synthesize_notes(transcript.transcript_text)
    except requests.RequestException as exc:
        raise HttpError(502, f"Note generation failed: {exc}")
    transcript.save(update_fields=["notes_text", "updated_at"])
    return transcript


@router.get("/appointments/{id}/scribe", response=ScribeTranscriptOutSchema)
def get_scribe_transcript(request, id: int):
    appointment = _get_doctor_appointment(request, id)

    transcript = ScribeTranscript.objects.filter(appointment=appointment).first()
    if transcript is None:
        raise HttpError(404, "No AI Scribe transcript for this appointment yet")
    return transcript

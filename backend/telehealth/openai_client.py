import requests
from django.conf import settings

OPENAI_API_BASE = "https://api.openai.com/v1"
TRANSCRIPTION_MODEL = "gpt-4o-transcribe-diarize"
NOTES_MODEL = "gpt-4o"

NOTES_SYSTEM_PROMPT = (
    "You are an assistant that turns a doctor-patient consultation transcript "
    "into a short clinical note draft for the doctor to review before saving "
    "to the patient's record. Structure it as:\n\n"
    "Patient reported:\n- bullet point per symptom/concern the patient raised\n\n"
    "Doctor's remarks:\n- bullet point per observation, diagnosis, or instruction the doctor gave\n\n"
    "Only include a section if the transcript actually has content for it. "
    "Be concise and factual — do not invent details that aren't in the transcript."
)


def _auth_headers():
    return {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}


def transcribe_audio(file_bytes, filename, content_type):
    files = {"file": (filename, file_bytes, content_type or "application/octet-stream")}
    # gpt-4o-transcribe-diarize requires chunking_strategy (rejects the
    # request without it) and only labels speakers when response_format is
    # diarized_json — it returns a "segments" array instead of a top-level
    # "text" field.
    data = {
        "model": TRANSCRIPTION_MODEL,
        "response_format": "diarized_json",
        "chunking_strategy": "auto",
    }
    resp = requests.post(
        f"{OPENAI_API_BASE}/audio/transcriptions",
        headers=_auth_headers(),
        files=files,
        data=data,
        timeout=120,
    )
    if not resp.ok:
        raise requests.HTTPError(f"{resp.status_code}: {resp.text}", response=resp)
    segments = resp.json()["segments"]
    return "\n".join(f"{segment['speaker']}: {segment['text']}" for segment in segments)


def synthesize_notes(transcript_text):
    payload = {
        "model": NOTES_MODEL,
        "messages": [
            {"role": "system", "content": NOTES_SYSTEM_PROMPT},
            {"role": "user", "content": transcript_text},
        ],
    }
    resp = requests.post(
        f"{OPENAI_API_BASE}/chat/completions",
        headers={**_auth_headers(), "Content-Type": "application/json"},
        json=payload,
        timeout=60,
    )
    if not resp.ok:
        raise requests.HTTPError(f"{resp.status_code}: {resp.text}", response=resp)
    return resp.json()["choices"][0]["message"]["content"]

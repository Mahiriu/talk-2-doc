import requests
from django.conf import settings

OPENAI_API_BASE = "https://api.openai.com/v1"
TRANSCRIPTION_MODEL = "gpt-4o-transcribe-diarize"
NOTES_MODEL = "gpt-4o"

VERBATIM_RESTORATION_PROMPT = (
    "You are an expert linguist specializing in Philippine languages and dialects, "
    "particularly Kapampangan, Tagalog/Filipino, and Philippine English.\n\n"
    "The input transcript was produced by an audio speech-to-text model that lacks native "
    "Kapampangan tokens and substituted Kapampangan words with phonetic Tagalog or English sound-alikes "
    "(e.g., 'bundok' instead of 'buntuk', 'madilim' instead of 'marimla', 'akin' instead of 'akem').\n\n"
    "TASK:\n"
    "Restore the transcript to the TRUE ORIGINAL SPOKEN WORDS verbatim:\n"
    "- If the speaker spoke Kapampangan, write in authentic Kapampangan.\n"
    "- If the speaker spoke Tagalog, keep it in Tagalog.\n"
    "- If the speaker spoke English, keep it in English.\n"
    "- If the speaker mixed languages (Taglish or Kapampangan code-switching), keep the exact words.\n"
    "DO NOT translate into English. Output only the restored, verbatim transcript."
)

NOTES_SYSTEM_PROMPT = (
    "You are a clinical documentation assistant for a telemedicine service in the Philippines. "
    "The transcript may contain English, Tagalog/Filipino, Kapampangan, or code-switched mixtures.\n"
    "Speaker 0/A (or the person giving instructions) is the Doctor. Speaker 1/B (or the person reporting symptoms) is the Patient.\n\n"
    "Understand Kapampangan and Tagalog medical terms accurately (e.g., Kapampangan 'buntuk' = head, "
    "'marimla' = chills/cold, 'akem' = throat/tonsils, 'lalagnat' = fever, 'salu' = chest).\n\n"
    "Synthesize the consultation into a standard SOAP note.\n"
    "Respond EXCLUSIVELY in JSON format with the following keys:\n"
    "- 'chief_complaint': A brief statement of the main symptom/reason for visit.\n"
    "- 'diagnosis': The doctor's assessment/diagnosis.\n"
    "- 'allergies': Any allergies mentioned, or empty string.\n"
    "- 'notes': The full narrative SOAP note containing Subjective (HPI, meds, allergies), Objective (vitals, physical observations), Assessment, and Plan.\n\n"
    "Only include information present in the transcript. Be concise, factual, and do not invent details."
)

def _auth_headers():
    return {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}


def transcribe_audio(file_bytes, filename, content_type):
    files = {"file": (filename, file_bytes, content_type or "application/octet-stream")}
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
    raw_transcript = "\n".join(f"{segment['speaker']}: {segment['text']}" for segment in segments)

    # ACTION 1: Dialect-Aware Verbatim Restoration Step
    restoration_payload = {
        "model": NOTES_MODEL,
        "messages": [
            {"role": "system", "content": VERBATIM_RESTORATION_PROMPT},
            {"role": "user", "content": raw_transcript},
        ],
        "temperature": 0.0,
    }
    restoration_resp = requests.post(
        f"{OPENAI_API_BASE}/chat/completions",
        headers={**_auth_headers(), "Content-Type": "application/json"},
        json=restoration_payload,
        timeout=60,
    )
    if not restoration_resp.ok:
        raise requests.HTTPError(f"{restoration_resp.status_code}: {restoration_resp.text}", response=restoration_resp)
    
    restored_transcript = restoration_resp.json()["choices"][0]["message"]["content"]
    return restored_transcript


def synthesize_notes(transcript_text):
    payload = {
        "model": NOTES_MODEL,
        "response_format": { "type": "json_object" },
        "messages": [
            {"role": "system", "content": NOTES_SYSTEM_PROMPT},
            {"role": "user", "content": transcript_text},
        ],
        "temperature": 0.0,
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

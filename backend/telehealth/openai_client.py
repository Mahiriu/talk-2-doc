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
    "The transcript may contain English, Tagalog/Filipino, Kapampangan, or code-switched mixtures.\n\n"
    "Understand Kapampangan and Tagalog medical terms accurately (e.g., Kapampangan 'buntuk' = head, "
    "'marimla' = chills/cold, 'akem' = throat/tonsils, 'lalagnat' = fever, 'salu' = chest).\n\n"
    "Synthesize the consultation into a concise clinical note draft in professional medical English:\n\n"
    "Patient reported:\n- bullet point per symptom/concern the patient raised\n\n"
    "Doctor's remarks:\n- bullet point per observation, diagnosis, or instruction the doctor gave\n\n"
    "Only include a section if the transcript actually has content for it. "
    "Be concise, factual, and do not invent details."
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
    # ACTION 2: Update payload to pass temperature 0.0 and use updated NOTES_SYSTEM_PROMPT
    payload = {
        "model": NOTES_MODEL,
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

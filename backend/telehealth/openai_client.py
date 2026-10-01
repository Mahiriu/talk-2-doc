import requests
from django.conf import settings

OPENAI_API_BASE = "https://api.openai.com/v1"
TRANSCRIPTION_MODEL = "gpt-4o-transcribe-diarize"
NOTES_MODEL = "gpt-4o"

VERBATIM_RESTORATION_PROMPT = (
    "You are an expert Philippine linguist and lexicographer specializing in Central Luzon languages, "
    "particularly authentic Kapampangan (Amanung Sisuan), Tagalog/Filipino, and Philippine English.\n\n"
    "CONTEXT & PROBLEM:\n"
    "The input transcript comes from a speech-to-text diarization engine that lacks native Kapampangan acoustic "
    "tokens. The engine frequently commits severe phonetic confusion errors by substituting Kapampangan words "
    "with Tagalog or English near-homophones (sound-alikes) and misspellings, creating confusing or incorrect clinical details.\n\n"
    "ORTHOGRAPHIC & LEXICAL RESTORATION RULES:\n"
    "1. When the speaker speaks Kapampangan, write in AUTHENTIC KAPAMPANGAN with accurate orthography:\n"
    "   - Head / Headache: restore to 'buntuk' / 'sakit buntuk' (NEVER Tagalog 'bundok', 'buntoc', or 'buntot').\n"
    "   - Chills / Cold / Shivering: restore to 'marimla' / 'karimlan' (NEVER Tagalog 'madilim' or English 'dim').\n"
    "   - Throat / Tonsils / Sore throat: restore to 'akem' / 'mangakem' / 'panga-akem' (NEVER Tagalog 'akin' or 'angkin').\n"
    "   - Chest / Chest pain: restore to 'salu' / 'sakit salu' (NEVER 'salo').\n"
    "   - Stomach / Abdomen: restore to 'atyan' / 'sakit atyan' (NEVER Tagalog 'tiyan' or 'tiyanan').\n"
    "   - Mouth: restore to 'asbuk' (NEVER Tagalog 'usok' or 'subok').\n"
    "   - Fever / High temperature: restore to 'palyus' / 'mapali' / 'lalagnat' (NEVER Tagalog 'palusot' or 'palos').\n"
    "   - Ailment / Symptoms / Sickness: restore to 'panamdaman' / 'panamdam' (NEVER Tagalog 'pakiramdam').\n"
    "   - Dizziness / Vertigo: restore to 'liliyo' / 'mangaliyo' (NEVER Tagalog 'lito').\n"
    "   - Diarrhea / Loose bowel: restore to 'bulus' / 'panikwa' / 'pambawas'.\n"
    "   - Nausea / Vomiting: restore to 'suka' / 'magsuka' / 'makaligalig'.\n"
    "   - Medicine / Treatment: restore to 'panulu' / 'makapanulu' (NEVER 'panalo' or 'sulo').\n"
    "   - Negative / Affirmative: restore 'ali' / 'e' (NOT Tagalog 'hindi'), 'wa' / 'wa pu' / 'opo' (NOT Tagalog 'oo'), 'ala' / 'alang' (NOT 'wala' / 'walang').\n"
    "   - Interrogatives: restore 'nanu' (NOT 'ano'), 'ninu' (NOT 'sino'), 'nukarin' / 'nokarin' (NOT 'saan'), 'kapilan' (NOT 'kailan'), 'makananu' (NOT 'paano'), 'ot' / 'bakit' (NOT 'bakit').\n"
    "   - Pronouns & Deictics: restore 'aku' (NOT 'ako'), 'ika' / 'ikayu' (NOT 'ikaw' / 'kayo'), 'ya' / 'ila' (NOT 'siya' / 'sila'), 'kanaku' / 'keka' / 'kekami' / 'kekayu' (NOT 'sa akin' / 'sa iyo'), 'ini' (NOT 'ito'), 'ita' (NOT 'iyan'), 'keti' (NOT 'dito'), 'karin' (NOT 'doon').\n"
    "   - Common verbs: 'minum' (drink), 'mangan' (eat), 'magkeraklan' (mostly), 'mipainawa' (rest), 'bisa' / 'buri' (want/like).\n"
    "2. DO NOT translate into English or Tagalog. Keep whatever language was spoken originally.\n"
    "3. SPEAKER LABELS: Always label the consulting clinician as 'Physician' and the patient as 'Patient'. "
    "NEVER use 'A', 'B', 'Speaker A', 'Speaker B', 'Speaker 0', or 'Speaker 1'. Format every line as 'Physician: [words]' or 'Patient: [words]'.\n\n"
    "Output ONLY the restored transcript text."
)

NOTES_SYSTEM_PROMPT = (
    "You are a clinical documentation assistant for a telemedicine service in the Philippines. "
    "The transcript may contain English, Tagalog/Filipino, Kapampangan, or code-switched mixtures.\n"
    "The doctor is 'Physician'. The client is 'Patient'. NEVER use letters 'A' and 'B', 'Speaker A', or 'Speaker B'. "
    "Always refer to them exclusively as 'Physician' and 'Patient' in all subjective narratives, dialog excerpts, and notes.\n\n"
    "Accurately interpret Kapampangan clinical terminology:\n"
    "- 'buntuk' = head (headache = cephalalgia / tension headache)\n"
    "- 'marimla' / 'karimlan' = cold / feverish chills / rigors\n"
    "- 'akem' = tonsillitis / pharyngitis / sore throat\n"
    "- 'salu' = chest (chest pain / discomfort)\n"
    "- 'atyan' = abdomen / stomach pain\n"
    "- 'palyus' / 'mapali' = pyrexia / fever\n"
    "- 'panamdaman' = symptom / clinical condition\n"
    "- 'liliyo' = lightheadedness / vertigo / dizziness\n"
    "- 'bulus' / 'panikwa' = acute gastroenteritis / diarrhea\n"
    "- 'panulu' = medication / prescribed drugs\n\n"
    "Synthesize the consultation into a standard SOAP note.\n"
    "Respond EXCLUSIVELY in JSON format with the following keys:\n"
    "- 'chief_complaint': A brief statement of the main symptom/reason for visit.\n"
    "- 'diagnosis': The doctor's assessment/diagnosis.\n"
    "- 'allergies': Any allergies mentioned, or empty string.\n"
    "- 'notes': The full narrative SOAP note containing Subjective (HPI, meds, allergies), Objective (vitals, observations), Assessment, and Plan. Always use 'Physician' and 'Patient', never 'A' or 'B'.\n\n"
    "Only include information present in the transcript. Be concise, factual, and do not invent details."
)

def _auth_headers():
    return {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}


def _normalize_speaker(speaker_str, default_role="Physician"):
    s = str(speaker_str).strip().lower()
    if s in ("0", "speaker_0", "speaker 0", "a", "speaker a", "speaker_a", "doctor"):
        return "Physician"
    if s in ("1", "speaker_1", "speaker 1", "b", "speaker b", "speaker_b", "patient"):
        return "Patient"
    if "a" in s and "b" not in s:
        return "Physician"
    if "b" in s:
        return "Patient"
    return default_role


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
    segments = resp.json().get("segments", [])

    # Map raw diarization speaker tags (A/0 -> Physician, B/1 -> Patient)
    normalized_lines = []
    seen_speakers = []
    for segment in segments:
        raw_speaker = segment.get("speaker", "0")
        if raw_speaker not in seen_speakers:
            seen_speakers.append(raw_speaker)
        role = "Physician" if seen_speakers.index(raw_speaker) == 0 else "Patient"
        normalized_lines.append(f"{role}: {segment.get('text', '')}")

    raw_transcript = "\n".join(normalized_lines)

    # Dialect-Aware Verbatim Restoration Step (Kapampangan + Tagalog + English)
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

    # Enforce swapping of any remaining speaker markers to Physician / Patient
    restored_transcript = (
        restored_transcript
        .replace("Speaker A:", "Physician:")
        .replace("Speaker B:", "Patient:")
        .replace("speaker_0:", "Physician:")
        .replace("speaker_1:", "Patient:")
        .replace("Speaker 0:", "Physician:")
        .replace("Speaker 1:", "Patient:")
    )
    return restored_transcript


def synthesize_notes(transcript_text):
    # Ensure speaker labels are cleanly Physician and Patient
    sanitized_transcript = (
        transcript_text
        .replace("Speaker A:", "Physician:")
        .replace("Speaker B:", "Patient:")
        .replace("speaker_0:", "Physician:")
        .replace("speaker_1:", "Patient:")
        .replace("Speaker 0:", "Physician:")
        .replace("Speaker 1:", "Patient:")
        .replace("A:", "Physician:")
        .replace("B:", "Patient:")
    )

    payload = {
        "model": NOTES_MODEL,
        "response_format": { "type": "json_object" },
        "messages": [
            {"role": "system", "content": NOTES_SYSTEM_PROMPT},
            {"role": "user", "content": sanitized_transcript},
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
    raw_content = resp.json()["choices"][0]["message"]["content"]

    # Post-process replacement of A and B to Physician and Patient in synthesized notes
    cleaned_content = (
        raw_content
        .replace("Speaker A", "Physician")
        .replace("Speaker B", "Patient")
        .replace("Speaker 0", "Physician")
        .replace("Speaker 1", "Patient")
        .replace("speaker_0", "Physician")
        .replace("speaker_1", "Patient")
        .replace("A:", "Physician:")
        .replace("B:", "Patient:")
    )
    return cleaned_content

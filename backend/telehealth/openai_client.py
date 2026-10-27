import re
import requests
from django.conf import settings

OPENAI_API_BASE = "https://api.openai.com/v1"
TRANSCRIPTION_MODEL = "gpt-4o-transcribe-diarize"
NOTES_MODEL = "gpt-4o"

KAPAMPANGAN_WHISPER_PROMPT = (
    "Kapampangan medical consultation (Amanung Sisuan): masakit buntuk, marimla, karimlan, "
    "akem, mangakem, panga-akem, salu, atyan, asbuk, palyus, mapali, panamdaman, "
    "liliyo, mangaliyo, bulus, panikwa, panulu, makapanulu, minum panulu, ali, wa pu, "
    "ala, nanu, nanung, nokarin, kapilan pa, makananu, ot, keka, kanaku, kekami, kekayu, "
    "keti, karin, mipainawa, pasyente, doktor, kuku, plema, masalese, napun bengi, potang abak."
)

VERBATIM_RESTORATION_PROMPT = (
    "You are an expert Philippine linguist and clinical lexicographer specializing in Central Luzon languages, "
    "particularly authentic Kapampangan (Amanung Sisuan), Tagalog/Filipino, and Philippine English.\n\n"
    "CONTEXT & PROBLEM:\n"
    "The input transcript comes from a speech-to-text diarization engine that lacks native Kapampangan acoustic "
    "tokens. The engine frequently commits severe phonetic confusion errors by substituting Kapampangan words "
    "with Tagalog or English near-homophones (sound-alikes) and wrong spellings, creating confusing or incorrect clinical details.\n\n"
    "ORTHOGRAPHIC & LEXICAL RESTORATION RULES:\n"
    "1. When the speaker speaks Kapampangan, write in AUTHENTIC, ACCURATELY SPELLED KAPAMPANGAN:\n"
    "   - Head / Headache: restore to 'buntuk' / 'sakit buntuk' (NEVER Tagalog 'bundok', 'buntoc', 'buntot', or 'bunduk').\n"
    "   - Chills / Cold / Shivering: restore to 'marimla' / 'karimlan' (NEVER 'marimpla', 'madimla', Tagalog 'madilim' or English 'dim').\n"
    "   - Throat / Tonsils / Sore throat: restore to 'akem' / 'mangakem' / 'panga-akem' (NEVER 'akim', 'akip', Tagalog 'akin' or 'angkin').\n"
    "   - Chest / Chest pain: restore to 'salu' / 'sakit salu' (NEVER 'salo' or 'salud').\n"
    "   - Stomach / Abdomen: restore to 'atyan' / 'sakit atyan' (NEVER Tagalog 'tiyan', 'atyaan', or 'tiyanan').\n"
    "   - Mouth: restore to 'asbuk' (NEVER 'asbok', Tagalog 'usok' or 'subok').\n"
    "   - Fever / High temperature: restore to 'palyus' / 'mapali' / 'lalagnat' (NEVER 'palyos', Tagalog 'palusot' or 'palos').\n"
    "   - Ailment / Symptoms / Sickness: restore to 'panamdaman' / 'panamdam' (NEVER 'panamdamam', Tagalog 'pakiramdam').\n"
    "   - Dizziness / Vertigo: restore to 'liliyo' / 'mangaliyo' (NEVER 'liliyu', Tagalog 'lito' or 'nalilito').\n"
    "   - Diarrhea / Loose bowel: restore to 'bulus' / 'panikwa' / 'pambawas' (NEVER 'bulos' or Tagalog 'pagtatae').\n"
    "   - Nausea / Vomiting: restore to 'suka' / 'magsuka' / 'makaligalig'.\n"
    "   - Medicine / Treatment: restore to 'panulu' / 'makapanulu' (NEVER 'panulo', 'panalo', 'sulo', or 'gamot').\n"
    "   - Ingesting medicine: restore to 'minum panulu' (NEVER 'uminom panalo' or 'minom').\n"
    "   - Cough / Phlegm: restore to 'kuku' / 'plema' / 'pangatol'.\n"
    "   - Negative / Affirmative: restore 'ali' / 'e' (NOT Tagalog 'hindi'), 'wa' / 'wa pu' / 'opo' (NOT Tagalog 'oo'), 'ala' / 'alang' (NOT 'wala' / 'walang').\n"
    "   - Interrogatives: restore 'nanu' / 'nanung' (NOT 'ano'), 'ninu' (NOT 'sino'), 'nukarin' / 'nokarin' (NOT 'saan'), 'kapilan' / 'kapilan pa' (NOT 'kailan'), 'makananu' (NOT 'paano'), 'ot' / 'bakit' (NOT 'bakit').\n"
    "   - Pronouns & Deictics: restore 'aku' (NOT 'ako'), 'ika' / 'ikayu' (NOT 'ikaw' / 'kayo'), 'ya' / 'ila' (NOT 'siya' / 'sila'), 'kanaku' / 'keka' / 'kekami' / 'kekayu' (NOT 'sa akin' / 'sa iyo'), 'ini' (NOT 'ito'), 'ita' (NOT 'iyan'), 'keti' / 'keni' (NOT 'dito'), 'karin' (NOT 'doon').\n"
    "   - Common expressions: 'mipainawa' (rest), 'masalese' / 'e ku masalese' (not feeling well), 'napun bengi' (last night), 'potang abak' (tomorrow morning), 'buri' / 'bisa' (want/like).\n"
    "2. DO NOT translate into English or Tagalog. Preserve whatever language was spoken originally with precise spelling.\n"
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
    "- 'akem' / 'mangakem' = tonsillitis / pharyngitis / sore throat\n"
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


def _clean_kapampangan_spellings(text):
    if not text:
        return text
    corrections = [
        (r"\b(?:sakit\s+(?:bundok|bunduk|buntoc|buntot|ulo))\b", "sakit buntuk"),
        (r"\b(?:bundok|bunduk|buntoc|buntuq)\b", "buntuk"),
        (r"\b(?:marimpla|madimla|marimlah)\b", "marimla"),
        (r"\b(?:mang-akin|mangakim|panga-akin|mangakip)\b", "mangakem"),
        (r"\b(?:palyos|palusot)\b", "palyus"),
        (r"\b(?:panamdamam|panamdan)\b", "panamdaman"),
        (r"\b(?:panulo)\b", "panulu"),
        (r"\b(?:minom\s+panulu|uminom\s+panulu)\b", "minum panulu"),
        (r"\b(?:sakit\s+tiyan)\b", "sakit atyan"),
        (r"\b(?:sakit\s+salo)\b", "sakit salu"),
    ]
    cleaned = text
    for pattern, replacement in corrections:
        cleaned = re.sub(pattern, replacement, cleaned, flags=re.IGNORECASE)
    return cleaned


# (connect, read) seconds. Calls are transcribed in ~10-minute segments in a
# background job (telehealth/scribe_jobs.py), not inside a web request, so a
# segment can take a few minutes without anything timing out around it.
TRANSCRIBE_TIMEOUT = (15, 600)
RESTORE_TIMEOUT = (15, 240)
NOTES_TIMEOUT = (15, 300)


def _whisper_fallback(file_bytes, filename, content_type):
    resp = requests.post(
        f"{OPENAI_API_BASE}/audio/transcriptions",
        headers=_auth_headers(),
        files={"file": (filename, file_bytes, content_type or "application/octet-stream")},
        data={"model": "whisper-1", "prompt": KAPAMPANGAN_WHISPER_PROMPT},
        timeout=TRANSCRIBE_TIMEOUT,
    )
    if not resp.ok:
        raise requests.HTTPError(f"{resp.status_code}: {resp.text}", response=resp)
    return resp.json().get("text", "")


def transcribe_segment(file_bytes, filename, content_type):
    """Raw transcript of one audio file, speaker-labelled where the
    diarization model succeeds. If that model errors OR times out (it is the
    slower of the two), falls back to whisper-1 — previously only an error
    response fell back, so a timeout ended the whole transcription."""
    # Note: "prompt" is NOT supported by OpenAI for diarization models (e.g. gpt-4o-transcribe-diarize).
    # Kapampangan lexical accuracy, orthography, and speaker labels are restored via the
    # subsequent VERBATIM_RESTORATION_PROMPT step using NOTES_MODEL.
    try:
        resp = requests.post(
            f"{OPENAI_API_BASE}/audio/transcriptions",
            headers=_auth_headers(),
            files={"file": (filename, file_bytes, content_type or "application/octet-stream")},
            data={"model": TRANSCRIPTION_MODEL, "response_format": "diarized_json", "chunking_strategy": "auto"},
            timeout=TRANSCRIBE_TIMEOUT,
        )
    except requests.Timeout:
        return _whisper_fallback(file_bytes, filename, content_type)
    if not resp.ok:
        try:
            return _whisper_fallback(file_bytes, filename, content_type)
        except requests.RequestException:
            raise requests.HTTPError(f"{resp.status_code}: {resp.text}", response=resp)

    segments = resp.json().get("segments", [])
    # Map raw diarization speaker tags (first speaker -> Physician, second speaker -> Patient)
    normalized_lines = []
    seen_speakers = []
    for segment in segments:
        raw_speaker = segment.get("speaker", "0")
        if raw_speaker not in seen_speakers:
            seen_speakers.append(raw_speaker)
        role = "Physician" if seen_speakers.index(raw_speaker) == 0 else "Patient"
        normalized_lines.append(f"{role}: {segment.get('text', '')}")
    return "\n".join(normalized_lines)


def restore_transcript(raw_transcript):
    """Dialect-aware verbatim restoration (Kapampangan + Tagalog + English)
    and Physician/Patient labels. Falls back to the input on any error."""
    restored_transcript = raw_transcript
    if raw_transcript.strip():
        try:
            restoration_resp = requests.post(
                f"{OPENAI_API_BASE}/chat/completions",
                headers={**_auth_headers(), "Content-Type": "application/json"},
                json={
                    "model": NOTES_MODEL,
                    "messages": [
                        {"role": "system", "content": VERBATIM_RESTORATION_PROMPT},
                        {"role": "user", "content": raw_transcript},
                    ],
                    "temperature": 0.0,
                },
                timeout=RESTORE_TIMEOUT,
            )
            if restoration_resp.ok:
                choices = restoration_resp.json().get("choices", [])
                if choices and "message" in choices[0]:
                    content = choices[0]["message"].get("content")
                    if content:
                        restored_transcript = content
        except Exception:
            # Fallback to normalized raw transcript if restoration encounters an error
            pass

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
    return _clean_kapampangan_spellings(restored_transcript)


def transcribe_audio(file_bytes, filename, content_type):
    """One audio file -> restored, speaker-labelled transcript."""
    return restore_transcript(transcribe_segment(file_bytes, filename, content_type))


def synthesize_notes(transcript_text, timeout=NOTES_TIMEOUT):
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
        timeout=timeout,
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

"""AI Scribe processing, off the request path.

The call audio arrives as ~10-minute ScribeAudioPart segments during the call.
When the meeting ends, the doctor's browser asks for processing and gets an
answer straight away; this job then transcribes the segments (a few at a
time), drafts the clinical notes, and records progress and the outcome on the
ScribeTranscript, which the browser polls. Nothing here runs inside a web
request, so neither gunicorn's 120-second request timeout nor the length of
the call limits it.

Runs on a small in-process thread pool: no extra service to deploy. If the
process restarts mid-job (a deploy), the transcript is left "processing";
`mark_stale_jobs` turns that into a failure the doctor can retry, and
segments already transcribed are not redone.
"""
import logging
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import timedelta

import requests
from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from .models import ScribeAudioPart, ScribeTranscript
from .openai_client import synthesize_notes, transcribe_audio

logger = logging.getLogger(__name__)

# Jobs at once per server process, and segments transcribed at once per job.
_JOBS = ThreadPoolExecutor(max_workers=2, thread_name_prefix="scribe-job")
SEGMENT_WORKERS = 3
# A job "processing" for longer than this was cut off (e.g. by a restart).
STALE_AFTER = timedelta(minutes=45)
# Fewer words than this means the recording caught no real conversation.
MIN_WORDS = 5


def friendly_error(exc):
    """A sentence for the doctor; the technical detail goes to the log."""
    if isinstance(exc, requests.Timeout):
        return "The transcription service took too long to respond. Press Try again in a moment."
    if isinstance(exc, requests.ConnectionError):
        return "Couldn't reach the transcription service. Check back in a moment and press Try again."
    response = getattr(exc, "response", None)
    if response is not None and response.status_code == 413:
        return "A part of the recording was too large to transcribe."
    if response is not None and response.status_code == 429:
        return "The transcription service is busy right now. Press Try again in a minute."
    return "Transcription didn't complete. Press Try again, or write the notes manually."


def ordered_parts(appointment):
    """Segments in call order: each recording session (a rejoin starts a new
    one) in the order it began, then by index within it."""
    parts = list(ScribeAudioPart.objects.filter(appointment=appointment).order_by("created_at", "index"))
    sessions = OrderedDict()
    for part in parts:
        sessions.setdefault(part.session, []).append(part)
    return [p for group in sessions.values() for p in sorted(group, key=lambda x: x.index)]


def start(transcript):
    """Queues processing for this transcript (already marked PROCESSING)."""
    if getattr(settings, "SCRIBE_JOBS_INLINE", False):
        process(transcript.id)  # tests: run in the calling thread
        return
    _JOBS.submit(_run_in_background, transcript.id)


def _run_in_background(transcript_id):
    close_old_connections()
    try:
        process(transcript_id)
    except Exception:  # never let a job die silently
        logger.exception("AI Scribe job for transcript %s crashed", transcript_id)
        ScribeTranscript.objects.filter(id=transcript_id).update(
            status=ScribeTranscript.Status.FAILED, error_message=friendly_error(None)
        )
    finally:
        close_old_connections()


def _transcribe_part(part):
    # Runs in a worker thread: storage and network only, no database access
    # (the job's own thread records results).
    with part.audio.open("rb") as fh:
        data = fh.read()
    name = part.audio.name.rsplit("/", 1)[-1]
    return transcribe_audio(data, name, part.content_type)


def process(transcript_id):
    transcript = ScribeTranscript.objects.select_related("appointment").get(id=transcript_id)
    parts = ordered_parts(transcript.appointment)
    try:
        pending = [p for p in parts if not p.transcribed]
        if pending:
            first_error = None
            with ThreadPoolExecutor(max_workers=SEGMENT_WORKERS) as pool:
                futures = {pool.submit(_transcribe_part, p): p for p in pending}
                for future in as_completed(futures):
                    part = futures[future]
                    try:
                        text = future.result()
                    except Exception as exc:  # keep the others; retry redoes only this one
                        first_error = first_error or exc
                        continue
                    ScribeAudioPart.objects.filter(id=part.id).update(transcript_text=text, transcribed=True)
                    part.transcript_text, part.transcribed = text, True
                    done = sum(1 for p in parts if p.transcribed)
                    ScribeTranscript.objects.filter(id=transcript.id).update(parts_done=done)
            if first_error:
                raise first_error

        joined = "\n".join(p.transcript_text.strip() for p in parts if p.transcript_text.strip())
        transcript.transcript_text = joined
        transcript.parts_done = len(parts)
        if len(joined.split()) < MIN_WORDS:
            transcript.status = ScribeTranscript.Status.FAILED
            transcript.error_message = "No audible conversation was detected in this call."
            transcript.save()
            return

        transcript.notes_text = synthesize_notes(joined)
        transcript.status = ScribeTranscript.Status.READY
        transcript.error_message = ""
        transcript.save()
    except Exception as exc:
        logger.exception("AI Scribe transcription failed for appointment %s", transcript.appointment_id)
        ScribeTranscript.objects.filter(id=transcript.id).update(
            status=ScribeTranscript.Status.FAILED,
            error_message=friendly_error(exc),
        )
        return

    # The notes are drafted; the audio isn't needed any more.
    delete_parts(transcript.appointment)


def delete_parts(appointment):
    for part in ScribeAudioPart.objects.filter(appointment=appointment):
        try:
            part.audio.delete(save=False)
        except Exception:
            logger.exception("Couldn't delete scribe audio %s", part.audio.name)
        part.delete()


def mark_stale(transcript):
    """A job still "processing" long after it started was cut off (a server
    restart). Report it as failed so the doctor can retry."""
    if (
        transcript.status == ScribeTranscript.Status.PROCESSING
        and transcript.processing_started_at
        and timezone.now() - transcript.processing_started_at > STALE_AFTER
    ):
        transcript.status = ScribeTranscript.Status.FAILED
        transcript.error_message = "Transcription was interrupted. Press Try again."
        transcript.save(update_fields=["status", "error_message", "updated_at"])
    return transcript

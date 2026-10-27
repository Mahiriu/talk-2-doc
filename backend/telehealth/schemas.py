from datetime import datetime

from ninja import Schema


class RoomTokenOutSchema(Schema):
    livekit_url: str
    room_name: str
    token: str
    identity: str
    is_owner: bool


class ScribeTranscriptOutSchema(Schema):
    transcript_text: str
    notes_text: str
    # Background processing (telehealth/scribe_jobs.py): "processing" while
    # segments are transcribed and notes drafted, then "ready" or "failed"
    # (with error_message, a sentence for the doctor).
    status: str
    error_message: str
    parts_total: int
    parts_done: int
    created_at: datetime
    updated_at: datetime


class ScribePartOutSchema(Schema):
    index: int
    parts_received: int

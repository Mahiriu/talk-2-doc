from datetime import datetime

from ninja import Schema


class RoomTokenOutSchema(Schema):
    session_name: str
    token: str
    user_identity: str
    is_owner: bool


class ScribeTranscriptOutSchema(Schema):
    transcript_text: str
    notes_text: str
    created_at: datetime
    updated_at: datetime

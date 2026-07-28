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
    created_at: datetime
    updated_at: datetime

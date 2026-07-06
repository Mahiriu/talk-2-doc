from ninja import Schema
from datetime import datetime

class OpenThreadSchema(Schema):
    recipient_id: int

class SendMessageSchema(Schema):
    message_text: str = ""
    attachment_url: str = ""

class ArchiveSchema(Schema):
    is_archived: bool

class ParticipantOutSchema(Schema):
    user_id: int
    first_name: str
    last_name: str
    profile_picture: str | None
    last_seen: datetime | None

class ThreadListItemOutSchema(Schema):
    id: int
    other_participant: ParticipantOutSchema
    last_message_preview: str | None
    last_message_at: datetime | None
    unread_count: int
    is_archived: bool

class ThreadOutSchema(Schema):
    id: int
    other_participant: ParticipantOutSchema
    created_at: datetime

class MessageOutSchema(Schema):
    id: int
    thread_id: int
    sender_id: int
    message_text: str
    attachment_url: str
    sent_at: datetime
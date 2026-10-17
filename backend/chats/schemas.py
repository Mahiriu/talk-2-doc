from ninja import Schema
from datetime import datetime


class OpenThreadSchema(Schema):
    recipient_id: int


class SendMessageSchema(Schema):
    message_text: str


class ParticipantOutSchema(Schema):
    user_id: int
    first_name: str
    last_name: str
    profile_picture: str | None


class ThreadOutSchema(Schema):
    id: int
    other_participant: ParticipantOutSchema
    created_at: datetime


class MessageOutSchema(Schema):
    id: int
    thread_id: int
    sender_id: int
    message_text: str
    sent_at: datetime
    is_read: bool
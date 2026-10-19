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
    attachment_url: str | None = None
    attachment_name: str = ""
    attachment_type: str = ""
    attachment_size: int | None = None
    # "media" (photo, video, audio), "file" (a document), or None.
    attachment_kind: str | None = None

    @staticmethod
    def resolve_attachment_url(obj):
        return obj.attachment.url if obj.attachment else None

    @staticmethod
    def resolve_attachment_kind(obj):
        if not obj.attachment:
            return None
        return "media" if (obj.attachment_type or "").split("/")[0] in ("image", "video", "audio") else "file"


class SharedLinkOutSchema(Schema):
    message_id: int
    sender_id: int
    url: str
    sent_at: datetime


class SharedOutSchema(Schema):
    media: list[MessageOutSchema]
    files: list[MessageOutSchema]
    links: list[SharedLinkOutSchema]
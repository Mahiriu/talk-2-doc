from datetime import datetime
from ninja import Schema


class NotificationOutSchema(Schema):
    id: str
    notification_type: str
    title: str
    body: str
    link: str
    is_urgent: bool
    is_read: bool
    created_at: datetime


class NotificationStatsSchema(Schema):
    unread: int
    today: int
    urgent: int


class NotificationListOutSchema(Schema):
    items: list[NotificationOutSchema]
    stats: NotificationStatsSchema

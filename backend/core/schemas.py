from ninja import Schema
from datetime import datetime


class ActivityLogOutSchema(Schema):
    id: int
    action: str
    action_label: str
    module: str
    details: str
    status: str
    status_label: str
    created_at: datetime

    @staticmethod
    def resolve_action_label(obj):
        return obj.get_action_display()

    @staticmethod
    def resolve_status_label(obj):
        return obj.get_status_display()

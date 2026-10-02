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


class SupportTicketCreateSchema(Schema):
    subject: str
    message: str


class SupportTicketUpdateSchema(Schema):
    status: str | None = None
    admin_response: str | None = None


class SupportTicketOutSchema(Schema):
    id: int
    user_id: int
    user_email: str
    user_name: str
    user_role: str
    subject: str
    message: str
    status: str
    admin_response: str
    created_at: datetime
    updated_at: datetime

    @staticmethod
    def resolve_user_id(obj):
        return obj.user_id

    @staticmethod
    def resolve_user_email(obj):
        return obj.user.email

    @staticmethod
    def resolve_user_name(obj):
        return obj.user.get_full_name() or obj.user.email

    @staticmethod
    def resolve_user_role(obj):
        return obj.user.role

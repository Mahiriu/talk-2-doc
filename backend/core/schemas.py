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
    first_name: str = ""
    last_name: str = ""
    email: str = ""
    phone: str = ""
    subject: str = ""
    message: str


class SupportTicketUpdateSchema(Schema):
    status: str | None = None
    admin_response: str | None = None


class SupportTicketOutSchema(Schema):
    id: int
    user_id: int | None = None
    user_email: str
    user_name: str
    user_role: str
    phone: str = ""
    subject: str
    message: str
    status: str
    admin_response: str
    created_at: datetime
    updated_at: datetime

    @staticmethod
    def resolve_user_id(obj):
        return obj.user_id if obj.user else None

    @staticmethod
    def resolve_user_email(obj):
        return obj.user.email if obj.user else obj.email

    @staticmethod
    def resolve_user_name(obj):
        if obj.user:
            return obj.user.get_full_name() or obj.user.email
        return obj.name or obj.email or "Visitor"

    @staticmethod
    def resolve_user_role(obj):
        if obj.user:
            return obj.user.role
        return "visitor"

    @staticmethod
    def resolve_phone(obj):
        if obj.phone:
            return obj.phone
        if obj.user and obj.user.phone:
            return obj.user.phone
        return ""

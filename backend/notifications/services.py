from .models import Notification


def notify(recipient, notification_type, title, body="", link="", is_urgent=False, related_thread=None, related_appointment=None):
    """Creates a Notification for `recipient` (a User instance). Call this
    right after the event it describes actually happens (mirrors the
    AppointmentStatusHistory.objects.create(...) pattern used elsewhere)."""
    return Notification.objects.create(
        recipient=recipient,
        notification_type=notification_type,
        title=title,
        body=body,
        link=link,
        is_urgent=is_urgent,
        related_thread=related_thread,
        related_appointment=related_appointment,
    )

from .models import ActivityLog


def log_activity(user, action, details="", status=ActivityLog.Status.SUCCESS):
    """Records one row in `user`'s personal Audit/History Log. Call this
    right after the action it describes actually happens (mirrors the
    notifications.notify() pattern used elsewhere)."""
    return ActivityLog.objects.create(user=user, action=action, details=details, status=status)

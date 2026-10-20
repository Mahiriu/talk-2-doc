from datetime import datetime, timedelta
from ninja import Router, Schema
from ninja.errors import HttpError
from core.auth import JWTAuth
from django.utils import timezone
from django.db.models import Q
from accounts.models import Doctor, User
from .models import Notification
from .schemas import NotificationOutSchema, NotificationListOutSchema
from .services import notify

"""
API Endpoints

GET    /               - list my notifications (real rows + synthesized
                          "starting soon" reminders) plus summary stats
GET    /unread-count   - just the unread count, for the navbar bell badge
PATCH  /{id}/read      - mark one notification as read
PATCH  /mark-all-read  - mark all of my notifications as read
GET    /records-unread - new prescriptions / lab requests / referrals, for
                          the badges on the patient's My Records links
PATCH  /records-read   - clear one of those badges ({"tab": ...})
"""

router = Router(auth=JWTAuth())

REMINDER_WINDOW_MINUTES = 60


def _serialize(n):
    return {
        "id": str(n.id),
        "notification_type": n.notification_type,
        "title": n.title,
        "body": n.body,
        "link": n.link,
        "is_urgent": n.is_urgent,
        "is_read": n.is_read,
        "created_at": n.created_at,
    }


def _ensure_staff_verification_notifications(user):
    if user.role != User.Role.STAFF:
        return
    unverified_docs = Doctor.objects.filter(
        verification_status=False
    ).filter(
        Q(identity_verifications__isnull=False) | Q(licenses__isnull=False) | Q(verification_documents__isnull=False)
    ).distinct().select_related("user")

    for doc in unverified_docs:
        link = f"/admin-verifications/{doc.id}"
        if not Notification.objects.filter(recipient=user, link=link).exists():
            notify(
                recipient=user,
                notification_type=Notification.NotificationType.VERIFICATION_SUBMITTED,
                title="Verification Requirements Submitted",
                body=f"Dr. {doc.user.get_full_name()} submitted requirements for verification.",
                link=link,
                is_urgent=True,
            )


def _reminder_items(user):
    # Synthesized, not persisted: there's no scheduler in this app to write a
    # real row at the right moment, so "starting soon" reminders are computed
    # fresh on every request instead. They always render as already-read
    # (there's no row to mark read) — matches _is_meet_available's convention
    # of comparing local wall-clock time against the naive schedule_date/
    # schedule_time fields (Asia/Manila), not the server OS's own timezone.
    if user.role == "doctor":
        profile = getattr(user, "doctor_profile", None)
    elif user.role == "patient":
        profile = getattr(user, "patient_profile", None)
    else:
        profile = None
    if profile is None:
        return []

    now = timezone.localtime(timezone.now()).replace(tzinfo=None)
    soon = now + timedelta(minutes=REMINDER_WINDOW_MINUTES)
    candidates = profile.appointments.filter(
        status__in=["pending", "confirmed"],
        schedule_date__in=[now.date(), soon.date()],
    ).select_related("patient__user", "doctor__user")

    items = []
    for a in candidates:
        start = datetime.combine(a.schedule_date, a.schedule_time)
        if not (now <= start <= soon):
            continue
        minutes_until = max(1, round((start - now).total_seconds() / 60))
        other_name = (
            f"{a.patient.user.first_name} {a.patient.user.last_name}".strip()
            if user.role == "doctor"
            else f"Dr. {a.doctor.user.first_name} {a.doctor.user.last_name}".strip()
        )
        items.append({
            "id": f"reminder-{a.id}",
            "notification_type": "appointment_reminder",
            "title": "Appointment Reminder",
            "body": f"You have an appointment with {other_name} in {minutes_until} minutes.",
            "link": "/appointments",
            "is_urgent": False,
            "is_read": True,
            # Real Notification rows are timezone-aware (USE_TZ=True), but `now`
            # above is a naive wall-clock value used only for the window check
            # against schedule_date/schedule_time. Sorting the combined list by
            # created_at needs both to be aware, or Python raises TypeError:
            # can't compare offset-naive and offset-aware datetimes — which was
            # taking down GET /notifications/ (and hiding payment_received rows)
            # any time a reminder and a real notification landed together.
            "created_at": timezone.now(),
        })
    return items


@router.get("/", response=NotificationListOutSchema)
def list_notifications(request):
    _ensure_staff_verification_notifications(request.user)
    qs = Notification.objects.filter(recipient=request.user)
    reminders = _reminder_items(request.user)

    items = [_serialize(n) for n in qs[:100]] + reminders
    items.sort(key=lambda x: x["created_at"], reverse=True)

    today = timezone.localdate()
    stats = {
        "unread": qs.filter(is_read=False).count(),
        "today": qs.filter(created_at__date=today).count() + len(reminders),
        "urgent": qs.filter(is_urgent=True, is_read=False).count(),
    }

    return {"items": items, "stats": stats}


@router.get("/unread-count")
def unread_count(request):
    _ensure_staff_verification_notifications(request.user)
    return {"count": Notification.objects.filter(recipient=request.user, is_read=False).count()}


@router.patch("/{id}/read", response=NotificationOutSchema)
def mark_read(request, id: int):
    n = Notification.objects.filter(id=id, recipient=request.user).first()
    if n is None:
        raise HttpError(404, "Notification not found")
    if not n.is_read:
        n.is_read = True
        n.save(update_fields=["is_read"])
    return _serialize(n)


# The patient's records tabs that get a "new" badge. A notification counts
# toward a tab when its link opens that tab (see medical_records/api.py).
RECORD_TABS = ("prescription", "labs", "referrals")


def _record_tab(link):
    prefix = "/patient-profile?tab="
    if not link.startswith(prefix):
        return None
    tab = link[len(prefix):].split("&", 1)[0]
    return tab if tab in RECORD_TABS else None


@router.get("/records-unread")
def records_unread(request):
    """How many new forms of each kind are unread. Several notifications
    about one form (e.g. three medicines added to the same visit) count once,
    since they share a link."""
    links = Notification.objects.filter(
        recipient=request.user, is_read=False, link__startswith="/patient-profile?tab="
    ).values_list("link", flat=True)
    seen = {tab: set() for tab in RECORD_TABS}
    for link in links:
        tab = _record_tab(link)
        if tab:
            seen[tab].add(link)
    return {tab: len(items) for tab, items in seen.items()}


class RecordsReadSchema(Schema):
    tab: str


@router.patch("/records-read")
def records_read(request, payload: RecordsReadSchema):
    tab = payload.tab
    if tab not in RECORD_TABS:
        raise HttpError(400, "Unknown records tab")
    rows = Notification.objects.filter(
        recipient=request.user, is_read=False, link__startswith=f"/patient-profile?tab={tab}"
    )
    ids = [n.id for n in rows if _record_tab(n.link) == tab]
    updated = Notification.objects.filter(id__in=ids).update(is_read=True)
    return {"updated": updated}


@router.patch("/mark-all-read")
def mark_all_read(request):
    updated = Notification.objects.filter(recipient=request.user, is_read=False).update(is_read=True)
    return {"updated": updated}

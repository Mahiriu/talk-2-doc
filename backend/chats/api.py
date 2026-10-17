from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from datetime import date, timedelta
from accounts.models import User
from appointments.models import Appointment
from appointments.schemas import ROOM_POST_CONSULT_BUFFER_DAYS
from notifications.models import Notification
from notifications.services import notify
from .models import ChatThread, ChatParticipant, ChatMessage
from .schemas import OpenThreadSchema, SendMessageSchema, ThreadOutSchema, MessageOutSchema

"""
API Endpoints

POST   /threads                - open/get-or-create a conversation with a user
GET    /threads/{id}/messages  - list messages in a conversation (paginated, newest first)
POST   /threads/{id}/messages  - send a message
POST   /threads/{id}/read      - mark this thread's new-message notifications as read
"""

router = Router(auth=JWTAuth())


def _resolve_patient_doctor(user_a, user_b):
    if user_a.role == "patient" and user_b.role == "doctor":
        return user_a, user_b
    if user_a.role == "doctor" and user_b.role == "patient":
        return user_b, user_a
    raise HttpError(400, "Chat is only available between a patient and a doctor")


def _relevant_appointment(patient_user, doctor_user):
    # Mirror the appointment room-availability rule: the pair must share an
    # appointment that is paid, not cancelled, and still within the 3-day
    # post-consultation window (schedule_date + buffer >= today).
    # Allows patient and doctor to message each other for 3 days after the consultation ends.
    cutoff = date.today() - timedelta(days=ROOM_POST_CONSULT_BUFFER_DAYS)
    return (
        Appointment.objects.filter(
            patient__user=patient_user,
            doctor__user=doctor_user,
            is_paid=True,
            status__in=[Appointment.Status.CONFIRMED, Appointment.Status.IN_PROGRESS, Appointment.Status.COMPLETED],
            schedule_date__gte=cutoff,
        )
        .order_by("-schedule_date", "-schedule_time")
        .first()
    )


def _can_chat(patient_user, doctor_user):
    return _relevant_appointment(patient_user, doctor_user) is not None


def _get_or_create_thread(user_a, user_b):
    # user_low/user_high carry a DB-level unique constraint (ID-sorted, so it
    # doesn't matter which side calls this first), so when both parties open
    # the room at once, only one of the two concurrent requests actually
    # inserts a row — Django's get_or_create catches the loser's
    # IntegrityError and re-fetches the winner's row instead. Without this,
    # two ChatThread rows could be created for the same pair, silently
    # splitting the conversation between two different threads.
    lo, hi = sorted([user_a, user_b], key=lambda u: u.id)
    thread, created = ChatThread.objects.get_or_create(user_low=lo, user_high=hi)
    if created:
        ChatParticipant.objects.create(thread=thread, user=lo)
        ChatParticipant.objects.create(thread=thread, user=hi)
    return thread


def _other_participant(thread, me):
    return (
        ChatParticipant.objects.filter(thread=thread)
        .exclude(user=me)
        .select_related("user")
        .first()
    )


def _participant_out(user):
    pic = None
    if getattr(user, "profile_picture", None):
        try:
            val = str(user.profile_picture)
            if val.startswith("http"):
                pic = val
            elif hasattr(user.profile_picture, "url"):
                pic = user.profile_picture.url
            else:
                pic = val
        except Exception:
            pic = None
    return {
        "user_id": user.id,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "profile_picture": pic,
    }


def _my_membership(request, thread_id):
    membership = ChatParticipant.objects.filter(
        thread_id=thread_id, user=request.user
    ).select_related("thread").first()
    if membership is None:
        raise HttpError(404, "Conversation not found")
    return membership


@router.post("/threads", response=ThreadOutSchema)
def open_thread(request, data: OpenThreadSchema):
    recipient = User.objects.filter(id=data.recipient_id, role__in=["patient", "doctor"]).first()
    if recipient is None:
        raise HttpError(404, "User not found")
    if recipient.id == request.user.id:
        raise HttpError(400, "You cannot message yourself")

    patient_user, doctor_user = _resolve_patient_doctor(request.user, recipient)

    # Eligibility only gates *starting* a new conversation — re-opening one
    # that already exists (e.g. to read an archived/completed appointment's
    # history) must keep working even once the pair no longer shares an
    # active appointment.
    lo, hi = sorted([request.user, recipient], key=lambda u: u.id)
    existing = ChatThread.objects.filter(user_low=lo, user_high=hi).first()
    if existing is None and not _can_chat(patient_user, doctor_user):
        raise HttpError(403, "You can only message within an active appointment room")

    thread = existing or _get_or_create_thread(request.user, recipient)
    return {
        "id": thread.id,
        "other_participant": _participant_out(recipient),
        "created_at": thread.created_at,
    }


@router.get("/threads/{id}/messages", response=list[MessageOutSchema])
@paginate(PageNumberPagination, page_size=30)
def list_messages(request, id: int):
    _my_membership(request, id)
    return ChatMessage.objects.filter(thread_id=id).order_by("-sent_at")


@router.post("/threads/{id}/messages", response=MessageOutSchema)
def send_message(request, id: int, data: SendMessageSchema):
    membership = _my_membership(request, id)

    other = _other_participant(membership.thread, request.user)
    if other is None:
        raise HttpError(404, "Conversation not found")
    patient_user, doctor_user = _resolve_patient_doctor(request.user, other.user)
    appointment = _relevant_appointment(patient_user, doctor_user)
    if appointment is None:
        raise HttpError(403, "This conversation is closed")

    if not data.message_text.strip():
        raise HttpError(400, "A message cannot be empty")

    message = ChatMessage.objects.create(
        thread_id=id,
        sender=request.user,
        message_text=data.message_text,
    )

    sender_label = (
        f"Dr. {request.user.first_name} {request.user.last_name}".strip()
        if request.user.role == "doctor"
        else f"{request.user.first_name} {request.user.last_name}".strip()
    )
    notify(
        recipient=other.user,
        notification_type=Notification.NotificationType.NEW_MESSAGE,
        title="New message",
        body=f"{sender_label} sent you a message.",
        # Deep-link straight into the room this conversation is happening in,
        # instead of the general appointments list — one click to reply.
        link=f"/room/{appointment.id}",
        related_thread=membership.thread,
    )

    return message


@router.post("/threads/{id}/read")
def mark_thread_read(request, id: int):
    # Opening/polling a thread means its messages have been seen, so clear
    # the matching NEW_MESSAGE notifications instead of leaving the bell
    # badge stuck until the recipient separately visits the Notifications page.
    _my_membership(request, id)
    updated = Notification.objects.filter(
        recipient=request.user, related_thread_id=id, is_read=False
    ).update(is_read=True)
    
    ChatMessage.objects.filter(
        thread_id=id
    ).exclude(
        sender=request.user
    ).filter(
        is_read=False
    ).update(is_read=True)
    
    return {"updated": updated}
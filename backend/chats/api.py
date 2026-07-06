from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja.errors import HttpError
from ninja_jwt.authentication import JWTAuth
from django.utils import timezone
from accounts.models import User
from appointments.models import Appointment
from .models import ChatThread, ChatParticipant, ChatMessage
from .schemas import (
    OpenThreadSchema, SendMessageSchema, ArchiveSchema,
    ThreadListItemOutSchema, ThreadOutSchema, MessageOutSchema 
)


"""
API Endpoints

GET    /threads                    - sidebar: list my conversations (?filter=all|unread|archived, ?search=)
POST   /threads                    - open/get-or-create a conversation with a user
GET    /threads/{id}/messages      - list messages in a conversation (paginated, newest first)
POST   /threads/{id}/messages      - send a message
POST   /threads/{id}/read          - mark a conversation as read
POST   /threads/{id}/archive       - archive/unarchive a conversation (for me)

"""
router = Router (auth=JWTAuth())

def _touch_last_seen(user):
    user.last_seen = timezone.now()
    user.save(update_fields=["last_seen"])

def _resolve_patient_doctor(user_a, user_b):
    if user_a.role == "patient" and user_b.role == "doctor":
        return user_a, user_b
    if user_a.role == "doctor" and user_b.role == "patient":
        return user_b, user_a
    raise HttpError(400, "Chat is only available between a patient and a doctor")

def _shares_appointment(patient_user, doctor_user):
    return Appointment.objects.filter(
        patient__user=patient_user, doctor__user=doctor_user
    ).exists()

def _get_or_create_thread(user_a, user_b):
    thread = (
        ChatThread.objects.filter(participants__user=user_a)
        .filter(participants__user=user_b)
        .first()
    )
    if thread is None:
        thread = ChatThread.objects.create()
        ChatParticipant.objects.create(thread=thread, user=user_a)
        ChatParticipant.objects.create(thread=thread, user=user_b)
    return thread

def _other_paticipant(thread, me):
    return(
        ChatParticipant.objects.filter(thread=thread)
        .exclude(user=me)
        .select_related("user")
        .first()
    )

def _participant_out(user):
    return {
        "user_id": user.id,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "profile_picture": user.profile_picture.url if user.profile_picture else None,
        "last_seen": user.last_seen,
    }

def _my_membership(request, thread_id):
    membership = ChatParticipant.objects.filter(
        thread_id=thread_id, user=request.user
    ).select_related("thread").first()
    if membership is None:
        raise HttpError(404, "Conversation not found")
    return membership

@router.get("/threads", response=list[ThreadListItemOutSchema])
def list_threads(request, filter: str = "all", search: str = None):
    _touch_last_seen(request.user)

    memberships = ChatParticipant.objects.filter(user=request.user).select_related("thread")
    if filter == "archived":
        memberships = memberships.filter(is_archived=True)
    else:
        memberships = memberships.filter(is_archived=False)
    memberships = memberships.order_by("-thread__last_message_at")

    items = []
    for membership in memberships:
        thread = membership.thread
        other = _other_paticipant(thread, request.user)
        if other is None:
            continue
        other_user = other.user

        if search:
            full_name = f"{other_user.first_name} {other_user.last_name}".lower()
            if search.lower() not in full_name:
                continue
        
        unread = thread.messages.filter(sender=other_user)
        if membership.last_read_at:
            unread = unread.filter(sent_at__gt=membership.last_read_at)
        unread_count = unread.count()

        if filter == "unread" and unread_count == 0:
            continue

        last_message = thread.messages.last()
        if last_message is None: 
            preview = None
        elif last_message.message_text:
            preview = last_message.message_text
        elif last_message.attachment_url:
            preview = "[Attachment]"
        else:
            preview = None

        items.append({
            "id": thread.id,
            "other_participant": _participant_out(other_user),
            "last_message_preview": preview, 
            "last_message_at": thread.last_message_at,
            "unread_count": unread_count,
            "is_archived": membership.is_archived,
        })

    return items

@router.post("/threads", response=ThreadOutSchema)
def open_thread(request, data: OpenThreadSchema):
    recipient = User.objects.filter(id=data.recipient_id).first()
    if recipient is None:
        raise HttpError(404, "User not found")
    if recipient.id == request.user.id:
        raise HttpError(400, "You cannot message yourself")
    
    patient_user, doctor_user = _resolve_patient_doctor(request.user, recipient)
    if not _shares_appointment(patient_user, doctor_user):
        raise HttpError(403, "You can only message a doctor you have an appointment with")
    
    thread = _get_or_create_thread(request.user, recipient)
    _touch_last_seen(request.user)

    return {
        "id": thread.id,
        "other_participant": _participant_out(recipient),
        "created_at": thread.created_at
    }

@router.get("/threads/{id}/messages", response=list[MessageOutSchema])
@paginate(PageNumberPagination, page_size=30)
def list_messages(request, id: int):
    _my_membership(request, id)
    _touch_last_seen(request.user)
    return ChatMessage.objects.filter(thread_id=id).order_by("-sent_at")

@router.post("/threads/{id}/messages", response=MessageOutSchema)
def send_message(request, id: int, data: SendMessageSchema):
    membership = _my_membership(request, id)

    if not data.message_text and not data.attachment_url:
        raise HttpError(400, "A message must have text or an attachment")
    
    message = ChatMessage.objects.create(
        thread_id=id,
        sender=request.user,
        message_text=data.message_text,
        attachment_url=data.attachment_url,
    )

    thread = membership.thread
    thread.last_message_at = message.sent_at
    thread.save(update_fields=["last_message_at"])

    membership.last_read_at = message.sent_at
    membership.is_archived = False
    membership.save(update_fields=["last_read_at", "is_archived"])

    _touch_last_seen(request.user)
    return message

@router.post("/threads/{id}/read")
def mark_read(request, id: int):
    membership = _my_membership(request, id)
    membership.last_read_at = timezone.now()
    membership.save(update_fields=["last_read_at"])
    return {"success": True}

@router.post("/threads/{id}/archive")
def set_archived(request, id: int, data: ArchiveSchema):
    membership = _my_membership(request, id)
    membership.is_archived = data.is_archived
    membership.save(update_fields=["is_archived"])
    return {"success": True}
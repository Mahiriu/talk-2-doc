import os
import uuid

from django.db import models
from accounts.models import User


def chat_attachment_path(instance, filename):
    """Stored under a random name (the original is kept in attachment_name),
    so a file's address can't be guessed from what it was called."""
    ext = os.path.splitext(filename)[1].lower()[:10]
    return f"chat_attachments/{instance.thread_id}/{uuid.uuid4().hex}{ext}"


class ChatThread(models.Model):
    # Conversation between two users (patient/doctor). user_low/user_high are
    # the same two users also tracked via ChatParticipant, but stored here
    # (in a fixed, ID-sorted order) too so a DB-level unique constraint can
    # prevent two threads from ever being created for the same pair when
    # both sides open the room at once — see _get_or_create_thread.
    user_low = models.ForeignKey(
        "accounts.User", null=True, on_delete=models.CASCADE, related_name="+"
    )
    user_high = models.ForeignKey(
        "accounts.User", null=True, on_delete=models.CASCADE, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user_low", "user_high")

    def __str__(self):
        return f"Thread #{self.id}"


class ChatParticipant(models.Model):
    thread = models.ForeignKey(ChatThread, on_delete=models.CASCADE, related_name="participants")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="chat_participants")

    class Meta:
        unique_together = ("thread", "user")

    def __str__(self):
        return f"{self.user.get_full_name()} in Thread #{self.thread_id}"


class ChatMessage(models.Model):
    thread = models.ForeignKey(ChatThread, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sent_chat_messages")
    message_text = models.TextField(blank=True)
    # An optional file sent with the message (photo, video, audio or a
    # document). The type is worked out on the server from the file name, not
    # taken from the browser.
    attachment = models.FileField(upload_to=chat_attachment_path, blank=True)
    attachment_name = models.CharField(max_length=255, blank=True)
    attachment_type = models.CharField(max_length=100, blank=True)
    attachment_size = models.PositiveIntegerField(null=True, blank=True)
    sent_at = models.DateTimeField(auto_now_add=True)
    is_read = models.BooleanField(default=False)

    class Meta:
        ordering = ["sent_at"]

    def __str__(self):
        return f"Message #{self.id} in Thread #{self.thread_id}"
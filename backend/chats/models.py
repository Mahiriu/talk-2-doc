from django.db import models
from accounts.models import User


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
    sent_at = models.DateTimeField(auto_now_add=True)
    is_read = models.BooleanField(default=False)

    class Meta:
        ordering = ["sent_at"]

    def __str__(self):
        return f"Message #{self.id} in Thread #{self.thread_id}"
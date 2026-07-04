from django.db import models
from accounts.models import User

class ChatThread(models.Model):
    # Conversaion between two users (patient/doctor).
    created_at = models.DateTimeField(auto_now_add=True)
    last_message_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Thread #{self.id}"
    
class ChatParticipant(models.Model):
    thread = models.ForeignKey(ChatThread, on_delete=models.CASCADE, related_name="participants")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="chat_participants")
    is_archived = models.BooleanField(default="False")
    last_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ("thread", "user")

    def __str__(self):
        return f"{self.user.get_full_name()} in Thread #{self.thread_id}"
    
class ChatMessage(models.Model):
    thread = models.ForeignKey(ChatThread, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sent_chat_messages")
    message_text = models.TextField(blank=True)
    attachment_url = models.TextField(blank=True)
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["sent_at"]

    def __str__(self):
        return f"Message #{self.id} in Thread #{self.thread_id}"


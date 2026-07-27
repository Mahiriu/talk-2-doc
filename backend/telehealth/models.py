from django.db import models
from appointments.models import Appointment


class TelehealthRoom(models.Model):
    # One Zoom Video SDK session per appointment, created lazily on the first
    # /token request (by whichever side joins first) and torn down when
    # the meet ends (see telehealth.services.delete_room_for_appointment,
    # called from appointments.api end_meet / update_status). room_name is
    # the Zoom session's `tpc` — both participants' tokens must carry the
    # same value to land in the same session.
    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="telehealth_room")
    room_name = models.CharField(max_length=100, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Room {self.room_name} (appointment #{self.appointment_id})"


class ScribeTranscript(models.Model):
    # One per appointment. transcript_text comes from the uploaded call audio
    # (see telehealth.openai_client.transcribe_audio); notes_text is the
    # clinical-note draft synthesized from it (synthesize_notes) — both start
    # blank and are filled in by their respective /scribe endpoints.
    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="scribe_transcript")
    transcript_text = models.TextField(blank=True)
    notes_text = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Scribe transcript (appointment #{self.appointment_id})"

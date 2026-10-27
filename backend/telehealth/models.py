from django.db import models
from appointments.models import Appointment


class TelehealthRoom(models.Model):
    # One LiveKit room per appointment, created lazily on the first /token
    # request (by whichever side joins first) and torn down when the meet
    # ends (see telehealth.services.delete_room_for_appointment, called from
    # appointments.api end_meet / update_status). room_name is the LiveKit
    # room name — both participants' tokens must carry the same value to
    # land in the same room.
    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="telehealth_room")
    room_name = models.CharField(max_length=100, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Room {self.room_name} (appointment #{self.appointment_id})"


class ScribeTranscript(models.Model):
    # One per appointment. transcript_text comes from the call audio (stored
    # as ScribeAudioPart segments, transcribed by telehealth/scribe_jobs.py in
    # the background); notes_text is the clinical-note draft synthesized from
    # it. `status` tracks that background job.
    class Status(models.TextChoices):
        PROCESSING = "processing", "Processing"
        READY = "ready", "Ready"
        FAILED = "failed", "Failed"

    appointment = models.OneToOneField(Appointment, on_delete=models.CASCADE, related_name="scribe_transcript")
    transcript_text = models.TextField(blank=True)
    notes_text = models.TextField(blank=True)
    # READY for rows from before background processing existed.
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.READY)
    # A sentence for the doctor when status is FAILED (details go to the log).
    error_message = models.CharField(max_length=300, blank=True)
    parts_total = models.PositiveSmallIntegerField(default=0)
    parts_done = models.PositiveSmallIntegerField(default=0)
    processing_started_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Scribe transcript (appointment #{self.appointment_id})"


class ScribeAudioPart(models.Model):
    # The call is recorded in ~10-minute segments, each a complete audio file
    # uploaded during the call (so a long consultation is never one huge
    # file, and a dropped connection doesn't lose what came before). `session`
    # is one recording run in the browser (a rejoin starts another); segments
    # are transcribed in order of session, then index. Deleted once the notes
    # are drafted, or when a new meeting starts.
    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="scribe_parts")
    session = models.CharField(max_length=64)
    index = models.PositiveSmallIntegerField()
    audio = models.FileField(upload_to="scribe_audio/")
    content_type = models.CharField(max_length=100, blank=True)
    size = models.PositiveIntegerField(default=0)
    # Kept per segment, so "Try again" after a failure only redoes the
    # segments that didn't finish.
    transcript_text = models.TextField(blank=True)
    transcribed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "index"]
        constraints = [
            models.UniqueConstraint(fields=["appointment", "session", "index"], name="unique_scribe_part")
        ]

    def __str__(self):
        return f"Scribe audio {self.session}#{self.index} (appointment #{self.appointment_id})"

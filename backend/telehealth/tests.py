import json
import shutil
import tempfile
from unittest.mock import MagicMock, patch

import jwt
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment

from .models import ScribeAudioPart, ScribeTranscript, TelehealthRoom

SCRIBE_MEDIA = tempfile.mkdtemp(prefix="t2d-scribe-test-")


def _openai(transcripts=None, notes='{"chief_complaint": "Cough", "diagnosis": "URTI", "allergies": "", "notes": "S: cough"}',
            fail_diarize=None):
    """A stand-in for requests.post against OpenAI: transcriptions answer
    with the next text from `transcripts` (diarized JSON, or whisper text),
    chat completions answer restoration with the input and notes with
    `notes`. `fail_diarize` (an exception) is raised by the diarization
    model to test the whisper fallback."""
    queue = list(transcripts or ["Physician: How long have you had the cough?\nPatient: Two days now, doctor."])

    def post(url, **kwargs):
        if url.endswith("/audio/transcriptions"):
            model = kwargs["data"]["model"]
            if model != "whisper-1" and fail_diarize is not None:
                raise fail_diarize
            # A segment whose audio is itself text ("A: ...") transcribes to
            # that text, so concurrent segments always get their own words.
            content = kwargs["files"]["file"][1]
            spoken = content.decode("utf-8", "ignore") if isinstance(content, bytes) else ""
            text = spoken if ": " in spoken else (queue.pop(0) if queue else "")
            if model == "whisper-1":
                return MagicMock(ok=True, json=lambda: {"text": text})
            lines = [line.split(": ", 1) for line in text.splitlines() if line]
            return MagicMock(ok=True, json=lambda: {"segments": [{"speaker": who, "text": what} for who, what in lines]})
        messages = kwargs["json"]["messages"]
        if kwargs["json"].get("response_format"):
            return MagicMock(ok=True, json=lambda: {"choices": [{"message": {"content": notes}}]})
        return MagicMock(ok=True, json=lambda: {"choices": [{"message": {"content": messages[-1]["content"]}}]})

    return post

SESSION_NAME = "t2d-appt-1"


def _decode(token):
    return jwt.decode(token, settings.LIVEKIT_API_SECRET, algorithms=["HS256"])


def _auth_header(user):
    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


class CallTokenEndpointTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc1", email="doc1@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat1", email="pat1@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.stranger_user = User.objects.create_user(
            username="pat2", email="pat2@test.com", password="pass1234",
            first_name="Alan", last_name="Turing", role=User.Role.PATIENT,
        )
        Patient.objects.create(user=self.stranger_user)

        self.appointment = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="general",
            schedule_date=timezone.now().date(),
            schedule_time=timezone.now().time(),
            duration_minutes=30,
            is_paid=True,
            status=Appointment.Status.IN_PROGRESS,
        )

    def test_doctor_gets_room_token_and_creates_room(self):
        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["room_name"], SESSION_NAME)
        self.assertEqual(data["livekit_url"], settings.LIVEKIT_URL)
        self.assertEqual(data["identity"], f"user-{self.doctor_user.id}")
        self.assertTrue(data["is_owner"])
        self.assertTrue(TelehealthRoom.objects.filter(appointment=self.appointment).exists())

        claims = _decode(data["token"])
        self.assertEqual(claims["iss"], settings.LIVEKIT_API_KEY)
        self.assertEqual(claims["sub"], f"user-{self.doctor_user.id}")
        self.assertEqual(claims["name"], "Ada Lovelace")
        self.assertEqual(claims["video"]["room"], SESSION_NAME)
        self.assertTrue(claims["video"]["roomJoin"])
        self.assertTrue(claims["video"]["roomAdmin"])

    def test_patient_reuses_room_the_doctor_already_created(self):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name=SESSION_NAME)

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.patient_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["room_name"], SESSION_NAME)
        self.assertFalse(data["is_owner"])
        # Still exactly one room row — the patient reused the doctor's, rather
        # than creating a second one with a different session name.
        self.assertEqual(TelehealthRoom.objects.filter(appointment=self.appointment).count(), 1)

        claims = _decode(data["token"])
        self.assertEqual(claims["video"]["room"], SESSION_NAME)
        self.assertFalse(claims["video"]["roomAdmin"])

    def test_connection_test_token_is_for_a_private_room(self):
        resp = self.client.post(
            "/api/telehealth/connection-test/token",
            **_auth_header(self.patient_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["room_name"], f"t2d-conntest-{self.patient_user.id}")
        self.assertFalse(data["is_owner"])
        # Never an appointment's room, and no room row left behind.
        self.assertNotEqual(data["room_name"], SESSION_NAME)
        self.assertFalse(TelehealthRoom.objects.exists())

        claims = _decode(data["token"])
        self.assertEqual(claims["video"]["room"], f"t2d-conntest-{self.patient_user.id}")
        self.assertFalse(claims["video"]["roomAdmin"])

    def test_connection_test_token_requires_login(self):
        resp = self.client.post("/api/telehealth/connection-test/token")
        self.assertEqual(resp.status_code, 401)

    def test_stranger_cannot_get_a_token(self):
        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.stranger_user),
        )
        self.assertEqual(resp.status_code, 404)

    def test_token_rejected_before_meet_started(self):
        self.appointment.status = Appointment.Status.CONFIRMED
        self.appointment.save()

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)

    def test_unauthenticated_request_is_rejected(self):
        resp = self.client.post(f"/api/telehealth/appointments/{self.appointment.id}/token")
        self.assertEqual(resp.status_code, 401)

    @patch("telehealth.services.settings.LIVEKIT_API_SECRET", "")
    def test_token_endpoint_fails_gracefully_when_livekit_is_unconfigured(self):
        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 503)
        # Room row creation is idempotent and happens before signing, so a
        # failed/retried token request doesn't leave things inconsistent.
        self.assertTrue(TelehealthRoom.objects.filter(appointment=self.appointment).exists())

    def test_end_meet_deletes_the_room(self):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name=SESSION_NAME)

        resp = self.client.patch(
            f"/api/appointments/{self.appointment.id}/end-meet",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        self.assertFalse(TelehealthRoom.objects.filter(appointment=self.appointment).exists())

    def test_cancelling_an_in_progress_appointment_deletes_the_room(self):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name=SESSION_NAME)

        resp = self.client.patch(
            f"/api/appointments/{self.appointment.id}/status",
            data=json.dumps({"status": "cancelled", "reason": "Doctor emergency"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        self.assertFalse(TelehealthRoom.objects.filter(appointment=self.appointment).exists())


    def test_doctor_and_patient_with_the_same_name_get_different_identities(self):
        # LiveKit disconnects a participant when the same identity connects
        # again, so sharing a name must not mean sharing an identity.
        User.objects.filter(pk=self.patient_user.pk).update(first_name="Ada", last_name="Lovelace")
        url = f"/api/telehealth/appointments/{self.appointment.id}/token"
        doctor = _decode(self.client.post(url, **_auth_header(self.doctor_user)).json()["token"])
        patient = _decode(self.client.post(url, **_auth_header(self.patient_user)).json()["token"])
        self.assertNotEqual(doctor["sub"], patient["sub"])
        self.assertEqual(doctor["name"], patient["name"])


class ScribeEndpointTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc2", email="doc2@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat3", email="pat3@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.appointment = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="general",
            schedule_date=timezone.now().date(),
            schedule_time=timezone.now().time(),
            duration_minutes=30,
            is_paid=True,
            status=Appointment.Status.IN_PROGRESS,
            ai_scribe_consent=Appointment.ScribeConsent.ACCEPTED,
        )

    def _audio_file(self):
        return SimpleUploadedFile("call.webm", b"fake-audio-bytes", content_type="audio/webm")

    @override_settings(SCRIBE_JOBS_INLINE=True, MEDIA_ROOT=SCRIBE_MEDIA)
    @patch("telehealth.openai_client.requests.post")
    def test_doctor_uploads_audio_and_gets_transcript(self, mock_post):
        mock_post.side_effect = _openai(["A: Patient says they feel better today."])

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "ready")
        self.assertEqual(data["transcript_text"], "Physician: Patient says they feel better today.")
        self.assertIn("URTI", data["notes_text"])

    @override_settings(SCRIBE_JOBS_INLINE=True, MEDIA_ROOT=SCRIBE_MEDIA)
    @patch("telehealth.openai_client.requests.post")
    def test_reuploading_audio_replaces_the_transcript(self, mock_post):
        ScribeTranscript.objects.create(appointment=self.appointment, transcript_text="old transcript")
        mock_post.side_effect = _openai(["A: a brand new transcript for this call"])

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(ScribeTranscript.objects.count(), 1)
        self.assertEqual(resp.json()["transcript_text"], "Physician: a brand new transcript for this call")

    def test_upload_rejected_before_meet_started(self):
        self.appointment.status = Appointment.Status.CONFIRMED
        self.appointment.save()

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)

    def test_upload_rejected_without_scribe_consent(self):
        self.appointment.ai_scribe_consent = Appointment.ScribeConsent.DECLINED
        self.appointment.save()

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 403)

    def test_patient_cannot_upload_audio(self):
        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 403)

    @patch("telehealth.openai_client.requests")
    def test_doctor_generates_notes_from_stored_transcript(self, mock_requests):
        ScribeTranscript.objects.create(
            appointment=self.appointment, transcript_text="Doctor: how are you feeling?"
        )
        mock_requests.post.return_value = MagicMock(
            ok=True,
            json=lambda: {"choices": [{"message": {"content": "Patient reported:\n- feeling fine"}}]},
        )

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/notes",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["notes_text"], "Patient reported:\n- feeling fine")
        transcript = ScribeTranscript.objects.get(appointment=self.appointment)
        self.assertEqual(transcript.notes_text, "Patient reported:\n- feeling fine")

    def test_notes_generation_requires_a_transcript_first(self):
        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/notes",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)

    def test_get_scribe_transcript(self):
        ScribeTranscript.objects.create(
            appointment=self.appointment, transcript_text="hello", notes_text="notes here"
        )

        resp = self.client.get(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["transcript_text"], "hello")
        self.assertEqual(data["notes_text"], "notes here")

    def test_get_scribe_transcript_404_when_none_exists(self):
        resp = self.client.get(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 404)

    def test_delete_scribe_for_appointment(self):
        from telehealth.services import delete_scribe_for_appointment

        ScribeTranscript.objects.create(
            appointment=self.appointment, transcript_text="hello", notes_text="notes here"
        )
        self.assertEqual(ScribeTranscript.objects.filter(appointment=self.appointment).count(), 1)
        delete_scribe_for_appointment(self.appointment)
        self.assertEqual(ScribeTranscript.objects.filter(appointment=self.appointment).count(), 0)



@override_settings(SCRIBE_JOBS_INLINE=True, MEDIA_ROOT=SCRIBE_MEDIA)
class ScribeSegmentedProcessingTests(TestCase):
    """Long calls: audio uploaded in segments during the call, transcribed
    and drafted in the background (here: inline), with progress, retries and
    plain-language errors."""

    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="segdoc", email="segdoc@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(
            username="segpat", email="segpat@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        self.appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="general",
            schedule_date=timezone.now().date(), schedule_time=timezone.now().time(),
            duration_minutes=30, is_paid=True, status=Appointment.Status.IN_PROGRESS,
            ai_scribe_consent=Appointment.ScribeConsent.ACCEPTED,
        )
        self.base = f"/api/telehealth/appointments/{self.appointment.id}/scribe"

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(SCRIBE_MEDIA, ignore_errors=True)

    def _part(self, index, session="session-aaaa-1111", content=b"segment-audio", user=None):
        return self.client.post(
            f"{self.base}/parts",
            data={"session": session, "index": index,
                  "file": SimpleUploadedFile(f"part-{index}.webm", content, content_type="audio/webm")},
            **_auth_header(user or self.doctor_user),
        )

    def _process(self):
        return self.client.post(f"{self.base}/process", **_auth_header(self.doctor_user))

    @patch("telehealth.openai_client.requests.post")
    def test_segments_are_transcribed_in_order_and_notes_drafted(self, mock_post):
        mock_post.side_effect = _openai()
        spoken = ["A: part one, how are you feeling today", "A: part two, any fever at night", "A: part three, we will start treatment"]
        for i in range(3):
            self.assertEqual(self._part(i, content=spoken[i].encode()).status_code, 200)
        data = self._process().json()
        self.assertEqual(data["status"], "ready")
        self.assertEqual((data["parts_total"], data["parts_done"]), (3, 3))
        lines = data["transcript_text"].splitlines()
        self.assertEqual([line.split(", ")[0] for line in lines], ["Physician: part one", "Physician: part two", "Physician: part three"])
        self.assertIn("URTI", data["notes_text"])
        # The audio is deleted once the notes are drafted.
        self.assertFalse(ScribeAudioPart.objects.filter(appointment=self.appointment).exists())

    @patch("telehealth.openai_client.requests.post")
    def test_a_rejoin_keeps_the_earlier_session_first(self, mock_post):
        mock_post.side_effect = _openai()
        self._part(0, session="first-session-1", content=b"A: before the dropped connection here")
        self._part(0, session="second-session-2", content=b"A: after rejoining the call again")
        text = self._process().json()["transcript_text"]
        self.assertLess(text.index("before the dropped"), text.index("after rejoining"))

    @patch("telehealth.openai_client.requests.post")
    def test_diarization_timeout_falls_back_to_whisper(self, mock_post):
        import requests
        mock_post.side_effect = _openai(["Patient: my throat hurts when swallowing food"], fail_diarize=requests.Timeout("read timed out"))
        self._part(0)
        data = self._process().json()
        self.assertEqual(data["status"], "ready")
        self.assertIn("my throat hurts", data["transcript_text"])

    @patch("telehealth.openai_client.requests.post")
    def test_failure_is_explained_and_retry_redoes_only_failed_segments(self, mock_post):
        import requests
        calls = {"n": 0}
        ok = _openai(["A: first segment is fine and long enough", "A: second segment works on retry ok"])

        def flaky(url, **kwargs):
            if url.endswith("/audio/transcriptions"):
                calls["n"] += 1
                if calls["n"] in (2, 3):  # segment 2 times out on both models
                    raise requests.Timeout("HTTPSConnectionPool(host='api.openai.com', port=443): Read timed out.")
            return ok(url, **kwargs)

        mock_post.side_effect = flaky
        self._part(0)
        self._part(1)
        failed = self._process().json()
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(failed["error_message"], "The transcription service took too long to respond. Press Try again in a moment.")
        self.assertNotIn("HTTPSConnectionPool", failed["error_message"])
        self.assertEqual(ScribeAudioPart.objects.filter(appointment=self.appointment, transcribed=True).count(), 1)

        transcribe_calls_before = calls["n"]
        retried = self._process().json()
        self.assertEqual(retried["status"], "ready")
        self.assertEqual(calls["n"] - transcribe_calls_before, 1)  # only the failed segment again

    @patch("telehealth.openai_client.requests.post")
    def test_silent_call_is_reported(self, mock_post):
        mock_post.side_effect = _openai(["A: hi"])
        self._part(0)
        data = self._process().json()
        self.assertEqual((data["status"], data["error_message"]), ("failed", "No audible conversation was detected in this call."))

    def test_limits_and_permissions(self):
        self.assertEqual(self._part(24).status_code, 400)  # past 4 hours
        self.assertEqual(self._part(0, session="bad id!").status_code, 400)
        self.assertEqual(self._part(0, content=b"").status_code, 400)
        self.assertEqual(self._part(0, user=self.patient_user).status_code, 403)
        self.assertEqual(self._process().status_code, 400)  # nothing uploaded yet
        self.appointment.ai_scribe_consent = Appointment.ScribeConsent.DECLINED
        self.appointment.save()
        self.assertEqual(self._part(0).status_code, 403)

    def test_reuploading_a_segment_replaces_it(self):
        self._part(0, content=b"first try")
        self._part(0, content=b"second try")
        parts = ScribeAudioPart.objects.filter(appointment=self.appointment)
        self.assertEqual(parts.count(), 1)
        with parts.first().audio.open("rb") as fh:
            self.assertEqual(fh.read(), b"second try")

    def test_interrupted_job_is_reported_as_failed(self):
        from datetime import timedelta
        ScribeTranscript.objects.create(
            appointment=self.appointment, status=ScribeTranscript.Status.PROCESSING,
            processing_started_at=timezone.now() - timedelta(hours=2),
        )
        data = self.client.get(self.base, **_auth_header(self.doctor_user)).json()
        self.assertEqual((data["status"], data["error_message"]), ("failed", "Transcription was interrupted. Press Try again."))

    def test_new_meeting_clears_stored_audio(self):
        from telehealth.services import delete_scribe_for_appointment
        self._part(0)
        delete_scribe_for_appointment(self.appointment)
        self.assertFalse(ScribeAudioPart.objects.filter(appointment=self.appointment).exists())

    def test_withdrawn_consent_deletes_uploaded_audio(self):
        self._part(0)
        resp = self.client.patch(
            f"/api/appointments/{self.appointment.id}/scribe-consent",
            data={"consent": "declined"}, content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(ScribeAudioPart.objects.filter(appointment=self.appointment).exists())

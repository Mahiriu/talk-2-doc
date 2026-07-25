import json
from unittest.mock import MagicMock, patch

import requests as real_requests
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment

from .models import ScribeTranscript, TelehealthRoom

ROOM_URL = "https://t2d.daily.co/t2d-appt-1"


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

    @patch("telehealth.services.requests")
    def test_doctor_gets_room_token_and_creates_room(self, mock_requests):
        mock_requests.get.return_value = MagicMock(status_code=404)
        mock_requests.post.side_effect = [
            MagicMock(json=lambda: {"name": "t2d-appt-1", "url": ROOM_URL}, raise_for_status=lambda: None),
            MagicMock(json=lambda: {"token": "fake-doctor-token"}, raise_for_status=lambda: None),
        ]

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["room_url"], ROOM_URL)
        self.assertEqual(data["room_name"], "t2d-appt-1")
        self.assertEqual(data["token"], "fake-doctor-token")
        self.assertTrue(data["is_owner"])
        self.assertTrue(TelehealthRoom.objects.filter(appointment=self.appointment).exists())

    @patch("telehealth.services.requests")
    def test_patient_reuses_room_the_doctor_already_created(self, mock_requests):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name="t2d-appt-1", room_url=ROOM_URL)
        mock_requests.post.return_value = MagicMock(json=lambda: {"token": "fake-patient-token"}, raise_for_status=lambda: None)

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/token",
            **_auth_header(self.patient_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["room_url"], ROOM_URL)
        self.assertEqual(data["room_name"], "t2d-appt-1")
        self.assertFalse(data["is_owner"])
        # Room already had a URL cached, so no Daily lookup/creation call was needed.
        mock_requests.get.assert_not_called()
        mock_requests.post.assert_called_once()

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

    @patch("telehealth.services.requests")
    def test_end_meet_deletes_the_daily_room(self, mock_requests):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name="t2d-appt-1", room_url=ROOM_URL)
        mock_requests.delete.return_value = MagicMock(status_code=200)

        resp = self.client.patch(
            f"/api/appointments/{self.appointment.id}/end-meet",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        mock_requests.delete.assert_called_once()
        self.assertFalse(TelehealthRoom.objects.filter(appointment=self.appointment).exists())

    @patch("telehealth.services.requests")
    def test_end_meet_still_succeeds_if_daily_delete_fails(self, mock_requests):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name="t2d-appt-1", room_url=ROOM_URL)
        mock_requests.RequestException = real_requests.RequestException
        mock_requests.delete.side_effect = real_requests.RequestException("network down")

        resp = self.client.patch(
            f"/api/appointments/{self.appointment.id}/end-meet",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        self.assertFalse(TelehealthRoom.objects.filter(appointment=self.appointment).exists())

    @patch("telehealth.services.requests")
    def test_cancelling_an_in_progress_appointment_deletes_the_daily_room(self, mock_requests):
        TelehealthRoom.objects.create(appointment=self.appointment, room_name="t2d-appt-1", room_url=ROOM_URL)
        mock_requests.delete.return_value = MagicMock(status_code=200)

        resp = self.client.patch(
            f"/api/appointments/{self.appointment.id}/status",
            data=json.dumps({"status": "cancelled", "reason": "Doctor emergency"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        mock_requests.delete.assert_called_once()
        self.assertFalse(TelehealthRoom.objects.filter(appointment=self.appointment).exists())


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
        )

    def _audio_file(self):
        return SimpleUploadedFile("call.webm", b"fake-audio-bytes", content_type="audio/webm")

    @patch("telehealth.openai_client.requests")
    def test_doctor_uploads_audio_and_gets_transcript(self, mock_requests):
        mock_requests.post.return_value = MagicMock(
            json=lambda: {"text": "Patient says they feel better."},
            raise_for_status=lambda: None,
        )

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["transcript_text"], "Patient says they feel better.")
        self.assertEqual(data["notes_text"], "")
        transcript = ScribeTranscript.objects.get(appointment=self.appointment)
        self.assertEqual(transcript.transcript_text, "Patient says they feel better.")

    @patch("telehealth.openai_client.requests")
    def test_reuploading_audio_replaces_the_transcript(self, mock_requests):
        ScribeTranscript.objects.create(appointment=self.appointment, transcript_text="old transcript")
        mock_requests.post.return_value = MagicMock(
            json=lambda: {"text": "new transcript"}, raise_for_status=lambda: None,
        )

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(ScribeTranscript.objects.count(), 1)
        self.assertEqual(resp.json()["transcript_text"], "new transcript")

    def test_upload_rejected_before_meet_started(self):
        self.appointment.status = Appointment.Status.CONFIRMED
        self.appointment.save()

        resp = self.client.post(
            f"/api/telehealth/appointments/{self.appointment.id}/scribe/transcript",
            data={"file": self._audio_file()},
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)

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
            json=lambda: {"choices": [{"message": {"content": "Patient reported:\n- feeling fine"}}]},
            raise_for_status=lambda: None,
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

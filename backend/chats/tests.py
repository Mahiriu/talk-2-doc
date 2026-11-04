import io
import shutil
import tempfile
from datetime import date, time, timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from ninja_jwt.tokens import RefreshToken
from PIL import Image

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment
from chats.models import ChatMessage, ChatThread, ChatParticipant
from doctors.models import ConsultationRate
from notifications.models import Notification

MEDIA = tempfile.mkdtemp()


def _auth(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


def _png(name="photo.png"):
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), "teal").save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


@override_settings(MEDIA_ROOT=MEDIA)
class ChatAttachmentTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc_chat", email="doc_chat@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(
            username="pat_chat", email="pat_chat@test.com", password="pass1234",
            first_name="Jane", last_name="Doe", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        rate = ConsultationRate.objects.create(doctor=self.doctor, label="Checkup", rate_amount=500, duration_minutes=30)
        self.appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_rate=rate, consultation_type="Checkup",
            schedule_date=date.today(), schedule_time=time(10, 0), duration_minutes=30,
            consultation_fee=500, currency="PHP", status=Appointment.Status.CONFIRMED, is_paid=True,
        )
        resp = self.client.post(
            "/api/chats/threads", data={"recipient_id": self.doctor_user.id},
            content_type="application/json", **_auth(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.thread_id = resp.json()["id"]

    def _send(self, upload, user=None, text=""):
        return self.client.post(
            f"/api/chats/threads/{self.thread_id}/attachments",
            data={"file": upload, "message_text": text},
            **_auth(user or self.patient_user),
        )

    def test_send_photo_is_media_with_a_link(self):
        resp = self._send(_png(), text="Here's the rash")
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertEqual(data["attachment_kind"], "media")
        self.assertEqual(data["attachment_type"], "image/png")
        self.assertEqual(data["attachment_name"], "photo.png")
        self.assertEqual(data["message_text"], "Here's the rash")
        self.assertTrue(data["attachment_url"])
        # stored under a random name, not the original one
        self.assertNotIn("photo", ChatMessage.objects.get(id=data["id"]).attachment.name)
        note = Notification.objects.filter(recipient=self.doctor_user).latest("id")
        self.assertIn("sent you a photo", note.body)

    def test_send_pdf_is_a_file_and_doctor_can_send_too(self):
        pdf = SimpleUploadedFile("lab results.pdf", b"%PDF-1.4 test", content_type="application/pdf")
        resp = self._send(pdf, user=self.doctor_user)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["attachment_kind"], "file")
        self.assertEqual(resp.json()["attachment_type"], "application/pdf")

    def test_disallowed_type_is_refused(self):
        resp = self._send(SimpleUploadedFile("tool.exe", b"MZ....", content_type="application/octet-stream"))
        self.assertEqual(resp.status_code, 400)
        self.assertIn("can't be sent", resp.json()["detail"])

    def test_too_big_is_refused(self):
        big = SimpleUploadedFile("big.pdf", b"x" * (15 * 1024 * 1024 + 1), content_type="application/pdf")
        resp = self._send(big)
        self.assertEqual(resp.status_code, 400)
        self.assertIn("15 MB", resp.json()["detail"])

    def test_fake_picture_is_refused(self):
        resp = self._send(SimpleUploadedFile("photo.jpg", b"not really a jpeg", content_type="image/jpeg"))
        self.assertEqual(resp.status_code, 400)
        self.assertIn("couldn't be opened", resp.json()["detail"])

    def test_empty_file_is_refused(self):
        resp = self._send(SimpleUploadedFile("notes.txt", b"", content_type="text/plain"))
        self.assertEqual(resp.status_code, 400)

    def test_outsider_cannot_send(self):
        outsider = User.objects.create_user(
            username="other", email="other@test.com", password="pass1234", role=User.Role.PATIENT,
        )
        resp = self._send(_png(), user=outsider)
        self.assertEqual(resp.status_code, 404)

    def test_closed_conversation_refuses_new_files_but_shared_stays_readable(self):
        self._send(_png())
        Appointment.objects.filter(id=self.appointment.id).update(schedule_date=date.today() - timedelta(days=30))
        resp = self._send(_png())
        self.assertEqual(resp.status_code, 403)
        shared = self.client.get(f"/api/chats/threads/{self.thread_id}/shared", **_auth(self.patient_user))
        self.assertEqual(shared.status_code, 200)
        self.assertEqual(len(shared.json()["media"]), 1)

    def test_shared_splits_media_files_and_links(self):
        self._send(_png())
        self._send(SimpleUploadedFile("clip.mp4", b"\x00\x00\x00\x18ftypmp42", content_type="video/mp4"))
        self._send(SimpleUploadedFile("report.docx", b"PK docx", content_type="application/octet-stream"), user=self.doctor_user)
        self.client.post(
            f"/api/chats/threads/{self.thread_id}/messages",
            data={"message_text": "See https://example.com/guide. And (https://who.int/x)!"},
            content_type="application/json", **_auth(self.doctor_user),
        )
        resp = self.client.get(f"/api/chats/threads/{self.thread_id}/shared", **_auth(self.patient_user))
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(sorted(m["attachment_type"] for m in data["media"]), ["image/png", "video/mp4"])
        self.assertEqual([f["attachment_name"] for f in data["files"]], ["report.docx"])
        self.assertEqual([l["url"] for l in data["links"]], ["https://example.com/guide", "https://who.int/x"])

    def test_messages_list_includes_attachment_details(self):
        self._send(_png(), text="caption")
        resp = self.client.get(f"/api/chats/threads/{self.thread_id}/messages", **_auth(self.doctor_user))
        item = resp.json()["items"][0]
        self.assertEqual(item["attachment_kind"], "media")
        self.assertEqual(item["message_text"], "caption")

    def test_plain_text_messages_still_work(self):
        resp = self.client.post(
            f"/api/chats/threads/{self.thread_id}/messages",
            data={"message_text": "Hello"}, content_type="application/json", **_auth(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIsNone(resp.json()["attachment_url"])
        self.assertIsNone(resp.json()["attachment_kind"])

    def _say(self, user, text, **extra):
        return self.client.post(
            f"/api/chats/threads/{self.thread_id}/messages",
            data={"message_text": text, **extra}, content_type="application/json", **_auth(user),
        )

    def test_each_side_sees_its_own_messages_as_mine(self):
        self._say(self.patient_user, "Hello po doc")
        self._say(self.doctor_user, "Yes po")
        for user, mine in ((self.patient_user, "Hello po doc"), (self.doctor_user, "Yes po")):
            items = self.client.get(f"/api/chats/threads/{self.thread_id}/messages", **_auth(user)).json()["items"]
            self.assertEqual([m["message_text"] for m in items if m["is_mine"]], [mine])

    def test_send_refused_when_page_is_signed_in_as_someone_else(self):
        # The page still shows the patient, but the browser's session is now the doctor's.
        resp = self._say(self.doctor_user, "Hello po doc", sender_id=self.patient_user.id)
        self.assertEqual(resp.status_code, 409)
        resp = self.client.post(
            f"/api/chats/threads/{self.thread_id}/attachments",
            data={"file": _png(), "sender_id": self.patient_user.id}, **_auth(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 409)
        self.assertFalse(ChatMessage.objects.exists())

        resp = self._say(self.patient_user, "Hello po doc", sender_id=self.patient_user.id)
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["is_mine"])
        self.assertEqual(ChatMessage.objects.get().sender, self.patient_user)

    def test_doctor_status_changes_never_change_who_sent_what(self):
        self._say(self.patient_user, "Hello po doc")
        self._say(self.doctor_user, "Yes po")

        def assert_senders_kept():
            self.assertEqual(
                {m.message_text: m.sender_id for m in ChatMessage.objects.all()},
                {"Hello po doc": self.patient_user.id, "Yes po": self.doctor_user.id},
            )
            for user, mine in ((self.patient_user, "Hello po doc"), (self.doctor_user, "Yes po")):
                resp = self.client.get(f"/api/chats/threads/{self.thread_id}/messages", **_auth(user))
                if resp.status_code != 200:  # a suspended doctor is signed out, not shown the chat
                    self.assertEqual(user, self.doctor_user)
                    continue
                self.assertEqual([m["message_text"] for m in resp.json()["items"] if m["is_mine"]], [mine])

        # Payment methods turned off.
        resp = self.client.put(
            "/api/payments/payout-details",
            data={"methods": [{"method": m, "is_enabled": False} for m in ("gcash", "maya", "bank")]},
            content_type="application/json", **_auth(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        assert_senders_kept()

        # Doctor's license unverified, then the account itself.
        self.doctor.verification_status = False
        self.doctor.save()
        assert_senders_kept()
        self.doctor_user.is_verified = False
        self.doctor_user.save()
        assert_senders_kept()

        # Suspended.
        self.doctor_user.is_suspended = True
        self.doctor_user.save()
        assert_senders_kept()

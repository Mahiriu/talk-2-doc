import json
from datetime import date, time, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments import queue
from appointments.models import Appointment
from doctors.models import ConsultationRate, DoctorAvailability
from notifications.models import Notification
from payments.models import DoctorPayoutDetail, RefundRequest

S = Appointment.Status
# Refunds complete at once in simulation mode, which settles the status too.
ENDED = (S.CANCELLED, S.CANCELED_REFUNDED)


def _auth(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


@override_settings(PAYMENTS_MODE="simulation", QUEUE_EMAIL_INLINE=True,
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class ConsultNowQueueTests(TestCase):
    def setUp(self):
        self.doc_user = User.objects.create_user(
            username="qdoc", email="qdoc@test.com", password="x", first_name="Ana", last_name="Cruz",
            role=User.Role.DOCTOR, last_seen_at=timezone.now(),
        )
        self.doctor = Doctor.objects.create(user=self.doc_user, verification_status=True)
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)
        self.rate = ConsultationRate.objects.create(doctor=self.doctor, label="Quick", rate_amount=400, duration_minutes=20)
        ConsultationRate.objects.create(doctor=self.doctor, label="Long", rate_amount=900, duration_minutes=45)
        for day in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"):
            DoctorAvailability.objects.create(doctor=self.doctor, day_of_week=day, start_time=time(0, 0),
                                              end_time=time(23, 59), is_active=True)
        self.patients = []
        for i in range(3):
            u = User.objects.create_user(
                username=f"qpat{i}", email=f"qpat{i}@test.com", password="x", first_name=f"Pat{i}", last_name="Lee",
                role=User.Role.PATIENT, date_of_birth=date(1990, 1, 1),
            )
            Patient.objects.create(user=u)
            self.patients.append(u)

    # -- helpers ----------------------------------------------------------------
    def _open(self, **extra):
        return self.client.patch("/api/queue/doctor", data=json.dumps({"open": True, **extra}),
                                 content_type="application/json", **_auth(self.doc_user))

    def _join(self, user, concern="Fever since last night"):
        return self.client.post(f"/api/queue/doctors/{self.doctor.id}/join",
                                data=json.dumps({"consultation_type": concern}),
                                content_type="application/json", **_auth(user))

    def _pay(self, user, appt_id):
        payment_id = self.client.post(f"/api/payments/appointments/{appt_id}/checkout", **_auth(user)).json()["payment_id"]
        resp = self.client.post(f"/api/payments/{payment_id}/simulate", data=json.dumps({"outcome": "paid"}),
                                content_type="application/json", **_auth(user))
        self.assertEqual(resp.status_code, 200, resp.content)

    def _queued(self, user):
        resp = self._join(user)
        self.assertEqual(resp.status_code, 200, resp.content)
        appt_id = resp.json()["appointment_id"]
        self._pay(user, appt_id)
        return Appointment.objects.get(id=appt_id)

    def _call_next(self):
        return self.client.post("/api/queue/doctor/call-next", **_auth(self.doc_user))

    # -- opening ------------------------------------------------------------------
    def test_doctor_needs_payout_and_fee_to_open(self):
        DoctorPayoutDetail.objects.all().delete()
        resp = self._open()
        self.assertEqual(resp.status_code, 400)
        self.assertIn("payout", resp.json()["detail"])
        DoctorPayoutDetail.objects.create(doctor=self.doctor, method="gcash", is_enabled=True)
        self.assertTrue(self._open().json()["open"])

    def test_listing_shows_only_doctors_taking_walk_ins(self):
        ids = f"?ids={self.doctor.id}"
        self.assertEqual(self.client.get("/api/queue/open" + ids).json(), [])
        self._open()
        [row] = self.client.get("/api/queue/open" + ids).json()
        self.assertEqual((row["doctor_id"], row["waiting"]), (self.doctor.id, 0))
        info = self.client.get(f"/api/queue/doctors/{self.doctor.id}").json()
        self.assertEqual((info["accepting"], info["fee"], info["duration_minutes"]), (True, 400, 20))

    # -- joining ------------------------------------------------------------------
    def test_paying_puts_patients_in_line_first_paid_first_served(self):
        self._open()
        first = self._queued(self.patients[0])
        second = self._queued(self.patients[1])
        self.assertEqual((first.status, first.kind, first.consultation_fee), (S.QUEUED, "on_demand", 400))
        self.assertEqual(queue.position_of(first), 1)
        self.assertEqual(queue.position_of(second), 2)
        entry = self.client.get("/api/queue/mine", **_auth(self.patients[1])).json()
        self.assertEqual((entry["position"], entry["waiting"], entry["estimated_wait_minutes"]), (2, 2, 20))
        self.assertTrue(Notification.objects.filter(recipient=self.doc_user, title="New patient in your queue").exists())
        self.assertTrue(Notification.objects.filter(recipient=self.patients[1], title="You're in the queue").exists())
        # Shown with the patient's upcoming visits; not in the doctor's lists until called.
        upcoming = self.client.get("/api/appointments/?tab=upcoming", **_auth(self.patients[0])).json()["items"]
        self.assertEqual([a["status"] for a in upcoming], ["queued"])
        self.assertEqual(self.client.get("/api/appointments/", **_auth(self.doc_user)).json()["count"], 0)

    def test_joining_is_refused_when_closed_offline_full_or_already_queued(self):
        self.assertEqual(self._join(self.patients[0]).status_code, 409)  # closed
        self._open(queue_max=1)
        self._queued(self.patients[0])
        resp = self._join(self.patients[1])
        self.assertEqual(resp.status_code, 409)
        self.assertIn("full", resp.json()["detail"])
        self.client.patch("/api/queue/doctor", data=json.dumps({"queue_max": 5}), content_type="application/json",
                          **_auth(self.doc_user))
        self.assertIn("already waiting", self._join(self.patients[0]).json()["detail"])
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now() - timedelta(minutes=3))
        self.assertIn("isn't taking", self._join(self.patients[1]).json()["detail"])

    def test_a_join_in_checkout_holds_a_place_but_leaves_no_record_if_abandoned(self):
        self._open(queue_max=1)
        appt_id = self._join(self.patients[0]).json()["appointment_id"]
        self.assertIn("full", self._join(self.patients[1]).json()["detail"])
        self.client.delete(f"/api/appointments/{appt_id}/booking-hold", **_auth(self.patients[0]))
        self.assertFalse(Appointment.objects.filter(id=appt_id).exists())
        self.assertEqual(self._join(self.patients[1]).status_code, 200)

    def test_concern_is_required_and_limited(self):
        self._open()
        self.assertEqual(self._join(self.patients[0], "   ").status_code, 400)
        self.assertEqual(self._join(self.patients[0], "x" * 501).status_code, 400)

    def test_an_unpaid_join_does_not_block_booked_slots(self):
        self._open()
        self._join(self.patients[0])
        now = timezone.localtime()
        slots = self.client.get(f"/api/appointments/slots/?doctor={self.doctor.id}&date={now.date()}",
                                **_auth(self.patients[1])).json()
        self.assertEqual(slots, [])

    # -- leaving / removing ---------------------------------------------------------
    def test_leaving_refunds_and_does_not_use_a_cancellation(self):
        self._open()
        appt = self._queued(self.patients[0])
        resp = self.client.post(f"/api/queue/entries/{appt.id}/leave", **_auth(self.patients[0]))
        self.assertIn(resp.json()["status"], ENDED)
        self.assertEqual(RefundRequest.objects.get(appointment=appt).reason_code, "patient_cancelled")
        status = self.client.get("/api/appointments/cancellation-status", **_auth(self.patients[0])).json()
        self.assertEqual(status["used"], 0)
        self.assertTrue(Notification.objects.filter(recipient=self.doc_user, title="Patient left your queue").exists())

    def test_doctor_removes_with_a_reason(self):
        self._open()
        appt = self._queued(self.patients[0])
        url = f"/api/queue/doctor/entries/{appt.id}/remove"
        bad = self.client.post(url, data=json.dumps({"reason": " "}), content_type="application/json", **_auth(self.doc_user))
        self.assertEqual(bad.status_code, 400)
        ok = self.client.post(url, data=json.dumps({"reason": "Needs an in-person visit"}),
                              content_type="application/json", **_auth(self.doc_user))
        self.assertEqual(ok.json()["entries"], [])
        appt.refresh_from_db()
        self.assertIn(appt.status, ENDED)
        self.assertEqual(appt.refund_request.reason_code, "doctor_cancelled")

    # -- calling in -------------------------------------------------------------------
    def test_call_next_starts_the_first_patients_session(self):
        from django.core import mail
        self._open()
        first = self._queued(self.patients[0])
        second = self._queued(self.patients[1])
        resp = self._call_next()
        self.assertEqual(resp.json()["appointment_id"], first.id)
        first.refresh_from_db()
        self.assertEqual(first.status, S.IN_PROGRESS)
        self.assertIsNotNone(first.called_at)
        self.assertEqual(first.schedule_date, timezone.localdate())
        self.assertTrue(Notification.objects.filter(recipient=self.patients[0], title="It's your turn", is_urgent=True).exists())
        self.assertEqual([m.to for m in mail.outbox if "your turn" in m.subject], [["qpat0@test.com"]])
        self.assertEqual(queue.position_of(second), 1)
        # Busy with the first patient: can't call the next yet.
        busy = self._call_next()
        self.assertEqual(busy.status_code, 409)
        self.assertIn("current consultation", busy.json()["detail"])
        # The room works as for any appointment.
        detail = self.client.get(f"/api/appointments/{first.id}", **_auth(self.patients[0])).json()
        self.assertTrue(detail["room_available"])

    def test_bookings_come_first(self):
        self._open()
        self._queued(self.patients[0])
        soon = timezone.localtime() + timedelta(minutes=10)
        Appointment.objects.create(
            doctor=self.doctor, patient=self.patients[1].patient_profile, consultation_type="Booked",
            schedule_date=soon.date(), schedule_time=soon.time().replace(microsecond=0), duration_minutes=30,
            status=S.CONFIRMED, is_paid=True,
        )
        resp = self._call_next()
        self.assertEqual(resp.status_code, 409)
        self.assertIn("bookings come first", resp.json()["detail"])

    # -- automatic rules ----------------------------------------------------------------
    def test_called_patient_who_does_not_join_is_skipped_and_refunded(self):
        self._open()
        appt = self._queued(self.patients[0])
        self._call_next()
        Appointment.objects.filter(id=appt.id).update(called_at=timezone.now() - timedelta(minutes=6))
        entry = self.client.get(f"/api/queue/entries/{appt.id}", **_auth(self.patients[0])).json()
        self.assertIn(entry["status"], ENDED)
        self.assertIn("didn't join within 5 minutes", entry["cancellation_reason"])
        self.assertEqual(RefundRequest.objects.get(appointment_id=appt.id).reason_code, "booking_expired")
        self.assertTrue(Notification.objects.filter(recipient=self.doc_user, title="Patient skipped").exists())

    def test_a_patient_who_joined_is_never_skipped(self):
        self._open()
        appt = self._queued(self.patients[0])
        self._call_next()
        Appointment.objects.filter(id=appt.id).update(
            called_at=timezone.now() - timedelta(minutes=30), patient_joined_at=timezone.now(),
        )
        queue.sweep_queues()
        self.assertEqual(Appointment.objects.get(id=appt.id).status, S.IN_PROGRESS)

    def test_a_long_wait_expires(self):
        self._open()
        appt = self._queued(self.patients[0])
        Appointment.objects.filter(id=appt.id).update(queued_at=timezone.now() - timedelta(minutes=61))
        queue.sweep_queues()
        appt.refresh_from_db()
        self.assertIn(appt.status, ENDED)
        self.assertIn("past an hour", appt.cancellation_reason)

    def test_doctor_going_offline_closes_the_queue_and_refunds_everyone(self):
        self._open()
        waiting = [self._queued(p) for p in self.patients[:2]]
        hold_id = self._join(self.patients[2]).json()["appointment_id"]
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now() - timedelta(minutes=6))
        self.client.get("/api/queue/open?ids=%d" % self.doctor.id)
        self.doctor.refresh_from_db()
        self.assertFalse(self.doctor.queue_open)
        for appt in waiting:
            appt.refresh_from_db()
            self.assertIn(appt.status, ENDED)
            self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())
        self.assertFalse(Appointment.objects.filter(id=hold_id).exists())

    def test_closing_the_queue_refunds_waiting_patients(self):
        self._open()
        appt = self._queued(self.patients[0])
        resp = self.client.patch("/api/queue/doctor", data=json.dumps({"open": False}),
                                 content_type="application/json", **_auth(self.doc_user))
        self.assertFalse(resp.json()["open"])
        appt.refresh_from_db()
        self.assertIn(appt.status, ENDED)

    def test_paying_after_the_queue_closed_is_refunded_at_once(self):
        self._open()
        appt_id = self._join(self.patients[0]).json()["appointment_id"]
        payment_id = self.client.post(f"/api/payments/appointments/{appt_id}/checkout",
                                      **_auth(self.patients[0])).json()["payment_id"]
        Doctor.objects.filter(pk=self.doctor.pk).update(queue_open=False)
        self.client.post(f"/api/payments/{payment_id}/simulate", data=json.dumps({"outcome": "paid"}),
                         content_type="application/json", **_auth(self.patients[0]))
        appt = Appointment.objects.get(id=appt_id)
        self.assertIn(appt.status, ENDED)
        self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())

    def test_finished_queue_visit_feeds_the_wait_estimate(self):
        self._open()
        appt = self._queued(self.patients[0])
        self._call_next()
        start = timezone.now() - timedelta(minutes=12)
        Appointment.objects.filter(id=appt.id).update(
            status=S.COMPLETED, meeting_started_at=start, meeting_ended_at=start + timedelta(minutes=12),
        )
        self.assertEqual(queue.average_minutes(self.doctor), 12)

    def test_booking_form_details_are_saved_only_once_in_line(self):
        from medical_records.models import PatientHealthHistory
        self._open()
        user = self.patients[0]
        body = {"consultation_type": "Cough for a week", "date_of_birth": "1990-01-02", "gender": "Female",
                "health_history": {"allergies": "Aspirin", "nkda": False}}
        appt_id = self.client.post(f"/api/queue/doctors/{self.doctor.id}/join", data=json.dumps(body),
                                   content_type="application/json", **_auth(user)).json()["appointment_id"]
        user.refresh_from_db()
        self.assertEqual((str(user.date_of_birth), user.gender), ("1990-01-01", ""))
        self.assertFalse(PatientHealthHistory.objects.exists())
        self._pay(user, appt_id)
        user.refresh_from_db()
        self.assertEqual((str(user.date_of_birth), user.gender), ("1990-01-02", "Female"))
        self.assertEqual(PatientHealthHistory.objects.get(patient=user.patient_profile, doctor=self.doctor).allergies, "Aspirin")

    def test_details_are_not_saved_when_the_queue_closed_while_paying(self):
        from medical_records.models import PatientHealthHistory
        self._open()
        user = self.patients[0]
        body = {"consultation_type": "Cough", "gender": "Female", "health_history": {"allergies": "Aspirin"}}
        appt_id = self.client.post(f"/api/queue/doctors/{self.doctor.id}/join", data=json.dumps(body),
                                   content_type="application/json", **_auth(user)).json()["appointment_id"]
        Doctor.objects.filter(pk=self.doctor.pk).update(queue_open=False)
        self._pay(user, appt_id)
        user.refresh_from_db()
        self.assertEqual(user.gender, "")
        self.assertFalse(PatientHealthHistory.objects.exists())

    def test_doctor_is_told_why_the_queue_closed_on_its_own(self):
        self._open()
        self._queued(self.patients[0])
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now() - timedelta(minutes=6))
        queue.sweep_queues()
        note = Notification.objects.get(recipient=self.doc_user, title="Your queue was closed")
        self.assertIn("offline for 5 minutes", note.body)
        self.assertIn("1 waiting patient was refunded", note.body)
        self.assertTrue(note.is_urgent)
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now())
        data = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()
        self.assertFalse(data["open"])
        self.assertTrue(data["closed_by_system"])
        self.assertIn("offline for 5 minutes", data["closed_reason"])
        self.assertIsNotNone(data["closed_at"])
        # Opening again clears it.
        data = self._open().json()
        self.assertEqual((data["closed_reason"], data["closed_at"], data["closed_by_system"]), ("", None, False))

    def test_logging_out_closes_the_queue_with_its_own_reason(self):
        self._open()
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=None)
        queue.sweep_queues()
        self.doctor.refresh_from_db()
        self.assertEqual(self.doctor.queue_closed_reason, "Closed automatically because you logged out.")
        self.assertFalse(Notification.objects.get(recipient=self.doc_user, title="Your queue was closed").is_urgent)

    def test_closing_it_yourself_is_shown_but_not_notified(self):
        self._open()
        self._queued(self.patients[0])
        data = self.client.patch("/api/queue/doctor", data=json.dumps({"open": False}),
                                 content_type="application/json", **_auth(self.doc_user)).json()
        self.assertEqual(data["closed_reason"], "You closed the queue. 1 waiting patient was refunded.")
        self.assertFalse(data["closed_by_system"])
        self.assertFalse(Notification.objects.filter(recipient=self.doc_user, title="Your queue was closed").exists())

    def test_doctor_is_told_about_a_payment_after_the_queue_closed(self):
        self._open()
        appt_id = self._join(self.patients[0]).json()["appointment_id"]
        payment_id = self.client.post(f"/api/payments/appointments/{appt_id}/checkout",
                                      **_auth(self.patients[0])).json()["payment_id"]
        Doctor.objects.filter(pk=self.doctor.pk).update(queue_open=False)
        self.client.post(f"/api/payments/{payment_id}/simulate", data=json.dumps({"outcome": "paid"}),
                         content_type="application/json", **_auth(self.patients[0]))
        note = Notification.objects.get(recipient=self.doc_user, title="Payment after your queue closed")
        self.assertIn("Pat0 Lee", note.body)

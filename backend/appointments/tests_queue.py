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


@override_settings(PAYMENTS_MODE="simulation", QUEUE_EMAIL_INLINE=True,
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class OneScheduleTests(TestCase):
    """Bookings and walk-ins share one doctor's time (appointments/scheduling.py):
    every rule that depends on that time agrees with the others."""

    setUp = ConsultNowQueueTests.setUp
    _open = ConsultNowQueueTests._open
    _join = ConsultNowQueueTests._join
    _pay = ConsultNowQueueTests._pay
    _queued = ConsultNowQueueTests._queued
    _call_next = ConsultNowQueueTests._call_next

    def _booked(self, user, start, status=S.CONFIRMED, doctor=None):
        from payments.models import Payment
        local = timezone.localtime(start)
        appt = Appointment.objects.create(
            doctor=doctor or self.doctor, patient=user.patient_profile, consultation_type="Booked visit",
            schedule_date=local.date(), schedule_time=local.time().replace(microsecond=0), duration_minutes=30,
            status=status, is_paid=True, consultation_fee=400, paid_at=timezone.now(),
        )
        Payment.objects.create(appointment=appt, amount=40000, currency="PHP", status=Payment.Status.PAID,
                               mode="simulation", provider="simulation")
        return appt

    def _other_doctor(self):
        user = User.objects.create_user(
            username="qdoc2", email="qdoc2@test.com", password="x", first_name="Ben", last_name="Tan",
            role=User.Role.DOCTOR, last_seen_at=timezone.now(),
        )
        return Doctor.objects.create(user=user, verification_status=True)

    def _walk_in_live(self, user=None, joined=True):
        self._open()
        appt = self._queued(user or self.patients[0])
        self.assertEqual(self._call_next().status_code, 200)
        if joined:
            Appointment.objects.filter(id=appt.id).update(patient_joined_at=timezone.now(), patient_in_call=True, doctor_in_call=True)
        return Appointment.objects.get(id=appt.id)

    # -- one live session per doctor ----------------------------------------------------
    def test_a_doctor_cannot_start_a_booking_during_a_live_session(self):
        self._walk_in_live()
        booked = self._booked(self.patients[1], timezone.now() + timedelta(minutes=2))
        resp = self.client.patch(f"/api/appointments/{booked.id}/start-meet", **_auth(self.doc_user))
        self.assertEqual(resp.status_code, 409)
        self.assertIn("Finish your current consultation with Pat0 Lee", resp.json()["detail"])
        self.assertEqual(Appointment.objects.filter(doctor=self.doctor, status=S.IN_PROGRESS).count(), 1)

    def test_a_booking_can_start_once_the_session_is_over(self):
        walk = self._walk_in_live()
        booked = self._booked(self.patients[1], timezone.now() + timedelta(minutes=2))
        self.client.patch(f"/api/appointments/{walk.id}/end-meet", **_auth(self.doc_user))
        resp = self.client.patch(f"/api/appointments/{booked.id}/start-meet", **_auth(self.doc_user))
        self.assertEqual(resp.status_code, 200, resp.content)

    # -- a fair no-show rule -----------------------------------------------------------
    def test_a_doctor_in_a_session_is_not_a_no_show_and_the_patient_is_told(self):
        from appointments.services import mark_doctor_no_shows
        self._walk_in_live()
        booked = self._booked(self.patients[1], timezone.now() - timedelta(minutes=20))
        mark_doctor_no_shows(self.doctor)
        mark_doctor_no_shows(self.doctor)
        booked.refresh_from_db()
        self.assertEqual(booked.status, S.CONFIRMED)
        self.assertEqual(Notification.objects.filter(recipient=self.patients[1], title="Your doctor is running late").count(), 1)

    def test_the_grace_period_starts_when_the_session_ends(self):
        from appointments.services import mark_doctor_no_shows
        walk = self._walk_in_live()
        booked = self._booked(self.patients[1], timezone.now() - timedelta(minutes=20))
        self.client.patch(f"/api/appointments/{walk.id}/end-meet", **_auth(self.doc_user))
        mark_doctor_no_shows(self.doctor)
        booked.refresh_from_db()
        self.assertEqual(booked.status, S.CONFIRMED)  # just finished: still within the grace
        Appointment.objects.filter(id=walk.id).update(meeting_ended_at=timezone.now() - timedelta(minutes=16))
        mark_doctor_no_shows(self.doctor)
        booked.refresh_from_db()
        self.assertEqual(booked.status, S.DOCTOR_NO_SHOW)
        self.assertTrue(RefundRequest.objects.filter(appointment=booked).exists())

    def test_a_late_doctor_can_still_start_within_the_limit(self):
        from appointments.services import mark_doctor_no_shows
        walk = self._walk_in_live()
        booked = self._booked(self.patients[1], timezone.now() - timedelta(minutes=35))
        mark_doctor_no_shows(self.doctor)
        self.client.patch(f"/api/appointments/{walk.id}/end-meet", **_auth(self.doc_user))
        resp = self.client.patch(f"/api/appointments/{booked.id}/start-meet", **_auth(self.doc_user))
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_the_hard_limit_ends_the_wait_even_during_a_session(self):
        from appointments.services import mark_doctor_no_shows
        self._walk_in_live()
        booked = self._booked(self.patients[1], timezone.now() - timedelta(minutes=46))
        mark_doctor_no_shows(self.doctor)
        booked.refresh_from_db()
        self.assertEqual(booked.status, S.DOCTOR_NO_SHOW)

    def test_a_doctor_with_nothing_else_on_is_still_a_no_show_after_the_grace(self):
        from appointments.services import mark_doctor_no_shows
        booked = self._booked(self.patients[1], timezone.now() - timedelta(minutes=16))
        mark_doctor_no_shows(self.doctor)
        booked.refresh_from_db()
        self.assertEqual(booked.status, S.DOCTOR_NO_SHOW)

    # -- honest queue availability ------------------------------------------------------
    def test_a_fully_booked_doctor_takes_no_walk_ins(self):
        self._open()
        for i in range(4):
            self._booked(self.patients[2], timezone.now() + timedelta(minutes=5 + 30 * i))
        info = self.client.get(f"/api/queue/doctors/{self.doctor.id}").json()
        self.assertFalse(info["accepting"])
        self.assertIn("fully booked", info["not_accepting_reason"])
        self.assertEqual(self.client.get(f"/api/queue/open?ids={self.doctor.id}").json(), [])
        resp = self._join(self.patients[0])
        self.assertEqual(resp.status_code, 409)
        self.assertIn("fully booked", resp.json()["detail"])

    def test_the_wait_estimate_counts_upcoming_bookings(self):
        self._open()
        self._booked(self.patients[2], timezone.now() + timedelta(minutes=5))
        info = self.client.get(f"/api/queue/doctors/{self.doctor.id}").json()
        self.assertTrue(info["accepting"])
        self.assertGreaterEqual(info["estimated_wait_minutes"], 34)  # after the 30-minute booking in 5 minutes

    def test_a_walk_in_fits_a_gap_before_a_later_booking(self):
        self._open()
        self._booked(self.patients[2], timezone.now() + timedelta(minutes=40))
        info = self.client.get(f"/api/queue/doctors/{self.doctor.id}").json()
        self.assertEqual(info["estimated_wait_minutes"], 0)

    # -- checking the patient too ------------------------------------------------------
    def test_a_patient_in_a_consultation_cannot_join_a_queue(self):
        self._open()
        self._booked(self.patients[0], timezone.now() - timedelta(minutes=1), status=S.IN_PROGRESS, doctor=self._other_doctor())
        resp = self._join(self.patients[0])
        self.assertEqual(resp.status_code, 409)
        self.assertIn("in a consultation", resp.json()["detail"])

    def test_a_patient_with_a_booking_soon_cannot_join_a_queue(self):
        self._open()
        self._booked(self.patients[0], timezone.now() + timedelta(minutes=10), doctor=self._other_doctor())
        resp = self._join(self.patients[0])
        self.assertEqual(resp.status_code, 409)
        self.assertIn("booked consultation at", resp.json()["detail"])

    def test_a_booking_later_on_does_not_stop_a_patient_joining(self):
        self._open()
        self._booked(self.patients[0], timezone.now() + timedelta(hours=3), doctor=self._other_doctor())
        self.assertEqual(self._join(self.patients[0]).status_code, 200)

    def test_call_next_passes_over_a_patient_who_is_with_another_doctor(self):
        self._open()
        first = self._queued(self.patients[0])
        second = self._queued(self.patients[1])
        self._booked(self.patients[0], timezone.now() - timedelta(minutes=1), status=S.IN_PROGRESS, doctor=self._other_doctor())
        self.assertEqual(self._call_next().json()["appointment_id"], second.id)
        first.refresh_from_db()
        self.assertEqual(first.status, S.QUEUED)

    # -- a live session counts as busy -------------------------------------------------
    def test_a_time_during_a_session_running_over_is_not_offered(self):
        walk = self._walk_in_live()
        past = timezone.localtime() - timedelta(minutes=25)
        Appointment.objects.filter(id=walk.id).update(
            schedule_date=past.date(), schedule_time=past.time(), meeting_started_at=timezone.now() - timedelta(minutes=25),
        )
        now = timezone.localtime()
        soon = (now + timedelta(minutes=2)).time().replace(microsecond=0)
        resp = self.client.post("/api/appointments/", data=json.dumps({
            "doctor_id": self.doctor.id, "consultation_rate_id": self.rate.id, "consultation_type": "x",
            "schedule_date": str(now.date()), "schedule_time": soon.isoformat(),
        }), content_type="application/json", **_auth(self.patients[1]))
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["detail"], "This time slot is already booked")
        [slot] = self.client.get(f"/api/appointments/slots/?doctor={self.doctor.id}&date={now.date()}",
                                 **_auth(self.patients[1])).json()
        self.assertGreater(slot["duration_minutes"], 30)

    # -- clearer reasons for the doctor ---------------------------------------------------
    def test_an_unpaid_hold_is_named_as_such(self):
        self._open()
        self._queued(self.patients[0])
        soon = timezone.localtime() + timedelta(minutes=10)
        Appointment.objects.create(
            doctor=self.doctor, patient=self.patients[1].patient_profile, consultation_type="hold",
            schedule_date=soon.date(), schedule_time=soon.time().replace(microsecond=0),
            duration_minutes=30, status=S.PENDING_PAYMENT,
        )
        resp = self._call_next()
        self.assertEqual(resp.status_code, 409)
        self.assertIn("paying for a time", resp.json()["detail"])

    def test_a_booked_patient_already_due_comes_first(self):
        self._open()
        self._queued(self.patients[0])
        self._booked(self.patients[1], timezone.now() - timedelta(minutes=5))
        resp = self._call_next()
        self.assertEqual(resp.status_code, 409)
        self.assertIn("bookings come first", resp.json()["detail"])

    # -- closing when the doctor can't be reached -------------------------------------------
    def _closes_with(self, change, text):
        self._open()
        appt = self._queued(self.patients[0])
        change()
        queue.sweep_queues()
        self.doctor.refresh_from_db()
        self.assertFalse(self.doctor.queue_open)
        self.assertIn(text, self.doctor.queue_closed_reason)
        appt.refresh_from_db()
        self.assertIn(appt.status, ENDED)
        self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())

    def test_hiding_a_doctor_closes_their_queue(self):
        self._closes_with(lambda: Doctor.objects.filter(pk=self.doctor.pk).update(is_listed=False), "hidden")

    def test_suspending_a_doctor_closes_their_queue(self):
        self._closes_with(lambda: User.objects.filter(pk=self.doc_user.pk).update(is_suspended=True), "suspended")

    def test_scheduling_deletion_closes_their_queue(self):
        from accounts.models import AccountDeletionRequest
        self._closes_with(
            lambda: AccountDeletionRequest.objects.create(
                user=self.doc_user, status=AccountDeletionRequest.Status.PENDING, reason="x",
                scheduled_deletion_date=timezone.localdate() + timedelta(days=30),
            ),
            "scheduled for deletion",
        )

    # -- one view of the doctor's day --------------------------------------------------------
    def test_the_timeline_merges_bookings_and_walk_ins_in_order(self):
        self._open()
        waiting = self._queued(self.patients[0])
        later = self._booked(self.patients[1], timezone.now() + timedelta(hours=2))
        pending = self._booked(self.patients[2], timezone.now() + timedelta(hours=3), status=S.PENDING_CONFIRMATION)
        rows = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual([r["id"] for r in rows], [waiting.id, later.id, pending.id])
        self.assertEqual([r["kind"] for r in rows], ["on_demand", "scheduled", "scheduled"])
        self.assertTrue(rows[0]["is_next"] and rows[0]["estimated"])
        self.assertEqual(rows[1]["status"], "confirmed")
        self.assertEqual(rows[2]["status"], "pending_confirmation")

    def test_the_timeline_puts_the_live_session_first(self):
        walk = self._walk_in_live()
        self._booked(self.patients[1], timezone.now() + timedelta(hours=1))
        rows = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual((rows[0]["id"], rows[0]["status"]), (walk.id, "in_progress"))

    def test_the_timeline_flags_a_booking_that_is_due(self):
        booked = self._booked(self.patients[1], timezone.now() - timedelta(minutes=3))
        [row] = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual(row["id"], booked.id)
        self.assertTrue(row["late"])

import json
from datetime import date, time, timedelta

from unittest.mock import patch

from django.db import connection
from django.db.models.signals import pre_save
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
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
    # -- joining ------------------------------------------------------------------
    def test_paying_puts_patients_in_line_first_paid_first_served(self):
        first = self._queued(self.patients[0])
        second = self._queued(self.patients[1])
        self.assertEqual((first.status, first.kind, first.consultation_fee), (S.QUEUED, "on_demand", 400))
        self.assertEqual(queue.position_of(first), 1)
        self.assertEqual(queue.position_of(second), 2)
        entry = self.client.get("/api/queue/mine", **_auth(self.patients[1])).json()
        self.assertEqual((entry["position"], entry["waiting"]), (2, 2))
        self.assertGreater(entry["estimated_wait_minutes"], 0)
        self.assertTrue(Notification.objects.filter(recipient=self.doc_user, title="New patient in your queue").exists())
        self.assertTrue(Notification.objects.filter(recipient=self.patients[1], title="You're in the queue").exists())
        # Shown with the patient's upcoming visits; not in the doctor's lists until called.
        upcoming = self.client.get("/api/appointments/?tab=upcoming", **_auth(self.patients[0])).json()["items"]
        self.assertEqual([a["status"] for a in upcoming], ["queued"])
        self.assertEqual(self.client.get("/api/appointments/", **_auth(self.doc_user)).json()["count"], 0)

    def test_concern_is_required_and_limited(self):
        self.assertEqual(self._join(self.patients[0], "   ").status_code, 400)
        self.assertEqual(self._join(self.patients[0], "x" * 501).status_code, 400)

    def test_an_unpaid_join_holds_a_slot_without_booking_it(self):
        self._join(self.patients[0])
        now = timezone.localtime()
        slots = self.client.get(f"/api/appointments/slots/?doctor={self.doctor.id}&date={now.date()}",
                                **_auth(self.patients[1])).json()
        self.assertEqual([slot["held"] for slot in slots], [True])

    # -- leaving / removing ---------------------------------------------------------
    def test_leaving_refunds_and_does_not_use_a_cancellation(self):
        appt = self._queued(self.patients[0])
        resp = self.client.post(f"/api/queue/entries/{appt.id}/leave", **_auth(self.patients[0]))
        self.assertIn(resp.json()["status"], ENDED)
        self.assertEqual(RefundRequest.objects.get(appointment=appt).reason_code, "patient_cancelled")
        status = self.client.get("/api/appointments/cancellation-status", **_auth(self.patients[0])).json()
        self.assertEqual(status["used"], 0)
        self.assertTrue(Notification.objects.filter(recipient=self.doc_user, title="Patient left your queue").exists())

    def test_doctor_removes_with_a_reason(self):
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

    def test_joining_at_the_same_moment_keeps_both_presence_flags(self):
        first = self._queued(self.patients[0])
        self.assertEqual(self._call_next().status_code, 200)

        # The doctor's report lands between the patient's read and save.
        def doctor_reports_meanwhile(sender, instance, **kwargs):
            Appointment.objects.filter(pk=instance.pk).update(doctor_in_call=True)

        pre_save.connect(doctor_reports_meanwhile, sender=Appointment)
        self.addCleanup(pre_save.disconnect, doctor_reports_meanwhile, sender=Appointment)
        resp = self.client.patch(
            f"/api/appointments/{first.id}/call-presence", data=json.dumps({"in_call": True}),
            content_type="application/json", **_auth(self.patients[0]),
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        first.refresh_from_db()
        self.assertTrue(first.patient_in_call)
        self.assertTrue(first.doctor_in_call)

    def test_bookings_come_first(self):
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
        appt = self._queued(self.patients[0])
        self._call_next()
        Appointment.objects.filter(id=appt.id).update(called_at=timezone.now() - timedelta(minutes=6))
        entry = self.client.get(f"/api/queue/entries/{appt.id}", **_auth(self.patients[0])).json()
        self.assertIn(entry["status"], ENDED)
        self.assertIn("didn't join within 5 minutes", entry["cancellation_reason"])
        self.assertEqual(RefundRequest.objects.get(appointment_id=appt.id).reason_code, "booking_expired")
        self.assertTrue(Notification.objects.filter(recipient=self.doc_user, title="Patient skipped").exists())

    def test_a_patient_who_joined_is_never_skipped(self):
        appt = self._queued(self.patients[0])
        self._call_next()
        Appointment.objects.filter(id=appt.id).update(
            called_at=timezone.now() - timedelta(minutes=30), patient_joined_at=timezone.now(),
        )
        queue.sweep_queues()
        self.assertEqual(Appointment.objects.get(id=appt.id).status, S.IN_PROGRESS)

    def test_booking_form_details_are_saved_only_once_in_line(self):
        from medical_records.models import PatientHealthHistory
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



@override_settings(PAYMENTS_MODE="simulation", QUEUE_EMAIL_INLINE=True,
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class OneScheduleTests(TestCase):
    """Bookings and walk-ins share one doctor's time (appointments/scheduling.py):
    every rule that depends on that time agrees with the others."""

    setUp = ConsultNowQueueTests.setUp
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
    # -- checking the patient too ------------------------------------------------------
    def test_a_patient_in_a_consultation_cannot_join_a_queue(self):
        self._booked(self.patients[0], timezone.now() - timedelta(minutes=1), status=S.IN_PROGRESS, doctor=self._other_doctor())
        resp = self._join(self.patients[0])
        self.assertEqual(resp.status_code, 409)
        self.assertIn("in a consultation", resp.json()["detail"])

    def test_a_patient_with_a_booking_soon_cannot_join_a_queue(self):
        self._booked(self.patients[0], timezone.now() + timedelta(minutes=10), doctor=self._other_doctor())
        resp = self._join(self.patients[0])
        self.assertEqual(resp.status_code, 409)
        self.assertIn("booked consultation at", resp.json()["detail"])

    def test_a_booking_later_on_does_not_stop_a_patient_joining(self):
        self._booked(self.patients[0], timezone.now() + timedelta(hours=3), doctor=self._other_doctor())
        self.assertEqual(self._join(self.patients[0]).status_code, 200)

    def test_call_next_passes_over_a_patient_who_is_with_another_doctor(self):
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
        self._queued(self.patients[0])
        self._booked(self.patients[1], timezone.now() - timedelta(minutes=5))
        resp = self._call_next()
        self.assertEqual(resp.status_code, 409)
        self.assertIn("bookings come first", resp.json()["detail"])

    # -- closing when the doctor can't be reached -------------------------------------------
    # -- one view of the doctor's day --------------------------------------------------------
    def test_the_timeline_merges_bookings_and_walk_ins_in_order(self):
        waiting = self._queued(self.patients[0])
        later = self._booked(self.patients[1], timezone.now() + timedelta(hours=2))
        pending = self._booked(self.patients[2], timezone.now() + timedelta(hours=3), status=S.PENDING_CONFIRMATION)
        rows = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual([r["id"] for r in rows], [waiting.id, later.id, pending.id])
        self.assertEqual([r["kind"] for r in rows], ["on_demand", "scheduled", "scheduled"])
        self.assertTrue(rows[0]["is_next"] and rows[0]["estimated"])
        self.assertEqual(rows[1]["status"], "confirmed")
        self.assertEqual(rows[2]["status"], "pending_confirmation")

    def test_the_timeline_shows_each_patients_photo_when_they_have_one(self):
        with_photo = self.patients[1]
        with_photo.profile_picture = "https://example.test/photo.jpg"
        with_photo.save(update_fields=["profile_picture"])
        self._booked(with_photo, timezone.now() + timedelta(hours=1))
        self._booked(self.patients[2], timezone.now() + timedelta(hours=2))
        rows = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual([r["patient_profile_picture"] for r in rows], ["https://example.test/photo.jpg", None])

    def test_the_timeline_carries_each_booking_for_its_card(self):
        booked = self._booked(self.patients[1], timezone.now() + timedelta(hours=1))
        [row] = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual(row["appointment"]["id"], booked.id)
        self.assertEqual(row["appointment"]["status"], "confirmed")
        self.assertEqual(row["consultation_fee"], booked.consultation_fee)

    def test_someone_still_in_the_queue_keeps_their_details_private(self):
        self.patients[0].phone = "09876543210"
        self.patients[0].save()
        self._queued(self.patients[0])
        [row] = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual(row["status"], "queued")
        self.assertIsNone(row["appointment"])
        body = json.dumps(row)
        self.assertNotIn(self.patients[0].email, body)
        self.assertNotIn("3210", body)

    def test_called_in_the_doctor_gets_the_whole_booking(self):
        walk = self._walk_in_live()
        rows = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()["timeline"]
        self.assertEqual(rows[0]["appointment"]["id"], walk.id)

    def test_the_timeline_query_count_does_not_grow_with_rows(self):
        def count_queries():
            with CaptureQueriesContext(connection) as ctx:
                self.client.get("/api/queue/doctor", **_auth(self.doc_user))
            return len(ctx)

        self._booked(self.patients[0], timezone.now() + timedelta(hours=1))
        one_row = count_queries()
        self._booked(self.patients[1], timezone.now() + timedelta(hours=2))
        self._booked(self.patients[2], timezone.now() + timedelta(hours=3))
        self.assertLessEqual(count_queries() - one_row, 2)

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


@override_settings(PAYMENTS_MODE="simulation", QUEUE_EMAIL_INLINE=True,
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class AutomaticQueueTests(TestCase):
    """The doctor's schedule sizes the queue: 10:00-12:00 at 30 minutes is 4
    consultations today. It's always 10:00 in these tests, unless moved."""

    _join = ConsultNowQueueTests._join
    _pay = ConsultNowQueueTests._pay
    _queued = ConsultNowQueueTests._queued
    _call_next = ConsultNowQueueTests._call_next

    def setUp(self):
        self.base_setup()
        self._clock = None
        self.addCleanup(lambda: self._clock.stop())
        self._at(10, 0)
        self.doctor.availability_slots.all().delete()
        day = timezone.localtime().strftime("%A").lower()
        DoctorAvailability.objects.create(doctor=self.doctor, day_of_week=day, start_time=time(10, 0), end_time=time(12, 0),
                                          session_length_minutes=30, is_active=True)
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now())

    base_setup = ConsultNowQueueTests.setUp

    def _at(self, hour, minute):
        real_now = timezone.localtime()
        fixed = real_now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        if self._clock:
            self._clock.stop()
        self._clock = patch("django.utils.timezone.now", return_value=fixed)
        self._clock.start()
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=fixed)

    def _info(self):
        return self.client.get(f"/api/queue/doctors/{self.doctor.id}").json()

    def _extra_patient(self, tag):
        user = User.objects.create_user(username=f"qx{tag}", email=f"qx{tag}@test.com", password="x", first_name="X",
                                        last_name=tag, role=User.Role.PATIENT, date_of_birth=date(1990, 1, 1))
        Patient.objects.create(user=user)
        return user

    def _booked(self, user, hour, minute, status=S.CONFIRMED):
        from payments.models import Payment
        appt = Appointment.objects.create(
            doctor=self.doctor, patient=user.patient_profile, consultation_type="Booked visit",
            schedule_date=timezone.localdate(), schedule_time=time(hour, minute), duration_minutes=30,
            status=status, is_paid=True, consultation_fee=400, paid_at=timezone.now(),
        )
        Payment.objects.create(appointment=appt, amount=40000, currency="PHP", status=Payment.Status.PAID,
                               mode="simulation", provider="simulation")
        return appt

    def _slots(self, user):
        return self.client.get(f"/api/appointments/slots/?doctor={self.doctor.id}&date={timezone.localdate()}",
                               **_auth(user)).json()

    # -- the schedule is the queue's size --------------------------------------------------
    def test_two_hours_at_thirty_minutes_is_four_consultations(self):
        info = self._info()
        self.assertTrue(info["accepting"])
        self.assertEqual(info["spots_left"], 4)
        queue_view = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()
        self.assertEqual((queue_view["total_slots"], queue_view["open_slots"], queue_view["session_minutes"]), (4, 4, 30))
        self.assertEqual(len(queue_view["hours"]), 1)

    def test_the_doctor_and_patients_see_the_same_slots_left(self):
        self._queued(self.patients[0])
        view = self.client.get("/api/queue/doctor", **_auth(self.doc_user)).json()
        self.assertEqual((view["total_slots"], view["open_slots"], view["waiting"]), (4, 3, 1))
        self.assertEqual(self._info()["spots_left"], 3)

    def test_the_fifth_patient_is_refused(self):
        for user in self.patients + [self._extra_patient("a")]:
            self._queued(user)
        self.assertFalse(self._info()["accepting"])
        resp = self._join(self._extra_patient("b"))
        self.assertEqual(resp.status_code, 409)
        self.assertIn("slots for today are taken", resp.json()["detail"])

    def test_a_join_in_checkout_holds_a_place_but_leaves_no_record_if_abandoned(self):
        ids = {user: self._join(user).json()["appointment_id"] for user in self.patients + [self._extra_patient("a")]}
        self.assertEqual(self._info()["spots_left"], 0)
        last = self._extra_patient("b")
        self.assertEqual(self._join(last).status_code, 409)
        first = self.patients[0]
        self.client.delete(f"/api/appointments/{ids[first]}/booking-hold", **_auth(first))
        self.assertFalse(Appointment.objects.filter(id=ids[first]).exists())
        self.assertEqual(self._join(last).status_code, 200)

    def test_a_patient_retrying_keeps_their_own_place(self):
        for user in self.patients:
            self._queued(user)
        user = self._extra_patient("a")
        self.assertEqual(self._join(user).status_code, 200)  # the last spot
        self.assertEqual(self._join(user).status_code, 200)  # backed out of checkout and came back
        self.assertEqual(Appointment.objects.filter(patient=user.patient_profile).count(), 1)

    def test_bookings_and_the_queue_share_the_same_slots(self):
        self._booked(self.patients[2], 11, 0)
        self.assertEqual(self._info()["spots_left"], 3)
        self._queued(self.patients[0])
        self.assertEqual(self._info()["spots_left"], 2)

    def test_a_slot_someone_in_line_will_take_cannot_be_booked(self):
        self._at(9, 55)
        self._queued(self.patients[0])
        rows = self._slots(self.patients[1])
        self.assertEqual([(r["schedule_time"][:5], r["held"]) for r in rows], [("10:00", True)])
        resp = self.client.post("/api/appointments/", data=json.dumps({
            "doctor_id": self.doctor.id, "consultation_rate_id": self.rate.id, "consultation_type": "x",
            "schedule_date": str(timezone.localdate()), "schedule_time": "10:00:00",
        }), content_type="application/json", **_auth(self.patients[1]))
        self.assertEqual(resp.status_code, 409)
        self.assertIn("kept for a patient", resp.json()["detail"])
        resp = self.client.post("/api/appointments/", data=json.dumps({
            "doctor_id": self.doctor.id, "consultation_rate_id": self.rate.id, "consultation_type": "x",
            "schedule_date": str(timezone.localdate()), "schedule_time": "10:30:00",
        }), content_type="application/json", **_auth(self.patients[1]))
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_slots_gone_by_no_longer_count(self):
        self._at(11, 5)  # 10:00, 10:30 are over; 11:00 is under way, under half gone
        self.assertEqual(self._info()["spots_left"], 2)
        self._at(11, 20)  # 11:00 is more than half gone
        self.assertEqual(self._info()["spots_left"], 1)
        self._at(11, 50)
        info = self._info()
        self.assertFalse(info["accepting"])
        self.assertIn("slots for today are taken", info["not_accepting_reason"])

    def test_no_hours_today_means_no_queue(self):
        self.doctor.availability_slots.all().delete()
        self.assertFalse(self._info()["accepting"])

    def test_joining_opens_shortly_before_the_doctors_hours(self):
        self._at(8, 0)
        info = self._info()
        self.assertFalse(info["accepting"])
        self.assertIn("start at 10:00 AM", info["not_accepting_reason"])
        self._at(9, 50)
        self.assertTrue(self._info()["accepting"])

    def test_the_gap_between_two_stretches_of_hours(self):
        day = timezone.localtime().strftime("%A").lower()
        DoctorAvailability.objects.create(doctor=self.doctor, day_of_week=day, start_time=time(14, 0), end_time=time(15, 0),
                                          session_length_minutes=30, is_active=True)
        self._at(12, 30)
        info = self._info()
        self.assertFalse(info["accepting"])
        self.assertIn("start at 2:00 PM", info["not_accepting_reason"])

    def test_the_wait_is_the_time_of_the_slot_you_would_take(self):
        self.assertEqual(self._info()["estimated_wait_minutes"], 0)
        first = self._queued(self.patients[0])
        second = self._queued(self.patients[1])
        self.assertEqual(self._info()["estimated_wait_minutes"], 60)
        entry = self.client.get(f"/api/queue/entries/{second.id}", **_auth(self.patients[1])).json()
        self.assertEqual(entry["estimated_wait_minutes"], 30)
        self.assertEqual(first.duration_minutes, 30)  # one of the doctor's sessions, not the fee's length

    def test_the_wait_skips_a_booked_slot(self):
        self._booked(self.patients[2], 10, 0)
        self._booked(self.patients[2], 10, 30)
        self.assertEqual(self._info()["estimated_wait_minutes"], 60)

    def test_a_visit_called_during_its_slot_is_not_blocked_by_the_next_booking(self):
        self._booked(self.patients[2], 10, 30)
        self._at(10, 10)
        self._queued(self.patients[0])
        self.assertEqual(self._call_next().status_code, 200)

    def test_a_long_session_does_not_use_up_later_slots(self):
        walk = self._queued(self.patients[0])
        self.assertEqual(self._call_next().status_code, 200)
        self._at(10, 5)
        self.assertEqual(self._info()["spots_left"], 3)

    # -- when the doctor can't see patients -----------------------------------------------------
    def test_someone_waiting_when_the_hours_end_is_refunded(self):
        appt = self._queued(self.patients[0])
        self._at(12, 20)
        queue.sweep_queues()
        self.assertEqual(Appointment.objects.get(id=appt.id).status in (S.QUEUED,), True)  # within the grace
        self._at(12, 31)
        queue.sweep_queues()
        appt.refresh_from_db()
        self.assertIn(appt.status, ENDED)
        self.assertIn("hours ended", appt.cancellation_reason)
        self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())

    def test_a_long_wait_inside_the_hours_is_not_cut_short(self):
        appt = self._queued(self.patients[0])
        self._at(11, 50)
        queue.sweep_queues()
        self.assertEqual(Appointment.objects.get(id=appt.id).status, S.QUEUED)

    def test_going_offline_refunds_everyone_and_tells_the_doctor(self):
        waiting = [self._queued(p) for p in self.patients[:2]]
        hold_id = self._join(self.patients[2]).json()["appointment_id"]
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now() - timedelta(minutes=6))
        self.client.get(f"/api/queue/open?ids={self.doctor.id}")
        for appt in waiting:
            appt.refresh_from_db()
            self.assertIn(appt.status, ENDED)
            self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())
        self.assertFalse(Appointment.objects.filter(id=hold_id).exists())
        note = Notification.objects.get(recipient=self.doc_user, title="Patients were refunded")
        self.assertIn("offline for 5 minutes", note.body)
        self.assertIn("2 waiting patients were refunded", note.body)
        # Back online, it simply works again: nothing to reopen.
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now())
        self.assertTrue(self._info()["accepting"])

    def test_a_briefly_offline_doctor_loses_nothing(self):
        appt = self._queued(self.patients[0])
        User.objects.filter(pk=self.doc_user.pk).update(last_seen_at=timezone.now() - timedelta(minutes=3))
        self.assertFalse(self._info()["accepting"])  # nobody new while they're away
        queue.sweep_queues()
        self.assertEqual(Appointment.objects.get(id=appt.id).status, S.QUEUED)

    def _refunds_with(self, change, text):
        appt = self._queued(self.patients[0])
        change()
        queue.sweep_queues()
        appt.refresh_from_db()
        self.assertIn(appt.status, ENDED)
        self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())
        self.assertIn(text, Notification.objects.get(recipient=self.doc_user, title="Patients were refunded").body)
        self.assertFalse(self._info()["accepting"])

    def test_hiding_a_doctor_refunds_their_queue(self):
        self._refunds_with(lambda: Doctor.objects.filter(pk=self.doctor.pk).update(is_listed=False), "hidden")

    def test_suspending_a_doctor_refunds_their_queue(self):
        self._refunds_with(lambda: User.objects.filter(pk=self.doc_user.pk).update(is_suspended=True), "suspended")

    def test_scheduling_deletion_refunds_their_queue(self):
        from accounts.models import AccountDeletionRequest
        self._refunds_with(
            lambda: AccountDeletionRequest.objects.create(
                user=self.doc_user, status=AccountDeletionRequest.Status.PENDING, reason="x",
                scheduled_deletion_date=timezone.localdate() + timedelta(days=30),
            ),
            "scheduled for deletion",
        )

    def test_paying_while_the_doctor_became_unavailable_is_refunded_at_once(self):
        from medical_records.models import PatientHealthHistory
        user = self.patients[0]
        body = {"consultation_type": "Cough", "gender": "Female", "health_history": {"allergies": "Aspirin"}}
        appt_id = self.client.post(f"/api/queue/doctors/{self.doctor.id}/join", data=json.dumps(body),
                                   content_type="application/json", **_auth(user)).json()["appointment_id"]
        payment_id = self.client.post(f"/api/payments/appointments/{appt_id}/checkout", **_auth(user)).json()["payment_id"]
        Doctor.objects.filter(pk=self.doctor.pk).update(is_listed=False)
        self.client.post(f"/api/payments/{payment_id}/simulate", data=json.dumps({"outcome": "paid"}),
                         content_type="application/json", **_auth(user))
        appt = Appointment.objects.get(id=appt_id)
        self.assertIn(appt.status, ENDED)
        self.assertTrue(RefundRequest.objects.filter(appointment=appt).exists())
        user.refresh_from_db()
        self.assertEqual(user.gender, "")  # the details aren't saved for a visit that never happened
        self.assertFalse(PatientHealthHistory.objects.exists())
        note = Notification.objects.get(recipient=self.doc_user, title="Payment while you were unavailable")
        self.assertIn("Pat0 Lee", note.body)

    def test_an_already_queued_patient_cannot_join_again(self):
        self._queued(self.patients[0])
        self.assertIn("already waiting", self._join(self.patients[0]).json()["detail"])

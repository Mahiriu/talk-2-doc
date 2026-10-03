import json
from django.test import TestCase
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import AccountDeletionRequest, Doctor, Patient, User
from appointments.models import Appointment, Review
from doctors.models import ConsultationRate, DoctorAvailability
from payments.models import DoctorPayoutDetail


def _auth_header(user):
    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


class ReviewDisplayModeTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc1", email="doc1@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat1", email="pat1@test.com", password="pass1234",
            first_name="John", last_name="Doe", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.appointment1 = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="general",
            schedule_date=timezone.now().date(),
            schedule_time=timezone.now().time(),
            duration_minutes=30,
            is_paid=True,
            status=Appointment.Status.COMPLETED,
        )

    def test_review_model_display_mode_default_and_choices(self):
        review = Review.objects.create(
            appointment=self.appointment1,
            patient=self.patient,
            doctor=self.doctor,
            rating=5,
            comment="Great consult!",
        )
        self.assertEqual(review.display_mode, Review.DisplayMode.ANONYMOUS)
        self.assertEqual(Review.DisplayMode.choices, [
            ("anonymous", "Anonymous"),
            ("initials", "Initials"),
        ])

    def test_create_review_with_initials(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 5,
                "comment": "Very helpful doctor",
                "display_mode": "initials",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["display_mode"], "initials")
        self.assertEqual(data["rating"], 5)

        review = Review.objects.get(appointment=self.appointment1)
        self.assertEqual(review.display_mode, "initials")

    def test_create_review_with_anonymous(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 4,
                "comment": "Good visit",
                "display_mode": "anonymous",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["display_mode"], "anonymous")

        review = Review.objects.get(appointment=self.appointment1)
        self.assertEqual(review.display_mode, "anonymous")

    def test_create_review_default_display_mode_when_omitted(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 4,
                "comment": "Good visit",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["display_mode"], "anonymous")

    def test_create_review_rejects_invalid_display_mode(self):
        resp = self.client.post(
            f"/api/appointments/{self.appointment1.id}/review",
            data=json.dumps({
                "rating": 5,
                "comment": "Invalid mode",
                "display_mode": "public_full_name",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 400)

    def test_list_doctor_reviews_returns_display_mode(self):
        Review.objects.create(
            appointment=self.appointment1,
            patient=self.patient,
            doctor=self.doctor,
            rating=5,
            comment="Awesome",
            display_mode=Review.DisplayMode.INITIALS,
        )
        resp = self.client.get(f"/api/appointments/doctors/{self.doctor.id}/reviews")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        items = data.get("items", data) if isinstance(data, dict) else data
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["display_mode"], "initials")


class PatientDeletionBookingRestrictionTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc_test", email="doc_test@test.com", password="pass1234",
            first_name="Jane", last_name="Smith", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat_test", email="pat_test@test.com", password="pass1234",
            first_name="Bob", last_name="Taylor", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

    def test_pending_deletion_blocks_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("while your account deletion is scheduled", resp.json().get("detail", ""))

    def test_approved_deletion_blocks_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.APPROVED,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=25),
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("while your account deletion is scheduled", resp.json().get("detail", ""))

    def test_cancelled_deletion_does_not_block_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.CANCELLED,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=20),
            cancellation_reason="Changed my mind",
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        # Should NOT be blocked by the deletion check (may fail on dob or doctor config, but not deletion 403)
        detail = resp.json().get("detail", "")
        self.assertNotIn("while your account deletion is scheduled", detail)

    def test_rejected_deletion_does_not_block_booking(self):
        AccountDeletionRequest.objects.create(
            user=self.patient_user,
            status=AccountDeletionRequest.Status.REJECTED,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=20),
            admin_notes="Ongoing dispute",
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": 1,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        # Should NOT be blocked by the deletion check
        detail = resp.json().get("detail", "")
        self.assertNotIn("while your account deletion is scheduled", detail)


class DoctorDeletionRestrictionTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc_del_test", email="doc_del_test@test.com", password="pass1234",
            first_name="Gregory", last_name="House", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(
            user=self.doctor_user,
            verification_status=True,
            practice_location="Metro Manila",
            specialization="Diagnostics",
        )
        self.rate = ConsultationRate.objects.create(
            doctor=self.doctor,
            rate_amount=1000,
            duration_minutes=30,
        )
        DoctorPayoutDetail.objects.create(
            doctor=self.doctor,
            method=DoctorPayoutDetail.Method.GCASH,
            account_name="Gregory House",
            account_number="09171234567",
            is_enabled=True,
        )
        DoctorAvailability.objects.create(
            doctor=self.doctor,
            day_of_week=timezone.now().strftime("%A").lower(),
            start_time="08:00:00",
            end_time="18:00:00",
            is_active=True,
        )

        self.patient_user = User.objects.create_user(
            username="pat_del_test", email="pat_del_test@test.com", password="pass1234",
            first_name="Lisa", last_name="Cuddy", role=User.Role.PATIENT,
            date_of_birth="1990-01-01",
        )
        self.patient = Patient.objects.create(user=self.patient_user)

    def test_doctor_with_pending_deletion_cannot_accept_appointment(self):
        appt = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_rate=self.rate,
            consultation_type="Checkup",
            schedule_date=timezone.now().date(),
            schedule_time="10:00:00",
            duration_minutes=30,
            consultation_fee=1000,
            status=Appointment.Status.PENDING,
        )
        AccountDeletionRequest.objects.create(
            user=self.doctor_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.patch(
            f"/api/appointments/{appt.id}/status",
            data=json.dumps({"status": "confirmed"}),
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("cannot accept appointments while your account deletion is scheduled", resp.json().get("detail", ""))

    def test_doctor_with_pending_deletion_cannot_be_booked_by_patient(self):
        AccountDeletionRequest.objects.create(
            user=self.doctor_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.post(
            "/api/appointments/",
            data=json.dumps({
                "doctor_id": self.doctor.id,
                "consultation_rate_id": self.rate.id,
                "consultation_type": "Checkup",
                "schedule_date": str(timezone.now().date()),
                "schedule_time": "10:00:00",
            }),
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("scheduled for deletion", resp.json().get("detail", ""))

    def test_doctor_with_pending_deletion_is_excluded_from_listings(self):
        # Before deletion request: doctor is in list
        resp = self.client.get("/api/accounts/doctors")
        self.assertEqual(resp.status_code, 200)
        items = resp.json().get("items", resp.json())
        doctor_ids = [d["id"] for d in items]
        self.assertIn(self.doctor.id, doctor_ids)

        # After deletion request: doctor is excluded
        del_req = AccountDeletionRequest.objects.create(
            user=self.doctor_user,
            status=AccountDeletionRequest.Status.PENDING,
            scheduled_deletion_date=timezone.now() + timezone.timedelta(days=30),
        )
        resp = self.client.get("/api/accounts/doctors")
        items = resp.json().get("items", resp.json())
        doctor_ids = [d["id"] for d in items]
        self.assertNotIn(self.doctor.id, doctor_ids)

        # Single doctor query also 404s
        resp_single = self.client.get(f"/api/accounts/doctors/{self.doctor.id}")
        self.assertEqual(resp_single.status_code, 404)

        # Once cancelled, doctor is visible again
        del_req.status = AccountDeletionRequest.Status.CANCELLED
        del_req.save()
        resp = self.client.get("/api/accounts/doctors")
        items = resp.json().get("items", resp.json())
        doctor_ids = [d["id"] for d in items]
        self.assertIn(self.doctor.id, doctor_ids)



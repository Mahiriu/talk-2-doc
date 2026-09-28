import json
from django.test import TestCase
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment, Review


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

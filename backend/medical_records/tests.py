from datetime import date, time
from django.test import TestCase
from ninja_jwt.tokens import RefreshToken

from accounts.models import Doctor, Patient, User
from appointments.models import Appointment
from core.models import ActivityLog
from medical_records.models import Emr


def _auth_header(user):
    token = RefreshToken.for_user(user).access_token
    return {"HTTP_AUTHORIZATION": f"Bearer {token}"}


class EmrReadAuditLoggingTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc1",
            email="doc1@test.com",
            password="pass1234",
            first_name="Ada",
            last_name="Lovelace",
            role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat1",
            email="pat1@test.com",
            password="pass1234",
            first_name="Grace",
            last_name="Hopper",
            role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

        self.appointment = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="General Checkup",
            schedule_date=date(2026, 10, 1),
            schedule_time=time(10, 0),
            duration_minutes=30,
            status=Appointment.Status.COMPLETED,
        )

        self.emr = Emr.objects.create(
            appointment=self.appointment,
            doctor=self.doctor,
            patient=self.patient,
            chief_complaint="Persistent headache",
            diagnosis="Tension headache",
        )

    def test_doctor_view_emr_logs_activity(self):
        initial_logs = ActivityLog.objects.filter(
            user=self.doctor_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        ).count()

        resp = self.client.get(
            f"/api/medical-records/emr/{self.emr.id}",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200)

        logs = ActivityLog.objects.filter(
            user=self.doctor_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        )
        self.assertEqual(logs.count(), initial_logs + 1)
        latest = logs.first()
        self.assertIn(str(self.emr.id), latest.details)
        self.assertIn("Grace Hopper", latest.details)
        self.assertEqual(latest.module, "Medical Record")

    def test_patient_view_emr_logs_activity(self):
        initial_logs = ActivityLog.objects.filter(
            user=self.patient_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        ).count()

        resp = self.client.get(
            f"/api/medical-records/emr/{self.emr.id}",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)

        logs = ActivityLog.objects.filter(
            user=self.patient_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        )
        self.assertEqual(logs.count(), initial_logs + 1)
        latest = logs.first()
        self.assertIn(str(self.emr.id), latest.details)
        self.assertIn("Ada Lovelace", latest.details)
        self.assertEqual(latest.module, "Medical Record")

    def test_doctor_view_patient_detail_logs_activity(self):
        initial_logs = ActivityLog.objects.filter(
            user=self.doctor_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        ).count()

        resp = self.client.get(
            f"/api/medical-records/patients/{self.patient.id}",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200)

        logs = ActivityLog.objects.filter(
            user=self.doctor_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        )
        self.assertEqual(logs.count(), initial_logs + 1)
        latest = logs.first()
        self.assertIn("Grace Hopper", latest.details)

    def test_unauthorized_user_cannot_view_emr_no_log_created(self):
        other_user = User.objects.create_user(
            username="otherdoc",
            email="otherdoc@test.com",
            password="pass1234",
            role=User.Role.DOCTOR,
        )
        Doctor.objects.create(user=other_user)

        resp = self.client.get(
            f"/api/medical-records/emr/{self.emr.id}",
            **_auth_header(other_user),
        )
        self.assertEqual(resp.status_code, 404)

        logs = ActivityLog.objects.filter(
            user=other_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD
        )
        self.assertEqual(logs.count(), 0)

    def test_cannot_create_emr_for_non_completed_appointment(self):
        # 1. Unconfirmed / Pending appointment
        pending_appt = Appointment.objects.create(
            doctor=self.doctor,
            patient=self.patient,
            consultation_type="Checkup",
            schedule_date=date(2026, 10, 5),
            schedule_time=time(14, 0),
            duration_minutes=30,
            status=Appointment.Status.PENDING,
        )
        payload = {
            "appointment_id": pending_appt.id,
            "diagnosis": "Common Cold",
        }
        resp = self.client.post(
            "/api/medical-records/emr",
            data=payload,
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("EMRs can only be produced after a successful, concluded consultation", resp.json().get("detail", ""))

        # 2. Confirmed (but not yet completed) appointment
        pending_appt.status = Appointment.Status.CONFIRMED
        pending_appt.save()
        resp = self.client.post(
            "/api/medical-records/emr",
            data=payload,
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)

        # 3. Cancelled appointment
        pending_appt.status = Appointment.Status.CANCELLED
        pending_appt.save()
        resp = self.client.post(
            "/api/medical-records/emr",
            data=payload,
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Cannot create an EMR for a cancelled appointment", resp.json().get("detail", ""))

        # 4. Completed appointment
        pending_appt.status = Appointment.Status.COMPLETED
        pending_appt.save()
        resp = self.client.post(
            "/api/medical-records/emr",
            data=payload,
            content_type="application/json",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200)


class PatientHealthHistoryTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="doc_hh",
            email="doc_hh@test.com",
            password="pass1234",
            first_name="Gregory",
            last_name="House",
            role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)

        self.patient_user = User.objects.create_user(
            username="pat_hh",
            email="pat_hh@test.com",
            password="pass1234",
            first_name="John",
            last_name="Watson",
            role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)

    def test_patient_save_and_fetch_health_history(self):
        # 1. Initially no health history
        resp = self.client.get(
            f"/api/medical-records/patient-health-history?doctor_id={self.doctor.id}",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIsNone(resp.json())

        # 2. Patient saves health history during booking
        payload = {
            "doctor_id": self.doctor.id,
            "pharmacy": "Mercury Drug Makati",
            "room": "Room 302",
            "is_pregnant": False,
            "is_breastfeeding": False,
            "allergies": "Penicillin",
            "nkda": False,
            "past_medical_surgical": "Appendectomy in 2018",
            "social_history": {
                "tobacco_packs_per_day": "1",
                "tobacco_years": "5",
                "alcohol_drinks_per": "2",
                "alcohol_period": "month",
                "drugs": "None",
            },
        }
        resp = self.client.post(
            "/api/medical-records/patient-health-history",
            data=payload,
            content_type="application/json",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["pharmacy"], "Mercury Drug Makati")
        self.assertEqual(data["allergies"], "Penicillin")

        # 3. Patient re-fetches when booking again at the same doctor
        resp2 = self.client.get(
            f"/api/medical-records/patient-health-history?doctor_id={self.doctor.id}",
            **_auth_header(self.patient_user),
        )
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.json()["pharmacy"], "Mercury Drug Makati")

        # 4. Doctor fetches patient's health history
        doc_resp = self.client.get(
            f"/api/medical-records/patient-health-history?patient_id={self.patient.id}",
            **_auth_header(self.doctor_user),
        )
        self.assertEqual(doc_resp.status_code, 200)
        self.assertEqual(doc_resp.json()["allergies"], "Penicillin")


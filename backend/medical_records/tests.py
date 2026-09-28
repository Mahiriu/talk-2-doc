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

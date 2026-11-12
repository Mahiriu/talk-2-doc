import io
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image

from medical_records.models import EmrRevision
from medical_records.versions import record_revision
from notifications.models import Notification
import json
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



class LabRequestTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="labdoc", email="labdoc@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(
            username="labpat", email="labpat@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="General Checkup",
            schedule_date=date(2026, 10, 1), schedule_time=time(10, 0), duration_minutes=30,
            status=Appointment.Status.COMPLETED,
        )
        self.emr = Emr.objects.create(
            appointment=appointment, doctor=self.doctor, patient=self.patient, diagnosis="Hypertension",
        )

    def _create(self, body, user=None):
        return self.client.post(
            f"/api/medical-records/emr/{self.emr.id}/lab-requests",
            data=body, content_type="application/json", **_auth_header(user or self.doctor_user),
        )

    def test_doctor_requests_tests_and_patient_is_notified(self):
        from notifications.models import Notification
        resp = self._create({
            "tests": ["fbs", "cbc", "cbc", "lipid"], "other_tests": "Thyroid panel",
            "clinical_impression": "Hypertension", "preparation": "Fast 8-10 hours.", "priority": "urgent",
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        # catalogue order, repeats dropped
        self.assertEqual(data["tests"], ["cbc", "lipid", "fbs"])
        self.assertEqual(data["test_labels"][0], "Complete Blood Count (CBC) with platelet count")
        self.assertEqual(data["other_tests"], "Thyroid panel")
        self.assertEqual(data["priority"], "urgent")
        self.assertTrue(data["reference"].startswith("LR-"))
        self.assertEqual(data["patient_name"], "Grace Hopper")
        self.assertEqual(data["doctor_name"], "Dr. Ada Lovelace")
        note = Notification.objects.filter(recipient=self.patient_user).latest("id")
        self.assertEqual(note.title, "Urgent lab request")
        self.assertIn("4 lab tests", note.body)
        self.assertEqual(note.link, f"/patient-profile?tab=labs&item={data['id']}")

    def test_needs_at_least_one_test(self):
        resp = self._create({"tests": [], "other_tests": "  "})
        self.assertEqual(resp.status_code, 400)
        self.assertIn("at least one test", resp.json()["detail"])

    def test_other_tests_alone_is_enough(self):
        resp = self._create({"tests": [], "other_tests": "Serum uric acid"})
        self.assertEqual(resp.status_code, 200)

    def test_unknown_test_and_bad_priority_refused(self):
        self.assertEqual(self._create({"tests": ["xray-of-soul"]}).status_code, 400)
        self.assertEqual(self._create({"tests": ["cbc"], "priority": "asap"}).status_code, 400)

    def test_only_the_records_doctor_can_request(self):
        other = User.objects.create_user(username="d2", email="d2@test.com", password="x", role=User.Role.DOCTOR)
        Doctor.objects.create(user=other, verification_status=True)
        self.assertEqual(self._create({"tests": ["cbc"]}, user=other).status_code, 404)
        self.assertEqual(self._create({"tests": ["cbc"]}, user=self.patient_user).status_code, 403)

    def test_patient_lists_their_requests_and_cannot_delete(self):
        lab_id = self._create({"tests": ["urinalysis"]}).json()["id"]
        mine = self.client.get("/api/medical-records/me/lab-requests", **_auth_header(self.patient_user))
        self.assertEqual([r["id"] for r in mine.json()], [lab_id])
        by_emr = self.client.get(f"/api/medical-records/emr/{self.emr.id}/lab-requests", **_auth_header(self.patient_user))
        self.assertEqual(len(by_emr.json()), 1)
        denied = self.client.delete(f"/api/medical-records/lab-requests/{lab_id}", **_auth_header(self.patient_user))
        self.assertEqual(denied.status_code, 403)

    def test_another_patient_sees_nothing(self):
        self._create({"tests": ["cbc"]})
        stranger = User.objects.create_user(username="p2", email="p2@test.com", password="x", role=User.Role.PATIENT)
        Patient.objects.create(user=stranger)
        self.assertEqual(self.client.get("/api/medical-records/me/lab-requests", **_auth_header(stranger)).json(), [])
        self.assertEqual(
            self.client.get(f"/api/medical-records/emr/{self.emr.id}/lab-requests", **_auth_header(stranger)).status_code, 404
        )

    def test_doctor_deletes_a_request(self):
        lab_id = self._create({"tests": ["ecg"]}).json()["id"]
        resp = self.client.delete(f"/api/medical-records/lab-requests/{lab_id}", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self.emr.lab_requests.count(), 0)


class ReferralTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="refdoc", email="refdoc@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR, phone="09171234567",
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True, hospital_name="Mexico Community Hospital")
        self.patient_user = User.objects.create_user(
            username="refpat", email="refpat@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT, address="San Fernando, Pampanga",
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="General Checkup",
            schedule_date=date(2026, 10, 1), schedule_time=time(10, 0), duration_minutes=30,
            status=Appointment.Status.COMPLETED,
        )
        self.emr = Emr.objects.create(appointment=appointment, doctor=self.doctor, patient=self.patient, diagnosis="Angina")

    def _create(self, body, user=None):
        base = {"receiving_facility": "Jose B. Lingad Memorial Hospital", "reasons": ["consultation"]}
        return self.client.post(
            f"/api/medical-records/emr/{self.emr.id}/referrals",
            data={**base, **body}, content_type="application/json", **_auth_header(user or self.doctor_user),
        )

    def test_doctor_refers_and_patient_is_notified(self):
        from notifications.models import Notification
        resp = self._create({
            "category": "emergency", "receiving_doctor": "Cardiology", "reasons": ["treatment", "diagnostics", "diagnostics"],
            "working_impression": "Unstable angina", "receiving_contact": "09171112222",
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertTrue(data["reference"].startswith("RF-"))
        self.assertEqual(data["reasons"], ["diagnostics", "treatment"])
        self.assertEqual(data["reason_labels"], ["Diagnostics", "Treatment / procedure"])
        self.assertEqual(data["receiving_contact"], "09171112222")
        self.assertNotIn("vital_signs", data)
        self.assertNotIn("findings", data)
        self.assertEqual(data["doctor_facility"], "Mexico Community Hospital")
        self.assertEqual(data["doctor_contact"], "09•••••4567")
        self.assertEqual(data["patient_address"], "San Fernando, Pampanga")
        note = Notification.objects.filter(recipient=self.patient_user).latest("id")
        self.assertEqual(note.title, "Emergency referral")
        self.assertIn("Jose B. Lingad Memorial Hospital", note.body)
        self.assertEqual(note.link, f"/patient-profile?tab=referrals&item={data['id']}")

    def test_needs_a_facility_and_a_reason(self):
        self.assertEqual(self._create({"receiving_facility": "  "}).status_code, 400)
        self.assertEqual(self._create({"reasons": [], "reason_details": ""}).status_code, 400)
        self.assertEqual(self._create({"reasons": [], "reason_details": "Second opinion"}).status_code, 200)

    def test_contact_number_is_digits_only_up_to_11(self):
        self.assertEqual(self._create({"receiving_contact": "(045) 961-2725"}).status_code, 400)
        self.assertEqual(self._create({"receiving_contact": "091712345678"}).status_code, 400)
        self.assertEqual(self._create({"receiving_contact": "0459612725"}).status_code, 200)
        self.assertEqual(self._create({"receiving_contact": ""}).status_code, 200)

    def test_bad_category_or_reason_refused(self):
        self.assertEqual(self._create({"category": "asap"}).status_code, 400)
        self.assertEqual(self._create({"reasons": ["vacation"]}).status_code, 400)

    def test_only_the_records_doctor_can_refer(self):
        other = User.objects.create_user(username="rd2", email="rd2@test.com", password="x", role=User.Role.DOCTOR)
        Doctor.objects.create(user=other, verification_status=True)
        self.assertEqual(self._create({}, user=other).status_code, 404)
        self.assertEqual(self._create({}, user=self.patient_user).status_code, 403)

    def test_patient_sees_theirs_others_see_nothing(self):
        ref_id = self._create({}).json()["id"]
        mine = self.client.get("/api/medical-records/me/referrals", **_auth_header(self.patient_user)).json()
        self.assertEqual([r["id"] for r in mine], [ref_id])
        stranger = User.objects.create_user(username="rp2", email="rp2@test.com", password="x", role=User.Role.PATIENT)
        Patient.objects.create(user=stranger)
        self.assertEqual(self.client.get("/api/medical-records/me/referrals", **_auth_header(stranger)).json(), [])
        self.assertEqual(
            self.client.delete(f"/api/medical-records/referrals/{ref_id}", **_auth_header(self.patient_user)).status_code, 403
        )

    def test_doctor_deletes_a_referral(self):
        ref_id = self._create({}).json()["id"]
        resp = self.client.delete(f"/api/medical-records/referrals/{ref_id}", **_auth_header(self.doctor_user))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self.emr.referrals.count(), 0)


class RecordsBadgeTests(ReferralTests):
    """The "new" badges on the patient's Prescription / Lab Requests /
    Referrals links, and the links that open the exact form."""

    def _counts(self):
        return self.client.get("/api/notifications/records-unread", **_auth_header(self.patient_user)).json()

    def _rx(self, name):
        return self.client.post(
            f"/api/medical-records/emr/{self.emr.id}/prescriptions",
            data={"medication_name": name, "dosage": "1 tab", "frequency": "daily", "duration": "7 days"},
            content_type="application/json", **_auth_header(self.doctor_user),
        )

    def test_counts_new_forms_and_links_to_each(self):
        from notifications.models import Notification
        self.assertEqual(self._counts(), {"prescription": 0, "labs": 0, "referrals": 0})
        self._rx("Amoxicillin")
        self._rx("Paracetamol")  # same visit: still one new prescription
        lab = self.client.post(
            f"/api/medical-records/emr/{self.emr.id}/lab-requests",
            data={"tests": ["cbc"]}, content_type="application/json", **_auth_header(self.doctor_user),
        ).json()
        ref = self._create({}).json()
        self.assertEqual(self._counts(), {"prescription": 1, "labs": 1, "referrals": 1})
        links = set(Notification.objects.filter(recipient=self.patient_user).values_list("link", flat=True))
        self.assertIn(f"/patient-profile?tab=prescription&visit={self.emr.id}", links)
        self.assertIn(f"/patient-profile?tab=labs&item={lab['id']}", links)
        self.assertIn(f"/patient-profile?tab=referrals&item={ref['id']}", links)

    def test_opening_a_tab_clears_only_that_badge(self):
        self._rx("Amoxicillin")
        self._create({})
        resp = self.client.patch(
            "/api/notifications/records-read", data={"tab": "prescription"},
            content_type="application/json", **_auth_header(self.patient_user),
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self._counts(), {"prescription": 0, "labs": 0, "referrals": 1})
        bad = self.client.patch(
            "/api/notifications/records-read", data={"tab": "account"},
            content_type="application/json", **_auth_header(self.patient_user),
        )
        self.assertEqual(bad.status_code, 400)

    def test_reading_the_notification_clears_the_badge(self):
        from notifications.models import Notification
        self._create({})
        note = Notification.objects.filter(recipient=self.patient_user).latest("id")
        self.client.patch(f"/api/notifications/{note.id}/read", **_auth_header(self.patient_user))
        self.assertEqual(self._counts()["referrals"], 0)


class EmrVersioningTests(TestCase):
    """Signed records are locked; corrections are amendments with a reason;
    every version is kept; items on a signed record are voided, not deleted;
    the ROS checklist is validated; health history changes are logged."""

    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="verdoc", email="verdoc@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(
            username="verpat", email="verpat@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        self.appointments = [
            Appointment.objects.create(
                doctor=self.doctor, patient=self.patient, consultation_type="Checkup",
                schedule_date=date(2026, 10, day), schedule_time=time(10, 0), duration_minutes=30,
                status=Appointment.Status.COMPLETED,
            )
            for day in (1, 15)
        ]

    def _api(self, method, path, body=None, user=None):
        headers = _auth_header(user or self.doctor_user)
        if method == "get":
            return self.client.get(f"/api/medical-records{path}", **headers)
        return getattr(self.client, method)(
            f"/api/medical-records{path}", data=json.dumps(body or {}), content_type="application/json", **headers,
        )

    def _create(self, appointment=0, **fields):
        body = {"appointment_id": self.appointments[appointment].id, "diagnosis": "Migraine", **fields}
        resp = self._api("post", "/emr", body)
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()["id"]

    def _sign(self, emr_id):
        from django.utils import timezone
        Emr.objects.filter(id=emr_id).update(signed_at=timezone.now(), signed_by_name="Dr. Ada Lovelace")

    def test_draft_saves_are_versioned_and_diffed(self):
        emr_id = self._create(notes="first")
        self._api("patch", f"/emr/{emr_id}", {"diagnosis": "Cluster headache", "notes": "second"})
        revisions = self._api("get", f"/emr/{emr_id}/revisions").json()
        self.assertEqual([r["version"] for r in revisions], [2, 1])
        self.assertEqual([r["kind"] for r in revisions], ["edited", "created"])
        changes = {c["field"]: c for c in revisions[0]["changes"]}
        self.assertEqual(changes["diagnosis"]["before"], "Migraine")
        self.assertEqual(changes["diagnosis"]["after"], "Cluster headache")
        self.assertEqual(changes["notes"]["after"], "second")  # shown decrypted
        self.assertEqual(Emr.objects.get(id=emr_id).current_version, 2)

    CLINICAL_TEXT = {
        "chief_complaint": "Headache for 3 days",
        "hpi_description": "Throbbing, left side",
        "review_of_systems": "No fever",
        "diagnosis": "Migraine",
        "notes": "Rest and fluids",
    }

    def test_clinical_text_is_stored_encrypted_and_shown_decrypted(self):
        from core.encryption import decrypt_value
        emr_id = self._create(**self.CLINICAL_TEXT)
        stored = Emr.objects.get(id=emr_id)
        for name, value in self.CLINICAL_TEXT.items():
            raw = getattr(stored, name)
            self.assertTrue(raw.startswith("enc::"), name)
            self.assertNotIn(value, raw)
            self.assertEqual(decrypt_value(raw), value)

        data = self._api("get", f"/emr/{emr_id}").json()
        for name, value in self.CLINICAL_TEXT.items():
            self.assertEqual(data[name], value)
        for user in (self.doctor_user, self.patient_user):
            mine = self._api("get", "/me/emr", user=user).json()
            self.assertEqual(mine[0]["diagnosis"], "Migraine")

        patient = self._api("get", f"/patients/{self.patient.id}").json()
        self.assertEqual(patient["latest_emr"]["chief_complaint"], "Headache for 3 days")
        self.assertEqual([e["diagnosis"] for e in patient["encounters"]], ["Migraine"])

    def test_editing_clinical_text_keeps_it_encrypted(self):
        emr_id = self._create(**self.CLINICAL_TEXT)
        resp = self._api("patch", f"/emr/{emr_id}", {"diagnosis": "Tension headache", "review_of_systems": ""})
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["diagnosis"], "Tension headache")
        self.assertEqual(resp.json()["review_of_systems"], "")
        stored = Emr.objects.get(id=emr_id)
        self.assertTrue(stored.diagnosis.startswith("enc::"))
        self.assertEqual(stored.review_of_systems, "")
        self.assertEqual(stored.revisions.count(), 2)
        # Same text again: no new version, even though each encryption differs.
        self._api("patch", f"/emr/{emr_id}", {"diagnosis": "Tension headache", "chief_complaint": "Headache for 3 days"})
        self.assertEqual(stored.revisions.count(), 2)

        changes = {c["field"]: c for c in self._api("get", f"/emr/{emr_id}/revisions").json()[0]["changes"]}
        self.assertEqual(set(changes), {"diagnosis", "review_of_systems"})
        self.assertEqual((changes["diagnosis"]["before"], changes["diagnosis"]["after"]), ("Migraine", "Tension headache"))

    def test_records_saved_before_encryption_still_read(self):
        # Rows from before this change hold plain text until reencrypt_values runs.
        emr = Emr.objects.create(
            doctor=self.doctor, patient=self.patient, appointment=self.appointments[0],
            diagnosis="Old plain diagnosis", chief_complaint="Old complaint",
        )
        data = self._api("get", f"/emr/{emr.id}").json()
        self.assertEqual(data["diagnosis"], "Old plain diagnosis")
        self.assertEqual(data["chief_complaint"], "Old complaint")
        resp = self._api("patch", f"/emr/{emr.id}", {"diagnosis": "Old plain diagnosis", "notes": "added"})
        self.assertEqual(resp.status_code, 200, resp.content)
        emr.refresh_from_db()
        self.assertEqual(emr.diagnosis, "Old plain diagnosis")  # unchanged, so not rewritten
        self.assertTrue(emr.notes.startswith("enc::"))

    def test_pdf_exports_show_decrypted_text(self):
        from reportlab import rl_config
        emr_id = self._create(**self.CLINICAL_TEXT)
        self._sign(emr_id)
        export = self._api("get", f"/emr/{emr_id}/export").json()
        self.assertEqual(export["emr"]["diagnosis"], "Migraine")

        old = rl_config.pageCompression
        rl_config.pageCompression = 0
        try:
            for user in (self.patient_user, self.doctor_user):
                resp = self.client.get("/api/core/backup", **_auth_header(user))
                self.assertEqual(resp.status_code, 200)
                pdf = b"".join(resp.streaming_content) if resp.streaming else resp.content
                self.assertIn(b"Migraine", pdf)
                self.assertNotIn(b"enc::", pdf)
        finally:
            rl_config.pageCompression = old

    def test_saving_without_changes_adds_no_version(self):
        emr_id = self._create()
        self._api("patch", f"/emr/{emr_id}", {"diagnosis": "Migraine"})
        self.assertEqual(Emr.objects.get(id=emr_id).revisions.count(), 1)

    def test_signed_record_is_locked_and_cannot_be_signed_again(self):
        emr_id = self._create()
        self._sign(emr_id)
        resp = self._api("patch", f"/emr/{emr_id}", {"diagnosis": "Changed"})
        self.assertEqual(resp.status_code, 409)
        from core.encryption import decrypt_value
        self.assertEqual(decrypt_value(Emr.objects.get(id=emr_id).diagnosis), "Migraine")
        resp = self.client.post(f"/api/medical-records/emr/{emr_id}/sign", **_auth_header(self.doctor_user))
        self.assertIn(resp.status_code, (409, 422))  # already signed (or no file) — never re-signed
        self.assertEqual(Emr.objects.get(id=emr_id).signed_by_name, "Dr. Ada Lovelace")

    def test_amendment_needs_a_reason_and_a_change_and_keeps_the_signature(self):
        from notifications.models import Notification
        emr_id = self._create()
        self._sign(emr_id)
        signed_at = Emr.objects.get(id=emr_id).signed_at

        self.assertEqual(self._api("post", f"/emr/{emr_id}/amendments", {"diagnosis": "X", "reason": " "}).status_code, 400)
        self.assertEqual(self._api("post", f"/emr/{emr_id}/amendments", {"diagnosis": "Migraine", "reason": "r"}).status_code, 400)
        self.assertEqual(self._api("post", f"/emr/{emr_id}/amendments", {"diagnosis": "", "reason": "r"}).status_code, 400)

        resp = self._api("post", f"/emr/{emr_id}/amendments", {"diagnosis": "Migraine with aura", "reason": "Typo in diagnosis"})
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertEqual(data["diagnosis"], "Migraine with aura")
        self.assertEqual(data["amended_by_name"], "Dr. Ada Lovelace")
        emr = Emr.objects.get(id=emr_id)
        self.assertEqual(emr.signed_at, signed_at)
        latest = self._api("get", f"/emr/{emr_id}/revisions").json()[0]
        self.assertEqual((latest["kind"], latest["reason"]), ("amended", "Typo in diagnosis"))
        self.assertTrue(ActivityLog.objects.filter(user=self.doctor_user, action="amended_medical_record").exists())
        self.assertTrue(Notification.objects.filter(recipient=self.patient_user, title="Medical record amended").exists())

    def test_amending_a_draft_is_refused(self):
        emr_id = self._create()
        resp = self._api("post", f"/emr/{emr_id}/amendments", {"diagnosis": "X", "reason": "r"})
        self.assertEqual(resp.status_code, 400)

    def test_patient_sees_versions_from_signing_on_only(self):
        emr_id = self._create()
        self._api("patch", f"/emr/{emr_id}", {"notes": "draft note"})
        self._sign(emr_id)
        from medical_records.versions import record_revision
        from medical_records.models import EmrRevision
        record_revision(Emr.objects.get(id=emr_id), EmrRevision.Kind.SIGNED, self.doctor_user)
        self._api("post", f"/emr/{emr_id}/amendments", {"notes": "final", "reason": "Clarified"})
        kinds = [r["kind"] for r in self._api("get", f"/emr/{emr_id}/revisions", user=self.patient_user).json()]
        self.assertEqual(kinds, ["amended", "signed"])

    def test_items_on_signed_record_are_voided_not_deleted(self):
        emr_id = self._create()
        rx = self._api("post", f"/emr/{emr_id}/prescriptions", {
            "medication_name": "Ibuprofen", "dosage": "400mg", "frequency": "TID", "duration": "5 days",
        }).json()
        self._sign(emr_id)

        self.assertEqual(self.client.delete(
            f"/api/medical-records/prescriptions/{rx['id']}", **_auth_header(self.doctor_user)
        ).status_code, 409)
        self.assertEqual(self._api("post", f"/prescriptions/{rx['id']}/void", {"reason": ""}).status_code, 400)
        resp = self._api("post", f"/prescriptions/{rx['id']}/void", {"reason": "Wrong dose"})
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()["void_reason"], "Wrong dose")

        doctor_list = self._api("get", f"/emr/{emr_id}/prescriptions").json()
        self.assertEqual(len(doctor_list), 1)
        self.assertIsNotNone(doctor_list[0]["voided_at"])
        self.assertEqual(self._api("get", f"/emr/{emr_id}/prescriptions", user=self.patient_user).json(), [])
        latest = self._api("get", f"/emr/{emr_id}/revisions").json()[0]
        self.assertEqual(latest["kind"], "voided")
        self.assertEqual(latest["changes"][0]["label"], "Prescription voided")

    def test_adding_to_signed_record_is_an_amendment(self):
        emr_id = self._create()
        self._sign(emr_id)
        self._api("post", f"/emr/{emr_id}/prescriptions", {
            "medication_name": "Paracetamol", "dosage": "500mg", "frequency": "QID", "duration": "3 days",
        })
        emr = Emr.objects.get(id=emr_id)
        self.assertIsNotNone(emr.amended_at)
        latest = self._api("get", f"/emr/{emr_id}/revisions").json()[0]
        self.assertEqual(latest["kind"], "amended")
        self.assertEqual(latest["changes"][0]["label"], "Prescription added")

    def test_ros_checklist_is_cleaned_and_validated(self):
        emr_id = self._create(ros_checklist={
            "positive": {"respiratory": ["wheezing", "cough", "cough"], "eyes": []},
            "normal": ["respiratory", "skin"],
        })
        data = self._api("get", f"/emr/{emr_id}").json()
        self.assertEqual(data["ros_checklist"], {"positive": {"respiratory": ["cough", "wheezing"]}, "normal": ["skin"]})
        bad = self._api("patch", f"/emr/{emr_id}", {"ros_checklist": {"positive": {"respiratory": ["telepathy"]}}})
        self.assertEqual(bad.status_code, 400)
        bad = self._api("patch", f"/emr/{emr_id}", {"ros_checklist": {"normal": ["aura"]}})
        self.assertEqual(bad.status_code, 400)

    def test_editing_an_older_record_does_not_overwrite_current_health_history(self):
        from medical_records.models import PatientHealthHistory
        old_id = self._create(appointment=0, allergies="Penicillin")
        self._create(appointment=1, allergies="Penicillin, Sulfa")
        self._api("patch", f"/emr/{old_id}", {"diagnosis": "Migraine (corrected)"})
        history = PatientHealthHistory.objects.get(patient=self.patient, doctor=self.doctor)
        self.assertEqual(history.allergies, "Penicillin, Sulfa")

    def test_health_history_changes_are_logged_with_source(self):
        self._create(allergies="Penicillin")
        resp = self._api("post", "/patient-health-history", {
            "doctor_id": self.doctor.id, "allergies": "Penicillin, Latex",
        }, user=self.patient_user)
        self.assertEqual(resp.status_code, 200, resp.content)
        changes = self._api("get", f"/patient-health-history/changes?patient_id={self.patient.id}").json()
        latest = changes[0]
        self.assertEqual((latest["field"], latest["old_value"], latest["new_value"]), ("allergies", "Penicillin", "Penicillin, Latex"))
        self.assertEqual(latest["source"], "patient")
        self.assertEqual(changes[-1]["source"], "emr")


class PrescriptionTemplateTests(TestCase):
    """My Prescriptions: a doctor's own templates, strictly validated, and
    applied to an EMR as ordinary prescriptions."""

    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username="tpldoc", email="tpldoc@test.com", password="pass1234",
            first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.other_user = User.objects.create_user(
            username="tplother", email="tplother@test.com", password="pass1234", role=User.Role.DOCTOR,
        )
        Doctor.objects.create(user=self.other_user, verification_status=True)
        self.patient_user = User.objects.create_user(
            username="tplpat", email="tplpat@test.com", password="pass1234",
            first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="Checkup",
            schedule_date=date(2026, 10, 1), schedule_time=time(10, 0), duration_minutes=30,
            status=Appointment.Status.COMPLETED,
        )
        self.emr = Emr.objects.create(appointment=appointment, doctor=self.doctor, patient=self.patient, diagnosis="UTI")

    def _api(self, method, path, body=None, user=None):
        headers = _auth_header(user or self.doctor_user)
        if method == "get":
            return self.client.get(f"/api/medical-records{path}", **headers)
        return getattr(self.client, method)(
            f"/api/medical-records{path}", data=json.dumps(body or {}), content_type="application/json", **headers,
        )

    def _item(self, **over):
        item = {"medication_name": "Nitrofurantoin", "dose_amount": "100", "dose_unit": "mg",
                "frequency": "twice_daily", "duration_value": "5", "duration_unit": "day", "instructions": "With food"}
        item.update(over)
        return item

    def _template(self, **over):
        body = {"name": "Uncomplicated UTI (adult)", "condition": "UTI", "notes": "", "adult_only": True,
                "items": [self._item(), self._item(medication_name="Paracetamol", dose_amount="500",
                                                   frequency="as_needed", duration_value="3", instructions="")]}
        body.update(over)
        return body

    def test_create_and_list_shows_readable_lines(self):
        resp = self._api("post", "/prescription-templates", self._template(name="  Uncomplicated   UTI (adult) "))
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertEqual(data["name"], "Uncomplicated UTI (adult)")  # spaces tidied
        first = data["items"][0]
        self.assertEqual((first["dose_text"], first["frequency_label"], first["duration_text"]), ("100 mg", "Twice a day", "5 days"))
        self.assertEqual(first["dose_amount"], "100")
        listed = self._api("get", "/prescription-templates?search=paracet").json()
        self.assertEqual([t["name"] for t in listed], ["Uncomplicated UTI (adult)"])

    def test_validation_messages_name_the_field_and_medicine(self):
        cases = [
            (self._template(name="  "), "Template name is required."),
            (self._template(name="UT"), "Template name must be at least 3 characters."),
            (self._template(condition="123"), "Condition must contain letters."),
            (self._template(items=[]), "Add at least one medicine."),
            (self._template(items=[self._item(dose_amount="abc")]), "Medicine 1: Dose must be a number."),
            (self._template(items=[self._item(dose_amount="0")]), "Medicine 1: Dose must be greater than 0."),
            (self._template(items=[self._item(dose_unit="mgg")]), "Medicine 1: Choose a dose unit from the list."),
            (self._template(items=[self._item(frequency="twise")]), "Medicine 1: Choose how often from the list."),
            (self._template(items=[self._item(duration_value="2.5")]), "Medicine 1: Duration must be a whole number."),
            (self._template(items=[self._item(duration_value="13", duration_unit="month")]),
             "Medicine 1: Duration must be between 1 and 12 months."),
            (self._template(items=[self._item(), self._item(medication_name="nitrofurantoin ")]),
             "Medicine 2: Nitrofurantoin is already medicine 1."),
            (self._template(items=[self._item(medication_name="Amox<script>")]),
             "Medicine 1: Medicine name has characters that aren't allowed."),
        ]
        for body, message in cases:
            resp = self._api("post", "/prescription-templates", body)
            self.assertEqual(resp.status_code, 400, (message, resp.content))
            self.assertEqual(resp.json()["detail"], message)

    def test_names_are_unique_per_doctor_case_insensitive(self):
        self._api("post", "/prescription-templates", self._template())
        resp = self._api("post", "/prescription-templates", self._template(name="uncomplicated uti (ADULT)"))
        self.assertEqual(resp.status_code, 409)
        # Another doctor may use the same name.
        self.assertEqual(self._api("post", "/prescription-templates", self._template(), user=self.other_user).status_code, 200)

    def test_templates_are_private(self):
        tid = self._api("post", "/prescription-templates", self._template()).json()["id"]
        self.assertEqual(self._api("get", f"/prescription-templates/{tid}", user=self.other_user).status_code, 404)
        self.assertEqual(self._api("get", "/prescription-templates", user=self.other_user).json(), [])
        self.assertEqual(self._api("get", "/prescription-templates", user=self.patient_user).status_code, 403)

    def test_edit_duplicate_favorite_delete(self):
        tid = self._api("post", "/prescription-templates", self._template()).json()["id"]
        edited = self._api("put", f"/prescription-templates/{tid}", self._template(items=[self._item(dose_amount="50")]))
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual(len(edited.json()["items"]), 1)
        self.assertEqual(edited.json()["items"][0]["dose_text"], "50 mg")

        copy1 = self._api("post", f"/prescription-templates/{tid}/duplicate").json()
        copy2 = self._api("post", f"/prescription-templates/{tid}/duplicate").json()
        self.assertEqual((copy1["name"], copy2["name"]), ("Uncomplicated UTI (adult) (copy)", "Uncomplicated UTI (adult) (copy 2)"))

        fav = self._api("post", f"/prescription-templates/{copy2['id']}/favorite", {"is_favorite": True}).json()
        self.assertTrue(fav["is_favorite"])
        listed = self._api("get", "/prescription-templates").json()
        self.assertEqual(listed[0]["id"], copy2["id"])  # favorites first
        self.assertEqual([t["id"] for t in self._api("get", "/prescription-templates?favorites=true").json()], [copy2["id"]])

        self.assertEqual(self._api("delete", f"/prescription-templates/{tid}").status_code, 200)
        self.assertEqual(self._api("get", f"/prescription-templates/{tid}").status_code, 404)

    def test_apply_adds_reviewed_lines_with_one_notification(self):
        from notifications.models import Notification
        tid = self._api("post", "/prescription-templates", self._template()).json()["id"]
        before = Notification.objects.filter(recipient=self.patient_user).count()
        resp = self._api("post", f"/emr/{self.emr.id}/prescriptions/from-template", {
            "template_id": tid,
            "items": [self._item(dose_amount="1", dose_unit="tablet"), self._item(medication_name="Paracetamol", dose_amount="0.5", dose_unit="g", duration_value="1", duration_unit="week")],
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        rows = [(p["medication_name"], p["dosage"], p["frequency"], p["duration"]) for p in resp.json()]
        self.assertEqual(rows, [("Nitrofurantoin", "1 tablet", "Twice a day", "5 days"), ("Paracetamol", "0.5 g", "Twice a day", "1 week")])
        self.assertEqual(Notification.objects.filter(recipient=self.patient_user).count(), before + 1)
        latest = self._api("get", f"/emr/{self.emr.id}/revisions").json()[0]
        self.assertIn('from template "Uncomplicated UTI (adult)"', latest["reason"])
        # The patient sees them like any other prescription.
        seen = self._api("get", f"/emr/{self.emr.id}/prescriptions", user=self.patient_user).json()
        self.assertEqual(sorted(p["medication_name"] for p in seen), ["Nitrofurantoin", "Paracetamol"])

    def test_apply_validates_and_stays_within_own_records(self):
        bad = self._api("post", f"/emr/{self.emr.id}/prescriptions/from-template", {"items": [self._item(frequency="")]})
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.emr.prescriptions.count(), 0)
        other_tid = self._api("post", "/prescription-templates", self._template(), user=self.other_user).json()["id"]
        resp = self._api("post", f"/emr/{self.emr.id}/prescriptions/from-template", {"template_id": other_tid, "items": [self._item()]})
        self.assertEqual(resp.status_code, 404)
        resp = self._api("post", f"/emr/{self.emr.id}/prescriptions/from-template", {"items": [self._item()]}, user=self.other_user)
        self.assertEqual(resp.status_code, 404)

    def test_apply_to_signed_record_is_an_amendment(self):
        from django.utils import timezone
        Emr.objects.filter(id=self.emr.id).update(signed_at=timezone.now())
        resp = self._api("post", f"/emr/{self.emr.id}/prescriptions/from-template", {"items": [self._item()]})
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIsNotNone(Emr.objects.get(id=self.emr.id).amended_at)


class EmrExportTests(TestCase):
    """GET /emr/{id}/export: what the doctor's PDF copy of a signed record shows."""

    def setUp(self):
        from django.utils import timezone
        from core.encryption import encrypt_value

        self.doctor_user = User.objects.create_user(
            username="xdoc", email="xdoc@test.com", password="x", first_name="Ada", last_name="Lovelace", role=User.Role.DOCTOR,
        )
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True, specialization="Cardiology, Internal Medicine")
        self.patient_user = User.objects.create_user(
            username="xpat", email="xpat@test.com", password="x", first_name="Grace", last_name="Hopper", role=User.Role.PATIENT,
        )
        self.patient = Patient.objects.create(user=self.patient_user)
        self.emr = Emr.objects.create(
            doctor=self.doctor, patient=self.patient, name="Follow-up", visit_date=date(2026, 10, 20), diagnosis="Hypertension",
            notes=encrypt_value("Secret clinical note"), allergies="Penicillin", signed_at=timezone.now(), signed_by_name="Dr. Ada Lovelace",
        )
        self.emr.prescriptions.create(medication_name="Amlodipine", dosage="5 mg", frequency="Once a day", duration="30 days")
        self.emr.prescriptions.create(
            medication_name="Losartan", dosage="50 mg", frequency="Once a day", duration="30 days",
            voided_at=timezone.now(), void_reason="Wrong medicine",
        )
        self.url = f"/api/medical-records/emr/{self.emr.id}/export"

    def _get(self, user=None, url=None):
        return self.client.get(url or self.url, **_auth_header(user or self.doctor_user))

    def test_returns_the_full_record(self):
        resp = self._get()
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()
        self.assertEqual(data["emr"]["diagnosis"], "Hypertension")
        self.assertEqual(data["emr"]["notes"], "Secret clinical note")
        self.assertEqual(data["visit_date"], "2026-10-20")
        self.assertEqual(data["doctor_specialization"], "Cardiology")
        # Voided items stay on a signed record, marked as voided.
        self.assertEqual([(p["medication_name"], bool(p["voided_at"])) for p in data["prescriptions"]],
                         [("Amlodipine", False), ("Losartan", True)])

    def test_health_history_is_current_not_a_copy_from_signing(self):
        from medical_records.models import PatientHealthHistory

        PatientHealthHistory.objects.create(patient=self.patient, doctor=self.doctor, allergies="Penicillin")
        self.assertEqual(self._get().json()["health_history"]["allergies"], "Penicillin")
        PatientHealthHistory.objects.filter(patient=self.patient).update(allergies="Penicillin, Sulfa")
        data = self._get().json()
        self.assertEqual(data["health_history"]["allergies"], "Penicillin, Sulfa")
        self.assertEqual(data["emr"]["allergies"], "Penicillin")

    def test_other_visits_are_this_doctors_signed_ones_only(self):
        from django.utils import timezone

        earlier = Emr.objects.create(doctor=self.doctor, patient=self.patient, visit_date=date(2026, 1, 5), diagnosis="Flu", signed_at=timezone.now())
        earlier.prescriptions.create(medication_name="Paracetamol", dosage="500 mg", frequency="As needed", duration="3 days")
        earlier.prescriptions.create(medication_name="Voided", dosage="1", frequency="x", duration="1", voided_at=timezone.now())
        later = Emr.objects.create(doctor=self.doctor, patient=self.patient, visit_date=date(2026, 10, 25), diagnosis="Check", signed_at=timezone.now())
        Emr.objects.create(doctor=self.doctor, patient=self.patient, visit_date=date(2026, 10, 26), diagnosis="Draft")
        other_user = User.objects.create_user(username="xdoc2", email="xdoc2@test.com", password="x", role=User.Role.DOCTOR)
        other = Doctor.objects.create(user=other_user, verification_status=True)
        Emr.objects.create(doctor=other, patient=self.patient, visit_date=date(2026, 10, 27), diagnosis="Elsewhere", signed_at=timezone.now())

        visits = self._get().json()["other_visits"]
        self.assertEqual([v["id"] for v in visits], [later.id, earlier.id])
        self.assertEqual(visits[1]["medicines"], ["Paracetamol 500 mg"])

    def test_includes_amendments_and_reflects_them(self):
        resp = self.client.post(
            f"/api/medical-records/emr/{self.emr.id}/amendments",
            data=json.dumps({"diagnosis": "Stage 2 hypertension", "reason": "Lab results came back"}),
            content_type="application/json", **_auth_header(self.doctor_user),
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        data = self._get().json()
        self.assertEqual(data["emr"]["diagnosis"], "Stage 2 hypertension")
        self.assertEqual([(r["kind"], r["reason"]) for r in data["revisions"]], [("amended", "Lab results came back")])

    def test_only_signed_records(self):
        Emr.objects.filter(id=self.emr.id).update(signed_at=None)
        resp = self._get()
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Sign this record", resp.json()["detail"])

    def test_only_the_records_doctor(self):
        self.assertEqual(self._get(user=self.patient_user).status_code, 403)
        other_user = User.objects.create_user(username="xdoc3", email="xdoc3@test.com", password="x", role=User.Role.DOCTOR)
        Doctor.objects.create(user=other_user, verification_status=True)
        self.assertEqual(self._get(user=other_user).status_code, 404)

    def test_download_is_logged(self):
        self._get()
        log = ActivityLog.objects.filter(user=self.doctor_user, action=ActivityLog.Action.VIEWED_MEDICAL_RECORD).latest("id")
        self.assertIn(f"Downloaded medical record #{self.emr.id}", log.details)


class NameFormattingTests(TestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(username="ndoc", email="ndoc@test.com", password="x", first_name="ana", last_name="CRUZ", role=User.Role.DOCTOR)
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(username="npat", email="npat@test.com", password="x", first_name="mike", last_name="c.", role=User.Role.PATIENT)
        self.patient = Patient.objects.create(user=self.patient_user)
        self.appointment = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, consultation_type="General", schedule_date=date(2026, 10, 1),
            schedule_time=time(10, 0), duration_minutes=30, status=Appointment.Status.COMPLETED,
        )

    def test_saving_formats_the_name(self):
        self.patient_user.refresh_from_db()
        self.assertEqual((self.patient_user.first_name, self.patient_user.last_name), ("Mike", "C."))
        self.patient_user.first_name = "MICHAEL"
        self.patient_user.save(update_fields=["first_name"])
        self.patient_user.refresh_from_db()
        self.assertEqual(self.patient_user.first_name, "Michael")

    def test_names_already_stored_badly_still_read_well(self):
        User.objects.filter(pk=self.patient_user.pk).update(first_name="mike", last_name="c.")
        rows = self.client.get("/api/medical-records/patients", **_auth_header(self.doctor_user)).json()["items"]
        self.assertEqual((rows[0]["first_name"], rows[0]["last_name"]), ("Mike", "C."))
        detail = self.client.get(f"/api/medical-records/patients/{self.patient.id}", **_auth_header(self.doctor_user)).json()
        self.assertEqual((detail["first_name"], detail["last_name"]), ("Mike", "C."))
        emr = Emr.objects.create(doctor=self.doctor, patient=self.patient, visit_date=date(2026, 10, 1))
        data = self.client.get(f"/api/medical-records/emr/{emr.id}", **_auth_header(self.doctor_user)).json()
        self.assertEqual(data["patient_name"], "Mike C.")
        appt = self.client.get(f"/api/appointments/{self.appointment.id}", **_auth_header(self.doctor_user)).json()
        self.assertEqual((appt["patient_first_name"], appt["patient_last_name"]), ("Mike", "C."))

    def test_search_still_finds_them(self):
        rows = self.client.get("/api/medical-records/patients?search=mike", **_auth_header(self.doctor_user)).json()["items"]
        self.assertEqual(len(rows), 1)


class PrescriptionFileTests(TestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(
            MEDIA_ROOT=media,
            STORAGES={
                "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
                "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
            },
        )
        override.enable()
        self.addCleanup(override.disable)
        self.doctor_user = User.objects.create_user(username="fd", email="fd@test.com", password="x", first_name="Ana", last_name="Cruz", role=User.Role.DOCTOR, phone="09171234567")
        self.doctor = Doctor.objects.create(user=self.doctor_user, verification_status=True)
        self.patient_user = User.objects.create_user(username="fp", email="fp@test.com", password="x", first_name="Mike", last_name="C.", role=User.Role.PATIENT)
        self.patient = Patient.objects.create(user=self.patient_user)
        self.emr = Emr.objects.create(doctor=self.doctor, patient=self.patient, visit_date=date(2026, 10, 1), diagnosis="Flu")

    def _picture(self, name="slip.jpg"):
        buf = io.BytesIO()
        Image.new("RGB", (8, 8), "white").save(buf, "JPEG")
        return SimpleUploadedFile(name, buf.getvalue(), content_type="image/jpeg")

    def _pdf(self, name="slip.pdf", body=b"%PDF-1.4 test"):
        return SimpleUploadedFile(name, body, content_type="application/pdf")

    def _upload(self, upload, user=None, emr=None):
        return self.client.post(
            f"/api/medical-records/emr/{(emr or self.emr).id}/prescription-files", {"file": upload},
            **_auth_header(user or self.doctor_user),
        )

    def _files(self, user=None):
        return self.client.get(f"/api/medical-records/emr/{self.emr.id}/prescription-files", **_auth_header(user or self.patient_user)).json()

    def test_doctor_uploads_a_picture_and_a_document_and_the_patient_sees_them(self):
        picture = self._upload(self._picture())
        self.assertEqual(picture.status_code, 200, picture.content)
        self.assertTrue(picture.json()["is_image"])
        document = self._upload(self._pdf())
        self.assertEqual(document.status_code, 200, document.content)
        self.assertFalse(document.json()["is_image"])
        self.assertEqual(document.json()["file_type"], "application/pdf")
        rows = self._files()
        self.assertEqual({r["file_name"] for r in rows}, {"slip.jpg", "slip.pdf"})
        self.assertNotIn("slip", rows[0]["url"])  # stored under a random name
        n = Notification.objects.filter(recipient=self.patient_user).latest("id")
        self.assertEqual(n.link, f"/patient-profile?tab=prescription&visit={self.emr.id}")

    def test_refuses_anything_else(self):
        for upload, message in [
            (SimpleUploadedFile("x.exe", b"MZ"), "Upload a picture"),
            (SimpleUploadedFile("page.html", b"<script>"), "Upload a picture"),
            (SimpleUploadedFile("drawing.svg", b"<svg/>"), "Upload a picture"),
            (SimpleUploadedFile("fake.jpg", b"not a picture"), "couldn't be opened"),
            (SimpleUploadedFile("fake.pdf", b"not a pdf"), "couldn't be opened"),
            (SimpleUploadedFile("big.pdf", b"%PDF-" + b"0" * (15 * 1024 * 1024)), "up to 15 MB"),
        ]:
            resp = self._upload(upload)
            self.assertEqual(resp.status_code, 400, upload.name)
            self.assertIn(message, resp.json()["detail"], upload.name)
        self.assertEqual(self._files(), [])

    def test_only_the_records_doctor_can_upload(self):
        self.assertEqual(self._upload(self._picture(), user=self.patient_user).status_code, 403)
        other_user = User.objects.create_user(username="fd2", email="fd2@test.com", password="x", role=User.Role.DOCTOR)
        Doctor.objects.create(user=other_user, verification_status=True)
        self.assertEqual(self._upload(self._picture(), user=other_user).status_code, 404)

    def test_another_patient_cannot_list_them(self):
        self._upload(self._picture())
        other = User.objects.create_user(username="fp2", email="fp2@test.com", password="x", role=User.Role.PATIENT)
        Patient.objects.create(user=other)
        resp = self.client.get(f"/api/medical-records/emr/{self.emr.id}/prescription-files", **_auth_header(other))
        self.assertEqual(resp.status_code, 404)

    def test_on_a_draft_it_can_be_removed_and_on_a_signed_record_only_voided(self):
        file_id = self._upload(self._picture()).json()["id"]
        url = f"/api/medical-records/prescription-files/{file_id}"
        self.assertEqual(self.client.post(f"{url}/void", data=json.dumps({"reason": "x"}), content_type="application/json", **_auth_header(self.doctor_user)).status_code, 400)
        self.assertEqual(self.client.delete(url, **_auth_header(self.doctor_user)).status_code, 200)
        self.assertEqual(self._files(), [])

        file_id = self._upload(self._picture()).json()["id"]
        url = f"/api/medical-records/prescription-files/{file_id}"
        Emr.objects.filter(id=self.emr.id).update(signed_at=timezone.now())
        self.assertEqual(self.client.delete(url, **_auth_header(self.doctor_user)).status_code, 409)
        voided = self.client.post(f"{url}/void", data=json.dumps({"reason": "Wrong patient"}), content_type="application/json", **_auth_header(self.doctor_user))
        self.assertEqual(voided.status_code, 200, voided.content)
        self.assertEqual(self._files(), [])  # hidden from the patient...
        self.assertEqual(self._files(user=self.doctor_user)[0]["void_reason"], "Wrong patient")  # ...kept for the doctor

    def test_uploading_to_a_signed_record_is_an_amendment_in_the_version_history(self):
        Emr.objects.filter(id=self.emr.id).update(signed_at=timezone.now())
        self.assertEqual(self._upload(self._picture()).status_code, 200)
        emr = Emr.objects.get(id=self.emr.id)
        self.assertIsNotNone(emr.amended_at)
        history = self.client.get(f"/api/medical-records/emr/{emr.id}/revisions", **_auth_header(self.doctor_user)).json()
        self.assertEqual(history[0]["reason"], "Uploaded prescription: slip.jpg")

    def test_older_versions_without_files_still_compare(self):
        record_revision(self.emr, EmrRevision.Kind.EDITED, self.doctor_user)
        EmrRevision.objects.filter(emr=self.emr).update(snapshot={"items": {"prescriptions": []}})
        self._upload(self._picture())
        history = self.client.get(f"/api/medical-records/emr/{self.emr.id}/revisions", **_auth_header(self.doctor_user)).json()
        self.assertEqual(history[0]["changes"][-1]["label"], "Uploaded prescription added")

    def test_the_export_includes_them(self):
        self._upload(self._pdf())
        Emr.objects.filter(id=self.emr.id).update(signed_at=timezone.now())
        data = self.client.get(f"/api/medical-records/emr/{self.emr.id}/export", **_auth_header(self.doctor_user)).json()
        self.assertEqual([f["file_name"] for f in data["prescription_files"]], ["slip.pdf"])

    def test_the_doctors_number_is_masked_on_a_referral(self):
        ref = self.emr.referrals.create(receiving_facility="St. Luke's")
        data = self.client.get(f"/api/medical-records/emr/{self.emr.id}/referrals", **_auth_header(self.patient_user)).json()
        self.assertEqual(data[0]["id"], ref.id)
        self.assertEqual(data[0]["doctor_contact"], "09\u2022\u2022\u2022\u2022\u20224567")
        self.assertNotIn("09171234567", json.dumps(data))

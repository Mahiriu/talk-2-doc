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
        self.assertEqual(data["doctor_contact"], "09171234567")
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

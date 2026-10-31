import api from "./axios";
import { extractError } from "./extractError";

// GET a paginated, filterable list of the patients the logged-in doctor treats.
// Returns the raw ninja-pagination shape: { items: [...], count: <number> }.
export const listMyPatients = async ({ search, status, page = 1 } = {}) => {
  try {
    const { data } = await api.get("/medical-records/patients", {
      params: {
        search: search || undefined,
        status: status || undefined,
        page,
      },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET one patient's aggregated record (demographics, latest EMR, encounter
// history, prescriptions) — doctor must have an appointment with them.
export const getPatientDetail = async (patientId) => {
  try {
    const { data } = await api.get(`/medical-records/patients/${patientId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in user's own EMRs — a doctor gets the ones they wrote,
// a patient gets the ones written about them (same endpoint, backend scopes
// it by role).
export const listMyEmr = async () => {
  try {
    const { data } = await api.get("/medical-records/me/emr");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a single EMR (used when switching between a patient's past encounters).
export const getEmr = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH an EMR (diagnosis / notes / etc. are all optional/partial).
// A prescription uploaded as a picture or a document (doctor only to add or remove).
export const listPrescriptionFiles = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}/prescription-files`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

export const uploadPrescriptionFile = async (emrId, file) => {
  try {
    const body = new FormData();
    body.append("file", file);
    const { data } = await api.post(`/medical-records/emr/${emrId}/prescription-files`, body);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

export const deletePrescriptionFile = async (id) => {
  try {
    await api.delete(`/medical-records/prescription-files/${id}`);
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET everything the PDF copy of a signed record shows, read fresh (doctor only).
export const getEmrExport = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}/export`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const updateEmr = async (emrId, changes) => {
  try {
    const { data } = await api.patch(`/medical-records/emr/${emrId}`, changes);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the prescriptions attached to one EMR (used when switching encounters).
export const listPrescriptions = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}/prescriptions`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new EMR for one of the doctor's appointments that doesn't have one
// yet — this is how "Add Encounter" creates a new visit record.
export const createEmr = async (data) => {
  try {
    const { data: emr } = await api.post("/medical-records/emr", data);
    return emr;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST the doctor's signature (a File — either a drawn-canvas blob or an
// uploaded image) to finalize an EMR. Same signature is displayed for both
// the "Clinical Staff Signature" and "Provider Signature" lines.
export const signEmr = async (emrId, file) => {
  try {
    const body = new FormData();
    body.append("signature", file);
    // Don't set a Content-Type header here — the browser must generate one
    // itself (with the multipart boundary) from the FormData body. Setting
    // it manually strips the boundary and the backend can't parse the body.
    const { data } = await api.post(`/medical-records/emr/${emrId}/sign`, body);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new prescription onto an EMR — doctor-only.
export const addPrescription = async (emrId, data) => {
  try {
    const { data: prescription } = await api.post(`/medical-records/emr/${emrId}/prescriptions`, data);
    return prescription;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// DELETE a prescription — doctor-only, lets a mis-entered entry be removed
// before the record is finalized.
export const deletePrescription = async (prescriptionId) => {
  try {
    const { data } = await api.delete(`/medical-records/prescriptions/${prescriptionId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET Patient's Health History for a doctor or patient
export const getPatientHealthHistory = async ({ doctorId, patientId } = {}) => {
  try {
    const { data } = await api.get("/medical-records/patient-health-history", {
      params: {
        doctor_id: doctorId || undefined,
        patient_id: patientId || undefined,
      },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST / Save Patient's Health History
export const savePatientHealthHistory = async (payload) => {
  try {
    const { data } = await api.post("/medical-records/patient-health-history", payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// ---- Lab requests (tests a doctor asks the patient to have done) ----------

// POST a lab request on one of the doctor's EMRs:
// { tests: [codes], other_tests, clinical_impression, preparation, priority }.
export const addLabRequest = async (emrId, data) => {
  try {
    const { data: labRequest } = await api.post(`/medical-records/emr/${emrId}/lab-requests`, data);
    return labRequest;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET the lab requests attached to one EMR (doctor or that EMR's patient).
export const listLabRequests = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}/lab-requests`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET every lab request of the logged-in user (a patient's own, or the ones
// a doctor wrote), newest first.
export const listMyLabRequests = async () => {
  try {
    const { data } = await api.get("/medical-records/me/lab-requests");
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// DELETE a lab request — doctor-only.
export const deleteLabRequest = async (labRequestId) => {
  try {
    const { data } = await api.delete(`/medical-records/lab-requests/${labRequestId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// ---- Referrals (sending the patient to another facility or specialist) ----

// POST a referral on one of the doctor's EMRs (see ReferralCreateSchema).
export const addReferral = async (emrId, data) => {
  try {
    const { data: referral } = await api.post(`/medical-records/emr/${emrId}/referrals`, data);
    return referral;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET the referrals attached to one EMR (doctor or that EMR's patient).
export const listReferrals = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}/referrals`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET every referral of the logged-in user, newest first.
export const listMyReferrals = async () => {
  try {
    const { data } = await api.get("/medical-records/me/referrals");
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// DELETE a referral — doctor-only.
export const deleteReferral = async (referralId) => {
  try {
    const { data } = await api.delete(`/medical-records/referrals/${referralId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST a correction to a signed EMR: any of the record's fields plus a
// required `reason`. The original signature stays; the record is marked
// amended and the previous version kept.
export const amendEmr = async (emrId, changes) => {
  try {
    const { data } = await api.post(`/medical-records/emr/${emrId}/amendments`, changes);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET every version of an EMR, newest first, each with `changes`
// ([{ label, before, after }]) from the version before it.
export const listEmrRevisions = async (emrId) => {
  try {
    const { data } = await api.get(`/medical-records/emr/${emrId}/revisions`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST a void (with a reason) for an item on a signed EMR. `kind` is
// "prescriptions", "lab-requests" or "referrals"; drafts use the delete calls.
export const voidRecordItem = async (kind, id, reason) => {
  try {
    const { data } = await api.post(`/medical-records/${kind}/${id}/void`, { reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET who changed which health-history field and when (latest 50).
export const listHealthHistoryChanges = async ({ doctorId, patientId } = {}) => {
  try {
    const { data } = await api.get("/medical-records/patient-health-history/changes", {
      params: { doctor_id: doctorId || undefined, patient_id: patientId || undefined },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

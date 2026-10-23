import api from "./axios";
import { extractError } from "./extractError";

// GET the logged-in doctor's own full profile: fields, stats, and the
// top-visit-reasons chart data.
export const getMyDoctorProfile = async () => {
  try {
    const { data } = await api.get("/doctors/me/profile");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH editable fields on the logged-in doctor's own profile.
export const updateMyDoctorProfile = async (payload) => {
  try {
    const { data } = await api.patch("/doctors/me/profile", payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PUT the full list of hospitals the logged-in doctor practices at, in
// display order: [{ hospital_name, location, role, is_primary }]. The list is
// saved as a whole (an empty list removes them all). Returns the updated profile.
export const saveMyAffiliations = async (affiliations) => {
  try {
    const { data } = await api.put("/doctors/me/affiliations", affiliations);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET hospital names already entered on Talk2Doc, offered as suggestions so
// doctors at the same hospital end up with the same spelling.
export const getHospitalSuggestions = async () => {
  try {
    const { data } = await api.get("/doctors/hospital-suggestions");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new profile photo (multipart) for the logged-in doctor.
export const uploadMyDoctorPhoto = async (file) => {
  try {
    const form = new FormData();
    form.append("file", file);
    const { data } = await api.post("/doctors/me/profile/photo", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in doctor's own full weekly schedule (including days/slots
// that are currently inactive), used to populate the schedule editor.
export const getMyAvailability = async () => {
  try {
    const { data } = await api.get("/doctors/me/availability");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PUT replace all availability slots in a single atomic batch
export const batchSaveAvailability = async (slotsPayload) => {
  try {
    const { data } = await api.put("/doctors/me/availability", slotsPayload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new availability slot for one weekday.
export const createAvailability = async (payload) => {
  try {
    const { data } = await api.post("/doctors/me/availability", payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH an existing availability slot (time frame and/or session length).
export const updateAvailability = async (id, payload) => {
  try {
    const { data } = await api.patch(`/doctors/me/availability/${id}`, payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// DELETE an availability slot (marks that weekday as unavailable).
export const deleteAvailability = async (id) => {
  try {
    const { data } = await api.delete(`/doctors/me/availability/${id}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in doctor's own consultation rates, used to populate the
// consultation fee field in the schedule editor.
export const getMyRates = async () => {
  try {
    const { data } = await api.get("/doctors/me/rates");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new consultation rate for the logged-in doctor.
export const createRate = async (payload) => {
  try {
    const { data } = await api.post("/doctors/me/rates", payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH an existing consultation rate (e.g. the fee amount).
export const updateRate = async (id, payload) => {
  try {
    const { data } = await api.patch(`/doctors/me/rates/${id}`, payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in doctor's own license history (most recent first) —
// used to show the license photos/dates submitted at registration and to
// compute Active/Expiring/Expired status before allowing verification.
export const getMyLicenses = async () => {
  try {
    const { data } = await api.get("/doctors/me/license");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a renewed license (multipart) for the logged-in doctor — always
// creates a new DoctorLicense row (pending re-verification), matching how
// the backend already treats every license submission.
export const renewMyLicense = async (payload, frontFile, backFile) => {
  try {
    const form = new FormData();
    form.append("license_number", payload.license_number);
    form.append("registration_number", payload.registration_number);
    form.append("registration_date", payload.registration_date);
    form.append("valid_from", payload.registration_date);
    form.append("expiry_date", payload.expiry_date);
    form.append("issuing_authority", payload.issuing_authority);
    form.append("license_front", frontFile);
    form.append("license_back", backFile);
    const { data } = await api.post("/doctors/me/license", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in doctor's own uploaded verification documents.
export const getMyVerificationDocuments = async () => {
  try {
    const { data } = await api.get("/doctors/me/verification-documents");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST (upload/replace) one verification document by type, e.g.
// "license_certificate" | "license_id" | "national_id".
export const uploadVerificationDocument = async (documentType, file) => {
  try {
    const form = new FormData();
    form.append("document_type", documentType);
    form.append("file", file);
    const { data } = await api.post("/doctors/me/verification-documents", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a request for staff to review the doctor's verification — picks up
// their most recent license automatically; the real evidence is whatever
// they've uploaded via uploadVerificationDocument above.
export const submitForVerification = async () => {
  try {
    const { data } = await api.post("/doctors/me/verification", {});
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in doctor's own identity-verification review history
// (status, review notes) — most recent first.
export const getMyVerificationHistory = async () => {
  try {
    const { data } = await api.get("/doctors/me/verification");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// Query key for the listing status (shared by the dashboard card and the
// schedule page, which refreshes it after saving).
export const LISTING_STATUS_KEY = ["doctor", "listing-status"];

// GET whether patients can find the logged-in doctor in the public list, and
// what's still missing if not: { listed, steps: [{key,label,done,hint,link}],
// blockers: [{key,label}], missing: [labels] } (backend accounts/listing.py).
export const getMyListingStatus = async () => {
  try {
    const { data } = await api.get("/accounts/doctors/me/listing-status");
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

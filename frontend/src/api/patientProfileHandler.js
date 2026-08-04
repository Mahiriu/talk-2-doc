import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// GET the logged-in patient's own profile.
export const getMyPatientProfile = async () => {
  try {
    const { data } = await api.get("/accounts/patients/me/profile");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH editable fields on the logged-in patient's own profile.
export const updateMyPatientProfile = async (payload) => {
  try {
    const { data } = await api.patch("/accounts/patients/me/profile", payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new profile photo (multipart) for the logged-in patient.
export const uploadMyPatientPhoto = async (file) => {
  try {
    const form = new FormData();
    form.append("file", file);
    const { data } = await api.post("/accounts/patients/me/profile/photo", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST parental consent (multipart) for a minor patient — guardian info +
// front/back ID photos. Called right after registration, while the
// just-registered account is still briefly authenticated (see PatientRegister.jsx).
export const submitParentalConsent = async (payload, idFrontFile, idBackFile) => {
  try {
    const form = new FormData();
    form.append("guardian_name", payload.guardianName);
    form.append("family_role", payload.familyRole);
    form.append("id_type", payload.idType);
    form.append("consent_given", "true");
    form.append("id_front", idFrontFile);
    form.append("id_back", idBackFile);
    const { data } = await api.post("/accounts/patients/me/parental-consent", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

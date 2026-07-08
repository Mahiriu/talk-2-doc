import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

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

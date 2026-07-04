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

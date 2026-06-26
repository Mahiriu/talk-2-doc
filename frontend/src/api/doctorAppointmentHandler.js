import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// GET everything the doctor dashboard needs in one round-trip:
// stats, weekly patient counts, revenue trend, and today's appointments.
export const getDoctorDashboard = async () => {
  try {
    const { data } = await api.get("/doctor/dashboard/");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a filtered, paginated list of doctors for the patient-facing search.
// Returns the API's response as-is — expected shape: { results: [...], count: <number> }.
export const searchDoctors = async ({ specialization, location, page = 1 } = {}) => {
  try {
    const { data } = await api.get("/doctors/", {
      // Empty strings are omitted so we don't send blank filters.
      params: {
        specialization: specialization || undefined,
        location: location || undefined,
        page,
      },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};
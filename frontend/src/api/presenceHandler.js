import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// Activity status ("online" dot). An account counts as online for 2 minutes
// after its last heartbeat (ONLINE_WINDOW in backend/accounts/models.py), and
// goes offline immediately on logout (see logout() in authService.js).

// POST marks the logged-in user as online right now. Sent on a timer by
// usePresenceHeartbeat for as long as the app is open.
export const sendHeartbeat = async () => {
  try {
    const { data } = await api.post("/accounts/me/heartbeat");
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET which of the given doctor ids are online right now (public, same as the
// doctor list it decorates). Returns a Set of doctor ids.
export const getOnlineDoctorIds = async (doctorIds) => {
  try {
    const { data } = await api.get("/accounts/doctors/online", {
      params: { ids: doctorIds.join(",") },
    });
    return new Set(data.online_ids ?? []);
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET the activity status of both parties for the given appointment ids.
// Only the caller's own appointments come back. Returns a lookup keyed by
// appointment id: { [id]: { doctor_is_online, patient_is_online } }.
export const getAppointmentPresence = async (appointmentIds) => {
  try {
    const { data } = await api.get("/appointments/presence", {
      params: { ids: appointmentIds.join(",") },
    });
    return Object.fromEntries((data ?? []).map((row) => [row.id, row]));
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// GET everything the staff/admin dashboard needs in one round-trip: stats,
// appointment trend, specialization breakdown, user overview, system
// status, and consultation total.
export const getAdminDashboard = async () => {
  try {
    const { data } = await api.get("/accounts/staff/dashboard");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};
export const getStaffDashboard = getAdminDashboard;

// PATCH editable fields on the logged-in staff account's own profile.
// Deliberately lets the raw axios error propagate (no wrap-and-rethrow,
// unlike getStaffDashboard above) so authService.js's extractError(err) —
// which reads err.response.data — works correctly in the caller's catch block.
export async function updateMyAdminProfile(payload) {
  const res = await api.patch("/accounts/staff/me/profile", payload);
  return res.data;
}
export const updateMyStaffProfile = updateMyAdminProfile;

// GET list of patients and their submitted identification documents (for admin/staff).
export const getPatientSubmittedIds = async () => {
  try {
    const { data } = await api.get("/accounts/staff/patient-ids");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const suspendUser = async (userId, reason) => {
  try {
    const { data } = await api.post(`/accounts/staff/users/${userId}/suspend`, { reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const unsuspendUser = async (userId) => {
  try {
    const { data } = await api.post(`/accounts/staff/users/${userId}/unsuspend`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const getStaffDeletionRequests = async () => {
  try {
    const { data } = await api.get("/accounts/staff/deletion-requests");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const reviewStaffDeletionRequest = async (id, decision, review_notes = "") => {
  try {
    const { data } = await api.post(`/accounts/staff/deletion-requests/${id}/review`, {
      decision,
      review_notes,
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const submitSupportTicket = async ({ subject, message }) => {
  try {
    const { data } = await api.post("/core/support-tickets", { subject, message });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const getMySupportTickets = async () => {
  try {
    const { data } = await api.get("/core/my-support-tickets");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const getStaffSupportTickets = async ({ status, search } = {}) => {
  try {
    const params = {};
    if (status) params.status = status;
    if (search) params.search = search;
    const { data } = await api.get("/core/staff/support-tickets", { params });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const updateStaffSupportTicket = async (id, { status, admin_response }) => {
  try {
    const { data } = await api.patch(`/core/staff/support-tickets/${id}`, {
      status,
      admin_response,
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

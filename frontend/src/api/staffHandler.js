import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// GET everything the staff/admin dashboard needs in one round-trip: stats,
// appointment trend, specialization breakdown, user overview, system
// status, and consultation total.
export const getStaffDashboard = async () => {
  try {
    const { data } = await api.get("/accounts/staff/dashboard");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

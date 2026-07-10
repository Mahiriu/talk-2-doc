import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// GET the logged-in user's own Audit Logs (doctor) / History Logs (patient)
// entries — a personal activity log, paginated, with optional
// action/module/search/date filters. Expected shape: { items: [...], count }.
export const getActivityLogs = async ({ page = 1, action, module, search, dateFrom, dateTo } = {}) => {
  try {
    const { data } = await api.get("/core/activity-logs", {
      params: {
        page,
        action: action || undefined,
        module: module || undefined,
        search: search || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

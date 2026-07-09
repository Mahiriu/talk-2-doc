import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// GET my notifications (real rows + synthesized "starting soon" reminders)
// plus summary stats. Expected shape: { items: [...], stats: { unread, today, urgent } }.
export const getNotifications = async () => {
  try {
    const { data } = await api.get("/notifications/");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET just the unread count, for the navbar bell badge.
export const getUnreadNotificationCount = async () => {
  try {
    const { data } = await api.get("/notifications/unread-count");
    return data.count ?? 0;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH mark one notification as read.
export const markNotificationRead = async (id) => {
  try {
    const { data } = await api.patch(`/notifications/${id}/read`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH mark all of my notifications as read.
export const markAllNotificationsRead = async () => {
  try {
    const { data } = await api.patch("/notifications/mark-all-read");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// Fired whenever this tab marks a notification (or a whole thread) read, so
// the navbar bell can re-poll immediately instead of waiting out its normal
// interval — otherwise the badge stays stale for up to UNREAD_POLL_MS.
export const NOTIFICATIONS_CHANGED_EVENT = "t2d:notifications-changed";
export const announceNotificationsChanged = () =>
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));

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
    announceNotificationsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH mark all of my notifications as read.
export const markAllNotificationsRead = async () => {
  try {
    const { data } = await api.patch("/notifications/mark-all-read");
    announceNotificationsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

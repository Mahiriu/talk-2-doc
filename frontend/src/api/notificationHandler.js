import api from "./axios";
import { extractError } from "./extractError";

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

// GET how many new prescriptions, lab requests and referrals the patient
// hasn't opened yet: { prescription, labs, referrals } — the badges on the
// My Records links.
export const getRecordsUnread = async () => {
  try {
    const { data } = await api.get("/notifications/records-unread");
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// PATCH clear one of those badges (the patient opened that tab).
export const markRecordsRead = async (tab) => {
  try {
    const { data } = await api.patch("/notifications/records-read", { tab });
    if (data?.updated) announceNotificationsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

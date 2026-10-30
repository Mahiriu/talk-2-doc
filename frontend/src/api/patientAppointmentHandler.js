import api from "./axios";
import { extractError } from "./extractError";

// GET the logged-in patient's booked appointments (optionally filtered by
// status, tab, search, and paginated by page).
// If page is specified, returns { items: [...], count: <number> }.
// If page is omitted, unwraps data.items for backward compatibility with callers expecting a plain array.
export const getPatientAppointments = async ({ status, tab, search, page } = {}) => {
  try {
    const { data } = await api.get("/appointments/", {
      params: {
        status: status || undefined,
        tab: tab || undefined,
        search: search || undefined,
        page: page || undefined,
      },
    });
    if (page !== undefined) {
      return { items: data.items ?? [], count: data.count ?? 0 };
    }
    return data.items ?? [];
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// DELETE this patient's unpaid holds with a doctor. The booking page calls it
// when it opens: being back there means they left any checkout unpaid.
export const releaseMyBookingHolds = async (doctorId) => {
  try {
    const { data } = await api.delete("/appointments/booking-holds", { params: { doctor: doctorId } });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET available slots for a doctor on a given date (for the booking flow)
export const getAvailableSlots = async (doctorId, date) => {
  try {
    const { data } = await api.get("/appointments/slots/", {
      params: { doctor: doctorId, date },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a new booking
export const bookAppointment = async (payload) => {
  try {
    const { data } = await api.post("/appointments/", payload);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the logged-in patient's monthly cancellation allowance: how many of the
// 3 monthly cancellations (across every doctor) they've used, how many are
// left, the date the count refreshes, and how many hours after booking an
// appointment can still be cancelled (window_hours).
export const getCancellationStatus = async () => {
  try {
    const { data } = await api.get("/appointments/cancellation-status");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST a review for a completed appointment. Rating (1-5) is required by the
// backend; comment is optional. Fails with 409 if this appointment already
// has a review, or 400 if it isn't completed yet.
export const createReview = async (appointmentId, { rating, comment = "", display_mode = "anonymous" }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/review`, { rating, comment, display_mode });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST patient requests appointment reschedule ($0 extra fee) -> pending_confirmation (is_reschedule=true)
export const requestReschedule = async (appointmentId, { schedule_date, schedule_time, reason = "" }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/reschedule-request`, {
      schedule_date,
      schedule_time,
      reason,
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST patient cancels a confirmed booking. Within 24h of booking it's
// cancelled and refunded automatically; after that only with
// emergency=true, and the refund goes to an admin for review.
export const requestCancellation = async (appointmentId, { reason, emergency = false }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/request-cancellation`, { reason, emergency });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST patient accepts ("accept") or declines ("reject") a new time the
// doctor proposed. Declining cancels the booking with a full refund.
export const respondToReschedule = async (appointmentId, { decision, reason = "" }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/reschedule-response`, { decision, reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST patient asks an admin to review a no-show (e.g. an emergency) or a
// problem with a completed session, inside the review window.
export const requestRefundReview = async (appointmentId, { reason }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/refund-review`, { reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};
// DELETE the unpaid hold on a slot when the patient backs out before paying.
// An unfinished booking leaves no record, so it's deleted, not cancelled.
// Resolves { discarded } — false if it was paid meanwhile or couldn't be
// released yet (it then expires on its own within a few minutes).
export const discardBookingHold = async (appointmentId) => {
  try {
    const { data } = await api.delete(`/appointments/${appointmentId}/booking-hold`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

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

// GET the logged-in patient's weekly cancellation allowance: how many of the
// 3 weekly cancellations (across every doctor) they've used, how many are
// left, and the date the count refreshes.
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

// POST patient requests cancellation -> cancellation_requested
export const requestCancellation = async (appointmentId, { reason }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/request-cancellation`, { reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};
import api from "./axios";
import { extractError } from "./extractError";

// GET everything the doctor dashboard needs in one round-trip:
// stats, weekly patient counts, revenue trend, and today's appointments.
export const getDoctorDashboard = async () => {
  try {
    const { data } = await api.get("/doctors/me/dashboard");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a filtered list of doctors for the patient-facing search. Neither
// caller (PatientOverview's "Find a Doctor" grid, PatientDashboard's "Other
// Doctors" panel) implements pagination UI, so this requests the backend's
// max page size (100) up front rather than silently capping the results at
// its default of 10.
// Returns the API's response as-is — expected shape: { items: [...], count: <number> }.
export const searchDoctors = async ({ specialization, location, page = 1, pageSize = 100 } = {}) => {
  try {
    const { data } = await api.get("/accounts/doctors", {
      // Empty strings are omitted so we don't send blank filters.
      params: {
        specialization: specialization || undefined,
        search: location || undefined,
        page,
        page_size: pageSize,
      },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the distinct specialization / practice-location values that bookable
// doctors currently have (public). Drives which options the search dropdowns
// offer — see useDoctorFilterOptions.
// Expected shape: { specializations: [...], locations: [...] }.
export const getDoctorFilterOptions = async () => {
  try {
    const { data } = await api.get("/accounts/doctors/filter-options");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a single doctor's public profile (for the doctor-info / booking pages).
export const getDoctorById = async (doctorId) => {
  try {
    const { data } = await api.get(`/accounts/doctors/${doctorId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a doctor's active weekly availability slots (public, used to build the
// booking calendar/time list).
export const getDoctorAvailability = async (doctorId) => {
  try {
    const { data } = await api.get(`/doctors/${doctorId}/availability`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a doctor's consultation rates (public, used to show the booking fee
// and to supply the consultation_rate_id an appointment is booked against).
export const getDoctorRates = async (doctorId) => {
  try {
    const { data } = await api.get(`/doctors/${doctorId}/rates`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a paginated, optionally star-filtered list of a doctor's reviews
// (public, used by DoctorInfo's Reviews section). Backend page size is 5.
// Returns the raw ninja-pagination shape: { items: [...], count: <number> }.
export const getDoctorReviews = async (doctorId, { page = 1, rating } = {}) => {
  try {
    const { data } = await api.get(`/appointments/doctors/${doctorId}/reviews`, {
      params: { page, rating: rating || undefined },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a paginated, filterable list of the logged-in doctor's appointments
// (search by patient name, filter by tab/status). Returns the raw ninja-pagination
// shape: { items: [...], count: <number> }.
export const getDoctorAppointments = async ({ search, status, tab, page = 1, excludeToday } = {}) => {
  try {
    const { data } = await api.get("/appointments/", {
      params: {
        search: search || undefined,
        status: status || undefined,
        tab: tab || undefined,
        exclude_today: excludeToday || undefined,
        page,
      },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET one appointment's full detail (patient info, clinical notes, last
// consultation) — doctor must own the appointment.
export const getAppointmentDetail = async (appointmentId) => {
  try {
    const { data } = await api.get(`/appointments/${appointmentId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH an appointment's status (e.g. cancel with a reason). refund_reason is
// only meaningful when cancelling a paid appointment as a patient — it
// bundles the refund request into the same call.
export const updateAppointmentStatus = async (appointmentId, { status, reason = "", refund_reason = "" }) => {
  try {
    const { data } = await api.patch(`/appointments/${appointmentId}/status`, { status, reason, refund_reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH doctor starts the scheduled meet (pending/confirmed -> in_progress).
export const startMeet = async (appointmentId) => {
  try {
    const { data } = await api.patch(`/appointments/${appointmentId}/start-meet`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH doctor ends the meet (in_progress -> completed, or patient_no_show if they never joined).
export const endMeet = async (appointmentId) => {
  try {
    const { data } = await api.patch(`/appointments/${appointmentId}/end-meet`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH patient grants/denies AI Scribe permission ("accepted" | "declined")
// for this consultation. Notifies the doctor of the response.
export const setScribeConsent = async (appointmentId, consent) => {
  try {
    const { data } = await api.patch(`/appointments/${appointmentId}/scribe-consent`, { consent });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH reports whether the caller's own call view is currently open, so the
// other side's poll can show/hide that participant's tile in CallStub.
export const setCallPresence = async (appointmentId, inCall) => {
  try {
    const { data } = await api.patch(`/appointments/${appointmentId}/call-presence`, { in_call: inCall });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST doctor accepts pending booking -> confirmed
export const acceptAppointment = async (appointmentId) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/accept`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST doctor declines a pending booking -> cancelled, patient refunded automatically
export const rejectAppointment = async (appointmentId, { reason = "" } = {}) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/reject`, { reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST doctor accepts or rejects a reschedule request
export const reviewReschedule = async (appointmentId, { decision, reason = "" }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/reschedule-review`, { decision, reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST doctor approves a (legacy) cancellation request -> patient refunded automatically
export const voidPayment = async (appointmentId, { notes = "" } = {}) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/void-payment`, { notes });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST doctor proposes a new time for a confirmed booking; the patient
// accepts or declines (declining refunds them in full).
export const proposeReschedule = async (appointmentId, { schedule_date, schedule_time, reason = "" }) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/propose-reschedule`, {
      schedule_date,
      schedule_time,
      reason,
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST doctor records that the patient never joined (only after the grace
// period, with the session started). No refund; payout after review window.
export const markPatientNoShow = async (appointmentId) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/mark-patient-no-show`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST doctor declines cancellation request -> reverts to confirmed
export const declineCancellation = async (appointmentId, { reason = "" } = {}) => {
  try {
    const { data } = await api.post(`/appointments/${appointmentId}/decline-cancellation`, { reason });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};
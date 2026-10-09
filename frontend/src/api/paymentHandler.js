import api from "./axios";

const extractError = (error) => {
  const detail = error.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((d) => d.msg || d.detail || (typeof d === "string" ? d : JSON.stringify(d))).join(", ");
  }
  if (typeof error.response?.data?.message === "string") {
    return error.response.data.message;
  }
  return error.message || "Something went wrong. Please try again.";
};

// Fired whenever a refund request is approved/rejected, so the staff header's
// refund badge can re-poll immediately instead of waiting out its normal
// interval — mirrors NOTIFICATIONS_CHANGED_EVENT in notificationHandler.js.
export const REFUNDS_CHANGED_EVENT = "t2d:refunds-changed";
export const announceRefundsChanged = () =>
  window.dispatchEvent(new Event(REFUNDS_CHANGED_EVENT));

// POST to start (or resume) paying for an appointment. Returns the PayMongo
// hosted checkout URL to redirect the browser to.
export const startCheckout = async (appointmentId) => {
  try {
    const { data } = await api.post(`/payments/appointments/${appointmentId}/checkout`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET whether an appointment has been paid yet (used on the payment
// success/cancel pages after returning from PayMongo checkout).
export const getPaymentStatus = async (appointmentId) => {
  try {
    const { data } = await api.get(`/payments/appointments/${appointmentId}/status`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// -- Doctor: preferred payment methods (Settings > My Earnings) -----------

// GET all 3 payout methods (gcash/maya/bank), each with is_enabled + saved
// account details for whichever ones this doctor has configured.
export const getPayoutDetails = async () => {
  try {
    const { data } = await api.get("/payments/payout-details");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PUT the full list of methods (enable/disable + account details per
// method) in one call — the backend upserts each entry.
export const savePayoutDetails = async (methods) => {
  try {
    const { data } = await api.put("/payments/payout-details", { methods });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// -- Doctor: earnings (Settings > My Earnings) -----------------------------

// GET the doctor's own earnings totals (total/pending/paid), excluding
// voided (cancelled/refunded) consultations.
export const getMyEarningsSummary = async () => {
  try {
    const { data } = await api.get("/payments/earnings/summary");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the doctor's own earnings, one row per completed consultation.
export const getMyEarnings = async () => {
  try {
    const { data } = await api.get("/payments/earnings");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET refunds on the doctor's own cancelled/declined/expired paid appointments.
export const getMyRefunds = async () => {
  try {
    const { data } = await api.get("/payments/earnings/refunds");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// -- Patient: which payment methods a doctor accepts -----------------------

// GET which of the 3 methods this doctor has enabled, for gating
// PatientBooking's payment-channel step (no account details are exposed).
export const getDoctorPaymentMethods = async (doctorId) => {
  try {
    const { data } = await api.get(`/payments/doctors/${doctorId}/payment-methods`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET a doctor's payout details from Settings (account details + enabled status for staff view)
export const getDoctorPayoutDetails = async (doctorId) => {
  try {
    const { data } = await api.get(`/payments/doctors/${doctorId}/payout-details`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// -- Staff: overall earnings across verified doctors -----------------------

// GET every verified doctor's earnings totals (Staff Settings > Overall Earnings).
export const getOverallEarnings = async () => {
  try {
    const { data } = await api.get("/payments/payouts/overall");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET one doctor's earnings totals (the click-through detail modal).
export const getDoctorEarningsSummary = async (doctorId) => {
  try {
    const { data } = await api.get(`/payments/doctors/${doctorId}/earnings-summary`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET one doctor's individual earnings, one row per completed consultation
// (the click-through detail modal's Recent Earnings table).
export const getDoctorEarnings = async (doctorId) => {
  try {
    const { data } = await api.get(`/payments/doctors/${doctorId}/earnings`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET all platform payment transfer fee logs and totals (Staff Overall Earnings).
export const getTransactionFeeLogs = async () => {
  try {
    const { data } = await api.get("/payments/transaction-fee-logs");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// -- Staff: refund request queue ------------------------------------------

// GET a paginated, optionally status-filtered list of refund requests
// (Staff Refunds page). Returns the raw ninja-pagination shape: { items, count }.
export const getRefundRequests = async ({ status, page = 1 } = {}) => {
  try {
    const { data } = await api.get("/payments/refunds", {
      params: { status: status || undefined, page },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET one refund request's full detail (Staff Refund Detail page).
export const getRefundRequestDetail = async (refundId) => {
  try {
    const { data } = await api.get(`/payments/refunds/${refundId}`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET just the count of not-yet-reviewed refund requests, for the staff
// header's refund badge.
export const getPendingRefundCount = async () => {
  try {
    const { data } = await api.get("/payments/refunds/pending-count");
    return data.count ?? 0;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// PATCH staff approves/rejects a refund request. staff_notes is required
// when rejecting.
export const reviewRefundRequest = async (refundId, { decision, staff_notes = "" }) => {
  try {
    const { data } = await api.patch(`/payments/refunds/${refundId}/review`, { decision, staff_notes });
    announceRefundsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

export const getInvoice = async (appointmentId) => {
  try {
    const { data } = await api.get(`/payments/appointments/${appointmentId}/invoice`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// -- Staff: doctor payouts queue & disbursement -----------------------------

// GET all doctors who currently have pending earnings owed to them
export const getOwedPayouts = async () => {
  try {
    const { data } = await api.get("/payments/payouts/owed");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST create and send payout to a doctor, marking their pending earnings as paid
export const createDoctorPayout = async ({ doctor_id, reference = "", notes = "", method }) => {
  try {
    const { data } = await api.post("/payments/payouts", {
      doctor_id,
      reference,
      notes,
      method: method || undefined,
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};


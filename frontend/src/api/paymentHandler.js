import api from "./axios";
import { extractError } from "./extractError";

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

// GET the payment mode ("test" | "simulation" | "live") for the test-mode
// banner. Public, no login needed.
export const getPaymentsConfig = async () => {
  try {
    const { data } = await api.get("/payments/config");
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET the fee/tax lines a booking with this consultation rate would be
// charged right now (checkout summary). Rates not set yet come back as null.
export const getFeeQuote = async (consultationRateId) => {
  try {
    const { data } = await api.get("/payments/fee-quote", {
      params: { consultation_rate_id: consultationRateId },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST simulation mode only: finish the fake checkout ("paid" | "failed").
export const simulatePayment = async (paymentId, outcome) => {
  try {
    const { data } = await api.post(`/payments/${paymentId}/simulate`, { outcome });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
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

// GET just the count of unread refund requests needing staff action, for the
// staff header's refund badge.
export const getPendingRefundCount = async () => {
  try {
    const { data } = await api.get("/payments/refunds/pending-count");
    return data.count ?? 0;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST mark one refund request as read. Only clears it from the badge: the
// refund still needs action.
export const markRefundRead = async (refundId) => {
  try {
    const { data } = await api.post(`/payments/refunds/${refundId}/mark-read`);
    announceRefundsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST mark every refund request needing action as read.
export const markAllRefundsRead = async () => {
  try {
    const { data } = await api.post("/payments/refunds/mark-all-read");
    announceRefundsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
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

// POST staff tries sending a failed refund through PayMongo again.
export const retryRefund = async (refundId) => {
  try {
    const { data } = await api.post(`/payments/refunds/${refundId}/retry`);
    announceRefundsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST staff checks an in-flight refund (claim link) with PayMongo now.
export const syncRefund = async (refundId) => {
  try {
    const { data } = await api.post(`/payments/refunds/${refundId}/sync`);
    announceRefundsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST staff records a refund they sent manually (GCash/bank), with its
// reference number. Completes the refund.
export const markRefundSent = async (refundId, { reference, notes = "" }) => {
  try {
    const { data } = await api.post(`/payments/refunds/${refundId}/mark-sent`, { reference, notes });
    announceRefundsChanged();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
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


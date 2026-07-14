import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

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

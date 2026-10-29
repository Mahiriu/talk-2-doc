import api from "./axios";
import { extractError } from "./extractError";

// "Consult now" queue (backend: appointments/queue_api.py).

const call = async (request) => {
  try {
    const { data } = await request();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET which of these doctors take walk-ins right now:
// [{ doctor_id, waiting, estimated_wait_minutes }]. Public.
export const getOpenQueues = (doctorIds) =>
  doctorIds.length ? call(() => api.get("/queue/open", { params: { ids: doctorIds.join(",") } })) : Promise.resolve([]);

// GET one doctor's queue for the join page (fee, wait, whether it's open). Public.
export const getDoctorQueueInfo = (doctorId) => call(() => api.get(`/queue/doctors/${doctorId}`));

// POST join (the booking wizard's "As soon as possible"): creates the
// unpaid hold; checkout (startCheckout) comes next. `details` carries the
// same fields as a booking: consultation_type, date_of_birth, gender,
// health_history. Resolves { appointment_id }.
export const joinQueue = (doctorId, details) => call(() => api.post(`/queue/doctors/${doctorId}/join`, details));

// GET the patient's current place in a queue, or null.
export const getMyQueueEntry = () => call(() => api.get("/queue/mine"));

// GET one queue visit (position, wait, called / ended state).
export const getQueueEntry = (appointmentId) => call(() => api.get(`/queue/entries/${appointmentId}`));

// POST leave before being called (refunded in full).
export const leaveQueue = (appointmentId) => call(() => api.post(`/queue/entries/${appointmentId}/leave`));

// GET the doctor's own queue.
export const getDoctorQueue = () => call(() => api.get("/queue/doctor"));

// PATCH open/close the queue ({ open }) or change its length ({ queue_max }).
export const updateDoctorQueue = (changes) => call(() => api.patch("/queue/doctor", changes));

// POST call the first patient in; resolves { appointment_id } (their room).
export const callNextPatient = () => call(() => api.post("/queue/doctor/call-next"));

// POST remove a waiting patient (refunded) with a reason they'll see.
export const removeFromQueue = (appointmentId, reason) =>
  call(() => api.post(`/queue/doctor/entries/${appointmentId}/remove`, { reason }));

import api from "./axios";

const extractError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.message ||
  "Something went wrong. Please try again.";

// POST get a LiveKit access token (livekit_url/room_name/token/identity/
// is_owner) to join this appointment's call. Appointment must be in_progress
// (backend enforces this).
export const getCallToken = async (appointmentId) => {
  try {
    const { data } = await api.post(`/telehealth/appointments/${appointmentId}/token`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST the recorded call audio (a Blob) for transcription. Doctor-only.
//
// Deliberately does NOT set a Content-Type header: axios/the browser auto-
// generates "multipart/form-data; boundary=..." for a FormData body, and the
// boundary is required. Forcing the header to the bare "multipart/form-data"
// string (no boundary) makes Django's multipart parser reject the request
// outright with "Invalid boundary in multipart: None" before it ever reaches
// the view — which is why every upload was failing.
export const uploadScribeAudio = async (appointmentId, audioBlob, filename = "call-audio.webm") => {
  try {
    const formData = new FormData();
    formData.append("file", audioBlob, filename);
    const { data } = await api.post(`/telehealth/appointments/${appointmentId}/scribe/transcript`, formData);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST generate a clinical note draft from the stored transcript. Doctor-only.
export const generateScribeNotes = async (appointmentId) => {
  try {
    const { data } = await api.post(`/telehealth/appointments/${appointmentId}/scribe/notes`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET the stored transcript/notes for this appointment. Doctor-only.
export const getScribeTranscript = async (appointmentId) => {
  try {
    const { data } = await api.get(`/telehealth/appointments/${appointmentId}/scribe`);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

import api from "./axios";
import { extractError } from "./extractError";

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

// POST get a LiveKit access token for this user's own private test room, so
// the waiting room can check camera, microphone and connection before the
// meet starts. Works at any time — it isn't tied to an appointment.
export const getConnectionTestToken = async () => {
  try {
    const { data } = await api.post("/telehealth/connection-test/token");
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// MediaRecorder's actual output codec varies by browser (see CallStub's
// useScribeRecording) — Chrome/Firefox record audio/webm, Safari records
// audio/mp4. OpenAI's transcription API infers the audio format from the
// uploaded filename's extension, not the multipart Content-Type, so sending
// Safari's mp4 audio under a hardcoded "call-audio.webm" name made OpenAI
// reject every mobile recording with "Audio file might be corrupted or
// unsupported". Map the Blob's real MIME type to a matching extension instead.
const EXTENSION_FOR_MIME = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
};

const extensionForBlob = (blob) => {
  const mime = (blob.type || "").split(";")[0].trim().toLowerCase();
  return EXTENSION_FOR_MIME[mime] || "webm";
};

// POST the recorded call audio (a Blob) for transcription. Doctor-only.
//
// Deliberately does NOT set a Content-Type header: axios/the browser auto-
// generates "multipart/form-data; boundary=..." for a FormData body, and the
// boundary is required. Forcing the header to the bare "multipart/form-data"
// string (no boundary) makes Django's multipart parser reject the request
// outright with "Invalid boundary in multipart: None" before it ever reaches
// the view — which is why every upload was failing.
export const uploadScribeAudio = async (appointmentId, audioBlob, filename) => {
  try {
    const formData = new FormData();
    formData.append("file", audioBlob, filename || `call-audio.${extensionForBlob(audioBlob)}`);
    const { data } = await api.post(`/telehealth/appointments/${appointmentId}/scribe/transcript`, formData);
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST one ~10-minute segment of the call audio while the call is still going
// (see CallStub's useScribeRecording). `session` identifies one recording run
// (a rejoin starts another); `index` is the segment's position within it.
// A re-upload of the same session+index replaces the earlier copy. Doctor-only.
export const uploadScribePart = async (appointmentId, { session, index, blob }) => {
  try {
    const formData = new FormData();
    formData.append("session", session);
    formData.append("index", String(index));
    formData.append("file", blob, `call-audio-${index}.${extensionForBlob(blob)}`);
    const { data } = await api.post(`/telehealth/appointments/${appointmentId}/scribe/parts`, formData, {
      timeout: 120000,
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST start (or retry) transcription + note drafting of the uploaded
// segments. Returns at once with status "processing"; poll
// getScribeTranscript for progress (parts_done/parts_total) and the result.
export const startScribeProcessing = async (appointmentId) => {
  try {
    const { data } = await api.post(`/telehealth/appointments/${appointmentId}/scribe/process`);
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

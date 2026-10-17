import { useState, useEffect } from "react";
import { FileText, X, Loader2, AlertTriangle, Calendar, Clock } from "lucide-react";
import { getScribeTranscript } from "../api/telehealthHandler";

const Colors = {
  indigo: "#6366f1",
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
  danger: "#dc2626",
};

function formatSpeakerLabels(text) {
  if (!text) return "";
  return String(text)
    .replace(/\bSpeaker\s*A\b/gi, "Physician")
    .replace(/\bSpeaker\s*B\b/gi, "Patient")
    .replace(/\bSpeaker\s*0\b/gi, "Physician")
    .replace(/\bSpeaker\s*1\b/gi, "Patient")
    .replace(/(^|\n)A:\s*/g, "$1Physician: ")
    .replace(/(^|\n)B:\s*/g, "$1Patient: ");
}

function formatMeetDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function formatMeetTime(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(Number(h), Number(m ?? 0), 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

// Read-only raw-transcript viewer for a completed, AI-Scribed appointment,
// opened from the doctor's Archive list (see Appointments.jsx). Fetches
// straight from the stored ScribeTranscript on open (same endpoint
// ScribeNotesModal's live pipeline reads) — the Archive only shows the
// triggering button when the appointment's has_scribe_transcript flag is
// true, but this still handles a missing/failed fetch gracefully in case
// that state changed between page load and click.
export default function TranscriptModal({ open, onClose, appointment }) {
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !appointment) return;
    let active = true;
    setStatus("loading");
    setError("");
    getScribeTranscript(appointment.id)
      .then((data) => {
        if (!active) return;
        setTranscript(data.transcript_text || "");
        setStatus("ready");
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message);
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [open, appointment]);

  if (!open) return null;

  const patientName = appointment
    ? `${appointment.patient_first_name || ""} ${appointment.patient_last_name || ""}`.trim()
    : "";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl animate-modal-in">
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4 sm:px-6" style={{ borderColor: Colors.cardBorder }}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: "#eef2ff" }}>
              <FileText size={18} style={{ color: Colors.indigo }} />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold sm:text-base" style={{ color: Colors.textDark }}>
                Raw Transcript
              </h2>
              <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                {patientName || "Patient"}&apos;s consultation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-gray-100"
          >
            <X size={18} style={{ color: Colors.textMute }} />
          </button>
        </div>

        {appointment && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-5 py-3 sm:px-6" style={{ borderColor: Colors.cardBorder }}>
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: Colors.textMute }}>
              <Calendar size={13} />
              {formatMeetDate(appointment.schedule_date)}
            </span>
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: Colors.textMute }}>
              <Clock size={13} />
              {formatMeetTime(appointment.schedule_time)}
            </span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {status === "loading" && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Loader2 size={24} className="animate-spin" style={{ color: Colors.indigo }} />
              <p className="text-sm font-medium" style={{ color: Colors.textDark }}>Loading transcript…</p>
            </div>
          )}

          {status === "error" && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <AlertTriangle size={24} style={{ color: Colors.danger }} />
              <p className="text-sm font-medium" style={{ color: Colors.textDark }}>Couldn&apos;t load the transcript.</p>
              <p className="max-w-sm text-xs" style={{ color: Colors.textMute }}>{error}</p>
            </div>
          )}

          {status === "ready" &&
            (transcript.trim() ? (
              <div className="rounded-xl p-3.5 text-sm whitespace-pre-wrap break-words" style={{ background: "#f8fafc", color: Colors.textDark }}>
                {formatSpeakerLabels(transcript)}
              </div>
            ) : (
              <p className="py-6 text-center text-sm" style={{ color: Colors.textMute }}>
                No transcript was recorded for this session.
              </p>
            ))}
        </div>

        <div className="flex justify-end border-t px-5 py-4 sm:px-6" style={{ borderColor: Colors.cardBorder }}>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2.5 text-sm font-medium"
            style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

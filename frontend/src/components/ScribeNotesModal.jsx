import { useState } from "react";
import { FileText, X, Loader2, CheckCircle2, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { createEmr, updateEmr, getEmr } from "../api/emrHandler";
import EmrNameDateModal from "./EmrNameDateModal";

const Colors = {
  teal: "#14b8a6",
  indigo: "#6366f1",
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
  danger: "#dc2626",
  green: "#16a34a",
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

// Shown to the doctor right after a call ends. The real recorded call audio
// (see CallStub's useScribeRecording) has already been handed off to
// WaitingRoom, which uploads it for transcription and then asks the backend
// to draft a clinical note from that transcript — this modal just reflects
// that pipeline's status (status/transcript/notes/scribeError, all owned by
// WaitingRoom) and, once ready, writes the drafted note straight into the
// patient's EMR (creating a draft record if this appointment doesn't have
// one yet). Doctor-only; the patient never sees this.
export default function ScribeNotesModal({
  open,
  onClose,
  appointmentId,
  hasEmr,
  emrId,
  patientName,
  status,
  transcript,
  notes,
  scribeError,
  onRetry,
}) {
  const [inserted, setInserted] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [namingOpen, setNamingOpen] = useState(false);

  if (!open) return null;

  // Runs once the naming modal collects a name + date for this record —
  // EmrNameDateModal itself owns the saving/error UI while this is in
  // flight, and only closes on success, so this can stay a plain
  // throwing async function.
  const handleInsert = async ({ name, date }) => {
    if (!notes?.trim()) return;
    
    let parsedNotes = { notes: notes.trim() };
    try {
      parsedNotes = JSON.parse(notes);
    } catch (e) {
      // fallback if it isn't JSON
    }

    const payload = {
      name,
      visit_date: date,
      notes: formatSpeakerLabels(parsedNotes.notes || ""),
    };
    if (parsedNotes.chief_complaint) payload.chief_complaint = formatSpeakerLabels(parsedNotes.chief_complaint);
    if (parsedNotes.diagnosis) payload.diagnosis = formatSpeakerLabels(parsedNotes.diagnosis);
    if (parsedNotes.allergies) payload.allergies = formatSpeakerLabels(parsedNotes.allergies);

    if (hasEmr && emrId) {
      const existing = await getEmr(emrId);
      if (existing.notes && payload.notes) {
        payload.notes = `${existing.notes}\n\n${payload.notes}`;
      }
      await updateEmr(emrId, payload);
    } else {
      payload.appointment_id = Number(appointmentId);
      await createEmr(payload);
    }
    setInserted(true);
  };

  const statusLabel =
    status === "uploading"
      ? "Transcribing the call audio…"
      : status === "generating"
      ? "Drafting clinical notes…"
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
                AI Scribe — Drafted Notes
              </h2>
              <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                Review before adding to {patientName || "the patient"}&apos;s record.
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

        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {(status === "uploading" || status === "generating") && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Loader2 size={24} className="animate-spin" style={{ color: Colors.indigo }} />
              <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{statusLabel}</p>
              <p className="text-xs" style={{ color: Colors.textMute }}>This can take a minute or two for longer calls.</p>
            </div>
          )}

          {status === "error" && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <AlertTriangle size={24} style={{ color: Colors.danger }} />
              <p className="text-sm font-medium" style={{ color: Colors.textDark }}>Couldn't generate AI Scribe notes.</p>
              <p className="max-w-sm text-xs" style={{ color: Colors.textMute }}>{scribeError}</p>
              <button
                type="button"
                onClick={onRetry}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
                style={{ background: Colors.teal }}
              >
                Try again
              </button>
            </div>
          )}

          {status === "ready" && (
            <div className="space-y-3">
              {notes?.trim() ? (
                <div className="rounded-xl p-3.5 text-sm whitespace-pre-wrap" style={{ background: "#f8fafc", color: Colors.textDark }}>
                  {(() => {
                    try {
                      const p = JSON.parse(notes);
                      return (
                        <div className="space-y-2">
                          {p.chief_complaint && <div><strong>Chief Complaint:</strong> {formatSpeakerLabels(p.chief_complaint)}</div>}
                          {p.diagnosis && <div><strong>Diagnosis:</strong> {formatSpeakerLabels(p.diagnosis)}</div>}
                          {p.allergies && <div><strong>Allergies:</strong> {formatSpeakerLabels(p.allergies)}</div>}
                          {p.notes && <div><strong>Notes:</strong><br/>{formatSpeakerLabels(p.notes)}</div>}
                        </div>
                      );
                    } catch {
                      return formatSpeakerLabels(notes);
                    }
                  })()}
                </div>
              ) : (
                <p className="py-6 text-center text-sm" style={{ color: Colors.textMute }}>
                  No notes could be drafted from this call's transcript.
                </p>
              )}

              {transcript?.trim() && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowTranscript((v) => !v)}
                    className="flex items-center gap-1 text-xs font-semibold"
                    style={{ color: Colors.indigo }}
                  >
                    {showTranscript ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    {showTranscript ? "Hide raw transcript" : "View raw transcript"}
                  </button>
                  {showTranscript && (
                    <div
                      className="mt-2 max-h-40 overflow-y-auto rounded-xl p-3 text-xs whitespace-pre-wrap"
                      style={{ background: "#f8fafc", color: Colors.textMute, border: `1px solid ${Colors.cardBorder}` }}
                    >
                      {transcript}
                    </div>
                  )}
                </div>
              )}

              {inserted && (
                <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: Colors.green }}>
                  <CheckCircle2 size={14} />
                  Added to the patient&apos;s record.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t px-5 py-4 sm:flex-row-reverse sm:px-6" style={{ borderColor: Colors.cardBorder }}>
          {status === "ready" && !inserted && (
            <button
              type="button"
              onClick={() => setNamingOpen(true)}
              disabled={!notes?.trim()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
              style={{ background: Colors.teal }}
            >
              <FileText size={15} />
              Insert in Patient's Record
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium sm:flex-none"
            style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
          >
            {inserted ? "Close" : "Not now"}
          </button>
        </div>
      </div>

      <EmrNameDateModal
        open={namingOpen}
        onClose={() => setNamingOpen(false)}
        onConfirm={handleInsert}
        title="Name this EMR"
        subtitle={`Applies to ${patientName || "the patient"}'s record.`}
        confirmLabel="Insert Notes"
      />
    </div>
  );
}

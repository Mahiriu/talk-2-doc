import { useState, useEffect } from "react";
import {
  FileText,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from "lucide-react";
import { AI_SCRIBE_MARK } from "../utils/aiScribe";
import { createEmr, updateEmr, amendEmr, getEmr } from "../api/emrHandler";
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

// Shown to the doctor after a call ends. Works in two modes:
// 1. AI Scribe mode: Displays drafted notes synthesized from recorded call audio.
// 2. Manual entry mode: When AI Scribe was disabled (patient rejected consent)
//    or not opened during the meet, allows the doctor to input their own consultation
//    notes and save them directly to the patient's EMR record.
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
  partsDone = 0,
  partsTotal = 0,
  reason, // "declined" | "not_opened" | "error_fallback"
  defaultDate,
  onRetry,
  onSwitchToManual,
  onSaved,
}) {
  const isManual = status === "manual";
  const [manualNotes, setManualNotes] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [allergies, setAllergies] = useState("");

  const [inserted, setInserted] = useState(false);
  // AI drafts: the doctor confirms they've reviewed them before saving.
  const [reviewed, setReviewed] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [namingOpen, setNamingOpen] = useState(false);

  useEffect(() => {
    if (notes) {
      try {
        const p = JSON.parse(notes);
        setManualNotes(p.notes || "");
        setChiefComplaint(p.chief_complaint || "");
        setDiagnosis(p.diagnosis || "");
        setAllergies(p.allergies || "");
      } catch {
        setManualNotes(notes);
        setChiefComplaint("");
        setDiagnosis("");
        setAllergies("");
      }
    } else {
      setManualNotes("");
      setChiefComplaint("");
      setDiagnosis("");
      setAllergies("");
    }
    setInserted(false);
    setReviewed(false);
  }, [notes, open, status]);

  if (!open) return null;

  const handleInsert = async ({ name, date }) => {
    const trimmedNotes = manualNotes.trim();
    const trimmedComplaint = chiefComplaint.trim();
    const trimmedDiagnosis = diagnosis.trim();
    const trimmedAllergies = allergies.trim();

    if (!trimmedNotes && !trimmedComplaint && !trimmedDiagnosis) return;

    const payload = {
      name: name || (isManual ? "Consultation Notes" : "AI Scribe Notes"),
      visit_date: date,
      // AI drafts keep a line saying so, so the record shows where they came
      // from (and EmrForm asks for a second look before signing).
      notes: isManual ? formatSpeakerLabels(trimmedNotes) : `${formatSpeakerLabels(trimmedNotes)}\n\n— ${AI_SCRIBE_MARK}`,
    };
    if (trimmedComplaint) payload.chief_complaint = formatSpeakerLabels(trimmedComplaint);
    if (trimmedDiagnosis) payload.diagnosis = formatSpeakerLabels(trimmedDiagnosis);
    if (trimmedAllergies) payload.allergies = formatSpeakerLabels(trimmedAllergies);

    let saved;
    if (hasEmr && emrId) {
      const existing = await getEmr(emrId);
      if (existing.notes && payload.notes) {
        payload.notes = `${existing.notes}\n\n${payload.notes}`;
      }
      // A signed record is locked; adding notes to it is an amendment.
      saved = existing.signed_at
        ? await amendEmr(emrId, { ...payload, name: undefined, visit_date: undefined, reason: isManual ? "Added consultation notes" : "Added AI Scribe notes" })
        : await updateEmr(emrId, payload);
    } else {
      payload.appointment_id = Number(appointmentId);
      saved = await createEmr(payload);
    }
    setInserted(true);
    onSaved?.(saved);
  };

  // "processing" runs on the server: segments are transcribed (partsDone of
  // partsTotal), then the note is drafted.
  const transcribing = status === "processing" && partsDone < partsTotal;
  const statusLabel =
    status === "uploading"
      ? "Sending the last of the recording…"
      : transcribing
      ? partsTotal > 1
        ? `Transcribing the call audio — part ${Math.min(partsDone + 1, partsTotal)} of ${partsTotal}…`
        : "Transcribing the call audio…"
      : status === "processing" || status === "generating"
      ? "Drafting clinical notes…"
      : "";
  const busy = status === "uploading" || status === "processing" || status === "generating";
  const progress = partsTotal > 0 ? Math.round((Math.min(partsDone, partsTotal) / (partsTotal + 1)) * 100) : 0;

  // AI drafts can only be saved once the doctor confirms they've reviewed them.
  const canSave = Boolean(manualNotes.trim() || chiefComplaint.trim() || diagnosis.trim()) && (isManual || reviewed);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl animate-modal-in">
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4 sm:px-6"
          style={{ borderColor: Colors.cardBorder }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{ background: isManual ? "#f0fdf4" : "#eef2ff" }}
            >
              <FileText size={18} style={{ color: isManual ? Colors.teal : Colors.indigo }} />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold sm:text-base" style={{ color: Colors.textDark }}>
                {isManual ? "Consultation Notes" : "AI Scribe — Drafted Notes"}
                {!isManual && (
                  <span className="ml-2 inline-flex translate-y-[-1px] items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 align-middle text-[0.6875rem] font-semibold text-indigo-700">
                    <Sparkles size={11} /> AI generated
                  </span>
                )}
              </h2>
              <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                {isManual
                  ? reason === "declined"
                    ? `AI Scribe was declined by ${patientName || "the patient"}. Record your notes below.`
                    : `AI Scribe was not used. Record your notes for ${patientName || "the patient"}'s record.`
                  : `Review before adding to ${patientName || "the patient"}'s record.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-gray-100 transition cursor-pointer"
          >
            <X size={18} style={{ color: Colors.textMute }} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {busy && (
            <div className="flex flex-col items-center gap-3 py-10 text-center" aria-live="polite">
              <Loader2 size={24} className="animate-spin" style={{ color: Colors.indigo }} />
              <p className="text-sm font-medium [overflow-wrap:anywhere]" style={{ color: Colors.textDark }}>
                {statusLabel}
              </p>
              {status === "processing" && partsTotal > 1 && (
                <div
                  className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-indigo-50"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{ width: `${Math.max(progress, 4)}%`, background: Colors.indigo }}
                  />
                </div>
              )}
              <p className="max-w-sm text-xs" style={{ color: Colors.textMute }}>
                Longer calls can take a few minutes. Keep this window open — the draft appears here when it&apos;s ready.
              </p>
            </div>
          )}

          {status === "error" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <AlertTriangle size={24} style={{ color: Colors.danger }} />
              <p className="text-sm font-medium" style={{ color: Colors.textDark }}>
                Couldn&apos;t generate AI Scribe notes.
              </p>
              <p className="max-w-sm text-xs" style={{ color: Colors.textMute }}>
                {scribeError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
                    style={{ background: Colors.teal }}
                  >
                    Try again
                  </button>
                )}
                {onSwitchToManual && (
                  <button
                    type="button"
                    onClick={onSwitchToManual}
                    className="rounded-lg border px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                    style={{ borderColor: Colors.cardBorder }}
                  >
                    Write notes manually
                  </button>
                )}
              </div>
            </div>
          )}

          {(isManual || status === "ready") && (
            <div className="space-y-3.5">
              {isManual && reason === "declined" && (
                <div className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800">
                  <AlertCircle size={15} className="shrink-0 text-amber-600" />
                  <span>Patient declined AI Scribe recording consent. Enter your consultation notes manually.</span>
                </div>
              )}

              {isManual && reason === "not_opened" && (
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-xs text-slate-600">
                  <FileText size={15} className="shrink-0 text-slate-500" />
                  <span>AI Scribe was not opened during this call. You can input your consultation notes below.</span>
                </div>
              )}

              {!isManual && !inserted && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle size={14} className="mt-px shrink-0" />
                  <span>
                    <span className="font-semibold">AI-generated draft.</span> It was written from the call recording and can
                    mishear or miss details. Read every field and correct it before adding it to the record.
                  </span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Chief Complaint <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  disabled={inserted}
                  value={chiefComplaint}
                  onChange={(e) => setChiefComplaint(e.target.value)}
                  placeholder="e.g. Recurrent migraines, fatigue for 2 weeks..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2 text-xs text-slate-800 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-100 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Diagnosis / Assessment <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  disabled={inserted}
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder="e.g. Tension headache, prescribed rest and hydration..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2 text-xs text-slate-800 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-100 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Consultation Notes <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={isManual ? 6 : 5}
                  disabled={inserted}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="Document observations, examination findings, management plan, prescriptions, and advice..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-800 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-100 resize-y disabled:opacity-60"
                />
              </div>

              {!isManual && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    {transcript?.trim() ? (
                      <button
                        type="button"
                        onClick={() => setShowTranscript((v) => !v)}
                        className="flex items-center gap-1 text-xs font-semibold cursor-pointer"
                        style={{ color: Colors.indigo }}
                      >
                        {showTranscript ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        {showTranscript ? "Hide raw transcript" : "View raw transcript"}
                      </button>
                    ) : <div />}
                    {!inserted && onSwitchToManual && (
                      <button
                        type="button"
                        onClick={onSwitchToManual}
                        className="text-xs font-medium text-slate-500 hover:text-slate-700 underline cursor-pointer"
                      >
                        Discard draft & write manually
                      </button>
                    )}
                  </div>
                  {showTranscript && transcript?.trim() && (
                    <div
                      className="max-h-40 overflow-y-auto rounded-xl p-3 text-xs whitespace-pre-wrap"
                      style={{
                        background: "#f8fafc",
                        color: Colors.textMute,
                        border: `1px solid ${Colors.cardBorder}`,
                      }}
                    >
                      {transcript}
                    </div>
                  )}
                </div>
              )}

              {!isManual && !inserted && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
                  />
                  <span>
                    <span className="font-semibold">I&apos;ve read these notes and corrected anything the AI got wrong.</span>{" "}
                    Required before they can be added to the record.
                  </span>
                </label>
              )}

              {inserted && (
                <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: Colors.green }}>
                  <CheckCircle2 size={14} />
                  Added to the patient's record.
                </p>
              )}
            </div>
          )}
        </div>

        <div
          className="flex flex-col gap-2 border-t px-5 py-4 sm:flex-row-reverse sm:px-6"
          style={{ borderColor: Colors.cardBorder }}
        >
          {(isManual || status === "ready") && !inserted && (
            <button
              type="button"
              onClick={() => setNamingOpen(true)}
              disabled={!canSave}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none cursor-pointer"
              style={{ background: Colors.teal }}
            >
              <FileText size={15} />
              Insert in Patient&apos;s Record
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium sm:flex-none cursor-pointer hover:bg-slate-50 transition"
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
        defaultName={isManual ? "Consultation Notes" : "AI Scribe Notes"}
        defaultDate={defaultDate}
        confirmLabel="Insert Notes"
      />
    </div>
  );
}

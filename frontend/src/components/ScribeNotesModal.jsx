import { useEffect, useState } from "react";
import { FileText, X, Loader2, CheckCircle2 } from "lucide-react";
import { createEmr, updateEmr, getEmr } from "../api/emrHandler";
import { scribeStorageKey } from "./CallStub";

const Colors = {
  teal: "#14b8a6",
  indigo: "#6366f1",
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
  danger: "#dc2626",
  green: "#16a34a",
};

// Turns the raw (mock) AI Scribe transcript into rough, grouped bullet
// points a doctor can quickly scan — not a real summarization, just the
// transcript sorted into "what the patient said" vs "what the doctor said"
// so it reads like scratch notes rather than a script.
function buildScribeNotes(entries) {
  if (!entries?.length) return "";
  const bullets = (speaker) =>
    entries.filter((e) => e.speaker === speaker).map((e) => `- ${e.text}`).join("\n");

  const patientBullets = bullets("patient");
  const doctorBullets = bullets("doctor");
  const sections = [];
  if (patientBullets) sections.push(`Patient reported:\n${patientBullets}`);
  if (doctorBullets) sections.push(`Doctor's remarks:\n${doctorBullets}`);

  const stamp = new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return `— AI Scribe notes (auto-captured, review before saving) · ${stamp} —\n${sections.join("\n\n")}`;
}

// Shown to the doctor right after a call ends — previews the bulleted notes
// drafted from this call's AI Scribe transcript and, on confirmation, writes
// them straight into the patient's EMR (creating a draft record if this
// appointment doesn't have one yet). Doctor-only; the patient never sees this.
export default function ScribeNotesModal({
  open,
  onClose,
  appointmentId,
  hasEmr,
  emrId,
  myName,
  otherName,
  patientName,
}) {
  const [entries, setEntries] = useState([]);
  const [inserting, setInserting] = useState(false);
  const [error, setError] = useState("");
  const [inserted, setInserted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setInserted(false);
    setError("");
    try {
      const raw = localStorage.getItem(scribeStorageKey(appointmentId));
      setEntries(raw ? JSON.parse(raw) : []);
    } catch {
      setEntries([]);
    }
  }, [open, appointmentId]);

  if (!open) return null;

  const handleInsert = async () => {
    const scribeNotes = buildScribeNotes(entries);
    if (!scribeNotes) return;
    setInserting(true);
    setError("");
    try {
      if (hasEmr && emrId) {
        const existing = await getEmr(emrId);
        await updateEmr(emrId, {
          notes: existing.notes ? `${existing.notes}\n\n${scribeNotes}` : scribeNotes,
        });
      } else {
        await createEmr({ appointment_id: Number(appointmentId), notes: scribeNotes });
      }
      setInserted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setInserting(false);
    }
  };

  const patientEntries = entries.filter((e) => e.speaker === "patient");
  const doctorEntries = entries.filter((e) => e.speaker === "doctor");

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
          {entries.length === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>
              No AI Scribe transcript was captured for this call.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
                  {patientName || otherName || "Patient"} said
                </p>
                {patientEntries.length ? (
                  <ul className="space-y-1.5">
                    {patientEntries.map((e, i) => (
                      <li key={i} className="flex gap-2 text-sm" style={{ color: Colors.textDark }}>
                        <span aria-hidden="true" style={{ color: Colors.textMute }}>•</span>
                        <span className="min-w-0 break-words">{e.text}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs" style={{ color: Colors.textMute }}>Nothing captured.</p>
                )}
              </div>
              <div className="min-w-0">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
                  {myName || "Doctor"}&apos;s remarks
                </p>
                {doctorEntries.length ? (
                  <ul className="space-y-1.5">
                    {doctorEntries.map((e, i) => (
                      <li key={i} className="flex gap-2 text-sm" style={{ color: Colors.textDark }}>
                        <span aria-hidden="true" style={{ color: Colors.indigo }}>•</span>
                        <span className="min-w-0 break-words">{e.text}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs" style={{ color: Colors.textMute }}>Nothing captured.</p>
                )}
              </div>
            </div>
          )}

          {error && <p className="mt-3 text-xs" style={{ color: Colors.danger }}>{error}</p>}
          {inserted && (
            <p className="mt-3 flex items-center gap-1.5 text-xs font-medium" style={{ color: Colors.green }}>
              <CheckCircle2 size={14} />
              Added to the patient&apos;s record.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t px-5 py-4 sm:flex-row-reverse sm:px-6" style={{ borderColor: Colors.cardBorder }}>
          {!inserted && (
            <button
              type="button"
              onClick={handleInsert}
              disabled={inserting || entries.length === 0}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
              style={{ background: Colors.teal }}
            >
              {inserting ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
              {inserting ? "Inserting…" : "Insert in Patient's Record"}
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
    </div>
  );
}

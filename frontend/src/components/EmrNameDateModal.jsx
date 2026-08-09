import { useEffect, useState } from "react";
import { FileText, X } from "lucide-react";
import DatePicker from "./DatePicker";

const Colors = {
  teal: "#14b8a6",
  indigo: "#6366f1",
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
  danger: "#dc2626",
};

const softInput =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

// Shared "name this record" step used by every path that creates or
// re-targets an EMR without going through the full EmrForm page first: the
// doctor's standalone "Add EMR" (PatientDetailModal) and AI Scribe's
// "Insert in Patient's Record" (ScribeNotesModal). Purely a name + date
// picker — the actual create/update call is the caller's `onConfirm`, so
// this component doesn't need to know which of those two flows it's in.
export default function EmrNameDateModal({
  open,
  onClose,
  onConfirm,
  title = "Name this record",
  subtitle = "Give this medical record a name and a date.",
  defaultName = "",
  defaultDate = "",
  confirmLabel = "Continue",
}) {
  const [name, setName] = useState(defaultName);
  const [date, setDate] = useState(defaultDate || todayISO());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setName(defaultName);
      setDate(defaultDate || todayISO());
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
    if (!date) {
      setError("Pick a date for this record.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onConfirm({ name: name.trim(), date });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="flex w-full max-w-md flex-col rounded-2xl bg-white shadow-xl animate-modal-in">
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4 sm:px-6" style={{ borderColor: Colors.cardBorder }}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: "#eef2ff" }}>
              <FileText size={18} style={{ color: Colors.indigo }} />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold sm:text-base" style={{ color: Colors.textDark }}>
                {title}
              </h2>
              <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                {subtitle}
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

        <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: Colors.textMute }}>
              Record name
            </label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Follow-up — right knee"
              className={softInput}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: Colors.textMute }}>
              Date
            </label>
            <DatePicker
              value={date}
              onChange={setDate}
              label="Record Date"
              maxDate={todayISO()}
              triggerClassName={softInput}
            />
          </div>

          {error && <p className="text-xs" style={{ color: Colors.danger }}>{error}</p>}
        </div>

        <div className="flex flex-col gap-2 border-t px-5 py-4 sm:flex-row-reverse sm:px-6" style={{ borderColor: Colors.cardBorder }}>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={saving}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
            style={{ background: Colors.teal }}
          >
            {saving ? "Saving…" : confirmLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium disabled:opacity-60 sm:flex-none"
            style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, FlaskConical, Loader2, X } from "lucide-react";
import { LAB_TEST_GROUPS, suggestedPreparation } from "../constants/labTests";

// The doctor's "Request lab tests" window (opened from the EMR form). Tap the
// tests to order, optionally type others, say why and how urgent, and send.
// The preparation note fills itself in from the chosen tests (fasting, sample
// collection, ...) until the doctor edits it.

const GREEN = "#16a34a";
const TEXT = "#1f2731";
const MUTED = "#5c6166";
const BORDER = "#eef0f2";

const input =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function Label({ children, hint }) {
  return (
    <p className="mb-1.5 text-xs font-semibold" style={{ color: MUTED }}>
      {children}
      {hint && <span className="ml-1 font-normal">{hint}</span>}
    </p>
  );
}

// One tappable test: white with a border, or teal with a check when chosen.
function TestChip({ test, selected, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      title={test.label}
      className={`flex min-h-[2.5rem] items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition ${
        selected ? "border-teal-500 bg-teal-50 font-semibold text-teal-800" : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
      }`}
    >
      <span
        aria-hidden="true"
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
          selected ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 bg-white"
        }`}
      >
        {selected && <Check size={11} strokeWidth={3} />}
      </span>
      <span className="min-w-0">{test.short}</span>
    </button>
  );
}

export default function LabRequestModal({ open, patientName, defaultImpression = "", onClose, onSubmit }) {
  const [tests, setTests] = useState([]);
  const [otherTests, setOtherTests] = useState("");
  const [impression, setImpression] = useState(defaultImpression);
  const [priority, setPriority] = useState("routine");
  const [preparation, setPreparation] = useState("");
  const [prepEdited, setPrepEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const toggle = (code) => {
    const next = tests.includes(code) ? tests.filter((c) => c !== code) : [...tests, code];
    setTests(next);
    if (!prepEdited) setPreparation(suggestedPreparation(next));
    setError("");
  };

  const count = tests.length + (otherTests.trim() ? 1 : 0);

  const submit = async (e) => {
    e.preventDefault();
    if (!count) {
      setError("Choose at least one test, or type one under Other tests.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSubmit({
        tests,
        other_tests: otherTests.trim(),
        clinical_impression: impression.trim(),
        preparation: preparation.trim(),
        priority,
      });
    } catch (err) {
      setError(err.message || "Couldn't send the request. Please try again.");
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-lab-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl animate-modal-in sm:max-h-[90dvh] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4" style={{ borderColor: BORDER }}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <FlaskConical size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="t2d-lab-title" className="text-base font-bold" style={{ color: TEXT }}>Request lab tests</h2>
              {patientName && <p className="truncate text-xs" style={{ color: MUTED }}>For {patientName}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            data-tip="Close"
            className="t2d-tip flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="t2d-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {LAB_TEST_GROUPS.map((group) => (
            <section key={group.key}>
              <Label>{group.title}</Label>
              <div className="grid grid-cols-2 gap-2">
                {group.tests.map((t) => (
                  <TestChip key={t.code} test={t} selected={tests.includes(t.code)} onToggle={() => toggle(t.code)} />
                ))}
              </div>
            </section>
          ))}

          <div>
            <Label hint="(optional)">Other tests</Label>
            <input
              value={otherTests}
              onChange={(e) => {
                setOtherTests(e.target.value);
                setError("");
              }}
              maxLength={255}
              placeholder="e.g. Thyroid panel, serum uric acid"
              className={input}
              style={{ borderColor: BORDER, color: TEXT }}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto]">
            <div>
              <Label hint="(optional)">Reason for the tests</Label>
              <input
                value={impression}
                onChange={(e) => setImpression(e.target.value)}
                placeholder="Impression or diagnosis"
                className={input}
                style={{ borderColor: BORDER, color: TEXT }}
              />
            </div>
            <div>
              <Label>Priority</Label>
              <div role="radiogroup" aria-label="Priority" className="inline-flex rounded-lg border p-0.5" style={{ borderColor: BORDER }}>
                {[
                  { v: "routine", label: "Routine" },
                  { v: "urgent", label: "Urgent" },
                ].map((o) => {
                  const on = priority === o.v;
                  return (
                    <button
                      key={o.v}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setPriority(o.v)}
                      className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                        on ? (o.v === "urgent" ? "bg-red-50 text-red-600" : "bg-teal-50 text-teal-700") : "text-slate-500"
                      }`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <Label hint="— filled in from the tests you chose; edit freely">Patient preparation</Label>
            <textarea
              value={preparation}
              onChange={(e) => {
                setPreparation(e.target.value);
                setPrepEdited(true);
              }}
              rows={2}
              placeholder="Anything the patient should do before the tests"
              className={`${input} resize-y`}
              style={{ borderColor: BORDER, color: TEXT }}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5" style={{ borderColor: BORDER }}>
          <div className="min-w-0 text-sm">
            {error ? (
              <p className="text-xs text-red-600" role="alert">{error}</p>
            ) : (
              <p style={{ color: MUTED }}>
                {count ? (
                  <>
                    <span className="font-semibold" style={{ color: TEXT }}>{count}</span> {count === 1 ? "test" : "tests"} selected
                  </>
                ) : (
                  "No tests selected yet"
                )}
              </p>
            )}
          </div>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border px-4 py-2 text-sm font-medium"
              style={{ borderColor: BORDER, color: MUTED }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !count}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              style={{ background: GREEN }}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {saving ? "Sending…" : "Send to patient"}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, Send, X } from "lucide-react";
import { REFERRAL_CATEGORIES, REFERRAL_REASONS, VITAL_SIGNS } from "../constants/referrals";

// The doctor's "Refer patient" window (opened from the EMR form). Three short
// sections: where the patient goes, why, and a clinical summary for the
// receiving doctor. The summary is pre-filled from the record (complaint,
// history, diagnosis, prescriptions) so most referrals are: type the
// facility, tick a reason, send. The patient's own details are added on the
// server, so there's nothing to retype here.

const GREEN = "#16a34a";
const TEXT = "#1f2731";
const MUTED = "#5c6166";
const BORDER = "#eef0f2";

const input =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function Label({ children, hint, required }) {
  return (
    <p className="mb-1.5 text-xs font-semibold" style={{ color: MUTED }}>
      {children}
      {required && <span className="ml-0.5 text-red-500">*</span>}
      {hint && <span className="ml-1 font-normal">{hint}</span>}
    </p>
  );
}

function Section({ title, children }) {
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: TEXT }}>{title}</h3>
      {children}
    </section>
  );
}

const Field = ({ label, hint, required, value, onChange, placeholder, rows, maxLength }) => (
  <div>
    <Label hint={hint} required={required}>{label}</Label>
    {rows ? (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={placeholder}
        className={`${input} resize-y`}
        style={{ borderColor: BORDER, color: TEXT }}
      />
    ) : (
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        className={input}
        style={{ borderColor: BORDER, color: TEXT }}
      />
    )}
  </div>
);

export default function ReferralModal({ open, patientName, defaults = {}, onClose, onSubmit }) {
  const [form, setForm] = useState(() => ({
    category: "outpatient",
    receiving_facility: "",
    receiving_doctor: "",
    receiving_address: "",
    receiving_contact: "",
    reasons: [],
    reason_details: "",
    working_impression: defaults.working_impression || "",
    chief_complaint: defaults.chief_complaint || "",
    clinical_history: defaults.clinical_history || "",
    vital_signs: { bp: "", hr: "", rr: "", o2: "", temp: "", weight: "" },
    findings: "",
    treatment_given: defaults.treatment_given || "",
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const set = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setError("");
  };
  const setVital = (key) => (e) => setForm((f) => ({ ...f, vital_signs: { ...f.vital_signs, [key]: e.target.value } }));
  const toggleReason = (code) => {
    setForm((f) => ({ ...f, reasons: f.reasons.includes(code) ? f.reasons.filter((r) => r !== code) : [...f.reasons, code] }));
    setError("");
  };

  const ready = form.receiving_facility.trim() && (form.reasons.length || form.reason_details.trim());

  const submit = async (e) => {
    e.preventDefault();
    if (!form.receiving_facility.trim()) {
      setError("Enter where you're referring the patient.");
      return;
    }
    if (!form.reasons.length && !form.reason_details.trim()) {
      setError("Choose at least one reason for the referral.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err.message || "Couldn't send the referral. Please try again.");
      setSaving(false);
    }
  };

  const emergency = form.category === "emergency";

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-referral-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl animate-modal-in sm:max-h-[90dvh] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4" style={{ borderColor: BORDER }}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Send size={17} />
            </span>
            <div className="min-w-0">
              <h2 id="t2d-referral-title" className="text-base font-bold" style={{ color: TEXT }}>Refer patient</h2>
              {patientName && (
                <p className="truncate text-xs" style={{ color: MUTED }}>
                  {patientName} · their name, age, sex and address are added for you
                </p>
              )}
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
        <div className="t2d-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <Section title="Refer to">
            <Field
              label="Hospital, clinic or specialist"
              required
              value={form.receiving_facility}
              onChange={set("receiving_facility")}
              placeholder="e.g. Jose B. Lingad Memorial Hospital"
              maxLength={200}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Doctor or department" hint="(optional)" value={form.receiving_doctor} onChange={set("receiving_doctor")} placeholder="e.g. Cardiology" maxLength={150} />
              <Field label="Contact number" hint="(optional)" value={form.receiving_contact} onChange={set("receiving_contact")} placeholder="Phone of the facility" maxLength={60} />
            </div>
            <Field label="Address" hint="(optional)" value={form.receiving_address} onChange={set("receiving_address")} placeholder="City or full address" maxLength={255} />
          </Section>

          <Section title="Reason for referral">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <Label>Category</Label>
                <div role="radiogroup" aria-label="Category" className="inline-flex rounded-lg border p-0.5" style={{ borderColor: BORDER }}>
                  {REFERRAL_CATEGORIES.map((c) => {
                    const on = form.category === c.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => set("category")(c.code)}
                        className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                          on ? (c.code === "emergency" ? "bg-red-50 text-red-600" : "bg-teal-50 text-teal-700") : "text-slate-500"
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div>
              <Label required>Referred for</Label>
              <div className="grid grid-cols-2 gap-2">
                {REFERRAL_REASONS.map((r) => {
                  const on = form.reasons.includes(r.code);
                  return (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => toggleReason(r.code)}
                      aria-pressed={on}
                      className={`flex min-h-[2.5rem] items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition ${
                        on ? "border-teal-500 bg-teal-50 font-semibold text-teal-800" : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 bg-white"}`}
                      >
                        {on && <Check size={11} strokeWidth={3} />}
                      </span>
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Field label="Details" hint="(optional)" value={form.reason_details} onChange={set("reason_details")} placeholder="What you'd like the receiving doctor to do" rows={2} />
            <Field label="Working impression" hint="(from the diagnosis)" value={form.working_impression} onChange={set("working_impression")} placeholder="Impression or diagnosis" />
          </Section>

          <Section title="Clinical summary">
            <Field label="Chief complaint" value={form.chief_complaint} onChange={set("chief_complaint")} placeholder="Main complaint" />
            <Field label="Clinical history" value={form.clinical_history} onChange={set("clinical_history")} placeholder="Short history of the illness" rows={2} />
            <div>
              <Label hint="(optional)">Vital signs</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {VITAL_SIGNS.map((v) => (
                  <label key={v.key} className="flex items-center rounded-lg border bg-slate-50 pl-3 transition focus-within:border-teal-400 focus-within:ring-2 focus-within:ring-teal-100" style={{ borderColor: BORDER }}>
                    <span className="shrink-0 text-xs font-semibold" style={{ color: MUTED }}>{v.label}</span>
                    <input
                      value={form.vital_signs[v.key]}
                      onChange={setVital(v.key)}
                      placeholder={v.placeholder}
                      maxLength={20}
                      inputMode={v.key === "bp" ? "text" : "decimal"}
                      className="w-full min-w-0 bg-transparent px-2 py-2 text-right text-sm outline-none"
                      style={{ color: TEXT }}
                    />
                    <span className="shrink-0 pr-3 text-xs" style={{ color: MUTED }}>{v.unit}</span>
                  </label>
                ))}
              </div>
            </div>
            <Field label="Findings and lab results" hint="(optional)" value={form.findings} onChange={set("findings")} placeholder="Exam findings, recent results" rows={2} />
            <Field label="Treatment given" hint="(from the prescriptions)" value={form.treatment_given} onChange={set("treatment_given")} placeholder="Medicines or care given so far" rows={2} />
          </Section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5" style={{ borderColor: BORDER }}>
          <div className="min-w-0 text-sm">
            {error ? (
              <p className="text-xs text-red-600" role="alert">{error}</p>
            ) : emergency ? (
              <p className="text-xs font-semibold text-red-600">Emergency: the patient is told to go as soon as possible.</p>
            ) : (
              <p className="text-xs" style={{ color: MUTED }}>The patient is notified and can download the form.</p>
            )}
          </div>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border px-4 py-2 text-sm font-medium" style={{ borderColor: BORDER, color: MUTED }}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !ready}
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

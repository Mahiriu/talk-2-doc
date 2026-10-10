import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";
import { getVerificationRequirements } from "../api/verificationHandler";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
};

// Responsive multi-select dropdown for picking which requirements staff are
// asking a doctor to fix. Options are fetched from the backend so the
// wording here always matches what the doctor's "what you can do" card
// shows. `value` is an array of requirement codes; `otherText` is the
// free-text message shown/edited whenever "other" is selected.
export default function RequirementsDropdown({ value, onChange, otherText, onOtherTextChange, disabled, options: optionsProp }) {
  const [fetchedOptions, setFetchedOptions] = useState([]);
  const [loading, setLoading] = useState(!optionsProp);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const options = optionsProp || fetchedOptions;

  useEffect(() => {
    if (optionsProp) return;
    getVerificationRequirements()
      .then(setFetchedOptions)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [optionsProp]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", handleClickOutside);
    return () => document.removeEventListener("pointerdown", handleClickOutside);
  }, []);

  const toggle = (code) => {
    if (value.includes(code)) onChange(value.filter((c) => c !== code));
    else onChange([...value, code]);
  };

  const selectedLabels = options.filter((o) => value.includes(o.code)).map((o) => o.label);
  const summary =
    selectedLabels.length === 0
      ? "Select requirements…"
      : selectedLabels.length <= 2
      ? selectedLabels.join(", ")
      : `${selectedLabels.length} requirements selected`;

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled || loading}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border bg-slate-50 px-3 py-2 text-left text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:opacity-50"
        style={{ borderColor: Colors.cardBorder, color: value.length ? Colors.textDark : Colors.textMute }}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="truncate">{loading ? "Loading requirements…" : summary}</span>
        <ChevronDown size={16} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} style={{ color: Colors.textMute }} />
      </button>

      {value.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {selectedLabels.map((label) => (
            <span
              key={label}
              className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
              style={{ background: Colors.blueTint, color: Colors.blue }}
            >
              {label}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div
          role="listbox"
          className="absolute z-20 mt-1.5 max-h-64 w-full overflow-y-auto rounded-lg border bg-white p-1.5 shadow-lg"
          style={{ borderColor: Colors.cardBorder }}
        >
          {error ? (
            <p className="px-2.5 py-2 text-xs" style={{ color: "#dc2626" }}>{error}</p>
          ) : (
            options.map((opt) => {
              const checked = value.includes(opt.code);
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  onClick={() => toggle(opt.code)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition hover:bg-slate-50"
                  style={{ color: Colors.textDark }}
                >
                  <span
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded"
                    style={{ background: checked ? Colors.blue : "#e2e8f0" }}
                  >
                    {checked && <Check size={11} color="white" strokeWidth={3} />}
                  </span>
                  {opt.label}
                </button>
              );
            })
          )}
        </div>
      )}

      {value.includes("other") && (
        <div className="mt-3">
          <label className="mb-1.5 block text-xs font-semibold" style={{ color: Colors.textMute }}>
            Describe the "Other" requirement
          </label>
          <textarea
            value={otherText}
            onChange={(e) => onOtherTextChange(e.target.value)}
            rows={3}
            disabled={disabled}
            className="w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:opacity-50"
            style={{ borderColor: Colors.cardBorder }}
            placeholder="Explain what else the doctor needs to fix…"
          />
        </div>
      )}
    </div>
  );
}

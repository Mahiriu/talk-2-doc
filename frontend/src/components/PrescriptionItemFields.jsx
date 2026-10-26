import { useState } from "react";
import { X } from "lucide-react";

import {
  COMMON_MEDICINES,
  DOSE_UNITS,
  DURATION_UNITS,
  FREQUENCIES,
  filterDose,
  filterWhole,
  suggestMedicine,
} from "../constants/prescriptionOptions";

export const MEDICINE_LIST_ID = "t2d-common-medicines";

// Rendered once by whatever shows PrescriptionItemFields, so every medicine
// field shares one suggestion list (ids must be unique on the page).
export function MedicineSuggestions() {
  return (
    <datalist id={MEDICINE_LIST_ID}>
      {COMMON_MEDICINES.map((m) => (
        <option key={m} value={m} />
      ))}
    </datalist>
  );
}

// No width here: each field sets its own (full-width, or a number box that
// flexes beside a fixed-width unit list) so the two never fight.
const fieldBase =
  "rounded-lg border bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none transition focus:bg-white focus:ring-2";
const fieldClass = (bad) =>
  `${fieldBase} ${bad ? "border-red-400 focus:border-red-400 focus:ring-red-100" : "border-slate-200 focus:border-teal-400 focus:ring-teal-100"}`;

function Label({ htmlFor, children, optional }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-semibold text-slate-600">
      {children}
      {optional ? <span className="font-normal text-slate-400"> (optional)</span> : <span className="text-red-500"> *</span>}
    </label>
  );
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-xs text-red-600">
      {message}
    </p>
  );
}

// One medicine of a template (or of a template being applied to a patient).
// Dose and duration are typed as numbers only; unit, frequency and duration
// unit are picked from lists; the name gets suggestions and a spelling hint.
// An error shows once its field has been left, or for every field once the
// form has been submitted (`showAllErrors`).
export default function PrescriptionItemFields({ idPrefix, number, item, errors = {}, showAllErrors, onChange, onRemove }) {
  const [touched, setTouched] = useState({});
  const touch = (field) => () => setTouched((t) => ({ ...t, [field]: true }));
  const err = (field) => (showAllErrors || touched[field] ? errors[field] : "");
  const set = (field, transform = (v) => v) => (e) => onChange({ ...item, [field]: transform(e.target.value) });
  const id = (field) => `${idPrefix}-${field}`;
  const describedBy = (field) => (err(field) ? `${id(field)}-error` : undefined);
  const suggestion = suggestMedicine(item.medication_name);

  return (
    <fieldset aria-label={`Medicine ${number}`} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-800">Medicine {number}</p>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove medicine ${number}`}
            className="rounded-full p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-500"
          >
            <X size={16} />
          </button>
        )}
      </div>

      <div>
        <Label htmlFor={id("name")}>Medicine name</Label>
        <input
          id={id("name")}
          list={MEDICINE_LIST_ID}
          value={item.medication_name}
          onChange={set("medication_name")}
          onBlur={touch("medication_name")}
          maxLength={120}
          autoComplete="off"
          placeholder="e.g. Amoxicillin"
          aria-invalid={Boolean(err("medication_name"))}
          aria-describedby={describedBy("medication_name")}
          className={`${fieldClass(err("medication_name"))} w-full`}
        />
        <FieldError id={`${id("medication_name")}-error`} message={err("medication_name")} />
        {!err("medication_name") && suggestion && (
          <p className="mt-1 text-xs text-amber-700">
            Did you mean{" "}
            <button
              type="button"
              onClick={() => onChange({ ...item, medication_name: suggestion })}
              className="font-semibold underline underline-offset-2 hover:text-amber-900"
            >
              {suggestion}
            </button>
            ?
          </p>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor={id("dose")}>Dose</Label>
          <div className="flex gap-2">
            <input
              id={id("dose")}
              inputMode="decimal"
              value={item.dose_amount}
              onChange={set("dose_amount", filterDose)}
              onBlur={touch("dose_amount")}
              placeholder="500"
              aria-invalid={Boolean(err("dose_amount"))}
              aria-describedby={describedBy("dose_amount")}
              className={`${fieldClass(err("dose_amount"))} w-full min-w-0 flex-1`}
            />
            <select
              aria-label={`Medicine ${number} dose unit`}
              value={item.dose_unit}
              onChange={set("dose_unit")}
              onBlur={touch("dose_unit")}
              aria-invalid={Boolean(err("dose_unit"))}
              className={`${fieldClass(err("dose_unit"))} w-28 shrink-0 px-2`}
            >
              <option value="">Unit</option>
              {DOSE_UNITS.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.many}
                </option>
              ))}
            </select>
          </div>
          <FieldError id={`${id("dose_amount")}-error`} message={err("dose_amount") || err("dose_unit")} />
        </div>

        <div>
          <Label htmlFor={id("frequency")}>How often</Label>
          <select
            id={id("frequency")}
            value={item.frequency}
            onChange={set("frequency")}
            onBlur={touch("frequency")}
            aria-invalid={Boolean(err("frequency"))}
            aria-describedby={describedBy("frequency")}
            className={`${fieldClass(err("frequency"))} w-full`}
          >
            <option value="">Choose…</option>
            {FREQUENCIES.map((f) => (
              <option key={f.code} value={f.code}>
                {f.label}
              </option>
            ))}
          </select>
          <FieldError id={`${id("frequency")}-error`} message={err("frequency")} />
        </div>

        <div>
          <Label htmlFor={id("duration")}>For how long</Label>
          <div className="flex gap-2">
            <input
              id={id("duration")}
              inputMode="numeric"
              value={item.duration_value}
              onChange={set("duration_value", filterWhole)}
              onBlur={touch("duration_value")}
              placeholder="7"
              aria-invalid={Boolean(err("duration_value"))}
              aria-describedby={describedBy("duration_value")}
              className={`${fieldClass(err("duration_value"))} w-full min-w-0 flex-1`}
            />
            <select
              aria-label={`Medicine ${number} duration unit`}
              value={item.duration_unit}
              onChange={set("duration_unit")}
              className={`${fieldClass(err("duration_unit"))} w-24 shrink-0 px-2`}
            >
              {DURATION_UNITS.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.many}
                </option>
              ))}
            </select>
          </div>
          <FieldError id={`${id("duration_value")}-error`} message={err("duration_value") || err("duration_unit")} />
        </div>
      </div>

      <div className="mt-3">
        <Label htmlFor={id("instructions")} optional>
          Instructions
        </Label>
        <input
          id={id("instructions")}
          value={item.instructions}
          onChange={set("instructions")}
          onBlur={touch("instructions")}
          maxLength={300}
          placeholder="e.g. Take after meals"
          aria-invalid={Boolean(err("instructions"))}
          className={`${fieldClass(err("instructions"))} w-full`}
        />
        <FieldError id={`${id("instructions")}-error`} message={err("instructions")} />
      </div>
    </fieldset>
  );
}

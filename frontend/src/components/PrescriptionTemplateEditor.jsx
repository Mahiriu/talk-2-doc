import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";

import PrescriptionItemFields, { MedicineSuggestions } from "./PrescriptionItemFields";
import {
  EMPTY_ITEM,
  MAX_ITEMS,
  cleanText,
  hasErrors,
  validateTemplate,
} from "../constants/prescriptionOptions";
import { createPrescriptionTemplate, updatePrescriptionTemplate } from "../api/prescriptionTemplateHandler";

const fieldClass = (bad) =>
  `w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none transition focus:bg-white focus:ring-2 ${
    bad ? "border-red-400 focus:border-red-400 focus:ring-red-100" : "border-slate-200 focus:border-teal-400 focus:ring-teal-100"
  }`;

let keySeq = 0;
const withKey = (item) => ({ ...EMPTY_ITEM, ...item, _key: `m${++keySeq}` });

// Template from the API -> editable form (numbers as text for the inputs).
function toForm(template) {
  if (!template) return { name: "", condition: "", notes: "", adult_only: false, is_favorite: false, items: [withKey({})] };
  return {
    name: template.name || "",
    condition: template.condition || "",
    notes: template.notes || "",
    adult_only: Boolean(template.adult_only),
    is_favorite: Boolean(template.is_favorite),
    items: (template.items?.length ? template.items : [{}]).map((i) =>
      withKey({
        medication_name: i.medication_name || "",
        dose_amount: i.dose_amount != null ? String(i.dose_amount) : "",
        dose_unit: i.dose_unit || "",
        frequency: i.frequency || "",
        duration_value: i.duration_value != null ? String(i.duration_value) : "",
        duration_unit: i.duration_unit || "day",
        instructions: i.instructions || "",
      })
    ),
  };
}

function toPayload(form) {
  return {
    name: cleanText(form.name),
    condition: cleanText(form.condition),
    notes: cleanText(form.notes),
    adult_only: form.adult_only,
    is_favorite: form.is_favorite,
    // eslint-disable-next-line no-unused-vars
    items: form.items.map(({ _key, ...item }) => ({ ...item, medication_name: cleanText(item.medication_name), instructions: cleanText(item.instructions) })),
  };
}

// Create or edit a template. `template` (an existing one, or a draft such as
// "Save as template" from an EMR) fills the form; it's created unless it has
// an id. `onSaved(template)` gets what the server stored.
export default function PrescriptionTemplateEditor({ template, conditionSuggestions = [], onClose, onSaved }) {
  const editing = Boolean(template?.id);
  const [form, setForm] = useState(() => toForm(template));
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");
  const errorRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const errors = validateTemplate(form);
  const show = (field) => (submitted || touched[field] ? errors[field] : "");
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const touch = (field) => () => setTouched((t) => ({ ...t, [field]: true }));

  const updateItem = (index, item) => setForm((f) => ({ ...f, items: f.items.map((it, i) => (i === index ? item : it)) }));
  const removeItem = (index) => setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== index) }));
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, withKey({})] }));

  const save = async () => {
    setSubmitted(true);
    setServerError("");
    if (hasErrors(errors)) {
      // Bring the first problem into view.
      setTimeout(() => document.querySelector('[data-template-editor] [aria-invalid="true"]')?.focus(), 0);
      return;
    }
    setSaving(true);
    try {
      const payload = toPayload(form);
      const saved = editing ? await updatePrescriptionTemplate(template.id, payload) : await createPrescriptionTemplate(payload);
      onSaved(saved);
    } catch (err) {
      setServerError(err.message);
      setTimeout(() => errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-template-editor-title"
        data-template-editor
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 id="t2d-template-editor-title" className="text-base font-bold text-slate-800">
            {editing ? "Edit template" : "New template"}
          </h2>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <MedicineSuggestions />
          <datalist id="t2d-template-conditions">
            {conditionSuggestions.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          {serverError && (
            <p ref={errorRef} role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {serverError}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="tpl-name" className="mb-1 block text-xs font-semibold text-slate-600">
                Template name <span className="text-red-500">*</span>
              </label>
              <input
                id="tpl-name"
                value={form.name}
                onChange={set("name")}
                onBlur={touch("name")}
                maxLength={80}
                placeholder="e.g. Uncomplicated UTI (adult)"
                aria-invalid={Boolean(show("name"))}
                className={fieldClass(show("name"))}
              />
              {show("name") && <p className="mt-1 text-xs text-red-600">{show("name")}</p>}
            </div>
            <div>
              <label htmlFor="tpl-condition" className="mb-1 block text-xs font-semibold text-slate-600">
                Condition <span className="text-red-500">*</span>
              </label>
              <input
                id="tpl-condition"
                list="t2d-template-conditions"
                value={form.condition}
                onChange={set("condition")}
                onBlur={touch("condition")}
                maxLength={80}
                autoComplete="off"
                placeholder="e.g. Urinary tract infection"
                aria-invalid={Boolean(show("condition"))}
                className={fieldClass(show("condition"))}
              />
              {show("condition") && <p className="mt-1 text-xs text-red-600">{show("condition")}</p>}
            </div>
          </div>

          <div className="mt-3">
            <label htmlFor="tpl-notes" className="mb-1 block text-xs font-semibold text-slate-600">
              Notes <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              id="tpl-notes"
              value={form.notes}
              onChange={set("notes")}
              onBlur={touch("notes")}
              rows={2}
              maxLength={500}
              placeholder="When to use it, what to check first…"
              aria-invalid={Boolean(show("notes"))}
              className={`${fieldClass(show("notes"))} resize-y`}
            />
            {show("notes") && <p className="mt-1 text-xs text-red-600">{show("notes")}</p>}
          </div>

          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.adult_only} onChange={set("adult_only")} className="h-4 w-4 accent-teal-600" />
              Adults only (warn for patients under 18)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.is_favorite} onChange={set("is_favorite")} className="h-4 w-4 accent-amber-500" />
              Add to favorites
            </label>
          </div>

          <div className="mt-5 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">Medicines</h3>
            <span className="text-xs text-slate-400">
              {form.items.length} of {MAX_ITEMS}
            </span>
          </div>
          {submitted && errors.list && <p className="mt-1 text-xs text-red-600">{errors.list}</p>}
          <div className="mt-2 space-y-3">
            {form.items.map((item, i) => (
              <PrescriptionItemFields
                key={item._key}
                idPrefix={`tpl-${item._key}`}
                number={i + 1}
                item={item}
                errors={errors.items[i]}
                showAllErrors={submitted}
                onChange={(next) => updateItem(i, next)}
                onRemove={form.items.length > 1 ? () => removeItem(i) : undefined}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={addItem}
            disabled={form.items.length >= MAX_ITEMS}
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-40"
          >
            <Plus size={15} />
            Add medicine
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
          {submitted && hasErrors(errors) && (
            <p className="mr-auto text-xs text-red-600">Fix the highlighted fields to save.</p>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-700 disabled:opacity-60"
          >
            {saving && <Loader2 size={15} className="animate-spin" />}
            {saving ? "Saving…" : editing ? "Save changes" : "Save template"}
          </button>
        </div>
      </div>
    </div>
  );
}

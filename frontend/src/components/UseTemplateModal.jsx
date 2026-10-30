import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, AlertTriangle, Loader2, Pill, Search, Star, X } from "lucide-react";

import PrescriptionItemFields, { MedicineSuggestions } from "./PrescriptionItemFields";
import { applyPrescriptionTemplate, listPrescriptionTemplates } from "../api/prescriptionTemplateHandler";
import {
  EMPTY_ITEM,
  allergyWarnings,
  cleanText,
  lineSummary,
  matchesDiagnosis,
  validateItems,
} from "../constants/prescriptionOptions";

let keySeq = 0;

// Pick one of the doctor's templates, review its medicines for this patient
// (untick any, adjust a dose), and add them to the record's prescriptions.
// `patient`: { age, allergies, nkda, isPregnant, isBreastfeeding }.
// `onApplied(prescriptions)` gets the prescriptions the server created.
export default function UseTemplateModal({ emrId, diagnosis, patient = {}, onClose, onApplied }) {
  const [templates, setTemplates] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState(null);
  const [lines, setLines] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");

  useEffect(() => {
    let active = true;
    listPrescriptionTemplates()
      .then((rows) => active && setTemplates(rows))
      .catch((err) => active && setLoadError(err.message));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  // Diagnosis matches first, then favorites, then the rest (each by name).
  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = (templates || []).filter(
      (t) =>
        !term ||
        t.name.toLowerCase().includes(term) ||
        t.condition.toLowerCase().includes(term) ||
        t.items.some((i) => i.medication_name.toLowerCase().includes(term))
    );
    const byName = (a, b) => a.name.localeCompare(b.name);
    const matching = list.filter((t) => matchesDiagnosis(t, diagnosis)).sort(byName);
    const rest = list.filter((t) => !matching.includes(t));
    return [
      { title: "Matches the diagnosis", items: matching },
      { title: "Favorites", items: rest.filter((t) => t.is_favorite).sort(byName) },
      { title: "All templates", items: rest.filter((t) => !t.is_favorite).sort(byName) },
    ].filter((g) => g.items.length);
  }, [templates, search, diagnosis]);

  const choose = (template) => {
    setChosen(template);
    setSubmitted(false);
    setServerError("");
    setLines(
      template.items.map((i) => ({
        ...EMPTY_ITEM,
        medication_name: i.medication_name,
        dose_amount: String(i.dose_amount),
        dose_unit: i.dose_unit,
        frequency: i.frequency,
        duration_value: String(i.duration_value),
        duration_unit: i.duration_unit,
        instructions: i.instructions || "",
        _include: true,
        _key: `l${++keySeq}`,
      }))
    );
  };

  const included = lines.filter((l) => l._include);
  const errors = validateItems(included);
  const includedErrors = new Map(included.map((l, i) => [l._key, errors.items[i]]));
  const invalid = included.some((l) => Object.keys(includedErrors.get(l._key) || {}).length) || Boolean(errors.list && included.length);

  const warnings = useMemo(() => {
    if (!chosen) return [];
    const out = [];
    if (chosen.adult_only && patient.age != null && patient.age < 18) {
      out.push(`This template is for adults; the patient is ${patient.age}. Check every dose.`);
    }
    if (!patient.nkda) out.push(...allergyWarnings(included.map((l) => l.medication_name), patient.allergies));
    if (patient.isPregnant) out.push("The patient is pregnant. Check each medicine is safe in pregnancy.");
    if (patient.isBreastfeeding) out.push("The patient is breast-feeding. Check each medicine is safe while breast-feeding.");
    return out;
  }, [chosen, included, patient]);

  const apply = async () => {
    setSubmitted(true);
    setServerError("");
    if (!included.length || invalid) {
      setTimeout(() => document.querySelector('[data-use-template] [aria-invalid="true"]')?.focus(), 0);
      return;
    }
    setSaving(true);
    try {
      const created = await applyPrescriptionTemplate(emrId, {
        templateId: chosen.id,
        // eslint-disable-next-line no-unused-vars
        items: included.map(({ _include, _key, ...line }) => ({
          ...line,
          medication_name: cleanText(line.medication_name),
          instructions: cleanText(line.instructions),
        })),
      });
      onApplied(created);
    } catch (err) {
      setServerError(err.message);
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
        aria-labelledby="t2d-use-template-title"
        data-use-template
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          {chosen && (
            <button type="button" onClick={() => setChosen(null)} disabled={saving} aria-label="Back to templates" className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100">
              <ArrowLeft size={18} />
            </button>
          )}
          <h2 id="t2d-use-template-title" className="min-w-0 flex-1 truncate text-base font-bold text-slate-800">
            {chosen ? chosen.name : "Use a prescription template"}
          </h2>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!chosen ? (
            loadError ? (
              <p className="text-sm text-red-600">{loadError}</p>
            ) : !templates ? (
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 size={15} className="animate-spin" /> Loading templates…
              </p>
            ) : !templates.length ? (
              <div className="py-6 text-center">
                <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-green-50 text-green-600">
                  <Pill size={20} />
                </span>
                <p className="font-semibold text-slate-800">No templates yet</p>
                <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                  Create them on the Prescriptions page, or use &quot;Save as template&quot; on the prescriptions of a record.
                </p>
                <a href="/my-prescriptions" target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm font-semibold text-teal-700 underline">
                  Open Prescriptions
                </a>
              </div>
            ) : (
              <>
                <div className="relative mb-3">
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    autoFocus
                    placeholder="Search by name, condition or medicine"
                    aria-label="Search templates"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-100"
                  />
                </div>
                {!groups.length && <p className="py-4 text-center text-sm text-slate-500">No templates match your search.</p>}
                {groups.map((g) => (
                  <section key={g.title} className="mb-4" aria-label={g.title}>
                    <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">{g.title}</h3>
                    <ul className="space-y-2">
                      {g.items.map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => choose(t)}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-teal-300 hover:bg-teal-50/40"
                          >
                            <span className="flex items-center gap-1.5">
                              {t.is_favorite && <Star size={14} className="shrink-0 fill-amber-400 text-amber-400" />}
                              <span className="font-semibold text-slate-800">{t.name}</span>
                              <span className="ml-auto shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">{t.condition}</span>
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-slate-500">
                              {t.items.map((i) => i.medication_name).join(", ")}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            )
          ) : (
            <>
              <MedicineSuggestions />
              <p className="mb-3 text-sm text-slate-600">
                Untick anything you don&apos;t want and adjust doses for this patient. Nothing is added until you confirm.
              </p>
              {warnings.length > 0 && (
                <ul className="mb-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900" role="status">
                  {warnings.map((w) => (
                    <li key={w} className="flex gap-2">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                      {w}
                    </li>
                  ))}
                </ul>
              )}
              {serverError && (
                <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {serverError}
                </p>
              )}
              <div className="space-y-3">
                {lines.map((line, i) => (
                  <div key={line._key} className={line._include ? "" : "opacity-60"}>
                    <label className="mb-1.5 flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={line._include}
                        onChange={(e) => setLines((ls) => ls.map((l) => (l._key === line._key ? { ...l, _include: e.target.checked } : l)))}
                        className="h-4 w-4 accent-green-600"
                      />
                      Include {cleanText(line.medication_name) || `medicine ${i + 1}`}
                      <span className="font-normal text-slate-400">{lineSummary(line)}</span>
                    </label>
                    {line._include && (
                      <PrescriptionItemFields
                        idPrefix={`use-${line._key}`}
                        number={i + 1}
                        item={line}
                        errors={includedErrors.get(line._key)}
                        showAllErrors={submitted}
                        onChange={(next) => setLines((ls) => ls.map((l) => (l._key === line._key ? { ...next, _include: true, _key: l._key } : l)))}
                      />
                    )}
                  </div>
                ))}
              </div>
              {submitted && !included.length && <p className="mt-3 text-sm text-red-600">Tick at least one medicine to add.</p>}
              {submitted && errors.list && included.length > 0 && <p className="mt-3 text-sm text-red-600">{errors.list}</p>}
            </>
          )}
        </div>

        {chosen && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
            {submitted && invalid && <p className="mr-auto text-xs text-red-600">Fix the highlighted fields first.</p>}
            <button type="button" onClick={() => setChosen(null)} disabled={saving} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">
              Back
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={saving || !included.length}
              className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
            >
              {saving && <Loader2 size={15} className="animate-spin" />}
              {saving ? "Adding…" : `Add ${included.length} to prescription`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

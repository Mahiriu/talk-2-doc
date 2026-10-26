import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Loader2, Pencil, Pill, Plus, Search, Star, Trash2 } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import PrescriptionTemplateEditor from "../components/PrescriptionTemplateEditor";
import {
  deletePrescriptionTemplate,
  duplicatePrescriptionTemplate,
  listPrescriptionTemplates,
  setPrescriptionTemplateFavorite,
} from "../api/prescriptionTemplateHandler";

// "My Prescriptions": the doctor's own prescription templates — reusable sets
// of medicines for a condition, applied from the Prescriptions section of an
// EMR ("Use template"). Private to each doctor.
export default function PrescriptionTemplates() {
  useRoleGuard(["doctor"]);
  const [templates, setTemplates] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [editing, setEditing] = useState(null); // null | {} (new) | template
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    let active = true;
    listPrescriptionTemplates()
      .then((rows) => active && setTemplates(rows))
      .catch((err) => active && setLoadError(err.message));
    return () => {
      active = false;
    };
  }, []);

  // Filtering is local: a doctor's list is small, and it keeps search instant.
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (templates || [])
      .filter((t) => !favoritesOnly || t.is_favorite)
      .filter(
        (t) =>
          !term ||
          t.name.toLowerCase().includes(term) ||
          t.condition.toLowerCase().includes(term) ||
          t.items.some((i) => i.medication_name.toLowerCase().includes(term))
      )
      .sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite) || a.name.localeCompare(b.name));
  }, [templates, search, favoritesOnly]);

  const conditions = useMemo(() => [...new Set((templates || []).map((t) => t.condition))].sort(), [templates]);

  const upsert = (saved) => setTemplates((list) => [saved, ...(list || []).filter((t) => t.id !== saved.id)]);

  const run = async (id, action) => {
    setBusyId(id);
    setActionError("");
    try {
      await action();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const toggleFavorite = (t) => run(t.id, async () => upsert(await setPrescriptionTemplateFavorite(t.id, !t.is_favorite)));
  const duplicate = (t) => run(t.id, async () => upsert(await duplicatePrescriptionTemplate(t.id)));
  const remove = (t) =>
    run(t.id, async () => {
      await deletePrescriptionTemplate(t.id);
      setTemplates((list) => list.filter((x) => x.id !== t.id));
      setConfirmDelete(null);
    });

  return (
    <div className="min-h-screen w-full pb-20" style={{ background: "#f7f9fb", color: "#1f2731" }}>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <Link to="/doctor-dashboard" className="mb-4 inline-flex items-center text-xs font-semibold text-teal-600 transition hover:text-teal-800">
          Back to Dashboard
        </Link>

        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold tracking-tight sm:text-xl">
              My <span className="text-green-600">Prescriptions</span>
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
              Reusable sets of medicines for common conditions. Use one from the Prescriptions section of any record.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditing({})}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-700"
          >
            <Plus size={16} />
            New template
          </button>
        </div>

        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, condition or medicine"
              aria-label="Search templates"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
            />
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm" role="tablist" aria-label="Filter">
            {[
              [false, "All"],
              [true, "Favorites"],
            ].map(([value, label]) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={favoritesOnly === value}
                onClick={() => setFavoritesOnly(value)}
                className={`rounded-md px-3 py-1.5 font-medium transition ${favoritesOnly === value ? "bg-green-50 text-green-700" : "text-slate-500 hover:text-slate-700"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {actionError && (
          <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {actionError}
          </p>
        )}

        {loadError ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</p>
        ) : !templates ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 size={15} className="animate-spin" /> Loading templates…
          </p>
        ) : !templates.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-green-50 text-green-600">
              <Pill size={20} />
            </span>
            <p className="font-semibold text-slate-800">No templates yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
              Save the medicines you often prescribe for a condition, then add them to a record in one step.
            </p>
            <button
              type="button"
              onClick={() => setEditing({})}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700"
            >
              <Plus size={16} />
              Create your first template
            </button>
          </div>
        ) : !visible.length ? (
          <p className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
            {favoritesOnly && !search ? "No favorites yet. Star a template to keep it at the top." : "No templates match your search."}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visible.map((t) => (
              <li key={t.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold text-slate-800">{t.name}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">{t.condition}</span>
                      {t.adult_only && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Adults only</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(t)}
                    disabled={busyId === t.id}
                    aria-pressed={t.is_favorite}
                    aria-label={t.is_favorite ? `Remove ${t.name} from favorites` : `Add ${t.name} to favorites`}
                    className="rounded-full p-1.5 transition hover:bg-amber-50 disabled:opacity-50"
                  >
                    <Star size={18} className={t.is_favorite ? "fill-amber-400 text-amber-400" : "text-slate-300"} />
                  </button>
                </div>

                <ul className="mt-3 space-y-1.5 text-sm">
                  {t.items.map((i) => (
                    <li key={i.id} className="flex flex-wrap gap-x-1.5">
                      <span className="font-medium text-slate-800">{i.medication_name}</span>
                      <span className="text-slate-500">
                        {i.dose_text} · {i.frequency_label} · {i.duration_text}
                      </span>
                    </li>
                  ))}
                </ul>
                {t.notes && <p className="mt-2 text-xs text-slate-500">{t.notes}</p>}

                <div className="mt-auto flex items-center gap-1 border-t border-slate-100 pt-3 text-sm">
                  {confirmDelete === t.id ? (
                    <>
                      <span className="mr-auto text-slate-600">Delete this template?</span>
                      <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-md px-2.5 py-1 text-slate-600 hover:bg-slate-100">
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(t)}
                        disabled={busyId === t.id}
                        className="rounded-md bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        Delete
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => setEditing(t)} className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-teal-700 hover:bg-teal-50">
                        <Pencil size={14} /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicate(t)}
                        disabled={busyId === t.id}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <Copy size={14} /> Duplicate
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(t.id)}
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-500 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      {editing && (
        <PrescriptionTemplateEditor
          template={editing.id ? editing : null}
          conditionSuggestions={conditions}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            upsert(saved);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

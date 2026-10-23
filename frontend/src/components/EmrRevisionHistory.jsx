import { useEffect, useState } from "react";
import { History, Loader2, X } from "lucide-react";

import { listEmrRevisions } from "../api/emrHandler";

const KIND_STYLES = {
  created: "bg-slate-100 text-slate-600",
  edited: "bg-slate-100 text-slate-600",
  signed: "bg-green-100 text-green-700",
  amended: "bg-amber-100 text-amber-800",
  voided: "bg-red-50 text-red-600",
};

function formatWhen(iso) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

// Every kept version of one EMR, newest first: what kind of change it was,
// who made it and when, the reason (amendments and voids), and each field's
// before → after. Patients only get versions from signing on (the API
// filters), so the same window works on both sides.
export default function EmrRevisionHistory({ emrId, onClose }) {
  const [revisions, setRevisions] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    listEmrRevisions(emrId)
      .then((rows) => active && setRevisions(rows))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [emrId]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-emr-history-title"
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-green-100 text-green-700">
              <History size={18} />
            </span>
            <div>
              <h2 id="t2d-emr-history-title" className="text-base font-bold text-gray-800">Version history</h2>
              <p className="text-xs text-gray-500">Every saved version of this record and what changed</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100">
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : !revisions ? (
            <p className="flex items-center gap-2 text-sm text-gray-500">
              <Loader2 size={14} className="animate-spin" /> Loading versions…
            </p>
          ) : !revisions.length ? (
            <p className="text-sm text-gray-500">No versions yet.</p>
          ) : (
            <ol className="space-y-3">
              {revisions.map((r) => (
                <li key={r.id} className="rounded-xl border border-gray-100 p-3.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-gray-800">v{r.version}</span>
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${KIND_STYLES[r.kind] || KIND_STYLES.edited}`}>
                      {r.kind_label}
                    </span>
                    <span className="text-gray-500">
                      {formatWhen(r.created_at)}
                      {r.changed_by_name ? ` · ${r.changed_by_name}` : ""}
                    </span>
                  </div>
                  {r.reason && <p className="mt-1.5 text-xs italic text-gray-600">“{r.reason}”</p>}
                  {r.changes.length > 0 && (
                    <ul className="mt-2.5 space-y-2">
                      {r.changes.map((c, i) => (
                        <li key={`${c.field}-${i}`} className="text-xs">
                          <p className="font-semibold text-gray-700">{c.label}</p>
                          <div className="mt-0.5 grid gap-1 sm:grid-cols-2">
                            <p className="line-clamp-4 whitespace-pre-line rounded-md bg-red-50/70 px-2 py-1 text-red-800">
                              {c.before ? c.before : <span className="italic text-red-400">empty</span>}
                            </p>
                            <p className="line-clamp-4 whitespace-pre-line rounded-md bg-green-50 px-2 py-1 text-green-800">
                              {c.after ? c.after : <span className="italic text-green-500">empty</span>}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

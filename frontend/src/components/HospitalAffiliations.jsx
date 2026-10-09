import { useId, useState } from "react";
import { ChevronDown, Hospital, MapPin } from "lucide-react";

// How the hospitals a doctor practices at are shown to patients. Both
// components take the list from utils/affiliations.js `getAffiliations`
// ([{ id, name, location, role, isPrimary }], primary first).

const placeLine = (a) => [a.name, a.location].filter(Boolean).join(" · ");

// One-line summary for tight spots (a doctor card in the search results):
// the primary hospital, plus a "+2 more" toggle that lists the rest in place.
// `fallback` is what to show for a doctor who has listed no hospital — their
// region, usually.
export function AffiliationSummary({ affiliations, fallback }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const [primary, ...others] = affiliations;

  if (!primary) {
    return (
      <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
        <MapPin size={14} className="shrink-0 text-gray-400" />
        {fallback || "Location not provided"}
      </p>
    );
  }

  return (
    <div className="mt-1 text-xs text-gray-500">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <MapPin size={14} className="shrink-0 text-gray-400" />
          <span className="min-w-0">{placeLine(primary)}</span>
        </span>
        {others.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={listId}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-600 transition hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
          >
            +{others.length} more
            <ChevronDown size={12} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>
      {open && (
        <ul id={listId} className="ml-[7px] mt-1.5 space-y-1 border-l border-gray-200 pl-3.5">
          {others.map((a) => (
            <li key={a.id}>{placeLine(a)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The full list, for places with room (the doctor's information page, the
// doctor's own profile). The primary hospital is first and labelled.
export function AffiliationList({ affiliations, mutedColor = "#64748b" }) {
  return (
    <ul className="space-y-2.5">
      {affiliations.map((a) => (
        <li key={a.id} className="flex items-start gap-2.5">
          <Hospital size={15} className="mt-0.5 shrink-0" style={{ color: mutedColor }} />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium">
              <span className="min-w-0">{a.name}</span>
              {a.isPrimary && affiliations.length > 1 && (
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-700">Primary</span>
              )}
            </p>
            {(a.location || a.role) && (
              <p className="text-xs leading-relaxed" style={{ color: mutedColor }}>
                {[a.location, a.role].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Circle, Eye, ChevronRight } from "lucide-react";
import { getMyListingStatus, LISTING_STATUS_KEY } from "../api/doctorProfileHandler";

// "Can patients find me?" for the doctor's dashboard. When something is
// missing it lists every requirement, ticked or not, with a link to fix each
// one — so a doctor who has set their schedule and fee but not, say, a payout
// method knows exactly why they're not in the doctor list. When everything is
// in place it's a single quiet line.
export default function ListingStatusCard() {
  const { data } = useQuery({ queryKey: LISTING_STATUS_KEY, queryFn: getMyListingStatus });
  if (!data) return null;

  if (data.listed) {
    return (
      <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800">
        <Eye size={16} className="shrink-0" />
        <span>
          <span className="font-semibold">You're visible to patients.</span> They can find and book you in the doctor list.
        </span>
      </div>
    );
  }

  return (
    <section className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5" aria-label="Visibility to patients">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <AlertTriangle size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-800 sm:text-base">Patients can't find you yet</h2>
          <p className="text-xs text-slate-600 sm:text-sm">
            You'll appear in the doctor list as soon as everything below is ticked.
          </p>
        </div>
      </div>

      <ul className="mt-3 divide-y divide-amber-100 overflow-hidden rounded-xl border border-amber-100 bg-white">
        {data.steps.map((s) => (
          <li key={s.key} className="flex items-start gap-3 px-3.5 py-2.5">
            {s.done ? (
              <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-green-600" />
            ) : (
              <Circle size={17} className="mt-0.5 shrink-0 text-amber-500" />
            )}
            <div className="min-w-0 flex-1">
              <p className={`text-sm ${s.done ? "text-slate-500" : "font-semibold text-slate-800"}`}>{s.label}</p>
              {!s.done && <p className="text-xs text-slate-500">{s.hint}</p>}
            </div>
            {!s.done && (
              <Link
                to={s.link}
                className="inline-flex shrink-0 items-center gap-0.5 self-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:border-teal-600 hover:bg-teal-600 hover:text-white"
              >
                Fix
                <ChevronRight size={13} />
              </Link>
            )}
          </li>
        ))}
        {data.blockers.map((b) => (
          <li key={b.key} className="flex items-start gap-3 px-3.5 py-2.5">
            <AlertTriangle size={17} className="mt-0.5 shrink-0 text-red-600" />
            <p className="text-sm font-semibold text-red-700">{b.label}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

import { Check } from "lucide-react";

import { ROS_SYSTEMS } from "../constants/reviewOfSystems";

// Review of Systems as a checklist: per organ system, tick the symptoms the
// patient reports, or mark the system Normal (asked, nothing found). The two
// are exclusive — ticking a symptom clears Normal and vice versa. Systems left
// untouched count as not reviewed. `value` is { positive, normal } (see
// constants/reviewOfSystems.js).
export default function ReviewOfSystemsChecklist({ value, onChange, disabled = false }) {
  const positive = value.positive || {};
  const normal = new Set(value.normal || []);

  const withFindings = ROS_SYSTEMS.filter((s) => positive[s.key]?.length).length;
  const normalCount = ROS_SYSTEMS.filter((s) => !positive[s.key]?.length && normal.has(s.key)).length;
  const notReviewed = ROS_SYSTEMS.length - withFindings - normalCount;

  const toggleSymptom = (system, code) => {
    const current = positive[system] || [];
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    const nextPositive = { ...positive };
    if (next.length) nextPositive[system] = next;
    else delete nextPositive[system];
    onChange({ positive: nextPositive, normal: [...normal].filter((k) => k !== system) });
  };

  const toggleNormal = (system) => {
    const nextPositive = { ...positive };
    delete nextPositive[system];
    const nextNormal = normal.has(system) ? [...normal].filter((k) => k !== system) : [...normal, system];
    onChange({ positive: nextPositive, normal: nextNormal });
  };

  // The usual closing line of a ROS: everything not otherwise noted is normal.
  const markRestNormal = () => {
    const rest = ROS_SYSTEMS.filter((s) => !positive[s.key]?.length).map((s) => s.key);
    onChange({ positive, normal: rest });
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: "#5c6166" }}>
          <span className="font-semibold text-amber-700">{withFindings} with findings</span>
          {" · "}
          <span className="font-semibold text-green-700">{normalCount} normal</span>
          {" · "}
          {notReviewed} not reviewed
        </p>
        {!disabled && (
          <div className="flex gap-3 text-xs font-semibold">
            <button type="button" onClick={markRestNormal} disabled={notReviewed === 0} className="text-green-700 disabled:opacity-40">
              Mark the rest normal
            </button>
            <button
              type="button"
              onClick={() => onChange({ positive: {}, normal: [] })}
              disabled={withFindings + normalCount === 0}
              className="text-slate-500 disabled:opacity-40"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* One system per row on phones, tablets and small laptops, two side by
          side from xl (narrower and long words like "Palpitations" split);
          inside each, symptoms sit in a three-column grid. */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {ROS_SYSTEMS.map((system) => {
          const picked = positive[system.key] || [];
          const isNormal = !picked.length && normal.has(system.key);
          const tone = picked.length ? "border-amber-200 bg-amber-50/40" : isNormal ? "border-green-200 bg-green-50/40" : "border-slate-100 bg-slate-50/60";
          return (
            <div key={system.key} role="group" aria-label={system.label} className={`min-w-0 rounded-xl border p-3 transition-colors ${tone}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">{system.label}</p>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isNormal}
                  aria-label={`${system.label} normal`}
                  onClick={() => toggleNormal(system.key)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-semibold transition ${
                    isNormal ? "border-green-600 bg-green-100 text-green-700" : "border-slate-200 bg-white text-slate-500 hover:border-green-400"
                  }`}
                >
                  {isNormal && <Check size={11} strokeWidth={3} />}
                  Normal
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {system.symptoms.map(([code, label]) => {
                  // On phones the checkbox sits above its label so the text
                  // gets the cell's full width; beside it from sm up.
                  const checked = picked.includes(code);
                  return (
                    <label
                      key={code}
                      className={`flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-lg border px-1.5 py-1.5 text-[0.6875rem] leading-snug transition sm:flex-row sm:gap-1.5 sm:px-2 sm:text-xs ${
                        checked ? "border-amber-400 bg-amber-100 font-medium text-amber-900" : "border-slate-200 bg-white text-slate-600 hover:border-amber-300"
                      } ${disabled ? "cursor-default" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSymptom(system.key, code)}
                        className="h-3.5 w-3.5 shrink-0 accent-amber-600 sm:mt-px"
                      />
                      <span className="min-w-0 break-words">{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

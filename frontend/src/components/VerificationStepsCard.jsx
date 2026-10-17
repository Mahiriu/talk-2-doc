import { CheckCircle2, Circle } from "lucide-react";

const TEAL = "#14b8a6";
const CARD_BORDER = "#eef0f2";
const TEXT_DARK = "#1f2731";
const TEXT_MUTE = "#5c6166";
const GREEN = "#16a34a";

// Reusable "N of total complete" checklist for the doctor's self-service
// verification flow. Pure presentational — DoctorProfile.jsx renders this
// inline, VerificationStepsModal.jsx wraps it for the dashboard's popup.
export default function VerificationStepsCard({ steps, completedCount, total }) {
  const pct = total ? Math.round((completedCount / total) * 100) : 0;

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${CARD_BORDER}` }}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold" style={{ color: TEXT_DARK }}>
          Verification Steps
        </h3>
        <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: "#ccfbf1", color: TEAL }}>
          {completedCount} of {total} complete
        </span>
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full" style={{ background: "#f1f5f9" }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: TEAL }}
        />
      </div>

      <ul className="mt-4 space-y-2.5">
        {steps.map((step) => (
          <li key={step.key} className="flex items-center gap-2.5 text-sm">
            {step.complete ? (
              <CheckCircle2 size={18} className="shrink-0" style={{ color: GREEN }} />
            ) : (
              <Circle size={18} className="shrink-0" style={{ color: "#cbd5e1" }} />
            )}
            <span style={{ color: step.complete ? TEXT_DARK : TEXT_MUTE }}>{step.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

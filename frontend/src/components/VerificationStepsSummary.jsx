import { useState } from "react";
import { ChevronRight, ShieldCheck } from "lucide-react";
import VerificationStepsModal from "./VerificationStepsModal";

const TEAL = "#14b8a6";
const CARD_BORDER = "#eef0f2";
const TEXT_DARK = "#1f2731";
const TEXT_MUTE = "#5c6166";

// Small, responsive "Verification Steps: N of total complete" widget for the
// doctor dashboard. Clicking it opens the same checklist shown on the
// doctor's profile, inside VerificationStepsModal. Renders nothing once every
// step is complete — there's nothing left for the doctor to act on.
export default function VerificationStepsSummary({ steps, completedCount, total }) {
  const [open, setOpen] = useState(false);

  if (!steps || completedCount === total) return null;

  const pct = total ? Math.round((completedCount / total) * 100) : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-6 flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm transition hover:bg-slate-50 sm:p-5"
        style={{ border: `1px solid ${CARD_BORDER}` }}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: "#ccfbf1", color: TEAL }}>
          <ShieldCheck size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold" style={{ color: TEXT_DARK }}>
            Verification Steps: {completedCount} out of {total} complete
          </span>
          <span className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full" style={{ background: "#f1f5f9" }}>
            <span className="block h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: TEAL }} />
          </span>
          <span className="mt-1 block text-xs" style={{ color: TEXT_MUTE }}>
            Tap to see what's left
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0" style={{ color: TEXT_MUTE }} />
      </button>

      <VerificationStepsModal
        open={open}
        steps={steps}
        completedCount={completedCount}
        total={total}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

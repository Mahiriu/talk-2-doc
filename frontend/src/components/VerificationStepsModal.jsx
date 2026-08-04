import { X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import VerificationStepsCard from "./VerificationStepsCard";

const TEAL = "#14b8a6";
const TEXT_DARK = "#1f2731";

// Same overlay shell as EditProfileModal/StatusModal — used by the dashboard's
// compact VerificationStepsSummary to show the full checklist on click.
export default function VerificationStepsModal({ open, steps, completedCount, total, onClose }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold" style={{ color: TEXT_DARK }}>
            Verification Progress
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>

        <VerificationStepsCard steps={steps} completedCount={completedCount} total={total} />

        <VerificationStepsModalFooter onClose={onClose} />
      </div>
    </div>
  );
}

function VerificationStepsModalFooter({ onClose }) {
  const navigate = useNavigate();
  return (
    <div className="mt-5 flex justify-end gap-3">
      <button
        type="button"
        onClick={onClose}
        className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
      >
        Close
      </button>
      <button
        type="button"
        onClick={() => navigate("/doctor-profile")}
        className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90"
        style={{ background: TEAL }}
      >
        Go to Profile
      </button>
    </div>
  );
}

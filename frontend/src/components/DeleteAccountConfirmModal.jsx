import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

export default function DeleteAccountConfirmModal({
  open,
  onClose,
  onConfirm,
  role = "patient",
  initialReason = "",
  submitting = false,
}) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [reason, setReason] = useState(initialReason);
  const [error, setError] = useState("");
  const [understood, setUnderstood] = useState(false);

  // Sync state when modal transitions from closed to open
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setReason(initialReason);
      setError("");
      setUnderstood(false);
    }
  }

  if (!open) return null;

  const isDoctor = role === "doctor";

  const handleConfirm = (e) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError("Please provide a reason for deleting your account.");
      return;
    }
    if (!understood) {
      setError("Please acknowledge the account restrictions to proceed.");
      return;
    }
    setError("");
    onConfirm(reason.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto backdrop-blur-xs">
      <div className="relative w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150 my-auto">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-gray-900">
              Confirm Account Deletion
            </h3>
            <p className="text-xs text-gray-500">
              30-day grace period before permanent deletion
            </p>
          </div>
        </div>

        {/* Simplified restrictions notice */}
        <div className="mt-3.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
          <p className="font-semibold text-amber-950 mb-1.5">
            During the 30-day scheduled deletion period:
          </p>
          <ul className="list-disc pl-4 space-y-1 text-amber-900/90 leading-relaxed">
            {isDoctor ? (
              <>
                <li>Your profile will be hidden from patients and directories.</li>
                <li>You cannot accept new appointment requests.</li>
                <li>You can cancel this deletion anytime in Settings.</li>
              </>
            ) : (
              <>
                <li>You cannot book appointments with doctors.</li>
                <li>Existing confirmed appointments remain active.</li>
                <li>You can cancel this deletion anytime in Settings.</li>
              </>
            )}
          </ul>
        </div>

        {/* Form */}
        <form onSubmit={handleConfirm} className="mt-3.5 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Reason for deletion <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError("");
              }}
              placeholder="Why do you want to delete your account?..."
              className="w-full rounded-xl border border-gray-200 bg-gray-50/60 p-2.5 text-xs text-gray-900 outline-none transition focus:border-red-400 focus:bg-white focus:ring-1 focus:ring-red-100 resize-none"
            />
          </div>

          <label className="flex items-start gap-2 text-xs text-gray-600 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => {
                setUnderstood(e.target.checked);
                if (error) setError("");
              }}
              className="mt-0.5 h-3.5 w-3.5 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
            />
            <span>
              I understand that {isDoctor ? "I will be hidden from patients and cannot accept appointments" : "I cannot book appointments with doctors"} during this period.
            </span>
          </label>

          {error && (
            <p className="text-xs font-medium text-red-600">{error}</p>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="w-full sm:w-auto rounded-lg border border-gray-300 px-4 py-2 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-50 transition active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              Keep My Account
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Scheduling...
                </>
              ) : (
                "Confirm Account Deletion"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { AlertTriangle } from "lucide-react";
import { useNavigate } from "react-router-dom";

export default function DeletionBlockedModal({ open, onClose, scheduledDate }) {
  const navigate = useNavigate();
  if (!open) return null;

  const formattedDate = scheduledDate
    ? new Date(scheduledDate).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-sm sm:max-w-md rounded-2xl bg-white p-6 sm:p-7 text-center shadow-xl animate-in fade-in zoom-in-95 duration-150">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-8 ring-amber-50/50">
          <AlertTriangle size={28} />
        </div>
        <h2 className="text-lg font-bold text-gray-900">Account Deletion Scheduled</h2>
        <p className="mt-2 text-sm text-gray-600 leading-relaxed">
          You currently have an active request to delete your account. While account deletion is scheduled, booking consultations with doctors is temporarily restricted.
        </p>
        {formattedDate && (
          <div className="mt-3 rounded-lg bg-amber-50/70 border border-amber-200/60 px-3 py-2 text-xs text-amber-800">
            Scheduled Deletion Date: <span className="font-semibold">{formattedDate}</span>
          </div>
        )}
        <p className="mt-3 text-xs text-gray-500 leading-normal">
          To book an appointment, please cancel your account deletion choice in your account settings. Once cancelled (or if rejected by administrators), your booking access is immediately restored.
        </p>

        <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2.5 sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition active:scale-95"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate("/settings?section=deletion");
            }}
            className="w-full sm:w-auto rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700 active:scale-95 shadow-sm"
          >
            Cancel Request in Settings
          </button>
        </div>
      </div>
    </div>
  );
}

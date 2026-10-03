import { useState, useEffect } from "react";
import { AlertTriangle, ShieldAlert, Loader2, Ban, EyeOff, CalendarX, CheckCircle2 } from "lucide-react";

export default function DeleteAccountConfirmModal({
  open,
  onClose,
  onConfirm,
  role = "patient",
  initialReason = "",
  submitting = false,
}) {
  const [reason, setReason] = useState(initialReason);
  const [error, setError] = useState("");
  const [understood, setUnderstood] = useState(false);

  useEffect(() => {
    if (open) {
      setReason(initialReason);
      setError("");
      setUnderstood(false);
    }
  }, [open, initialReason]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 overflow-y-auto backdrop-blur-xs">
      <div className="relative w-full max-w-lg rounded-2xl bg-white p-5 sm:p-7 shadow-2xl animate-in fade-in zoom-in-95 duration-150 my-auto">
        <div className="flex items-start gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600 ring-8 ring-red-50/50">
            <ShieldAlert size={26} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold text-gray-900">
              Confirm Account Deletion
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              30-day statutory grace period under RA 10173 (Data Privacy Act of 2012)
            </p>
          </div>
        </div>

        {/* Warning / Restricted actions box */}
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-amber-900 mb-2">
            <AlertTriangle size={15} className="shrink-0 text-amber-600" />
            <span>Actions you cannot perform while scheduled for deletion:</span>
          </div>

          {isDoctor ? (
            <ul className="space-y-2 text-amber-900/90 leading-relaxed">
              <li className="flex items-start gap-2">
                <Ban size={15} className="mt-0.5 shrink-0 text-red-600" />
                <span>
                  <strong>Cannot accept appointments:</strong> You will not be able to accept or confirm any appointment requests from patients.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <EyeOff size={15} className="mt-0.5 shrink-0 text-red-600" />
                <span>
                  <strong>Hidden from patients:</strong> Your profile will not be visible on the patient's side (hidden from doctor directories, search results, and patient overview).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-teal-600" />
                <span>
                  <strong>Reversible anytime:</strong> You can cancel your deletion request anytime during the 30-day grace period in Settings to immediately restore your visibility and ability to accept appointments.
                </span>
              </li>
            </ul>
          ) : (
            <ul className="space-y-2 text-amber-900/90 leading-relaxed">
              <li className="flex items-start gap-2">
                <CalendarX size={15} className="mt-0.5 shrink-0 text-red-600" />
                <span>
                  <strong>Cannot book appointments:</strong> You will not be able to book consultations with any doctors across the platform.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-teal-600" />
                <span>
                  <strong>Reversible anytime:</strong> You can cancel your deletion request anytime during the 30-day grace period in Settings, or if rejected by administrators, to immediately restore your booking access.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-teal-600" />
                <span>
                  <strong>Existing appointments:</strong> Any consultations you have already confirmed can still be attended or managed normally.
                </span>
              </li>
            </ul>
          )}
        </div>

        <form onSubmit={handleConfirm} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Reason for deletion <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError("");
              }}
              placeholder="Please explain why you want to delete your account..."
              className="w-full rounded-xl border border-gray-200 bg-gray-50/50 p-3 text-xs text-gray-900 outline-none transition focus:border-red-400 focus:bg-white focus:ring-2 focus:ring-red-100"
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
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
            />
            <span>
              I understand that {isDoctor ? "I will be hidden from patients and cannot accept appointments" : "I will not be able to book any doctors"} while my account is scheduled for deletion.
            </span>
          </label>

          {error && (
            <p className="text-xs font-medium text-red-600">{error}</p>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-2.5 sm:justify-end pt-2">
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
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Scheduling Deletion...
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

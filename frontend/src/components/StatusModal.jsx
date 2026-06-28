import { Loader2, CheckCircle2, XCircle } from "lucide-react";

// Shared "what's happening / what just happened" modal used across the app's
// async actions (logging in, registering, booking, sending a message, …).
// `accent` lets each page tint the icon/button to match its own palette
// while keeping one consistent modal shape, size, and behavior everywhere.
export default function StatusModal({ open, status = "loading", title, message, accent = "#14b8a6", onClose }) {
  if (!open) return null;

  const isLoading = status === "loading";
  const isError = status === "error";
  const Icon = isLoading ? Loader2 : isError ? XCircle : CheckCircle2;
  const iconColor = isError ? "#dc2626" : accent;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-xs sm:max-w-sm rounded-2xl bg-white p-6 sm:p-8 text-center shadow-xl">
        <Icon size={40} className={`mx-auto mb-4 ${isLoading ? "animate-spin" : ""}`} style={{ color: iconColor }} />
        <h2 className="text-base sm:text-lg font-bold text-gray-900">{title}</h2>
        {message && <p className="mt-1.5 text-sm text-gray-500">{message}</p>}
        {!isLoading && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="mt-6 rounded-lg px-6 py-2 text-sm font-semibold text-white transition active:brightness-90"
            style={{ backgroundColor: iconColor }}
          >
            OK
          </button>
        )}
      </div>
    </div>
  );
}

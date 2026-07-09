import { Clock } from "lucide-react";

// Shown when a "Join Call" / "Start Meeting" action is clicked but the call
// isn't actually joinable yet (too early, too late, or the other party
// hasn't started it) — tells the user why instead of the button doing nothing.
export default function JoinCallModal({ open, title, message, onClose }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl sm:p-8">
        <span
          className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full"
          style={{ background: "#fef9c3" }}
        >
          <Clock size={24} style={{ color: "#a16207" }} />
        </span>
        <h2 className="text-base font-bold text-gray-900 sm:text-lg">{title}</h2>
        {message && <p className="mt-1.5 text-sm text-gray-500">{message}</p>}
        <button
          type="button"
          onClick={onClose}
          className="mt-6 rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition active:brightness-90"
          style={{ backgroundColor: "#14b8a6" }}
        >
          Got it
        </button>
      </div>
    </div>
  );
}

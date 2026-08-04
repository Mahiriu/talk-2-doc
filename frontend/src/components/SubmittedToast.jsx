import { useEffect } from "react";

const GREEN = "#16a34a";
const TEXT_DARK = "#1f2731";
const TEXT_MUTE = "#5c6166";

const AUTO_DISMISS_MS = 4500;

// Self-dismissing toast with a dependency-free animated checkmark (SVG stroke
// draw via CSS, same "no external lib" approach as PhotoCropModal). Shown
// once a doctor finishes all 4 verification steps (DoctorProfile.jsx).
export default function SubmittedToast({ show, onDone }) {
  useEffect(() => {
    if (!show) return;
    const timer = setTimeout(onDone, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [show, onDone]);

  if (!show) return null;

  return (
    <div className="fixed inset-x-0 top-4 z-[200] flex justify-center px-4">
      <style>{`
        @keyframes t2dToastIn {
          from { opacity: 0; transform: translateY(-12px); }
          to { opacity: 1; transform: none; }
        }
        @keyframes t2dCheckCircle {
          to { stroke-dashoffset: 0; }
        }
        @keyframes t2dCheckMark {
          to { stroke-dashoffset: 0; }
        }
        .t2d-toast { animation: t2dToastIn .35s cubic-bezier(.22,.61,.36,1) both; }
        .t2d-check-circle {
          stroke-dasharray: 76;
          stroke-dashoffset: 76;
          animation: t2dCheckCircle .5s ease-out forwards;
        }
        .t2d-check-mark {
          stroke-dasharray: 24;
          stroke-dashoffset: 24;
          animation: t2dCheckMark .3s .45s ease-out forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .t2d-toast, .t2d-check-circle, .t2d-check-mark { animation: none; stroke-dashoffset: 0; }
        }
      `}</style>

      <button
        type="button"
        onClick={onDone}
        className="t2d-toast flex max-w-sm items-center gap-3 rounded-2xl bg-white px-5 py-4 text-left shadow-xl ring-1 ring-black/5"
      >
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" className="shrink-0">
          <circle
            className="t2d-check-circle"
            cx="16" cy="16" r="12"
            stroke={GREEN} strokeWidth="2.5"
          />
          <path
            className="t2d-check-mark"
            d="M10.5 16.5l3.5 3.5 7-7"
            stroke={GREEN} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          />
        </svg>
        <span className="min-w-0">
          <span className="block text-sm font-bold" style={{ color: TEXT_DARK }}>
            Requirements Submitted!
          </span>
          <span className="block text-xs" style={{ color: TEXT_MUTE }}>
            You are now pending for verification.
          </span>
        </span>
      </button>
    </div>
  );
}

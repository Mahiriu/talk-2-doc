import { useCallback, useEffect, useRef, useState } from "react";

const TEAL = "#0E8C7D";
const SHOW_MS = 3200; // how long it stays up on its own
const FADE_MS = 250; // matches .t2d-fade-out in index.css

// Short confirmation after a license scan fills in Step 2: fades in, draws a
// checkmark, and fades out by itself. "Got it", Esc, or a click outside
// closes it sooner. Anything the doctor should double-check stays on the
// page below it (ScanStatus in DoctorRegister), not in here.
export default function ScanFilledModal({ open, onClose }) {
  const [leaving, setLeaving] = useState(false);
  const buttonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Starts the fade-out; the parent is told once it has finished.
  const close = useCallback(() => setLeaving(true), []);

  useEffect(() => {
    if (!open) return undefined;
    buttonRef.current?.focus();
    const auto = setTimeout(close, SHOW_MS);
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(auto);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // A timer rather than animationend, so it still closes when reduced
  // motion turns the fade off.
  useEffect(() => {
    if (!leaving) return undefined;
    const done = setTimeout(() => {
      setLeaving(false);
      onCloseRef.current();
    }, FADE_MS);
    return () => clearTimeout(done);
  }, [leaving]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 ${leaving ? "t2d-fade-out" : "t2d-fade-in"}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-filled-title"
        aria-describedby="scan-filled-text"
        className="w-full max-w-xs rounded-2xl bg-white p-6 text-center shadow-xl animate-modal-in sm:max-w-sm sm:p-8"
      >
        <svg className="t2d-check mx-auto mb-4 h-16 w-16" viewBox="0 0 52 52" aria-hidden="true">
          <circle className="t2d-check-circle" cx="26" cy="26" r="24" fill="none" stroke={TEAL} strokeWidth="3" />
          <path
            className="t2d-check-mark"
            fill="none"
            stroke={TEAL}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 27l7 7 15-16"
          />
        </svg>
        <h2 id="scan-filled-title" className="text-base font-bold text-gray-900 sm:text-lg">
          Details filled in
        </h2>
        <p id="scan-filled-text" className="mt-1.5 text-sm text-gray-500">
          We read your PRC ID and filled in your license details. Please check them and correct any mistakes.
        </p>
        <button
          ref={buttonRef}
          type="button"
          onClick={() => close()}
          className="mt-6 rounded-lg px-6 py-2 text-sm font-semibold text-white transition hover:cursor-pointer active:brightness-90"
          style={{ backgroundColor: TEAL }}
        >
          Got it
        </button>
      </div>
    </div>
  );
}

// Where a booking stands for the patient: requested, accepted by the doctor,
// paid, then the consultation. One track shared by the booking confirmation,
// the room before payment and the payment modal, so the same four steps read
// the same way everywhere. Which step a booking is on: bookingStep() in
// utils/paymentDue.js.
const BOOKING_STEPS = ["Request", "Accept", "Pay", "Consult"];

// The small uppercase heading used across the app (a teal tick, then the label).
export function Eyebrow({ children, className = "" }) {
  return (
    <p className={`flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-slate-500 ${className}`}>
      <span className="h-3 w-0.5 rounded-full bg-teal-500" aria-hidden="true" />
      {children}
    </p>
  );
}

export default function BookingProgress({ current, className = "" }) {
  return (
    <ol
      className={`grid grid-cols-4 gap-1.5 ${className}`}
      aria-label={`Step ${current + 1} of ${BOOKING_STEPS.length}: ${BOOKING_STEPS[current]}`}
    >
      {BOOKING_STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="min-w-0" aria-current={active ? "step" : undefined}>
            <span
              className={`block h-1 ${
                done ? "bg-teal-600" : active ? "t2d-step-scan bg-teal-100 text-teal-600" : "bg-slate-200"
              }`}
            />
            <span
              className={`mt-1.5 block truncate text-[0.625rem] font-semibold uppercase tracking-[0.12em] tabular-nums ${
                active ? "text-teal-700" : done ? "text-slate-600" : "text-slate-400"
              }`}
            >
              {String(i + 1).padStart(2, "0")} {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

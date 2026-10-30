import { formatWait } from "../hooks/useQueue";

// Building blocks shared by the queue pages (DoctorQueue, the doctor
// listing and info page) so they read as one system: the same labels and
// readouts. Tailwind classes only (no
// inline colors), so dark mode restyles them like the rest of the app.

// A small uppercase label with a teal tick — a sign over each section.
export function Eyebrow({ children, className = "" }) {
  return (
    <p className={`flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-slate-500 ${className}`}>
      <span className="h-3 w-0.5 shrink-0 rounded-full bg-teal-500" aria-hidden="true" />
      {children}
    </p>
  );
}

// One figure with its label: "Estimated wait / 25 min". `animateKey`
// replays the settle animation whenever the value changes.
export function Readout({ label, value, unit, Icon, emphasis = false, animateKey, className = "" }) {
  return (
    <div className={`min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-3 ${className}`}>
      <p className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-slate-500">
        {Icon && <Icon size={12} aria-hidden="true" />}
        {label}
      </p>
      <p className={`mt-1 truncate font-semibold tabular-nums ${emphasis ? "text-2xl text-teal-700" : "text-lg text-slate-800"}`}>
        <span key={animateKey} className={animateKey !== undefined ? "t2d-number-settle" : undefined}>{value}</span>
        {unit && <span className="text-xs font-medium text-slate-500">{" "}{unit}</span>}
      </p>
    </div>
  );
}

// On a doctor's card and info page while their queue is open: Book Now then
// offers "As soon as possible" (their queue) as well as picking a time.
export function AvailableNowBadge({ waiting, estimatedWaitMinutes }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700"
      title={`Book Now to join the queue — about ${formatWait(estimatedWaitMinutes)}`}
    >
      <span className="t2d-live-dot h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" aria-hidden="true" />
      Available now · {waiting} waiting
    </span>
  );
}

import { Check } from "lucide-react";
import { formatWait, pad2 } from "../hooks/useQueue";

// Building blocks shared by the "Consult now" pages (ConsultNow,
// QueueStatus, DoctorQueue), so the three read as one system: the same
// labels, the same readouts, the same steps. Tailwind classes only (no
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

// Where the patient is: 01 Join → 02 Wait → 03 Your turn → 04 Consult.
const STEPS = ["Join", "Wait", "Your turn", "Consult"];

export function QueueSteps({ current }) {
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Consult now progress">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="min-w-0" aria-current={active ? "step" : undefined}>
            <span
              className={`block h-1 rounded-full ${done || active ? "bg-teal-500" : "bg-slate-200"} ${active ? "opacity-100" : done ? "opacity-60" : ""}`}
            />
            <span
              className={`mt-1.5 flex items-center gap-1 text-[0.6875rem] font-semibold uppercase tracking-[0.1em] ${
                active ? "text-teal-700" : done ? "text-slate-500" : "text-slate-400"
              }`}
            >
              {done ? <Check size={11} aria-hidden="true" /> : <span className="tabular-nums">{pad2(i + 1)}</span>}
              <span className="truncate">{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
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

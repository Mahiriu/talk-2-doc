import { formatWait } from "../hooks/useQueue";

// Shown on a doctor's card and info page. Tailwind classes only (no inline
// colors), so dark mode restyles it like the rest of the app.

// On a doctor's card and info page while they have slots left today: Book Now
// then offers "As soon as possible" (their queue) as well as picking a time.
export function AvailableNowBadge({ spotsLeft, estimatedWaitMinutes }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700"
      title={`Book Now to join the queue — about ${formatWait(estimatedWaitMinutes)}`}
    >
      <span className="t2d-live-dot h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" aria-hidden="true" />
      Available now · {spotsLeft} {spotsLeft === 1 ? "slot" : "slots"} left today
    </span>
  );
}

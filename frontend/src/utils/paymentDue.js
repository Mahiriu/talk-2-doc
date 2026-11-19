// A booking request is paid for after the doctor accepts it, by its
// payment_due_at (backend appointments/services.py, payment_deadline).

// Whether this appointment is an accepted request still waiting on payment.
export function isAwaitingPayment(a) {
  return a?.status === "awaiting_payment" && !a.is_paid;
}

// A booking request that hasn't been paid for: waiting on the doctor or on
// the patient's payment. Withdrawing one costs nothing.
export function isUnpaidRequest(a) {
  return Boolean(a) && !a.is_paid && !a.is_reschedule && ["pending_confirmation", "awaiting_payment"].includes(a.status);
}

// The step of components/BookingProgress a booking is waiting on: 1 while the
// doctor decides, 2 once it's accepted and waiting for payment, 3 once paid.
export function bookingStep(a) {
  if (a?.is_paid) return 3;
  return a?.status === "awaiting_payment" ? 2 : 1;
}

export function isPaymentOverdue(iso, now = Date.now()) {
  const due = iso ? new Date(iso) : null;
  return Boolean(due) && !Number.isNaN(due.getTime()) && due.getTime() <= now;
}

// The deadline as a readout: { time: "6:49 PM", day: "today" | "tomorrow" | "Nov 21" }.
export function payByParts(iso) {
  const due = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const day =
    due.toDateString() === today.toDateString()
      ? "today"
      : due.toDateString() === tomorrow.toDateString()
      ? "tomorrow"
      : due.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return { time: due.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }), day };
}

// "5h 08m left" or "42m left".
export function timeLeftLabel(iso, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 60000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m left` : `${minutes}m left`;
}

// "3:00 PM today", "9:30 AM tomorrow" or "9:30 AM, Nov 21".
export function formatPayBy(iso) {
  const due = iso ? new Date(iso) : null;
  if (!due || Number.isNaN(due.getTime())) return "";
  const time = due.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (due.toDateString() === today.toDateString()) return `${time} today`;
  if (due.toDateString() === tomorrow.toDateString()) return `${time} tomorrow`;
  return `${time}, ${due.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

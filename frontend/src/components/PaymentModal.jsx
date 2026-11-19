import { useEffect, useState } from "react";
import { ArrowRight, Loader2, Lock, X } from "lucide-react";
import { getFeeQuote, startCheckout } from "../api/paymentHandler";
import { buildFeeLines, formatPesoAmount } from "../utils/feeLines";
import { isPaymentOverdue, payByParts, timeLeftLabel } from "../utils/paymentDue";
import BookingProgress, { Eyebrow } from "./BookingProgress";
import TestModeBanner from "./TestModeBanner";

function formatSlot(dateStr, timeStr) {
  if (!dateStr) return "";
  const day = new Date(`${dateStr}T${timeStr || "00:00"}`);
  if (Number.isNaN(day.getTime())) return dateStr;
  const date = day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return timeStr ? `${date} · ${day.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : date;
}

// Opened in the room of a booking the doctor accepted (awaiting_payment): what
// the patient is paying for and by when, then off to the checkout page to pay.
// Nothing is charged here.
export default function PaymentModal({ appointment, doctorName, cancelWindowHours = 24, onClose }) {
  const rateId = appointment?.consultation_rate_id;
  const [quote, setQuote] = useState(null);
  const [loadingQuote, setLoadingQuote] = useState(Boolean(rateId));
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState("");
  // The countdown moves on while the modal stays open.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!rateId) return undefined;
    let active = true;
    getFeeQuote(rateId)
      .then((data) => active && setQuote(data))
      // Without a quote the consultation fee alone is shown; the checkout
      // itself always charges the exact total.
      .catch(() => {})
      .finally(() => active && setLoadingQuote(false));
    return () => {
      active = false;
    };
  }, [rateId]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !redirecting && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, redirecting]);

  if (!appointment) return null;

  const overdue = isPaymentOverdue(appointment.payment_due_at, now);
  const due = appointment.payment_due_at ? payByParts(appointment.payment_due_at) : null;
  const lines = quote
    ? buildFeeLines(quote)
    : [{ key: "consultation", label: "Consultation Fee", amount: appointment.consultation_fee }];
  const total = quote ? quote.total_amount : appointment.consultation_fee;

  const handlePay = async () => {
    setRedirecting(true);
    setError("");
    try {
      const { checkout_url } = await startCheckout(appointment.id);
      window.location.href = checkout_url;
    } catch (err) {
      setError(err.message);
      setRedirecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <div className="animate-modal-in flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:max-w-md sm:rounded-2xl">
        <div className="overflow-y-auto px-6 pb-6 pt-6 sm:px-7">
          <div className="flex items-start justify-between gap-3">
            <Eyebrow>Payment · 03 / 04</Eyebrow>
            <button
              type="button"
              onClick={onClose}
              disabled={redirecting}
              aria-label="Close"
              className="-mr-1 -mt-1 rounded-md p-1 text-slate-400 transition hover:text-slate-700 disabled:opacity-40"
            >
              <X size={20} />
            </button>
          </div>

          <h2 id="payment-modal-title" className="mt-3 text-2xl font-bold leading-tight tracking-tight text-slate-900">
            Confirm your consultation
          </h2>
          <p className="mt-1 truncate text-sm tabular-nums text-slate-500">
            {doctorName ? `${doctorName} · ` : ""}
            {formatSlot(appointment.schedule_date, appointment.schedule_time)}
          </p>

          <BookingProgress current={2} className="mt-5" />

          {due && (
            <div className="mt-5 flex items-end justify-between gap-4 border-l-2 border-teal-500 pl-3">
              <div>
                <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-slate-500">Pay before</p>
                <p className={`text-2xl font-bold tabular-nums leading-none ${overdue ? "text-red-600" : "text-slate-900"}`}>
                  {due.time} <span className="text-sm font-medium text-slate-500">{due.day}</span>
                </p>
              </div>
              <p className={`flex items-center gap-1.5 pb-0.5 text-xs font-semibold tabular-nums ${overdue ? "text-red-600" : "text-teal-700"}`}>
                {!overdue && <span className="t2d-live-dot h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden="true" />}
                {overdue ? "Time to pay has passed" : timeLeftLabel(appointment.payment_due_at, now)}
              </p>
            </div>
          )}

          <TestModeBanner className="mt-5" />

          <dl className="mt-5 border-t-2 border-slate-900 text-sm">
            {loadingQuote ? (
              <div className="flex items-center gap-2 py-4 text-slate-500">
                <Loader2 size={15} className="animate-spin" /> Loading fees…
              </div>
            ) : (
              lines.map((line) => (
                <div
                  key={line.key}
                  className={`flex items-baseline justify-between gap-4 ${
                    line.sub ? "pb-2 pl-4 text-xs text-slate-400" : "border-b border-slate-200 py-2.5"
                  }`}
                >
                  <dt className={line.sub ? "" : "text-slate-600"}>{line.label}</dt>
                  <dd className="shrink-0 tabular-nums text-slate-900">{formatPesoAmount(line.amount)}</dd>
                </div>
              ))
            )}
            <div className="flex items-baseline justify-between gap-4 pt-3">
              <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Total</dt>
              <dd className="text-2xl font-bold tabular-nums text-slate-900">{formatPesoAmount(total)}</dd>
            </div>
          </dl>

          <div className="mt-5 space-y-1.5 text-xs leading-relaxed text-slate-500">
            <p>
              <span className="font-semibold text-slate-700">Refunds.</span> In full if you cancel within{" "}
              {cancelWindowHours} hours of paying, or if the doctor cancels, proposes a time you decline, or doesn&apos;t
              join. After that, only for an emergency, reviewed by our team.
            </p>
            <p>Missing a consultation your doctor attended isn&apos;t refunded, unless a review finds an emergency.</p>
          </div>

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <button
            type="button"
            onClick={onClose}
            disabled={redirecting}
            className="rounded-lg px-1 py-2 text-sm font-semibold text-slate-600 transition hover:text-slate-900 disabled:opacity-50"
          >
            Not now
          </button>
          {!overdue && (
            <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
              <button
                type="button"
                onClick={handlePay}
                disabled={redirecting || loadingQuote}
                autoFocus
                className="group inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {redirecting ? <Loader2 size={15} className="animate-spin" /> : null}
                {redirecting ? "Opening checkout…" : "Continue to payment"}
                {!redirecting && <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />}
              </button>
              <p className="flex items-center justify-center gap-1 text-[0.6875rem] text-slate-400 sm:justify-end">
                <Lock size={11} /> Secure checkout
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

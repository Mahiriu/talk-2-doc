import { useEffect, useState } from "react";
import { Clock, Loader2, Lock, X } from "lucide-react";
import { getFeeQuote, startCheckout } from "../api/paymentHandler";
import { buildFeeLines, formatPesoAmount } from "../utils/feeLines";
import { formatPayBy, isPaymentOverdue } from "../utils/paymentDue";
import TestModeBanner from "./TestModeBanner";

function formatSlot(dateStr, timeStr) {
  if (!dateStr) return "";
  const day = new Date(`${dateStr}T${timeStr || "00:00"}`);
  if (Number.isNaN(day.getTime())) return dateStr;
  const date = day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return timeStr ? `${date} · ${day.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : date;
}

// Opened from "Pay Now" on a booking the doctor accepted (awaiting_payment):
// what the patient is paying for and by when, then off to PayMongo's own
// checkout page to pay. Nothing is charged here.
export default function PaymentModal({ appointment, doctorName, cancelWindowHours = 24, onClose }) {
  const rateId = appointment?.consultation_rate_id;
  const [quote, setQuote] = useState(null);
  const [loadingQuote, setLoadingQuote] = useState(Boolean(rateId));
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState("");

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
    const onKey = (e) => e.key === "Escape" && !redirecting && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, redirecting]);

  if (!appointment) return null;

  const overdue = isPaymentOverdue(appointment.payment_due_at);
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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true" aria-labelledby="payment-modal-title">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="payment-modal-title" className="text-base font-bold text-gray-900 sm:text-lg">
              Pay to confirm
            </h2>
            <p className="mt-0.5 truncate text-sm text-gray-500">
              {doctorName ? `${doctorName} · ` : ""}
              {formatSlot(appointment.schedule_date, appointment.schedule_time)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={redirecting}
            aria-label="Close"
            className="shrink-0 text-slate-400 hover:text-slate-600 disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>

        {appointment.payment_due_at && (
          <p
            className={`mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
              overdue ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"
            }`}
          >
            <Clock size={14} className="shrink-0" />
            {overdue
              ? "The time to pay for this booking has passed."
              : `Pay by ${formatPayBy(appointment.payment_due_at)} to keep this time.`}
          </p>
        )}

        <TestModeBanner className="mt-4" />

        <div className="mt-4 rounded-lg border border-slate-200">
          {loadingQuote ? (
            <p className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-slate-500">
              <Loader2 size={16} className="animate-spin" /> Loading fees…
            </p>
          ) : (
            <>
              {lines.map((line, index) => (
                <div
                  key={line.key}
                  className={`flex items-center justify-between gap-3 ${
                    line.sub ? "pl-8 pr-4 pb-2.5 text-xs text-slate-500" : "px-4 py-2.5 text-sm text-slate-700"
                  } ${lines[index + 1]?.sub ? "" : "border-b border-slate-200"}`}
                >
                  <span className="min-w-0">{line.label}</span>
                  <span className="shrink-0 tabular-nums">{formatPesoAmount(line.amount)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between px-4 py-3 text-base font-bold text-gray-900">
                <span>Total</span>
                <span className="tabular-nums">{formatPesoAmount(total)}</span>
              </div>
            </>
          )}
        </div>

        <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-slate-500">
          <li>
            Full automatic refund if you cancel within {cancelWindowHours} hours of paying, or if the doctor cancels,
            proposes a new time you decline, or doesn&apos;t join. After that, only for an emergency, reviewed by our team.
          </li>
          <li>Not refunded if you miss a consultation your doctor attended, unless a review finds you had an emergency.</li>
        </ul>

        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
          <Lock size={12} className="shrink-0" />
          You&apos;ll finish paying on the secure checkout page.
        </p>

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={redirecting}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Not Now
          </button>
          {!overdue && (
            <button
              type="button"
              onClick={handlePay}
              disabled={redirecting || loadingQuote}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-500 px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {redirecting && <Loader2 size={14} className="animate-spin" />}
              {redirecting ? "Opening checkout…" : "Continue to Payment"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

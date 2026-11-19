import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import { formatPesoAmount } from "../utils/feeLines";
import BookingProgress from "./BookingProgress";

// Shown once a booking request is sent: who it's with and when, where it
// stands (the doctor accepts next), and that nothing has been paid yet. The
// way on is the room, where the patient pays once it's accepted.
export default function BookingConfirmedModal({ doctorName, when, amountDue, onGoToRoom, onViewAppointments }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onViewAppointments();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onViewAppointments]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-confirmed-title"
    >
      <div className="animate-modal-in w-full overflow-hidden rounded-t-2xl bg-white shadow-xl sm:max-w-md sm:rounded-2xl">
        <div className="px-6 pb-6 pt-7 sm:px-7">
          <p className="t2d-callout-band inline-block bg-teal-600 px-3 py-1 text-[0.6875rem] font-bold uppercase tracking-[0.18em] text-white">
            <span>Request sent</span>
          </p>

          <h2 id="booking-confirmed-title" className="mt-4 text-2xl font-bold leading-tight tracking-tight text-slate-900">
            Booked with {doctorName}
          </h2>
          <p className="mt-1 text-sm tabular-nums text-slate-500">{when}</p>

          <BookingProgress current={1} className="mt-6" />

          <dl className="mt-6 border-t border-slate-900/80 text-sm">
            <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 py-2.5">
              <dt className="text-slate-500">Charged now</dt>
              <dd className="font-semibold tabular-nums text-slate-900">{formatPesoAmount(0)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 py-2.5">
              <dt className="text-slate-500">Due once accepted</dt>
              <dd className="font-semibold tabular-nums text-slate-900">{formatPesoAmount(amountDue)}</dd>
            </div>
          </dl>

          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            {doctorName} has 24 hours to accept. We&apos;ll notify you, and you&apos;ll pay in the consultation room to
            confirm it.
          </p>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <button
            type="button"
            onClick={onViewAppointments}
            className="rounded-lg px-1 py-2 text-sm font-semibold text-slate-600 transition hover:text-slate-900"
          >
            View my appointments
          </button>
          <button
            type="button"
            onClick={onGoToRoom}
            autoFocus
            className="group inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 active:scale-[0.98]"
          >
            Go to Room
            <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

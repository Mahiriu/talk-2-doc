import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Clock, Loader2, Users } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import { formatWait, pad2 } from "../hooks/useQueue";
import { getDoctorQueueInfo, getMyQueueEntry, joinQueue } from "../api/queueHandler";
import { getFeeQuote, startCheckout } from "../api/paymentHandler";
import { resolveMediaUrl } from "../api/axios";
import TestModeBanner from "../components/TestModeBanner";
import { Eyebrow, Readout } from "../components/QueueUI";

const CONCERN_MAX = 500;

function RequiredMark() {
  return (
    <span className="text-red-500" title="Required">
      *<span className="sr-only"> (required)</span>
    </span>
  );
}

// "Consult now": join an online doctor's queue instead of booking a time.
// The patient describes their concern and pays; once paid they're in line
// (QueueStatus shows their place) and the doctor calls them in.
export default function ConsultNow() {
  useRoleGuard(["patient"], "/login");
  const { doctorId } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [current, setCurrent] = useState(undefined); // undefined = loading, null = none
  const [loadError, setLoadError] = useState("");
  const [concern, setConcern] = useState("");
  const [agree, setAgree] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  // What checkout will actually charge (fees and tax included), when known.
  const [total, setTotal] = useState(null);

  useEffect(() => {
    if (!info?.consultation_rate_id) return undefined;
    let active = true;
    getFeeQuote(info.consultation_rate_id)
      .then((quote) => active && setTotal(quote.total_amount))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [info?.consultation_rate_id]);

  useEffect(() => {
    let active = true;
    Promise.all([getDoctorQueueInfo(doctorId), getMyQueueEntry().catch(() => null)])
      .then(([doctorInfo, mine]) => {
        if (!active) return;
        setInfo(doctorInfo);
        setCurrent(mine);
      })
      .catch((err) => active && setLoadError(err.message));
    return () => {
      active = false;
    };
  }, [doctorId]);

  const join = async () => {
    if (joining) return;
    setJoining(true);
    setError("");
    try {
      const { appointment_id } = await joinQueue(doctorId, concern.trim());
      const { checkout_url } = await startCheckout(appointment_id);
      window.location.href = checkout_url;
    } catch (err) {
      setError(err.message);
      setJoining(false);
    }
  };

  if (loadError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
        <p className="text-sm text-red-600">{loadError}</p>
        <Link to="/find-doctors" className="text-sm font-semibold text-teal-700">Find a doctor</Link>
      </div>
    );
  }
  if (!info || current === undefined) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-slate-500">
        <Loader2 size={18} className="animate-spin" /> Loading…
      </div>
    );
  }

  const photo = info.profile_picture ? resolveMediaUrl(info.profile_picture) : null;
  const initials = info.doctor_name.replace(/^Dr\.\s*/, "").split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
  const full = info.waiting >= info.queue_max;
  const fee =
    total != null
      ? `₱${Number(total).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : info.fee != null
      ? `₱${Number(info.fee).toLocaleString()}`
      : "—";
  const steps = [
    "Pay now to take your place — first paid, first served.",
    `When it's your turn we alert you here, and by notification and email. Join within ${info.call_join_minutes} minutes or you're skipped and refunded.`,
    `Leave any time before you're called for a full refund. A wait past ${info.max_wait_minutes} minutes is refunded too.`,
  ];

  return (
    <div className="min-h-screen w-full bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
      <main className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-4 inline-flex items-center gap-1 rounded-full border border-green-600 px-4 py-1 text-xs font-medium text-green-600"
        >
          <ArrowLeft size={14} /> Back
        </button>

        <TestModeBanner className="mb-4" />

        {/* Who, what it costs, and how long the line is — before anything is asked. */}
        <section className="t2d-rise rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              {photo ? (
                <img src={photo} alt="" className="h-16 w-16 rounded-2xl object-cover" />
              ) : (
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-100 text-xl font-bold text-teal-700">
                  {initials}
                </span>
              )}
              {info.accepting && (
                <span className="t2d-live-dot absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-teal-500" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <Eyebrow>Consult now</Eyebrow>
              <h1 className="mt-1 truncate text-xl font-bold text-slate-900 sm:text-2xl">{info.doctor_name}</h1>
              <p className="text-sm text-slate-500">
                {info.accepting ? "Online and seeing patients now" : "Not taking walk-ins right now"}
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Readout label="Fee" value={fee} unit={info.duration_minutes ? `· ${info.duration_minutes} min` : null} />
            <Readout label="In line" Icon={Users} value={info.waiting} unit="waiting" />
            <Readout label="Estimated wait" Icon={Clock} value={formatWait(info.estimated_wait_minutes)} emphasis />
          </div>
        </section>

        {current ? (
          <section className="t2d-rise relative mt-3 overflow-hidden rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-amber-400" style={{ "--t2d-rise-i": 1 }}>
            <p className="font-semibold">You're already in a queue.</p>
            <p className="mt-1">You can be in one queue at a time.</p>
            <Link to={`/queue/${current.id}`} className="mt-3 inline-block font-semibold text-teal-700 underline">
              See your place in line
            </Link>
          </section>
        ) : !info.accepting ? (
          <section className="t2d-rise mt-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600" style={{ "--t2d-rise-i": 1 }}>
            <p className="font-semibold text-slate-800">This doctor isn't taking walk-in consultations right now.</p>
            <p className="mt-1">You can still book a time that suits you.</p>
            <Link to="/find-doctors" className="mt-3 inline-block font-semibold text-teal-700 underline">Find a doctor</Link>
          </section>
        ) : (
          <>
            <section className="t2d-rise mt-3 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" style={{ "--t2d-rise-i": 1 }}>
              <Eyebrow>How it works</Eyebrow>
              <ol className="mt-3 space-y-2.5 text-sm text-slate-600">
                {steps.map((line, i) => (
                  <li key={line} className="flex gap-3">
                    <span className="shrink-0 font-semibold tabular-nums text-teal-600">{pad2(i + 1)}</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="t2d-rise mt-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" style={{ "--t2d-rise-i": 2 }}>
              <Eyebrow>Your concern</Eyebrow>
              <label htmlFor="consult-concern" className="mt-3 block text-sm font-medium text-slate-800">
                Describe your concern <RequiredMark />
              </label>
              <textarea
                id="consult-concern"
                required
                aria-required="true"
                value={concern}
                onChange={(e) => setConcern(e.target.value.slice(0, CONCERN_MAX))}
                rows={4}
                maxLength={CONCERN_MAX}
                placeholder="Your symptoms, how long you've had them, and anything that makes them better or worse…"
                className="mt-1.5 block min-h-[6.5rem] max-h-64 w-full resize-y rounded-lg border border-gray-200 bg-slate-50 px-3 py-2.5 text-sm outline-none transition [overflow-wrap:anywhere] focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
              />
              <p
                className={`mt-1 text-right text-xs tabular-nums ${
                  concern.length >= CONCERN_MAX ? "text-red-600" : concern.length >= CONCERN_MAX - 50 ? "text-amber-700" : "text-slate-500"
                }`}
                aria-live="polite"
              >
                {concern.length}/{CONCERN_MAX}
              </p>

              <label className="mt-3 flex items-start gap-2 text-xs text-slate-500">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5" />
                <span>
                  I understand and agree to the{" "}
                  <a href="/ToS" target="_blank" className="text-blue-600 underline">Terms and Conditions</a> and{" "}
                  <a href="/privacy-policy" target="_blank" className="text-blue-600 underline">Privacy Policy</a>. <RequiredMark />
                </span>
              </label>

              {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

              <div className="mt-5 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-center text-xs text-slate-500 sm:text-left">
                  You'll pay <span className="font-semibold tabular-nums text-slate-700">{fee}</span> on the next screen.
                </p>
                <button
                  type="button"
                  onClick={join}
                  disabled={!concern.trim() || !agree || joining || full}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-6 py-3 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40 sm:w-auto"
                >
                  {joining && <Loader2 size={14} className="animate-spin" />}
                  {full ? "Queue is full" : joining ? "Joining…" : "Join queue & pay"}
                </button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

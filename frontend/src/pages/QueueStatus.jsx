import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BellRing, CheckCircle2, Clock, Loader2, Users, XCircle } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import { formatWait, pad2, useSequentialPoll } from "../hooks/useQueue";
import { getQueueEntry, leaveQueue } from "../api/queueHandler";
import { startCheckout } from "../api/paymentHandler";
import { Eyebrow, QueueSteps, Readout } from "../components/QueueUI";

const POLL_MS = 5000;
const ENDED = ["cancelled", "canceled_refunded"];
const FINISHED = ["completed", "patient_no_show"];

// A short two-note chime when the patient is called in (they may be in
// another tab). Browsers may block sound until the page was clicked once;
// the title flash and the notification still get through.
function chime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.25 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.25 + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.25);
      osc.stop(ctx.currentTime + i * 0.25 + 0.25);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1000);
  } catch {
    // no sound available — fine
  }
}

function useCountdown(deadline) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, Math.round((new Date(deadline).getTime() - now) / 1000));
}

// The time left to join, as a ring that empties — readable at a glance.
function CountdownRing({ seconds, total }) {
  const r = 34;
  const length = 2 * Math.PI * r;
  const left = Math.max(0, Math.min(1, total ? seconds / total : 0));
  const urgent = seconds <= 60;
  return (
    <div className="relative mx-auto my-4 h-24 w-24">
      <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="6" className="stroke-slate-200" />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - left)}
          className={`transition-[stroke-dashoffset] duration-1000 ease-linear ${urgent ? "stroke-red-500" : "stroke-teal-500"}`}
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center text-xl font-bold tabular-nums ${urgent ? "text-red-600" : "text-slate-900"}`}
        role="timer"
        aria-label={`${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds left to join`}
      >
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </span>
    </div>
  );
}

// A card whose colored stripe down the left edge names its state at a glance.
const card = (stripe, extra = "") =>
  `t2d-rise relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7 before:absolute before:inset-y-0 before:left-0 before:w-1 ${stripe} ${extra}`;

const PRIMARY = "inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50";

// One "Consult now" visit: the patient's place in line while waiting, then
// "It's your turn" with a Join button, then the outcome.
export default function QueueStatus() {
  useRoleGuard(["patient"], "/login");
  const { appointmentId } = useParams();
  const navigate = useNavigate();
  const [entry, setEntry] = useState(null);
  const [error, setError] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const calledRef = useRef(false);

  useSequentialPoll(async () => {
    try {
      const data = await getQueueEntry(appointmentId);
      setEntry((prev) => (prev && JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, POLL_MS);

  const called = entry?.status === "in_progress" && Boolean(entry.join_deadline);
  const secondsLeft = useCountdown(called ? entry.join_deadline : null);

  // Called in: chime once and flash the tab title until they look.
  useEffect(() => {
    if (!called) return undefined;
    if (!calledRef.current) {
      calledRef.current = true;
      chime();
    }
    const original = document.title;
    let on = false;
    const id = setInterval(() => {
      on = !on;
      document.title = on ? "It's your turn! — Talk2Doc" : original;
    }, 1000);
    return () => {
      clearInterval(id);
      document.title = original;
    };
  }, [called]);

  const leave = async () => {
    setBusy(true);
    try {
      setEntry(await leaveQueue(appointmentId));
      setConfirmLeave(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const finishPayment = async () => {
    setBusy(true);
    try {
      const { checkout_url } = await startCheckout(appointmentId);
      window.location.href = checkout_url;
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (!entry) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-sm text-slate-500">
        {error ? (
          <>
            <p className="text-red-600">{error}</p>
            <Link to="/appointments" className="font-semibold text-teal-700">Back to My Appointments</Link>
          </>
        ) : (
          <span className="flex items-center gap-2"><Loader2 size={18} className="animate-spin" /> Loading your place in line…</span>
        )}
      </div>
    );
  }

  // Which step of Join → Wait → Your turn → Consult this is.
  const step = entry.status === "pending_payment" ? 0 : entry.status === "queued" ? 1 : called ? 2 : 3;
  const ended = ENDED.includes(entry.status);
  const ahead = entry.position ? entry.position - 1 : 0;

  return (
    <div className="min-h-screen w-full bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
      <main className="mx-auto w-full max-w-lg px-4 py-8 sm:px-6">
        <header className="t2d-rise mb-5">
          <Eyebrow>Consult now</Eyebrow>
          <h1 className="mt-1 truncate text-xl font-bold text-slate-900 sm:text-2xl">{entry.doctor_name}</h1>
          {!ended && (
            <div className="mt-4">
              <QueueSteps current={step} />
            </div>
          )}
        </header>

        {entry.status === "pending_payment" && (
          <section className={card("before:bg-amber-400")}>
            <Eyebrow>Payment</Eyebrow>
            <h2 className="mt-2 text-lg font-bold text-slate-900">Finish paying to take your place</h2>
            <p className="mt-1 text-sm text-slate-500">Your place in line is held for a few minutes while you pay.</p>
            <button type="button" onClick={finishPayment} disabled={busy} className={`mt-5 ${PRIMARY}`}>
              {busy && <Loader2 size={14} className="animate-spin" />} Finish payment
            </button>
          </section>
        )}

        {entry.status === "queued" && (
          <>
            <section className={card("before:bg-teal-500")} style={{ "--t2d-rise-i": 1 }}>
              <div className="flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <Eyebrow>Your place in line</Eyebrow>
                  <p className="mt-2 text-sm text-slate-500">
                    {ahead === 0 ? "You're next." : `${ahead} ${ahead === 1 ? "person" : "people"} ahead of you.`}
                  </p>
                </div>
                <p className="shrink-0 text-right leading-none" aria-live="polite">
                  <span className="sr-only">You're number {entry.position} in line</span>
                  <span aria-hidden="true" className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">No.</span>
                  <span
                    aria-hidden="true"
                    key={entry.position}
                    className="t2d-number-settle ml-1 text-7xl font-bold tabular-nums tracking-tight text-teal-600"
                  >
                    {pad2(entry.position)}
                  </span>
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Readout label="Estimated wait" Icon={Clock} value={formatWait(entry.estimated_wait_minutes)} animateKey={entry.estimated_wait_minutes} />
                <Readout label="In line" Icon={Users} value={entry.waiting} animateKey={entry.waiting} />
              </div>
            </section>

            <section className="t2d-rise mt-3 rounded-2xl border border-slate-200 bg-white p-5" style={{ "--t2d-rise-i": 2 }}>
              <Eyebrow>While you wait</Eyebrow>
              <ol className="mt-3 space-y-2.5 text-sm text-slate-600">
                {[
                  "Keep Talk2Doc open — this page alerts you when it's your turn.",
                  `You'll then have ${entry.call_join_minutes} minutes to join. A notification and an email follow too.`,
                  "Leave any time before you're called for a full refund.",
                ].map((line, i) => (
                  <li key={line} className="flex gap-3">
                    <span className="shrink-0 font-semibold tabular-nums text-teal-600">{pad2(i + 1)}</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-slate-400">Your concern</p>
                <p className="mt-1 line-clamp-3 text-sm text-slate-700 [overflow-wrap:anywhere]" title={entry.consultation_type}>
                  {entry.consultation_type}
                </p>
              </div>
            </section>

            <div className="t2d-rise mt-4 text-center" style={{ "--t2d-rise-i": 3 }}>
              {confirmLeave ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm">
                  <p className="font-medium text-red-700">Leave the queue? You'll lose your place and be refunded in full.</p>
                  <div className="mt-3 flex justify-center gap-2">
                    <button type="button" onClick={() => setConfirmLeave(false)} className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600">
                      Stay in line
                    </button>
                    <button type="button" onClick={leave} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                      {busy && <Loader2 size={12} className="animate-spin" />} Leave queue
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmLeave(true)} className="text-xs font-semibold text-red-600 hover:underline">
                  Leave queue
                </button>
              )}
            </div>
          </>
        )}

        {called && (
          <section className={card("before:bg-teal-500", "text-center ring-2 ring-teal-400")}>
            <div className="flex justify-center">
              <p className="t2d-callout-band rounded-sm bg-teal-600 px-5 py-2 shadow-md">
                <span className="text-2xl font-extrabold uppercase tracking-[0.06em] text-white sm:text-3xl">It's your turn!</span>
              </p>
            </div>
            <p className="mt-4 text-sm text-slate-600">{entry.doctor_name} is ready for you.</p>
            <CountdownRing seconds={secondsLeft ?? 0} total={(entry.call_join_minutes || 5) * 60} />
            <p className="text-sm text-slate-500">Join before the timer runs out to keep your place.</p>
            <button type="button" onClick={() => navigate(`/room/${entry.id}`)} className={`mt-5 ${PRIMARY} py-3.5 text-base`}>
              <BellRing size={18} aria-hidden="true" /> Join now
            </button>
          </section>
        )}

        {entry.status === "in_progress" && !called && (
          <section className={card("before:bg-blue-500", "text-center")}>
            <CheckCircle2 size={40} className="mx-auto mb-3 text-teal-600" />
            <h2 className="text-lg font-bold text-slate-900">Your consultation is in progress</h2>
            <Link to={`/room/${entry.id}`} className={`mt-5 ${PRIMARY}`}>Back to the room</Link>
          </section>
        )}

        {FINISHED.includes(entry.status) && (
          <section className={card("before:bg-green-500", "text-center")}>
            <CheckCircle2 size={40} className="mx-auto mb-3 text-green-600" />
            <h2 className="text-lg font-bold text-slate-900">Consultation finished</h2>
            <Link to="/appointments?tab=archive" className={`mt-5 ${PRIMARY}`}>View in My Appointments</Link>
          </section>
        )}

        {ended && (
          <section className={card("before:bg-red-400")}>
            <Eyebrow>Queue</Eyebrow>
            <h2 className="mt-2 flex items-center gap-2 text-lg font-bold text-slate-900">
              <XCircle size={20} className="shrink-0 text-red-500" aria-hidden="true" /> You're no longer in line
            </h2>
            {entry.cancellation_reason && <p className="mt-2 text-sm text-slate-600 [overflow-wrap:anywhere]">{entry.cancellation_reason}.</p>}
            {entry.refund_note && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{entry.refund_note}</p>}
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <Link to="/find-doctors" className={`${PRIMARY} sm:flex-1`}>Find a doctor</Link>
              <Link
                to="/appointments?tab=cancelled"
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:flex-1"
              >
                My Appointments
              </Link>
            </div>
          </section>
        )}

        {error && <p className="mt-3 text-center text-sm text-red-600">{error}</p>}
      </main>
    </div>
  );
}

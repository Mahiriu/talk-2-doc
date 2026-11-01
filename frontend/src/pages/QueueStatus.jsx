import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import { formatWait, useSequentialPoll } from "../hooks/useQueue";
import BetaTesterBadge from "../components/BetaTesterBadge";
import { getQueueEntry, leaveQueue } from "../api/queueHandler";
import { startCheckout } from "../api/paymentHandler";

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
    <div className="relative mx-auto my-6 h-28 w-28">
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

// One plain card per state.
const CARD = "t2d-rise rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm";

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
    <div className="min-h-screen w-full bg-slate-50">
      <main className="mx-auto w-full max-w-md px-4 py-10 sm:px-6">
        <header className="t2d-rise mb-6 text-center">
          <p className="text-xs font-medium text-slate-500">Consult now</p>
          <div className="mt-0.5 flex min-w-0 items-center justify-center gap-2">
            <h1 className="truncate text-lg font-semibold text-slate-900">{entry.doctor_name}</h1>
            {entry.doctor_is_beta_tester && <BetaTesterBadge />}
          </div>
          {!ended && <StepDots current={step} />}
        </header>

        {entry.status === "pending_payment" && (
          <section className={CARD}>
            <h2 className="text-lg font-semibold text-slate-900">Finish paying to take your place</h2>
            <p className="mt-1 text-sm text-slate-500">Your place is held for a few minutes while you pay.</p>
            <button type="button" onClick={finishPayment} disabled={busy} className={`mt-6 ${PRIMARY}`}>
              {busy && <Loader2 size={14} className="animate-spin" />} Finish payment
            </button>
          </section>
        )}

        {entry.status === "queued" && (
          <>
            <section className={CARD}>
              <p className="text-sm text-slate-500">You&apos;re number</p>
              <p key={entry.position} className="t2d-number-settle text-7xl font-bold tabular-nums text-teal-600" aria-live="polite">
                {entry.position}
              </p>
              <p className="text-sm text-slate-500">{ahead === 0 ? "You're next" : "in line"}</p>
              <p className="mt-5 text-sm font-medium text-slate-700">
                {entry.estimated_wait_minutes ? `${formatWait(entry.estimated_wait_minutes)} · ` : ""}
                {entry.waiting} waiting
              </p>
              <p className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-500">
                Keep this page open — we&apos;ll alert you when it&apos;s your turn.
              </p>
            </section>

            <div className="mt-4 text-center">
              {confirmLeave ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                  <p className="text-slate-700">Leave the queue? You&apos;ll be refunded in full.</p>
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
                <button type="button" onClick={() => setConfirmLeave(true)} className="text-xs font-medium text-slate-500 hover:text-red-600">
                  Leave queue
                </button>
              )}
            </div>
          </>
        )}

        {called && (
          <section className={`${CARD} border-teal-200`}>
            <h2 className="text-xl font-semibold text-slate-900">It&apos;s your turn</h2>
            <p className="mt-1 text-sm text-slate-500">{entry.doctor_name} is ready for you.</p>
            <CountdownRing seconds={secondsLeft ?? 0} total={(entry.call_join_minutes || 5) * 60} />
            <button type="button" onClick={() => navigate(`/room/${entry.id}`, { state: { autoJoin: true } })} className={PRIMARY}>
              Join now
            </button>
            <p className="mt-3 text-xs text-slate-500">Join before the timer ends to keep your place.</p>
          </section>
        )}

        {entry.status === "in_progress" && !called && (
          <section className={CARD}>
            <CheckCircle2 size={32} className="mx-auto mb-3 text-teal-600" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">Your consultation is in progress</h2>
            <Link to={`/room/${entry.id}`} className={`mt-6 ${PRIMARY}`}>Back to the room</Link>
          </section>
        )}

        {FINISHED.includes(entry.status) && (
          <section className={CARD}>
            <CheckCircle2 size={32} className="mx-auto mb-3 text-green-600" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">Consultation finished</h2>
            <Link to="/appointments?tab=archive" className={`mt-6 ${PRIMARY}`}>View in My Appointments</Link>
          </section>
        )}

        {ended && (
          <section className={CARD}>
            <XCircle size={32} className="mx-auto mb-3 text-red-500" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">You&apos;re no longer in line</h2>
            {entry.cancellation_reason && <p className="mt-1 text-sm text-slate-500 [overflow-wrap:anywhere]">{entry.cancellation_reason}.</p>}
            {entry.refund_note && <p className="mt-1 text-sm text-slate-500">{entry.refund_note}</p>}
            <Link to="/find-doctors" className={`mt-6 ${PRIMARY}`}>Find a doctor</Link>
            <Link to="/appointments?tab=cancelled" className="mt-3 inline-block text-xs font-medium text-slate-500 hover:text-slate-700">
              My Appointments
            </Link>
          </section>
        )}

        {error && <p className="mt-3 text-center text-sm text-red-600">{error}</p>}
      </main>
    </div>
  );
}

// Four small dots for Join → Wait → Your turn → Consult: where the patient
// is, without a row of labels.
const STEPS = ["Join", "Wait", "Your turn", "Consult"];

function StepDots({ current }) {
  return (
    <div className="mt-3 flex justify-center gap-1.5" role="img" aria-label={`Step ${current + 1} of 4: ${STEPS[current]}`}>
      {STEPS.map((label, i) => (
        <span
          key={label}
          className={`h-1.5 rounded-full transition-all ${i === current ? "w-6 bg-teal-500" : i < current ? "w-1.5 bg-teal-300" : "w-1.5 bg-slate-200"}`}
        />
      ))}
    </div>
  );
}

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Clock, Loader2, PhoneCall, UserMinus, Users, Video } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import { pad2, useSequentialPoll } from "../hooks/useQueue";
import { Eyebrow, Readout } from "../components/QueueUI";
import { callNextPatient, getDoctorQueue, removeFromQueue, updateDoctorQueue } from "../api/queueHandler";

const POLL_MS = 5000;

// "at 3:42 PM" today, "on Oct 29 at 3:42 PM" before that.
function closedWhen(iso) {
  if (!iso) return "";
  const at = new Date(iso);
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString()
    ? `at ${time}`
    : `on ${at.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${time}`;
}

function waited(minutes) {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// "My Queue": the doctor's walk-in line. Open or close it, cap its length,
// call the next patient in (that starts their session and opens the room),
// or remove someone with a reason (they're refunded).
export default function DoctorQueue() {
  useRoleGuard(["doctor"]);
  const navigate = useNavigate();
  const [queue, setQueue] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  const [removing, setRemoving] = useState(null); // entry id
  const [removeReason, setRemoveReason] = useState("");

  const refresh = useSequentialPoll(async () => {
    try {
      const data = await getDoctorQueue();
      setQueue((prev) => (prev && JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
      setLoadError("");
    } catch (err) {
      setLoadError(err.message);
    }
  }, POLL_MS);

  const act = async (name, action) => {
    setBusy(name);
    setActionError("");
    try {
      await action();
    } catch (err) {
      setActionError(err.message);
      refresh();
    } finally {
      setBusy("");
    }
  };

  const setOpen = (open) =>
    act("toggle", async () => {
      setQueue(await updateDoctorQueue({ open }));
      setConfirmClose(false);
    });

  const setMax = (queueMax) => act("max", async () => setQueue(await updateDoctorQueue({ queue_max: queueMax })));

  const callNext = () =>
    act("call", async () => {
      const { appointment_id } = await callNextPatient();
      navigate(`/room/${appointment_id}`);
    });

  const remove = (id) =>
    act(`remove-${id}`, async () => {
      setQueue(await removeFromQueue(id, removeReason.trim()));
      setRemoving(null);
      setRemoveReason("");
    });

  if (!queue) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-slate-500">
        {loadError ? <span className="text-red-600">{loadError}</span> : (<><Loader2 size={18} className="animate-spin" /> Loading your queue…</>)}
      </div>
    );
  }

  const waiting = queue.entries.length;

  return (
    <div className="min-h-screen w-full pb-20" style={{ background: "#f7f9fb", color: "#1f2731" }}>
      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <Link to="/doctor-dashboard" className="mb-4 inline-flex items-center text-xs font-semibold text-teal-600 transition hover:text-teal-800">
          Back to Dashboard
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Eyebrow>Consult now · Walk-ins</Eyebrow>
            <h1 className="mt-1 text-xl font-bold sm:text-2xl">My Queue</h1>
            <p className="mt-1 text-sm text-slate-500">
              Patients who choose "Consult now" wait here. Calling the next one starts their consultation.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                queue.open ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${queue.open ? "t2d-live-dot bg-green-500" : "bg-slate-400"}`} aria-hidden="true" />
              {queue.open ? "Open" : "Closed"}
            </span>
            {queue.open ? (
              <button
                type="button"
                onClick={() => (waiting ? setConfirmClose(true) : setOpen(false))}
                disabled={!!busy}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Close queue
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setOpen(true)}
                disabled={!!busy || !!queue.can_open_reason}
                title={queue.can_open_reason || undefined}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {busy === "toggle" && <Loader2 size={14} className="animate-spin" />} Open queue
              </button>
            )}
          </div>
        </div>

        {/* Why it's closed: amber when it closed on its own (offline, logged
            out), so a doctor coming back understands what happened. */}
        {!queue.open && queue.closed_reason && (
          <div
            role="status"
            className={`mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              queue.closed_by_system ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            {queue.closed_by_system ? (
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <Clock size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <p className="min-w-0">
              <span className="font-semibold">Closed {closedWhen(queue.closed_at)}.</span> {queue.closed_reason}
            </p>
          </div>
        )}

        {!queue.open && queue.can_open_reason && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{queue.can_open_reason}</p>
        )}

        {confirmClose && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm">
            <p className="font-medium text-red-700">
              Close the queue? The {waiting} patient{waiting === 1 ? "" : "s"} waiting will be removed and refunded in full.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setConfirmClose(false)} className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600">
                Keep it open
              </button>
              <button type="button" onClick={() => setOpen(false)} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                {busy === "toggle" && <Loader2 size={12} className="animate-spin" />} Close and refund
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Readout label="Waiting" Icon={Users} value={waiting} unit={`of ${queue.queue_max}`} emphasis animateKey={waiting} />
          <Readout label="Average visit" Icon={Clock} value={queue.average_minutes} unit="min" />
          <label className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <span className="block text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-slate-500">Most who can wait</span>
            <select
              value={queue.queue_max}
              onChange={(e) => setMax(Number(e.target.value))}
              disabled={!!busy}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold"
            >
              {Array.from({ length: queue.queue_max_limit }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>

        {queue.busy && queue.current_session_id && (
          <div className="mt-4 flex flex-col gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 sm:flex-row sm:items-center sm:justify-between">
            <span>You're in a consultation. Finish it before calling the next patient.</span>
            <Link to={`/room/${queue.current_session_id}`} className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-blue-700 underline">
              <Video size={14} /> Go to the room
            </Link>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Eyebrow>In line</Eyebrow>
          <div className="flex flex-col items-stretch gap-1 sm:items-end">
            <button
              type="button"
              onClick={callNext}
              disabled={!!busy || !!queue.can_call_reason}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {busy === "call" ? <Loader2 size={15} className="animate-spin" /> : <PhoneCall size={15} />}
              {waiting && !queue.can_call_reason ? `Call ${queue.entries[0].patient_name.split(" ")[0]} in` : "Call next patient"}
            </button>
            {queue.can_call_reason && waiting > 0 && <span className="text-xs text-slate-500">{queue.can_call_reason}</span>}
          </div>
        </div>

        {actionError && <p className="mt-3 text-sm text-red-600">{actionError}</p>}

        {waiting === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
            {queue.open ? "Nobody is waiting right now." : "Open your queue to let patients consult you now."}
          </p>
        ) : (
          <ol className="mt-3 space-y-2">
            {queue.entries.map((e, i) => (
              <li
                key={e.id}
                className={`t2d-rise relative overflow-hidden rounded-xl border bg-white px-4 py-3 before:absolute before:inset-y-0 before:left-0 before:w-1 ${
                  i === 0 ? "border-teal-200 before:bg-teal-500" : "border-slate-200 before:bg-transparent"
                }`}
                style={{ "--t2d-rise-i": Math.min(i, 6) }}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`w-8 shrink-0 pt-0.5 text-lg font-bold tabular-nums leading-none ${i === 0 ? "text-teal-600" : "text-slate-300"}`}
                    aria-label={`Number ${e.position}`}
                  >
                    {pad2(e.position)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-semibold">{e.patient_name}</span>
                        {i === 0 && (
                          <span className="shrink-0 rounded bg-teal-600 px-1.5 py-0.5 text-[0.625rem] font-bold uppercase tracking-[0.12em] text-white">
                            Next
                          </span>
                        )}
                      </p>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">waiting {waited(e.waited_minutes)}</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {[e.patient_age != null ? `${e.patient_age} yrs` : null, e.patient_gender || null].filter(Boolean).join(" · ") || "—"}
                    </p>
                    <p className="mt-1 line-clamp-2 text-sm text-slate-700 [overflow-wrap:anywhere]" title={e.concern}>{e.concern}</p>
                    {removing === e.id ? (
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                        <input
                          value={removeReason}
                          onChange={(ev) => setRemoveReason(ev.target.value.slice(0, 300))}
                          placeholder="Reason the patient will see (e.g. needs an in-person visit)"
                          aria-label="Reason for removing"
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                          autoFocus
                        />
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setRemoving(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(e.id)}
                            disabled={!removeReason.trim() || !!busy}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {busy === `remove-${e.id}` && <Loader2 size={12} className="animate-spin" />} Remove &amp; refund
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoving(e.id);
                          setRemoveReason("");
                        }}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                      >
                        <UserMinus size={13} /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </main>
    </div>
  );
}

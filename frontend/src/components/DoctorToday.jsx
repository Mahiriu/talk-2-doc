import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Clock, DoorOpen, Loader2, PhoneCall, UserMinus } from "lucide-react";

import { useSequentialPoll } from "../hooks/useQueue";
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

function timeOf(iso) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

// The left column: when this patient is due.
function RowTime({ row }) {
  if (row.status === "in_progress") return <span className="font-semibold text-blue-700">Now</span>;
  if (row.late) return <span className="font-semibold text-red-600">Due {timeOf(row.when)}</span>;
  return (
    <span className="text-slate-700" title={row.estimated ? "Estimated, around your bookings" : undefined}>
      {row.estimated ? "~" : ""}
      {timeOf(row.when)}
    </span>
  );
}

const ACTION = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50";
const ACTION_PRIMARY = `${ACTION} bg-teal-600 text-white hover:bg-teal-700`;
const ACTION_QUIET = `${ACTION} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;

// Appointments > Today: everyone the doctor will see today in the order they'd
// be seen — the live session, then bookings and walk-ins together — with one
// action per patient, and the walk-in queue's controls above.
export default function DoctorToday({ onReview }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [removeReason, setRemoveReason] = useState("");

  const refresh = useSequentialPoll(async () => {
    try {
      const next = await getDoctorQueue();
      setData((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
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

  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
        {loadError ? <span className="text-red-600">{loadError}</span> : (<><Loader2 size={16} className="animate-spin" /> Loading today…</>)}
      </div>
    );
  }

  const setOpen = (open) =>
    act("toggle", async () => {
      setData(await updateDoctorQueue({ open }));
      setConfirmClose(false);
    });
  const setMax = (queueMax) => act("max", async () => setData(await updateDoctorQueue({ queue_max: queueMax })));
  const callIn = () =>
    act("call", async () => {
      const { appointment_id } = await callNextPatient();
      navigate(`/room/${appointment_id}`);
    });
  const remove = (id) =>
    act(`remove-${id}`, async () => {
      setData(await removeFromQueue(id, removeReason.trim()));
      setRemoving(null);
      setRemoveReason("");
    });

  const waiting = data.entries.length;

  return (
    <div className="mt-5">
      {/* The walk-in queue's controls. */}
      <section className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold text-slate-800">Walk-in queue</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                data.open ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${data.open ? "t2d-live-dot bg-green-500" : "bg-slate-400"}`} aria-hidden="true" />
              {data.open ? "Open" : "Closed"}
            </span>
            {data.open && <span className="text-xs text-slate-500">{waiting} waiting</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              Up to
              <select
                value={data.queue_max}
                onChange={(e) => setMax(Number(e.target.value))}
                disabled={!!busy}
                aria-label="Most patients who can wait"
                className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs font-semibold text-slate-700"
              >
                {Array.from({ length: data.queue_max_limit }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              waiting
            </label>
            {data.open ? (
              <button type="button" onClick={() => (waiting ? setConfirmClose(true) : setOpen(false))} disabled={!!busy} className={ACTION_QUIET}>
                Close queue
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setOpen(true)}
                disabled={!!busy || !!data.can_open_reason}
                title={data.can_open_reason || undefined}
                className={ACTION_PRIMARY}
              >
                {busy === "toggle" && <Loader2 size={13} className="animate-spin" />} Open queue
              </button>
            )}
          </div>
        </div>

        {/* Why it's closed: amber when it closed on its own (offline, logged
            out), so a doctor coming back understands what happened. */}
        {!data.open && data.closed_reason && (
          <p
            role="status"
            className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${
              data.closed_by_system ? "bg-amber-50 text-amber-800" : "bg-slate-50 text-slate-600"
            }`}
          >
            {data.closed_by_system ? (
              <AlertTriangle size={14} className="mt-px shrink-0" aria-hidden="true" />
            ) : (
              <Clock size={14} className="mt-px shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <span className="min-w-0">
              <span className="font-semibold">Closed {closedWhen(data.closed_at)}.</span> {data.closed_reason}
            </span>
          </p>
        )}
        {!data.open && data.can_open_reason && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{data.can_open_reason}</p>
        )}
        {confirmClose && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs">
            <p className="font-medium text-red-700">
              Close the queue? The {waiting} patient{waiting === 1 ? "" : "s"} waiting will be removed and refunded in full.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => setConfirmClose(false)} className={ACTION_QUIET}>Keep it open</button>
              <button type="button" onClick={() => setOpen(false)} disabled={!!busy} className={`${ACTION} bg-red-600 text-white`}>
                {busy === "toggle" && <Loader2 size={13} className="animate-spin" />} Close and refund
              </button>
            </div>
          </div>
        )}
      </section>

      {actionError && <p className="mt-3 text-sm text-red-600">{actionError}</p>}

      {/* Everyone, in the order they'd be seen. */}
      {data.timeline.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          {data.open ? "Nobody else is due today." : "No more bookings today. Open your queue to see walk-ins."}
        </p>
      ) : (
        <ol className="mt-3 space-y-2">
          {data.timeline.map((row) => {
            const live = row.status === "in_progress";
            const walkIn = row.kind === "on_demand";
            const details = [row.patient_age != null ? `${row.patient_age} yrs` : null, row.patient_gender || null].filter(Boolean).join(" · ");
            const note = walkIn && !live ? `Waiting ${waited(row.waited_minutes ?? 0)}` : row.status === "pending_confirmation" ? "Needs your confirmation" : row.status === "cancellation_requested" ? "Cancellation requested" : "";
            return (
              <li
                key={row.id}
                className={`rounded-xl border bg-white px-4 py-3 ${live ? "border-blue-200" : row.is_next ? "border-teal-200" : "border-slate-200"}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="w-24 shrink-0 text-sm tabular-nums">
                    <RowTime row={row} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate text-sm font-semibold text-slate-800">{row.patient_name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-medium ${walkIn ? "bg-teal-50 text-teal-700" : "bg-slate-100 text-slate-600"}`}>
                        {walkIn ? "Walk-in" : "Booked"}
                      </span>
                      {details && <span className="text-xs text-slate-500">{details}</span>}
                    </p>
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-600 [overflow-wrap:anywhere]" title={row.concern}>{row.concern}</p>
                    {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
                    {row.is_next && data.can_call_reason && <p className="mt-0.5 text-xs text-amber-700">{data.can_call_reason}</p>}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {live || row.status === "confirmed" ? (
                      <Link to={`/room/${row.id}`} className={live || row.late ? ACTION_PRIMARY : ACTION_QUIET}>
                        <DoorOpen size={13} aria-hidden="true" /> Go to Room
                      </Link>
                    ) : walkIn ? (
                      <>
                        {row.is_next && (
                          <button type="button" onClick={callIn} disabled={!!busy || !!data.can_call_reason} className={ACTION_PRIMARY}>
                            {busy === "call" ? <Loader2 size={13} className="animate-spin" /> : <PhoneCall size={13} aria-hidden="true" />} Call in
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRemoving(removing === row.id ? null : row.id);
                            setRemoveReason("");
                          }}
                          aria-label={`Remove ${row.patient_name} from the queue`}
                          className={ACTION_QUIET}
                        >
                          <UserMinus size={13} aria-hidden="true" /> Remove
                        </button>
                      </>
                    ) : (
                      <button type="button" onClick={onReview} className={ACTION_QUIET}>Review</button>
                    )}
                  </div>
                </div>

                {removing === row.id && (
                  <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row">
                    <input
                      value={removeReason}
                      onChange={(e) => setRemoveReason(e.target.value.slice(0, 300))}
                      placeholder="Reason the patient will see (e.g. needs an in-person visit)"
                      aria-label="Reason for removing"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => remove(row.id)}
                      disabled={!removeReason.trim() || !!busy}
                      className={`${ACTION} bg-red-600 text-white`}
                    >
                      {busy === `remove-${row.id}` && <Loader2 size={13} className="animate-spin" />} Remove &amp; refund
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DoorOpen, Loader2, PhoneCall, UserMinus } from "lucide-react";

import { useSequentialPoll } from "../hooks/useQueue";
import { callNextPatient, getDoctorQueue, removeFromQueue } from "../api/queueHandler";

const POLL_MS = 5000;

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
// be seen — the live session, then bookings and the queue together — with one
// action per patient. The queue runs itself: its size is the schedule's slots.
export default function DoctorToday({ onReview }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");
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

  const callIn = () =>
    act("call", async () => {
      const { appointment_id } = await callNextPatient();
      // Calling in already started the session, so go straight into the call.
      navigate(`/room/${appointment_id}`, { state: { autoJoin: true } });
    });
  const remove = (id) =>
    act(`remove-${id}`, async () => {
      setData(await removeFromQueue(id, removeReason.trim()));
      setRemoving(null);
      setRemoveReason("");
    });

  return (
    <div className="mt-5">
      {/* Today's hours and the slots they make, which is what sizes the queue.
          "Slots left" is the number patients see on this doctor's card. */}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
        {data.total_slots ? (
          <>
            {/* On a phone the hours take the first line, so no dot is left hanging. */}
            <span className="w-full sm:w-auto">
              Today's hours:{" "}
              <span className="font-semibold text-slate-800">
                {data.hours.map((h) => `${timeOf(h.start)} – ${timeOf(h.end)}`).join(", ")}
              </span>
            </span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span>
              {data.total_slots} {data.total_slots === 1 ? "slot" : "slots"}, {data.session_minutes} min each
            </span>
            <span aria-hidden="true">·</span>
            <span title="Slots patients can still book or queue for today">
              {data.open_slots ? `${data.open_slots} ${data.open_slots === 1 ? "slot" : "slots"} left` : "No slots left"}
            </span>
            {data.waiting > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{data.waiting} waiting</span>
              </>
            )}
          </>
        ) : (
          <>
            <span>No consultation hours today.</span>
            <Link to="/doctor-schedule" className="font-semibold text-teal-700 hover:underline">Set your schedule</Link>
          </>
        )}
      </p>

      {actionError && <p className="mt-3 text-sm text-red-600">{actionError}</p>}

      {/* Everyone, in the order they'd be seen. */}
      {data.timeline.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          No further appointments due today.
        </p>
      ) : (
        <ol className="mt-3 space-y-2">
          {data.timeline.map((row) => {
            const live = row.status === "in_progress";
            const inQueue = row.kind === "on_demand";
            const details = [row.patient_age != null ? `${row.patient_age} yrs` : null, row.patient_gender || null].filter(Boolean).join(" · ");
            const note = inQueue && !live ? `Waiting ${waited(row.waited_minutes ?? 0)}` : row.status === "pending_confirmation" ? "Needs your confirmation" : row.status === "cancellation_requested" ? "Cancellation requested" : "";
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
                      <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-medium ${inQueue ? "bg-teal-50 text-teal-700" : "bg-slate-100 text-slate-600"}`}>
                        {inQueue ? "In queue" : "Booked"}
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
                    ) : inQueue ? (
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

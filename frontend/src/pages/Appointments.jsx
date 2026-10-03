import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Search,
  SlidersHorizontal,
  Check,
  Calendar,
  Clock,
  DoorOpen,
  ChevronLeft,
  ChevronRight,
  Banknote,
  Archive,
  FileText,
  FilePlus2,
  ScrollText,
  Star,
} from "lucide-react";
import { getDoctorAppointments, getDoctorById, updateAppointmentStatus } from "../api/doctorAppointmentHandler";
import { getPatientAppointments, getCancellationStatus } from "../api/patientAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { resolveMediaUrl } from "../api/axios";
import MeetingTimer from "../components/MeetingTimer";
import JoinCallModal from "../components/JoinCallModal";
import RateAppointmentModal from "../components/RateAppointmentModal";
import TranscriptModal from "../components/TranscriptModal";
import Navbar from "../components/Navbar";
import RefundRequestFields from "../components/RefundRequestFields";
import RefundStatusBadge from "../components/RefundStatusBadge";

const Colors = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
};

// The backend still tracks "pending" vs "confirmed" separately, but this
// list groups them into one "Pending" bucket for display/filtering. Finished
// (completed) appointments live under the separate Archive view instead of
// this filter, since they're no longer active.
const STATUS_OPTIONS = [
  { value: "", label: "All Status" },
  { value: "pending,confirmed", label: "Pending" },
  { value: "in_progress", label: "Started" },
  { value: "cancelled", label: "Cancelled" },
];

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function Avatar({ name, src }) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) {
    return (
      <span
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
        style={{ background: avatarColor(name || "?"), color: "#374151" }}
      >
        {nicknNames(name || "?")}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      onError={() => setErrored(true)}
      className="h-12 w-12 shrink-0 rounded-full object-cover"
    />
  );
}

function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatTime(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(Number(h), Number(m ?? 0), 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
}

function formatLongDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// Maps the backend's five-value status onto the four buckets a doctor
// scanning the list cares about: pending, started, completed, cancelled.
function statusMeta(status) {
  switch (status) {
    case "in_progress":
      return { label: "Started", bg: Colors.blueTint, color: Colors.blue };
    case "completed":
      return { label: "Completed", bg: Colors.greenTint, color: Colors.green };
    case "cancelled":
      return { label: "Cancelled", bg: "#fef2f2", color: Colors.danger };
    default: // pending, confirmed
      return { label: "Pending", bg: Colors.amberBg, color: Colors.amberText };
  }
}

function StatusBadge({ status }) {
  const { label, bg, color } = statusMeta(status);
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ background: bg, color }}
    >
      {label}
    </span>
  );
}

export default function Appointments() {
  useRoleGuard(["patient", "doctor"]);
  const user = getCurrentUser();
  const isDoctor = user?.role === "doctor";

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState("active"); // "active" | "archive"

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  // Archive always shows finished (completed) consultations, regardless of
  // whatever the status dropdown happens to hold from the active view.
  const effectiveStatus = view === "archive" ? "completed" : status;

  const [appointments, setAppointments] = useState([]);
  const [count, setCount] = useState(0);
  const [doctorsById, setDoctorsById] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [cancelId, setCancelId] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [cancelSaving, setCancelSaving] = useState(false);

  const [roomNotice, setRoomNotice] = useState(null);
  const [ratingAppointment, setRatingAppointment] = useState(null);
  const [transcriptAppointment, setTranscriptAppointment] = useState(null);

  // Patient-only: how many of the 3 weekly cancellations (across every
  // doctor) they've used, so the Cancel button can be grayed out once
  // they've run out, and the refresh date can be surfaced up front.
  const [cancellationStatus, setCancellationStatus] = useState(null);

  const refreshCancellationStatus = () => {
    if (isDoctor) return;
    getCancellationStatus()
      .then(setCancellationStatus)
      .catch(() => {});
  };

  useEffect(() => {
    refreshCancellationStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDoctor]);

  const explainRoomUnavailable = (a) => {
    if (a.status === "cancelled") {
      return { title: "Appointment cancelled", message: "This appointment was cancelled, so its room is no longer available." };
    }
    const expires = new Date(`${a.room_expires_at}T00:00:00`);
    const expiresLabel = Number.isNaN(expires.getTime())
      ? a.room_expires_at
      : expires.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    return {
      title: "Room access has closed",
      message: `Room access closes 3 days after the appointment (${expiresLabel}).`,
    };
  };

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));

  useEffect(() => {
    setPage(1);
  }, [search, status, view]);

  // Doctors get a server-searched, server-paginated list. The backend only
  // supports a status filter for a patient's own appointments (no search),
  // and that list is small (one row per booking, not per patient), so the
  // patient side fetches everything matching the status and paginates
  // client-side — same as the "Other Doctors" resolution on PatientDashboard.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    const timer = setTimeout(async () => {
      try {
        if (isDoctor) {
          const data = await getDoctorAppointments({ search, status: effectiveStatus, page });
          if (!active) return;
          setAppointments(data.items ?? []);
          setCount(data.count ?? 0);
        } else {
          const items = await getPatientAppointments({ status: effectiveStatus });
          if (!active) return;
          setCount(items.length);
          setAppointments(items.slice((page - 1) * pageSize, page * pageSize));

          const missingIds = [...new Set(items.map((a) => a.doctor_id))].filter((id) => !(id in doctorsById));
          if (missingIds.length) {
            const doctors = await Promise.all(missingIds.map((id) => getDoctorById(id).catch(() => null)));
            if (!active) return;
            setDoctorsById((prev) => {
              const next = { ...prev };
              missingIds.forEach((id, i) => {
                if (doctors[i]) next[id] = doctors[i];
              });
              return next;
            });
          }
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }, isDoctor ? 350 : 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDoctor, search, effectiveStatus, page]);

  const statusLabel = useMemo(
    () => STATUS_OPTIONS.find((o) => o.value === status)?.label ?? "All Status",
    [status]
  );

  // When an appointment is cancelled, reflect the new status (and the
  // gating fields that depend on it) in the list right away instead of
  // waiting for a full re-fetch.
  const handleStatusChange = (updated) => {
    setAppointments((list) => list.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
  };

  const openCancel = (appointmentId) => {
    setCancelId(appointmentId);
    setCancelReason("");
    setRefundReason("");
    setCancelError("");
  };

  const closeCancel = () => {
    setCancelId(null);
    setCancelReason("");
    setRefundReason("");
    setCancelError("");
  };

  const submitCancel = async (e, appointment) => {
    e.preventDefault();
    setCancelSaving(true);
    setCancelError("");
    try {
      const updated = await updateAppointmentStatus(appointment.id, {
        status: "cancelled",
        reason: cancelReason,
        refund_reason: !isDoctor && appointment.is_paid ? refundReason : "",
      });
      handleStatusChange(updated);
      closeCancel();
      refreshCancellationStatus();
    } catch (err) {
      setCancelError(err.message);
    } finally {
      setCancelSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <Navbar active="appointments" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div>
          <h1 className="text-lg font-bold sm:text-xl">Appointments</h1>
          <p className="text-sm" style={{ color: Colors.textMute }}>
            {view === "archive"
              ? "Finished consultations — view past conversations, read-only."
              : isDoctor
              ? "Manage your patients appointment"
              : "View and join your upcoming appointments"}
          </p>
        </div>

        {!isDoctor && view === "active" && cancellationStatus && (
          <div
            className="mt-4 rounded-xl px-4 py-3 text-xs sm:text-sm"
            style={
              cancellationStatus.limit_reached
                ? { background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }
                : { background: "#f8fafc", border: `1px solid ${Colors.cardBorder}`, color: Colors.textMute }
            }
          >
            {cancellationStatus.limit_reached ? (
              <span className="font-medium text-red-700">
                You've used all {cancellationStatus.max} cancellations allowed this week. The Cancel and refund options are temporarily disabled until {formatLongDate(cancellationStatus.refreshes_at)}.
              </span>
            ) : (
              <span>
                You have <strong className="font-semibold text-slate-800">{cancellationStatus.remaining} of {cancellationStatus.max}</strong> cancellations left this week. Resets on <span className="font-medium text-slate-700">{formatLongDate(cancellationStatus.refreshes_at)}</span>.
              </span>
            )}
          </div>
        )}

        <div className="mt-4 inline-flex w-full max-w-xs rounded-full p-1 sm:w-auto" style={{ background: "#eef2f4" }}>
          {[
            { key: "active", label: "Appointments", Icon: Calendar },
            { key: "archive", label: "Archive", Icon: Archive },
          ].map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition sm:flex-initial"
              style={
                view === key
                  ? { background: "#fff", color: Colors.textDark, boxShadow: "0 1px 2px rgba(0,0,0,0.06)" }
                  : { color: Colors.textMute }
              }
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          {isDoctor && (
            <div className="relative flex-1">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-teal-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search patient..."
                className="w-full rounded-full border border-gray-200 bg-white py-2.5 pl-11 pr-4 text-sm text-gray-700 placeholder-gray-400 focus:border-teal-400 focus:outline-none"
              />
            </div>
          )}

          <div className="relative shrink-0" style={{ display: view === "archive" ? "none" : undefined }}>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-50 sm:w-auto"
            >
              <SlidersHorizontal size={16} />
              {statusLabel}
            </button>
            {filtersOpen && (
              <div
                className="absolute right-0 top-full z-10 mt-1 w-44 rounded-xl bg-white p-1.5 shadow-lg"
                style={{ border: `1px solid ${Colors.cardBorder}` }}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setStatus(opt.value);
                      setFiltersOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50"
                  >
                    {opt.label}
                    {status === opt.value && <Check size={14} style={{ color: Colors.green }} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div
            className="mt-5 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}
          >
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3">
          {loading ? (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading appointments…</p>
          ) : appointments.length ? (
            appointments.map((a) => {
              const doctor = !isDoctor ? doctorsById[a.doctor_id] : null;
              const displayName = isDoctor
                ? `${a.patient_first_name} ${a.patient_last_name}`.trim()
                : doctor
                ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim()
                : "Doctor";
              const displaySuffix = isDoctor && a.patient_age != null ? `, ${a.patient_age}` : "";
              const avatarSrc = isDoctor
                ? a.patient_profile_picture
                  ? resolveMediaUrl(a.patient_profile_picture)
                  : null
                : doctor?.profile_picture
                ? resolveMediaUrl(doctor.profile_picture)
                : null;
              const isCancellable = ["pending", "confirmed", "in_progress"].includes(a.status);
              const cancellationBlocked = !isDoctor && !!cancellationStatus?.limit_reached;
              const canCancel = isCancellable && !cancellationBlocked;
              const isCancelling = cancelId === a.id;
              return (
                <div
                  key={a.id}
                  className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
                  style={{ border: `1px solid ${Colors.cardBorder}` }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={displayName} src={avatarSrc} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                        {displayName}
                        {displaySuffix}
                      </p>
                      {!isDoctor && doctor?.specialization && (
                        <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                          {doctor.specialization}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                          <Calendar size={14} />
                          {formatShortDate(a.schedule_date)}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                          <Clock size={14} />
                          {formatTime(a.schedule_time)}
                        </span>
                        <span
                          className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{ background: Colors.greenTint, color: Colors.green }}
                        >
                          <Banknote size={13} />
                          {formatFee(a.consultation_fee, a.currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                    <MeetingTimer
                      scheduleDate={a.schedule_date}
                      scheduleTime={a.schedule_time}
                      durationMinutes={a.duration_minutes}
                      status={a.status}
                      meetingStartedAt={a.meeting_started_at}
                      compact
                    />
                    {isDoctor && view === "archive" && a.has_scribe_transcript ? (
                      <button
                        type="button"
                        onClick={() => setTranscriptAppointment(a)}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition hover:opacity-80"
                        style={{ background: Colors.greenTint, color: Colors.green }}
                      >
                        <ScrollText size={13} />
                        View Transcript
                      </button>
                    ) : (
                      <StatusBadge status={a.status} />
                    )}
                    <RefundStatusBadge status={a.refund_status} />
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => (isCancelling ? closeCancel() : openCancel(a.id))}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                          isCancelling
                            ? "border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {isCancelling ? "Never Mind" : "Cancel"}
                      </button>
                    )}
                    {isCancellable && cancellationBlocked && (
                      <button
                        type="button"
                        disabled
                        title={`You've used all ${cancellationStatus.max} cancellations allowed this week. Cancelling and refund requests are disabled until ${formatLongDate(cancellationStatus.refreshes_at)}.`}
                        className="cursor-not-allowed rounded-lg border px-3 py-1.5 text-xs font-medium"
                        style={{ borderColor: "#e5e7eb", color: "#9ca3af", background: "#f9fafb" }}
                      >
                        Cancel
                      </button>
                    )}
                    {a.room_available ? (
                      <Link
                        to={`/room/${a.id}`}
                        state={{ appointment: a }}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition active:scale-95"
                        style={
                          view === "archive"
                            ? { background: "#f3f4f6", color: Colors.textMute }
                            : { background: Colors.blue, color: "#fff" }
                        }
                      >
                        <DoorOpen size={13} />
                        {view === "archive" ? "View Conversation" : "Go to Room"}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRoomNotice(explainRoomUnavailable(a))}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-gray-200"
                        style={{ background: "#f3f4f6", color: "#9ca3af" }}
                      >
                        <DoorOpen size={13} />
                        Go to Room
                      </button>
                    )}
                    {view === "archive" && isDoctor && (
                      <Link
                        to={`/emr/${a.id}`}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
                        style={{ background: Colors.green }}
                      >
                        {a.has_emr ? <FileText size={13} /> : <FilePlus2 size={13} />}
                        {a.has_emr ? "View/Edit EMR" : "Create EMR"}
                      </Link>
                    )}
                    {view === "archive" && !isDoctor && a.status === "completed" && (
                      a.has_review ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
                          style={{ background: Colors.greenTint, color: Colors.green }}
                        >
                          <Star size={13} fill="currentColor" />
                          Reviewed
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRatingAppointment(a)}
                          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
                          style={{ background: "#f59e0b" }}
                        >
                          <Star size={13} />
                          Rate Doctor
                        </button>
                      )
                    )}
                  </div>

                  {isCancelling && (
                    <form
                      onSubmit={(e) => submitCancel(e, a)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm sm:basis-full"
                    >
                      <label className="block text-xs font-medium text-slate-700">
                        Reason for cancellation
                      </label>
                      <input
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        required
                        autoFocus
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                        placeholder="e.g. Patient requested reschedule"
                      />
                      {!isDoctor && a.is_paid && (
                        <RefundRequestFields
                          fee={a.consultation_fee}
                          currency={a.currency}
                          doctorName={displayName}
                          value={refundReason}
                          onChange={setRefundReason}
                        />
                      )}
                      {cancelError && <p className="mt-2 text-xs text-red-600">{cancelError}</p>}
                      <div className="mt-3.5 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={closeCancel}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={cancelSaving}
                          className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                        >
                          {cancelSaving ? "Cancelling…" : "Confirm Cancellation"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })
          ) : (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>No appointments found.</p>
          )}
        </div>

        {count > pageSize && (
          <div className="mt-5 flex items-center justify-between text-sm" style={{ color: Colors.textMute }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              <ChevronLeft size={16} />
              Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </main>

      <JoinCallModal
        open={!!roomNotice}
        title={roomNotice?.title}
        message={roomNotice?.message}
        onClose={() => setRoomNotice(null)}
      />

      <RateAppointmentModal
        open={!!ratingAppointment}
        appointmentId={ratingAppointment?.id}
        doctorName={
          ratingAppointment && doctorsById[ratingAppointment.doctor_id]
            ? `Dr. ${doctorsById[ratingAppointment.doctor_id].first_name} ${doctorsById[ratingAppointment.doctor_id].last_name}`.trim()
            : ""
        }
        onClose={() => setRatingAppointment(null)}
        onSubmitted={(review) => {
          setAppointments((list) =>
            list.map((a) => (a.id === review.appointment_id ? { ...a, has_review: true } : a))
          );
          setRatingAppointment(null);
        }}
      />

      <TranscriptModal
        open={!!transcriptAppointment}
        appointment={transcriptAppointment}
        onClose={() => setTranscriptAppointment(null)}
      />
    </div>
  );
}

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
} from "lucide-react";
import { getDoctorAppointments } from "../api/doctorAppointmentHandler";
import { resolveMediaUrl } from "../api/axios";
import AppointmentDetailModal from "../components/AppointmentDetailModal";
import MeetingTimer from "../components/MeetingTimer";
import Navbar from "../components/Navbar";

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
// list groups them into one "Pending" bucket for display/filtering, per the
// four statuses that matter to a doctor scanning the list: pending, started,
// completed, cancelled.
const STATUS_OPTIONS = [
  { value: "", label: "All Status" },
  { value: "pending,confirmed", label: "Pending" },
  { value: "in_progress", label: "Started" },
  { value: "completed", label: "Completed" },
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
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const [appointments, setAppointments] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedAppointmentId, setSelectedAppointmentId] = useState(null);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));

  useEffect(() => {
    setPage(1);
  }, [search, status]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    const timer = setTimeout(async () => {
      try {
        const data = await getDoctorAppointments({ search, status, page });
        if (!active) return;
        setAppointments(data.items ?? []);
        setCount(data.count ?? 0);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, status, page]);

  const statusLabel = useMemo(
    () => STATUS_OPTIONS.find((o) => o.value === status)?.label ?? "All Status",
    [status]
  );

  // When the modal cancels an appointment, reflect the new status (and the
  // gating fields that depend on it) in the list right away instead of
  // waiting for a full re-fetch.
  const handleStatusChange = (updated) => {
    setAppointments((list) => list.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <Navbar active="appointments" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div>
          <h1 className="text-lg font-bold sm:text-xl">Appointments</h1>
          <p className="text-sm" style={{ color: Colors.textMute }}>Manage your patients appointment</p>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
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

          <div className="relative shrink-0">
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
              const patientName = `${a.patient_first_name} ${a.patient_last_name}`.trim();
              return (
                <div
                  key={a.id}
                  className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                  style={{ border: `1px solid ${Colors.cardBorder}` }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={patientName} src={a.patient_profile_picture ? resolveMediaUrl(a.patient_profile_picture) : null} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                        {patientName}
                        {a.patient_age != null ? `, ${a.patient_age}` : ""}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                          <Calendar size={14} />
                          {formatShortDate(a.schedule_date)}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                          <Clock size={14} />
                          {formatTime(a.schedule_time)}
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
                    <StatusBadge status={a.status} />
                    <button
                      type="button"
                      onClick={() => setSelectedAppointmentId(a.id)}
                      className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
                    >
                      View Details
                    </button>
                    {a.room_available ? (
                      <Link
                        to={`/room/${a.id}`}
                        state={{ appointment: a }}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
                        style={{ background: Colors.blue }}
                      >
                        <DoorOpen size={13} />
                        Go to Room
                      </Link>
                    ) : (
                      <span
                        title="Room access has closed for this appointment"
                        className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
                        style={{ background: "#f3f4f6", color: "#9ca3af" }}
                      >
                        <DoorOpen size={13} />
                        Go to Room
                      </span>
                    )}
                  </div>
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

      {selectedAppointmentId && (
        <AppointmentDetailModal
          appointmentId={selectedAppointmentId}
          onClose={() => setSelectedAppointmentId(null)}
          onStatusChange={handleStatusChange}
        />
      )}
    </div>
  );
}

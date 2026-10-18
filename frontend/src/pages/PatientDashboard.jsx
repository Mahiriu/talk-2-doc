import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  ClipboardCheck,
  Clock,
  DoorOpen,
  MapPin,
  NotebookPen,
  Pill,
  ReceiptText,
  Search,
  Star,
  Stethoscope,
} from "lucide-react";

import { getPatientAppointments, getCancellationStatus } from "../api/patientAppointmentHandler";
import { searchDoctors } from "../api/doctorAppointmentHandler";
import { listMyEmr, listPrescriptions } from "../api/emrHandler";
import { getCurrentUser, getMyDeletionRequest } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useQuery } from "@tanstack/react-query";
import { AUTO_REFRESH_MS, userKey } from "../api/queryClient";
import { useOnlineDoctors } from "../hooks/usePresence";
import DashboardSearch from "../components/DashboardSearch";
import MeetingTimer from "../components/MeetingTimer";
import JoinCallModal from "../components/JoinCallModal";
import DeletionBlockedModal from "../components/DeletionBlockedModal";
import { PresenceDot, PresenceLabel } from "../components/PresenceBadge";

// `room_available` (from AppointmentOutSchema) is the backend's "can this
// consultation room be opened" signal, so it gates the button rather than
// re-deriving status/time logic here. This explains a "no" to the patient.
function explainRoomUnavailable(a) {
  if (a.status === "cancelled" || a.status === "canceled_refunded") {
    return {
      title: "Appointment cancelled",
      message: "This appointment was cancelled, so the room is no longer available.",
    };
  }
  if (a.status === "pending_confirmation") {
    return {
      title: "Awaiting Doctor Confirmation",
      message: a.is_reschedule
        ? "Your reschedule request is currently awaiting doctor review. The room will be available once accepted."
        : "You cannot access the room until your doctor has accepted the appointment request.",
    };
  }
  if (a.status === "cancellation_requested") {
    return {
      title: "Cancellation requested",
      message: "Cancellation request is being reviewed by the clinic.",
    };
  }
  if (a.status === "completed") {
    return {
      title: "Session has ended",
      message: "This consultation has already ended. You can no longer join this call.",
    };
  }
  return {
    title: "Room not available yet",
    message: "The room opens once your doctor has confirmed the appointment.",
  };
}

// The API returns schedule_date + schedule_time as separate fields (no
// combined timestamp), so this combines them into a real Date to sort by.
function appointmentDateTime(a) {
  if (!a?.schedule_date) return null;
  const d = new Date(`${a.schedule_date}T${a.schedule_time || "00:00:00"}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDay(date) {
  return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
}

function formatClock(date) {
  return date ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}

const isLive = (a) => a.status === "in_progress" || Boolean(a.meeting_started_at) || Boolean(a.doctor_in_call);

const Colors = {
  green: "#16a34a",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  tealDeep: "#0f766e",
  tealTint: "#ccfbf1",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  panel: "#f8fafc",
  danger: "#dc2626",
};

const card = "rounded-2xl bg-white p-4 shadow-sm sm:p-5";

// Colors for the .t2d-pulse-btn buttons (index.css): solid at rest, white
// with a colored border, text and pulsing ring on hover.
const PULSE = {
  book: { "--btn-bg": "#14b8a6", "--btn-fg": "#fff", "--btn-hover-fg": "#0f766e", "--btn-hover-border": "#16a34a", "--btn-pulse": "rgba(13, 148, 136, 0.45)" },
  room: { "--btn-bg": "#2563eb", "--btn-fg": "#fff", "--btn-hover-fg": "#2563eb", "--btn-hover-border": "#2563eb", "--btn-pulse": "rgba(37, 99, 235, 0.45)" },
  cancel: { "--btn-hover-fg": "#dc2626", "--btn-hover-border": "#dc2626", "--btn-pulse": "rgba(220, 38, 38, 0.4)" },
};

// Stands in for a list that has not loaded yet. One shared empty array (not a
// new [] each render), so memos that depend on it don't rerun for nothing.
const NONE = [];
const cardStyle = { border: `1px solid ${Colors.cardBorder}` };

// Preview counts — the full lists live on Appointments, Profile and
// PatientOverview; the dashboard only shows the next few of each.
const UPCOMING_PREVIEW = 4;
const ATTENTION_PREVIEW = 4;
const RECORDS_PREVIEW = 3;

const STATUS_CHIPS = {
  confirmed: { label: "Confirmed", className: "bg-green-50 text-green-700 border-green-200" },
  in_progress: { label: "In progress", className: "bg-blue-50 text-blue-700 border-blue-200" },
  pending_confirmation: { label: "Pending Confirmation", className: "bg-amber-50 text-amber-700 border-amber-200" },
  reschedule_pending: { label: "Reschedule Pending", className: "bg-amber-50 text-amber-700 border-amber-200" },
  cancellation_requested: { label: "Cancellation Pending", className: "bg-red-50 text-red-700 border-red-200" },
};

const TONE_STYLES = {
  amber: { background: "#fef3c7", color: "#b45309" },
  red: { background: "#fee2e2", color: Colors.danger },
  blue: { background: "#dbeafe", color: "#1d4ed8" },
  teal: { background: Colors.tealTint, color: Colors.tealDeep },
};

// Small outline buttons on the dashboard's lists (View, Notes, prescriptions):
// on hover they fill with teal and their text and icon turn white (the teal
// ring that pulses out is the app-wide one in index.css).
const TEAL_HOVER =
  "transition-colors hover:border-teal-600 hover:bg-teal-600 hover:text-white focus-visible:border-teal-600 focus-visible:bg-teal-600 focus-visible:text-white focus-visible:outline-none";

function StatusChip({ a }) {
  const key = a.status === "pending_confirmation" && a.is_reschedule ? "reschedule_pending" : a.status;
  const chip = STATUS_CHIPS[key];
  if (!chip) return null;
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${chip.className}`}>
      {chip.label}
    </span>
  );
}

function mapDoctor(doctor) {
  return {
    id: doctor.id,
    name: `Dr. ${doctor.first_name} ${doctor.last_name}`.trim(),
    credentials: doctor.credentials || "MD",
    field: doctor.specialization || "General Medicine",
    location: doctor.practice_location || "Location not set",
    photoUrl: doctor.profile_picture ? resolveMediaUrl(doctor.profile_picture) : "",
    isOnline: Boolean(doctor.is_online),
  };
}

// A medical record's doctor, always shown as "Dr. Name".
const recordDoctorName = (r) => (r.doctor_name ? `Dr. ${r.doctor_name.replace(/^Dr\.?\s*/i, "")}` : "Your doctor");

// What /doctor-info and /patient-booking expect in their route state.
const doctorState = (d) => ({ doctor: { id: d.id, name: d.name, credentials: d.credentials, specialty: d.field } });

function nicknames(name) {
  if (!name) return "";
  const parts = name.split(" ").filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

function avatarColors(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

// `online` is the doctor's activity status, shown as a dot on the avatar.
function Avatar({ name, photoUrl, online, size = "h-10 w-10" }) {
  // A photo that fails to load falls back to the initials, not a broken image.
  const [failedUrl, setFailedUrl] = useState(null);
  const showPhoto = photoUrl && failedUrl !== photoUrl;
  return (
    <span className={`relative ${size} shrink-0`}>
      {showPhoto ? (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setFailedUrl(photoUrl)}
          className={`${size} rounded-full object-cover`}
        />
      ) : (
        <span
          className={`flex ${size} items-center justify-center rounded-full text-xs font-semibold`}
          style={{ background: avatarColors(name), color: "#374151" }}
        >
          {nicknames(name)}
        </span>
      )}
      <PresenceDot online={online} size="h-3 w-3" />
    </span>
  );
}

function SectionHeader({ title, to, linkLabel = "See all" }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold" style={{ color: Colors.textDark }}>
        {title}
      </h2>
      {to && (
        <Link to={to} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-teal-700 hover:underline">
          {linkLabel}
          <ChevronRight size={15} />
        </Link>
      )}
    </div>
  );
}

function EmptyNote({ children }) {
  return (
    <p className="py-5 text-center text-sm" style={{ color: Colors.textMute }}>
      {children}
    </p>
  );
}

function GlanceTile({ icon, label, value, sub }) {
  return (
    <div className="flex items-center gap-3 rounded-xl p-3" style={{ background: Colors.panel }}>
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
        style={{ background: Colors.tealTint, color: Colors.tealDeep }}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs" style={{ color: Colors.textMute }}>
          {label}
        </p>
        <p className="text-base font-bold leading-tight" style={{ color: Colors.textDark }}>
          {value}
        </p>
        {sub && (
          <p className="truncate text-xs" style={{ color: Colors.textMute }}>
            {sub}
          </p>
        )}
      </div>
    </div>
  );
}

// "Go to Room" in its two states: a real link when the room can be opened,
// otherwise a muted button that explains why not.
function RoomButton({ a, onBlocked, large = false }) {
  const size = large ? "px-5 py-2.5 text-sm" : "px-3 py-1.5 text-xs";
  if (a.room_available) {
    return (
      <Link
        to={`/room/${a.id}`}
        state={{ appointment: a }}
        className={`t2d-pulse-btn group inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold active:scale-95 ${size}`}
        style={PULSE.room}
      >
        <DoorOpen size={large ? 16 : 13} />
        Go to Room
        {isLive(a) && (
          <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-xs font-bold leading-none group-hover:bg-blue-100 group-focus-visible:bg-blue-100">
            Live
          </span>
        )}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onBlocked(a)}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-500 transition hover:bg-slate-100 ${size}`}
    >
      <DoorOpen size={large ? 16 : 13} />
      Go to Room
    </button>
  );
}

export default function PatientDashboard() {
  useRoleGuard(["patient"]);
  const navigate = useNavigate();

  const user = getCurrentUser();
  const firstName = user?.first_name?.trim() || "Patient";

  // The dashboard's data comes from the shared cache (api/queryClient.js):
  // coming back to the dashboard shows the last data at once and refreshes
  // it quietly, instead of starting from "Loading…" every visit.
  const me = userKey(user);

  // Appointments: the first page of each tab is plenty for a dashboard, and
  // `count` still gives the true totals. Refreshed every few seconds while
  // the tab is visible, so a doctor's accept, reschedule or cancellation
  // shows up without a manual reload.
  const appointmentsQuery = useQuery({
    queryKey: [...me, "patient-dashboard", "appointments"],
    queryFn: async () => {
      const [upcoming, soon, archived, cancelledPage, cancellations] = await Promise.all([
        getPatientAppointments({ tab: "upcoming", page: 1 }),
        getPatientAppointments({ tab: "soon", page: 1 }),
        getPatientAppointments({ tab: "archive", page: 1 }),
        getPatientAppointments({ tab: "cancelled", page: 1 }),
        getCancellationStatus().catch(() => null),
      ]);
      return {
        // Active = everything still ahead of the patient (the Appointments
        // page's Upcoming + Soon tabs), soonest first.
        active: [...upcoming.items, ...soon.items],
        activeCount: upcoming.count + soon.count,
        archive: archived.items,
        cancelled: cancelledPage.items,
        cancellationStatus: cancellations,
      };
    },
    refetchInterval: AUTO_REFRESH_MS,
  });
  const active = appointmentsQuery.data?.active ?? NONE;
  const activeCount = appointmentsQuery.data?.activeCount ?? 0;
  const archive = appointmentsQuery.data?.archive ?? NONE;
  const cancelled = appointmentsQuery.data?.cancelled ?? NONE;
  const cancellationStatus = appointmentsQuery.data?.cancellationStatus ?? null;
  const loading = appointmentsQuery.isPending;
  // A failed background refresh keeps what is already on screen.
  const error = appointmentsQuery.data ? "" : appointmentsQuery.error?.message || "";

  // What the patient's doctors have written for them, each with its
  // prescriptions. Independent of the appointments, so a failure here only
  // empties this one card.
  const recordsQuery = useQuery({
    queryKey: [...me, "patient-dashboard", "records"],
    queryFn: async () => {
      const latest = ((await listMyEmr()) ?? []).slice(0, RECORDS_PREVIEW);
      const prescriptions = await Promise.all(latest.map((e) => listPrescriptions(e.id).catch(() => [])));
      return latest.map((e, i) => ({ ...e, prescriptions: prescriptions[i] ?? [] }));
    },
  });
  const records = recordsQuery.data ?? NONE;
  const recordsLoading = recordsQuery.isPending;

  // Every doctor on Talk2Doc (public, so not tied to the account).
  const doctorsQuery = useQuery({
    queryKey: ["doctors", "dashboard-list"],
    queryFn: async () => ((await searchDoctors({})).items ?? []).map(mapDoctor),
  });
  const doctors = doctorsQuery.data ?? NONE;
  const doctorsLoading = doctorsQuery.isPending;

  const [callNotice, setCallNotice] = useState(null);
  const [deletionRequest, setDeletionRequest] = useState(null);
  const [showDeletionBlockedModal, setShowDeletionBlockedModal] = useState(false);
  // "Now" as of opening the dashboard — read once, so rendering stays pure.
  const [now] = useState(() => Date.now());

  useEffect(() => {
    getMyDeletionRequest()
      .then(setDeletionRequest)
      .catch(() => {});
  }, []);

  // Activity status. Every doctor arrives with it as of page load; the poll
  // keeps the dots current while the dashboard stays open. Until its first
  // result lands, fall back to what came with the doctor or the appointment.
  const doctorsById = useMemo(() => Object.fromEntries(doctors.map((d) => [d.id, d])), [doctors]);
  const onlineIds = useOnlineDoctors([...doctors.map((d) => d.id), ...active.map((a) => a.doctor_id)]);
  const isDoctorOnline = (doctorId, fallback) => (onlineIds ? onlineIds.has(doctorId) : Boolean(fallback));

  const doctorOf = (a) => {
    const doctor = doctorsById[a.doctor_id];
    return {
      name: doctor?.name || (a.doctor_name ? `Dr. ${a.doctor_name}` : "Doctor"),
      field: doctor?.field || a.consultation_type || "Consultation",
      photoUrl: doctor?.photoUrl || (a.doctor_profile_picture ? resolveMediaUrl(a.doctor_profile_picture) : ""),
      online: isDoctorOnline(a.doctor_id, doctor?.isOnline ?? a.doctor_is_online),
    };
  };

  // The consultation to put front and centre: one that is live right now,
  // otherwise the soonest confirmed one that hasn't ended yet.
  const next = useMemo(() => {
    const notOver = (a) => {
      const start = appointmentDateTime(a);
      return start && start.getTime() + (a.duration_minutes || 30) * 60000 >= now;
    };
    return active.find(isLive) || active.find((a) => a.status === "confirmed" && notOver(a)) || null;
  }, [active, now]);

  // Things waiting on someone — a doctor's decision, an admin's refund
  // review, or the patient's own rating.
  const attention = useMemo(() => {
    const items = [];
    active.forEach((a) => {
      const who = a.doctor_name ? `Dr. ${a.doctor_name}` : "your doctor";
      const when = formatDay(appointmentDateTime(a));
      if (a.status === "pending_confirmation" && a.is_reschedule) {
        items.push({
          key: `reschedule-${a.id}`,
          Icon: CalendarClock,
          tone: "amber",
          title: `Reschedule request sent to ${who}`,
          text: "Your original time stays booked until the doctor accepts the new one.",
          to: "/appointments",
          action: "View",
        });
      } else if (a.status === "pending_confirmation") {
        items.push({
          key: `pending-${a.id}`,
          Icon: Clock,
          tone: "amber",
          title: `Waiting for ${who} to confirm your ${when} booking`,
          text: "If it isn't confirmed within 24 hours, the request expires and a refund is requested for you.",
          to: "/appointments",
          action: "View",
        });
      } else if (a.status === "cancellation_requested") {
        items.push({
          key: `cancel-${a.id}`,
          Icon: AlertCircle,
          tone: "red",
          title: `Cancellation of your ${when} appointment is under review`,
          text: `${who} will approve or decline your request.`,
          to: "/appointments",
          action: "View",
        });
      }
    });
    cancelled
      .filter((a) => a.refund_status === "pending")
      .forEach((a) =>
        items.push({
          key: `refund-${a.id}`,
          Icon: ReceiptText,
          tone: "blue",
          title: `Refund for your ${formatDay(appointmentDateTime(a))} appointment is being reviewed`,
          text: "An admin is checking the request. You'll get a notification with the result.",
          to: "/appointments?tab=cancelled",
          action: "View",
        })
      );
    archive
      .filter((a) => !a.has_review)
      .forEach((a) =>
        items.push({
          key: `rate-${a.id}`,
          Icon: Star,
          tone: "teal",
          title: `Rate your visit with ${a.doctor_name ? `Dr. ${a.doctor_name}` : "your doctor"}`,
          text: "Your rating helps other patients choose a doctor.",
          to: "/appointments?tab=archive",
          action: "Rate",
        })
      );
    return items;
  }, [active, cancelled, archive]);

  const refundsInReview = cancelled.filter((a) => a.refund_status === "pending").length;
  const upcomingRows = active.filter((a) => a.id !== next?.id).slice(0, UPCOMING_PREVIEW);

  // "Available doctors" lists only the ones online right now.
  const onlineDoctors = useMemo(
    () => doctors.filter((d) => (onlineIds ? onlineIds.has(d.id) : d.isOnline)),
    [doctors, onlineIds]
  );

  const handleBookDoctor = (d) => {
    if (deletionRequest && (deletionRequest.status === "pending" || deletionRequest.status === "approved")) {
      setShowDeletionBlockedModal(true);
      return;
    }
    navigate("/patient-booking", { state: doctorState(d) });
  };

  const handleBlockedRoom = (a) => setCallNotice(explainRoomUnavailable(a));

  // The search bar finds doctors, and only doctors: each result shows the
  // doctor's photo (or initials) and opens their information page.
  const searchItems = useMemo(
    () =>
      doctors.map((d) => ({
        label: d.name,
        hint: `${d.field} · ${d.location}`,
        keywords: "doctor",
        to: "/doctor-info",
        state: doctorState(d),
        avatar: { photoUrl: d.photoUrl, initials: nicknames(d.name), color: avatarColors(d.name) },
        group: "Doctors",
      })),
    [doctors]
  );

  // Whatever the patient typed can always be taken to the full doctor
  // directory, which searches every doctor's name and specialization.
  const searchAllDoctors = useCallback(
    (typed) => ({
      label: `Search all doctors for “${typed}”`,
      hint: "Find a doctor › name or specialization",
      to: `/find-doctors?q=${encodeURIComponent(typed)}`,
      Icon: Search,
    }),
    []
  );

  const nextDoctor = next ? doctorOf(next) : null;
  const nextStart = next ? appointmentDateTime(next) : null;

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-white to-teal-100/40" style={{ color: Colors.textDark }}>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-2xl font-bold leading-tight sm:text-3xl">
            <span style={{ color: Colors.green }}>Welcome back</span>, {firstName}
          </h1>
          <button
            onClick={() => navigate("/find-doctors")}
            className="t2d-pulse-btn inline-flex items-center justify-center gap-2 self-start rounded-lg px-5 py-2.5 text-sm font-semibold shadow-sm active:scale-95 sm:self-auto"
            style={PULSE.book}
          >
            <CalendarPlus size={16} />
            Book Appointment
          </button>
        </div>

        <div className="mb-5">
          <DashboardSearch
            role="patient"
            items={searchItems}
            fallback={searchAllDoctors}
            builtIn={false}
            idleHint="Type a doctor's name or specialization."
            placeholder="Search doctors by name or specialization…"
          />
        </div>

        {error && (
          <div
            className="mb-5 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}
          >
            {error}
          </div>
        )}

        {/* Next consultation — the one thing most patients open the app for.
            data-guide attributes on this page mark what the User Guide tour
            points at (see constants/userGuide.js). */}
        <section data-guide="dashboard-next" className={`${card} mb-5`} style={cardStyle}>
          <SectionHeader title="Your next consultation" />
          {loading ? (
            <EmptyNote>Loading your appointments…</EmptyNote>
          ) : next ? (
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={nextDoctor.name} photoUrl={nextDoctor.photoUrl} online={nextDoctor.online} size="h-14 w-14" />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-base font-semibold">{nextDoctor.name}</p>
                    <PresenceLabel online={nextDoctor.online} />
                  </div>
                  <p className="truncate text-sm" style={{ color: Colors.textMute }}>
                    {nextDoctor.field}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" style={{ color: Colors.textMute }}>
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar size={14} />
                      {nextStart?.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={14} />
                      {formatClock(nextStart)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-3 lg:items-end">
                <div className="flex flex-wrap items-center gap-2">
                  <MeetingTimer
                    scheduleDate={next.schedule_date}
                    scheduleTime={next.schedule_time}
                    durationMinutes={next.duration_minutes}
                    status={next.status}
                    meetingStartedAt={next.meeting_started_at}
                    compact
                  />
                  <StatusChip a={next} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RoomButton a={next} onBlocked={handleBlockedRoom} large />
                  <Link
                    to="/appointments"
                    className="t2d-pulse-btn inline-flex items-center justify-center whitespace-nowrap rounded-lg border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 active:scale-95"
                    style={PULSE.cancel}
                  >
                    Reschedule or cancel
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm" style={{ color: Colors.textMute }}>
                {active.length
                  ? "None of your bookings are confirmed yet. You'll see the next one here as soon as a doctor accepts."
                  : "You have no consultation scheduled. Find a doctor and book a time that suits you."}
              </p>
              <Link
                to="/find-doctors"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-600 px-4 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50"
              >
                <Stethoscope size={15} />
                Find a doctor
              </Link>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <section className={card} style={cardStyle}>
              <SectionHeader title="Upcoming appointments" to="/appointments" />
              {loading ? (
                <EmptyNote>Loading appointments…</EmptyNote>
              ) : upcomingRows.length ? (
                <ul className="divide-y divide-slate-100">
                  {upcomingRows.map((a) => {
                    const doctor = doctorOf(a);
                    const start = appointmentDateTime(a);
                    return (
                      <li key={a.id} className="flex flex-col gap-2.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar name={doctor.name} photoUrl={doctor.photoUrl} online={doctor.online} />
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <p className="truncate text-sm font-semibold">{doctor.name}</p>
                              <PresenceLabel online={doctor.online} />
                            </div>
                            <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                              {formatDay(start)}, {formatClock(start)} · {doctor.field}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                          <StatusChip a={a} />
                          <RoomButton a={a} onBlocked={handleBlockedRoom} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyNote>{next ? "No other appointments after your next one." : "No upcoming appointments."}</EmptyNote>
              )}
            </section>


            {/* Doctors who are online right now. The list scrolls inside its
                card (thin green scrollbar, t2d-scroll in index.css) so a busy
                hour doesn't push the rest of the dashboard down. */}
            <section className={card} style={cardStyle}>
              <SectionHeader title="Available doctors" to="/find-doctors" />
              {doctorsLoading ? (
                <EmptyNote>Loading doctors…</EmptyNote>
              ) : onlineDoctors.length ? (
                <ul className="t2d-scroll max-h-72 divide-y divide-slate-100 overflow-y-auto pr-2">
                  {onlineDoctors.map((d) => (
                    <li key={d.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={d.name} photoUrl={d.photoUrl} online />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-semibold">{d.name}</p>
                            <PresenceLabel online />
                          </div>
                          <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                            {d.field}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-xs" style={{ color: Colors.textMute }}>
                            <MapPin size={12} className="shrink-0" />
                            {d.location}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 sm:shrink-0">
                        <button
                          onClick={() => navigate("/doctor-info", { state: doctorState(d) })}
                          className="flex-1 rounded-lg bg-slate-200 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-300 sm:flex-none"
                        >
                          View Info
                        </button>
                        <button
                          onClick={() => handleBookDoctor(d)}
                          className="flex-1 rounded-lg px-4 py-2 text-xs font-medium text-white transition active:scale-95 sm:flex-none"
                          style={{ background: Colors.blue }}
                        >
                          Book Now
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyNote>No online doctors currently.</EmptyNote>
              )}
            </section>

            <section data-guide="dashboard-attention" className={card} style={cardStyle}>
              <SectionHeader title="Updates & Reminders" />
              {loading ? (
                <EmptyNote>Loading…</EmptyNote>
              ) : attention.length ? (
                <ul className="space-y-2">
                  {attention.slice(0, ATTENTION_PREVIEW).map((item) => (
                    <li
                      key={item.key}
                      className="flex flex-col gap-2 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                      style={{ background: Colors.panel }}
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                          style={TONE_STYLES[item.tone]}
                        >
                          <item.Icon size={16} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{item.title}</p>
                          <p className="text-xs leading-relaxed" style={{ color: Colors.textMute }}>
                            {item.text}
                          </p>
                        </div>
                      </div>
                      <Link
                        to={item.to}
                        className={`inline-flex shrink-0 items-center justify-center self-end rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 sm:self-auto ${TEAL_HOVER}`}
                      >
                        {item.action}
                      </Link>
                    </li>
                  ))}
                  {attention.length > ATTENTION_PREVIEW && (
                    <li className="pt-1 text-center text-xs" style={{ color: Colors.textMute }}>
                      +{attention.length - ATTENTION_PREVIEW} more in{" "}
                      <Link to="/appointments" className="font-medium text-teal-700 hover:underline">
                        My Appointments
                      </Link>
                    </li>
                  )}
                </ul>
              ) : (
                <EmptyNote>You're all caught up. Nothing is waiting on you or your doctors.</EmptyNote>
              )}
            </section>
          </div>

          <aside className="space-y-5">
            <section className={card} style={cardStyle}>
              <SectionHeader title="Your Overview" />
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
                <GlanceTile
                  icon={<ClipboardCheck size={18} />}
                  label="Upcoming appointments"
                  value={loading ? "—" : activeCount}
                />
                <GlanceTile
                  icon={<CalendarClock size={18} />}
                  label="Cancellations left this month"
                  value={cancellationStatus ? `${cancellationStatus.remaining} of ${cancellationStatus.max}` : "—"}
                  sub={
                    cancellationStatus?.refreshes_at
                      ? `Resets ${formatDay(new Date(`${String(cancellationStatus.refreshes_at).slice(0, 10)}T00:00:00`))}`
                      : undefined
                  }
                />
                <GlanceTile
                  icon={<ReceiptText size={18} />}
                  label="Refunds in review"
                  value={loading ? "—" : refundsInReview}
                />
              </div>
            </section>

            <section data-guide="dashboard-records" className={card} style={cardStyle}>
              <SectionHeader title="Latest from your doctors" to="/patient-profile?tab=notes" />
              {recordsLoading ? (
                <EmptyNote>Loading…</EmptyNote>
              ) : records.length ? (
                <ul className="space-y-2.5">
                  {records.map((r) => (
                    <li key={r.id} className="rounded-xl p-3" style={{ background: Colors.panel }}>
                      {/* The doctor who wrote it, with their photo (from the
                          doctor list; initials if they are no longer listed). */}
                      <div className="flex items-start gap-2.5">
                        <Avatar
                          name={recordDoctorName(r)}
                          photoUrl={doctorsById[r.doctor_id]?.photoUrl}
                          online={isDoctorOnline(r.doctor_id, doctorsById[r.doctor_id]?.isOnline)}
                          size="h-9 w-9"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 truncate text-sm font-semibold">{recordDoctorName(r)}</p>
                            <span className="shrink-0 text-xs" style={{ color: Colors.textMute }}>
                              {formatDay(new Date(r.visit_date ? `${r.visit_date}T00:00:00` : r.created_at))}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed" style={{ color: Colors.textMute }}>
                            {r.diagnosis || r.chief_complaint || "Consultation notes"}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Link
                          to="/patient-profile?tab=notes"
                          className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 ${TEAL_HOVER}`}
                        >
                          <NotebookPen size={13} />
                          Notes
                        </Link>
                        {r.prescriptions.length > 0 && (
                          <Link
                            to="/patient-profile?tab=prescription"
                            className={`inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-700 ${TEAL_HOVER}`}
                          >
                            <Pill size={13} />
                            {r.prescriptions.length} {r.prescriptions.length === 1 ? "prescription" : "prescriptions"}
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyNote>Notes and prescriptions from your doctors will appear here after your first consultation.</EmptyNote>
              )}
            </section>
          </aside>
        </div>
      </main>

      <JoinCallModal
        open={!!callNotice}
        title={callNotice?.title}
        message={callNotice?.message}
        onClose={() => setCallNotice(null)}
      />

      <DeletionBlockedModal
        open={showDeletionBlockedModal}
        onClose={() => setShowDeletionBlockedModal(false)}
        scheduledDate={deletionRequest?.scheduled_deletion_date}
      />
    </div>
  );
}

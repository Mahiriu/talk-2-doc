import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  ClipboardList,
  ChevronRight,
  ClipboardCheck,
  DoorOpen,
  FilePlus2,
  Inbox,
  Loader2,
  Star,
  Wallet,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  Tooltip,
  Cell,
} from "recharts";
import { getDoctorDashboard, getDoctorAppointments, acceptAppointment } from "../api/doctorAppointmentHandler";
import {
  getMyDoctorProfile,
  getMyLicenses,
  getMyVerificationDocuments,
  getMyVerificationHistory,
} from "../api/doctorProfileHandler";
import { getMyEarnings } from "../api/paymentHandler";
import { listMyPatients } from "../api/emrHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AUTO_REFRESH_MS, userKey } from "../api/queryClient";
import { useAppointmentPresence } from "../hooks/usePresence";
import { getVerificationSteps } from "../utils/verificationSteps";
import ListingStatusCard from "../components/ListingStatusCard";
import { resolveMediaUrl } from "../api/axios";
import DashboardSearch from "../components/DashboardSearch";
import DoctorEarningsPanel from "../components/DoctorEarningsPanel";
import MeetingTimer from "../components/MeetingTimer";
import VerificationStepsSummary from "../components/VerificationStepsSummary";
import { PresenceDot, PresenceLabel } from "../components/PresenceBadge";
import { useTheme } from "../hooks/useTheme";

const DocDash = {
  green: "#16a34a",
  greenSoft: "#34d399",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  tealDeep: "#0f766e",
  tealTint: "#ccfbf1",
  page: "#f7f9fb",
  panel: "#f8fafc",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
};

const card = "rounded-2xl bg-white p-4 shadow-sm sm:p-5";

// Stand-ins for data that has not loaded yet. Shared constants (not new ones
// each render), so memos that depend on them don't rerun for nothing.
const NONE = [];
const EMPTY_STATS = {};

// Weekly patients chart, by mode. Chart libraries take colors as values, so
// dark mode is decided here rather than in dark-theme.css: magenta bars on
// the gray chart container (t2d-chart-card). The magenta was checked against
// that gray with the dataviz palette validator.
const CHART_COLORS = {
  light: { bar: DocDash.greenSoft, tick: DocDash.teal, cursor: "rgba(52,211,153,0.08)" },
  dark: { bar: "#e0399b", tick: "#c3cfe6", cursor: "rgba(224,57,155,0.12)" },
};
const cardStyle = { border: `1px solid ${DocDash.cardBorder}` };

// How many waiting items the dashboard lists before pointing at Appointments.
const ACTION_PREVIEW = 5;
// A booking request the doctor doesn't answer expires this long after it was made.
const REQUEST_TTL_HOURS = 24;

const TONE_STYLES = {
  amber: { background: "#fef3c7", color: "#b45309" },
  red: { background: "#fee2e2", color: DocDash.danger },
  teal: { background: DocDash.tealTint, color: DocDash.tealDeep },
};

function nicknNames(name) {
  return (name || "?")
    .split(" ")
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

// For avatar colors / mga users na walang pfp
function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
}

function formatMoney(amount, currency = "PHP") {
  const symbol = currency === "PHP" ? "₱" : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

// schedule_date + schedule_time arrive as separate fields.
function slotDate(dateStr, timeStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T${timeStr || "00:00:00"}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatSlot(dateStr, timeStr) {
  const d = slotDate(dateStr, timeStr);
  if (!d) return "";
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

const patientName = (a) => `${a.patient_first_name || ""} ${a.patient_last_name || ""}`.trim() || "Patient";

function SectionHeader({ title, to, children }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold" style={{ color: DocDash.textDark }}>
        {title}
      </h2>
      {children}
      {to && (
        <Link to={to} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-teal-700 hover:underline">
          See all
          <ChevronRight size={15} />
        </Link>
      )}
    </div>
  );
}

function EmptyNote({ children }) {
  return (
    <p className="py-5 text-center text-sm" style={{ color: DocDash.textMute }}>
      {children}
    </p>
  );
}

// Statistical card. `to` makes the whole tile a shortcut to where that
// number comes from.
function StatCard({ label, value, sub, icon, to }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium leading-snug sm:text-sm" style={{ color: DocDash.textMute }}>
          {label}
        </span>
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{ background: DocDash.greenTint, color: DocDash.green }}
        >
          {icon}
        </span>
      </div>
      <div className="mt-2 text-xl font-bold sm:text-2xl" style={{ color: DocDash.textDark }}>
        {value}
      </div>
      <div className="mt-1 truncate text-xs" style={{ color: DocDash.textMute }}>
        {sub}
      </div>
    </>
  );
  const className = "block rounded-2xl bg-white p-3.5 shadow-sm sm:p-4";
  if (to) {
    return (
      <Link to={to} className={`${className} transition hover:bg-slate-50`} style={cardStyle}>
        {body}
      </Link>
    );
  }
  return (
    <div className={className} style={cardStyle}>
      {body}
    </div>
  );
}

function StatusBadge({ status }) {
  const confirmed = status === "Confirmed";
  return (
    <span
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium"
      style={{
        background: confirmed ? DocDash.greenTint : DocDash.amberBg,
        color: confirmed ? DocDash.green : DocDash.amberText,
      }}
    >
      {status}
    </span>
  );
}

function ToolTips({ active, payload, label, unit }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div
      className="rounded-lg bg-white px-3 py-1.5 text-xs shadow-md"
      style={{ border: `1px solid ${DocDash.cardBorder}` }}
    >
      <div className="font-semibold" style={{ color: DocDash.textDark }}>
        {label}
      </div>
      <div style={{ color: DocDash.textMute }}>
        {payload[0].value.toLocaleString()}
        {unit === "pts" ? " patients" : ""}
      </div>
    </div>
  );
}

// Small filler shown inside a chart's fixed-height box while loading or empty.
function ChartMessage({ children }) {
  return (
    <div className="flex h-full w-full items-center justify-center text-xs" style={{ color: DocDash.textMute }}>
      {children}
    </div>
  );
}

// Main component
export default function DoctorDashboard() {
  useRoleGuard(["doctor"]);
  const user = getCurrentUser();
  const firstName = user?.first_name?.trim() || "Doctor";

  const [verificationSteps, setVerificationSteps] = useState(null);
  const queryClient = useQueryClient();

  // The dashboard's data comes from the shared cache (api/queryClient.js):
  // coming back shows the last data at once and refreshes it quietly.
  const me = userKey(user);

  // Today's numbers, the weekly chart and today's appointments. Refreshed
  // every few seconds while the tab is visible, so new bookings show up
  // without a manual reload.
  const summaryQuery = useQuery({
    queryKey: [...me, "doctor-dashboard", "summary"],
    queryFn: getDoctorDashboard,
    refetchInterval: AUTO_REFRESH_MS,
  });
  const stats = summaryQuery.data?.stats ?? EMPTY_STATS;
  const weekly = summaryQuery.data?.weekly_patients ?? NONE;
  const appointments = summaryQuery.data?.appointments ?? NONE; // today's
  const loading = summaryQuery.isPending;
  // A failed background refresh keeps what is already on screen.
  const error = summaryQuery.data ? "" : summaryQuery.error?.message || "";

  // Everything still ahead (the Appointments page's Today and Upcoming) and finished
  // consultations — what "Pending Actions" is built from. The first page of
  // each is plenty for a dashboard, but a request for a later date can sit
  // past Upcoming's first page, so what's waiting for an answer is asked for
  // too. Any of these can fail on its own (e.g. for a doctor who isn't verified
  // yet) without taking the rest of the page down.
  const queueKey = [...me, "doctor-dashboard", "queue"];
  const queueQuery = useQuery({
    queryKey: queueKey,
    queryFn: async () => {
      const empty = { items: [] };
      const [upcoming, awaitingAnswer, archived] = await Promise.all([
        getDoctorAppointments({ tab: "upcoming" }).catch(() => empty),
        getDoctorAppointments({ status: "pending_confirmation,cancellation_requested" }).catch(() => empty),
        getDoctorAppointments({ tab: "archive" }).catch(() => empty),
      ]);
      const firstPage = upcoming.items ?? [];
      const shown = new Set(firstPage.map((a) => a.id));
      // That list comes latest date first; reversed, everything runs soonest first.
      const later = (awaitingAnswer.items ?? []).filter((a) => !shown.has(a.id)).reverse();
      return { active: [...firstPage, ...later], archive: archived.items ?? [] };
    },
    refetchInterval: AUTO_REFRESH_MS,
  });
  const active = queueQuery.data?.active ?? NONE;
  const archive = queueQuery.data?.archive ?? NONE;
  const queueLoading = queueQuery.isPending;
  const [acceptingId, setAcceptingId] = useState(null);
  const [actionError, setActionError] = useState("");

  // Non-critical extras: rating, this month's earnings, and the patient list
  // the search bar can look through. A failure leaves that one part blank.
  const profileQuery = useQuery({ queryKey: [...me, "doctor-profile"], queryFn: getMyDoctorProfile });
  const earningsQuery = useQuery({ queryKey: [...me, "doctor-earnings"], queryFn: async () => (await getMyEarnings()) ?? [] });
  const patientsQuery = useQuery({ queryKey: [...me, "doctor-patients", 1], queryFn: async () => (await listMyPatients())?.items ?? [] });
  const profile = profileQuery.data ?? null;
  const earnings = earningsQuery.data ?? null;
  const patients = patientsQuery.data ?? NONE;
  // "Now" as of opening the dashboard — read once, so rendering stays pure.
  const [now] = useState(() => Date.now());
  const chart = CHART_COLORS[useTheme()];

  // Non-critical: drives the "Verification Steps" summary widget below. If
  // any of these fail the widget just doesn't render, same as the rest of
  // this dashboard's optional data.
  useEffect(() => {
    let active = true;
    Promise.all([
      getMyLicenses().catch(() => []),
      getMyVerificationDocuments().catch(() => []),
      getMyVerificationHistory().catch(() => []),
    ]).then(([licenses, docs, history]) => {
      if (!active) return;
      setVerificationSteps(
        getVerificationSteps({
          license: licenses?.[0] || null,
          docs: docs || [],
          latestVerification: history?.[0] || null,
        })
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const handleAccept = async (appointmentId) => {
    setAcceptingId(appointmentId);
    setActionError("");
    try {
      const updated = await acceptAppointment(appointmentId);
      // Show the change at once, then let the server's numbers catch up.
      queryClient.setQueryData(queueKey, (old) =>
        old ? { ...old, active: old.active.map((a) => (a.id === appointmentId ? { ...a, ...updated } : a)) } : old
      );
      queryClient.invalidateQueries({ queryKey: [...me, "doctor-dashboard"] });
    } catch (err) {
      setActionError(err.message || "Failed to accept appointment.");
    } finally {
      setAcceptingId(null);
    }
  };

  // Things only the doctor can move forward: requests that expire if left
  // alone, and finished consultations that still have no medical record.
  const actions = useMemo(() => {
    const items = [];
    active.forEach((a) => {
      const name = patientName(a);
      if (a.status === "pending_confirmation" && !a.is_reschedule) {
        const hoursLeft = a.created_at
          ? Math.ceil(REQUEST_TTL_HOURS - (now - new Date(a.created_at).getTime()) / 3600000)
          : null;
        items.push({
          key: `request-${a.id}`,
          kind: "request",
          appointment: a,
          Icon: Inbox,
          tone: "amber",
          title: `${name} booked ${formatSlot(a.schedule_date, a.schedule_time)}`,
          text:
            hoursLeft != null && hoursLeft > 0
              ? `Already paid. Expires in about ${hoursLeft} ${hoursLeft === 1 ? "hour" : "hours"} if you don't answer.`
              : "Already paid. Requests you don't answer expire after 24 hours.",
        });
      } else if (a.status === "pending_confirmation" && a.reschedule_requested_by !== "doctor") {
        // A time the doctor proposed isn't listed: that one is the patient's to answer.
        items.push({
          key: `reschedule-${a.id}`,
          Icon: CalendarClock,
          tone: "amber",
          title: `${name} asked to move ${formatSlot(a.schedule_date, a.schedule_time)}`,
          text: a.reschedule_date
            ? `Requested new time: ${formatSlot(a.reschedule_date, a.reschedule_time)}.`
            : "Open the appointment to see the requested time.",
          to: "/appointments",
          action: "Review",
        });
      } else if (a.status === "cancellation_requested") {
        items.push({
          key: `cancel-${a.id}`,
          Icon: AlertCircle,
          tone: "red",
          title: `${name} asked to cancel ${formatSlot(a.schedule_date, a.schedule_time)}`,
          text: "Approve the cancellation or decline it with a reason.",
          to: "/appointments",
          action: "Review",
        });
      }
    });
    archive
      .filter((a) => !a.has_emr)
      .forEach((a) =>
        items.push({
          key: `emr-${a.id}`,
          Icon: FilePlus2,
          tone: "teal",
          title: `No Medical Record yet for ${patientName(a)}`,
          text: `Consultation on ${formatSlot(a.schedule_date, a.schedule_time)}. Prescriptions are written inside the Medical Record.`,
          to: `/emr/${a.id}`,
          action: "Create Medical Record",
        })
      );
    return items;
  }, [active, archive, now]);

  const pendingRequests = actions.filter((item) => !item.key.startsWith("emr-")).length;

  const monthEarnings = useMemo(() => {
    if (!earnings) return null;
    const today = new Date(now);
    const rows = earnings.filter((e) => {
      const d = new Date(e.created_at);
      return e.status !== "void" && d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
    });
    return {
      total: rows.reduce((sum, e) => sum + Number(e.gross_amount ?? e.amount ?? e.net_amount ?? 0), 0),
      count: rows.length,
      currency: rows[0]?.currency || "PHP",
    };
  }, [earnings, now]);

  // Today's rows come from the dashboard endpoint (name, time, status label);
  // the matching full appointment adds what that endpoint doesn't carry — the
  // patient's activity status, the countdown and whether the room is open.
  const activeById = useMemo(() => Object.fromEntries(active.map((a) => [a.id, a])), [active]);
  const presenceById = useAppointmentPresence(appointments.map((a) => a.id));
  const isPatientOnline = (id) => Boolean((presenceById?.[id] ?? activeById[id])?.patient_is_online);
  // The consultation to highlight: one in progress, otherwise the first of
  // today's confirmed ones that hasn't ended yet.
  const nextId = useMemo(() => {
    const today = appointments.map((a) => activeById[a.id]).filter(Boolean);
    const live = today.find((a) => a.status === "in_progress" || a.meeting_started_at);
    if (live) return live.id;
    const upcoming = today.find((a) => {
      const start = slotDate(a.schedule_date, a.schedule_time);
      return a.status === "confirmed" && start && start.getTime() + (a.duration_minutes || 30) * 60000 >= now;
    });
    return upcoming?.id ?? null;
  }, [appointments, activeById, now]);

  // Live content for the search bar, on top of its built-in entries: the
  // doctor's own patients and everything on their schedule.
  const searchItems = useMemo(
    () => [
      // Each patient shows their profile picture, or their initials when
      // they have none (or it fails to load).
      ...patients.map((p) => {
        const name = `${p.first_name} ${p.last_name}`.trim();
        return {
          label: name,
          hint: `Patient record${p.ref ? ` · ${p.ref}` : ""}`,
          keywords: "patient record emr history prescription",
          to: "/patient-records",
          state: { patientId: p.id },
          avatar: {
            photoUrl: p.profile_picture ? resolveMediaUrl(p.profile_picture) : "",
            initials: nicknNames(name),
            color: avatarColor(name || "?"),
          },
          group: "Patients",
        };
      }),
      ...active.map((a) => ({
        label: `Appointment with ${patientName(a)}`,
        hint: `${formatSlot(a.schedule_date, a.schedule_time)} · ${a.consultation_type || "Consultation"}`,
        keywords: "booking consultation room upcoming request",
        to: a.room_available ? `/room/${a.id}` : "/appointments",
        Icon: Calendar,
        group: "Appointments",
      })),
    ],
    [patients, active]
  );

  const rating = profile?.review_count ? Number(profile.review_average).toFixed(1) : "—";

  return (
    <div className="min-h-screen w-full" style={{ background: DocDash.page, color: DocDash.textDark }}>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-xl font-bold leading-tight sm:text-2xl">
            <span style={{ color: DocDash.green }}>Welcome back</span>, {firstName}
          </h1>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/doctor-schedule"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <CalendarClock size={15} />
              My Hours
            </Link>
            <Link
              to="/my-prescriptions"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ClipboardList size={15} />
              Prescriptions
            </Link>
          </div>
        </div>

        <div className="mb-5">
          <DashboardSearch role="doctor" items={searchItems} placeholder="Search patients, appointments, schedule, settings…" />
        </div>

        {/* Error banner — shows if the dashboard fetch failed */}
        {error && (
          <div
            className="mb-5 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#fef2f2", border: `1px solid #fecaca`, color: DocDash.danger }}
          >
            {error}
          </div>
        )}

        {/* Whether patients can find this doctor, and what's missing if not. */}
        <ListingStatusCard />

        {verificationSteps && (
          <VerificationStepsSummary
            steps={verificationSteps.steps}
            completedCount={verificationSteps.completedCount}
            total={verificationSteps.total}
          />
        )}

        {/* The day at a glance first: stat cards — 2 across on a phone, 4 from lg up */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <StatCard
            label="Today's appointments"
            value={stats.today_appointments?.value ?? "—"}
            sub={stats.today_appointments?.sub ?? "Scheduled"}
            icon={<Calendar size={18} />}
          />
          <StatCard
            label="Pending requests"
            value={queueLoading ? "—" : pendingRequests}
            sub="Waiting for your answer"
            icon={<ClipboardCheck size={18} />}
            to="/appointments"
          />
          <StatCard
            label="Earned this month"
            value={monthEarnings ? formatMoney(monthEarnings.total, monthEarnings.currency) : "—"}
            sub={monthEarnings ? `${monthEarnings.count} paid ${monthEarnings.count === 1 ? "consultation" : "consultations"}` : ""}
            icon={<Wallet size={18} />}
            to="/doctor-dashboard#earnings"
          />
          <StatCard
            label="Patient rating"
            value={rating}
            sub={profile ? `${profile.review_count} ${profile.review_count === 1 ? "review" : "reviews"}` : ""}
            icon={<Star size={18} />}
            to="/doctor-profile"
          />
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Today's appointments */}
          <section data-guide="dashboard-today" className={`${card} lg:col-span-2`} style={cardStyle}>
            <SectionHeader title="Today's Appointments" to="/appointments" />
            <div className="divide-y divide-slate-100">
              {loading ? (
                <EmptyNote>Loading appointments…</EmptyNote>
              ) : appointments.length ? (
                appointments.map((a) => {
                  const full = activeById[a.id];
                  const isNext = a.id === nextId;
                  const online = isPatientOnline(a.id);
                  return (
                    <div
                      key={a.id}
                      className={`flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between ${
                        isNext ? "-mx-2 rounded-xl border-transparent bg-teal-50/70 px-2" : ""
                      }`}
                    >
                      {/* left: avatar + name */}
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="relative h-9 w-9 shrink-0">
                          {a.profile_picture ? (
                            <img src={resolveMediaUrl(a.profile_picture)} alt={a.name} className="h-9 w-9 rounded-full object-cover" />
                          ) : (
                            <span
                              className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold"
                              style={{ background: avatarColor(a.name), color: "#374151" }}
                            >
                              {nicknNames(a.name)}
                            </span>
                          )}
                          <PresenceDot online={online} size="h-3 w-3" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-medium" style={{ color: DocDash.textDark }}>
                              {a.name}
                            </p>
                            <PresenceLabel online={online} />
                          </div>
                          <p className="truncate text-xs" style={{ color: DocDash.textMute }} title={a.reason ? `${a.time} · ${a.reason}` : undefined}>
                            {a.time} · {a.reason}
                          </p>
                        </div>
                      </div>

                      {/* right: countdown (next one only) + fee + status + room */}
                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {isNext && full && (
                          <MeetingTimer
                            scheduleDate={full.schedule_date}
                            scheduleTime={full.schedule_time}
                            durationMinutes={full.duration_minutes}
                            status={full.status}
                            meetingStartedAt={full.meeting_started_at}
                            compact
                          />
                        )}
                        <span
                          className="rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{ background: DocDash.greenTint, color: DocDash.green }}
                        >
                          {formatFee(a.consultation_fee, a.currency)}
                        </span>
                        <StatusBadge status={a.status} />
                        <Link
                          to={`/room/${a.id}`}
                          className="ml-auto inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95 sm:ml-0"
                          style={{ background: DocDash.blue }}
                        >
                          <DoorOpen size={13} />
                          Go to Room
                        </Link>
                      </div>
                    </div>
                  );
                })
              ) : (
                <EmptyNote>No appointments.</EmptyNote>
              )}
            </div>
          </section>

          {/* Weekly patients chart */}
          <section className={`${card} t2d-chart-card`} style={cardStyle}>
            <SectionHeader title="Weekly patients" />
            <div className="h-40 w-full sm:h-44">
              {loading ? (
                <ChartMessage>Loading…</ChartMessage>
              ) : weekly.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekly} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                    <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: chart.tick, fontSize: 10 }} />
                    <Tooltip cursor={{ fill: chart.cursor }} content={<ToolTips unit="pts" />} />
                    <Bar dataKey="patients" radius={[4, 4, 0, 0]} animationDuration={500}>
                      {weekly.map((_, i) => (
                        <Cell key={i} fill={chart.bar} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ChartMessage>No data yet</ChartMessage>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-center" style={{ borderColor: DocDash.cardBorder }}>
              <div>
                <dt className="text-xs" style={{ color: DocDash.textMute }}>
                  Total patients
                </dt>
                <dd className="text-base font-bold">{stats.total_patients?.value ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs" style={{ color: DocDash.textMute }}>
                  Avg. consultation
                </dt>
                <dd className="text-base font-bold">{stats.avg_consultation?.value ?? "—"}</dd>
              </div>
            </dl>
          </section>
        </div>

        {/* Pending Actions — right under the day's overview.
            data-guide attributes on this page mark what the User Guide tour
            points at (see constants/userGuide.js). */}
        <section data-guide="dashboard-attention" className={`${card} mt-5`} style={cardStyle}>
          <SectionHeader title="Pending Actions" />
          {actionError && (
            <p className="mb-3 rounded-lg px-3 py-2 text-xs" style={{ background: "#fef2f2", color: DocDash.danger }}>
              {actionError}
            </p>
          )}
          {queueLoading ? (
            <EmptyNote>Loading…</EmptyNote>
          ) : actions.length ? (
            <ul className="space-y-2">
              {actions.slice(0, ACTION_PREVIEW).map((item) => (
                <li
                  key={item.key}
                  className="flex flex-col gap-2.5 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                  style={{ background: DocDash.panel }}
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
                      <p className="text-xs leading-relaxed" style={{ color: DocDash.textMute }}>
                        {item.text}
                      </p>
                    </div>
                  </div>
                  {item.kind === "request" ? (
                    <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                      <button
                        type="button"
                        disabled={acceptingId === item.appointment.id}
                        onClick={() => handleAccept(item.appointment.id)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
                      >
                        {acceptingId === item.appointment.id && <Loader2 size={13} className="animate-spin" />}
                        Accept
                      </button>
                      {/* Declining needs a reason, so it happens on the appointment itself. */}
                      <Link
                        to="/appointments"
                        className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        Decline…
                      </Link>
                    </div>
                  ) : (
                    <Link
                      to={item.to}
                      className="inline-flex shrink-0 items-center justify-center self-end whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:self-auto"
                    >
                      {item.action}
                    </Link>
                  )}
                </li>
              ))}
              {actions.length > ACTION_PREVIEW && (
                <li className="pt-1 text-center text-xs" style={{ color: DocDash.textMute }}>
                  +{actions.length - ACTION_PREVIEW} more in{" "}
                  <Link to="/appointments" className="font-medium text-teal-700 hover:underline">
                    Appointments
                  </Link>
                </li>
              )}
            </ul>
          ) : (
            <EmptyNote>You're all caught up. New booking requests will appear here.</EmptyNote>
          )}
        </section>

        {/* My Earnings — totals and a paginated recent-earnings table. It
            fetches independently of the rest of this dashboard. The id is
            what "My earnings" links (search bar, stat card) scroll to. */}
        <div id="earnings" className="scroll-mt-24">
          <DoctorEarningsPanel />
        </div>
      </main>
    </div>
  );
}

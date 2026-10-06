import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  Plus,
  Clock,
  DoorOpen,
  TrendingUp,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  Tooltip,
  Cell,
} from "recharts";
import { getDoctorDashboard } from "../api/doctorAppointmentHandler";
import { getMyLicenses, getMyVerificationDocuments, getMyVerificationHistory } from "../api/doctorProfileHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getVerificationSteps } from "../utils/verificationSteps";
import { resolveMediaUrl } from "../api/axios";
import Navbar from "../components/Navbar";
import DoctorEarningsPanel from "../components/DoctorEarningsPanel";
import VerificationStepsSummary from "../components/VerificationStepsSummary";

const DocDash = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  greenSoft: "#34d399",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
};

// Stat-card icons live in the frontend (they're JSX, so they can't come from
// the API). The API only supplies value + sub, keyed by `apiKey`, and we merge
// them in. Adjust the apiKey strings to match your Django Ninja Out schema.
const STAT_FIELDS = [
  { apiKey: "today_appointments", label: "Today's Appointment", icon: <Calendar size={20} /> },
  { apiKey: "total_patients", label: "Total Patients", icon: <Plus size={20} /> },
  { apiKey: "avg_consultation", label: "Avg. Consultation", icon: <Clock size={20} /> },
];

// Maps the API's stats object onto the card template. Falls back to "—" so the
// cards render cleanly before data arrives or if a field is missing.
function buildStats(apiStats = {}) {
  return STAT_FIELDS.map((f) => ({
    label: f.label,
    icon: f.icon,
    value: apiStats[f.apiKey]?.value ?? "—",
    sub: apiStats[f.apiKey]?.sub ?? "",
  }));
}

function nicknNames(name) {
  return name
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

// Statistical card
function StatCard({ label, value, sub, icon }) {
  return (
    <div
      className="flex flex-col justify-between rounded-2xl bg-white p-4 sm:p-5 shadow-sm"
      style={{ border: `1px solid ${DocDash.cardBorder}` }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs sm:text-sm font-medium leading-snug" style={{ color: DocDash.textDark }}>
          {label}
        </span>
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{ background: DocDash.greenTint, color: DocDash.green }}
        >
          {icon}
        </span>
      </div>
      <div className="mt-3 text-2xl lg:text-3xl font-bold" style={{ color: DocDash.textDark }}>
        {value}
      </div>
      <div className="mt-2 flex items-center gap-1 text-xs" style={{ color: DocDash.green }}>
        <TrendingUp size={13} />
        {sub}
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const confirmed = status === "Confirmed";
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{
        background: confirmed ? DocDash.greenTint : DocDash.amberBg,
        color: confirmed ? DocDash.green : DocDash.amberText,
      }}
    >
      {status}
    </span>
  );
}

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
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

  // Fetched dashboard state (replaces the sample_* constants)
  const [stats, setStats] = useState(() => buildStats()); // placeholder cards with "—"
  const [weekly, setWeekly] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [verificationSteps, setVerificationSteps] = useState(null);

  useEffect(() => {
    let active = true; // guard against setting state after unmount

    const load = async () => {
      try {
        const data = await getDoctorDashboard();
        if (!active) return;

        // Adjust these field names to match your dashboard Out schema.
        setStats(buildStats(data.stats));
        setWeekly(data.weekly_patients ?? []);
        setAppointments(data.appointments ?? []);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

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

  return (
    <div className="min-h-screen w-full" style={{ background: DocDash.page, color: DocDash.textDark }}>
      <Navbar active="dashboard" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-6">
          <h1 className="text-lg sm:text-xl font-bold leading-tight">
            <span style={{ color: DocDash.green }}>Welcome back</span>, {firstName}
          </h1>
        </div>

        {/* Error banner — shows if the dashboard fetch failed */}
        {error && (
          <div
            className="mb-6 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#fef2f2", border: `1px solid #fecaca`, color: DocDash.danger }}
          >
            {error}
          </div>
        )}

        {verificationSteps && (
          <VerificationStepsSummary
            steps={verificationSteps.steps}
            completedCount={verificationSteps.completedCount}
            total={verificationSteps.total}
          />
        )}

        {/* Stat cards — stacked on mobile, 3 across from sm and up */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          {stats.map((s) => (
            <StatCard key={s.label} {...s} />
          ))}
        </div>

        {/* Weekly patients chart */}
        <div className="mt-6 rounded-2xl bg-white p-4 sm:p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
          <h2 className="mb-4 text-sm font-semibold" style={{ color: DocDash.textDark }}>
            Weekly Patients
          </h2>
          <div className="h-44 sm:h-56 lg:h-64 w-full">
            {loading ? (
              <ChartMessage>Loading…</ChartMessage>
            ) : weekly.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekly} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: DocDash.teal, fontSize: 10 }} />
                  <Tooltip cursor={{ fill: "rgba(52,211,153,0.08)" }} content={<ToolTips unit="pts" />} />
                  <Bar dataKey="patients" radius={[4, 4, 0, 0]} animationDuration={500}>
                    {weekly.map((_, i) => (
                      <Cell key={i} fill={DocDash.greenSoft} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ChartMessage>No data yet</ChartMessage>
            )}
          </div>
        </div>

        {/* Today's Appointment list */}
        <div className="mt-6 rounded-2xl bg-white p-4 sm:p-6 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
          <h2 className="mb-4 text-base sm:text-lg font-semibold" style={{ color: DocDash.textDark }}>
            Today's Appointment
          </h2>
          <div className="divide-y" style={{ borderColor: DocDash.cardBorder }}>
            {loading ? (
              <p className="py-6 text-center text-xs" style={{ color: DocDash.textMute }}>
                Loading appointments…
              </p>
            ) : appointments.length ? (
              appointments.map((a) => (
                <div key={a.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  {/* left: avatar + name */}
                  <div className="flex min-w-0 items-center gap-3">
                    {a.profile_picture ? (
                      <img
                        src={resolveMediaUrl(a.profile_picture)}
                        alt={a.name}
                        className="h-9 w-9 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        style={{ background: avatarColor(a.name), color: "#374151" }}
                      >
                        {nicknNames(a.name)}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium" style={{ color: DocDash.textDark }}>
                        {a.name}
                      </p>
                      <p className="truncate text-xs" style={{ color: DocDash.textMute }}>
                        {a.reason}
                      </p>
                    </div>
                  </div>

                  {/* right: time + fee + status + join */}
                  <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap sm:justify-end sm:gap-4">
                    <span className="text-sm font-medium" style={{ color: DocDash.textDark }}>
                      {a.time}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-xs font-medium"
                      style={{ background: DocDash.greenTint, color: DocDash.green }}
                    >
                      {formatFee(a.consultation_fee, a.currency)}
                    </span>
                    <StatusBadge status={a.status} />
                    <Link
                      to={`/room/${a.id}`}
                      className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
                      style={{ background: DocDash.blue }}
                    >
                      <DoorOpen size={13} />
                      Go to Room
                    </Link>
                  </div>
                </div>
              ))
            ) : (
              <p className="py-6 text-center text-xs" style={{ color: DocDash.textMute }}>
                No appointments today.
              </p>
            )}
          </div>
        </div>

        {/* My Earnings — totals, preferred payment methods, and a paginated
            recent-earnings table. Moved here from Settings so doctors see it
            alongside their daily appointments; it fetches and saves
            independently of the rest of this dashboard. */}
        <DoctorEarningsPanel />
      </main>
    </div>
  );
}
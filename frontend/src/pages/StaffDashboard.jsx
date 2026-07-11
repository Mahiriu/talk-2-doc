import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  Users,
  Lock,
  Bell,
  Stethoscope,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
} from "recharts";
import Logo from "../assets/logo.png";
import { getCurrentUser, isAuthenticated, logout } from "../api/authService";
import { getStaffDashboard } from "../api/staffHandler";

// Dataviz-skill palette: categorical hues assigned in fixed order (blue,
// green, amber) and validated for CVD-safe adjacent separation via
// scripts/validate_palette.js. Amber (staff) fails the 3:1 contrast-vs-
// surface check on its own, so it always carries a direct count label
// rather than relying on hue alone (the skill's "relief rule").
const Colors = {
  page: "#f7f9fb",
  headerBg: "#d9ebef",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  trend: "#14b8a6",
  patients: "#2563eb",
  doctors: "#16a34a",
  staff: "#eda100",
  good: "#0ca30c",
  goodBg: "#dcfce7",
  critical: "#d03b3b",
  criticalBg: "#fee2e2",
  muted: "#898781",
  mutedBg: "#f1f0ed",
};

const TREND_DAYS = 14;

function StatCard({ label, value, sub }) {
  return (
    <div
      className="flex flex-col justify-between rounded-2xl bg-white p-4 sm:p-5 shadow-sm"
      style={{ border: `1px solid ${Colors.cardBorder}` }}
    >
      <span className="text-xs sm:text-sm font-medium leading-snug" style={{ color: Colors.textDark }}>
        {label}
      </span>
      <div className="mt-3 text-2xl lg:text-3xl font-bold" style={{ color: Colors.textDark }}>
        {value}
      </div>
      <div className="mt-2 text-xs" style={{ color: Colors.textMute }}>
        {sub}
      </div>
    </div>
  );
}

function Panel({ title, right, children, className = "" }) {
  return (
    <div
      className={`rounded-2xl bg-white p-4 sm:p-5 shadow-sm ${className}`}
      style={{ border: `1px solid ${Colors.cardBorder}` }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold" style={{ color: Colors.textDark }}>
          {title}
        </h2>
        {right}
      </div>
      {children}
    </div>
  );
}

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-lg bg-white px-3 py-1.5 text-xs shadow-md" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <div className="font-semibold" style={{ color: Colors.textDark }}>{label}</div>
      <div style={{ color: Colors.textMute }}>{payload[0].value.toLocaleString()} appointments</div>
    </div>
  );
}

function AppointmentTrendChart({ data }) {
  // Thin every-other tick so 14 daily labels don't collide on small screens.
  const tickFormatter = (value, index) => (index % 2 === 0 ? value : "");

  if (!data.length) {
    return (
      <div className="flex h-56 items-center justify-center text-xs" style={{ color: Colors.textMute }}>
        No appointment activity yet.
      </div>
    );
  }

  return (
    <div className="h-56 sm:h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e1e0d9" strokeDasharray="0" />
          <XAxis
            dataKey="label"
            tickFormatter={tickFormatter}
            tick={{ fontSize: 11, fill: Colors.muted }}
            axisLine={{ stroke: "#c3c2b7" }}
            tickLine={false}
          />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: Colors.muted }} axisLine={false} tickLine={false} width={28} />
          <Tooltip content={<TrendTooltip />} />
          <Line
            type="monotone"
            dataKey="count"
            stroke={Colors.trend}
            strokeWidth={2}
            dot={{ r: 3, fill: Colors.trend, stroke: "#ffffff", strokeWidth: 2 }}
            activeDot={{ r: 5, fill: Colors.trend, stroke: "#ffffff", strokeWidth: 2 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

const SPECIALIZATION_COLORS = ["#2563eb", "#16a34a", "#eda100", "#4a3aa7", "#e34948", "#1baf7a", "#e87ba4", "#eb6834"];

function SpecializationList({ items }) {
  if (!items.length) {
    return (
      <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>
        No doctor specializations on file yet.
      </p>
    );
  }
  return (
    <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
      {items.map((item, i) => (
        <li
          key={item.label}
          className="flex items-center justify-between gap-3 rounded-xl p-2"
          style={{ border: `1px solid ${Colors.cardBorder}` }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              style={{ background: `${SPECIALIZATION_COLORS[i % SPECIALIZATION_COLORS.length]}1a`, color: SPECIALIZATION_COLORS[i % SPECIALIZATION_COLORS.length] }}
            >
              <Stethoscope size={16} />
            </span>
            <span className="truncate text-sm font-medium" style={{ color: Colors.textDark }}>
              {item.label}
            </span>
          </div>
          <span className="shrink-0 text-sm font-semibold" style={{ color: Colors.textMute }}>
            {item.count}
          </span>
        </li>
      ))}
    </ul>
  );
}

function UserOverviewDonut({ overview }) {
  const slices = [
    { key: "patients", label: "Patients", value: overview.patients, fill: Colors.patients },
    { key: "doctors", label: "Physicians", value: overview.doctors, fill: Colors.doctors },
    { key: "staff", label: "Admin", value: overview.staff, fill: Colors.staff },
  ];
  const hasData = overview.total > 0;
  // recharts v3 deprecated per-slice color via <Cell> children (it silently
  // renders nothing under 3.8.1) — the supported replacement is a `fill`
  // field directly on each datum, which Pie reads itself.
  const pieData = hasData ? slices : [{ key: "empty", label: "No data", value: 1, fill: Colors.mutedBg }];

  return (
    <div className="flex flex-col items-center sm:flex-row sm:items-center sm:gap-6">
      <div className="relative h-44 w-44 shrink-0">
        <PieChart width={176} height={176}>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="label"
            cx={88}
            cy={88}
            innerRadius={54}
            outerRadius={78}
            paddingAngle={hasData ? 2 : 0}
            stroke="#ffffff"
            strokeWidth={2}
            isAnimationActive={false}
          />
        </PieChart>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-bold" style={{ color: Colors.textDark }}>{overview.total.toLocaleString()}</span>
          <span className="text-[11px]" style={{ color: Colors.textMute }}>Total Users</span>
        </div>
      </div>
      <ul className="mt-4 w-full space-y-2 sm:mt-0">
        {slices.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2 min-w-0" style={{ color: Colors.textDark }}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="font-semibold" style={{ color: Colors.textMute }}>{s.value.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const STATUS_LABEL = {
  operational: "Operational",
  unavailable: "Unavailable",
  not_configured: "Not configured",
};

function StatusPill({ status }) {
  const styles =
    status === "operational"
      ? { background: Colors.goodBg, color: Colors.good }
      : status === "unavailable"
      ? { background: Colors.criticalBg, color: Colors.critical }
      : { background: Colors.mutedBg, color: Colors.muted };
  return (
    <span className="rounded-full px-2.5 py-1 text-xs font-medium" style={styles}>
      {STATUS_LABEL[status] || status}
    </span>
  );
}

function SystemStatusList({ items }) {
  return (
    <ul className="mt-3 space-y-2">
      {items.map((item) => (
        <li
          key={item.label}
          className="flex items-center justify-between gap-3 rounded-xl p-3"
          style={{ border: `1px solid ${Colors.cardBorder}` }}
        >
          <span className="text-sm font-medium" style={{ color: Colors.textDark }}>{item.label}</span>
          <StatusPill status={item.status} />
        </li>
      ))}
    </ul>
  );
}

// Small header nav row. Deliberately not the shared Navbar component — it
// hardcodes patient/doctor nav items and would show staff users the wrong
// menu. Only Dashboard is a real destination today; the rest render
// disabled ("coming soon") rather than as dead links, same as Navbar's own
// NavIcon convention for unbuilt features.
const NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, active: true },
  { key: "records", label: "Records (coming soon)", Icon: FileText, active: false },
  { key: "users", label: "Users (coming soon)", Icon: Users, active: false },
  { key: "security", label: "Security (coming soon)", Icon: Lock, active: false },
  { key: "alerts", label: "Notifications (coming soon)", Icon: Bell, active: false },
];

function HeaderNav() {
  return (
    <nav className="hidden items-center gap-1 sm:flex">
      {NAV_ITEMS.map(({ key, label, Icon, active }) => (
        <span
          key={key}
          title={label}
          className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
            active ? "bg-white shadow-sm" : "cursor-not-allowed text-slate-400"
          }`}
          style={active ? { color: Colors.blue } : undefined}
        >
          <Icon size={17} />
        </span>
      ))}
    </nav>
  );
}

export default function StaffDashboard() {
  const navigate = useNavigate();
  const user = isAuthenticated() ? getCurrentUser() : null;

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user || user.role !== "staff") {
      navigate("/staff-login");
    }
  }, [user, navigate]);

  useEffect(() => {
    if (!user || user.role !== "staff") return;
    let active = true;

    getStaffDashboard()
      .then((data) => { if (active) setDashboard(data); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [user]);

  if (!user || user.role !== "staff") return null;

  const handleLogout = () => {
    logout();
    navigate("/staff-login");
  };

  const stats = dashboard?.stats;
  const trend = dashboard?.appointment_trend ?? [];
  const specializations = dashboard?.specializations ?? [];
  const userOverview = dashboard?.user_overview ?? { total: 0, patients: 0, doctors: 0, staff: 0 };
  const systemStatus = dashboard?.system_status ?? [];
  const consultations = dashboard?.consultations;

  return (
    <div className="min-h-screen" style={{ background: Colors.page }}>
      <header className="border-b" style={{ background: Colors.headerBg, borderColor: Colors.cardBorder }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
            <span className="text-xl font-semibold text-slate-700">Talk2Doc</span>
            <span className="ml-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold" style={{ color: Colors.blue }}>
              Staff Portal
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <HeaderNav />
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full border border-gray-200 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-gray-50"
            >
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5">
          <h1 className="text-lg font-bold" style={{ color: Colors.textDark }}>Welcome, {user.first_name || "there"}</h1>
          <p className="text-sm" style={{ color: Colors.textMute }}>Here's what's happening across Talk2Doc.</p>
        </div>

        {error && (
          <p className="mb-4 rounded-lg px-4 py-3 text-sm" style={{ background: Colors.criticalBg, color: Colors.critical }}>
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label="Total Patients" value={loading ? "—" : stats.total_patients.value} sub={loading ? "" : stats.total_patients.sub} />
          <StatCard label="Total Doctors" value={loading ? "—" : stats.total_doctors.value} sub={loading ? "" : stats.total_doctors.sub} />
          <StatCard label="Total Appointments" value={loading ? "—" : stats.total_appointments.value} sub={loading ? "" : stats.total_appointments.sub} />
          <StatCard label="Deleted Accounts" value={loading ? "—" : stats.deleted_accounts.value} sub={loading ? "" : stats.deleted_accounts.sub} />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel
            title="Appointment Overview"
            right={<span className="text-xs" style={{ color: Colors.textMute }}>Last {TREND_DAYS} Days</span>}
            className="lg:col-span-2"
          >
            {loading ? (
              <div className="flex h-56 items-center justify-center text-xs" style={{ color: Colors.textMute }}>Loading…</div>
            ) : (
              <AppointmentTrendChart data={trend} />
            )}
          </Panel>

          <Panel title="List of Medical Specializations">
            {loading ? (
              <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>Loading…</p>
            ) : (
              <SpecializationList items={specializations} />
            )}
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel title="User Overview">
            {loading ? (
              <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>Loading…</p>
            ) : (
              <div className="mt-3">
                <UserOverviewDonut overview={userOverview} />
              </div>
            )}
          </Panel>

          <Panel title="System Status">
            {loading ? (
              <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>Loading…</p>
            ) : (
              <SystemStatusList items={systemStatus} />
            )}
          </Panel>

          <Panel title="Consultation Overview">
            {loading ? (
              <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>Loading…</p>
            ) : (
              <div className="mt-4">
                <div className="text-3xl font-bold" style={{ color: Colors.textDark }}>{consultations.value}</div>
                <p className="mt-1 text-xs" style={{ color: Colors.textMute }}>{consultations.sub}</p>
              </div>
            )}
          </Panel>
        </div>
      </main>
    </div>
  );
}

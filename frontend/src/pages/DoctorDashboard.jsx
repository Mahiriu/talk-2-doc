import { useState } from "react";
import {
  Calendar,
  Plus,
  PhilippinePeso,
  Clock,
  Bell,
  LayoutDashboard,
  FileText,
  MessageCircleMore,
  Video,
  TrendingUp,
  Menu,
  X,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  Tooltip,
  Cell,
} from "recharts";
import Logo from "../assets/logo.png";

function PatientHistoryIcon({ size = 24, color = "currentColor", ...props }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 25 25"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        d="M12.5003 9.37498C14.5139 9.37498 16.1462 7.74268 16.1462 5.72915C16.1462 3.71561 14.5139 2.08331 12.5003 2.08331C10.4868 2.08331 8.85449 3.71561 8.85449 5.72915C8.85449 7.74268 10.4868 9.37498 12.5003 9.37498Z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2.0835 21.3541C2.0835 16.7515 6.28089 13.0208 11.4585 13.0208"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17.7085 22.3958C20.2973 22.3958 22.396 20.2971 22.396 17.7083C22.396 15.1195 20.2973 13.0208 17.7085 13.0208C15.1197 13.0208 13.021 15.1195 13.021 17.7083C13.021 20.2971 15.1197 22.3958 17.7085 22.3958Z"
        stroke={color}
        strokeWidth="2"
      />
      <path
        d="M17.1875 16.1458V18.2291H19.2708"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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
};

// Single source of truth for nav icons so the desktop row and the
// mobile dropdown stay in sync (and nothing gets dropped on small screens).
const navItems = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, active: true },
  { key: "records", label: "Records", Icon: FileText },
  { key: "history", label: "Patient History", Icon: PatientHistoryIcon },
  { key: "messages", label: "Messages", Icon: MessageCircleMore },
  { key: "alerts", label: "Notifications", Icon: Bell },
];

const sample_Weekly = [
  { day: "SAT", patients: 9 },
  { day: "SUN", patients: 12 },
  { day: "MON", patients: 11 },
  { day: "TUE", patients: 8 },
  { day: "WED", patients: 12 },
  { day: "THU", patients: 5 },
  { day: "FRI", patients: 10 },
];

const sample_Revenue = [
  { label: "Wk 1", revenue: 7000 },
  { label: "Wk 2", revenue: 9500 },
  { label: "Wk 3", revenue: 8000 },
  { label: "Wk 4", revenue: 9000 },
];

const sample_Appointments = [
  { id: 1, name: "John Doe", reason: "Follow up – Hypertension", time: "9:00 AM", status: "Confirmed" },
  { id: 2, name: "Lolly Marie Zamora", reason: "Sinusitis", time: "10:00 AM", status: "Confirmed" },
  { id: 3, name: "Anny David", reason: "Gastroenteritis", time: "12:00 PM", status: "Pending" },
  { id: 4, name: "Almy Garzon", reason: "Back pain/Muscle Strain", time: "3:00 PM", status: "Confirmed" },
  { id: 5, name: "Tolits Sison", reason: "Tonsillitis/Strep Throat", time: "6:00 PM", status: "Confirmed" },
];

// Stat card data — swap these for your API values later
const sample_Stats = [
  { label: "Today's Appointment", value: "4", sub: "+10% month", icon: <Calendar size={20} /> },
  { label: "Total Patients", value: "67", sub: "+5% month", icon: <Plus size={20} /> },
  { label: "Revenue (Monthly)", value: "33,500", sub: "+12% month", icon: <PhilippinePeso size={20} /> },
  { label: "Avg. Consultation", value: "30 min", sub: "on target", icon: <Clock size={20} /> },
];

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
        {unit === "₱" ? "₱" : ""}
        {payload[0].value.toLocaleString()}
        {unit === "pts" ? " patients" : ""}
      </div>
    </div>
  );
}

// Main component
export default function DoctorDashboard() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-screen w-full" style={{ background: DocDash.page, color: DocDash.textDark }}>
      <header className="relative w-full" style={{ background: DocDash.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md">
              <img src={Logo} alt="Logo" className="h-10 w-10 object-contain" />
            </span>
            <span className="text-sm sm:text-base font-bold text-slate-700">Talk2Doc</span>
          </div>

          {/* Desktop nav row (sm and up) */}
          <div className="hidden items-center gap-3 sm:flex sm:gap-4">
            {navItems.map(({ key, Icon, active }) => (
              <Icon
                key={key}
                size={18}
                className={`cursor-pointer ${active ? "text-slate-900" : "text-teal-500"}`}
              />
            ))}
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold"
              style={{ background: "#cbe7dd", color: DocDash.green }}
            >
              MS
            </span>
          </div>

          {/* Mobile cluster (below sm): avatar + hamburger */}
          <div className="flex items-center gap-3 sm:hidden">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold"
              style={{ background: "#cbe7dd", color: DocDash.green }}
            >
              MS
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              className="text-slate-700"
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {/* Mobile dropdown — holds every nav icon so none are lost on small screens */}
        {menuOpen && (
          <div
            className="absolute right-4 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2 shadow-lg sm:hidden"
            style={{ border: `1px solid ${DocDash.cardBorder}` }}
          >
            {navItems.map(({ key, label, Icon, active }) => (
              <button
                key={key}
                type="button"
                onClick={() => setMenuOpen(false)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-slate-50"
                style={{ color: active ? DocDash.textDark : DocDash.teal }}
              >
                <Icon size={18} />
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-6">
          <h1 className="text-lg sm:text-xl font-bold leading-tight">
            <span style={{ color: DocDash.green }}>Welcome back</span>,
          </h1>
          <p className="text-lg sm:text-xl font-bold" style={{ color: DocDash.textDark }}>
            Dr. Mara Sy
          </p>
        </div>

        {/* Stat cards — 2x2 on mobile, 4 across on large screens */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {sample_Stats.map((s) => (
            <StatCard key={s.label} {...s} />
          ))}
        </div>

        {/* Charts */}
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Weekly patients chart */}
          <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
            <h2 className="mb-4 text-sm font-semibold" style={{ color: DocDash.textDark }}>
              Weekly Patients
            </h2>
            <div className="h-44 sm:h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sample_Weekly} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: DocDash.teal, fontSize: 10 }} />
                  <Tooltip cursor={{ fill: "rgba(52,211,153,0.08)" }} content={<ToolTips unit="pts" />} />
                  <Bar dataKey="patients" radius={[4, 4, 0, 0]} animationDuration={500}>
                    {sample_Weekly.map((_, i) => (
                      <Cell key={i} fill={DocDash.greenSoft} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Revenue chart */}
          <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
            <h2 className="mb-4 text-sm font-semibold" style={{ color: DocDash.textDark }}>
              Revenue Trend
            </h2>
            <div className="h-44 sm:h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sample_Revenue} margin={{ top: 6, right: 8, left: 8, bottom: 0 }}>
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: DocDash.teal, fontSize: 10 }} />
                  <Tooltip content={<ToolTips unit="₱" />} />
                  <Line
                    type="linear"
                    dataKey="revenue"
                    stroke={DocDash.teal}
                    strokeWidth={2}
                    dot={{ fill: DocDash.teal, r: 3 }}
                    activeDot={{ r: 5 }}
                    animationDuration={500}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Today's Appointment list */}
        <div className="mt-6 rounded-2xl bg-white p-4 sm:p-6 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
          <h2 className="mb-4 text-base sm:text-lg font-semibold" style={{ color: DocDash.textDark }}>
            Today's Appointment
          </h2>
          <div className="divide-y" style={{ borderColor: DocDash.cardBorder }}>
            {sample_Appointments.map((a) => (
              <div key={a.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                {/* left: avatar + name */}
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                    style={{ background: avatarColor(a.name), color: "#374151" }}
                  >
                    {nicknNames(a.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium" style={{ color: DocDash.textDark }}>
                      {a.name}
                    </p>
                    <p className="truncate text-xs" style={{ color: DocDash.textMute }}>
                      {a.reason}
                    </p>
                  </div>
                </div>

                {/* right: time + status + join */}
                <div className="flex items-center justify-between gap-3 sm:justify-end sm:gap-4">
                  <span className="text-sm font-medium" style={{ color: DocDash.textDark }}>
                    {a.time}
                  </span>
                  <StatusBadge status={a.status} />
                  <button
                    className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
                    style={{ background: DocDash.blue }}
                  >
                    <Video size={13} />
                    Join
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
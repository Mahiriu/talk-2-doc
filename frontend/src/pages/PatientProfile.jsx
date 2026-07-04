import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  MessageCircleMore,
  Bell,
  CircleUserRound,
  Menu,
  X,
  VenusAndMars,
  HeartHandshake,
  CalendarDays,
  MapPin,
  Phone,
  Mail,
  Stethoscope,
  KeyRound,
  CalendarClock,
} from "lucide-react";

import Logo from "../assets/logo.png";
import { getCurrentUser, isAuthenticated } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { getPatientAppointments } from "../api/patientAppointmentHandler";
import ProfileMenu from "../components/ProfileMenu";

function PatientHistoryIcon({ size = 24, color = "currentColor", ...props }) {
  return (
    <svg width={size} height={size} viewBox="0 0 25 25" fill="none" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path d="M12.5003 9.37498C14.5139 9.37498 16.1462 7.74268 16.1462 5.72915C16.1462 3.71561 14.5139 2.08331 12.5003 2.08331C10.4868 2.08331 8.85449 3.71561 8.85449 5.72915C8.85449 7.74268 10.4868 9.37498 12.5003 9.37498Z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.0835 21.3541C2.0835 16.7515 6.28089 13.0208 11.4585 13.0208" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.7085 22.3958C20.2973 22.3958 22.396 20.2971 22.396 17.7083C22.396 15.1195 20.2973 13.0208 17.7085 13.0208C15.1197 13.0208 13.021 15.1195 13.021 17.7083C13.021 20.2971 15.1197 22.3958 17.7085 22.3958Z" stroke={color} strokeWidth="2" />
      <path d="M17.1875 16.1458V18.2291H19.2708" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

const Colors = {
  headerBg: "#d9ebef",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  fieldBg: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  greenCard: "#e7f8ee",
  greenCardBorder: "#c8ecd7",
  blue: "#658fea",
  blueHover: "#5179de",
};

const navItems = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/patient-dashboard" },
  { key: "appointments", label: "My Appointments", Icon: PatientHistoryIcon, to: "/patient-dashboard" },
  { key: "messages", label: "Messages", Icon: MessageCircleMore },
  { key: "alerts", label: "Notifications", Icon: Bell },
  { key: "profile", label: "Profile", Icon: CircleUserRound, active: true },
];

const TABS = [
  { key: "account", label: "Account" },
  { key: "doctor", label: "My Doctor" },
  { key: "prescription", label: "Prescription" },
  { key: "labtest", label: "Lab Test" },
  { key: "notes", label: "Other notes" },
];

function nicknames(name) {
  const parts = name.split(" ").filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

// Keeps the first 2 and last 5 digits visible, masks the rest — mirrors the
// masked display in the mobile mockup so a phone number isn't shown in full.
function maskPhone(phone) {
  if (!phone) return "";
  const digits = phone.replace(/\s/g, "");
  if (digits.length <= 7) return digits;
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 7)}${digits.slice(-5)}`;
}

function formatBirthdate(dob) {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return dob;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function formatAppointment(scheduledAt) {
  const d = new Date(scheduledAt);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: d.toLocaleDateString("en-US", { month: "long", day: "numeric" }),
    time: d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  };
}

function FieldRow({ icon: Icon, label, value }) {
  return (
    <div
      className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
      style={{ background: Colors.fieldBg }}
    >
      <span className="flex shrink-0 items-center gap-2 text-xs font-medium" style={{ color: Colors.textMute }}>
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          style={{ background: Colors.greenTint, color: Colors.green }}
        >
          <Icon size={12} />
        </span>
        {label}
      </span>
      <span className="min-w-0 truncate text-right text-sm font-semibold" style={{ color: Colors.textDark }}>
        {value || "Not provided yet"}
      </span>
    </div>
  );
}

export default function PatientProfile() {
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState(false);
  const [tab, setTab] = useState("account");
  const [inviteCode, setInviteCode] = useState("");

  const [nextAppointment, setNextAppointment] = useState(null);
  const [loadingAppt, setLoadingAppt] = useState(true);

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { state: { from: "/patient-profile" } });
    }
  }, [navigate]);

  useEffect(() => {
    let active = true;
    getPatientAppointments()
      .then((data) => {
        if (!active) return;
        const now = new Date();
        const upcoming = (data ?? [])
          .filter((a) => a.scheduled_at && new Date(a.scheduled_at) >= now)
          .sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
        setNextAppointment(upcoming[0] ?? null);
      })
      .catch(() => {
        if (active) setNextAppointment(null);
      })
      .finally(() => {
        if (active) setLoadingAppt(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const user = getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";
  const photoUrl = user?.profile_picture ? resolveMediaUrl(user.profile_picture) : "";

  const appt = useMemo(
    () => (nextAppointment ? formatAppointment(nextAppointment.scheduled_at) : null),
    [nextAppointment]
  );

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      {/* ===================== HEADER ===================== */}
      <header className="relative w-full" style={{ background: Colors.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/">
            <LogoDisplay />
          </Link>

          <div className="hidden items-center gap-4 sm:flex">
            {navItems.map(({ key, Icon, active, to }) => {
              const icon = (
                <Icon key={key} size={18} className={`cursor-pointer ${active ? "text-slate-900" : "text-teal-500"}`} />
              );
              return to ? (
                <Link key={key} to={to}>
                  {icon}
                </Link>
              ) : (
                icon
              );
            })}
            <ProfileMenu name={displayName} photoUrl={photoUrl} />
          </div>

          <div className="flex items-center gap-3 sm:hidden">
            <ProfileMenu name={displayName} photoUrl={photoUrl} />
            <button
              type="button"
              onClick={() => setOpenMenu((v) => !v)}
              aria-label={openMenu ? "Close menu" : "Open menu"}
              aria-expanded={openMenu}
              className="text-slate-700"
            >
              {openMenu ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {openMenu && (
          <div
            className="absolute right-4 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2 shadow-lg sm:hidden"
            style={{ border: `1px solid ${Colors.cardBorder}` }}
          >
            {navItems.map(({ key, label, Icon, active, to }) => {
              const content = (
                <>
                  <Icon size={18} />
                  {label}
                </>
              );
              const className = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-slate-50";
              const style = { color: active ? Colors.textDark : "#14b8a6" };
              return to ? (
                <Link key={key} to={to} onClick={() => setOpenMenu(false)} className={className} style={style}>
                  {content}
                </Link>
              ) : (
                <button key={key} type="button" onClick={() => setOpenMenu(false)} className={className} style={style}>
                  {content}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* ===================== MAIN ===================== */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* Mobile heading */}
        <h1 className="mb-5 text-lg font-bold sm:hidden">Profile</h1>

        {/* Desktop heading + tabs */}
        <div className="mb-6 hidden items-baseline gap-6 border-b sm:flex" style={{ borderColor: Colors.cardBorder }}>
          <h1 className="pb-3 text-lg font-bold">
            MY<span style={{ color: Colors.green }}>Profile</span>
          </h1>
          <div className="flex items-baseline gap-6">
            {TABS.map((t) => {
              const isActive = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className="pb-3 text-sm font-medium transition"
                  style={{
                    color: isActive ? Colors.blue : Colors.textMute,
                    borderBottom: isActive ? `2px solid ${Colors.blue}` : "2px solid transparent",
                    marginBottom: "-1px",
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-3">
          {/* Profile card */}
          <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
            {tab !== "account" ? (
              <p className="py-16 text-center text-sm" style={{ color: Colors.textMute }}>
                {TABS.find((t) => t.key === tab)?.label} is coming soon.
              </p>
            ) : (
              <>
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={displayName}
                    className="mx-auto h-28 w-28 rounded-full object-cover sm:mx-auto sm:h-44 sm:w-44 sm:rounded-2xl"
                  />
                ) : (
                  <span
                    className="mx-auto flex h-28 w-28 items-center justify-center rounded-full text-2xl font-semibold sm:mx-auto sm:h-44 sm:w-44 sm:rounded-2xl"
                    style={{ background: avatarColor(displayName), color: "#374151" }}
                  >
                    {nicknames(displayName)}
                  </span>
                )}

                <h2 className="mt-4 text-center text-lg font-bold">{displayName}</h2>

                <div className="mt-5 space-y-3">
                  <FieldRow icon={VenusAndMars} label="Gender" value={user?.gender} />
                  <FieldRow icon={HeartHandshake} label="Status" value={user?.status} />
                  <FieldRow icon={CalendarDays} label="Birthdate" value={formatBirthdate(user?.date_of_birth)} />
                  <FieldRow icon={MapPin} label="Address" value={user?.address} />
                  <FieldRow icon={Phone} label="Mobile Number" value={maskPhone(user?.phone)} />
                  <FieldRow icon={Mail} label="Email" value={user?.email} />
                </div>
              </>
            )}
          </div>

          {/* Sidebar cards */}
          <div className="flex flex-wrap gap-3 lg:flex lg:flex-col lg:gap-4">
            <Link
              to="/patient-overview"
              className="order-3 flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-white shadow-sm transition hover:brightness-95 lg:order-1"
              style={{ background: Colors.blue }}
            >
              <div>
                <p className="text-sm font-semibold">Find a doctor?</p>
                <p className="text-xs text-white/80">Browse specialists near you</p>
              </div>
              <Stethoscope size={28} className="shrink-0 text-white/90" />
            </Link>

            <div
              className="order-1 basis-[calc(50%-0.375rem)] rounded-2xl p-4 shadow-sm lg:order-2 lg:w-full lg:basis-auto"
              style={{ background: Colors.greenCard, border: `1px solid ${Colors.greenCardBorder}` }}
            >
              <div className="mb-2 flex items-center gap-2">
                <KeyRound size={16} style={{ color: Colors.green }} />
                <p className="text-xs font-semibold" style={{ color: Colors.green }}>
                  Invite Code
                </p>
              </div>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Input Code Manually"
                className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs outline-none"
                style={{ borderColor: Colors.greenCardBorder, color: Colors.textDark }}
              />
            </div>

            <div
              className="order-2 basis-[calc(50%-0.375rem)] rounded-2xl p-4 shadow-sm lg:order-3 lg:w-full lg:basis-auto"
              style={{ background: Colors.greenCard, border: `1px solid ${Colors.greenCardBorder}` }}
            >
              <div className="mb-2 flex items-center gap-2">
                <CalendarClock size={16} style={{ color: Colors.green }} />
                <p className="text-xs font-semibold" style={{ color: Colors.green }}>
                  Next Appointment
                </p>
              </div>
              {loadingAppt ? (
                <p className="text-xs" style={{ color: Colors.textMute }}>
                  Loading…
                </p>
              ) : appt ? (
                <p className="text-sm font-bold" style={{ color: Colors.textDark }}>
                  {appt.date}, {appt.time}
                </p>
              ) : (
                <p className="text-xs" style={{ color: Colors.textMute }}>
                  No upcoming appointment
                </p>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

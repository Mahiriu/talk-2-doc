import { Link, useNavigate } from "react-router-dom";
import { Bell, Lock, ShieldCheck, UserCog } from "lucide-react";

import Logo from "../assets/logo.png";
import { getCurrentUser } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import ProfileMenu from "../components/ProfileMenu";

const Colors = {
  headerBg: "#d9ebef",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
};

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

const SECTIONS = [
  {
    key: "account",
    label: "Account",
    description: "Name, email, and password.",
    Icon: UserCog,
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "Appointment reminders and alerts.",
    Icon: Bell,
  },
  {
    key: "privacy",
    label: "Privacy",
    description: "Control who can see your records.",
    Icon: Lock,
  },
  {
    key: "security",
    label: "Security",
    description: "Two-factor authentication and sessions.",
    Icon: ShieldCheck,
  },
];

export default function Settings() {
  const navigate = useNavigate();
  const user = getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Account";
  const photoUrl = user?.profile_picture ? resolveMediaUrl(user.profile_picture) : undefined;

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <header className="relative w-full" style={{ background: Colors.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/">
            <LogoDisplay />
          </Link>
          <ProfileMenu name={displayName} photoUrl={photoUrl} />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-5 text-sm text-slate-500 transition hover:text-slate-700"
        >
          ← Back
        </button>

        <h1 className="mb-1 text-xl font-bold sm:text-2xl">Settings</h1>
        <p className="mb-6 text-sm" style={{ color: Colors.textMute }}>
          Manage how Talk2Doc works for you, {displayName}.
        </p>

        <div className="space-y-3">
          {SECTIONS.map(({ key, label, description, Icon }) => (
            <div
              key={key}
              className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm sm:p-5"
              style={{ border: `1px solid ${Colors.cardBorder}` }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{ background: "#dcfce7", color: Colors.green }}
              >
                <Icon size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{label}</p>
                <p className="text-xs" style={{ color: Colors.textMute }}>
                  {description}
                </p>
              </div>
              <span className="shrink-0 text-xs font-medium" style={{ color: Colors.textMute }}>
                Coming soon
              </span>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

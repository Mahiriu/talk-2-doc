import { Link, useNavigate } from "react-router-dom";
import { LayoutDashboard, FileText, Users, Lock, Bell, Settings as SettingsIcon } from "lucide-react";
import Logo from "../assets/logo.png";
import { logout } from "../api/authService";

const Colors = {
  headerBg: "#d9ebef",
  cardBorder: "#eef0f2",
  blue: "#2563eb",
};

// Deliberately not the shared Navbar component — it hardcodes patient/doctor
// nav items and would show staff users the wrong menu. Dashboard, Users, and
// Settings are real destinations today; the rest render disabled ("coming
// soon") rather than as dead links.
const NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/staff-dashboard" },
  { key: "records", label: "Records (coming soon)", Icon: FileText, to: null },
  { key: "users", label: "Users", Icon: Users, to: "/staff-verifications" },
  { key: "security", label: "Security (coming soon)", Icon: Lock, to: null },
  { key: "settings", label: "Settings", Icon: SettingsIcon, to: "/staff-settings" },
  { key: "alerts", label: "Notifications (coming soon)", Icon: Bell, to: null },
];

function HeaderNav({ active }) {
  return (
    <nav className="hidden items-center gap-1 sm:flex">
      {NAV_ITEMS.map(({ key, label, Icon, to }) => {
        const isActive = key === active;
        const content = (
          <span
            title={label}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
              isActive
                ? "bg-white shadow-sm"
                : to
                ? "text-slate-500 hover:bg-white/70 hover:text-blue-600"
                : "cursor-not-allowed text-slate-400"
            }`}
            style={isActive ? { color: Colors.blue } : undefined}
          >
            <Icon size={17} />
          </span>
        );
        return to ? (
          <Link key={key} to={to} aria-label={label}>
            {content}
          </Link>
        ) : (
          <span key={key} aria-disabled="true">
            {content}
          </span>
        );
      })}
    </nav>
  );
}

// Shared header for every staff-portal page (currently StaffDashboard and
// StaffSettings). Pass `active` (a NAV_ITEMS key) to highlight the current
// page, mirroring how the patient/doctor Navbar takes an `active` prop.
export default function StaffHeader({ active }) {
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/staff-login");
  };

  return (
    <header className="border-b" style={{ background: Colors.headerBg, borderColor: Colors.cardBorder }}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link to="/staff-dashboard" className="flex shrink-0 items-center gap-2">
          <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
          <span className="text-xl font-semibold text-slate-700">Talk2Doc</span>
          <span className="ml-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold" style={{ color: Colors.blue }}>
            Staff Portal
          </span>
        </Link>

        <div className="flex items-center gap-3">
          <HeaderNav active={active} />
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
  );
}

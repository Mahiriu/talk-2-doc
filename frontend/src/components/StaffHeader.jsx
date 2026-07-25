import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LayoutDashboard, Users, Bell, Settings as SettingsIcon, Banknote, Undo2 } from "lucide-react";
import Logo from "../assets/logo.png";
import { isAuthenticated } from "../api/authService";
import { getUnreadNotificationCount, NOTIFICATIONS_CHANGED_EVENT } from "../api/notificationHandler";
import { getPendingRefundCount, REFUNDS_CHANGED_EVENT } from "../api/paymentHandler";

const Colors = {
  headerBg: "#d9ebef",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  blue: "#2563eb",
};

const UNREAD_POLL_MS = 30000;

// Deliberately not the shared Navbar component — it hardcodes patient/doctor
// nav items and would show staff users the wrong menu. Every item here is a
// real destination (no "coming soon" placeholders), each with a hover
// tooltip since the icon alone doesn't label itself.
const NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/staff-dashboard" },
  { key: "users", label: "Doctors", Icon: Users, to: "/staff-verifications" },
  { key: "earnings", label: "Overall Earnings", Icon: Banknote, to: "/staff-earnings" },
  { key: "refunds", label: "Refunds", Icon: Undo2, to: "/staff-refunds" },
  { key: "alerts", label: "Notifications", Icon: Bell, to: "/notifications" },
  { key: "settings", label: "Settings", Icon: SettingsIcon, to: "/staff-settings" },
];

function HeaderBadge({ count }) {
  if (!count) return null;
  return (
    <span
      className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white"
      style={{ background: "#dc2626" }}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

function HeaderNav({ active, unreadCount, refundCount }) {
  return (
    <nav className="hidden items-center gap-1 sm:flex">
      {NAV_ITEMS.map(({ key, label, Icon, to }) => {
        const isActive = key === active;
        return (
          <Link key={key} to={to} aria-label={label} className="group relative flex h-9 w-9 items-center justify-center">
            <span
              className={`relative flex h-9 w-9 items-center justify-center rounded-full transition ${
                isActive ? "bg-white shadow-sm" : "text-slate-500 hover:bg-white/70 hover:text-blue-600"
              }`}
              style={isActive ? { color: Colors.blue } : undefined}
            >
              <Icon size={17} />
              {key === "alerts" && <HeaderBadge count={unreadCount} />}
              {key === "refunds" && <HeaderBadge count={refundCount} />}
            </span>
            <span
              role="tooltip"
              className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 -translate-x-1/2 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
              style={{ background: Colors.textDark }}
            >
              {label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

// Shared header for every staff-portal page (currently StaffDashboard and
// StaffSettings). Pass `active` (a NAV_ITEMS key) to highlight the current
// page, mirroring how the patient/doctor Navbar takes an `active` prop.
export default function StaffHeader({ active }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const [refundCount, setRefundCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated()) return;
    let mounted = true;
    const poll = () => getUnreadNotificationCount().then((n) => mounted && setUnreadCount(n)).catch(() => {});
    poll();
    const id = setInterval(poll, UNREAD_POLL_MS);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    return () => {
      mounted = false;
      clearInterval(id);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated()) return;
    let mounted = true;
    const poll = () => getPendingRefundCount().then((n) => mounted && setRefundCount(n)).catch(() => {});
    poll();
    const id = setInterval(poll, UNREAD_POLL_MS);
    window.addEventListener(REFUNDS_CHANGED_EVENT, poll);
    return () => {
      mounted = false;
      clearInterval(id);
      window.removeEventListener(REFUNDS_CHANGED_EVENT, poll);
    };
  }, []);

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

        <HeaderNav active={active} unreadCount={unreadCount} refundCount={refundCount} />
      </div>
    </header>
  );
}


import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LayoutDashboard, Users, IdCard, Bell, Settings as SettingsIcon, Banknote, Undo2, Menu, X, CircleHelp, Sun, Moon } from "lucide-react";
import Logo from "../assets/logo.png";
import { isAuthenticated } from "../api/authService";
import { getUnreadNotificationCount, NOTIFICATIONS_CHANGED_EVENT } from "../api/notificationHandler";
import { getPendingRefundCount, REFUNDS_CHANGED_EVENT } from "../api/paymentHandler";
import { useUserGuide } from "../hooks/useUserGuide";
import { useTheme } from "../hooks/useTheme";
import { saveTheme } from "../utils/theme";
import { PAGE_RESET } from "../utils/pageReset";
import AppSidebar, { SidebarButton } from "./AppSidebar";

const Colors = {
  headerBg: "#D9EBEF",
  cardBorder: "#cce3e8",
  textDark: "#1f2731",
  blue: "#2563eb",
};

const UNREAD_POLL_MS = 30000;

// Same sun / moon as the patient/doctor account menu (components/ProfileMenu.jsx);
// the switch uses the admin portal's blue instead of teal.
const SUN = "#f59e0b";
const MOON = "#f7c948";
const SWITCH_ON = Colors.blue;
const SWITCH_OFF = "#cbd5e1";

// The sun turns and shrinks away as the moon turns in (or the reverse).
function ThemeIcon({ dark, size }) {
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      <Sun
        size={size}
        aria-hidden="true"
        className={`absolute inset-0 transition-all duration-500 ease-out ${
          dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"
        }`}
        style={{ color: SUN }}
      />
      <Moon
        size={size}
        aria-hidden="true"
        className={`absolute inset-0 transition-all duration-500 ease-out ${
          dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0"
        }`}
        style={{ color: MOON }}
      />
    </span>
  );
}

// Deliberately not the shared Navbar component — it hardcodes patient/doctor
// nav items and would show staff users the wrong menu. Every item here is a
// real destination (no "coming soon" placeholders), each with a hover
// tooltip since the icon alone doesn't label itself.
const NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/admin-dashboard" },
  { key: "users", label: "Doctors", Icon: Users, to: "/admin-verifications" },
  { key: "patient_ids", label: "Patients", Icon: IdCard, to: "/admin-verifications?tab=patients" },
  { key: "earnings", label: "Overall Earnings", Icon: Banknote, to: "/admin-earnings" },
  { key: "refunds", label: "Refunds", Icon: Undo2, to: "/admin-refunds" },
  { key: "alerts", label: "Notifications", Icon: Bell, to: "/notifications" },
  { key: "settings", label: "Settings", Icon: SettingsIcon, to: "/admin-settings" },
];

function HeaderBadge({ count }) {
  if (!count) return null;
  return (
    <span
      className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold text-white"
      style={{ background: "#dc2626" }}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

function HeaderNav({ active, unreadCount, refundCount, onOpenGuide, dark }) {
  return (
    <nav className="hidden items-center gap-1 sm:flex">
      {NAV_ITEMS.map(({ key, label, Icon, to }) => {
        const isActive = key === active;
        return (
          <Link key={key} to={to} state={isActive ? PAGE_RESET : undefined} aria-label={label} className="group relative flex h-9 w-9 items-center justify-center rounded-full">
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
      {/* Opens the User Guide. data-guide lets the tour's last step point
          here (constants/userGuide.js). */}
      <button
        type="button"
        onClick={onOpenGuide}
        aria-label="User Guide"
        data-guide="nav-guide"
        className="group relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full"
      >
        <span className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-white/70 hover:text-blue-600">
          <CircleHelp size={17} />
        </span>
        <span
          role="tooltip"
          className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 -translate-x-1/2 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
          style={{ background: Colors.textDark }}
        >
          User Guide
        </span>
      </button>
      {/* Light / dark mode for this admin account. */}
      <button
        type="button"
        role="switch"
        aria-checked={dark}
        aria-label={dark ? "Dark mode is on. Switch to light mode" : "Light mode is on. Switch to dark mode"}
        onClick={() => saveTheme(dark ? "light" : "dark")}
        data-guide="admin-theme"
        className="group relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full"
      >
        <span className="relative flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/70">
          <ThemeIcon dark={dark} size={17} />
        </span>
        <span
          role="tooltip"
          className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 -translate-x-1/2 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
          style={{ background: Colors.textDark }}
        >
          {dark ? "Dark mode" : "Light mode"}
        </span>
      </button>
    </nav>
  );
}

// Mobile/tablet dropdown row (visible below the `sm` breakpoint). Same items,
// same links and same badges as the desktop icon row, but with text labels
// since there's no hover tooltip on touch devices.
function MobileItem({ label, Icon, to, active, onNavigate, badge }) {
  return (
    <Link
      to={to}
      state={active ? PAGE_RESET : undefined}
      onClick={onNavigate}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
        active ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50"
      }`}
    >
      <Icon size={18} />
      {label}
      {badge > 0 && (
        <span
          className="ml-auto flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold text-white"
          style={{ background: "#dc2626" }}
        >
          {badge > 9 ? "9+" : badge}
        </span>
      )}
    </Link>
  );
}

// Shared header for every staff-portal page (currently StaffDashboard and
// StaffSettings). Pass `active` (a NAV_ITEMS key) to highlight the current
// page, mirroring how the patient/doctor Navbar takes an `active` prop.
export default function AdminHeader({ active }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const [refundCount, setRefundCount] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef(null);
  const { openGuide } = useUserGuide();
  const dark = useTheme() === "dark";

  // Close the mobile dropdown when clicking anywhere outside the header.
  useEffect(() => {
    function handleOutsideClick(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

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

  const toggleTheme = () => saveTheme(dark ? "light" : "dark");
  const badgeFor = (key) => (key === "alerts" ? unreadCount : key === "refunds" ? refundCount : 0);

  return (
    <>
    {/* Tablets and desktops: the side navigation; phones keep the top bar. */}
    <AppSidebar
      homeTo="/admin-dashboard"
      portalLabel="Admin Portal"
      accent="blue"
      items={NAV_ITEMS.map((item) => ({ ...item, badge: badgeFor(item.key) }))}
      active={active}
      footer={
        <>
          <SidebarButton accent="blue" label="User Guide" onClick={openGuide} data-guide="nav-guide" icon={<CircleHelp size={19} className="shrink-0" aria-hidden="true" />} />
          <SidebarButton
            accent="blue"
            label={dark ? "Dark mode" : "Light mode"}
            role="switch"
            aria-checked={dark}
            aria-label={dark ? "Dark mode is on. Switch to light mode" : "Light mode is on. Switch to dark mode"}
            onClick={toggleTheme}
            icon={<ThemeIcon dark={dark} size={19} />}
          >
            <span
              aria-hidden="true"
              className="relative ml-auto hidden h-4 w-7 shrink-0 rounded-full transition-colors duration-300 lg:block"
              style={{ background: dark ? SWITCH_ON : SWITCH_OFF }}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-3 w-3 rounded-full shadow-sm transition-transform duration-300 ease-out ${dark ? "translate-x-3" : "translate-x-0"}`}
                style={{ background: "#fdfdfd" }}
              />
            </span>
          </SidebarButton>
        </>
      }
    />
    <header
      ref={rootRef}
      data-portal="admin"
      className="relative z-40 border-b md:hidden"
      style={{ background: Colors.headerBg, borderColor: Colors.cardBorder }}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link to="/admin-dashboard" className="flex shrink-0 items-center gap-2" onClick={() => setMenuOpen(false)}>
          <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
          <span className="text-xl font-semibold text-slate-700">Talk2Doc</span>
          <span className="ml-1 rounded-full bg-white px-2.5 py-0.5 text-[0.6875rem] font-semibold" style={{ color: Colors.blue }}>
            Admin Portal
          </span>
        </Link>

        <HeaderNav active={active} unreadCount={unreadCount} refundCount={refundCount} onOpenGuide={openGuide} dark={dark} />

        {/* Hamburger toggle — only shown below the `sm` breakpoint, where the
            icon row above is hidden. */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          data-guide="nav-menu"
          className="relative text-slate-700 sm:hidden"
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
          {/* Surface pending items on the toggle so they aren't hidden while
              the menu is closed. */}
          {!menuOpen && <HeaderBadge count={unreadCount + refundCount} />}
        </button>
      </div>
      

      {/* Mobile dropdown */}
      {menuOpen && (
        <div className="absolute right-4 top-full z-20 mt-1 w-60 rounded-xl border border-[#eef0f2] bg-white p-2 shadow-lg sm:hidden">
          {NAV_ITEMS.map(({ key, label, Icon, to }) => (
            <MobileItem
              key={key}
              label={label}
              Icon={Icon}
              to={to}
              active={key === active}
              onNavigate={() => setMenuOpen(false)}
              badge={key === "alerts" ? unreadCount : key === "refunds" ? refundCount : 0}
            />
          ))}
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              openGuide();
            }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <CircleHelp size={18} />
            User Guide
          </button>
          {/* The menu stays open so the change is seen happening. */}
          <button
            type="button"
            role="switch"
            aria-checked={dark}
            aria-label={dark ? "Dark mode is on. Switch to light mode" : "Light mode is on. Switch to dark mode"}
            onClick={() => saveTheme(dark ? "light" : "dark")}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <ThemeIcon dark={dark} size={18} />
            <span className="flex-1">{dark ? "Dark mode" : "Light mode"}</span>
            <span
              aria-hidden="true"
              className="relative h-4 w-7 shrink-0 rounded-full transition-colors duration-300"
              style={{ background: dark ? SWITCH_ON : SWITCH_OFF }}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-3 w-3 rounded-full shadow-sm transition-transform duration-300 ease-out ${
                  dark ? "translate-x-3" : "translate-x-0"
                }`}
                style={{ background: "#fdfdfd" }}
              />
            </span>
          </button>
        </div>
      )}
    </header>
    </>
  );
}
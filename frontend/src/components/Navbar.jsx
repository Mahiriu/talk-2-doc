import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  Bell,
  Menu,
  X,
  CircleHelp,
  Stethoscope,
  Pill,
  NotebookPen,
  Settings,
  FlaskConical,
  Send,
} from "lucide-react";
import Logo from "../assets/logo.png";
import { useAuthSession } from "../hooks/useAuthSession";
import { resolveMediaUrl, signedUrlExpiry } from "../api/axios";
import { getMe } from "../api/authService";
import { getUnreadNotificationCount, getRecordsUnread, NOTIFICATIONS_CHANGED_EVENT } from "../api/notificationHandler";
import { useUserGuide } from "../hooks/useUserGuide";
import { PAGE_RESET } from "../utils/pageReset";
import ProfileMenu from "./ProfileMenu";
import ExploreMenu from "./ExploreMenu";
import AppSidebar, { SidebarButton, SidebarLink } from "./AppSidebar";

export function PatientHistoryIcon({ size = 24, color = "currentColor", ...props }) {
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
      <span className="text-xl font-semibold text-slate-700">Talk2Doc</span>
    </div>
  );
}

// Canonical nav destinations per role. Kept here as the single source of
// truth so every page's icon row, mobile dropdown, and active-highlight stay
// in sync — previously each page hand-copied its own (slightly different)
// list. `to: undefined` marks a feature that isn't wired up yet. Chat/profile
// icons were dropped from this row — profile already lives in the
// ProfileMenu dropdown, and chat happens inside the appointment's Waiting
// Room instead.
const DOCTOR_NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/doctor-dashboard" },
  { key: "records", label: "Records", Icon: FileText, to: "/patient-records" },
  { key: "prescriptions", label: "My Prescriptions", Icon: Pill, to: "/my-prescriptions" },
  { key: "appointments", label: "Appointments", Icon: PatientHistoryIcon, to: "/appointments" },
  { key: "alerts", label: "Notifications", Icon: Bell, to: "/notifications" },
];

const PATIENT_NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/patient-dashboard" },
  { key: "appointments", label: "My Appointments", Icon: PatientHistoryIcon, to: "/appointments" },
  { key: "alerts", label: "Notifications", Icon: Bell, to: "/notifications" },
];

// The patient's records, kept as their own group in the sidebar: each opens
// that tab of the profile page (PatientProfile.jsx reads ?tab=).
const PATIENT_RECORD_ITEMS = [
  { key: "records-doctor", tab: "doctor", label: "My Doctor", Icon: Stethoscope, to: "/patient-profile?tab=doctor" },
  { key: "records-prescription", tab: "prescription", label: "Prescription", Icon: Pill, to: "/patient-profile?tab=prescription" },
  { key: "records-notes", tab: "notes", label: "Notes", Icon: NotebookPen, to: "/patient-profile?tab=notes" },
  { key: "records-labs", tab: "labs", label: "Lab Requests", Icon: FlaskConical, to: "/patient-profile?tab=labs" },
  { key: "records-referrals", tab: "referrals", label: "Referrals", Icon: Send, to: "/patient-profile?tab=referrals" },
];

// `tip` is the tooltip: these links already show their name, so it says
// where each one leads instead of repeating it.
const GUEST_LINKS = [
  { key: "login", label: "Log In", to: "/login", tip: "Log in to your account" },
  { key: "register", label: "Register", to: "/patient-register", tip: "Create a patient account" },
  { key: "doctor-register", label: "Are you a Doctor?", to: "/doctor-register", pill: true, tip: "Register as a doctor" },
];

function NavBadge({ count }) {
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

function NavIcon({ label, Icon, to, active, badge }) {
  const content = (
    <span
      className={`relative flex items-center justify-center rounded-full p-2 transition ${
        active
          ? "bg-white text-teal-700 shadow-sm"
          : to
          ? "text-slate-600 hover:bg-white/70 hover:text-teal-600"
          : "cursor-not-allowed text-slate-400"
      }`}
    >
      <Icon size={18} />
      <NavBadge count={badge} />
    </span>
  );
  // t2d-tip + data-tip draw the tooltip under the icon (see index.css). It
  // replaces the browser's own `title` tooltip, which would show as well.
  return to ? (
    <Link to={to} state={active ? PAGE_RESET : undefined} aria-label={label} data-tip={label} className="t2d-tip inline-flex rounded-full">
      {content}
    </Link>
  ) : (
    <span aria-disabled="true" data-tip={`${label} (coming soon)`} className="t2d-tip inline-flex rounded-full">
      {content}
    </span>
  );
}

function MobileItem({ label, Icon, to, active, onNavigate, badge }) {
  const className = `flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
    active ? "bg-teal-50 text-teal-700" : to ? "text-slate-700 hover:bg-slate-50" : "cursor-not-allowed text-slate-400"
  }`;
  const content = (
    <>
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
    </>
  );
  return to ? (
    <Link to={to} state={active ? PAGE_RESET : undefined} onClick={onNavigate} className={className}>
      {content}
    </Link>
  ) : (
    <span className={className} title="Coming soon">
      {content}
    </span>
  );
}

// Single shared header for every page in the app. Shows the role-aware
// dashboard nav (icon row + ProfileMenu) when logged in, or marketing links
// (Log In / Register / "Are you a Doctor?") when logged out — so pages no
// longer need to hand-roll either version or branch on auth state themselves.
// Pass `active` (a nav item `key`) to highlight the current page.
const UNREAD_POLL_MS = 30000;

// sidebarOnly: just the tablet/desktop sidebar, for pages that bring their
// own phone header (the consultation room).
export default function Navbar({ active, sidebarOnly = false }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // Patients: new prescriptions / lab requests / referrals not opened yet.
  const [recordsUnread, setRecordsUnread] = useState({});
  const rootRef = useRef(null);
  const { openGuide } = useUserGuide();

  // Live: follows log in / log out in this tab and in other tabs.
  const { user: rawUser } = useAuthSession();
  // Only patient/doctor sessions get the authed nav. A staff (or any other
  // unexpected) role falls back to the guest header instead of being
  // silently treated as a patient — page-level useRoleGuard checks are what
  // actually keep staff off these pages; this is just a second line of
  // defense in case a page is ever missing one.
  const authed = rawUser?.role === "doctor" || rawUser?.role === "patient";
  const user = authed ? rawUser : null;
  const role = user?.role === "doctor" ? "doctor" : "patient";
  const navItems = role === "doctor" ? DOCTOR_NAV_ITEMS : PATIENT_NAV_ITEMS;
  const photoUrl = user?.profile_picture ? resolveMediaUrl(user.profile_picture) : undefined;

  // The saved user's photo link was signed at login and expires: when it does,
  // fetch the profile again, which saves a new link and updates this picture.
  useEffect(() => {
    const expiry = photoUrl ? signedUrlExpiry(photoUrl) : null;
    if (expiry == null) return undefined;
    const timer = setTimeout(() => getMe().catch(() => {}), Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [photoUrl]);

  // On the profile page, the open records tab lights up its sidebar link.
  const { pathname, search } = useLocation();
  const openRecord = pathname === "/patient-profile" ? PATIENT_RECORD_ITEMS.find((i) => i.tab === new URLSearchParams(search).get("tab")) : null;
  const sidebarActive = openRecord ? openRecord.key : active;
  const sections =
    role === "patient"
      ? [{ key: "records", title: "My Records", guide: "profile-tabs", items: PATIENT_RECORD_ITEMS.map((i) => ({ ...i, badge: recordsUnread[i.tab] || 0 })) }]
      : [];

  useEffect(() => {
    function handleOutsideClick(e) {
      // Only the menu itself and the button that toggles it count as
      // "inside" — anywhere else, the rest of the navbar included, closes it.
      if (!e.target.closest?.("[data-nav-menu]")) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!authed) return;
    let mounted = true;
    // One check at a time: a re-poll asked for while one is still pending
    // (a slow connection, or several "changed" signals in a row) is skipped
    // instead of stacking up more requests.
    let polling = false;
    const poll = () => {
      if (polling) return;
      polling = true;
      Promise.allSettled([
        getUnreadNotificationCount().then((n) => mounted && setUnreadCount(n)),
        role === "patient" ? getRecordsUnread().then((c) => mounted && setRecordsUnread(c || {})) : null,
      ]).finally(() => {
        polling = false;
      });
    };
    poll();
    const id = setInterval(poll, UNREAD_POLL_MS);
    // Also re-poll immediately whenever something in this tab marks a
    // notification read (Notifications page, or reading a chat thread),
    // instead of leaving the badge stale for up to UNREAD_POLL_MS.
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    return () => {
      mounted = false;
      clearInterval(id);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    };
  }, [authed, role]);

  return (
    <>
    {/* Signed in, on tablets and desktops: the side navigation instead of the
        top bar (which stays for phones, and for guests everywhere). */}
    {authed && (
      <AppSidebar
        homeTo={navItems[0].to}
        items={navItems.map((item) => ({ ...item, badge: item.key === "alerts" ? unreadCount : 0 }))}
        active={sidebarActive}
        sections={sections}
        footer={
          <>
            <SidebarLink label="Settings" Icon={Settings} to="/settings" active={sidebarActive === "settings"} />
            <SidebarButton label="User Guide" onClick={openGuide} data-guide="nav-guide" icon={<CircleHelp size={19} className="shrink-0" aria-hidden="true" />} />
            <ProfileMenu photoUrl={photoUrl} placement="sidebar" />
          </>
        }
      />
    )}
    {!sidebarOnly && (
    <header
      ref={rootRef}
      className={`sticky top-0 z-40 border-b border-slate-200/70 shadow-xs ${authed ? "md:hidden" : ""}`}
      style={{ backgroundColor: "#D9EBEF" }}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        {/* Logged-in users can't return to the landing page (see LandingRoute
            in App.jsx), so their logo goes to their dashboard instead. */}
        <div className="flex min-w-0 items-center gap-3">
          <Link to={user ? navItems[0].to : "/"} className="shrink-0" onClick={() => setMenuOpen(false)}>
            <LogoDisplay />
          </Link>
        </div>

        {/* Desktop row: nav icons and the avatar are one group so they stay
            clustered together on the right instead of `justify-between`
            spreading them apart on wide screens. */}
        <div className="flex items-center gap-4">
          {/* Guests only: site links from the footer, as their own control
              rather than extra rows in the mobile hamburger menu. */}
          {!authed && <ExploreMenu onOpen={() => setMenuOpen(false)} />}
          <nav className="hidden items-center gap-2 sm:flex">
            {authed
              ? navItems.map(({ key, label, Icon, to }) => (
                  <NavIcon
                    key={key}
                    label={label}
                    Icon={Icon}
                    to={to}
                    active={active === key}
                    badge={key === "alerts" ? unreadCount : 0}
                  />
                ))
              : GUEST_LINKS.map((l) => (
                  <Link
                    key={l.key}
                    to={l.to}
                    data-tip={l.tip}
                    className={
                      l.pill
                        ? "t2d-tip ml-2 rounded-full border border-teal-400 px-4 py-1.5 text-sm font-medium text-teal-600 transition hover:bg-teal-50"
                        : "t2d-tip rounded-full px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-white/70 hover:text-teal-600"
                    }
                  >
                    {l.label}
                  </Link>
                ))}
            {/* Opens the User Guide. data-guide lets the tour's last step
                point back at this button ("find the guide again here"). */}
            {authed && (
              <button
                type="button"
                onClick={openGuide}
                aria-label="User Guide"
                data-tip="User Guide"
                data-guide="nav-guide"
                className="t2d-tip flex items-center justify-center rounded-full p-2 text-slate-600 transition hover:bg-white/70 hover:text-teal-600"
              >
                <CircleHelp size={18} />
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3">
            {authed && <ProfileMenu photoUrl={photoUrl} />}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              data-guide="nav-menu"
              data-nav-menu
              className="text-slate-700 sm:hidden"
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile dropdown */}
      {menuOpen && (
        <div
          data-nav-menu
          className="absolute right-4 top-full z-20 mt-1 w-60 rounded-xl border border-[#eef0f2] bg-white p-2 shadow-lg sm:hidden"
        >
          {authed
            ? navItems.map(({ key, label, Icon, to }) => (
                <MobileItem
                  key={key}
                  label={label}
                  Icon={Icon}
                  to={to}
                  active={active === key}
                  onNavigate={() => setMenuOpen(false)}
                  badge={key === "alerts" ? unreadCount : 0}
                />
              ))
            : GUEST_LINKS.map((l) => (
                <Link
                  key={l.key}
                  to={l.to}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  {l.label}
                </Link>
              ))}
          {authed && (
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
          )}
        </div>
      )}
    </header>
    )}
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, User, Settings, LogOut, Sun, Moon } from "lucide-react";
import { getCurrentUser, logout } from "../api/authService";
import LogoutConfirmModal from "./LogoutConfirmModal";
import { useTheme } from "../hooks/useTheme";
import { saveTheme } from "../utils/theme";
import { PAGE_RESET } from "../utils/pageReset";

const GREEN = "#16a34a";
const BORDER = "#eef0f2";
// The mode switch: a warm sun by day, the Starry Night's yellow moon by night.
const SUN = "#f59e0b";
const MOON = "#f7c948";
const SWITCH_OFF = "#cbd5e1";
const SWITCH_ON = "#14b8a6";

function initialsOf(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

// Avatar + small green chevron badge that opens a "Profile / Settings /
// Log out" dropdown. Used in every logged-in header (patient and doctor alike) so
// there's one consistent account menu instead of a dead-end avatar.
// placement="sidebar" (components/AppSidebar.jsx): a full-width row with the
// name beside the avatar on desktop, and the menu opening upward.
export default function ProfileMenu({ name, photoUrl, size = "h-8 w-8", placement = "header" }) {
  const inSidebar = placement === "sidebar";
  const [open, setOpen] = useState(false);
  const dark = useTheme() === "dark";
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const rootRef = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Logging out lands on the public landing page rather than the login form.
  const confirmLogout = () => {
    logout({ byUser: true });
    setShowLogoutConfirm(false);
    navigate("/");
  };

  const user = getCurrentUser();
  const displayName = name || (user ? `${user.first_name} ${user.last_name}`.trim() : "Account");
  const profileTo = user?.role === "doctor" ? "/doctor-profile" : "/patient-profile";

  useEffect(() => {
    function handleOutsideClick(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

  return (
    <div className={inSidebar ? "relative w-full" : "relative"} ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        // Tooltip (see index.css) — dropped while the menu is open, where it
        // would sit on top of the menu itself.
        data-tip={open ? undefined : "Account"}
        className={
          inSidebar
            ? "t2d-tip t2d-tip-right relative flex w-full items-center justify-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/70 lg:justify-start"
            : "t2d-tip relative flex shrink-0 items-center rounded-full"
        }
      >
        <span className="relative shrink-0">
        <span
          className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold`}
          style={{ background: photoUrl ? undefined : avatarColor(displayName), color: "#374151" }}
        >
          {photoUrl ? (
            <img src={photoUrl} alt={displayName} className="h-full w-full object-cover" />
          ) : (
            initialsOf(displayName)
          )}
        </span>
        <span
          className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white"
          style={{ background: GREEN }}
        >
          <ChevronDown size={9} color="white" strokeWidth={3} />
        </span>
        </span>
        {inSidebar && (
          <span className="hidden min-w-0 flex-1 truncate text-sm font-medium text-slate-700 lg:block">{displayName}</span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute z-50 w-44 rounded-xl bg-white p-1.5 shadow-lg ${inSidebar ? "bottom-full left-0 mb-2" : "right-0 top-full mt-2"}`}
          style={{ border: `1px solid ${BORDER}` }}
        >
          <Link
            role="menuitem"
            to={profileTo}
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <User size={16} className="text-teal-500" />
            Profile
          </Link>
          {/* The sidebar (md and up) already has its own Settings link, so
              only the phone header's menu, which has no sidebar, offers it.
              Like that link, it starts Settings over when already there. */}
          {!inSidebar && (
            <Link
              role="menuitem"
              to="/settings"
              state={pathname === "/settings" ? PAGE_RESET : undefined}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Settings size={16} className="text-teal-500" />
              Settings
            </Link>
          )}
          {/* Light / dark mode. The menu stays open so the change is seen
              happening: the sun turns and shrinks away as the moon turns in
              (or the reverse), the switch slides, and the page fades over. */}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={dark}
            aria-label={dark ? "Dark mode is on. Switch to light mode" : "Light mode is on. Switch to dark mode"}
            onClick={() => saveTheme(dark ? "light" : "dark")}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <span className="relative h-4 w-4 shrink-0">
              <Sun
                size={16}
                aria-hidden="true"
                className={`absolute inset-0 transition-all duration-500 ease-out ${
                  dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"
                }`}
                style={{ color: SUN }}
              />
              <Moon
                size={16}
                aria-hidden="true"
                className={`absolute inset-0 transition-all duration-500 ease-out ${
                  dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0"
                }`}
                style={{ color: MOON }}
              />
            </span>
            <span className="flex-1 whitespace-nowrap">{dark ? "Dark mode" : "Light mode"}</span>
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
          <div className="my-1 border-t" style={{ borderColor: BORDER }} />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setShowLogoutConfirm(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-600 transition hover:bg-red-50"
          >
            <LogOut size={16} />
            Log out
          </button>
        </div>
      )}

      <LogoutConfirmModal
        open={showLogoutConfirm}
        onCancel={() => setShowLogoutConfirm(false)}
        onConfirm={confirmLogout}
      />
    </div>
  );
}

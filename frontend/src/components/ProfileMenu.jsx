import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, User, Settings, LogOut } from "lucide-react";
import { getCurrentUser, logout } from "../api/authService";
import LogoutConfirmModal from "./LogoutConfirmModal";

const GREEN = "#16a34a";
const BORDER = "#eef0f2";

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
export default function ProfileMenu({ name, photoUrl, size = "h-8 w-8" }) {
  const [open, setOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const rootRef = useRef(null);
  const navigate = useNavigate();

  // Logging out lands on the public landing page rather than the login form.
  const confirmLogout = () => {
    logout();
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
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        // Tooltip (see index.css) — dropped while the menu is open, where it
        // would sit on top of the menu itself.
        data-tip={open ? undefined : "Account"}
        className="t2d-tip relative flex shrink-0 items-center rounded-full"
      >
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
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-2 w-44 rounded-xl bg-white p-1.5 shadow-lg"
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
          <Link
            role="menuitem"
            to="/settings"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Settings size={16} className="text-teal-500" />
            Settings
          </Link>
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

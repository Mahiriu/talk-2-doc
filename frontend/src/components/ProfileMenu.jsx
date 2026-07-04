import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, User, Settings } from "lucide-react";
import { getCurrentUser } from "../api/authService";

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

// Avatar + small green chevron badge that opens a "Profile / Settings"
// dropdown. Used in every logged-in header (patient and doctor alike) so
// there's one consistent account menu instead of a dead-end avatar.
export default function ProfileMenu({ name, photoUrl, size = "h-8 w-8" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  const user = getCurrentUser();
  const displayName = name || (user ? `${user.first_name} ${user.last_name}`.trim() : "Account");
  const profileTo = user?.role === "doctor" ? "/doctor-profile" : "/patient-profile";

  useEffect(() => {
    function handleOutsideClick(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="relative flex shrink-0 items-center"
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
        </div>
      )}
    </div>
  );
}

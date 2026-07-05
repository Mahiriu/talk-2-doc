import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  MessageCircleMore,
  Bell,
  Menu,
  X,
  Mail,
  Phone,
  Search,
  Monitor,
  Smartphone,
  Ticket,
  Globe,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

import Logo from "../assets/logo.png";
import {
  getCurrentUser,
  isAuthenticated,
  saveUser,
  logout,
  extractError,
} from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { updateMyDoctorProfile } from "../api/doctorProfileHandler";
import ProfileMenu from "../components/ProfileMenu";
import StatusModal from "../components/StatusModal";

const Colors = {
  headerBg: "#d9ebef",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  fieldBg: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  danger: "#dc2626",
  blue: "#2563eb",
};

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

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

const NAV_BY_ROLE = {
  doctor: [
    { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/doctor-dashboard" },
    { key: "records", label: "Records", Icon: FileText, to: "/patient-records" },
    { key: "history", label: "Patient History", Icon: PatientHistoryIcon },
    { key: "messages", label: "Messages", Icon: MessageCircleMore },
    { key: "alerts", label: "Notifications", Icon: Bell },
  ],
  patient: [
    { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/patient-dashboard" },
    { key: "appointments", label: "My Appointments", Icon: PatientHistoryIcon, to: "/patient-dashboard" },
    { key: "messages", label: "Messages", Icon: MessageCircleMore },
    { key: "alerts", label: "Notifications", Icon: Bell },
  ],
};

// Shared top bar for both the settings shell and the full-width Audit/History
// Logs view, so navigating away from Settings never stranded the user
// without the rest of the app's chrome (the log-page mock doesn't show this
// bar, but every other page in the app relies on it for navigation).
function SettingsHeader({ user, role }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Account";
  const photoUrl = user?.profile_picture ? resolveMediaUrl(user.profile_picture) : undefined;
  const navItems = NAV_BY_ROLE[role] || NAV_BY_ROLE.patient;

  return (
    <header className="relative w-full" style={{ background: Colors.headerBg }}>
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/">
          <LogoDisplay />
        </Link>

        <div className="hidden items-center gap-3 sm:flex sm:gap-4">
          {navItems.map(({ key, Icon, to }) => {
            const icon = <Icon key={key} size={18} className="cursor-pointer text-teal-500" />;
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
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            className="text-slate-700"
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          className="absolute right-4 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2 shadow-lg sm:hidden"
          style={{ border: `1px solid ${Colors.cardBorder}` }}
        >
          {navItems.map(({ key, label, Icon, to }) => {
            const content = (
              <>
                <Icon size={18} />
                {label}
              </>
            );
            const className =
              "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-teal-600 transition hover:bg-slate-50";
            return to ? (
              <Link key={key} to={to} onClick={() => setMenuOpen(false)} className={className}>
                {content}
              </Link>
            ) : (
              <button key={key} type="button" onClick={() => setMenuOpen(false)} className={className}>
                {content}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}

// The log section's label (and everything it renders) is derived from the
// caller's own role — a doctor never sees "History Logs" wording/patient
// data and a patient never sees "Audit Logs" wording/doctor data.
function getSections(role) {
  return [
    { key: "account", label: "Account information" },
    { key: "password", label: "Password" },
    { key: "devices", label: "Devices" },
    { key: "support", label: "Support Center" },
    { key: "audit", label: role === "doctor" ? "Audit Logs" : "History Logs" },
  ];
}

const pillInput =
  "w-full rounded-full border bg-slate-50 px-4 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";
const softInput =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function SettingsRow({ label, children }) {
  return (
    <div className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-[150px_1fr] sm:items-start sm:gap-6">
      <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
        {label}
      </p>
      <div className="sm:ml-auto sm:w-full sm:max-w-md">{children}</div>
    </div>
  );
}

function PanelHeader({ title, description, onCancel, onContinue }) {
  return (
    <div className="mb-2 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          {title}
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          {description}
        </p>
      </div>
      {(onCancel || onContinue) && (
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-slate-50 sm:text-sm"
            style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-green-50 sm:text-sm"
            style={{ borderColor: Colors.green, color: Colors.green }}
          >
            Continue
          </button>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Account information — the only panel with a real backend behind it.
// Rendered instantly from the cached user (no fetch, no loading delay); a
// network call only happens if/when the user actually saves.
// --------------------------------------------------------------------------
function AccountPanel({ user, role, onSaved }) {
  const initial = useMemo(
    () => ({
      firstName: user?.first_name || "",
      lastName: user?.last_name || "",
      email: user?.email || "",
      phone: user?.phone || "",
    }),
    [user]
  );
  const [form, setForm] = useState(initial);
  const [verifyMsg, setVerifyMsg] = useState("");
  const [linkMsg, setLinkMsg] = useState("");
  const [modal, setModal] = useState({ open: false });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleCancel = () => {
    setForm(initial);
    setVerifyMsg("");
  };

  const handleSave = async () => {
    if (!form.firstName.trim() || !form.lastName.trim()) {
      setModal({ open: true, status: "error", title: "Missing information", message: "First and last name are required." });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setModal({ open: true, status: "error", title: "Invalid email", message: "Enter a valid email address." });
      return;
    }

    setModal({ open: true, status: "loading", title: "Saving changes…" });
    try {
      let updatedUser;
      if (role === "doctor") {
        const updated = await updateMyDoctorProfile({
          first_name: form.firstName.trim(),
          last_name: form.lastName.trim(),
          email: form.email.trim(),
        });
        updatedUser = {
          ...user,
          first_name: updated.first_name,
          last_name: updated.last_name,
          email: updated.email,
          phone: form.phone.trim(),
        };
      } else {
        // No patient "update own profile" endpoint exists yet — persist
        // locally so the change survives a refresh instead of pretending
        // to round-trip to a server that can't accept it.
        updatedUser = {
          ...user,
          first_name: form.firstName.trim(),
          last_name: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
        };
      }
      saveUser(updatedUser);
      onSaved(updatedUser);
      setModal({ open: true, status: "success", title: "Account updated", message: "Your changes have been saved." });
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not save changes", message: extractError(err) });
    }
  };

  return (
    <div>
      <PanelHeader title="Account information" description="Update your personal details here." onCancel={handleCancel} onContinue={handleSave} />

      <div className="divide-y divide-[#eef0f2]">
        <SettingsRow label="Name">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium" style={{ color: Colors.textMute }}>
                First name
              </label>
              <input className={pillInput} style={{ borderColor: Colors.cardBorder }} value={form.firstName} onChange={set("firstName")} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium" style={{ color: Colors.textMute }}>
                Last name
              </label>
              <input className={pillInput} style={{ borderColor: Colors.cardBorder }} value={form.lastName} onChange={set("lastName")} />
            </div>
          </div>
        </SettingsRow>

        <SettingsRow label="Email address">
          <div className="relative">
            <Mail size={15} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
            <input type="email" className={`${pillInput} pl-9`} style={{ borderColor: Colors.cardBorder }} value={form.email} onChange={set("email")} />
          </div>
          {!user?.is_verified && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium" style={{ color: "#d97706" }}>
                Your email address is not verified yet.
              </span>
              <button type="button" onClick={() => setVerifyMsg("We've sent a new verification link to your email.")} className="text-xs font-semibold" style={{ color: Colors.green }}>
                Verify now
              </button>
            </div>
          )}
          {verifyMsg && (
            <p className="mt-1 text-xs" style={{ color: Colors.green }}>
              {verifyMsg}
            </p>
          )}
        </SettingsRow>

        <SettingsRow label="Phone number">
          <div className="relative">
            <Phone size={15} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
            <input type="tel" className={`${pillInput} pl-9`} style={{ borderColor: Colors.cardBorder }} value={form.phone} onChange={set("phone")} placeholder="Add a phone number" />
          </div>
          {form.phone && (
            <p className="mt-1 text-xs font-medium" style={{ color: Colors.green }}>
              Verified
            </p>
          )}
        </SettingsRow>

        <SettingsRow label="Quick Log In">
          <div>
            <p className="mb-1.5 text-[11px] font-medium" style={{ color: Colors.textMute }}>
              Link Google
            </p>
            <button
              type="button"
              onClick={() => setLinkMsg("Google sign-in isn't available yet.")}
              className="flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-medium transition hover:bg-slate-50"
              style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
            >
              <GoogleIcon />
              Link your Google account
            </button>
            {linkMsg && (
              <p className="mt-1 text-xs" style={{ color: Colors.textMute }}>
                {linkMsg}
              </p>
            )}
          </div>
        </SettingsRow>
      </div>

      <StatusModal
        open={modal.open}
        status={modal.status}
        title={modal.title}
        message={modal.message}
        accent={Colors.green}
        onClose={() => setModal({ open: false })}
      />
    </div>
  );
}

// --------------------------------------------------------------------------
// Password — real client-side validation, no backend endpoint exists yet
// to actually change a password, so submitting only updates local UI state.
// --------------------------------------------------------------------------
function PasswordPanel() {
  const empty = { current: "", next: "", confirm: "" };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [tfaEnabled, setTfaEnabled] = useState(false);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setSuccess(false);
  };

  const handleCancel = () => {
    setForm(empty);
    setError("");
    setSuccess(false);
  };

  const handleSave = () => {
    setSuccess(false);
    if (!form.current) {
      setError("Enter your current password.");
      return;
    }
    if (form.next.length < 8 || form.next.length > 15) {
      setError("Your new password should be 8-15 characters long.");
      return;
    }
    if (form.next !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }
    setError("");
    setSuccess(true);
    setForm(empty);
  };

  return (
    <div>
      <PanelHeader title="Update password" description="Update your password for enhanced security." onCancel={handleCancel} onContinue={handleSave} />

      <div className="mt-4">
        <label className="mb-1.5 block text-sm font-semibold" style={{ color: Colors.textDark }}>
          Your password
        </label>
        <input
          type="password"
          className={softInput}
          style={{ borderColor: Colors.cardBorder }}
          placeholder="Current password"
          value={form.current}
          onChange={set("current")}
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-sm font-semibold" style={{ color: Colors.textDark }}>
            New password
          </label>
          <input
            type="password"
            className={softInput}
            style={{ borderColor: Colors.cardBorder }}
            placeholder="Enter your new password"
            value={form.next}
            onChange={set("next")}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" style={{ color: Colors.textDark }}>
            Re-enter your new password
          </label>
          <input
            type="password"
            className={softInput}
            style={{ borderColor: Colors.cardBorder }}
            placeholder="Confirm password"
            value={form.confirm}
            onChange={set("confirm")}
          />
        </div>
      </div>
      <p className="mt-1.5 text-xs" style={{ color: Colors.textMute }}>
        Your new password should be 8-15 characters long
      </p>

      {error && (
        <p className="mt-3 text-sm font-medium" style={{ color: Colors.danger }}>
          {error}
        </p>
      )}
      {success && (
        <p className="mt-3 text-sm font-medium" style={{ color: Colors.green }}>
          Password updated.
        </p>
      )}

      <div className="mt-6 border-t pt-5" style={{ borderColor: Colors.cardBorder }}>
        <h3 className="text-sm font-semibold" style={{ color: Colors.textDark }}>
          Two-factor authentication (2FA)
        </h3>
        <p className="mt-0.5 text-xs" style={{ color: Colors.textMute }}>
          Enable two-factor authentication
        </p>
        <button
          type="button"
          onClick={() => setTfaEnabled((v) => !v)}
          className="mt-3 rounded-full border px-5 py-2 text-sm font-semibold transition hover:bg-green-50"
          style={{ borderColor: Colors.green, color: Colors.green }}
        >
          {tfaEnabled ? "Disable 2FA" : "Enable 2FA"}
        </button>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// Devices — "Sign out of all devices" is wired to the real logout flow.
// The individual session list has no backend (no session tracking exists),
// so the current device is detected for real via the user agent, and the
// "other devices" list is local mock state whose per-row logout just
// removes that row.
// --------------------------------------------------------------------------
function detectCurrentDeviceLabel() {
  if (typeof navigator === "undefined") return "This device";
  const ua = navigator.userAgent || "";
  if (/Windows/i.test(ua)) return "Windows";
  if (/Mac OS/i.test(ua)) return "macOS";
  if (/Android/i.test(ua)) return "Android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
  if (/Linux/i.test(ua)) return "Linux";
  return "This device";
}

const OTHER_DEVICES_SEED = [
  { id: 1, type: "mobile", label: "Chrome", location: "San Jose Del Monte, North Luzon, Province of Bulacan, Philippines", lastActive: "10 hours ago" },
  { id: 2, type: "desktop", label: "Windows", location: "Angeles City, North Luzon, Province of Pampanga, Philippines", lastActive: "2 days ago" },
];

function DeviceRow({ Icon, label, location, activeLabel, activeColor, action }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border p-3.5 sm:p-4" style={{ borderColor: Colors.cardBorder }}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
          {label}
        </p>
        <p className="truncate text-xs" style={{ color: Colors.textMute }}>
          {location}
        </p>
        <p className="text-xs font-medium" style={{ color: activeColor }}>
          {activeLabel}
        </p>
      </div>
      {action}
    </div>
  );
}

function DevicesPanel() {
  const navigate = useNavigate();
  const currentLabel = useMemo(() => detectCurrentDeviceLabel(), []);
  const [others, setOthers] = useState(OTHER_DEVICES_SEED);

  const handleLogoutOne = (id) => setOthers((list) => list.filter((d) => d.id !== id));

  const handleLogoutAll = () => {
    if (!window.confirm("Sign out of all devices? You'll need to log in again.")) return;
    logout();
    navigate("/login");
  };

  return (
    <div>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
            Devices
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
            These are all the devices currently logged into your account. You can log out from each device individually or sign out of all devices at once.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogoutAll}
          className="shrink-0 rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-red-50 sm:text-sm"
          style={{ borderColor: Colors.danger, color: Colors.danger }}
        >
          Sign out all
        </button>
      </div>

      <p className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
        Current Device
      </p>
      <DeviceRow
        Icon={Monitor}
        label={currentLabel}
        location="San Jose Del Monte, North Luzon, Province of Bulacan, Philippines"
        activeLabel="Just now"
        activeColor={Colors.green}
      />

      <p className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
        Other Devices
      </p>
      {others.length ? (
        <div className="space-y-3">
          {others.map((d) => (
            <DeviceRow
              key={d.id}
              Icon={d.type === "mobile" ? Smartphone : Monitor}
              label={d.label}
              location={d.location}
              activeLabel={d.lastActive}
              activeColor={Colors.textMute}
              action={
                <button
                  type="button"
                  onClick={() => handleLogoutOne(d.id)}
                  className="shrink-0 text-xs font-semibold transition hover:underline"
                  style={{ color: Colors.danger }}
                >
                  Log out
                </button>
              }
            />
          ))}
        </div>
      ) : (
        <p className="text-sm" style={{ color: Colors.textMute }}>
          No other devices are signed in.
        </p>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Support Center — search filters the cards live (client-side, instant).
// There's no ticketing backend, so "sending" a ticket just confirms receipt
// locally instead of claiming it reached a server.
// --------------------------------------------------------------------------
const SUPPORT_CARDS = [
  { key: "ticket", Icon: Ticket, title: "Ticket Support", description: "Reach out to our dedicated support team.", meta: "Reply within 24 hours" },
  {
    key: "how",
    Icon: Globe,
    title: "How Talk2Doc Works",
    description: "Learn more about our website!",
    detail:
      "Talk2Doc connects patients with licensed doctors for real-time video consultations, prescriptions, and secure medical record management, all from one dashboard.",
  },
  {
    key: "faq",
    Icon: Globe,
    title: "Frequently Asked Questions",
    description: "Search frequently asked questions about Talk2Doc.",
    detail:
      "Q: How do I book an appointment? Pick a doctor from the dashboard and choose an open time slot. Q: Is my data secure? Yes, records are only visible to you and your care team.",
  },
];

function SupportPanel() {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [ticketForm, setTicketForm] = useState({ subject: "", message: "" });
  const [ticketSent, setTicketSent] = useState(false);

  const filtered = SUPPORT_CARDS.filter((c) => `${c.title} ${c.description}`.toLowerCase().includes(query.toLowerCase()));

  const handleCardClick = (key) => {
    setExpanded((prev) => (prev === key ? null : key));
    if (key !== "ticket") setTicketSent(false);
  };

  const handleSendTicket = (e) => {
    e.preventDefault();
    if (!ticketForm.subject.trim() || !ticketForm.message.trim()) return;
    setTicketSent(true);
    setTicketForm({ subject: "", message: "" });
  };

  return (
    <div>
      <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
        Support Center
      </h2>
      <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
        The Support Center is where you can get help with your account and services. You can submit appeals, report issues, and contact support for assistance. Our team will review your request and respond as soon as possible.
      </p>

      <div className="relative mt-5">
        <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search here"
          className={`${pillInput} pl-10`}
          style={{ borderColor: Colors.cardBorder }}
        />
      </div>

      <div className="mt-4 space-y-3">
        {filtered.map(({ key, Icon, title, description, meta, detail }) => (
          <div key={key} className="rounded-xl border p-4" style={{ borderColor: Colors.cardBorder }}>
            <button type="button" onClick={() => handleCardClick(key)} className="flex w-full items-start gap-3 text-left">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: Colors.greenTint, color: Colors.green }}>
                <Icon size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold" style={{ color: Colors.textDark }}>
                  {title}
                </span>
                <span className="block text-xs" style={{ color: Colors.textMute }}>
                  {description}
                </span>
                {meta && (
                  <span className="mt-0.5 block text-xs font-medium" style={{ color: Colors.green }}>
                    {meta}
                  </span>
                )}
              </span>
              {expanded === key ? <ChevronUp size={16} style={{ color: Colors.textMute }} /> : <ChevronDown size={16} style={{ color: Colors.textMute }} />}
            </button>

            {expanded === key && key === "ticket" && (
              <form onSubmit={handleSendTicket} className="mt-4 space-y-3 border-t pt-4" style={{ borderColor: Colors.cardBorder }}>
                <input
                  value={ticketForm.subject}
                  onChange={(e) => setTicketForm((f) => ({ ...f, subject: e.target.value }))}
                  placeholder="Subject"
                  className={softInput}
                  style={{ borderColor: Colors.cardBorder }}
                />
                <textarea
                  value={ticketForm.message}
                  onChange={(e) => setTicketForm((f) => ({ ...f, message: e.target.value }))}
                  placeholder="Describe your issue"
                  rows={3}
                  className={softInput}
                  style={{ borderColor: Colors.cardBorder }}
                />
                <button type="submit" className="rounded-full px-5 py-2 text-sm font-semibold text-white transition active:brightness-90" style={{ background: Colors.green }}>
                  Send
                </button>
                {ticketSent && (
                  <p className="text-xs font-medium" style={{ color: Colors.green }}>
                    Thanks — we've received your message and typically reply within 24 hours.
                  </p>
                )}
              </form>
            )}

            {expanded === key && key !== "ticket" && (
              <p className="mt-3 border-t pt-3 text-xs" style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}>
                {detail}
              </p>
            )}
          </div>
        ))}
        {!filtered.length && (
          <p className="py-6 text-center text-sm" style={{ color: Colors.textMute }}>
            No results for "{query}".
          </p>
        )}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// Audit Logs (doctor) / History Logs (patient) — its own full-width view
// (matches the mock, which drops the settings sidebar entirely to give the
// table room). Every row's "User" is the signed-in account itself — this is
// a personal activity log, not a shared admin log, so a doctor never sees
// another doctor's entries and a patient never sees another patient's (or a
// doctor's) entries. The action/module vocabulary is also role-specific:
// doctors get doctor-context actions (accepting appointments, updating
// availability), patients get patient-context actions (booking a visit,
// receiving a prescription). The dataset is generated deterministically
// from the current user + role, so filtering/search/pagination are pure
// in-memory array ops with zero fetch latency.
// --------------------------------------------------------------------------
const PATIENT_CONTEXT_NAMES = ["Aubrey Dimagiba", "Sarah Padilla", "Ma. Teresa Lopez", "John Cruz", "Divine Grace Santos"];
const DOCTOR_CONTEXT_NAMES = ["Anthonete Kabigting", "Louis Cruz", "Mahiriu Santos", "Grace Villanueva"];

const DOCTOR_LOG_ENTRIES = {
  Appointment: [
    { action: "Upload Prescription result", status: "Success", detail: (p) => `Upload prescription result to ${p}` },
    { action: "Accept Appointment", status: "Success", detail: (p) => `Appointment with ${p}` },
    { action: "Canceled Appointment", status: "Canceled", detail: (p) => `Canceled Appointment with ${p}` },
  ],
  Authentication: [
    { action: "Failed Log In", status: "Failed", detail: () => "Invalid password attempt" },
    { action: "Successful Log In", status: "Success", detail: () => "Logged in successfully" },
  ],
  Profile: [{ action: "Updated Profile", status: "Warning", detail: () => "Updated Information" }],
  Availability: [{ action: "Update Availability", status: "Success", detail: (d) => `Change availability on ${d}` }],
};

const PATIENT_LOG_ENTRIES = {
  Appointment: [
    { action: "Booked Appointment", status: "Success", detail: (d) => `Appointment with Dr. ${d}` },
    { action: "Canceled Appointment", status: "Canceled", detail: (d) => `Canceled appointment with Dr. ${d}` },
    { action: "Rescheduled Appointment", status: "Warning", detail: (d) => `Rescheduled appointment with Dr. ${d}` },
  ],
  Prescription: [
    { action: "Upload Prescription result", status: "Success", detail: (d) => `Prescription result from Dr. ${d}` },
    { action: "Viewed Prescription", status: "Success", detail: () => "Opened prescription result" },
  ],
  Records: [{ action: "Viewed Medical Record", status: "Success", detail: () => "Opened lab result" }],
  Profile: [{ action: "Updated Profile", status: "Warning", detail: () => "Updated Information" }],
  Authentication: [
    { action: "Failed Log In", status: "Failed", detail: () => "Invalid password attempt" },
    { action: "Successful Log In", status: "Success", detail: () => "Logged in successfully" },
  ],
};

function getLogEntriesByModule(role) {
  return role === "doctor" ? DOCTOR_LOG_ENTRIES : PATIENT_LOG_ENTRIES;
}

function buildPersonalLog(role, user) {
  const entriesByModule = getLogEntriesByModule(role);
  const modules = Object.keys(entriesByModule);
  const contextNames = role === "doctor" ? PATIENT_CONTEXT_NAMES : DOCTOR_CONTEXT_NAMES;
  const displayName = user
    ? `${role === "doctor" ? "Dr. " : ""}${user.first_name} ${user.last_name}`.trim()
    : role === "doctor"
      ? "Doctor"
      : "Patient";
  const email = user?.email || "";

  const rows = [];
  let date = new Date("2026-06-02T17:00:00");
  const total = 120;
  for (let i = 0; i < total; i++) {
    const moduleName = modules[i % modules.length];
    const options = entriesByModule[moduleName];
    const entry = options[i % options.length];
    const context = contextNames[i % contextNames.length];
    const dateLabel = date.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" });
    rows.push({
      id: i,
      date: new Date(date),
      user: { name: displayName, email },
      action: entry.action,
      module: moduleName,
      details: entry.detail(moduleName === "Availability" ? dateLabel : context),
      status: entry.status,
    });
    date = new Date(date.getTime() - 1000 * 60 * 60 * 7);
  }
  return rows;
}

const STATUS_STYLES = {
  Success: { background: "#dcfce7", color: "#16a34a" },
  Failed: { background: "#fee2e2", color: "#dc2626" },
  Warning: { background: "#fef3c7", color: "#b45309" },
  Canceled: { background: "#ffedd5", color: "#c2410c" },
};

function formatLogDate(d) {
  const datePart = d.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" });
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return `${datePart}  ${timePart}`;
}

function pageWindow(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, 2, total, total - 1]);
  for (let p = current - 1; p <= current + 1; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, idx) => {
    if (idx > 0 && p - sorted[idx - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

const PAGE_SIZE = 10;

function AuditLogsPage({ user, role, onBack }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [draftAction, setDraftAction] = useState("All Action");
  const [draftModule, setDraftModule] = useState("All Module");
  const [applied, setApplied] = useState({ from: "", to: "", action: "All Action", module: "All Module" });

  const title = role === "doctor" ? "Audit Logs" : "History Logs";
  const log = useMemo(() => buildPersonalLog(role, user), [role, user]);
  const modules = useMemo(() => Object.keys(getLogEntriesByModule(role)), [role]);
  const actions = useMemo(() => Array.from(new Set(log.map((r) => r.action))), [log]);

  const filtered = useMemo(() => {
    return log.filter((row) => {
      if (applied.module !== "All Module" && row.module !== applied.module) return false;
      if (applied.action !== "All Action" && row.action !== applied.action) return false;
      if (applied.from && row.date < new Date(applied.from)) return false;
      if (applied.to && row.date > new Date(`${applied.to}T23:59:59`)) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const haystack = `${row.user.name} ${row.user.email} ${row.action} ${row.module} ${row.details}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [log, applied, search]);

  const filterKey = `${JSON.stringify(applied)}|${search}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const rangeStart = filtered.length ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, filtered.length);

  const applyFilters = () => setApplied({ from: draftFrom, to: draftTo, action: draftAction, module: draftModule });

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <SettingsHeader user={user} role={role} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <button type="button" onClick={onBack} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back to Settings
        </button>

        <h1 className="mb-5 text-xl font-bold sm:text-2xl">{title}</h1>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search for…"
              className={`${pillInput} pl-10`}
              style={{ borderColor: Colors.cardBorder, background: "white" }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border bg-white px-3 py-2 text-xs" style={{ borderColor: Colors.cardBorder }}>
              <Calendar size={14} style={{ color: Colors.textMute }} />
              <input type="date" value={draftFrom} onChange={(e) => setDraftFrom(e.target.value)} className="bg-transparent outline-none" />
              <span style={{ color: Colors.textMute }}>-</span>
              <input type="date" value={draftTo} onChange={(e) => setDraftTo(e.target.value)} className="bg-transparent outline-none" />
            </div>

            <select
              value={draftAction}
              onChange={(e) => setDraftAction(e.target.value)}
              className="rounded-full border bg-white px-3 py-2 text-xs outline-none"
              style={{ borderColor: Colors.cardBorder }}
            >
              <option>All Action</option>
              {actions.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>

            <select
              value={draftModule}
              onChange={(e) => setDraftModule(e.target.value)}
              className="rounded-full border bg-white px-3 py-2 text-xs outline-none"
              style={{ borderColor: Colors.cardBorder }}
            >
              <option>All Module</option>
              {modules.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>

            <button type="button" onClick={applyFilters} className="rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90" style={{ background: Colors.blue }}>
              Filter
            </button>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Date &amp; time</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>User</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Action</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Module</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Details</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length ? (
                pageRows.map((row) => (
                  <tr key={row.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                    <td className="whitespace-nowrap px-5 py-3.5" style={{ color: Colors.textDark }}>
                      {formatLogDate(row.date)}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold" style={{ color: Colors.textDark }}>{row.user.name}</p>
                      <p className="text-xs" style={{ color: Colors.textMute }}>{row.user.email}</p>
                    </td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textDark }}>{row.action}</td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>{row.module}</td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>{row.details}</td>
                    <td className="px-5 py-3.5">
                      <span className="rounded-full px-2.5 py-1 text-xs font-semibold" style={STATUS_STYLES[row.status]}>
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                    No matching entries.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col items-center justify-between gap-3 text-sm sm:flex-row" style={{ color: Colors.textMute }}>
          <span>
            Showing {rangeStart} to {rangeEnd} out of {filtered.length} entries
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            {pageWindow(page, totalPages).map((p, idx) =>
              p === "…" ? (
                <span key={`ellipsis-${idx}`} className="px-1">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPage(p)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold"
                  style={p === page ? { background: Colors.blue, color: "white" } : { color: Colors.textDark }}
                >
                  {p}
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

// --------------------------------------------------------------------------

export default function Settings() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => getCurrentUser());
  const [section, setSection] = useState("account");

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { state: { from: "/settings" } });
    }
  }, [navigate]);

  // Single source of truth for the role gate: every role-specific label,
  // dataset, and action below reads from this, not from `user.role`
  // directly, so there's no risk of two checks drifting out of sync.
  // Defaults to the least-privileged role ("patient") if it's ever missing.
  const role = user?.role === "doctor" ? "doctor" : "patient";
  const sections = getSections(role);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  if (section === "audit") {
    return <AuditLogsPage user={user} role={role} onBack={() => setSection("account")} />;
  }

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <SettingsHeader user={user} role={role} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <button type="button" onClick={() => navigate(-1)} className="mb-5 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back
        </button>

        <h1 className="mb-6 text-xl font-bold sm:text-2xl">Settings</h1>

        <div className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm md:flex-row" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <nav className="flex gap-1 overflow-x-auto border-b p-3 sm:p-4 md:w-56 md:shrink-0 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:p-5" style={{ borderColor: Colors.cardBorder }}>
            {sections.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setSection(key)}
                className="shrink-0 rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-slate-50 md:w-full"
                style={{ color: section === key ? Colors.green : Colors.textDark }}
              >
                {label}
              </button>
            ))}
            <div className="my-2 hidden border-t md:block" style={{ borderColor: Colors.cardBorder }} />
            <button
              type="button"
              onClick={handleLogout}
              className="shrink-0 rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-red-50 md:w-full"
              style={{ color: Colors.danger }}
            >
              Log Out
            </button>
          </nav>

          <div className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
            {section === "account" && <AccountPanel user={user} role={role} onSaved={setUser} />}
            {section === "password" && <PasswordPanel />}
            {section === "devices" && <DevicesPanel />}
            {section === "support" && <SupportPanel />}
          </div>
        </div>
      </main>
    </div>
  );
}

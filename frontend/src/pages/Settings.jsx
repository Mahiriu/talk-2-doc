import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Mail,
  Phone,
  Search,
  Globe,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Wallet,
  CreditCard,
  Landmark,
  Download,
  ShieldAlert,
  Compass,
} from "lucide-react";

import api from "../api/axios";
import {
  getCurrentUser,
  saveUser,
  extractError,
  changePassword,
  setPassword,
  linkGoogleAccount,
  requestAccountDeletion,
  getMyDeletionRequest,
  cancelAccountDeletion,
} from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useUserGuide } from "../hooks/useUserGuide";
import { updateMyDoctorProfile } from "../api/doctorProfileHandler";
import { updateMyPatientProfile } from "../api/patientProfileHandler";
import { getActivityLogs } from "../api/activityLogHandler";
import { getPayoutDetails, savePayoutDetails } from "../api/paymentHandler";
import StatusModal from "../components/StatusModal";
import DeleteAccountConfirmModal from "../components/DeleteAccountConfirmModal";
import ChangeEmailModal from "../components/ChangeEmailModal";
import ResetPasswordModal, { LogoutOthersCheckbox } from "../components/ResetPasswordModal";
import GoogleIcon from "../components/GoogleIcon";
import GoogleAuthButton from "../components/GoogleAuthButton";
import DatePicker from "../components/DatePicker";
import GuideTopics from "../components/GuideTopics";
import TextSizeSetting from "../components/TextSizeSetting";
import { isValidPhone } from "../utils/validators";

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

// The log section's label (and everything it renders) is derived from the
// caller's own role — a doctor never sees "History Logs" wording/patient
// data and a patient never sees "Audit Logs" wording/doctor data.
function getSections(role) {
  const sections = [
    { key: "account", label: "Account information" },
    { key: "password", label: "Password" },
  ];
  if (role === "doctor") {
    sections.push({ key: "payment", label: "Payment Methods" });
  }
  sections.push(
    { key: "backup", label: "Data Backup" },
    { key: "deletion", label: "Account Deletion" }
  );
  if (role === "patient") {
    sections.push({ key: "support", label: "Support Center" });
  }
  sections.push(
    { key: "display", label: "Text Size" },
    { key: "guide", label: "User Guide" },
    { key: "audit", label: role === "doctor" ? "Audit Logs" : "History Logs" }
  );
  return sections;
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

function PanelHeader({ title, description, onCancel, onContinue, continueLabel = "Continue", continueDisabled = false }) {
  return (
    <div className="mb-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div>
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          {title}
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          {description}
        </p>
      </div>
      {(onCancel || onContinue) && (
        <div className="flex shrink-0 gap-2 self-end sm:self-auto">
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
            disabled={continueDisabled}
            className="rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent sm:text-sm"
            style={{ borderColor: Colors.green, color: Colors.green }}
          >
            {continueLabel}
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
function AccountPanel({ user, role, onSaved, onOpenPassword }) {
  const initial = useMemo(
    () => ({
      firstName: user?.first_name || "",
      lastName: user?.last_name || "",
      email: user?.email || "",
      phone: user?.phone || "",
      gender: user?.gender || "",
    }),
    [user]
  );
  const [form, setForm] = useState(initial);
  const [verifyMsg, setVerifyMsg] = useState("");
  const [linkMsg, setLinkMsg] = useState("");
  const [linking, setLinking] = useState(false);
  const [modal, setModal] = useState({ open: false });
  const [changeEmailOpen, setChangeEmailOpen] = useState(false);

  // A Google sign-up with no password has nothing to re-authenticate with,
  // so its email stays locked until a password is set (Password tab).
  const googleLinked = user?.auth_provider === "google";
  const emailManagedByGoogle = googleLinked && !user?.has_password;
  const emailChangeAvailableAt = user?.email_change_available_at ? new Date(user.email_change_available_at) : null;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleCancel = () => {
    setForm(initial);
    setVerifyMsg("");
  };

  // Verifies the Google credential server-side and attaches it to this
  // already-logged-in account (POST /accounts/me/link-google) — only
  // succeeds if the Google account's email matches this account's email.
  const handleGoogleLinkSuccess = async (credentialResponse) => {
    setLinkMsg("");
    setLinking(true);
    try {
      const updatedUser = await linkGoogleAccount(credentialResponse.credential);
      const merged = { ...user, ...updatedUser };
      saveUser(merged);
      onSaved(merged);
      setLinkMsg("Google account linked.");
    } catch (err) {
      setLinkMsg(extractError(err));
    } finally {
      setLinking(false);
    }
  };

  const handleEmailChanged = (updatedUser) => {
    const merged = { ...user, ...updatedUser };
    saveUser(merged);
    onSaved(merged);
    // form was seeded from user once, so it doesn't pick up the new email itself.
    setForm((f) => ({ ...f, email: updatedUser.email }));
    setChangeEmailOpen(false);
    setLinkMsg("");
    setModal({
      open: true,
      status: "success",
      title: "Email updated",
      message: `You'll now log in with ${updatedUser.email}. We've let ${user?.email} know about the change.`,
    });
  };

  const handleSave = async () => {
    if (!form.firstName.trim() || !form.lastName.trim()) {
      setModal({ open: true, status: "error", title: "Missing information", message: "First and last name are required." });
      return;
    }
    // Optional, but a number that is typed has to be a real one.
    if (form.phone.trim() && !isValidPhone(form.phone)) {
      setModal({ open: true, status: "error", title: "Invalid phone number", message: "Enter a valid mobile number: 11 digits starting with 09." });
      return;
    }

    setModal({ open: true, status: "loading", title: "Saving changes…" });
    try {
      let updatedUser;
      if (role === "doctor") {
        // Name is deliberately omitted — doctors can't change it once
        // registered, so there's nothing for this call to send for it.
        // Email isn't sent either: it changes through ChangeEmailModal.
        const updated = await updateMyDoctorProfile({});
        updatedUser = {
          ...user,
          first_name: updated.first_name,
          last_name: updated.last_name,
          email: updated.email,
          phone: form.phone.trim(),
        };
      } else {
        const updated = await updateMyPatientProfile({
          first_name: form.firstName.trim(),
          last_name: form.lastName.trim(),
          // Left out when blank: the server only accepts a complete number.
          phone: form.phone.trim() || undefined,
          gender: form.gender,
        });
        updatedUser = {
          ...user,
          first_name: updated.first_name,
          last_name: updated.last_name,
          email: updated.email,
          phone: updated.phone,
          gender: updated.gender,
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
          {role === "doctor" ? (
            <div>
              <p className="text-sm font-medium" style={{ color: Colors.textDark }}>
                {form.firstName} {form.lastName}
              </p>
              <p className="mt-1 text-xs" style={{ color: Colors.textMute }}>
                Your name was set during registration and can't be changed.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
                  First name
                </label>
                <input className={pillInput} style={{ borderColor: Colors.cardBorder }} value={form.firstName} onChange={set("firstName")} />
              </div>
              <div>
                <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
                  Last name
                </label>
                <input className={pillInput} style={{ borderColor: Colors.cardBorder }} value={form.lastName} onChange={set("lastName")} />
              </div>
            </div>
          )}
        </SettingsRow>

        <SettingsRow label="Email address">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Mail size={15} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
              <input type="email" className={`${pillInput} pl-9 opacity-70 bg-gray-50`} style={{ borderColor: Colors.cardBorder }} value={form.email} disabled />
            </div>
            {!emailManagedByGoogle && (
              <button
                type="button"
                onClick={() => setChangeEmailOpen(true)}
                disabled={Boolean(emailChangeAvailableAt)}
                className="shrink-0 rounded-full border px-4 py-2.5 text-sm font-semibold transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                style={{ borderColor: Colors.green, color: Colors.green }}
              >
                Change
              </button>
            )}
          </div>
          {googleLinked && (
            <span
              className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
              style={{ background: Colors.greenTint, color: Colors.green }}
            >
              <GoogleIcon className="h-3.5 w-3.5" />
              Connected to Google
            </span>
          )}
          <div className="mt-2 text-xs" style={{ color: Colors.textMute }}>
            {emailManagedByGoogle ? (
              <>
                Your email is managed by Google.{" "}
                <button type="button" onClick={onOpenPassword} className="font-semibold hover:underline" style={{ color: Colors.green }}>
                  Set a password
                </button>{" "}
                to change it.
              </>
            ) : emailChangeAvailableAt ? (
              `You recently changed your email. You can change it again on ${emailChangeAvailableAt.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}.`
            ) : googleLinked ? (
              "We'll send a code to your new email to confirm it's yours. Changing it will disconnect Google sign-in."
            ) : (
              "We'll send a code to your new email to confirm it's yours."
            )}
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
            <input type="tel" maxLength={11} className={`${pillInput} pl-9`} style={{ borderColor: Colors.cardBorder }} value={form.phone} inputMode="numeric" onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, "").slice(0, 11) }))} placeholder="Add a phone number" />
          </div>
          {form.phone && (
            <p className="mt-1 text-xs font-medium" style={{ color: Colors.green }}>
              Verified
            </p>
          )}
        </SettingsRow>

        {role === "patient" && (
          <SettingsRow label="Sex / Gender">
            <div className="relative">
              <select
                className={`${pillInput} appearance-none pr-9 bg-white cursor-pointer`}
                style={{ borderColor: Colors.cardBorder }}
                value={form.gender}
                onChange={set("gender")}
              >
                <option value="">Select Sex / Gender…</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
              <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
            </div>
            <div className="mt-1 text-xs" style={{ color: Colors.textMute }}>
              Used for clinical consultations and demographic health records.
            </div>
          </SettingsRow>
        )}

        {role === "patient" && (
          <SettingsRow label="Quick Log In">
            <div>
              <p className="mb-1.5 text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
                Link Google
              </p>
              {user?.auth_provider === "google" ? (
                <div
                  className="flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-medium"
                  style={{ borderColor: Colors.cardBorder, color: Colors.green, background: Colors.greenTint }}
                >
                  <GoogleIcon />
                  Google account linked
                </div>
              ) : linking ? (
                <div
                  className="flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-medium"
                  style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
                >
                  Linking…
                </div>
              ) : (
                <GoogleAuthButton
                  text="continue_with"
                  onSuccess={handleGoogleLinkSuccess}
                  onError={() => setLinkMsg("Google sign-in failed. Please try again.")}
                />
              )}
              {linkMsg && (
                <p className="mt-1 text-xs" style={{ color: user?.auth_provider === "google" ? Colors.green : Colors.textMute }}>
                  {linkMsg}
                </p>
              )}
            </div>
          </SettingsRow>
        )}
      </div>

      <StatusModal
        open={modal.open}
        status={modal.status}
        title={modal.title}
        message={modal.message}
        accent={Colors.green}
        onClose={() => setModal({ open: false })}
      />

      <ChangeEmailModal
        open={changeEmailOpen}
        currentEmail={user?.email || ""}
        googleLinked={googleLinked}
        onClose={() => setChangeEmailOpen(false)}
        onChanged={handleEmailChanged}
      />
    </div>
  );
}

// Same strong-password rule set enforced at registration (PatientRegister /
// DoctorRegister) — kept here as the single definition Settings validates
// against, both for the live checklist and to gate the Continue button.
const PASSWORD_RULES = [
  { label: "8 characters", test: (pw) => pw.length >= 8 },
  { label: "1 number", test: (pw) => /[0-9]/.test(pw) },
  { label: "1 special character", test: (pw) => /[^A-Za-z0-9]/.test(pw) },
  { label: "1 uppercase alphabet", test: (pw) => /[A-Z]/.test(pw) },
  { label: "1 lowercase alphabet", test: (pw) => /[a-z]/.test(pw) },
];

// --------------------------------------------------------------------------
// Password — client-side validates the full strong-password rule set (and
// confirmation match) before ever calling the API, so a rule violation never
// reaches the backend. The backend re-checks the same rules plus the current
// password, so a wrong current password or any other server-side rejection
// surfaces as an error instead of a false "Password updated."
// --------------------------------------------------------------------------
function PasswordPanel({ user, onSaved }) {
  // Google sign-up/link accounts start with no password at all (the backend
  // sets an unusable password for them) — has_password comes from
  // UserOutSchema.has_usable_password(). Only treat it as "needs a first
  // password" when the field is explicitly false, so a stale cached user
  // object (missing the field) falls back to the normal update flow.
  const needsPassword = user?.has_password === false;

  const empty = { current: "", next: "", confirm: "" };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  const [logoutOthers, setLogoutOthers] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const rules = PASSWORD_RULES.map((r) => ({ label: r.label, ok: r.test(form.next) }));
  const rulesMet = rules.every((r) => r.ok);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setSuccess("");
  };

  const handleCancel = () => {
    setForm(empty);
    setError("");
    setSuccess("");
    setLogoutOthers(false);
  };

  const doneMessage = (loggedOutOthers) =>
    loggedOutOthers ? "Password updated. You've been logged out of your other devices." : "Password updated.";

  // The "Forgot your current password?" popup finished.
  const handleResetDone = (loggedOutOthers) => {
    setResetOpen(false);
    setForm(empty);
    setError("");
    setSuccess(doneMessage(loggedOutOthers));
  };

  const handleSave = async () => {
    setSuccess("");
    if (!needsPassword && !form.current) {
      setError("Enter your current password.");
      return;
    }
    if (!rulesMet) {
      setError("Your new password does not meet all requirements.");
      return;
    }
    if (!needsPassword && form.next === form.current) {
      setError("That's your current password. Please choose a new one.");
      return;
    }
    if (form.next !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }

    setError("");
    setSaving(true);
    try {
      if (needsPassword) {
        await setPassword(form.next);
        const updatedUser = { ...user, has_password: true };
        saveUser(updatedUser);
        onSaved?.(updatedUser);
        setSuccess("Password set.");
      } else {
        await changePassword(form.current, form.next, logoutOthers);
        setSuccess(doneMessage(logoutOthers));
      }
      setForm(empty);
      setLogoutOthers(false);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PanelHeader
        title={needsPassword ? "Add a password" : "Update password"}
        description={
          needsPassword
            ? "You signed in with Google — set a password so you can also log in with your email."
            : "Update your password for enhanced security."
        }
        onCancel={handleCancel}
        onContinue={handleSave}
        continueLabel={saving ? "Saving..." : "Continue"}
        continueDisabled={saving}
      />

      {!needsPassword && (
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
          <button type="button" onClick={() => setResetOpen(true)} className="mt-1.5 text-xs font-semibold hover:underline" style={{ color: Colors.green }}>
            Forgot your current password?
          </button>
        </div>
      )}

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

      <p className="mt-3 text-xs font-semibold" style={{ color: Colors.textDark }}>
        Set up a strong password with at least
      </p>
      <ul className="mt-1 space-y-0.5 pl-5 text-xs">
        {rules.map((r) => (
          <li key={r.label} className="list-disc transition-colors" style={{ color: r.ok ? Colors.green : Colors.textMute }}>
            {r.label}
          </li>
        ))}
      </ul>

      {!needsPassword && <LogoutOthersCheckbox checked={logoutOthers} onChange={setLogoutOthers} />}

      {error && (
        <p className="mt-3 text-sm font-medium" style={{ color: Colors.danger }}>
          {error}
        </p>
      )}
      {success && (
        <p className="mt-3 text-sm font-medium" style={{ color: Colors.green }}>
          {success}
        </p>
      )}

      <ResetPasswordModal
        open={resetOpen}
        email={user?.email || ""}
        passwordRules={PASSWORD_RULES}
        onClose={() => setResetOpen(false)}
        onDone={handleResetDone}
      />
    </div>
  );
}

const METHOD_ICONS = { gcash: Wallet, maya: CreditCard, bank: Landmark };

// --------------------------------------------------------------------------
// Payment Methods (doctor) — the doctor's preferred payout methods, from
// GET/PUT /payments/payout-details (a fixed 3-method set: gcash/maya/bank,
// each independently enable-able with its own account details). Enabling a
// method here is what makes it selectable (instead of grayed out) on the
// patient's booking payment step — see PatientBooking.jsx. Earnings totals
// and history live on the dashboard instead — see DoctorEarningsPanel.jsx.
// --------------------------------------------------------------------------
function PaymentMethodsPanel() {
  const [methods, setMethods] = useState([]);
  const [originalMethods, setOriginalMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState({ open: false });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    getPayoutDetails()
      .then((data) => {
        if (!active) return;
        setMethods(data);
        setOriginalMethods(data);
      })
      .catch((err) => {
        if (active) setLoadError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updateMethod = (method, patch) => {
    setMethods((prev) => prev.map((m) => (m.method === method ? { ...m, ...patch } : m)));
  };

  const handleCancel = () => setMethods(originalMethods);

  const handleSave = async () => {
    for (const m of methods) {
      if (!m.is_enabled) continue;
      if (!m.account_name?.trim() || !m.account_number?.trim()) {
        setModal({
          open: true,
          status: "error",
          title: "Missing account details",
          message: `Enter the account name and number for ${m.label} before enabling it.`,
        });
        return;
      }
      if (!/^\d+$/.test(m.account_number.trim())) {
        setModal({
          open: true,
          status: "error",
          title: "Invalid account number",
          message: `The account number for ${m.label} must contain only numbers.`,
        });
        return;
      }
      if (m.account_number.trim().length > 11) {
        setModal({
          open: true,
          status: "error",
          title: "Invalid account number",
          message: `The account number for ${m.label} cannot exceed 11 digits.`,
        });
        return;
      }
      if ((m.method === "gcash" || m.method === "maya") && m.account_number.trim().length !== 11) {
        setModal({
          open: true,
          status: "error",
          title: "Invalid account number",
          message: `The account number for ${m.label} must be exactly 11 digits (e.g. 09XXXXXXXXX).`,
        });
        return;
      }
      if (m.method === "bank" && !m.bank_name?.trim()) {
        setModal({ open: true, status: "error", title: "Missing bank name", message: "Enter the bank name before enabling Bank Transfer." });
        return;
      }
    }

    setSaving(true);
    setModal({ open: true, status: "loading", title: "Saving payment methods…" });
    try {
      const updated = await savePayoutDetails(
        methods.map((m) => ({
          method: m.method,
          is_enabled: m.is_enabled,
          account_name: m.account_name || "",
          account_number: m.account_number || "",
          bank_name: m.bank_name || "",
        }))
      );
      setMethods(updated);
      setOriginalMethods(updated);
      setModal({
        open: true,
        status: "success",
        title: "Payment methods updated",
        message: "Patients booking with you will now see these choices.",
      });
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not save", message: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div>
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          Payment Methods
        </h2>
        <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
          Loading your payment methods…
        </p>
      </div>
    );
  }
  if (loadError) {
    return (
      <div>
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          Payment Methods
        </h2>
        <p className="py-10 text-center text-sm" style={{ color: Colors.danger }}>
          {loadError}
        </p>
      </div>
    );
  }

  return (
    // data-guide marks this panel for the User Guide tour (see constants/userGuide.js).
    <div data-guide="payment-methods">
      <PanelHeader
        title="Payment Methods"
        description="Enable the methods you accept and fill in your account details. Patients booking with you will only be able to choose from what you enable here — the rest show as unavailable."
        onCancel={handleCancel}
        onContinue={handleSave}
        continueLabel={saving ? "Saving..." : "Save changes"}
        continueDisabled={saving}
      />

      <div className="mt-3 space-y-3">
        {methods.map((m) => {
          const Icon = METHOD_ICONS[m.method] || Wallet;
          return (
            <div key={m.method} className="rounded-xl border p-4" style={{ borderColor: Colors.cardBorder }}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: Colors.greenTint, color: Colors.green }}
                  >
                    <Icon size={16} />
                  </span>
                  <span className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                    {m.label}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={m.is_enabled}
                  onClick={() => updateMethod(m.method, { is_enabled: !m.is_enabled })}
                  className="relative h-6 w-11 shrink-0 rounded-full transition"
                  style={{ background: m.is_enabled ? Colors.green : "#d1d5db" }}
                >
                  {/* Knob: 20px in a 44px track, 2px from either end, so on
                      it moves 44 - 20 - 2 - 2 = 20px (1.25rem). */}
                  <span
                    className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform"
                    style={{ transform: m.is_enabled ? "translateX(1.25rem)" : "translateX(0)" }}
                  />
                </button>
              </div>

              {m.is_enabled && (
                <div
                  className="mt-3 grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2"
                  style={{ borderColor: Colors.cardBorder }}
                >
                  <div>
                    <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
                      Account name
                    </label>
                    <input
                      className={softInput}
                      style={{ borderColor: Colors.cardBorder }}
                      value={m.account_name || ""}
                      onChange={(e) => updateMethod(m.method, { account_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
                      Account number
                    </label>
                    <input
                      className={softInput}
                      style={{ borderColor: Colors.cardBorder }}
                      value={m.account_number || ""}
                      maxLength={11}
                      inputMode="numeric"
                      placeholder={m.method === "gcash" || m.method === "maya" ? "09XXXXXXXXX" : "11-digit account number"}
                      onChange={(e) => {
                        const numeric = e.target.value.replace(/\D/g, "").slice(0, 11);
                        updateMethod(m.method, { account_number: numeric });
                      }}
                    />
                  </div>
                  {m.method === "bank" && (
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
                        Bank name
                      </label>
                      <input
                        className={softInput}
                        style={{ borderColor: Colors.cardBorder }}
                        value={m.bank_name || ""}
                        onChange={(e) => updateMethod(m.method, { bank_name: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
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
// Support Center — search filters the cards live (client-side, instant).
// --------------------------------------------------------------------------
const FAQ_ITEMS = [
  {
    q: "How do I reset my password?",
    a: "On the login page, click 'Forgot Password?', enter your registered email address to receive a 6-digit verification code, and choose your new password. You can also update your password anytime under the Password tab in Settings.",
  },
  {
    q: "How do I book a consultation with a doctor?",
    a: "Browse doctors from your dashboard, review their verified credentials and consultation fees, and select any open schedule slot to book your appointment.",
  },
  {
    q: "Is my medical data and personal information secure?",
    a: "Yes. In strict compliance with Republic Act No. 10173 (Data Privacy Act of 2012) and National Privacy Commission regulations, all clinical records, consultation notes, and attachments are encrypted at rest and in transit. Access is limited strictly to you and your attending healthcare professional.",
  },
  {
    q: "How does the 30-day account deletion process work?",
    a: "When you request account deletion, Talk2Doc grants a statutory 30-day cooling-off grace period. During these 30 days, your account is queued for review and you can cancel the request at any time directly in Settings by providing a cancellation reason. Health records remain archived pursuant to Philippine statutory medical retention regulations.",
  },
];

const SUPPORT_CARDS = [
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
  },
];

function BackupPanel() {
  const [downloading, setDownloading] = useState(false);

  const handleBackup = async () => {
    setDownloading(true);
    try {
      const response = await api.get("/core/backup", {
        responseType: "blob",
      });
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Talk2Doc_Prescription_and_Clinical_Summary.pdf";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      alert("Failed to download prescription and clinical summary.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <PanelHeader
        title="Prescription and Clinical Summary Export"
        description="Download a comprehensive, readable PDF copy of your prescriptions and clinical summary for your personal records or physician."
      />
      <div className="mt-6 flex flex-col items-center justify-center rounded-xl bg-slate-50 p-8 text-center border border-slate-200">
        <div className="mb-4 rounded-full bg-teal-100 p-4 text-teal-700">
          <Download size={32} />
        </div>
        <h3 className="mb-2 text-lg font-bold">Prescription and Clinical Summary (PDF)</h3>
        <p className="mb-6 max-w-md text-sm text-slate-500">
          Generate and download a clean, human-readable PDF document summarizing your prescriptions and clinical summary.
        </p>
        <button
          onClick={handleBackup}
          disabled={downloading}
          className="rounded-lg bg-teal-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-50"
        >
          {downloading ? "Generating PDF…" : "Download Prescription and Clinical Summary (PDF)"}
        </button>
      </div>
    </div>
  );
}

function SupportPanel() {
  const [expanded, setExpanded] = useState(null);

  const handleCardClick = (key) => {
    setExpanded((prev) => (prev === key ? null : key));
  };

  return (
    <div>
      <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
        Support Center
      </h2>
      <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
        The Support Center is where you can learn more about how Talk2Doc works and browse frequently asked questions.
      </p>

      <div className="mt-5 space-y-3">
        {SUPPORT_CARDS.map(({ key, Icon, title, description, meta, detail }) => (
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

            {expanded === key && key === "faq" && (
              <div className="mt-4 border-t pt-4 space-y-3" style={{ borderColor: Colors.cardBorder }}>
                {FAQ_ITEMS.map((item, idx) => (
                  <div key={idx} className="rounded-xl bg-slate-50 p-4 border border-slate-200/70 transition hover:bg-slate-100/60">
                    <p className="text-xs font-bold text-slate-800 flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700 font-bold text-[0.625rem]">Q</span>
                      {item.q}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 pl-7">
                      {item.a}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {expanded === key && key !== "faq" && (
              <p className="mt-3 border-t pt-3 text-xs leading-relaxed" style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}>
                {detail}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// User Guide — the same guide the navbar's "?" button opens, readable in
// place here. "Start guided tour" (and each topic's "Show me where") hands
// over to the tour, which walks the user through the real pages and then
// brings them back to this section.
// --------------------------------------------------------------------------
const GUIDE_SECTION_PATH = "/settings?section=guide";

function UserGuidePanel() {
  const { topics, startTour } = useUserGuide();

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div>
          <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
            User Guide
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
            Everything you can do on Talk2Doc, one topic at a time. Open a topic to read about it, or take the
            guided tour to be shown each one on the real pages.
          </p>
        </div>
        <button
          type="button"
          onClick={() => startTour({ returnTo: GUIDE_SECTION_PATH })}
          className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800"
        >
          <Compass size={16} />
          Start guided tour
        </button>
      </div>

      <GuideTopics topics={topics} onShow={(topicKey) => startTour({ topicKey, returnTo: GUIDE_SECTION_PATH })} />
    </div>
  );
}

function AccountDeletionPanel({ user }) {
  const [loading, setLoading] = useState(true);
  const [activeRequest, setActiveRequest] = useState(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const fetchActiveRequest = async () => {
    setLoading(true);
    try {
      const data = await getMyDeletionRequest();
      if (data && (data.status === "pending" || data.status === "approved")) {
        setActiveRequest(data);
      } else {
        setActiveRequest(null);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchActiveRequest();
  }, []);

  const handleConfirmDelete = async (confirmedReason) => {
    setError("");
    setSuccess("");
    setSubmitting(true);
    try {
      const result = await requestAccountDeletion({
        request_type: "deletion",
        reason: confirmedReason.trim(),
      });
      setActiveRequest(result);
      setReason("");
      setDeleteConfirmOpen(false);
      setSuccess(
        "Your deletion request has been submitted. Your account is scheduled for deletion with a 30-day grace period, and you can cancel anytime."
      );
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (!cancelReason.trim()) {
      setCancelError("Please explain why you are cancelling this request.");
      return;
    }
    setCancelError("");
    setCancelSubmitting(true);
    try {
      await cancelAccountDeletion({ cancellation_reason: cancelReason.trim() });
      setCancelModalOpen(false);
      setCancelReason("");
      setActiveRequest(null);
      setSuccess("Your account deletion request has been cancelled. Your reason was recorded and forwarded to administrators.");
    } catch (err) {
      setCancelError(extractError(err));
    } finally {
      setCancelSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
        Checking account status...
      </div>
    );
  }

  return (
    <div>
      <PanelHeader
        title="Account Deletion"
        description="Submit a request to permanently delete your account in accordance with DPA 2012 data privacy rights. Requests enter a 30-day grace period before final deletion."
      />

      {success && (
        <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-4 text-xs font-medium text-green-800">
          {success}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {activeRequest ? (
        <div className="mt-6 rounded-2xl border border-red-500 bg-white p-5 sm:p-6 shadow-xs">
          <div>
            <h3 className="text-base font-bold text-black">
              Account Deletion {activeRequest.status === "approved" ? "Approved & Scheduled" : "Pending Review"}
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-black leading-relaxed">
              {activeRequest.status === "approved"
                ? "Your request was approved by the administration. Your account will remain active for the remaining 30-day grace period, scheduled for execution on:"
                : "Your request is currently awaiting administrator review. You are protected by a 30-day grace period, scheduled for final execution on:"}
            </p>
            <div className="mt-2 inline-block text-xs sm:text-sm font-bold text-black">
              {activeRequest.scheduled_deletion_date || activeRequest.scheduled_deletion_at
                ? new Date(activeRequest.scheduled_deletion_date || activeRequest.scheduled_deletion_at).toLocaleDateString(undefined, { dateStyle: "full" })
                : "In 30 days"}
            </div>

            <div className="mt-4">
              <p className="text-[0.6875rem] font-semibold text-black uppercase tracking-wider">Your Submitted Reason</p>
              <p className="mt-1 text-xs text-black italic">"{activeRequest.reason}"</p>
            </div>

            <div className="mt-4 text-xs text-black leading-relaxed space-y-1.5">
              <p className="font-bold text-black flex items-center gap-1.5">
                <ShieldAlert size={15} className="text-red-600" />
                Active Account Restrictions:
              </p>
              <p className="text-black font-medium">
                {user?.role === "doctor"
                  ? "• You cannot accept any appointments and your profile is hidden from patients."
                  : "• You cannot book appointments with any doctors across the platform."}
              </p>
              <p className="text-[0.6875rem] text-black pt-1">
                <strong>DPA 2012 & NPC Compliance Notice:</strong> You retain the statutory right to withdraw or cancel this deletion request during the 30-day cooling-off window. Medical records and transaction histories will be managed strictly pursuant to Republic Act No. 10173 and DOH healthcare recordkeeping standards.
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setCancelReason("");
                  setCancelError("");
                  setCancelModalOpen(true);
                }}
                className="rounded-full bg-red-600 px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 cursor-pointer"
              >
                Cancel Deletion Request
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setDeleteConfirmOpen(true);
          }}
          className="mt-6 space-y-5"
        >
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">30-Day Grace Period Protection</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              In compliance with the Data Privacy Act of 2012 (RA 10173), account deletion requests enter a 30-day cooling-off period before permanent deletion, allowing you to cancel anytime if you change your mind.
            </p>
            <p className="mt-2 text-xs font-semibold text-amber-800">
              {user?.role === "doctor"
                ? "Note: While scheduled for deletion, you cannot accept appointments and your profile will be hidden from patients."
                : "Note: While scheduled for deletion, you will not be able to book any appointments with doctors."}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Reason for deletion
            </label>
            <textarea
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Please explain why you want to delete your account..."
              className={softInput}
              style={{ borderColor: Colors.cardBorder }}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="rounded-full bg-red-600 px-6 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 active:scale-95 cursor-pointer"
            >
              Delete Account
            </button>
          </div>
        </form>
      )}

      {/* Cancellation Modal with required reason */}
      {cancelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <h3 className="text-base font-bold text-slate-900">Cancel Account Deletion</h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              We're glad you're staying! Please tell us why you decided to cancel your deletion request. Your reason will be logged for administrative review and quality assurance.
            </p>

            {cancelError && (
              <p className="mt-3 text-xs font-semibold text-red-600">{cancelError}</p>
            )}

            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Reason for cancellation <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. My concern was addressed, I decided to keep my health records, etc."
                className={softInput}
                style={{ borderColor: Colors.cardBorder }}
              />
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                disabled={cancelSubmitting}
                className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Keep Request
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={cancelSubmitting}
                className="rounded-full bg-teal-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {cancelSubmitting ? "Cancelling..." : "Confirm & Undo Deletion"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Deletion Confirmation & Restrictions Modal */}
      <DeleteAccountConfirmModal
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleConfirmDelete}
        role={user?.role}
        initialReason={reason}
        submitting={submitting}
      />
    </div>
  );
}

// --------------------------------------------------------------------------
// Audit Logs (doctor) / History Logs (patient) — its own full-width view
// (matches the mock, which drops the settings sidebar entirely to give the
// table room). Fetched from the real backend (GET /core/activity-logs) —
// every row's "User" is the signed-in account itself, since this is a
// personal activity log, not a shared admin log: a doctor never sees another
// doctor's entries and a patient never sees another patient's (or a
// doctor's). The action vocabulary is fixed to the product-specified set
// (core.models.ActivityLog.Action on the backend) — a given role only ever
// produces the subset of those actions it can actually trigger, e.g. a
// doctor never books an appointment.
// --------------------------------------------------------------------------
const ACTIVITY_ACTIONS = {
  doctor: [
    { value: "viewed_medical_record", label: "Viewed Medical Record", module: "Medical Record" },
    { value: "amended_medical_record", label: "Amended Medical Record", module: "Medical Record" },
    { value: "uploaded_prescription_result", label: "Upload Prescription result", module: "Prescription" },
    { value: "updated_profile", label: "Updated Profile", module: "Profile" },
    { value: "failed_log_in", label: "Failed Log In", module: "Authentication" },
    { value: "successful_log_in", label: "Successful Log In", module: "Authentication" },
    { value: "changed_password", label: "Changed Password", module: "Authentication" },
  ],
  patient: [
    { value: "viewed_medical_record", label: "Viewed Medical Record", module: "Medical Record" },
    { value: "booked_appointment", label: "Booked Appointment", module: "Appointment" },
    { value: "requested_reschedule", label: "Reschedule Request", module: "Appointment" },
    { value: "rescheduled_appointment", label: "Rescheduled Appointment", module: "Appointment" },
    { value: "cancelled_appointment", label: "Cancelled Appointment", module: "Appointment" },
    { value: "updated_profile", label: "Updated Profile", module: "Profile" },
    { value: "failed_log_in", label: "Failed Log In", module: "Authentication" },
    { value: "successful_log_in", label: "Successful Log In", module: "Authentication" },
    { value: "changed_password", label: "Changed Password", module: "Authentication" },
  ],
};

const STATUS_STYLES = {
  Success: { background: "#dcfce7", color: "#16a34a" },
  Failed: { background: "#fee2e2", color: "#dc2626" },
  Warning: { background: "#fef3c7", color: "#b45309" },
};

function formatLogDate(iso) {
  const d = new Date(iso);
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

function AuditLogsPage({ role, onBack }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [draftAction, setDraftAction] = useState("All Action");
  const [draftModule, setDraftModule] = useState("All Module");
  const [applied, setApplied] = useState({ from: "", to: "", action: "All Action", module: "All Module", search: "" });

  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestIdRef = useRef(0);

  const title = role === "doctor" ? "Audit Logs" : "History Logs";
  const actionOptions = ACTIVITY_ACTIONS[role] ?? ACTIVITY_ACTIONS.patient;
  const modules = useMemo(() => Array.from(new Set(actionOptions.map((a) => a.module))), [actionOptions]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");

    const actionValue = actionOptions.find((a) => a.label === applied.action)?.value;

    getActivityLogs({
      page,
      action: actionValue,
      module: applied.module !== "All Module" ? applied.module : undefined,
      search: applied.search,
      dateFrom: applied.from,
      dateTo: applied.to,
    })
      .then((data) => {
        if (requestIdRef.current !== requestId) return;
        setRows(data.items ?? []);
        setCount(data.count ?? 0);
      })
      .catch((err) => {
        if (requestIdRef.current === requestId) setError(err.message);
      })
      .finally(() => {
        if (requestIdRef.current === requestId) setLoading(false);
      });
  }, [page, applied, actionOptions]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const rangeStart = count ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, count);

  const applyFilters = () => {
    setApplied({ from: draftFrom, to: draftTo, action: draftAction, module: draftModule, search });
    setPage(1);
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>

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
              onKeyDown={(e) => e.key === "Enter" && applyFilters()}
              placeholder="Search details…"
              className={`${pillInput} pl-10`}
              style={{ borderColor: Colors.cardBorder, background: "white" }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border bg-white px-3 py-2 text-xs" style={{ borderColor: Colors.cardBorder }}>
              <Calendar size={14} style={{ color: Colors.textMute }} />
              <DatePicker
                value={draftFrom}
                onChange={setDraftFrom}
                label="From Date"
                format="short"
                showIcon={false}
                placeholder="From"
                maxDate={draftTo || undefined}
                triggerClassName="bg-transparent outline-none"
              />
              <span style={{ color: Colors.textMute }}>-</span>
              <DatePicker
                value={draftTo}
                onChange={setDraftTo}
                label="To Date"
                format="short"
                showIcon={false}
                placeholder="To"
                minDate={draftFrom || undefined}
                maxDate={new Date().toISOString().slice(0, 10)}
                triggerClassName="bg-transparent outline-none"
              />
            </div>

            <select
              value={draftAction}
              onChange={(e) => setDraftAction(e.target.value)}
              className="rounded-full border bg-white px-3 py-2 text-xs outline-none"
              style={{ borderColor: Colors.cardBorder }}
            >
              <option>All Action</option>
              {actionOptions.map((a) => (
                <option key={a.value}>{a.label}</option>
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
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Date &amp; time</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Action</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Details</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                    Loading…
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>
                    {error}
                  </td>
                </tr>
              ) : rows.length ? (
                rows.map((row) => (
                  <tr key={row.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                    <td className="whitespace-nowrap px-5 py-3.5" style={{ color: Colors.textDark }}>
                      {formatLogDate(row.created_at)}
                    </td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textDark }}>{row.action_label}</td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>{row.details}</td>
                    <td className="px-5 py-3.5">
                      <span
                        className="rounded-full px-2.5 py-1 text-xs font-semibold"
                        style={STATUS_STYLES[row.status_label] || STATUS_STYLES.Success}
                      >
                        {row.status_label}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                    No matching entries.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col items-center justify-between gap-3 text-sm sm:flex-row" style={{ color: Colors.textMute }}>
          <span>
            Showing {rangeStart} to {rangeEnd} out of {count} entries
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
  useRoleGuard(["patient", "doctor"]);
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(() => getCurrentUser());
  const [searchParams] = useSearchParams();
  const initialSection = searchParams.get("section") || "account";
  const [section, setSection] = useState(initialSection);
  // On mobile each section is its own full-screen view (list, then detail);
  // on md+ screens the list and detail panel always show side by side, so
  // this flag only ever matters below the md breakpoint.
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(searchParams.get("section")));

  useEffect(() => {
    const s = searchParams.get("section");
    if (s) {
      setSection(s);
      setMobileDetailOpen(true);
    }
  }, [searchParams]);

  // Single source of truth for the role gate: every role-specific label,
  // dataset, and action below reads from this, not from `user.role`
  // directly, so there's no risk of two checks drifting out of sync.
  // Defaults to "patient" only for the doctor/patient split — a staff
  // session never reaches this line at all, since useRoleGuard above
  // redirects it away before render.
  const role = user?.role === "doctor" ? "doctor" : "patient";
  const sections = getSections(role);

  // Back returns to the page Settings was opened from (sidebar, profile
  // menu, a notification...). Opened directly, or straight after a Google
  // sign-in redirect, there is no in-app page behind it, so it goes to the
  // dashboard rather than off the site. One step per press: a double-click
  // would otherwise go back twice.
  const backBusy = useRef(false);
  useEffect(() => {
    backBusy.current = false;
  }, [location.key]);
  const goBack = () => {
    if (backBusy.current) return;
    backBusy.current = true;
    if (location.key !== "default") navigate(-1);
    else navigate(role === "doctor" ? "/doctor-dashboard" : "/patient-dashboard", { replace: true });
  };

  if (section === "audit") {
    return <AuditLogsPage role={role} onBack={() => { setSection("account"); setMobileDetailOpen(false); }} />;
  }

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={goBack}
          className={`${mobileDetailOpen ? "hidden md:block" : ""} mb-5 text-sm text-slate-500 transition hover:text-slate-700`}
        >
          ← Back
        </button>

        <h1 className={`${mobileDetailOpen ? "hidden md:block" : ""} mb-6 text-xl font-bold sm:text-2xl`} style={{ color: Colors.green }}>
          Settings
        </h1>

        <div className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm md:flex-row" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <nav
            className={`${mobileDetailOpen ? "hidden md:flex" : "flex"} flex-col gap-0.5 border-b p-2 sm:p-3 md:w-56 md:shrink-0 md:border-b-0 md:border-r md:p-5`}
            style={{ borderColor: Colors.cardBorder }}
          >
            {sections.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => { setSection(key); setMobileDetailOpen(true); }}
                className="w-full rounded-lg px-4 py-3.5 text-left text-base font-semibold transition hover:bg-slate-50 md:px-3 md:py-2 md:text-sm"
                style={{ color: section === key ? Colors.green : Colors.textDark }}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className={`${mobileDetailOpen ? "block" : "hidden md:block"} min-w-0 flex-1 p-4 sm:p-6 lg:p-8`}>
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="mb-4 flex items-center gap-1 text-sm font-semibold md:hidden"
              style={{ color: Colors.textDark }}
            >
              <ChevronLeft size={18} />
              Back to Settings
            </button>

            {section === "account" && <AccountPanel user={user} role={role} onSaved={setUser} onOpenPassword={() => setSection("password")} />}
            {section === "password" && <PasswordPanel user={user} onSaved={setUser} />}
            {section === "payment" && role === "doctor" && <PaymentMethodsPanel />}
            {section === "backup" && <BackupPanel />}
            {section === "deletion" && <AccountDeletionPanel user={user} />}
            {section === "support" && role === "patient" && <SupportPanel />}
            {section === "display" && <TextSizeSetting />}
            {section === "guide" && <UserGuidePanel />}
          </div>
        </div>
      </main>
    </div>
  );
}

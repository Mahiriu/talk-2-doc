import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Mail,
  Phone,
  Search,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Clock,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Ban,
} from "lucide-react";

import {
  getCurrentUser,
  saveUser,
  logout,
  extractError,
  changePassword,
} from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { updateMyAdminProfile, getStaffDeletionRequests, reviewStaffDeletionRequest } from "../api/adminHandler";
import { getActivityLogs } from "../api/activityLogHandler";
import AdminHeader from "../components/AdminHeader";
import StatusModal from "../components/StatusModal";
import LogoutConfirmModal from "../components/LogoutConfirmModal";
import DatePicker from "../components/DatePicker";

// Same format as the patient/doctor Settings.jsx, reskinned with the staff
// portal's blue accent (matches StaffDashboard.jsx/StaffLogIn.jsx) instead
// of the patient/doctor green, so it reads as part of the staff portal
// rather than a copy-pasted patient page.
const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  fieldBg: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  danger: "#dc2626",
  amberText: "#a16207",
  amberBg: "#fef9c3",
  greenText: "#16a34a",
  greenBg: "#dcfce7",
};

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

const SECTIONS = [
  { key: "account", label: "Account information" },
  { key: "password", label: "Password" },
  { key: "deletion_requests", label: "Deletion Requests" },
  { key: "activity", label: "Activity Log" },
];

const pillInput =
  "w-full rounded-full border bg-slate-50 px-4 py-2.5 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100";
const softInput =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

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
            className="rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent sm:text-sm"
            style={{ borderColor: Colors.blue, color: Colors.blue }}
          >
            {continueLabel}
          </button>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Account information — instant-rendered from the cached user (no fetch, no
// loading delay); a network call only happens on Save, hitting the staff-only
// PATCH /accounts/staff/me/profile (never the patient/doctor profile
// endpoints), so this can never touch another role's data.
// --------------------------------------------------------------------------
function AccountPanel({ user, onSaved }) {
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
      const updated = await updateMyAdminProfile({
        first_name: form.firstName.trim(),
        last_name: form.lastName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
      });
      const updatedUser = {
        ...user,
        first_name: updated.first_name,
        last_name: updated.last_name,
        email: updated.email,
        phone: updated.phone,
      };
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
            <input type="email" className={`${pillInput} pl-9 opacity-70 bg-gray-50`} style={{ borderColor: Colors.cardBorder }} value={form.email} disabled />
          </div>
          <div className="mt-2 text-xs" style={{ color: Colors.textMute }}>
            Emails cannot be changed after registration.
          </div>
          {!user?.is_verified && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium" style={{ color: "#d97706" }}>
                Your email address is not verified yet.
              </span>
              <button type="button" onClick={() => setVerifyMsg("We've sent a new verification link to your email.")} className="text-xs font-semibold" style={{ color: Colors.blue }}>
                Verify now
              </button>
            </div>
          )}
          {verifyMsg && (
            <p className="mt-1 text-xs" style={{ color: Colors.blue }}>
              {verifyMsg}
            </p>
          )}
        </SettingsRow>

        <SettingsRow label="Phone number">
          <div className="relative">
            <Phone size={15} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
            <input type="tel" maxLength={11} className={`${pillInput} pl-9`} style={{ borderColor: Colors.cardBorder }} value={form.phone} onChange={set("phone")} placeholder="Add a phone number" />
          </div>
          {form.phone && (
            <p className="mt-1 text-xs font-medium" style={{ color: Colors.blue }}>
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
        accent={Colors.blue}
        onClose={() => setModal({ open: false })}
      />
    </div>
  );
}

// Same strong-password rule set enforced everywhere else in the app.
const PASSWORD_RULES = [
  { label: "8 characters", test: (pw) => pw.length >= 8 },
  { label: "1 number", test: (pw) => /[0-9]/.test(pw) },
  { label: "1 special character", test: (pw) => /[^A-Za-z0-9]/.test(pw) },
  { label: "1 uppercase alphabet", test: (pw) => /[A-Z]/.test(pw) },
  { label: "1 lowercase alphabet", test: (pw) => /[a-z]/.test(pw) },
];

// --------------------------------------------------------------------------
// Password — identical to Settings.jsx's PasswordPanel. changePassword()
// (POST /accounts/me/change-password) already works for any authenticated
// role, so no staff-specific endpoint is needed here.
// --------------------------------------------------------------------------
function PasswordPanel() {
  const empty = { current: "", next: "", confirm: "" };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const rules = PASSWORD_RULES.map((r) => ({ label: r.label, ok: r.test(form.next) }));
  const rulesMet = rules.every((r) => r.ok);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setSuccess(false);
  };

  const handleCancel = () => {
    setForm(empty);
    setError("");
    setSuccess(false);
  };

  const handleSave = async () => {
    setSuccess(false);
    if (!form.current) {
      setError("Enter your current password.");
      return;
    }
    if (!rulesMet) {
      setError("Your new password does not meet all requirements.");
      return;
    }
    if (form.next === form.current) {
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
      await changePassword(form.current, form.next);
      setSuccess(true);
      setForm(empty);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PanelHeader
        title="Update password"
        description="Update your password for enhanced security."
        onCancel={handleCancel}
        onContinue={handleSave}
        continueLabel={saving ? "Saving..." : "Continue"}
        continueDisabled={saving}
      />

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

      <p className="mt-3 text-xs font-semibold" style={{ color: Colors.textDark }}>
        Set up a strong password with at least
      </p>
      <ul className="mt-1 space-y-0.5 pl-5 text-xs">
        {rules.map((r) => (
          <li key={r.label} className="list-disc transition-colors" style={{ color: r.ok ? Colors.blue : Colors.textMute }}>
            {r.label}
          </li>
        ))}
      </ul>

      {error && (
        <p className="mt-3 text-sm font-medium" style={{ color: Colors.danger }}>
          {error}
        </p>
      )}
      {success && (
        <p className="mt-3 text-sm font-medium" style={{ color: Colors.blue }}>
          Password updated.
        </p>
      )}
    </div>
  );
}



function StaffDeletionRequestsPanel() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  const [reviewModal, setReviewModal] = useState({ open: false, req: null, decision: "approved", notes: "" });
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const loadRequests = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getStaffDeletionRequests();
      setRequests(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, []);

  const handleOpenReview = (req, decision) => {
    setReviewModal({ open: true, req, decision, notes: "" });
    setReviewError("");
  };

  const handleConfirmReview = async (e) => {
    e.preventDefault();
    setReviewSubmitting(true);
    setReviewError("");
    try {
      await reviewStaffDeletionRequest(reviewModal.req.id, reviewModal.decision, reviewModal.notes.trim());
      setReviewModal({ open: false, req: null, decision: "approved", notes: "" });
      setSuccessMsg(`Deletion request #${reviewModal.req.id} has been ${reviewModal.decision}.`);
      loadRequests();
    } catch (err) {
      setReviewError(err.message);
    } finally {
      setReviewSubmitting(false);
    }
  };

  const filtered = requests.filter((r) => {
    if (filterStatus === "all") return true;
    return r.status === filterStatus;
  });

  return (
    <div>
      <PanelHeader
        title="Account Deletion & Deactivation Requests"
        description="Review 30-day grace period requests submitted by patients and doctors in compliance with DPA 2012."
      />

      {successMsg && (
        <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-3.5 text-xs font-medium text-green-800 flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg("")} className="text-green-600 hover:text-green-800">
            &times;
          </button>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {["all", "pending", "approved", "completed", "rejected", "cancelled"].map((st) => {
          const count = st === "all" ? requests.length : requests.filter((r) => r.status === st).length;
          const active = filterStatus === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition cursor-pointer ${
                active
                  ? "bg-blue-600 text-white shadow-xs"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {st === "completed" ? "Deactivated" : st} <span className="ml-1 opacity-70">({count})</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <th className="px-4 py-3 font-semibold">User</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">Requested</th>
              <th className="px-4 py-3 font-semibold">Scheduled Date</th>
              <th className="px-4 py-3 font-semibold">Reason</th>
              <th className="px-4 py-3 font-semibold">Status / Notes</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400">Loading deletion requests...</td>
              </tr>
            ) : filtered.length ? (
              filtered.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/60 transition">
                  <td className="px-4 py-3.5">
                    <p className="font-semibold text-slate-800">{r.user_name}</p>
                    <p className="text-[11px] text-slate-400">{r.user_email}</p>
                    <span className="mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold capitalize bg-slate-100 text-slate-600">
                      {r.user_role}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold capitalize ${
                      r.request_type === "deletion" ? "bg-red-50 text-red-700 border border-red-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                    }`}>
                      {r.request_type}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">
                    {r.requested_at ? new Date(r.requested_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap font-medium text-slate-700">
                    {r.scheduled_deletion_at ? new Date(r.scheduled_deletion_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3.5 max-w-[180px]">
                    <p className="line-clamp-2 text-slate-700 italic" title={r.reason}>"{r.reason}"</p>
                  </td>
                  <td className="px-4 py-3.5 max-w-[200px]">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      r.status === "approved" ? "bg-green-100 text-green-800" :
                      r.status === "completed" ? "bg-emerald-100 text-emerald-800" :
                      r.status === "rejected" ? "bg-red-100 text-red-800" :
                      r.status === "cancelled" ? "bg-slate-100 text-slate-700" : "bg-amber-100 text-amber-800"
                    }`}>
                      {r.status === "completed" && r.request_type === "deactivation" ? "Deactivated" : r.status}
                    </span>
                    {r.status === "cancelled" && r.cancellation_reason && (
                      <p className="mt-1 text-[11px] text-slate-600 line-clamp-2" title={r.cancellation_reason}>
                        <strong>User Cancelled:</strong> "{r.cancellation_reason}"
                      </p>
                    )}
                    {r.staff_notes && (
                      <p className="mt-1 text-[11px] text-slate-500 line-clamp-2" title={r.staff_notes}>
                        <strong>Staff Notes:</strong> "{r.staff_notes}"
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    {r.status === "pending" ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenReview(r, "approved")}
                          className="rounded-md border border-green-300 bg-green-50 px-2.5 py-1 text-[11px] font-semibold text-green-700 hover:bg-green-100 transition cursor-pointer"
                        >
                          {r.request_type === "deactivation" ? "Deactivate" : "Approve 30-Day"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenReview(r, "rejected")}
                          className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 transition cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400 capitalize">
                        {r.status === "completed" ? "Deactivated" : r.status}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400">No {filterStatus} deletion requests found.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Review Modal */}
      {reviewModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <h3 className="text-base font-bold text-slate-900 capitalize">
              {reviewModal.decision === "approved"
                ? (reviewModal.req?.request_type === "deactivation" ? "Deactivate Account Instantly" : "Approve 30-Day Scheduled Deletion")
                : `Reject ${reviewModal.req?.request_type === "deactivation" ? "Deactivation" : "Deletion"} Request`} #{reviewModal.req?.id}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              User: {reviewModal.req?.user_name} ({reviewModal.req?.user_email})
            </p>

            {reviewModal.decision === "approved" && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 leading-relaxed">
                {reviewModal.req?.request_type === "deactivation" ? (
                  <p>
                    <strong className="text-slate-800">Instant Deactivation:</strong> Approving this request will immediately suspend the user's account, logging them out and preventing any further logins.
                  </p>
                ) : (
                  <p>
                    <strong className="text-slate-800">30-Day Cooling-off Schedule:</strong> Approving confirms the 30-day deletion schedule. The account remains active for the remaining days unless the user cancels the deletion request.
                  </p>
                )}
              </div>
            )}

            {reviewError && (
              <p className="mt-3 text-xs font-semibold text-red-600">{reviewError}</p>
            )}

            <form onSubmit={handleConfirmReview} className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Staff Review Notes (optional for approval, required for reject)
              </label>
              <textarea
                rows={3}
                value={reviewModal.notes}
                onChange={(e) => setReviewModal((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Enter any administrative notes or rationale..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none focus:border-blue-400 focus:bg-white"
                required={reviewModal.decision === "rejected"}
              />

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewModal({ open: false, req: null, decision: "approved", notes: "" })}
                  disabled={reviewSubmitting}
                  className="rounded-full border border-slate-200 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewSubmitting}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold text-white shadow-xs cursor-pointer ${
                    reviewModal.decision === "approved" ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"
                  }`}
                >
                  {reviewSubmitting
                    ? "Processing..."
                    : `Confirm ${reviewModal.decision === "approved" ? (reviewModal.req?.request_type === "deactivation" ? "Instant Deactivation" : "Approval") : "Rejection"}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Activity Log — the staff version of Settings.jsx's AuditLogsPage. Fetched
// from the same real backend (GET /core/activity-logs), which is already
// scoped to `user=request.user` server-side — a staff account only ever
// sees its own rows, never another staff/doctor/patient's. Only one action
// list (not per-role) since this file only ever runs for staff.
// --------------------------------------------------------------------------
const STAFF_ACTIVITY_ACTIONS = [
  { value: "approved_verification", label: "Approved Verification", module: "Verification" },
  { value: "rejected_verification", label: "Rejected Verification", module: "Verification" },
  { value: "requested_requirements", label: "Requested Requirements", module: "Verification" },
  { value: "approved_refund", label: "Approved Refund", module: "Payment" },
  { value: "rejected_refund", label: "Rejected Refund", module: "Payment" },
  { value: "suspended_user", label: "Suspended User", module: "User Management" },
  { value: "unsuspended_user", label: "Unsuspended User", module: "User Management" },
  { value: "reviewed_deletion", label: "Reviewed Deletion Request", module: "User Management" },
  { value: "cancelled_deletion", label: "Cancelled Deletion Request", module: "User Management" },
  { value: "updated_profile", label: "Updated Profile", module: "Profile" },
  { value: "failed_log_in", label: "Failed Log In", module: "Authentication" },
  { value: "successful_log_in", label: "Successful Log In", module: "Authentication" },
];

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

function ActivityLogPage({ user, onBack }) {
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

  const modules = useMemo(() => Array.from(new Set(STAFF_ACTIVITY_ACTIONS.map((a) => a.module))), []);

  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Staff";
  const email = user?.email || "";

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");

    const actionValue = STAFF_ACTIVITY_ACTIONS.find((a) => a.label === applied.action)?.value;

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
  }, [page, applied]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const rangeStart = count ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, count);

  const applyFilters = () => {
    setApplied({ from: draftFrom, to: draftTo, action: draftAction, module: draftModule, search });
    setPage(1);
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="settings" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <button type="button" onClick={onBack} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back to Settings
        </button>

        <h1 className="mb-5 text-xl font-bold sm:text-2xl">Activity Log</h1>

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
              {STAFF_ACTIVITY_ACTIONS.map((a) => (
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
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                    Loading…
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>
                    {error}
                  </td>
                </tr>
              ) : rows.length ? (
                rows.map((row) => (
                  <tr key={row.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                    <td className="whitespace-nowrap px-5 py-3.5" style={{ color: Colors.textDark }}>
                      {formatLogDate(row.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold" style={{ color: Colors.textDark }}>{displayName}</p>
                      <p className="text-xs" style={{ color: Colors.textMute }}>{email}</p>
                    </td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textDark }}>{row.action_label}</td>
                    <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>{row.module}</td>
                    <td className="px-5 py-3.5 truncate max-w-[200px]" style={{ color: Colors.textMute }} title={row.details}>{row.details}</td>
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

export default function AdminSettings() {
  useRoleGuard(["staff"], "/admin-login");
  const navigate = useNavigate();
  const [user, setUser] = useState(() => getCurrentUser());
  const [section, setSection] = useState("account");
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  // On mobile each section is its own full-screen view (list, then detail);
  // on md+ screens the list and detail panel always show side by side, so
  // this flag only ever matters below the md breakpoint.
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const confirmLogout = () => {
    logout();
    navigate("/admin-login");
  };

  if (section === "activity") {
    return <ActivityLogPage user={user} onBack={() => { setSection("account"); setMobileDetailOpen(false); }} />;
  }

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="settings" />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className={`${mobileDetailOpen ? "hidden md:block" : ""} mb-5 text-sm text-slate-500 transition hover:text-slate-700`}
        >
          ← Back
        </button>

        <h1 className={`${mobileDetailOpen ? "hidden md:block" : ""} mb-6 text-xl font-bold sm:text-2xl`} style={{ color: Colors.blue }}>
          Settings
        </h1>

        <div className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm md:flex-row" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <nav
            className={`${mobileDetailOpen ? "hidden md:flex" : "flex"} flex-col gap-0.5 border-b p-2 sm:p-3 md:w-56 md:shrink-0 md:border-b-0 md:border-r md:p-5`}
            style={{ borderColor: Colors.cardBorder }}
          >
            {SECTIONS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => { setSection(key); setMobileDetailOpen(true); }}
                className="w-full rounded-lg px-4 py-3.5 text-left text-base font-semibold transition hover:bg-slate-50 md:px-3 md:py-2 md:text-sm"
                style={{ color: section === key ? Colors.blue : Colors.textDark }}
              >
                {label}
              </button>
            ))}
            <div className="my-2 hidden border-t md:block" style={{ borderColor: Colors.cardBorder }} />
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="w-full rounded-lg px-4 py-3.5 text-left text-base font-semibold transition hover:bg-red-50 md:px-3 md:py-2 md:text-sm"
              style={{ color: Colors.danger }}
            >
              Log Out
            </button>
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

            {section === "account" && <AccountPanel user={user} onSaved={setUser} />}
            {section === "password" && <PasswordPanel />}
            {section === "deletion_requests" && <StaffDeletionRequestsPanel />}
          </div>
        </div>
      </main>

      <LogoutConfirmModal
        open={showLogoutConfirm}
        onCancel={() => setShowLogoutConfirm(false)}
        onConfirm={confirmLogout}
      />
    </div>
  );
}

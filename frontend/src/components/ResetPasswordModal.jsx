import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { requestMyPasswordReset, verifyMyPasswordReset, confirmMyPasswordReset, extractError } from "../api/authService";

// Settings -> Password -> "Forgot your current password?". The login page's
// Forgot Password flow for a user who is already logged in: (1) send a code
// to their own email, (2) check it, (3) set a new password. Styled like
// ChangeEmailModal so it reads as part of the Settings page.

const Colors = {
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
  green: "#16a34a",
};
const OTP_LENGTH = 6;
// Matches the backend's one-code-per-minute limit.
const RESEND_COOLDOWN = 60;

const pillInput =
  "w-full rounded-full border bg-slate-50 px-4 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

export default function ResetPasswordModal({ open, email, passwordRules, onClose, onDone }) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [step, setStep] = useState(1);
  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(""));
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  // Checked by default: a forgotten password is the case where someone else
  // might know the old one.
  const [logoutOthers, setLogoutOthers] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpRefs = useRef([]);

  // Start fresh every time the modal goes from closed to open.
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setStep(1);
      setOtp(Array(OTP_LENGTH).fill(""));
      setNewPassword("");
      setConfirmPassword("");
      setShowPass(false);
      setLogoutOthers(true);
      setError("");
      setNotice("");
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const rules = passwordRules.map((r) => ({ label: r.label, ok: r.test(newPassword) }));
  const rulesMet = rules.every((r) => r.ok);

  const sendCode = async () => {
    setError("");
    setSubmitting(true);
    try {
      const data = await requestMyPasswordReset();
      setNotice(data.debug_otp ? `Demo mode — your code is ${data.debug_otp}.` : `We sent a 6-digit code to ${email}.`);
      setResendCooldown(RESEND_COOLDOWN);
      return true;
    } catch (err) {
      setError(extractError(err));
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendCode = async (e) => {
    e.preventDefault();
    if (await sendCode()) {
      setOtp(Array(OTP_LENGTH).fill(""));
      setStep(2);
      setTimeout(() => otpRefs.current[0]?.focus(), 0);
    }
  };

  const handleOtpChange = (index, value) => {
    const digit = value.replace(/[^0-9]/g, "").slice(-1);
    setOtp((prev) => {
      const next = [...prev];
      next[index] = digit;
      return next;
    });
    setError("");
    if (digit && index < OTP_LENGTH - 1) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) otpRefs.current[index - 1]?.focus();
  };

  const handleOtpPaste = (e) => {
    const pasted = e.clipboardData.getData("text").replace(/[^0-9]/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    setOtp(Array.from({ length: OTP_LENGTH }, (_, i) => pasted[i] || ""));
    otpRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    const code = otp.join("");
    if (code.length !== OTP_LENGTH) {
      setError("Enter the 6-digit code.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await verifyMyPasswordReset(code);
      setStep(3);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!rulesMet) {
      setError("Your new password does not meet all requirements.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await confirmMyPasswordReset(otp.join(""), newPassword, logoutOthers);
      onDone(logoutOthers);
    } catch (err) {
      const message = extractError(err);
      setError(message);
      // A code that expired or was used up while they typed: back to step 2.
      if (/code/i.test(message)) setStep(2);
      setSubmitting(false);
    }
  };

  const subtitle =
    step === 1 ? "Step 1 of 3 · Get a code" : step === 2 ? "Step 2 of 3 · Enter the code" : "Step 3 of 3 · Set a new password";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl sm:p-7 my-auto">
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          Reset your password
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          {subtitle}
        </p>

        {step === 1 && (
          <form onSubmit={handleSendCode} className="mt-5">
            <p className="text-sm" style={{ color: Colors.textDark }}>
              We'll send a 6-digit code to <span className="font-semibold">{email}</span>.
            </p>
            <p className="mt-2 text-xs" style={{ color: Colors.textMute }}>
              Enter the code here to set a new password. You won't need your current one.
            </p>
            {error && <p className="mt-3 text-xs font-medium text-red-600">{error}</p>}
            <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Send code" busyLabel="Sending…" />
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleVerify} className="mt-5">
            {notice && (
              <p className="text-xs" style={{ color: Colors.textMute }}>
                {notice}
              </p>
            )}
            <div className="mt-4 flex justify-center gap-2 sm:gap-3">
              {otp.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => (otpRefs.current[i] = el)}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleOtpChange(i, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(i, e)}
                  onPaste={handleOtpPaste}
                  aria-label={`Digit ${i + 1}`}
                  className="h-12 w-10 rounded-xl border bg-slate-50 text-center text-lg font-semibold outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100 sm:h-14 sm:w-12"
                  style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                />
              ))}
            </div>
            {error && <p className="mt-3 text-center text-xs font-medium text-red-600">{error}</p>}
            <p className="mt-4 text-center text-xs" style={{ color: Colors.textMute }}>
              Didn't receive the code?{" "}
              {resendCooldown > 0 ? (
                <span className="font-semibold text-gray-400">Resend in {resendCooldown}s</span>
              ) : (
                <button type="button" onClick={sendCode} disabled={submitting} className="font-semibold hover:underline disabled:opacity-50" style={{ color: Colors.green }}>
                  Resend code
                </button>
              )}
            </p>
            <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Verify" busyLabel="Checking…" />
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleSave} className="mt-5">
            <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
              New password
            </label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (error) setError("");
                }}
                className={`${pillInput} pr-10`}
                style={{ borderColor: Colors.cardBorder }}
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                aria-label={showPass ? "Hide password" : "Show password"}
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            <label className="mb-1 mt-4 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
              Re-enter your new password
            </label>
            <input
              type={showPass ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError("");
              }}
              className={pillInput}
              style={{ borderColor: Colors.cardBorder }}
            />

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

            <LogoutOthersCheckbox checked={logoutOthers} onChange={setLogoutOthers} />

            {error && <p className="mt-3 text-xs font-medium text-red-600">{error}</p>}
            <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Update password" busyLabel="Saving…" />
          </form>
        )}
      </div>
    </div>
  );
}

export function LogoutOthersCheckbox({ checked, onChange }) {
  return (
    <label className="mt-4 flex cursor-pointer select-none items-start gap-2 text-xs" style={{ color: Colors.textDark }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-green-600"
      />
      <span>
        Log out of other devices
        <span className="block" style={{ color: Colors.textMute }}>
          You'll stay logged in here. Everywhere else you'll need the new password.
        </span>
      </span>
    </label>
  );
}

// Same pair as the Settings panel header: outlined Cancel, outlined green action.
function ModalButtons({ onClose, submitting, submitLabel, busyLabel }) {
  return (
    <div className="mt-6 flex justify-end gap-2">
      <button
        type="button"
        disabled={submitting}
        onClick={onClose}
        className="rounded-full border px-5 py-2 text-sm font-semibold transition hover:bg-slate-50 disabled:opacity-60"
        style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
      >
        Cancel
      </button>
      <button
        type="submit"
        disabled={submitting}
        className="inline-flex items-center gap-1.5 rounded-full border px-5 py-2 text-sm font-semibold transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
        style={{ borderColor: Colors.green, color: Colors.green }}
      >
        {submitting && <Loader2 size={14} className="animate-spin" />}
        {submitting ? busyLabel : submitLabel}
      </button>
    </div>
  );
}

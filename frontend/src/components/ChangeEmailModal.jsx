import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { requestEmailChange, confirmEmailChange, extractError } from "../api/authService";
import GoogleIcon from "./GoogleIcon";

// Settings -> Account information -> "Change email". Two steps, mirroring
// the backend: (1) new email + current password sends a code to the new
// address, (2) entering that code switches the account over. Nothing about
// the account changes until step 2 succeeds. Styled to match the Settings
// page: pill inputs and pill buttons, plain grey notes.

const Colors = {
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
  green: "#16a34a",
};
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_LENGTH = 6;
// Matches the backend's one-code-per-minute limit.
const RESEND_COOLDOWN = 60;

const pillInput =
  "w-full rounded-full border bg-slate-50 px-4 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

export default function ChangeEmailModal({ open, currentEmail, googleLinked = false, onClose, onChanged }) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [step, setStep] = useState(1);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(""));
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
      setNewEmail("");
      setPassword("");
      setShowPass(false);
      setOtp(Array(OTP_LENGTH).fill(""));
      setError("");
      setNotice("");
      setSubmitting(false);
      setResendCooldown(0);
    }
  }

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const sendCode = async () => {
    const trimmed = newEmail.trim();
    if (!EMAIL_REGEX.test(trimmed)) {
      setError("Enter a valid email address.");
      return false;
    }
    if (trimmed.toLowerCase() === (currentEmail || "").toLowerCase()) {
      setError("That's already your email address.");
      return false;
    }
    if (!password) {
      setError("Enter your current password.");
      return false;
    }
    setError("");
    setSubmitting(true);
    try {
      const data = await requestEmailChange(trimmed, password);
      setNotice(data.debug_otp ? `Demo mode — your code is ${data.debug_otp}.` : `We sent a 6-digit code to ${trimmed}.`);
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

  const handleConfirm = async (e) => {
    e.preventDefault();
    const code = otp.join("");
    if (code.length !== OTP_LENGTH) {
      setError("Enter the 6-digit code.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const updatedUser = await confirmEmailChange(code);
      onChanged(updatedUser);
    } catch (err) {
      setError(extractError(err));
      setSubmitting(false);
    }
  };

  const googleNote = googleLinked && (
    <p className="mt-3 flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
      <GoogleIcon className="h-3.5 w-3.5 shrink-0" />
      This will disconnect Google sign-in from your account.
    </p>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl sm:p-7 my-auto">
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          Change email address
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          {step === 1 ? "Step 1 of 2 · Enter your new email" : "Step 2 of 2 · Verify your new email"}
        </p>

        {step === 1 ? (
          <form onSubmit={handleSendCode} className="mt-5">
            <label className="mb-1 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
              New email address
            </label>
            <input
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => {
                setNewEmail(e.target.value);
                if (error) setError("");
              }}
              placeholder="name@example.com"
              className={pillInput}
              style={{ borderColor: Colors.cardBorder }}
            />

            <label className="mb-1 mt-4 block text-[0.6875rem] font-medium" style={{ color: Colors.textMute }}>
              Current password
            </label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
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

            <p className="mt-3 text-xs" style={{ color: Colors.textMute }}>
              We'll send a code to your new email. You can change your email once every 30 days.
            </p>
            {googleNote}

            {error && <p className="mt-3 text-xs font-medium text-red-600">{error}</p>}

            <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Send code" busyLabel="Sending…" />
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="mt-5">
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
              {" · "}
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setError("");
                }}
                className="font-semibold hover:underline"
                style={{ color: Colors.textDark }}
              >
                Use a different email
              </button>
            </p>
            {googleNote}

            <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Confirm change" busyLabel="Confirming…" />
          </form>
        )}
      </div>
    </div>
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

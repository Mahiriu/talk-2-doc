import { useEffect, useRef, useState } from "react";
import { Mail, Eye, EyeOff, Loader2, AlertTriangle } from "lucide-react";
import { requestEmailChange, confirmEmailChange, extractError } from "../api/authService";

// Settings -> Account information -> "Change email". Two steps, mirroring
// the backend: (1) new email + current password sends a code to the new
// address, (2) entering that code switches the account over. Nothing about
// the account changes until step 2 succeeds.

const green = "#16a34a";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_LENGTH = 6;
const RESEND_COOLDOWN = 30;

const fieldInput =
  "w-full rounded-lg border border-gray-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-100";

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto backdrop-blur-xs">
      <div className="relative w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150 my-auto">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: "#dcfce7", color: green }}>
            <Mail size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-gray-900">Change email address</h3>
            <p className="text-xs text-gray-500">
              {step === 1 ? "Step 1 of 2 — enter your new email" : "Step 2 of 2 — verify your new email"}
            </p>
          </div>
        </div>

        {step === 1 ? (
          <form onSubmit={handleSendCode} className="mt-3.5 space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              <ul className="list-disc pl-4 space-y-1 text-amber-900/90 leading-relaxed">
                <li>You'll log in with your new email once the change is confirmed.</li>
                <li>We'll let your current email ({currentEmail}) know about the change.</li>
                <li>After changing it, you can't change your email again for 30 days.</li>
                {googleLinked && <li className="font-semibold">Your Google Quick Log In will be disconnected. You can link a Google account for your new email afterward.</li>}
              </ul>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">New email address</label>
              <input
                type="email"
                autoComplete="email"
                value={newEmail}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                  if (error) setError("");
                }}
                placeholder="name@example.com"
                className={fieldInput}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Current password</label>
              <div className="relative">
                <input
                  type={showPass ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError("");
                  }}
                  className={`${fieldInput} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  aria-label={showPass ? "Hide password" : "Show password"}
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-1 text-[0.6875rem] text-gray-500">We ask for this to make sure it's really you.</p>
            </div>

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Send code" busyLabel="Sending..." />
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="mt-3.5">
            {notice && <p className="text-xs text-gray-600">{notice}</p>}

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
                  className="h-12 w-10 rounded-lg border border-gray-200 bg-slate-50 text-center text-lg font-semibold text-gray-700 outline-none transition focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-100 sm:h-14 sm:w-12"
                />
              ))}
            </div>

            {error && <p className="mt-3 text-center text-xs font-medium text-red-600">{error}</p>}

            <p className="mt-4 text-center text-xs text-gray-500">
              Didn't receive the code?{" "}
              {resendCooldown > 0 ? (
                <span className="font-semibold text-gray-400">Resend in {resendCooldown}s</span>
              ) : (
                <button type="button" onClick={sendCode} disabled={submitting} className="font-semibold hover:underline disabled:opacity-50" style={{ color: green }}>
                  Resend code
                </button>
              )}
            </p>
            <p className="mt-1 text-center text-xs">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setError("");
                }}
                className="text-gray-500 hover:underline"
              >
                &larr; Use a different email
              </button>
            </p>

            {googleLinked && (
              <p className="mt-3 flex items-start gap-1.5 text-[0.6875rem] text-amber-800">
                <AlertTriangle size={13} className="mt-px shrink-0" />
                Confirming will disconnect your Google Quick Log In.
              </p>
            )}

            <div className="mt-4">
              <ModalButtons onClose={onClose} submitting={submitting} submitLabel="Confirm change" busyLabel="Confirming..." />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function ModalButtons({ onClose, submitting, submitLabel, busyLabel }) {
  return (
    <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
      <button
        type="button"
        disabled={submitting}
        onClick={onClose}
        className="w-full sm:w-auto rounded-lg border border-gray-300 px-4 py-2 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-50 transition active:scale-95 disabled:opacity-50 cursor-pointer"
      >
        Cancel
      </button>
      <button
        type="submit"
        disabled={submitting}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:brightness-95 active:scale-95 disabled:opacity-50 cursor-pointer"
        style={{ backgroundColor: green }}
      >
        {submitting ? (
          <>
            <Loader2 size={14} className="animate-spin" /> {busyLabel}
          </>
        ) : (
          submitLabel
        )}
      </button>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { verifyLoginCode, resendLoginCode, extractError } from "../api/authService";

// The second step of logging in, shared by LogIn and AdminLogIn: the password
// was correct and a code went to the account's email. `login` is the response
// that said so ({ challenge, debug_otp }). allowTrustDevice shows the "skip this
// for 30 days" choice, which staff don't get.

const OTP_LENGTH = 6;
// Matches the backend's one-code-per-minute limit.
const RESEND_COOLDOWN = 60;

const sentNotice = (email, debugOtp) =>
  debugOtp ? `Demo mode — your code is ${debugOtp}.` : `We sent a 6-digit code to ${email}.`;

export default function LoginCodeModal({ open, email, login, allowTrustDevice = false, accent, onClose, onVerified }) {
  const [prevOpen, setPrevOpen] = useState(false);
  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(""));
  const [trustDevice, setTrustDevice] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN);
  const otpRefs = useRef([]);

  // Start fresh every time the modal goes from closed to open.
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setOtp(Array(OTP_LENGTH).fill(""));
      setTrustDevice(false);
      setError("");
      setNotice(sentNotice(email, login?.debug_otp));
      setSubmitting(false);
      setResendCooldown(RESEND_COOLDOWN);
    }
  }

  useEffect(() => {
    if (open) otpRefs.current[0]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [open, resendCooldown]);

  if (!open) return null;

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

  const handleResend = async () => {
    setError("");
    setSubmitting(true);
    try {
      const data = await resendLoginCode(login.challenge);
      setNotice(sentNotice(email, data.debug_otp));
      setOtp(Array(OTP_LENGTH).fill(""));
      setResendCooldown(RESEND_COOLDOWN);
      otpRefs.current[0]?.focus();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const code = otp.join("");
    if (code.length !== OTP_LENGTH) {
      setError("Please enter the full 6-digit code.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const data = await verifyLoginCode(email, login.challenge, code, allowTrustDevice && trustDevice);
      onVerified(data);
    } catch (err) {
      setError(extractError(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4">
      <form onSubmit={handleSubmit} className="my-auto w-full max-w-md rounded-2xl bg-white p-6 shadow-xl sm:p-7">
        <h2 className="text-lg font-bold text-gray-900">Enter your log in code</h2>
        <p className="mt-1 text-sm text-gray-500">{notice} It expires in 10 minutes.</p>

        <div className="mt-5 flex justify-center gap-2 sm:gap-3">
          {otp.map((digit, i) => (
            <input
              key={i}
              ref={(el) => (otpRefs.current[i] = el)}
              type="text"
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              maxLength={1}
              value={digit}
              onChange={(e) => handleOtpChange(i, e.target.value)}
              onKeyDown={(e) => handleOtpKeyDown(i, e)}
              onPaste={handleOtpPaste}
              aria-label={`Digit ${i + 1}`}
              className="h-12 w-10 rounded-xl border border-gray-200 bg-white text-center text-lg font-semibold text-gray-800 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100 sm:h-14 sm:w-12"
            />
          ))}
        </div>

        {error && <p className="mt-3 text-center text-sm text-red-500">{error}</p>}

        <p className="mt-4 text-center text-xs text-gray-500">
          Didn't receive the code?{" "}
          {resendCooldown > 0 ? (
            <span className="font-semibold text-gray-400">Resend in {resendCooldown}s</span>
          ) : (
            <button
              type="button"
              onClick={handleResend}
              disabled={submitting}
              className="font-semibold hover:underline disabled:opacity-50"
              style={{ color: accent }}
            >
              Resend code
            </button>
          )}
        </p>

        {allowTrustDevice && (
          <label className="mt-4 flex items-start gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={trustDevice}
              onChange={(e) => setTrustDevice(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              Trust this device for 30 days
              <span className="block text-xs text-gray-400">Don't tick this on a shared or public computer.</span>
            </span>
          </label>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg border border-gray-200 px-5 py-2 text-sm font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
            style={{ background: accent }}
          >
            {submitting && <Loader2 size={14} className="animate-spin" />}
            {submitting ? "Verifying..." : "Verify"}
          </button>
        </div>
      </form>
    </div>
  );
}

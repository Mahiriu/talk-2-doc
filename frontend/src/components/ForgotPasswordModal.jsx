import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, X, Mail } from "lucide-react";
import StatusModal from "./StatusModal";
import { requestPasswordReset, verifyPasswordResetOtp, confirmPasswordReset, extractError } from "../api/authService";

// Matches the Login card's palette exactly, so this modal reads as part of
// the same screen rather than a bolted-on popup.
const blue_border = "#2E9FE6";
const link = "#2F80ED";
const blue_button = "#5B9BD5";

const inputs = "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Same strong-password rule set enforced at registration / Settings, kept
// here as the single definition this modal's checklist validates against.
const PASSWORD_RULES = [
  { label: "8 characters", test: (pw) => pw.length >= 8 },
  { label: "1 number", test: (pw) => /[0-9]/.test(pw) },
  { label: "1 special character", test: (pw) => /[^A-Za-z0-9]/.test(pw) },
  { label: "1 uppercase alphabet", test: (pw) => /[A-Z]/.test(pw) },
  { label: "1 lowercase alphabet", test: (pw) => /[a-z]/.test(pw) },
];

const OTP_LENGTH = 6;
// Matches the backend's one-code-per-minute limit.
const RESEND_COOLDOWN = 60;

export default function ForgotPasswordModal({
  open,
  onClose,
  loginCredentialEmail = "",
  initialStep = 1,
  initialToken = "",
}) {
  const [step, setStep] = useState(initialStep || 1);
  const [email, setEmail] = useState(loginCredentialEmail || "");
  const [token, setToken] = useState(initialToken || "");
  const [emailError, setEmailError] = useState("");
  const [emailSentSuccess, setEmailSentSuccess] = useState(false);

  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(""));
  const [otpError, setOtpError] = useState("");
  const otpRefs = useRef([]);

  const [resendCooldown, setResendCooldown] = useState(0);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  // Checked by default: a forgotten password is the case where someone else
  // might know the old one.
  const [logoutOthers, setLogoutOthers] = useState(true);

  const [statusModal, setStatusModal] = useState(null);

  // Sync state whenever modal is opened or props change
  useEffect(() => {
    if (!open) return;
    setStep(initialStep || 1);
    setEmail(loginCredentialEmail || "");
    setToken(initialToken || "");
    setEmailError("");
    setEmailSentSuccess(false);
    setOtp(Array(OTP_LENGTH).fill(""));
    setOtpError("");
    setResendCooldown(0);
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setLogoutOthers(true);
    setStatusModal(null);
  }, [open, loginCredentialEmail, initialStep, initialToken]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const isValidEmail = EMAIL_REGEX.test(email.trim());

  const checkEmailMatchesCredential = (targetEmail) => {
    const trimmed = (targetEmail || "").trim().toLowerCase();
    const credential = (loginCredentialEmail || "").trim().toLowerCase();
    if (credential && trimmed !== credential) {
      return false;
    }
    return true;
  };

  // Real "send OTP" network call: the backend generates and stores a hashed
  // code server-side, so verification later is a real check, not a local
  // string compare.
  const sendCode = async () => {
    const trimmed = email.trim();
    if (!checkEmailMatchesCredential(trimmed)) {
      setEmailError(
        `Email does not match your login credential (${loginCredentialEmail}). Code can only be sent to ${loginCredentialEmail}.`
      );
      return false;
    }

    setStatusModal({
      status: "loading",
      title: "Sending reset link & code...",
      message: `Sending to ${trimmed}...`,
    });
    try {
      const data = await requestPasswordReset(trimmed, loginCredentialEmail || trimmed);
      setResendCooldown(RESEND_COOLDOWN);
      setStatusModal({
        status: "success",
        title: "Reset link & code sent!",
        message: data.debug_otp
          ? `Demo mode — your code is ${data.debug_otp}.`
          : `We sent an email with the reset link and code to ${trimmed}.`,
      });
      await new Promise((r) => setTimeout(r, 2000));
      setStatusModal(null);
      return true;
    } catch (err) {
      setStatusModal(null);
      setEmailError(extractError(err));
      return false;
    }
  };

  const handleEmailInputChange = (e) => {
    const val = e.target.value;
    setEmail(val);
    const trimmed = val.trim();
    if (!trimmed) {
      setEmailError("Please enter your email address.");
    } else if (loginCredentialEmail && trimmed.toLowerCase() !== loginCredentialEmail.trim().toLowerCase()) {
      setEmailError(
        `Email does not match your login credential (${loginCredentialEmail}). Code can only be sent to ${loginCredentialEmail}.`
      );
    } else {
      setEmailError("");
    }
  };

  const handleEmailSubmit = async () => {
    const trimmed = email.trim();
    if (!isValidEmail) {
      setEmailError("Please enter a valid email address.");
      return;
    }
    if (!checkEmailMatchesCredential(trimmed)) {
      setEmailError(
        `Email does not match your login credential (${loginCredentialEmail}). Code can only be sent to ${loginCredentialEmail}.`
      );
      return;
    }
    setEmailError("");
    if (await sendCode()) {
      setEmailSentSuccess(true);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0) return;
    setOtp(Array(OTP_LENGTH).fill(""));
    setOtpError("");
    await sendCode();
  };

  const handleOtpChange = (index, value) => {
    const digit = value.replace(/[^0-9]/g, "").slice(-1);
    setOtp((prev) => {
      const next = [...prev];
      next[index] = digit;
      return next;
    });
    setOtpError("");
    if (digit && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    const pasted = e.clipboardData.getData("text").replace(/[^0-9]/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    setOtp((prev) => {
      const next = [...prev];
      for (let i = 0; i < OTP_LENGTH; i++) next[i] = pasted[i] || "";
      return next;
    });
    otpRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
  };

  const handleOtpVerify = async () => {
    const entered = otp.join("");
    if (entered.length < OTP_LENGTH) {
      setOtpError("Please enter the full 6-digit code.");
      return;
    }
    try {
      await verifyPasswordResetOtp(email.trim(), entered, token || null);
      setOtpError("");
      setStep(3);
    } catch (err) {
      setOtpError(extractError(err));
    }
  };

  const passwordRules = PASSWORD_RULES.map((r) => ({ label: r.label, ok: r.test(newPassword) }));
  const rulesMet = passwordRules.every((r) => r.ok);

  const handleResetPassword = async () => {
    if (!rulesMet) {
      setPasswordError("Your new password does not meet all requirements.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }
    setPasswordError("");
    setStatusModal({ status: "loading", title: "Updating password...", message: "Please wait a moment." });
    try {
      await confirmPasswordReset(email.trim(), otp.join(""), newPassword, token || null, logoutOthers);
      setStatusModal({
        status: "success",
        title: "Password updated!",
        message: "You can now log in with your new password.",
      });
      setTimeout(() => {
        setStatusModal(null);
        onClose();
      }, 1400);
    } catch (err) {
      setStatusModal(null);
      const message = extractError(err);
      if (/code/i.test(message) || /link/i.test(message)) {
        setOtpError(message);
        setStep(2);
      } else {
        setPasswordError(message);
      }
    }
  };

  const stepTitle =
    step === 1
      ? emailSentSuccess
        ? "Reset Link & Code Sent"
        : "Forgot Password?"
      : step === 2
      ? "Enter Verification Code"
      : "Set New Password";

  const stepSubtitle =
    step === 1
      ? emailSentSuccess
        ? `We sent an email to ${email}`
        : "Enter your email to receive a reset code."
      : step === 2
      ? `We sent a 6-digit code to ${email}`
      : "Create a new password for your account.";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div
        className="relative w-full max-w-md rounded-xl bg-white p-7 shadow-lg sm:p-9"
        style={{ border: `2px solid ${blue_border}` }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 text-gray-400 hover:text-gray-600"
        >
          <X size={20} />
        </button>

        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">{stepTitle}</h1>
          <p className="mt-1.5 text-sm text-gray-400">{stepSubtitle}</p>
        </div>

        {step === 1 && !emailSentSuccess && (
          <>
            <div className="mt-6">
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">Email</label>
              <input
                type="email"
                value={email}
                onChange={handleEmailInputChange}
                onBlur={() => {
                  const trimmed = email.trim();
                  if (loginCredentialEmail && trimmed.toLowerCase() !== loginCredentialEmail.trim().toLowerCase()) {
                    setEmailError(
                      `Email does not match your login credential (${loginCredentialEmail}). Code can only be sent to ${loginCredentialEmail}.`
                    );
                  }
                }}
                className={inputs}
                placeholder="you@example.com"
              />
              {loginCredentialEmail && (
                <p className="mt-1.5 text-xs text-slate-500">
                  Must match login email:{" "}
                  <span className="font-semibold text-slate-700">{loginCredentialEmail}</span>
                </p>
              )}
              {emailError && <p className="mt-1.5 text-xs font-medium text-red-500">{emailError}</p>}
            </div>

            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={handleEmailSubmit}
                disabled={Boolean(emailError && email.trim().toLowerCase() !== loginCredentialEmail.trim().toLowerCase())}
                className="rounded-lg px-16 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95 disabled:opacity-50"
                style={{ background: blue_button }}
              >
                Send Code
              </button>
            </div>
          </>
        )}

        {step === 1 && emailSentSuccess && (
          <>
            <div className="mt-5 rounded-xl border border-sky-100 bg-sky-50/70 p-4 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-sky-600">
                <Mail size={20} />
              </div>
              <p className="text-sm font-semibold text-gray-800">
                Check your inbox for the reset link and code
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-gray-600">
                We sent an email containing your <strong>Forgot Password</strong> link and 6-digit verification code to{" "}
                <strong>{email}</strong>.
              </p>
              <p className="mt-2 text-xs text-gray-500">
                Click the link in the email to return to this screen and enter your code, or enter your code directly below.
              </p>
            </div>

            <div className="mt-6 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setEmailSentSuccess(false);
                  setStep(2);
                }}
                className="rounded-lg px-10 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95"
                style={{ background: blue_button }}
              >
                Enter Verification Code
              </button>

              <div className="text-center text-xs text-gray-400">
                Didn't receive the email?{" "}
                {resendCooldown > 0 ? (
                  <span className="font-semibold text-gray-400">Resend in {resendCooldown}s</span>
                ) : (
                  <button
                    type="button"
                    onClick={handleResend}
                    className="font-semibold hover:underline"
                    style={{ color: link }}
                  >
                    Resend Email
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setEmailSentSuccess(false)}
                className="text-xs text-gray-500 hover:underline"
              >
                &larr; Back to Email
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="mt-6 flex justify-center gap-2 sm:gap-3">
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
                  className="h-12 w-10 rounded-md border border-gray-200 bg-white text-center text-lg font-semibold text-gray-700 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100 sm:h-14 sm:w-12"
                />
              ))}
            </div>
            {otpError && <p className="mt-3 text-center text-xs text-red-500">{otpError}</p>}

            <p className="mt-4 text-center text-xs text-gray-400">
              Didn't receive the code?{" "}
              {resendCooldown > 0 ? (
                <span className="font-semibold text-gray-400">Resend in {resendCooldown}s</span>
              ) : (
                <button
                  type="button"
                  onClick={handleResend}
                  className="font-semibold hover:underline"
                  style={{ color: link }}
                >
                  Resend
                </button>
              )}
            </p>

            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={handleOtpVerify}
                className="rounded-lg px-16 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95"
                style={{ background: blue_button }}
              >
                Verify
              </button>
            </div>

            <p className="mt-5 text-center text-sm text-gray-500">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setEmailSentSuccess(false);
                }}
                className="font-semibold hover:underline"
                style={{ color: link }}
              >
                &larr; Back
              </button>
            </p>
          </>
        )}

        {step === 3 && (
          <>
            <div className="mt-6">
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">New password</label>
              <div className="relative">
                <input
                  type={showPass ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (passwordError) setPasswordError("");
                  }}
                  className={inputs + " pr-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
                  placeholder="Enter your new password"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                >
                  {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">Confirm password</label>
              <div className="relative">
                <input
                  type={showConfirm ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (passwordError) setPasswordError("");
                  }}
                  className={inputs + " pr-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
                  placeholder="Re-enter your new password"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                >
                  {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <p className="mt-3 text-xs font-semibold text-gray-700">Set up a strong password with at least</p>
            <ul className="mt-1 space-y-0.5 pl-5 text-xs">
              {passwordRules.map((r) => (
                <li
                  key={r.label}
                  className="list-disc transition-colors"
                  style={{ color: r.ok ? "#059669" : "#6b7280" }}
                >
                  {r.label}
                </li>
              ))}
            </ul>

            <label className="mt-4 flex cursor-pointer select-none items-start gap-2 text-xs text-gray-700">
              <input
                type="checkbox"
                checked={logoutOthers}
                onChange={(e) => setLogoutOthers(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-sky-500"
              />
              <span>
                Log out of all devices
                <span className="block text-gray-500">Anyone still logged in with your old password will be signed out.</span>
              </span>
            </label>

            {passwordError && <p className="mt-3 text-center text-sm text-red-500">{passwordError}</p>}

            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={handleResetPassword}
                className="rounded-lg px-14 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95"
                style={{ background: blue_button }}
              >
                Reset Password
              </button>
            </div>
          </>
        )}
      </div>

      <StatusModal
        open={Boolean(statusModal)}
        status={statusModal?.status}
        title={statusModal?.title}
        message={statusModal?.message}
        accent={blue_button}
      />
    </div>
  );
}

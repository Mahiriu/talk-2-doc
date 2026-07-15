import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import StatusModal from "./StatusModal";
import { requestPasswordReset, verifyPasswordResetOtp, confirmPasswordReset, extractError } from "../api/authService";

// Matches the Login card's palette exactly, so this modal reads as part of
// the same screen rather than a bolted-on popup.
const blue_border = "#2E9FE6";
const link = "#2F80ED";
const blue_button = "#5B9BD5";

const inputs = "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s]{7,15}$/;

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
const RESEND_COOLDOWN = 30;

export default function ForgotPasswordModal({ open, onClose }) {
  const [step, setStep] = useState(1);
  const [channel, setChannel] = useState("email");
  const [identifier, setIdentifier] = useState("");
  const [identifierError, setIdentifierError] = useState("");

  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(""));
  const [otpError, setOtpError] = useState("");
  const otpRefs = useRef([]);

  const [resendCooldown, setResendCooldown] = useState(0);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const [statusModal, setStatusModal] = useState(null);

  // Reset the whole flow every time the modal is (re)opened.
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setChannel("email");
    setIdentifier("");
    setIdentifierError("");
    setOtp(Array(OTP_LENGTH).fill(""));
    setOtpError("");
    setResendCooldown(0);
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setStatusModal(null);
  }, [open]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const isValidIdentifier = channel === "email" ? EMAIL_REGEX.test(identifier) : PHONE_REGEX.test(identifier);

  // Real "send OTP" network call: the backend generates and stores a hashed
  // code server-side, so verification later is a real check, not a local
  // string compare. Returns true on success so callers know whether to
  // advance the step.
  const sendCode = async () => {
    setStatusModal({
      status: "loading",
      title: "Sending code...",
      message: channel === "email" ? "Sending to your email address." : "Sending to your phone number.",
    });
    try {
      const data = await requestPasswordReset(identifier);
      setResendCooldown(RESEND_COOLDOWN);
      setStatusModal({
        status: "success",
        title: "Code sent!",
        message: data.debug_otp
          ? `Demo mode (no email/SMS provider configured yet) — your code is ${data.debug_otp}.`
          : "Check your email/phone for the verification code.",
      });
      // Give the user a moment to read/copy the demo code, then dismiss —
      // otherwise this modal sits on top of the OTP screen forever since it
      // has no close button.
      await new Promise((r) => setTimeout(r, 2500));
      setStatusModal(null);
      return true;
    } catch (err) {
      setStatusModal(null);
      setIdentifierError(extractError(err));
      return false;
    }
  };

  const handleIdentifierSubmit = async () => {
    if (!isValidIdentifier) {
      setIdentifierError(
        channel === "email" ? "Please enter a valid email address." : "Please enter a valid phone number."
      );
      return;
    }
    setIdentifierError("");
    if (await sendCode()) setStep(2);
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
      await verifyPasswordResetOtp(identifier, entered);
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
      await confirmPasswordReset(identifier, otp.join(""), newPassword);
      setStatusModal({ status: "success", title: "Password updated!", message: "You can now log in with your new password." });
      setTimeout(() => {
        setStatusModal(null);
        onClose();
      }, 1400);
    } catch (err) {
      setStatusModal(null);
      const message = extractError(err);
      if (/code/i.test(message)) {
        // The code expired or was invalidated between steps (e.g. a resend
        // elsewhere) — send them back to re-verify instead of dead-ending here.
        setOtpError(message);
        setStep(2);
      } else {
        setPasswordError(message);
      }
    }
  };

  const stepTitle = step === 1 ? "Forgot Password?" : step === 2 ? "Enter Verification Code" : "Set New Password";
  const stepSubtitle =
    step === 1
      ? "Choose how you'd like to receive your reset code."
      : step === 2
      ? `We sent a 6-digit code to ${identifier}`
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

        {step === 1 && (
          <>
            <div className="mt-6 flex rounded-full border border-gray-200 bg-gray-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setChannel("email");
                  setIdentifier("");
                  setIdentifierError("");
                }}
                className="flex-1 rounded-full py-2 text-sm font-semibold transition"
                style={
                  channel === "email"
                    ? { background: "white", color: blue_button, boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }
                    : { color: "#6b7280" }
                }
              >
                Email
              </button>
              <button
                type="button"
                onClick={() => {
                  setChannel("phone");
                  setIdentifier("");
                  setIdentifierError("");
                }}
                className="flex-1 rounded-full py-2 text-sm font-semibold transition"
                style={
                  channel === "phone"
                    ? { background: "white", color: blue_button, boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }
                    : { color: "#6b7280" }
                }
              >
                Phone Number
              </button>
            </div>

            <div className="mt-5">
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">
                {channel === "email" ? "Email" : "Phone Number"}
              </label>
              <input
                type={channel === "email" ? "email" : "tel"}
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (identifierError) setIdentifierError("");
                }}
                className={inputs}
                placeholder={channel === "email" ? "you@example.com" : "e.g. 0917 123 4567"}
              />
              {identifierError && <p className="mt-1.5 text-xs text-red-500">{identifierError}</p>}
            </div>

            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={handleIdentifierSubmit}
                className="rounded-lg px-16 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95"
                style={{ background: blue_button }}
              >
                Send Code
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
                <button type="button" onClick={handleResend} className="font-semibold hover:underline" style={{ color: link }}>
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
              <button type="button" onClick={() => setStep(1)} className="font-semibold hover:underline" style={{ color: link }}>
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
                <li key={r.label} className="list-disc transition-colors" style={{ color: r.ok ? "#059669" : "#6b7280" }}>
                  {r.label}
                </li>
              ))}
            </ul>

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

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, MailCheck } from "lucide-react";

import { cancelRegistration, resendVerification, extractError } from "../api/authService";
import { useEmailVerificationWatcher } from "../hooks/useEmailVerificationWatcher";

const RESEND_COOLDOWN_S = 30;

// The "check your email" window shown after registering. Closes on its own
// (onVerified) as soon as the account is verified — on this device or any
// other — and lets the user check right away, get a new link, or see that
// the link expired, instead of spinning until they reload the page. If the
// details were wrong, it can also undo the registration (onCancelled) so they
// can be corrected and submitted again.
export default function VerifyEmailWaiting({ email, sentAt, accent = "#14b8a6", onVerified, onResent, onCancelled }) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // No checks while the account is being deleted: one landing just after it's
  // gone would read as "account deleted" and send the page to log in.
  const { expired, sessionLost, checkNow } = useEmailVerificationWatcher({ active: !cancelling, sentAt, onVerified });
  const [checking, setChecking] = useState(false);
  const [notYet, setNotYet] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const handleCheck = async () => {
    setChecking(true);
    setNotYet(false);
    const verified = await checkNow();
    setChecking(false);
    if (!verified) setNotYet(true);
  };

  const handleResend = async () => {
    setResending(true);
    setNote("");
    try {
      await resendVerification(email);
      setCooldown(RESEND_COOLDOWN_S);
      setNotYet(false);
      setNote("A new link is on its way. It works for 10 minutes.");
      onResent?.();
    } catch (err) {
      setNote(extractError(err));
    } finally {
      setResending(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    setNote("");
    try {
      await cancelRegistration();
      onCancelled?.();
    } catch (err) {
      setCancelling(false);
      setConfirmingCancel(false);
      // Most likely verified a moment ago; the next check closes the window.
      setNote(extractError(err));
    }
  };

  if (confirmingCancel) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
        <div role="dialog" aria-modal="true" aria-labelledby="t2d-verify-cancel-title" className="w-full max-w-xs rounded-2xl bg-white p-6 text-center shadow-xl sm:max-w-sm sm:p-8">
          <h2 id="t2d-verify-cancel-title" className="text-base font-bold text-gray-900 sm:text-lg">Go back and edit?</h2>
          <p className="mt-1.5 text-sm text-gray-500">
            We&apos;ll cancel this registration for <span className="font-medium text-gray-700">{email}</span> and take
            you back to the form to fix your details and register again. Any link we already sent will stop working.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="rounded-lg px-6 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {cancelling ? "Cancelling…" : "Yes, go back and edit"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingCancel(false)}
              disabled={cancelling}
              className="rounded-lg border border-gray-200 px-6 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
            >
              Keep waiting
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div role="dialog" aria-modal="true" aria-labelledby="t2d-verify-wait-title" className="w-full max-w-xs rounded-2xl bg-white p-6 text-center shadow-xl sm:max-w-sm sm:p-8">
        {sessionLost ? (
          <MailCheck size={40} className="mx-auto mb-4" style={{ color: accent }} />
        ) : (
          <Loader2 size={40} className="mx-auto mb-4 animate-spin" style={{ color: accent }} />
        )}
        <h2 id="t2d-verify-wait-title" className="text-base font-bold text-gray-900 sm:text-lg">Verify your email</h2>

        {sessionLost ? (
          <p className="mt-1.5 text-sm text-gray-500">
            This page can&apos;t check your account any more. If you&apos;ve opened the link we sent to{" "}
            <span className="font-medium text-gray-700">{email}</span>, you can log in now.
          </p>
        ) : expired ? (
          <p className="mt-1.5 text-sm text-gray-500">
            The link we sent to <span className="font-medium text-gray-700">{email}</span> has expired. Get a new one
            below. This window closes on its own once you&apos;ve verified.
          </p>
        ) : (
          <p className="mt-1.5 text-sm text-gray-500">
            We sent a link to <span className="font-medium text-gray-700">{email}</span>. Open it on any device. This
            window closes on its own once you&apos;re verified.
          </p>
        )}

        {notYet && !sessionLost && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Not verified yet. Open the link in the email, then try again.
          </p>
        )}
        {note && <p className="mt-3 text-xs text-gray-600">{note}</p>}

        <div className="mt-5 flex flex-col gap-2">
          {sessionLost ? (
            <Link
              to="/login"
              className="rounded-lg px-6 py-2 text-sm font-semibold text-white transition active:brightness-90"
              style={{ backgroundColor: accent }}
            >
              Go to Log In
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking}
              className="rounded-lg px-6 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {checking ? "Checking…" : "I've verified, continue"}
            </button>
          )}
          <button
            type="button"
            onClick={handleResend}
            disabled={resending || cooldown > 0}
            className="rounded-lg border border-gray-200 px-6 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
          >
            {resending ? "Sending…" : cooldown > 0 ? `Resend email (${cooldown}s)` : "Resend email"}
          </button>
          {!sessionLost && (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="mt-1 text-sm font-medium text-gray-500 underline transition hover:text-gray-700"
            >
              Wrong details? Go back and edit
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

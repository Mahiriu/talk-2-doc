import { useCallback, useEffect, useRef, useState } from "react";

import { getMe, isAuthenticated } from "../api/authService";

// Waits for a just-registered account's email to be verified — usually from
// another device (the link is opened on a phone while this tab sits on a
// laptop). Asks the server every few seconds, and also right away whenever
// this tab comes back into view: browsers slow down or freeze timers in
// background tabs, so a plain interval could leave the "waiting" window up
// long after the account was verified.

const POLL_MS = 3000;
// How long a verification link works (VERIFICATION_TOKEN_TTL_MINUTES in
// backend/accounts/api.py). After that the window offers a new link.
export const VERIFICATION_LINK_TTL_MS = 10 * 60 * 1000;

// The pending verification survives a reload (or the browser discarding the
// tab), so the page comes back to the waiting window instead of the form.
const PENDING_KEY = "t2d_pending_verification";

export function savePendingVerification(email) {
  const pending = { email, sentAt: Date.now() };
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    // Storage unavailable — a reload just shows the form again.
  }
  return pending;
}

export function loadPendingVerification() {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
    // Only meaningful while this tab still holds the new account's session.
    return pending?.email && isAuthenticated() ? pending : null;
  } catch {
    return null;
  }
}

export function clearPendingVerification() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

// `active`: start watching. `sentAt`: when the current link was sent.
// `onVerified(user)` runs once, when the account shows as verified.
// Returns { expired, sessionLost, checkNow }.
export function useEmailVerificationWatcher({ active, sentAt, onVerified }) {
  const [now, setNow] = useState(() => Date.now());
  const [sessionLost, setSessionLost] = useState(false);
  const onVerifiedRef = useRef(onVerified);
  const doneRef = useRef(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    onVerifiedRef.current = onVerified;
  }, [onVerified]);

  // True once the account is verified; false if not yet (or the check failed).
  const check = useCallback(async () => {
    if (doneRef.current) return true;
    if (!isAuthenticated()) {
      // The session this tab registered with is gone (logged out elsewhere,
      // storage cleared), so it can't see the verification any more.
      setSessionLost(true);
      return false;
    }
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    try {
      const user = await getMe();
      if (user?.is_verified && !doneRef.current) {
        doneRef.current = true;
        onVerifiedRef.current?.(user);
        return true;
      }
    } catch {
      // Offline or a server hiccup: the next tick or focus tries again.
    } finally {
      inFlightRef.current = false;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    doneRef.current = false;
    const tick = () => {
      setNow(Date.now());
      check();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", tick);
    window.addEventListener("online", tick);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", tick);
      window.removeEventListener("online", tick);
    };
  }, [active, check]);

  return {
    expired: Boolean(sentAt) && now - sentAt > VERIFICATION_LINK_TTL_MS,
    sessionLost,
    checkNow: check,
  };
}

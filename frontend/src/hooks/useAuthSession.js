import { useMemo, useSyncExternalStore } from "react";

import { AUTH_CHANGED_EVENT } from "../api/authEvents";

// The signed-in session as stored in localStorage, kept current: re-renders
// the caller when this tab saves or clears it (AUTH_CHANGED_EVENT) and when
// another tab does (the browser's "storage" event).
//
// Before this, the navbar read localStorage only when something else made it
// re-render, so after logging out in another tab it could switch to the guest
// header while the page under it stayed on the signed-in dashboard.

const SESSION_KEYS = new Set(["access", "refresh", "user", null]); // null = storage.clear()

function subscribe(onChange) {
  const onStorage = (e) => {
    if (SESSION_KEYS.has(e.key)) onChange();
  };
  window.addEventListener(AUTH_CHANGED_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

// A string, so React can compare snapshots cheaply and only re-render when
// the session really changed.
function getSnapshot() {
  try {
    return `${localStorage.getItem("access") ? 1 : 0}|${localStorage.getItem("user") || ""}`;
  } catch {
    return "0|";
  }
}

// { authenticated, user, key }: `key` changes whenever the session does.
export function useAuthSession() {
  const key = useSyncExternalStore(subscribe, getSnapshot);
  return useMemo(() => {
    const [access, rawUser] = [key.slice(0, 1) === "1", key.slice(2)];
    let user;
    try {
      user = rawUser ? JSON.parse(rawUser) : null;
    } catch {
      user = null;
    }
    return { authenticated: access, user: access ? user : null, key };
  }, [key]);
}

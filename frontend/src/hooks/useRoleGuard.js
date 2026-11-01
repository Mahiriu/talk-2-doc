import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useAuthSession } from "./useAuthSession";

// Redirects away unless the logged-in user's role is one of `allowedRoles`.
// Centralizing this stops each page from hand-rolling its own check — that
// inconsistency (some pages guarded, most not) is what let staff sessions
// render patient/doctor page shells in the first place.
//
// Pass `allowGuest: true` for pages that are also open to logged-out
// visitors (e.g. public doctor search) — a guest is left alone, but a
// logged-in user whose role isn't in `allowedRoles` (e.g. staff) is still
// redirected away.
//
// `guestRedirectTo` lets a page send an unauthenticated visitor somewhere
// different from a wrong-role logged-in user (e.g. straight to a
// registration page). When omitted, guests go to `redirectTo` as well.
//
// Every redirect replaces the guarded page in the browser history instead of
// adding to it. Otherwise Back from the page we redirect to (say a guest's
// Book Now → /patient-booking → /login) lands on the guarded page again,
// which redirects straight back, so Back seems to do nothing.
//
// The check runs again whenever the session changes (log out or a different
// account in another tab, a session ending), not only when the page opens —
// otherwise the page stayed up while the navbar showed the guest header.
//
// A logged-out visitor who reaches a guarded page with Back (the pages from
// before they logged out are still in the history) passes through it to the
// entry before, instead of being sent to log in. Otherwise each such page
// reopens the log in page they just left, so Back seems to do nothing. Opening
// or reloading the page still goes to log in: its address may be a link they
// want to log in for.
const LOADED_ENTRY_KEY = window.history.state?.key;

export function useRoleGuard(allowedRoles, redirectTo = "/login", { allowGuest = false, guestRedirectTo } = {}) {
  const navigate = useNavigate();
  const { key: locationKey } = useLocation();
  const navigationType = useNavigationType();
  const { user: sessionUser, key: sessionKey } = useAuthSession();
  const sessionOnArrival = useRef(sessionKey);
  const passedThrough = useRef(false);

  useEffect(() => {
    const go = (to) => navigate(to, { replace: true });
    if (sessionStorage.getItem("account_deleted") || sessionStorage.getItem("account_suspended_reason")) {
      go(redirectTo);
      return;
    }
    const user = sessionUser;
    if (!user) {
      if (allowGuest) return;
      const cameBack =
        navigationType === "POP" &&
        locationKey !== "default" &&
        locationKey !== LOADED_ENTRY_KEY &&
        sessionKey === sessionOnArrival.current;
      if (!cameBack) {
        go(guestRedirectTo ?? redirectTo);
      } else if (!passedThrough.current) {
        passedThrough.current = true;
        if (window.history.state?.idx > 0) navigate(-1);
        else go("/");
      }
      return;
    }
    if (!user.is_verified) {
      go(redirectTo);
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      go(redirectTo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, sessionKey]);
}

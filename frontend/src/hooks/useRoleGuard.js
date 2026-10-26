import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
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
export function useRoleGuard(allowedRoles, redirectTo = "/login", { allowGuest = false, guestRedirectTo } = {}) {
  const navigate = useNavigate();
  const { user: sessionUser, key: sessionKey } = useAuthSession();

  useEffect(() => {
    const go = (to) => navigate(to, { replace: true });
    if (sessionStorage.getItem("account_deleted") || sessionStorage.getItem("account_suspended_reason")) {
      go(redirectTo);
      return;
    }
    const user = sessionUser;
    if (!user) {
      if (!allowGuest) go(guestRedirectTo ?? redirectTo);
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

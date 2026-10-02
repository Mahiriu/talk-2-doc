import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { getCurrentUser, isAuthenticated } from "../api/authService";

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
// different from a wrong-role logged-in user — e.g. PatientBooking sends a
// guest who clicked "Book Now" to /patient-register (they need an account
// first), but still sends a logged-in doctor who wandered in to /login.
export function useRoleGuard(allowedRoles, redirectTo = "/login", { allowGuest = false, guestRedirectTo } = {}) {
  const navigate = useNavigate();

  useEffect(() => {
    if (sessionStorage.getItem("account_deleted") || sessionStorage.getItem("account_suspended_reason")) {
      navigate(redirectTo);
      return;
    }
    const user = isAuthenticated() ? getCurrentUser() : null;
    if (!user) {
      if (!allowGuest) navigate(guestRedirectTo ?? redirectTo);
      return;
    }
    if (!user.is_verified) {
      navigate(redirectTo);
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      navigate(redirectTo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);
}

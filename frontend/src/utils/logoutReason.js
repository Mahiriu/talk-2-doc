// Why the app logged someone out on its own, so the log in page can say so
// instead of leaving them with a raw "Token is invalid or expired". Kept in
// sessionStorage (this tab only) and read once.
//
// The older reasons (account deleted, suspended, logged out from another
// device) still use their own sessionStorage flags — see LogIn.jsx.
const KEY = "t2d_logout_reason";

const MESSAGES = {
  expired: {
    title: "Session Expired",
    message: "Your session expired, so you were logged out to keep your account safe. Please log in again.",
  },
  inactive: {
    title: "Logged Out",
    message: "You were logged out after 60 minutes of inactivity. Please log in again.",
  },
};

export function setLogoutReason(reason) {
  try {
    sessionStorage.setItem(KEY, reason);
  } catch {
    // Storage unavailable — the log in page just shows no message.
  }
}

// { title, message } for the recorded reason (and forgets it), or null.
export function takeLogoutReason() {
  try {
    const reason = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return MESSAGES[reason] || null;
  } catch {
    return null;
  }
}

// Staff sign in on their own portal; everyone else on /login.
export function loginPathFor(user) {
  return user?.role === "staff" ? "/admin-login" : "/login";
}

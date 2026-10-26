// Why the app logged someone out on its own, so the log in page can say so
// instead of leaving them with a raw "Token is invalid or expired". Kept in
// sessionStorage (this tab only).
//
// Reading doesn't use it up: a log in page can open and be replaced right
// away (a page guard opens it in-app moments before a full-page redirect
// reloads it), and the message must still be there after that reload. It's
// cleared when the message is closed or a new session starts, and it lapses
// after REASON_TTL_MS so an old one never shows up on a later visit.
//
// The older reasons (account deleted, suspended, logged out from another
// device) still use their own sessionStorage flags — see LogIn.jsx.
const KEY = "t2d_logout_reason";
const REASON_TTL_MS = 2 * 60 * 1000;

const MESSAGES = {
  expired: {
    title: "Session Expired",
    message: "Your session expired, so you were logged out to keep your account safe. Please log in again.",
  },
  inactive: {
    title: "Logged Out",
    message: "You were logged out after 60 minutes of inactivity. Please log in again.",
  },
  elsewhere: {
    title: "Logged Out",
    message: "You were logged out in another tab or window. Please log in again.",
  },
};

function store(reason) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ reason, at: Date.now() }));
  } catch {
    // Storage unavailable — the log in page just shows no message.
  }
}

function pending() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return saved && Date.now() - saved.at < REASON_TTL_MS ? saved.reason : null;
  } catch {
    return null;
  }
}

export function setLogoutReason(reason) {
  store(reason);
}

// Same, unless a reason is already waiting (a more specific one wins).
export function setLogoutReasonIfNone(reason) {
  if (!pending()) store(reason);
}

// { title, message } for the recorded reason, or null.
export function readLogoutReason() {
  return MESSAGES[pending()] || null;
}

export function clearLogoutReason() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

// Staff sign in on their own portal; everyone else on /login.
export function loginPathFor(user) {
  return user?.role === "staff" ? "/admin-login" : "/login";
}

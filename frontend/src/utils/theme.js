// Light / dark mode (chosen from the account menu — components/ProfileMenu.jsx —
// or, for admins, the switch in components/AdminHeader.jsx).
// One place decides where the choice is kept and how it is applied.
//
// How it works: dark mode is `data-theme="dark"` on <html>. Everything that
// changes because of it lives in one stylesheet, src/dark-theme.css — no
// component has a "dark" branch of its own, except the charts, which read
// the mode through hooks/useTheme.js because chart libraries take colors as
// values, not CSS.
//
// Like the text size (utils/textSize.js), the choice is remembered per
// account on this device, in localStorage. Guests always get light.
import { getCurrentUser, isAuthenticated } from "../api/authService";

export const THEMES = ["light", "dark"];
export const DEFAULT_THEME = "light";

// Fired on this window whenever the applied mode changes.
export const THEME_CHANGED_EVENT = "t2d:theme-changed";

// How long the cross-fade between modes runs. Keep in step with
// `html.t2d-theme-switching` in dark-theme.css.
const SWITCH_MS = 450;

const storageKey = (userId) => `t2d:theme:${userId}`;

// Patients, doctors and admins each have the switch, so each can be in dark mode.
const THEMED_ROLES = ["patient", "doctor", "staff"];

function signedInRole() {
  return isAuthenticated() ? getCurrentUser()?.role ?? null : null;
}

function themedUserId() {
  if (!THEMED_ROLES.includes(signedInRole())) return null;
  return getCurrentUser()?.id ?? null;
}

const normalize = (value) => (THEMES.includes(value) ? value : DEFAULT_THEME);

// The mode on screen right now.
export function getAppliedTheme() {
  return normalize(document.documentElement.dataset.theme);
}

// The logged-in user's saved choice, or light — also for guests and admins,
// and whenever storage is unavailable.
export function getStoredTheme() {
  const userId = themedUserId();
  if (userId == null) return DEFAULT_THEME;
  try {
    return normalize(localStorage.getItem(storageKey(userId)));
  } catch {
    return DEFAULT_THEME;
  }
}

let switchTimer = null;

// `animate` cross-fades the colors; used when the user flips the switch, not
// on page load or navigation, where the right mode should simply be there.
export function applyTheme(theme, { animate = false } = {}) {
  const next = normalize(theme);
  const root = document.documentElement;
  if (getAppliedTheme() === next && (next === "dark") === root.hasAttribute("data-theme")) return;

  if (animate) {
    root.classList.add("t2d-theme-switching");
    clearTimeout(switchTimer);
    switchTimer = setTimeout(() => root.classList.remove("t2d-theme-switching"), SWITCH_MS);
  }
  if (next === "dark") root.dataset.theme = "dark";
  else delete root.dataset.theme;
  window.dispatchEvent(new Event(THEME_CHANGED_EVENT));
}

// Signing in, registering and email verification: designed light only
// (partly with inline colors dark-theme.css can't reach), and not anyone's
// own pages — a doctor still logged in on this browser who opens the admin
// login must not carry their dark mode onto it.
const LIGHT_ONLY_PATHS = ["/login", "/patient-register", "/doctor-register", "/verify-email", "/admin-login", "/staff-login"];

// The admin portal follows only an admin's own choice: anyone else who lands
// on one of these addresses (and is about to be sent away) sees it light.
const ADMIN_PREFIXES = ["/admin", "/staff"];

const cleanPath = (pathname) => (pathname || "/").replace(/\/+$/, "") || "/";

export function isLightOnlyPath(pathname) {
  return LIGHT_ONLY_PATHS.includes(cleanPath(pathname));
}

function isAdminPath(pathname) {
  const path = cleanPath(pathname);
  return ADMIN_PREFIXES.some((p) => path === p || path.startsWith(`${p}-`) || path.startsWith(`${p}/`));
}

// The mode a page should be shown in for whoever is logged in right now.
export function themeForPath(pathname) {
  if (isLightOnlyPath(pathname)) return DEFAULT_THEME;
  if (isAdminPath(pathname) && signedInRole() !== "staff") return DEFAULT_THEME;
  return getStoredTheme();
}

// Applies whatever is saved for whoever is logged in right now, following
// the page rules above. Safe to call often (page load, every navigation,
// after login/logout).
export function applyStoredTheme() {
  applyTheme(themeForPath(window.location.pathname));
}

// Saves the choice for the logged-in user and switches to it, with the fade.
export function saveTheme(theme) {
  const next = normalize(theme);
  try {
    const userId = themedUserId();
    if (userId != null) {
      if (next === DEFAULT_THEME) localStorage.removeItem(storageKey(userId));
      else localStorage.setItem(storageKey(userId), next);
    }
  } catch {
    // Storage blocked: the mode still applies for this visit.
  }
  applyTheme(next, { animate: true });
}

// The "Text size" setting (Settings › Text Size, for patients, doctors and
// admins). One place decides the sizes on offer, where the choice is kept,
// and how it is applied.
//
// How it works: the whole interface is sized in rem — text, and the padding,
// widths and gaps around it — so changing the root font size scales text
// together with the boxes it sits in. That is what lets text grow without
// spilling out of its containers. (Font sizes written in px would ignore
// this, which is why the app has none.)
//
// The choice is remembered per account on this device, in localStorage: a
// size that suits someone's phone is rarely the one they want on a desktop,
// and two people sharing a browser each keep their own. Guests always get
// the default.
import { getCurrentUser, isAuthenticated } from "../api/authService";

// `scale` is the root font size as a percentage of the browser's own setting,
// so a reader's browser-level font size still applies on top.
//
// Five stops with Default in the middle: two smaller, two larger. The steps
// up are bigger than the steps down on purpose — there is far more room to
// grow text than to shrink it before the small print stops being readable.
export const TEXT_SIZES = [
  { key: "smaller", label: "Smaller", scale: 88 },
  { key: "small", label: "Small", scale: 94 },
  { key: "default", label: "Default", scale: 100 },
  { key: "large", label: "Large", scale: 115 },
  { key: "larger", label: "Larger", scale: 130 },
];

// A choice saved under a name from the earlier scale (which ran Small to
// Largest, with Default second) maps onto its nearest stop here.
const LEGACY_KEYS = { largest: "larger" };

export const DEFAULT_TEXT_SIZE = "default";

// Fired on this window after a save, so every open page applies it at once.
export const TEXT_SIZE_CHANGED_EVENT = "t2d:text-size-changed";

const storageKey = (userId) => `t2d:text-size:${userId}`;

const currentUserId = () => (isAuthenticated() ? getCurrentUser()?.id ?? null : null);

export function getTextSize(key) {
  const current = LEGACY_KEYS[key] ?? key;
  return TEXT_SIZES.find((size) => size.key === current) ?? TEXT_SIZES.find((size) => size.key === DEFAULT_TEXT_SIZE);
}

// The logged-in user's saved choice (its key), or the default — also for
// guests, and whenever storage is unavailable or holds something unexpected.
export function getStoredTextSize() {
  const userId = currentUserId();
  if (userId == null) return DEFAULT_TEXT_SIZE;
  try {
    return getTextSize(localStorage.getItem(storageKey(userId))).key;
  } catch {
    return DEFAULT_TEXT_SIZE;
  }
}

export function applyTextSize(key) {
  const { scale } = getTextSize(key);
  // The default leaves the root untouched rather than pinning it to 100%.
  document.documentElement.style.fontSize = scale === 100 ? "" : `${scale}%`;
}

// Applies whatever is saved for whoever is logged in right now. Safe to call
// often (page load, every navigation, after login/logout).
export function applyStoredTextSize() {
  applyTextSize(getStoredTextSize());
}

// Saves the choice for the logged-in user and applies it everywhere.
// Returns false if it could not be stored (e.g. storage is blocked); the
// size is still applied for this visit.
export function saveTextSize(key) {
  const size = getTextSize(key);
  let stored = true;
  try {
    const userId = currentUserId();
    if (userId == null) stored = false;
    else if (size.key === DEFAULT_TEXT_SIZE) localStorage.removeItem(storageKey(userId));
    else localStorage.setItem(storageKey(userId), size.key);
  } catch {
    stored = false;
  }
  applyTextSize(size.key);
  window.dispatchEvent(new Event(TEXT_SIZE_CHANGED_EVENT));
  return stored;
}

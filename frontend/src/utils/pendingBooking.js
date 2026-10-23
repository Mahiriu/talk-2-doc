// Remembers which doctor a logged-out visitor clicked "Book Now" on (and the
// date/time, if they picked one in a day's times window), so that after they
// log in they continue to that doctor's booking page instead of being
// dropped on their dashboard.
//
// Kept in sessionStorage (this tab only) with a short expiry, so an
// abandoned attempt doesn't hijack an unrelated login later on.
const KEY = "t2d_pending_booking";
const MAX_AGE_MS = 30 * 60 * 1000;

export function savePendingBooking(doctor, pick = null) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ doctor, pick, savedAt: Date.now() }));
  } catch {
    // Storage unavailable/full — the user just lands on their dashboard.
  }
}

// Returns { doctor, pick } (or null) and forgets it either way.
export function takePendingBooking() {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const { doctor, pick, savedAt } = JSON.parse(raw);
    if (!doctor?.id || Date.now() - savedAt > MAX_AGE_MS) return null;
    return { doctor, pick: pick ?? null };
  } catch {
    return null;
  }
}

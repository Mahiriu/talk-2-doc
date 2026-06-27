// Persists in-progress form state to sessionStorage so navigating to a
// footer link (ToS, Privacy Policy, Cookies, Support Center) and back does
// not wipe what the user already typed. Cleared once the flow completes.
export function loadSession(key, fallback) {
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    try {
        return { ...fallback, ...JSON.parse(raw) };
    } catch {
        return fallback;
    }
}

export function saveSession(key, value) {
    sessionStorage.setItem(key, JSON.stringify(value));
}

export function clearSession(key) {
    sessionStorage.removeItem(key);
}

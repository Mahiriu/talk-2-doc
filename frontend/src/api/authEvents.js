// "The session changed in this tab" — fired whenever the stored tokens or
// user are saved or cleared, so anything showing who is signed in (the
// navbar, page guards) updates right away instead of on its next incidental
// re-render. Changes made in other tabs arrive as the browser's own
// "storage" event; useAuthSession listens for both.
//
// No imports on purpose: axios.js and authService.js both use this.
export const AUTH_CHANGED_EVENT = "t2d:auth-changed";

export function notifyAuthChanged() {
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

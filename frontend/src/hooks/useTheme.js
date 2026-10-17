import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { applyStoredTheme, getAppliedTheme, THEME_CHANGED_EVENT } from "../utils/theme";

// Keeps the interface in the logged-in user's chosen mode (see
// utils/theme.js). Mounted once, in App.
//
// Re-applied on every navigation because that is when "who is logged in" can
// change: logging in picks up that account's mode, logging out goes back to
// light, and some pages are light whoever is logged in. The `storage`
// event covers the same account switching in another tab.
export function useThemeSync() {
  const { pathname } = useLocation();

  // Before paint, so a page that must be light (utils/theme.js) never
  // shows a frame of the previous page's dark mode.
  useLayoutEffect(() => {
    applyStoredTheme();
  }, [pathname]);

  useEffect(() => {
    window.addEventListener("storage", applyStoredTheme);
    return () => window.removeEventListener("storage", applyStoredTheme);
  }, []);
}

function subscribe(onChange) {
  window.addEventListener(THEME_CHANGED_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGED_EVENT, onChange);
}

// "light" | "dark", re-rendering the component when the mode changes. For
// the few things that need the mode as a value — the switch itself, and
// charts, whose colors are passed to the chart library rather than styled.
export function useTheme() {
  return useSyncExternalStore(subscribe, getAppliedTheme, () => "light");
}

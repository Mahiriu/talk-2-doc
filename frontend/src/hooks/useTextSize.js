import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { applyStoredTextSize } from "../utils/textSize";

// Keeps the interface at the logged-in user's chosen text size (see
// utils/textSize.js). Mounted once, in App.
//
// Re-applied on every navigation because that is when "who is logged in" can
// change: logging in picks up that account's size, logging out goes back to
// the default. The `storage` event covers the same account changing its size
// in another tab.
export function useTextSize() {
  const { pathname } = useLocation();

  useEffect(() => {
    applyStoredTextSize();
  }, [pathname]);

  useEffect(() => {
    window.addEventListener("storage", applyStoredTextSize);
    return () => window.removeEventListener("storage", applyStoredTextSize);
  }, []);
}

import { useState, useEffect } from "react";
import { Link } from "react-router-dom";

const COOKIES_ACCEPTED_KEY = "talk2doc_cookies_accepted";

export default function CookiesModal({ autoHideMs = null }) {
  const [accepted, setAccepted] = useState(() => {
    try {
      return localStorage.getItem(COOKIES_ACCEPTED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [visible, setVisible] = useState(!accepted);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (accepted) return;
    const enter = setTimeout(() => setShow(true), 300);
    const hide = autoHideMs ? setTimeout(() => setShow(false), autoHideMs) : null;

    return () => {
      clearTimeout(enter);
      if (hide) clearTimeout(hide);
    };
  }, [accepted, autoHideMs]);

  const dismissHandler = () => {
    try {
      localStorage.setItem(COOKIES_ACCEPTED_KEY, "true");
    } catch (e) {
      console.error(e);
    }
    setAccepted(true);
    setShow(false);
  };

  if (accepted || !visible) return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie Consent"
      onTransitionEnd={(e) => {
        if (e.propertyName === "opacity" && !show) setVisible(false);
      }}
      // A slim bar at the very bottom (one line on wider screens) rather than
      // a tall card, so it doesn't cover the page's headings or content.
      className={`fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-2xl items-center gap-3
        rounded-xl bg-teal-600/95 px-4 py-2.5 text-white shadow-lg ring-1 ring-black/5 backdrop-blur-sm
        transition-all duration-500 ease-out
        ${show ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
    >
      <p className="min-w-0 flex-1 text-xs leading-snug sm:text-sm">
        We use cookies to give you the best experience.{" "}
        <Link
          to="/cookies-policy"
          className="font-medium underline underline-offset-2 hover:text-teal-50 transition-colors duration-300"
        >
          Cookies Policy
        </Link>
      </p>

      <button
        type="button"
        onClick={dismissHandler}
        className="shrink-0 rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-teal-700 shadow-sm hover:bg-teal-50 hover:cursor-pointer transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:text-sm"
      >
        Got it
      </button>
    </div>
  );
}

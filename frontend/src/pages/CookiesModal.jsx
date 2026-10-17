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
      className={`fixed inset-x-4 bottom-4 z-[60] mx-auto w-auto max-w-md
        sm:left-6 sm:right-auto sm:mx-0 sm:max-w-sm
        rounded-2xl bg-teal-500 p-5 text-white shadow-xl ring-1 ring-black/5
        transition-all duration-500 ease-out
        ${show ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
    >
      <p className="text-sm leading-relaxed sm:text-base">
        This website uses cookies to ensure you get the best experience on our website.{" "}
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
        className="mt-4 rounded-xl bg-white px-6 py-2.5 text-sm font-semibold text-teal-600 shadow-sm hover:bg-teal-50 hover:cursor-pointer transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        Got it
      </button>
    </div>
  );
}

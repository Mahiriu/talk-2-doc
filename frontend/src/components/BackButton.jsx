import { useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

// Back button for the sign-in pages: a white pill with teal text and icon and
// a soft teal border, like their other outline buttons (Previous / Next, Use
// camera). Returns to the previous page, or to `fallback` when this page was
// opened directly (a typed URL or a new tab), so it never leaves the site.
const TEAL = "#0E8C7D";
const TEAL_BORDER = "#A6DDD3";

export default function BackButton({ fallback = "/", className = "" }) {
  const navigate = useNavigate();
  const location = useLocation();
  // One step back per press: a quick double-click would otherwise go back
  // twice and could leave the site. Unlocked once the page has changed.
  const busy = useRef(false);
  useEffect(() => {
    busy.current = false;
  }, [location.key]);

  const goBack = () => {
    if (busy.current) return;
    busy.current = true;
    if (location.key !== "default") navigate(-1);
    else navigate(fallback);
  };

  return (
    <button
      type="button"
      onClick={goBack}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border bg-white px-4 py-1.5 text-sm font-semibold shadow-sm transition hover:bg-teal-50 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-200 ${className}`}
      style={{ color: TEAL, borderColor: TEAL_BORDER }}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      Back
    </button>
  );
}

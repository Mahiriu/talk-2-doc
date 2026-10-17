import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

// The app's Back button (same look as the one on the patients' doctor list):
// returns to the previous page, or to `fallback` when this page was opened
// directly (a typed URL or a new tab), so it never leaves the site.
export default function BackButton({ fallback = "/", className = "" }) {
  const navigate = useNavigate();
  const location = useLocation();

  const goBack = () => {
    if (location.key !== "default") navigate(-1);
    else navigate(fallback);
  };

  return (
    <button
      type="button"
      onClick={goBack}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 transition-all duration-300 hover:border-teal-400 hover:bg-teal-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${className}`}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      Back
    </button>
  );
}

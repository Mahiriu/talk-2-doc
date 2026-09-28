import { useState } from "react";
import { Star, X } from "lucide-react";
import { createReview } from "../api/patientAppointmentHandler";

const STAR_LABELS = ["Poor", "Fair", "Good", "Very Good", "Excellent"];

// Shown from the patient's Archive tab for a completed, not-yet-reviewed
// appointment. Rating is required to submit; the comment is optional.
export default function RateAppointmentModal({ open, appointmentId, doctorName, onClose, onSubmitted }) {
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState("");
  const [displayMode, setDisplayMode] = useState("anonymous");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const displayRating = hoverRating || rating;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (rating < 1) {
      setError("Please select a star rating.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const review = await createReview(appointmentId, { rating, comment: comment.trim(), display_mode: displayMode });
      onSubmitted(review);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900 sm:text-lg">Rate your consultation</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>
        <p className="mt-1 text-sm text-gray-500">How was your visit with {doctorName || "your doctor"}?</p>

        <form onSubmit={handleSubmit}>
          <div className="mt-5 flex justify-center gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                onMouseEnter={() => setHoverRating(n)}
                onMouseLeave={() => setHoverRating(0)}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                className="p-1 transition active:scale-95"
              >
                <Star size={32} fill={n <= displayRating ? "#f59e0b" : "none"} style={{ color: n <= displayRating ? "#f59e0b" : "#d1d5db" }} />
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-center text-xs font-medium" style={{ color: displayRating ? "#b45309" : "#9ca3af" }}>
            {displayRating ? STAR_LABELS[displayRating - 1] : "Tap a star to rate"}
          </p>

          <div className="mt-5">
            <label className="mb-1 block text-xs font-semibold text-gray-600">
              Comments <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Share more about your experience…"
              className="w-full resize-none rounded-lg border border-gray-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div className="mt-4">
            <label className="mb-2 block text-xs font-semibold text-gray-600">
              Post Review As
            </label>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input 
                  type="radio" 
                  name="displayMode" 
                  value="anonymous" 
                  checked={displayMode === "anonymous"} 
                  onChange={(e) => setDisplayMode(e.target.value)} 
                  className="text-teal-500 focus:ring-teal-400 h-4 w-4 border-gray-300" 
                />
                Anonymous
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input 
                  type="radio" 
                  name="displayMode" 
                  value="initials" 
                  checked={displayMode === "initials"} 
                  onChange={(e) => setDisplayMode(e.target.value)} 
                  className="text-teal-500 focus:ring-teal-400 h-4 w-4 border-gray-300" 
                />
                Initials (e.g., J. D.)
              </label>
            </div>
          </div>

          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Maybe Later
            </button>
            <button
              type="submit"
              disabled={submitting || rating < 1}
              className="rounded-lg bg-teal-500 px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Submitting…" : "Submit Review"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

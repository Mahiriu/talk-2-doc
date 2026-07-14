import { useEffect } from "react";
import { X } from "lucide-react";

// Full-size click-to-view for a license/ID image. Follows the same
// fixed-overlay shape as StatusModal.jsx but sized for images instead of
// a status message (viewport-capped, object-contain so nothing crops).
export default function ImageLightboxModal({ open, src, title, onClose }) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-full max-w-full flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute -top-3 -right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-gray-700 shadow-lg transition hover:bg-gray-100"
        >
          <X size={18} />
        </button>
        <img
          src={src}
          alt={title || "Full size preview"}
          className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain shadow-2xl sm:max-w-[80vw]"
        />
        {title && <p className="mt-3 text-sm font-medium text-white">{title}</p>}
      </div>
    </div>
  );
}

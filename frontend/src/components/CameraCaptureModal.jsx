import { useEffect, useRef, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";

const TEAL = "#0E8C7D";
const TEAL_BORDER = "#A6DDD3";

const button =
  "flex items-center gap-1.5 rounded-full border bg-white px-6 py-2 text-sm font-semibold transition hover:bg-teal-50 hover:cursor-pointer active:scale-95 disabled:opacity-60";

// Live camera preview for photographing a license card. Prefers the rear
// camera on phones; laptops use the webcam. Hands the parent a JPEG File,
// the same shape a file picker gives it.
export default function CameraCaptureModal({ open, label, onCapture, onClose }) {
  const videoRef = useRef(null);
  const [shot, setShot] = useState(null); // { file, url } while reviewing a capture
  const [error, setError] = useState("");
  const unsupported = typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia;

  // The camera only runs while the modal is open and no photo is being
  // reviewed, so the camera light goes off as soon as a shot is taken.
  useEffect(() => {
    if (!open || shot || unsupported) return undefined;
    let stream = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        setError("");
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err?.name === "NotAllowedError"
            ? "Camera access was blocked. Allow it in your browser settings, or upload a photo instead."
            : "We couldn't find a camera. Please upload a photo instead."
        );
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, shot, unsupported]);

  // Frees the reviewed photo's preview URL once it's replaced or closed.
  useEffect(() => () => {
    if (shot) URL.revokeObjectURL(shot.url);
  }, [shot]);

  if (!open) return null;

  const message = unsupported
    ? "Your browser can't open the camera here. Please upload a photo instead."
    : error;

  const capture = () => {
    const video = videoRef.current;
    if (!video?.videoWidth) return; // camera not streaming yet
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `license-${label.toLowerCase()}.jpg`, { type: "image/jpeg" });
        setShot({ file, url: URL.createObjectURL(file) });
      },
      "image/jpeg",
      0.92
    );
  };

  const close = () => {
    setShot(null);
    setError("");
    onClose();
  };

  const acceptPhoto = () => {
    onCapture(shot.file);
    close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Take a photo of the ${label.toLowerCase()} of your license`}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">License {label}</h3>
          <button
            type="button"
            onClick={close}
            aria-label="Close camera"
            className="text-gray-500 hover:cursor-pointer hover:text-gray-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-1 text-xs text-gray-400">
          Fit the card inside the frame, avoid glare, and hold steady.
        </p>

        <div className="relative mt-4 aspect-[4/3] overflow-hidden rounded-lg bg-black">
          {message ? (
            <p className="flex h-full items-center justify-center px-6 text-center text-sm text-white">
              {message}
            </p>
          ) : shot ? (
            <img src={shot.url} alt={`Captured ${label.toLowerCase()} of license`} className="h-full w-full object-contain" />
          ) : (
            <>
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
              <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-[1.586] w-[80%] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-dashed border-white/80" />
            </>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-3">
          {shot ? (
            <>
              <button type="button" onClick={() => setShot(null)} className={button} style={{ color: TEAL, borderColor: TEAL_BORDER }}>
                <RotateCcw className="h-4 w-4" /> Retake
              </button>
              <button type="button" onClick={acceptPhoto} className={button} style={{ color: TEAL, borderColor: TEAL_BORDER }}>
                <Check className="h-4 w-4" /> Use photo
              </button>
            </>
          ) : (
            <button type="button" onClick={capture} disabled={Boolean(message)} className={button} style={{ color: TEAL, borderColor: TEAL_BORDER }}>
              Capture
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

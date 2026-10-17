import { useCallback, useEffect, useRef, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";

const TEAL = "#0E8C7D";
const TEAL_BORDER = "#A6DDD3";

const button =
  "flex items-center gap-1.5 rounded-full border bg-white px-6 py-2 text-sm font-semibold transition hover:bg-teal-50 hover:cursor-pointer active:scale-95 disabled:opacity-60";

// Auto-capture tuning. Every CHECK_MS the area inside the card guide is
// shrunk to SAMPLE_WIDTH px and scored; STEADY_CHECKS good scores in a row
// (about one second) takes the photo. Starting values — tune on real devices.
const CHECK_MS = 250;
const START_DELAY_MS = 1500; // time to line the card up before checks begin
const STEADY_CHECKS = 4;
const SAMPLE_WIDTH = 320;
const MIN_BRIGHTNESS = 60;   // mean grey level, 0-255
const MIN_SHARPNESS = 120;   // variance of the Laplacian; in-focus text scores high
const MAX_MOTION = 10;       // mean grey change between checks; low = held still

const GUIDE_WIDTH = 0.8;     // the guide is 80% of the visible preview width
const CARD_RATIO = 1.586;    // ID-1 card (PRC ID) width / height
const CROP_MARGIN = 0.1;     // keep 10% around the guide in the saved photo

const HINTS = {
  waiting: "Fit the card inside the frame.",
  dark: "Too dark. Move to better light.",
  blurry: "Move closer and keep the card in focus.",
  moving: "Hold steady...",
  ready: "Hold still, capturing...",
};

// Where the on-screen guide sits in the camera frame. The preview uses
// object-cover in a 4:3 box, so a wider frame only shows its centre.
function guideRect(video, margin = 0) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const visibleW = Math.min(vw, (vh * 4) / 3);
  const w = Math.min(vw, visibleW * GUIDE_WIDTH * (1 + margin * 2));
  const h = Math.min(vh, ((visibleW * GUIDE_WIDTH) / CARD_RATIO) * (1 + margin * 2));
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}

// Brightness, sharpness and motion of the guide area, from a small greyscale copy.
function scoreFrame(video, canvas, prevGrey) {
  const r = guideRect(video);
  const w = SAMPLE_WIDTH;
  const h = Math.round(w / CARD_RATIO);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const grey = new Float32Array(w * h);
  let total = 0;
  for (let i = 0, p = 0; i < grey.length; i++, p += 4) {
    grey[i] = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
    total += grey[i];
  }

  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }

  let motion = Infinity;
  if (prevGrey) {
    let diff = 0;
    for (let i = 0; i < grey.length; i++) diff += Math.abs(grey[i] - prevGrey[i]);
    motion = diff / grey.length;
  }

  return {
    grey,
    brightness: total / grey.length,
    sharpness: sumSq / n - (sum / n) ** 2,
    motion,
  };
}

// Live camera preview for photographing a license card. Prefers the rear
// camera on phones; laptops use the webcam. Takes the photo automatically
// once the card is clear and steady (with a manual fallback), then lets the
// doctor keep or retake it. Hands the parent a JPEG File, the same shape a
// file picker gives it.
export default function CameraCaptureModal({ open, label, onCapture, onClose }) {
  const videoRef = useRef(null);
  const [shot, setShot] = useState(null); // { file, url } while reviewing a capture
  const [error, setError] = useState("");
  const [hint, setHint] = useState("waiting");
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

  // Saves the guide area (plus a margin) at full camera resolution.
  const takePhoto = useCallback(() => {
    const video = videoRef.current;
    if (!video?.videoWidth) return; // camera not streaming yet
    const r = guideRect(video, CROP_MARGIN);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(r.w);
    canvas.height = Math.round(r.h);
    canvas.getContext("2d").drawImage(video, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `license-${label.toLowerCase()}.jpg`, { type: "image/jpeg" });
        setShot({ file, url: URL.createObjectURL(file) });
      },
      "image/jpeg",
      0.92
    );
  }, [label]);

  // Auto-capture: scores the guide area a few times a second and takes the
  // photo after STEADY_CHECKS good frames in a row.
  useEffect(() => {
    if (!open || shot || unsupported || error) return undefined;
    const canvas = document.createElement("canvas");
    const startAt = Date.now() + START_DELAY_MS;
    let prevGrey = null;
    let steady = 0;

    const timer = setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || Date.now() < startAt) return;
      const s = scoreFrame(video, canvas, prevGrey);
      prevGrey = s.grey;

      let next = "ready";
      if (s.brightness < MIN_BRIGHTNESS) next = "dark";
      else if (s.sharpness < MIN_SHARPNESS) next = "blurry";
      else if (s.motion > MAX_MOTION) next = "moving";

      steady = next === "ready" ? steady + 1 : 0;
      setHint(next);
      if (steady >= STEADY_CHECKS) {
        clearInterval(timer);
        takePhoto();
      }
    }, CHECK_MS);

    return () => clearInterval(timer);
  }, [open, shot, unsupported, error, takePhoto]);

  if (!open) return null;

  const message = unsupported
    ? "Your browser can't open the camera here. Please upload a photo instead."
    : error;

  const retake = () => {
    setHint("waiting");
    setShot(null);
  };

  const close = () => {
    setShot(null);
    setError("");
    setHint("waiting");
    onClose();
  };

  const keepPhoto = () => {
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
          <h3 className="text-base font-bold text-gray-900">
            {shot ? "Keep this photo?" : `License ${label}`}
          </h3>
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
          {shot
            ? "Check that all the text on the card is clear and readable."
            : "Hold the card inside the frame. The photo is taken automatically when it's clear and steady."}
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
              <div
                className="pointer-events-none absolute left-1/2 top-1/2 aspect-[1.586] w-[80%] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-dashed transition-colors"
                style={{ borderColor: hint === "ready" ? TEAL : "rgba(255,255,255,0.8)" }}
              />
              <p
                className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/60 px-3 py-1 text-xs text-white"
                aria-live="polite"
              >
                {HINTS[hint]}
              </p>
            </>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-3">
          {shot ? (
            <>
              <button type="button" onClick={retake} className={button} style={{ color: TEAL, borderColor: TEAL_BORDER }}>
                <RotateCcw className="h-4 w-4" /> Retake
              </button>
              <button type="button" onClick={keepPhoto} className={button} style={{ color: TEAL, borderColor: TEAL_BORDER }}>
                <Check className="h-4 w-4" /> Keep photo
              </button>
            </>
          ) : (
            <button type="button" onClick={takePhoto} disabled={Boolean(message)} className={button} style={{ color: TEAL, borderColor: TEAL_BORDER }}>
              Capture now
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";

export function useFilePreview(file) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file || !file.type?.startsWith("image/")) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview;
}

// Loads an image's natural pixel dimensions from an object URL, so the
// cropper can compute a "cover" scale before anything is drawn.
function useImageNaturalSize(src) {
  const [size, setSize] = useState(null);
  useEffect(() => {
    if (!src) {
      setSize(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (active) setSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src]);
  return size;
}

const CROP_STAGE = 260; // on-screen circular frame size, in px
const CROP_OUTPUT = 480; // exported square image size, in px

// A small, dependency-free pan/zoom cropper: drag to reposition, slider to
// zoom, then rasterize the visible circle into a square canvas (the app
// already renders avatars as circles via CSS, so a square crop is enough).
export default function PhotoCropModal({ file, onCancel, onConfirm, accentColor = "#16a34a", borderColor = "#eef0f2" }) {
  const objectUrl = useFilePreview(file);
  const naturalSize = useImageNaturalSize(objectUrl);
  const [zoomFactor, setZoomFactor] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const baseScale = naturalSize ? Math.max(CROP_STAGE / naturalSize.w, CROP_STAGE / naturalSize.h) : 1;
  const scale = baseScale * zoomFactor;
  const dispW = naturalSize ? naturalSize.w * scale : CROP_STAGE;
  const dispH = naturalSize ? naturalSize.h * scale : CROP_STAGE;
  const maxOffsetX = Math.max(0, (dispW - CROP_STAGE) / 2);
  const maxOffsetY = Math.max(0, (dispH - CROP_STAGE) / 2);
  const clamp = (val, max) => Math.min(max, Math.max(-max, val));

  useEffect(() => {
    setOffset((o) => ({ x: clamp(o.x, maxOffsetX), y: clamp(o.y, maxOffsetY) }));
    // Bounds only need re-clamping when zoom or the loaded image changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomFactor, naturalSize]);

  const handlePointerDown = (e) => {
    setDragging(true);
    dragRef.current = { startX: e.clientX, startY: e.clientY, startOffset: offset };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handlePointerMove = (e) => {
    if (!dragging || !dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset({
      x: clamp(dragRef.current.startOffset.x + dx, maxOffsetX),
      y: clamp(dragRef.current.startOffset.y + dy, maxOffsetY),
    });
  };
  const stopDragging = () => {
    setDragging(false);
    dragRef.current = null;
  };

  const handleConfirm = () => {
    if (!naturalSize) return;
    const left = (CROP_STAGE - dispW) / 2 + offset.x;
    const top = (CROP_STAGE - dispH) / 2 + offset.y;
    const sSize = Math.min(CROP_STAGE / scale, naturalSize.w, naturalSize.h);
    const sx = Math.max(0, Math.min(naturalSize.w - sSize, -left / scale));
    const sy = Math.max(0, Math.min(naturalSize.h - sSize, -top / scale));

    const canvas = document.createElement("canvas");
    canvas.width = CROP_OUTPUT;
    canvas.height = CROP_OUTPUT;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, CROP_OUTPUT, CROP_OUTPUT);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const baseName = file.name.replace(/\.[^.]+$/, "") || "profile-photo";
          onConfirm(new File([blob], `${baseName}.jpg`, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.92
      );
    };
    img.src = objectUrl;
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <h3 className="mb-4 text-center text-sm font-bold" style={{ color: "#1f2731" }}>
          Adjust Photo
        </h3>

        <div
          className="relative mx-auto touch-none select-none overflow-hidden rounded-full bg-slate-100"
          style={{ width: CROP_STAGE, height: CROP_STAGE, cursor: dragging ? "grabbing" : "grab" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
          onPointerLeave={stopDragging}
        >
          {objectUrl && naturalSize && (
            <img
              src={objectUrl}
              alt="Crop preview"
              draggable={false}
              className="absolute max-w-none select-none"
              style={{
                width: dispW,
                height: dispH,
                left: (CROP_STAGE - dispW) / 2 + offset.x,
                top: (CROP_STAGE - dispH) / 2 + offset.y,
              }}
            />
          )}
          <div
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ boxShadow: `inset 0 0 0 2px ${borderColor}` }}
          />
        </div>

        <div className="mt-5 flex items-center gap-3">
          <span className="text-xs" style={{ color: "#5c6166" }}>
            Zoom
          </span>
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoomFactor}
            onChange={(e) => setZoomFactor(Number(e.target.value))}
            className="flex-1"
            style={{ accentColor }}
          />
        </div>
        <p className="mt-1 text-center text-[0.6875rem]" style={{ color: "#5c6166" }}>
          Drag the photo to reposition it, and use the slider to zoom.
        </p>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
            style={{ borderColor }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!naturalSize}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            style={{ background: accentColor }}
          >
            Use Photo
          </button>
        </div>
      </div>
    </div>
  );
}

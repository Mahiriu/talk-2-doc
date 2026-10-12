import { useLayoutEffect, useRef, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";

// @react-oauth/google's `width` prop is a fixed pixel value, not responsive —
// passing a hardcoded number risks overflowing narrow screens. This measures
// its own container instead, so the button always fits.
//
// Two things matter for that to actually hold on first paint (not just after
// a resize): the initial guess (320) is wider than many phones' card content,
// and the underlying Google Identity iframe only sizes itself once at
// creation — it doesn't react to `width` prop changes on an already-mounted
// button. So a plain resize listener would recompute `width` correctly but
// the rendered iframe would stay locked at whichever width it got initially,
// overflowing the rounded container and getting flat-clipped by
// overflow-hidden instead of showing its rounded corner. Fixed by: measuring
// synchronously before paint (useLayoutEffect) so there's no wrong-size
// frame to flash, holding off rendering GoogleLogin at all until a real
// measurement exists, and keying it on `width` so a later resize forces a
// full remount (and a fresh iframe at the new width) instead of being
// silently ignored.
//
// The wrapper must not clip the button. Google draws the pill's border right
// at the edge of its frame, so a wrapper with overflow-hidden and rounded
// corners of its own shaved that border off (it looked cut at the top,
// bottom and corners). So: no rounding and no vertical clipping here, a few
// pixels of room above and below, and the button is asked for 4px less than
// the space available so its side borders never sit on the wrapper's edge.
// Only sideways overflow is still clipped, as the guard described above.
export default function GoogleAuthButton({ onSuccess, onError, text = "continue_with" }) {
  const containerRef = useRef(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      if (containerRef.current) {
        setWidth(Math.floor(containerRef.current.offsetWidth));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="flex w-full justify-center py-1 [overflow-x:clip]">
      {width > 0 && (
        <GoogleLogin
          key={width}
          onSuccess={onSuccess}
          onError={onError}
          shape="pill"
          theme="outline"
          text={text}
          width={String(Math.min(width - 4, 400))}
        />
      )}
    </div>
  );
}

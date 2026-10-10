import { useEffect, useRef } from "react";

// Closes a dropdown when the user presses anywhere outside it, or hits Esc.
//
//   ref       - the element that counts as "inside" (the dropdown together
//               with the button that opens it)
//   onOutside - called on an outside press or Esc
//   active    - pass the dropdown's open state, so nothing is listening
//               while it is closed
//
// It listens for `pointerdown`, not `mousedown`: pointer events fire for a
// mouse, a finger and a pen alike. `mousedown` alone is not enough on phones
// and tablets — iOS Safari sends no mouse events at all for a tap on plain
// page content, so a dropdown would stay open until something clickable was
// tapped.
export function useClickOutside(ref, onOutside, active = true) {
  // Always the latest callback, without re-subscribing on every render.
  const callback = useRef(onOutside);
  useEffect(() => {
    callback.current = onOutside;
  });

  useEffect(() => {
    if (!active) return;
    const handlePointerDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) callback.current(e);
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") callback.current(e);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [ref, active]);
}

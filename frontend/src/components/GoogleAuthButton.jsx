import { useEffect, useRef, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";

// @react-oauth/google's `width` prop is a fixed pixel value, not responsive —
// passing a hardcoded number risks overflowing narrow screens. This measures
// its own container instead, so the button always fits.
export default function GoogleAuthButton({ onSuccess, onError, text = "continue_with" }) {
  const containerRef = useRef(null);
  const [width, setWidth] = useState(320);

  useEffect(() => {
    const measure = () => {
      if (containerRef.current) {
        setWidth(Math.floor(containerRef.current.offsetWidth));
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return (
    <div ref={containerRef} className="w-full overflow-hidden rounded-full">
      <GoogleLogin onSuccess={onSuccess} onError={onError} shape="pill" theme="outline" text={text} width={String(width)} />
    </div>
  );
}

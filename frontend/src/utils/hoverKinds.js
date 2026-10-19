// Hover looks for buttons, decided from how each one is actually drawn.
// Buttons across the app set their colors in many ways (Tailwind classes,
// inline styles, shared constants), so instead of listing them, this tags a
// control with data-hover-kind when the pointer or keyboard focus reaches it,
// and index.css styles each kind on hover / focus-visible:
//   blue    a solid blue button with white text -> white, blue outline and text, blue pulse
//   green   a solid green/teal button with white text -> white, green outline, teal text, teal pulse
//   danger  a cancel / reschedule / refund button, or a solid red one -> white, red outline and text, red pulse
// Anything else keeps the app-wide pulse from index.css.

const CLICKABLE = 'button, a[href], [role="button"], input[type="submit"], input[type="button"]';
const DANGER_WORDS = /\b(cancel|cancellation|reschedule|refund)\b/i;

const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
const ctx = canvas ? ((canvas.width = canvas.height = 1), canvas.getContext("2d", { willReadFrequently: true })) : null;

// Any CSS color (rgb, oklch, ...) -> [r, g, b, a] via a 1x1 canvas.
function toRgba(color) {
  if (!ctx || !color || color === "transparent") return [0, 0, 0, 0];
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "#000";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3] / 255];
}

function toHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function skip(el) {
  return (
    el.classList.contains("t2d-pulse-btn") || // styles its own hover
    el.matches(':disabled, [aria-disabled="true"], [role="tab"], [role="switch"], [role="menuitem"], [role="menuitemcheckbox"], [role="option"]') ||
    Boolean(el.closest("header nav, [data-sidebar]")) // the navbar / admin header icons, the sidebar
  );
}

function isDanger(el, text) {
  if (!DANGER_WORDS.test(text)) return false;
  if (/^accept\b/i.test(text)) return false; // accepting a reschedule is the positive action
  if (el.hasAttribute("aria-expanded")) return false; // an FAQ question, a dropdown toggle
  // A plain "Cancel" that only closes a window or form isn't a cancellation.
  if (/^(cancel|never mind)$/i.test(text) && el.closest('[role="dialog"], .fixed.inset-0, form')) return false;
  return true;
}

function classify(el) {
  const text = (el.innerText || el.getAttribute("aria-label") || el.value || "").trim().replace(/\s+/g, " ");
  if (isDanger(el, text)) return "danger";
  const cs = getComputedStyle(el);
  const bg = toRgba(cs.backgroundColor);
  if (bg[3] < 0.9) return null;
  const [h, s, l] = toHsl(bg);
  const textLight = toHsl(toRgba(cs.color))[2] > 0.85;
  if (s < 0.35 || l < 0.2 || l > 0.75 || !textLight) return null;
  if (h >= 190 && h <= 250) return "blue";
  if (h >= 120 && h < 190) return "green";
  if (h < 20 || h > 340) return "danger";
  return null;
}

function tag(e) {
  const el = e.target instanceof Element ? e.target.closest(CLICKABLE) : null;
  if (!el || skip(el)) return;
  // Measure the control as it looks without our hover rules, then tag it.
  // All synchronous, so nothing flickers.
  delete el.dataset.hoverKind;
  const kind = classify(el);
  if (kind) el.dataset.hoverKind = kind;
}

let installed = false;

export function installHoverKinds() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("pointerover", tag, true);
  document.addEventListener("focusin", tag, true);
}

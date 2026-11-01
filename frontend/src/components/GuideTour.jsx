import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2, X } from "lucide-react";
import { GuideStepContent } from "./GuideTopics";

const Colors = {
  textDark: "#1f2731",
  textMute: "#5c6166",
  tealTint: "#ccfbf1",
  tealDeep: "#0f766e",
  backdrop: "rgba(15, 23, 42, 0.62)",
};

const HIGHLIGHT_PAD = 8; // breathing room around the element being pointed at
const CARD_GAP = 14; // space between that element and the explanation card
const VIEWPORT_MARGIN = 12; // keep the card this far from the screen edges
const NAVBAR_HEIGHT = 72; // sticky <Navbar> a scrolled-to element must clear
const TICK_MS = 150; // how often the element is re-located and re-measured
// A step's first target is its real subject; the rest are stand-ins for when
// that isn't on the page. Give the real one this long to render (the page may
// still be fetching) before settling for a stand-in...
const FALLBACK_AFTER_MS = 1200;
// ...and this long before concluding there is nothing to point at at all.
const MISSING_AFTER_MS = 2500;
// After finding the element, keep re-positioning it for this long: content
// loading in above it can still push it out of place.
const SETTLE_MS = 1500;
// A card squeezed below this height (scrolling inside itself) stops being readable.
const MIN_CARD_HEIGHT = 220;
// Stand-in for the card's height on the very first scroll, before it has been measured.
const ASSUMED_CARD_HEIGHT = 420;

const UNANCHORED = { rect: null, isPrimary: false };

const isShown = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

// First on-screen element for the step's target names. The same data-guide
// name can exist twice (a desktop and a mobile variant of one control), which
// is why this takes the first *shown* match rather than the first match.
function findTarget(names, allowFallback) {
  const candidates = allowFallback ? names : names.slice(0, 1);
  for (let i = 0; i < candidates.length; i++) {
    const el = [...document.querySelectorAll(`[data-guide="${candidates[i]}"]`)].find(isShown);
    if (el) return { el, isPrimary: i === 0 };
  }
  return null;
}

// Things in the page header or the sidebar (the User Guide button, the
// menu). The patient/doctor navbar is sticky and the sidebar is fixed, so
// they're always on screen already; the admin header (phones) isn't, so
// there the page scrolls back to the top instead.
const inNavbar = (el) => Boolean(el.closest("header, [data-sidebar]"));
const inStickyHeader = (el) => {
  const position = getComputedStyle(el.closest("header, [data-sidebar]")).position;
  return position === "sticky" || position === "fixed";
};

// Where the top of the element should sit so the card fits underneath it:
// about a fifth of the way down the screen when there is room to spare,
// higher (up to just under the navbar) for a taller card or element.
function desiredTopFor(r, cardHeight) {
  const vh = window.innerHeight;
  const highest = NAVBAR_HEIGHT + HIGHLIGHT_PAD;
  const lowestWithRoomBelow = vh - VIEWPORT_MARGIN - cardHeight - CARD_GAP - HIGHLIGHT_PAD - r.height;
  return Math.max(highest, Math.min(vh * 0.2, lowestWithRoomBelow));
}

function isWellPlaced(el, cardHeight) {
  if (inNavbar(el)) return inStickyHeader(el) || window.scrollY <= 0;
  const r = el.getBoundingClientRect();
  return Math.abs(r.top - desiredTopFor(r, cardHeight)) <= 2;
}

function bringIntoView(el, cardHeight) {
  if (inNavbar(el)) {
    if (!inStickyHeader(el)) window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  const r = el.getBoundingClientRect();
  // "instant": index.css sets scroll-behavior: smooth, and the highlight would
  // otherwise trail a slow scroll.
  window.scrollBy({ top: r.top - desiredTopFor(r, cardHeight), behavior: "instant" });
}

const sameRect = (a, b) =>
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.left - b.left) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

// Where the card goes: below the element if it fits, else above, else beside
// it. `card.height` is the card's natural height (all of its content).
function placeCard(rect, card, viewport) {
  // CSS caps the card at the screen height, so that's the most it can occupy.
  const shownHeight = Math.min(card.height, viewport.height - VIEWPORT_MARGIN * 2);
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - card.width - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - shownHeight - VIEWPORT_MARGIN);
  const clampX = (x) => Math.min(Math.max(x, VIEWPORT_MARGIN), maxLeft);
  const clampY = (y) => Math.min(Math.max(y, VIEWPORT_MARGIN), maxTop);

  if (!rect) {
    return { top: clampY((viewport.height - shownHeight) / 2), left: clampX((viewport.width - card.width) / 2) };
  }

  const box = {
    top: rect.top - HIGHLIGHT_PAD,
    bottom: rect.top + rect.height + HIGHLIGHT_PAD,
    left: rect.left - HIGHLIGHT_PAD,
    right: rect.left + rect.width + HIGHLIGHT_PAD,
  };
  const centeredLeft = clampX(rect.left + rect.width / 2 - card.width / 2);
  const roomBelow = viewport.height - box.bottom - CARD_GAP - VIEWPORT_MARGIN;
  const roomAbove = box.top - CARD_GAP - VIEWPORT_MARGIN;
  if (roomBelow >= card.height) return { top: box.bottom + CARD_GAP, left: centeredLeft };
  if (roomAbove >= card.height) return { top: box.top - CARD_GAP - card.height, left: centeredLeft };

  const roomRight = viewport.width - box.right - CARD_GAP - VIEWPORT_MARGIN;
  const roomLeft = box.left - CARD_GAP - VIEWPORT_MARGIN;
  if (roomRight >= card.width) return { top: clampY(rect.top), left: box.right + CARD_GAP };
  if (roomLeft >= card.width) return { top: clampY(rect.top), left: box.left - CARD_GAP - card.width };

  // It doesn't fit whole on any side. The element is the point of the step,
  // so don't cover it: take the roomier of below/above and let the card
  // scroll inside itself.
  if (Math.max(roomBelow, roomAbove) >= MIN_CARD_HEIGHT) {
    return roomBelow >= roomAbove
      ? { top: box.bottom + CARD_GAP, left: centeredLeft, maxHeight: roomBelow }
      : { top: VIEWPORT_MARGIN, left: centeredLeft, maxHeight: roomAbove };
  }
  // Not even that much room: the element fills the screen (a long form, say),
  // so the card has to sit over part of it — the bottom part, which keeps the
  // element's heading visible at the top.
  return { top: maxTop, left: centeredLeft };
}

const readViewport = () => ({
  // clientWidth, not innerWidth, so the card never sits under the scrollbar.
  width: document.documentElement.clientWidth,
  height: window.innerHeight,
});

// One stop of the tour. Mounted fresh per step (keyed by index in GuideTour
// below), so all of its state starts clean with no resetting to do.
function TourStep({ step, index, total, onNext, onBack, onExit, onLeftPage }) {
  const navigate = useNavigate();
  const location = useLocation();
  const here = location.pathname + location.search;
  const names = Array.isArray(step.target) ? step.target : step.target ? [step.target] : [];
  const isLast = index === total - 1;

  // null while still looking for the element; { rect, isPrimary } once the
  // card is anchored to it; UNANCHORED when there is nothing to point at.
  const [anchor, setAnchor] = useState(names.length ? null : UNANCHORED);
  const [cardSize, setCardSize] = useState(null);
  const [viewport, setViewport] = useState(readViewport);
  const cardRef = useRef(null);
  const contentRef = useRef(null);
  const nextButtonRef = useRef(null);
  const arrivedRef = useRef(false);
  // The card's natural height, for the scroll logic in the effect below
  // (which can't read it from state without restarting itself).
  const cardHeightRef = useRef(ASSUMED_CARD_HEIGHT);

  // Open this step's page, then keep track of where its element is: it may
  // not exist yet (data still loading), and it moves as the page scrolls,
  // resizes, or finishes loading around it.
  useEffect(() => {
    const current = window.location.pathname + window.location.search;
    if (step.route && current !== step.route) navigate(step.route);
    if (!names.length) return;

    const startedAt = performance.now();
    let trackedEl = null;
    let foundAt = 0;
    let frame = 0;

    const locate = () => {
      const now = performance.now();
      const elapsed = now - startedAt;
      const found = findTarget(names, elapsed >= FALLBACK_AFTER_MS);
      if (!found) {
        trackedEl = null;
        if (elapsed >= MISSING_AFTER_MS) setAnchor((prev) => (prev === UNANCHORED ? prev : UNANCHORED));
        return;
      }
      if (found.el !== trackedEl) {
        trackedEl = found.el;
        foundAt = now;
      }
      // Scroll it to where the card fits beside it — on arrival, and again
      // for a short while after in case the page is still shifting. After
      // that the user is free to scroll; the highlight simply follows.
      if (now - foundAt < SETTLE_MS && !isWellPlaced(found.el, cardHeightRef.current)) {
        bringIntoView(found.el, cardHeightRef.current);
      }
      const r = found.el.getBoundingClientRect();
      setAnchor((prev) =>
        prev?.rect && prev.isPrimary === found.isPrimary && sameRect(prev.rect, r)
          ? prev
          : { rect: { top: r.top, left: r.left, width: r.width, height: r.height }, isPrimary: found.isPrimary }
      );
    };
    const locateNextFrame = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(locate);
    };

    locateNextFrame();
    const id = setInterval(locate, TICK_MS);
    // Capture phase so scrolling inside any nested scroll area counts too.
    window.addEventListener("scroll", locateNextFrame, true);
    window.addEventListener("resize", locateNextFrame);
    return () => {
      clearInterval(id);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", locateNextFrame, true);
      window.removeEventListener("resize", locateNextFrame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tour blocks clicks on the page, but not the browser's own Back
  // button. If the user leaves this step's page that way, end the tour
  // rather than keep describing a page they're no longer on.
  useEffect(() => {
    if (!step.route) return;
    if (here === step.route) arrivedRef.current = true;
    else if (arrivedRef.current) onLeftPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);

  // Measures the content wrapper rather than the card itself: the card may be
  // height-limited (see placeCard), and deciding that from its own limited
  // height would loop.
  useEffect(() => {
    const card = cardRef.current;
    const content = contentRef.current;
    if (!card || !content) return;
    const measure = () => {
      cardHeightRef.current = content.offsetHeight;
      setCardSize({ width: card.offsetWidth, height: content.offsetHeight });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    const handleResize = () => setViewport(readViewport());
    window.addEventListener("resize", handleResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  useEffect(() => {
    nextButtonRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onExit();
      } else if (e.key === "ArrowRight") {
        onNext();
      } else if (e.key === "ArrowLeft" && index > 0) {
        onBack();
      } else if (e.key === "Tab") {
        // Keep keyboard focus inside the card; the page behind is inert.
        const buttons = cardRef.current?.querySelectorAll("button");
        if (!buttons?.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const active = document.activeElement;
        if (!cardRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  });

  const rect = anchor?.rect ?? null;
  const cardPosition = anchor && cardSize ? placeCard(rect, cardSize, viewport) : null;
  // The step's stand-in explanation, for when its real subject isn't on the
  // page (whether the card ended up on a stand-in element or on nothing).
  const showMissing = Boolean(step.missing && anchor && !anchor.isPrimary);
  // Nothing to act on yet (an empty list): instructions for it would describe
  // a screen the user isn't looking at, so the step says what's there instead.
  const showEmpty = Boolean(step.emptyBody && anchor && !anchor.isPrimary);
  const Icon = step.Icon;

  // Kept on screen so the ring stays visible when the element touches an edge.
  const highlight = rect && {
    top: Math.max(4, rect.top - HIGHLIGHT_PAD),
    left: Math.max(4, rect.left - HIGHLIGHT_PAD),
    right: Math.min(viewport.width - 4, rect.left + rect.width + HIGHLIGHT_PAD),
    bottom: Math.min(viewport.height - 4, rect.top + rect.height + HIGHLIGHT_PAD),
  };
  const highlightStyle = highlight && {
    top: highlight.top,
    left: highlight.left,
    width: Math.max(0, highlight.right - highlight.left),
    height: Math.max(0, highlight.bottom - highlight.top),
  };

  return (
    <div className="fixed inset-0 z-[1000]">
      {/* Swallows clicks so the page can't be changed mid-tour. With an
          element highlighted, the dimming comes from the highlight's own
          shadow instead (that's what leaves the element itself undimmed). */}
      <div className="absolute inset-0" style={{ background: rect ? "transparent" : Colors.backdrop }} />

      {highlightStyle && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed rounded-xl"
            style={{ ...highlightStyle, boxShadow: `0 0 0 200vmax ${Colors.backdrop}` }}
          />
          <div aria-hidden="true" className="t2d-guide-ring pointer-events-none fixed rounded-xl" style={highlightStyle} />
        </>
      )}

      {!anchor && (
        <div className="t2d-guide-searching absolute inset-0 flex items-center justify-center">
          <Loader2 size={28} className="animate-spin text-white" aria-label="Opening the next step" />
        </div>
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-guide-step-title"
        className="fixed w-[26rem] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl bg-white shadow-2xl"
        style={{
          top: cardPosition?.top ?? 0,
          left: cardPosition?.left ?? 0,
          maxHeight: cardPosition?.maxHeight,
          // Invisible (but already focusable, for keyboard users) until its
          // position is known, so it never flashes in the corner first.
          opacity: cardPosition ? 1 : 0,
          pointerEvents: cardPosition ? "auto" : "none",
          transition: "opacity 0.18s ease-out",
        }}
      >
        <div ref={contentRef} className="p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ background: Colors.tealTint, color: Colors.tealDeep }}
              >
                <Icon size={18} />
              </span>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
                Step {index + 1} of {total}
              </p>
            </div>
            <button
              type="button"
              onClick={onExit}
              aria-label="Close the guide"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100"
              style={{ color: Colors.textMute }}
            >
              <X size={18} />
            </button>
          </div>

          <h2 id="t2d-guide-step-title" className="mt-3 text-base font-bold" style={{ color: Colors.textDark }}>
            {step.title}
          </h2>
          <div className="mt-1.5">
            <GuideStepContent step={showEmpty ? { body: step.emptyBody } : step} />
          </div>
          {showMissing && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
              {step.missing}
            </p>
          )}

          <div className="mt-4 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-full rounded-full bg-teal-500" style={{ width: `${((index + 1) / total) * 100}%` }} />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {isLast ? (
              <span />
            ) : (
              <button
                type="button"
                onClick={onExit}
                className="text-xs font-semibold underline-offset-2 hover:underline"
                style={{ color: Colors.textMute }}
              >
                Skip tour
              </button>
            )}
            <div className="flex items-center gap-2">
              {index > 0 && (
                <button
                  type="button"
                  onClick={onBack}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-semibold hover:bg-slate-50"
                  style={{ color: Colors.textDark }}
                >
                  Back
                </button>
              )}
              <button
                ref={nextButtonRef}
                type="button"
                onClick={onNext}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              >
                {isLast ? "Finish" : "Next"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// The guided tour: walks through `steps` one at a time, opening each step's
// page, dimming everything except the element it is about, and explaining it
// in a card placed next to that element. Rendered at the app root (see
// UserGuideProvider) so it survives the page changes it triggers itself.
//   onNext / onBack - move between steps (onNext on the last step = finish)
//   onExit          - user closed or skipped the tour
//   onLeftPage      - user navigated away with the browser's Back button
export default function GuideTour({ steps, index, onNext, onBack, onExit, onLeftPage }) {
  // Extra scroll room for as long as the tour runs. Without it, an element
  // near the bottom of a short page can't be scrolled up far enough to leave
  // space for the card underneath it. It sits below the page, under the
  // tour's dimming, so nobody sees it.
  useEffect(() => {
    const spacer = document.createElement("div");
    spacer.setAttribute("aria-hidden", "true");
    spacer.style.height = "100vh";
    document.body.appendChild(spacer);
    return () => spacer.remove();
  }, []);

  const step = steps[index];
  if (!step) return null;
  return createPortal(
    <TourStep
      key={index}
      step={step}
      index={index}
      total={steps.length}
      onNext={onNext}
      onBack={onBack}
      onExit={onExit}
      onLeftPage={onLeftPage}
    />,
    document.body
  );
}

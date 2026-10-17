import { useEffect, useRef, useState } from "react";
import { Calendar, X } from "lucide-react";

const Colors = {
  teal: "#14b8a6",
  tealTint: "#f0fdfa",
  textDark: "#1f2731",
  textMute: "#5c6166",
  cardBorder: "#eef0f2",
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function daysInMonth(year, month) {
  // month is 1-indexed here
  return new Date(year, month, 0).getDate();
}

function parseISO(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return null;
  return { year: y, month: m, day: d };
}

function toISO(year, month, day) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatLong(year, month, day) {
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

function formatShort(year, month, day) {
  return `${MONTHS[month - 1].slice(0, 3)} ${day}, ${year}`;
}

// One scrollable "wheel" column (day, month, or year). Real scroll/flick is
// the primary interaction (native CSS scroll-snap settles it visually), and
// a tap on a row is just a shortcut that scrolls to it — either way, the
// row nearest the center band once scrolling has actually stopped is the
// single source of truth for the selected value (see handleScroll below).
// A previous version selected straight from onClick, which meant a user
// who scrolled/flicked a column without precisely tapping a row never
// updated the value at all — it looked "stuck" because nothing had
// actually been picked yet, no matter where the wheel visually settled.
function WheelColumn({ options, value, onSelect, formatOption, align = "center" }) {
  const containerRef = useRef(null);
  // Keyed by the option's own value (not array index) — day/month/year
  // values are a small fixed domain (1-31, 1-12, a bounded year range), so
  // entries can just persist across renders instead of being rebuilt every
  // render (which would mean mutating a ref during render, not allowed).
  // When a row unmounts (e.g. day 31 disappearing because the month
  // changed to February), React calls this same ref callback with `null`
  // on the way out, so stale entries clean themselves up on their own.
  const itemRefs = useRef({});
  const settleTimeoutRef = useRef(null);

  useEffect(() => {
    // Keeps the wheel's scroll position matched to `value` — on mount
    // (this column remounts every time the picker opens, since
    // `open && (...)` unmounts it on close), whenever a value that arrived
    // asynchronously after mount corrects it, and whenever another column
    // changing forces this one to clamp (e.g. picking February moves day
    // 31 back to 28). Never fires from the user's own scrolling — that
    // flows the other way, through handleScroll below — so there's no
    // fight between the two; this is a no-op once already centered there.
    itemRefs.current[value]?.scrollIntoView({ block: "center", behavior: "auto" });
  }, [value, options]);

  useEffect(() => {
    return () => clearTimeout(settleTimeoutRef.current);
  }, []);

  // Fires on every scroll event, including the ones a CSS scroll-snap
  // settle animation generates on its own after a flick — so resetting a
  // timer on each one and only acting once they stop coming in correctly
  // waits out that animation instead of reading a mid-flight position.
  const handleScroll = () => {
    clearTimeout(settleTimeoutRef.current);
    settleTimeoutRef.current = setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;
      const containerRect = container.getBoundingClientRect();
      const centerY = containerRect.top + containerRect.height / 2;

      let nearestOption;
      let nearestDistance = Infinity;
      options.forEach((opt) => {
        const el = itemRefs.current[opt];
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const distance = Math.abs(rect.top + rect.height / 2 - centerY);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestOption = opt;
        }
      });

      if (nearestOption !== undefined && nearestOption !== value) {
        onSelect(nearestOption);
      }
    }, 150);
  };

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="t2d-hide-scrollbar h-48 flex-1 overflow-y-auto py-[76px]"
      style={{ scrollSnapType: "y mandatory" }}
    >
      {options.map((opt) => {
        const selected = opt === value;
        return (
          <button
            key={opt}
            ref={(el) => {
              itemRefs.current[opt] = el;
            }}
            type="button"
            onClick={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
            className={`block w-full py-2 text-sm transition-colors ${align === "left" ? "text-left pl-3" : align === "right" ? "text-right pr-3" : "text-center"}`}
            style={{
              scrollSnapAlign: "center",
              ...(selected ? { color: Colors.textDark, fontWeight: 700 } : { color: Colors.textMute }),
            }}
          >
            {formatOption(opt)}
          </button>
        );
      })}
    </div>
  );
}

// Reusable date picker used across every form in the app that captures a
// date (DOB, license dates, EMR visit date/LMP, activity-log filters, …).
// Deliberately NOT a native <input type="date"> — those render with the
// browser/OS's own picker UI, which looks and behaves differently per
// platform and can't be reskinned to match the rest of the app. This one
// stages the pick (day/month/year columns) and only applies it on Confirm,
// same as the reference design.
//
// `value`/`onChange` use plain "YYYY-MM-DD" strings, so it's a drop-in
// replacement for existing `<input type="date" value={x} onChange={...}>`
// call sites that pass the raw string through.
export default function DatePicker({
  value,
  onChange,
  label = "Date",
  placeholder = "Select date",
  minDate,
  maxDate,
  disabled = false,
  triggerClassName = "",
  showIcon = true,
  format = "long",
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => parseISO(value) || null);
  const popupRef = useRef(null);

  useEffect(() => {
    if (open) setDraft(parseISO(value) || parseISO(maxDate) || { year: new Date().getFullYear(), month: 1, day: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (popupRef.current && !popupRef.current.contains(e.target)) setOpen(false);
    };
    const handleEscape = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const min = parseISO(minDate);
  const max = parseISO(maxDate);
  const minYear = min?.year ?? new Date().getFullYear() - 120;
  const maxYear = max?.year ?? new Date().getFullYear() + 20;

  const years = [];
  for (let y = maxYear; y >= minYear; y--) years.push(y);

  // Only clamps the day to whatever's actually a valid day-of-month (e.g.
  // picking "31" then switching to February) — NOT to min/max. Doing that
  // here, one field at a time, was the bug: with month/year still sitting
  // wherever they were before, picking almost any later day than today
  // instantly built an out-of-range date and got silently snapped back to
  // exactly `maxDate`, discarding the pick before the other two columns
  // even got touched. min/max is enforced once, on the complete date, at
  // Confirm instead (see handleConfirm) — so building up a date across all
  // three columns never gets reset mid-edit.
  const clampToDayInMonth = (year, month, day) => {
    const lastDay = daysInMonth(year, month);
    return { year, month, day: Math.min(day, lastDay) };
  };

  const setYear = (year) => setDraft((d) => clampToDayInMonth(year, d.month, d.day));
  const setMonth = (month) => setDraft((d) => clampToDayInMonth(d.year, month, d.day));
  const setDay = (day) => setDraft((d) => clampToDayInMonth(d.year, d.month, day));

  const dayCount = draft ? daysInMonth(draft.year, draft.month) : 31;
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const months = MONTHS.map((_, i) => i + 1);

  const parsedValue = parseISO(value);
  const formatFn = format === "short" ? formatShort : formatLong;
  const displayValue = parsedValue ? formatFn(parsedValue.year, parsedValue.month, parsedValue.day) : "";

  const handleConfirm = () => {
    if (!draft) return;
    let iso = toISO(draft.year, draft.month, draft.day);
    if (minDate && iso < minDate) iso = minDate;
    if (maxDate && iso > maxDate) iso = maxDate;
    onChange(iso);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`block text-left disabled:cursor-not-allowed disabled:opacity-60 ${showIcon ? "pr-9" : ""} ${triggerClassName}`}
      >
        <span className={displayValue ? "" : "text-gray-400"}>{displayValue || placeholder}</span>
      </button>
      {/* Absolutely positioned rather than a flex `justify-between` sibling
          of the text — a fixed inset from the edge (matching every other
          custom dropdown icon in the app, see Landing.jsx/DoctorRegister.jsx)
          instead of one that drifts based on how much room the text leaves. */}
      {showIcon && (
        <Calendar
          size={16}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
          style={{ color: Colors.textMute }}
        />
      )}

      {open && (
        // No backdrop scrim on purpose — this pops up out of a single form
        // field (not a standalone dialog interrupting the page), so it
        // should read as light/inline rather than darkening everything
        // behind it the way a real modal (confirm dialogs, ScribeNotesModal,
        // etc.) does. Click-outside-to-close still works via the mousedown
        // listener above; the border here replaces the scrim as the thing
        // that separates the card from whatever's behind it.
        <div className="fixed inset-0 z-[100] flex items-center justify-center px-4 py-6">
          <div
            ref={popupRef}
            className="flex w-full max-w-sm flex-col overflow-hidden rounded-2xl border bg-white shadow-xl animate-modal-in"
            style={{ borderColor: Colors.cardBorder }}
          >
            <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: Colors.cardBorder }}>
              <h2 className="text-sm font-bold" style={{ color: Colors.textDark }}>
                Select {label}
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-gray-100"
              >
                <X size={18} style={{ color: Colors.textMute }} />
              </button>
            </div>

            <div className="px-5 pt-4">
              <div
                className="rounded-xl py-2.5 text-center text-sm font-bold"
                style={{ background: Colors.tealTint, color: Colors.teal }}
              >
                {draft ? formatLong(draft.year, draft.month, draft.day) : "—"}
              </div>
            </div>

            <div className="relative mx-5 mt-3 mb-1">
              <div
                className="pointer-events-none absolute inset-x-0 top-1/2 h-9 -translate-y-1/2 border-y"
                style={{ borderColor: Colors.cardBorder }}
              />
              <div className="flex">
                <WheelColumn options={days} value={draft?.day} onSelect={setDay} formatOption={(d) => String(d).padStart(2, "0")} align="left" />
                <WheelColumn options={months} value={draft?.month} onSelect={setMonth} formatOption={(m) => MONTHS[m - 1]} align="center" />
                <WheelColumn options={years} value={draft?.year} onSelect={setYear} formatOption={(y) => String(y)} align="right" />
              </div>
            </div>

            <div className="flex gap-2 border-t px-5 py-4" style={{ borderColor: Colors.cardBorder }}>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium"
                style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
                style={{ background: Colors.teal }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

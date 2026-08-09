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

// One scrollable "wheel" column (day, month, or year). Rows are plain
// clickable list items rather than a true drag/momentum wheel — far more
// predictable across mouse, touch, and keyboard than reimplementing native
// scroll-snap physics, while still reading visually as the same picker.
function WheelColumn({ options, value, onSelect, formatOption, align = "center" }) {
  const selectedRef = useRef(null);

  useEffect(() => {
    // Only re-center when the column first mounts/opens — subsequent clicks
    // scroll themselves via their own handler below.
    selectedRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
  }, []);

  return (
    <div className="t2d-hide-scrollbar h-48 flex-1 overflow-y-auto scroll-smooth py-[76px]">
      {options.map((opt) => {
        const selected = opt === value;
        return (
          <button
            key={opt}
            ref={selected ? selectedRef : null}
            type="button"
            onClick={(e) => {
              e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" });
              onSelect(opt);
            }}
            className={`block w-full py-2 text-sm transition-colors ${align === "left" ? "text-left pl-3" : align === "right" ? "text-right pr-3" : "text-center"}`}
            style={selected ? { color: Colors.textDark, fontWeight: 700 } : { color: Colors.textMute }}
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
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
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

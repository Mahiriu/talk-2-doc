import { useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { TEXT_SIZES, DEFAULT_TEXT_SIZE, getStoredTextSize, getTextSize, saveTextSize } from "../utils/textSize";

const Colors = {
  cardBorder: "#eef0f2",
  fieldBg: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  teal: "#0d9488",
  tealDeep: "#0f766e",
  tealTint: "#ccfbf1",
  green: "#16a34a",
};

// "Text size" panel, shared by Settings (patients, doctors) and AdminSettings.
// A slider picks one of the sizes in utils/textSize.js; the preview shows
// that size straight away, and nothing else on the page changes until Save —
// then the whole interface switches, here and on every other page.
export default function TextSizeSetting() {
  const [saved, setSaved] = useState(() => getStoredTextSize());
  const [selected, setSelected] = useState(saved);
  const [notice, setNotice] = useState("");

  const selectedIndex = TEXT_SIZES.findIndex((size) => size.key === selected);
  const selectedSize = getTextSize(selected);
  const savedSize = getTextSize(saved);
  const dirty = selected !== saved;

  // The preview is drawn at the selected size while the rest of the page is
  // still at the saved one, so its text is sized relative to the difference.
  const previewScale = selectedSize.scale / savedSize.scale;
  const fill = (selectedIndex / (TEXT_SIZES.length - 1)) * 100;

  const choose = (key) => {
    setSelected(key);
    setNotice("");
  };

  const handleSave = () => {
    const stored = saveTextSize(selected);
    setSaved(selected);
    setNotice(
      stored
        ? `Text size set to ${selectedSize.label}. It now applies across Talk2Doc.`
        : `Text size set to ${selectedSize.label} for this visit. Your browser is blocking saved settings, so it will reset when you close the page.`
    );
  };

  return (
    <div>
      <div className="mb-5">
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          Text Size
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          Make the text across Talk2Doc smaller or larger. Buttons and boxes grow with it, so nothing gets cut off. Your
          choice is remembered for your account on this device.
        </p>
      </div>

      {/* Slider */}
      <div className="rounded-xl border p-4 sm:p-5" style={{ borderColor: Colors.cardBorder }}>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <label htmlFor="text-size-slider" className="text-sm font-semibold" style={{ color: Colors.textDark }}>
            Size
          </label>
          <span className="text-sm font-semibold" style={{ color: Colors.tealDeep }}>
            {selectedSize.label} · {selectedSize.scale}%
          </span>
        </div>

        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="mt-0.5 shrink-0 text-xs font-semibold" style={{ color: Colors.textMute }}>
            A
          </span>
          <div className="min-w-0 flex-1">
            <input
              id="text-size-slider"
              type="range"
              min={0}
              max={TEXT_SIZES.length - 1}
              step={1}
              value={selectedIndex}
              onChange={(e) => choose(TEXT_SIZES[Number(e.target.value)].key)}
              aria-valuetext={`${selectedSize.label}, ${selectedSize.scale} percent`}
              className="t2d-range block w-full"
              style={{ "--t2d-range-fill": `${fill}%` }}
            />
            {/* The stops, tappable as well — easier than dragging on a phone.
                Each sits exactly under its place on the slider (the track is
                inset by half the 1.25rem thumb at both ends). Their names
                are shown only where they fit side by side at every text
                size — not on a phone, nor at md, where the settings menu
                takes its column beside this panel. The dots are always
                there, and the selected size is always named above. */}
            <div className="relative mt-1.5 h-3 sm:h-7 md:h-3 lg:h-7">
              {TEXT_SIZES.map((size, i) => {
                const active = size.key === selected;
                return (
                  <button
                    key={size.key}
                    type="button"
                    onClick={() => choose(size.key)}
                    aria-pressed={active}
                    aria-label={`${size.label} (${size.scale}%)`}
                    className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs"
                    style={{
                      left: `calc(0.625rem + ${i / (TEXT_SIZES.length - 1)} * (100% - 1.25rem))`,
                      color: active ? Colors.tealDeep : Colors.textMute,
                      fontWeight: active ? 600 : 500,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: active ? Colors.teal : "#cbd5e1" }}
                    />
                    <span className="hidden sm:inline md:hidden lg:inline">{size.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <span aria-hidden="true" className="-mt-0.5 shrink-0 text-xl font-semibold leading-none" style={{ color: Colors.textMute }}>
            A
          </span>
        </div>
      </div>

      {/* Preview — sized in em off one wrapper, so every line follows the
          selected size together, the way the real pages will. */}
      <div className="mt-4 rounded-xl border p-4 sm:p-5" style={{ borderColor: Colors.cardBorder, background: Colors.fieldBg }}>
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
          Preview
        </p>
        <div
          data-testid="text-size-preview"
          className="overflow-hidden rounded-lg bg-white p-4"
          style={{ fontSize: `${previewScale}rem`, border: `1px solid ${Colors.cardBorder}` }}
        >
          <p className="font-bold" style={{ fontSize: "1.125em", color: Colors.textDark }}>
            Your next consultation
          </p>
          <p className="mt-1 leading-relaxed" style={{ fontSize: "0.875em", color: Colors.textDark }}>
            Dr. Maria Santos · Internal Medicine. Your appointment is on Monday at 10:30 AM. You can chat with your
            doctor in the room before the call starts.
          </p>
          <p className="mt-1" style={{ fontSize: "0.75em", color: Colors.textMute }}>
            Small print, such as dates and labels, looks like this.
          </p>
          <span
            className="mt-3 inline-flex items-center rounded-lg font-semibold text-white"
            style={{ fontSize: "0.875em", padding: "0.5em 1em", background: Colors.teal }}
          >
            Go to Room
          </span>
        </div>
      </div>

      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => choose(DEFAULT_TEXT_SIZE)}
          disabled={selected === DEFAULT_TEXT_SIZE}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-semibold transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
        >
          <RotateCcw size={15} />
          Reset to default
        </button>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          {dirty && (
            <span className="text-center text-xs sm:text-right" style={{ color: Colors.textMute }}>
              Not saved yet
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={!dirty}
            className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Save changes
          </button>
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-4 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm"
          style={{ background: "#f0fdf4", color: "#15803d" }}
        >
          <Check size={16} className="mt-0.5 shrink-0" />
          <span>{notice}</span>
        </p>
      )}
    </div>
  );
}

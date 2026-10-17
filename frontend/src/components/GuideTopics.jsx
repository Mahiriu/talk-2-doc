import { useState } from "react";
import { ChevronDown, Info, MapPin, Search, X } from "lucide-react";

const Colors = {
  // Outlines inside the guide (the search box and each closed topic card):
  // black at 40% opacity, so they frame the content without competing with
  // the full-strength green of the topic that is open.
  cardBorder: "rgba(0, 0, 0, 0.4)",
  // The topic that is open: its outline turns the system green.
  openBorder: "#16a34a",
  textDark: "#1f2731",
  textMute: "#5c6166",
  tealTint: "#ccfbf1",
  tealDeep: "#0f766e",
};

// The explanatory part of one guide step — body text, the labelled list under
// it, and its caveat. Shared by the tour card (GuideTour) and the readable
// list below so both always say exactly the same thing.
export function GuideStepContent({ step }) {
  return (
    <>
      <p className="text-sm leading-relaxed" style={{ color: Colors.textDark }}>
        {step.body}
      </p>
      {step.items?.length > 0 && (
        <dl className="mt-3 space-y-2.5">
          {step.items.map(([label, text]) => (
            <div key={label} className="border-l-2 pl-3" style={{ borderColor: Colors.tealTint }}>
              <dt className="text-sm font-semibold" style={{ color: Colors.textDark }}>
                {label}
              </dt>
              <dd className="text-sm leading-relaxed" style={{ color: Colors.textMute }}>
                {text}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {step.note && (
        <p className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed" style={{ color: Colors.textMute }}>
          <Info size={14} className="mt-0.5 shrink-0" style={{ color: Colors.tealDeep }} />
          <span>{step.note}</span>
        </p>
      )}
    </>
  );
}

// Everything a topic says, lower-cased, for the "Search the guide" box.
function topicText(topic) {
  const steps = topic.steps.map((s) =>
    [s.title, s.body, s.note, ...(s.items ?? []).flat()].filter(Boolean).join(" ")
  );
  return [topic.title, topic.summary, ...steps].join(" ").toLowerCase();
}

// Readable, expandable list of every guide topic for the current role. Used
// by the navbar's User Guide window and by Settings > User Guide. `onShow`
// starts the guided tour at that topic, taking the user to the real thing.
export default function GuideTopics({ topics, onShow }) {
  const [openKey, setOpenKey] = useState(null);
  const [query, setQuery] = useState("");

  // Topics keep their own number while filtered, so "topic 5" is always the
  // same topic whether or not the list is narrowed down.
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const visible = topics
    .map((topic, i) => ({ topic, i }))
    .filter(({ topic }) => words.every((w) => topicText(topic).includes(w)));
  // A search that leaves one topic opens it — no second click needed.
  const onlyKey = words.length && visible.length === 1 ? visible[0].topic.key : null;

  return (
    <>
    <div className="relative mb-3">
      <Search
        size={16}
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
        style={{ color: Colors.textMute }}
      />
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the guide"
        aria-label="Search the guide"
        className="w-full rounded-lg border bg-white py-2.5 pl-10 pr-10 text-sm outline-none transition placeholder:text-slate-400 focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
        style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => setQuery("")}
          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full hover:bg-slate-100"
          style={{ color: Colors.textMute }}
        >
          <X size={15} />
        </button>
      )}
    </div>
    {visible.length === 0 && (
      <p className="rounded-xl border px-4 py-6 text-center text-sm" style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}>
        No topic mentions “{query.trim()}”. Try a simpler word, such as “appointment” or “payment”.
      </p>
    )}
    <ol className="space-y-2.5">
      {visible.map(({ topic, i }) => {
        const open = openKey === topic.key || onlyKey === topic.key;
        const canShow = topic.steps.some((s) => s.target);
        const Icon = topic.Icon;
        return (
          <li
            key={topic.key}
            // An opened topic turns green and pulses twice (t2d-guide-topic-open
            // in index.css), then stays green for as long as it is open.
            className={`rounded-xl border transition-colors duration-300 ${open ? "t2d-guide-topic-open" : ""}`}
            style={{ borderColor: open ? Colors.openBorder : Colors.cardBorder }}
          >
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenKey(open ? null : topic.key)}
              className="flex w-full items-start gap-3 rounded-xl p-4 text-left hover:bg-slate-50"
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                style={{ background: Colors.tealTint, color: Colors.tealDeep }}
              >
                <Icon size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold" style={{ color: Colors.textDark }}>
                  {i + 1}. {topic.title}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed" style={{ color: Colors.textMute }}>
                  {topic.summary}
                </span>
              </span>
              <ChevronDown
                size={18}
                className={`mt-1 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
                style={{ color: Colors.textMute }}
              />
            </button>

            {open && (
              <div className="space-y-4 border-t px-4 pb-4 pt-3.5" style={{ borderColor: Colors.openBorder }}>
                {topic.steps.map((step) => (
                  <div key={step.title}>
                    {topic.steps.length > 1 && (
                      <p className="mb-1 text-sm font-semibold" style={{ color: Colors.textDark }}>
                        {step.title}
                      </p>
                    )}
                    <GuideStepContent step={step} />
                  </div>
                ))}
                {canShow && (
                  <button
                    type="button"
                    onClick={() => onShow(topic.key)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 px-3.5 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                  >
                    <MapPin size={14} />
                    Show me where
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
    </>
  );
}

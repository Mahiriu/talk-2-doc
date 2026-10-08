import { useState } from "react";
import { ChevronDown, Info, MapPin } from "lucide-react";

const Colors = {
  cardBorder: "#eef0f2",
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

// Readable, expandable list of every guide topic for the current role. Used
// by the navbar's User Guide window and by Settings > User Guide. `onShow`
// starts the guided tour at that topic, taking the user to the real thing.
export default function GuideTopics({ topics, onShow }) {
  const [openKey, setOpenKey] = useState(null);

  return (
    <ol className="space-y-2.5">
      {topics.map((topic, i) => {
        const open = openKey === topic.key;
        const canShow = topic.steps.some((s) => s.target);
        const Icon = topic.Icon;
        return (
          <li key={topic.key} className="rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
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
              <div className="space-y-4 border-t px-4 pb-4 pt-3.5" style={{ borderColor: Colors.cardBorder }}>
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
  );
}

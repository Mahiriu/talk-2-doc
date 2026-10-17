import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleHelp, CornerDownLeft, Search, X } from "lucide-react";
import { getSearchItems, SEARCH_GROUP_ORDER } from "../constants/dashboardSearch";
import { useUserGuide } from "../hooks/useUserGuide";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  tealTint: "#ccfbf1",
  tealDeep: "#0f766e",
};

const MAX_RESULTS = 8;
const MAX_PER_GROUP = 3;

const normalize = (text) => (text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Every word typed has to appear somewhere in the entry. Matches in the label
// rank above matches that only hit the hint or keywords, and a label that
// starts with the query ranks highest.
function score(item, query, words) {
  const label = normalize(item.label);
  const haystack = `${label} ${normalize(item.hint)} ${normalize(item.keywords)}`;
  if (!words.every((w) => haystack.includes(w))) return 0;
  if (label.startsWith(query)) return 4;
  if (label.includes(query)) return 3;
  if (words.every((w) => label.includes(w))) return 2;
  return 1;
}

// A person's photo in a result row; their initials when there is no photo
// or it fails to load.
function ResultAvatar({ avatar }) {
  const [failedUrl, setFailedUrl] = useState(null);
  if (avatar.photoUrl && failedUrl !== avatar.photoUrl) {
    return (
      <img
        src={avatar.photoUrl}
        alt=""
        onError={() => setFailedUrl(avatar.photoUrl)}
        className="h-8 w-8 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
      style={{ background: avatar.color, color: "#374151" }}
    >
      {avatar.initials}
    </span>
  );
}

// Search bar at the top of the patient and doctor dashboards. It finds what
// the logged-in role can do or open — actions, pages, settings, User Guide
// topics — plus the live `items` each dashboard passes in (the user's own
// doctors, patients and appointments). Nothing here is fetched: it filters
// what is already known, so results appear as the user types.
//
//   role        - "patient" | "doctor"; decides the built-in entries
//   items       - extra live entries: { label, hint, keywords, to, state, Icon, group }
//   placeholder - hint text inside the box
//                 An item with `avatar: { photoUrl, initials, color }` shows
//                 that person's photo (or their initials) instead of an icon.
//   fallback    - (query) => entry always offered last for whatever was
//                 typed, e.g. "search all doctors for …" on another page
//   builtIn     - false leaves out the role's built-in entries and the User
//                 Guide topics, so the box searches `items` only (the
//                 patient dashboard: doctors, nothing else)
//   idleHint    - shown when the box is open with nothing typed and there
//                 are no suggestions to offer
export default function DashboardSearch({ role, items = [], placeholder, fallback, builtIn = true, idleHint }) {
  const navigate = useNavigate();
  const { topics, startTour } = useUserGuide();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  const allItems = useMemo(() => {
    if (!builtIn) return items;
    // Guide topics double as "how do I…" answers: choosing one starts the
    // guided tour at that topic, on the real page.
    const guideItems = topics.map((topic) => ({
      label: `How to: ${topic.title}`,
      hint: topic.summary,
      keywords: `guide help tutorial how ${topic.steps.map((s) => s.title).join(" ")}`,
      topicKey: topic.key,
      Icon: CircleHelp,
      group: "User Guide",
    }));
    return [...items, ...getSearchItems(role), ...guideItems];
  }, [items, role, topics, builtIn]);

  const results = useMemo(() => {
    const q = normalize(query).trim();
    if (!q) return allItems.filter((item) => item.suggested);
    const words = q.split(/\s+/);
    return allItems
      .map((item, order) => ({ item, order, rank: score(item, q, words) }))
      .filter((r) => r.rank > 0)
      .sort(
        (a, b) =>
          b.rank - a.rank ||
          SEARCH_GROUP_ORDER.indexOf(a.item.group) - SEARCH_GROUP_ORDER.indexOf(b.item.group) ||
          a.order - b.order
      )
      .map((r) => r.item)
      // No single group may crowd out the rest (one doctor's name can match
      // every appointment with them).
      .filter((item, i, list) => list.slice(0, i).filter((other) => other.group === item.group).length < MAX_PER_GROUP)
      .slice(0, MAX_RESULTS);
  }, [allItems, query]);

  // Results are shown grouped, so the keyboard has to walk them in that
  // same order, not in rank order.
  const grouped = useMemo(() => {
    const groups = SEARCH_GROUP_ORDER.map((name) => ({ name, items: results.filter((r) => r.group === name) })).filter(
      (g) => g.items.length
    );
    const typedQuery = query.trim();
    if (fallback && typedQuery) groups.push({ name: "More", items: [{ ...fallback(typedQuery), group: "More" }] });
    return { groups, flat: groups.flatMap((g) => g.items) };
  }, [results, fallback, query]);

  const close = () => {
    setOpen(false);
    setActiveIndex(0);
  };

  const choose = (item) => {
    close();
    setQuery("");
    inputRef.current?.blur();
    if (item.topicKey) {
      startTour({ topicKey: item.topicKey });
      return;
    }
    navigate(item.to, item.state ? { state: item.state } : undefined);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) close();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  // "/" jumps to the search box from anywhere on the dashboard, unless the
  // user is already typing in another field.
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const count = grouped.flat.length;
      if (!count) return;
      setActiveIndex((i) => (e.key === "ArrowDown" ? (i + 1) % count : (i - 1 + count) % count));
    } else if (e.key === "Enter") {
      const item = open && grouped.flat[activeIndex];
      if (item) {
        e.preventDefault();
        choose(item);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        close();
      } else if (query) {
        setQuery("");
      }
    }
  };

  const typed = query.trim().length > 0;

  return (
    // data-guide marks the box for the User Guide tour (see constants/userGuide.js).
    <div ref={rootRef} data-guide="dashboard-search" className="relative">
      <div className="relative">
        <Search
          size={18}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
          style={{ color: Colors.textMute }}
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && grouped.flat.length ? `${listId}-${activeIndex}` : undefined}
          aria-label="Search Talk2Doc"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full text-ellipsis rounded-xl border bg-white py-3 pl-11 pr-11 text-sm shadow-sm outline-none transition placeholder:text-slate-400 focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
          style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
        />
        {typed ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setActiveIndex(0);
              inputRef.current?.focus();
            }}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full hover:bg-slate-100"
            style={{ color: Colors.textMute }}
          >
            <X size={16} />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md border px-1.5 py-0.5 text-xs font-medium sm:block"
            style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
          >
            /
          </kbd>
        )}
      </div>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="absolute inset-x-0 top-full z-40 mt-2 max-h-[min(26rem,60vh)] overflow-y-auto rounded-xl border bg-white p-1.5 shadow-lg"
          style={{ borderColor: Colors.cardBorder }}
        >
          {results.length === 0 && typed && (
            <p className="px-3 pb-1 pt-3 text-center text-sm" style={{ color: Colors.textMute }}>
              Nothing here matches “{query.trim()}”.
            </p>
          )}
          {grouped.flat.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm" style={{ color: Colors.textMute }}>
              {typed
                ? `Nothing matches “${query.trim()}”. ${builtIn ? "Try another word, such as “appointment” or “password”." : "Try another name or specialization."}`
                : idleHint || "Start typing to search."}
            </p>
          ) : (
            grouped.groups.map((group) => (
              <div key={group.name} role="group" aria-label={group.name}>
                <p
                  className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide"
                  style={{ color: Colors.textMute }}
                >
                  {typed ? group.name : `Suggested · ${group.name}`}
                </p>
                {group.items.map((item) => {
                  const index = grouped.flat.indexOf(item);
                  const active = index === activeIndex;
                  const Icon = item.Icon || Search;
                  return (
                    <button
                      key={`${item.group}-${item.label}-${item.to || item.topicKey}`}
                      id={`${listId}-${index}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      // Keep focus in the input so typing can continue.
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(item)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${
                        active ? "bg-teal-50" : ""
                      }`}
                    >
                      {item.avatar ? (
                        <ResultAvatar avatar={item.avatar} />
                      ) : (
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                          style={{ background: Colors.tealTint, color: Colors.tealDeep }}
                        >
                          <Icon size={16} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium" style={{ color: Colors.textDark }}>
                          {item.label}
                        </span>
                        {item.hint && (
                          <span className="block truncate text-xs" style={{ color: Colors.textMute }}>
                            {item.hint}
                          </span>
                        )}
                      </span>
                      {active && <CornerDownLeft size={14} className="hidden shrink-0 sm:block" style={{ color: Colors.textMute }} />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

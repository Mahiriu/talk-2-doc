import { useEffect, useRef, useState } from "react";
import { getOpenQueues } from "../api/queueHandler";

// Re-runs `load` every `ms`, each round starting only after the previous one
// finished (a slow connection never stacks requests up), and right away when
// the tab becomes visible again. `load` may change between renders; the
// latest one is used; a new `resetKey` (say, a different list of ids)
// restarts the loop at once. Returns a function that polls immediately.
export function useSequentialPoll(load, ms, enabled = true, resetKey = "") {
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const kickRef = useRef(() => {});

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    let timer = null;
    let running = false;
    const tick = async () => {
      if (stopped || running) return;
      running = true;
      clearTimeout(timer);
      try {
        await loadRef.current();
      } catch {
        // the next round tries again
      } finally {
        running = false;
        if (!stopped) timer = setTimeout(tick, ms);
      }
    };
    kickRef.current = tick;
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, enabled, resetKey]);

  return () => kickRef.current();
}

const OPEN_QUEUES_POLL_MS = 30000;

// Which of these doctors take walk-ins right now, as a Map of doctor id ->
// { waiting, estimated_wait_minutes }. Re-checked every 30 seconds.
export function useOpenQueues(doctorIds) {
  const key = [...new Set(doctorIds)].sort((a, b) => a - b).join(",");
  const [queues, setQueues] = useState(() => new Map());
  const keyRef = useRef(key);
  useEffect(() => {
    keyRef.current = key;
  }, [key]);
  useSequentialPoll(
    async () => {
      const asked = key;
      const rows = await getOpenQueues(asked ? asked.split(",").map(Number) : []);
      // Ignore an answer for a list that's no longer shown.
      if (asked === keyRef.current) setQueues(new Map(rows.map((r) => [r.doctor_id, r])));
    },
    OPEN_QUEUES_POLL_MS,
    Boolean(key),
    key
  );
  // A new list (another page of doctors) starts from nothing, not the last list's queues.
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setQueues(new Map());
  }
  return queues;
}

// "about 25 min", "about 1 h 10 min", "no wait".
export function formatWait(minutes) {
  if (minutes == null) return "";
  if (minutes <= 0) return "no wait";
  if (minutes < 60) return `about ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `about ${h} h ${m} min` : `about ${h} h`;
}

// "01", "02" … for numbered lists and places in line.
export const pad2 = (n) => String(n).padStart(2, "0");

import { useEffect, useState } from "react";

// How often a page showing data other people can change re-fetches it.
const AUTO_REFRESH_MS = 10000;

// Returns a counter that goes up every AUTO_REFRESH_MS and whenever the tab
// becomes visible again, but not while the tab is hidden. Put it in the
// dependency array of the effect that loads a page's data so the page picks
// up other users' changes without a manual reload. It starts at 0, so
// `tick > 0` means "background refresh" — skip the loading spinner for those.
export function useAutoRefresh(intervalMs = AUTO_REFRESH_MS) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => {
      if (document.visibilityState === "hidden") return;
      setTick((t) => t + 1);
    };
    const id = setInterval(bump, intervalMs);
    document.addEventListener("visibilitychange", bump);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", bump);
    };
  }, [intervalMs]);

  return tick;
}

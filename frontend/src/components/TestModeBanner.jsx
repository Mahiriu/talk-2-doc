import { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import { getPaymentsConfig } from "../api/paymentHandler";

const CACHE_KEY = "t2d:payments-mode";

const LABELS = {
  test: "Test mode: payments use PayMongo's test environment. No real money is charged or refunded.",
  simulation: "Simulation mode: payments and refunds are simulated inside Talk2Doc. No real money moves.",
};

function readCachedMode() {
  try {
    return sessionStorage.getItem(CACHE_KEY);
  } catch {
    return null;
  }
}

// Thin strip at the top of every page while payments aren't live, so a
// test checkout or receipt is never mistaken for a real one.
export default function TestModeBanner() {
  const [mode, setMode] = useState(readCachedMode);

  useEffect(() => {
    let active = true;
    getPaymentsConfig()
      .then((config) => {
        if (!active) return;
        setMode(config.mode);
        try {
          sessionStorage.setItem(CACHE_KEY, config.mode);
        } catch {
          // Storage blocked: the banner still shows for this page view.
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!LABELS[mode]) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-900"
    >
      <FlaskConical size={14} className="shrink-0" aria-hidden="true" />
      <span>{LABELS[mode]}</span>
    </div>
  );
}

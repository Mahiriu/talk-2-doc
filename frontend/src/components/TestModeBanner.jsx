import { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import { getPaymentsConfig } from "../api/paymentHandler";

const CACHE_KEY = "t2d:payments-mode";

const LABELS = {
  test: "Test mode: this payment uses PayMongo's test environment. No real money is charged or refunded.",
  simulation: "Simulation mode: this payment is simulated inside Talk2Doc. No real money moves.",
};

function readCachedMode() {
  try {
    return sessionStorage.getItem(CACHE_KEY);
  } catch {
    return null;
  }
}

// Notice shown where a patient pays (checkout summary, payment result
// pages) while payments aren't live, so a test payment is never mistaken
// for a real one. Renders nothing in live mode.
export default function TestModeBanner({ className = "" }) {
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
          // Storage blocked: the notice still shows for this page view.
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
      className={`flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-xs font-semibold text-amber-900 ${className}`}
    >
      <FlaskConical size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{LABELS[mode]}</span>
    </div>
  );
}

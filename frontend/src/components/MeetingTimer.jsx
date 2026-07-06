import { useState, useEffect } from "react";
import { Clock, Radio } from "lucide-react";

const MEET_EARLY_JOIN_MINUTES = 10; // keep in sync with backend appointments/schemas.py

const Colors = {
  green: "#16a34a",
  greenTint: "#dcfce7",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  textMute: "#5c6166",
  danger: "#dc2626",
};

function pad(n) {
  return String(n).padStart(2, "0");
}

function formatCountdown(ms) {
  if (ms <= 0) return null;
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}

function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

// Reusable countdown/status readout for an appointment's meeting window.
// `compact` renders a small chip (appointment card); the expanded form
// (Room page) shows more detail.
export default function MeetingTimer({ scheduleDate, scheduleTime, durationMinutes, status, meetingStartedAt, compact = false }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (status === "cancelled") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
        style={{ background: "#fef2f2", color: Colors.danger }}
      >
        <Clock size={12} />
        Cancelled
      </span>
    );
  }

  if (status === "completed") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
        style={{ background: Colors.greenTint, color: Colors.green }}
      >
        <Clock size={12} />
        Session completed
      </span>
    );
  }

  const start = new Date(`${scheduleDate}T${scheduleTime}`);
  const early = new Date(start.getTime() - MEET_EARLY_JOIN_MINUTES * 60000);
  const end = new Date(start.getTime() + durationMinutes * 60000);

  if (status === "in_progress") {
    const elapsed = meetingStartedAt ? now - new Date(meetingStartedAt).getTime() : now - start.getTime();
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
        style={{ background: Colors.blueTint, color: Colors.blue }}
      >
        <Radio size={12} className="animate-pulse" />
        Live · {formatElapsed(elapsed)}
        {!compact && <span style={{ color: Colors.textMute }}> · {durationMinutes} min session</span>}
      </span>
    );
  }

  // pending / confirmed
  let label;
  let tone = Colors.amberText;
  let bg = Colors.amberBg;
  if (now < start.getTime()) {
    label = `Starts in ${formatCountdown(start.getTime() - now)}`;
  } else if (now <= end.getTime()) {
    label = "Ready to start";
    tone = Colors.blue;
    bg = Colors.blueTint;
  } else {
    label = "Scheduled time passed";
  }

  return (
    <span className="inline-flex flex-col gap-0.5">
      <span
        className="inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
        style={{ background: bg, color: tone }}
      >
        <Clock size={12} />
        {label}
      </span>
      {!compact && (
        <span className="text-xs" style={{ color: Colors.textMute }}>
          Duration: {durationMinutes} min · joinable from {early.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
      )}
    </span>
  );
}

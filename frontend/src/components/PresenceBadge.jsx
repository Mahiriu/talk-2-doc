// Activity-status indicators, shared by every screen that shows whether the
// other person currently has Talk2Doc open (doctor search, booking,
// appointments, chat, and the call). `online` is the backend's is_online
// flag — see api/presenceHandler.js for where it comes from.

// Small dot pinned to the bottom-right corner of an avatar. The avatar's
// wrapper must be `relative`.
export function PresenceDot({ online, size = "h-3.5 w-3.5", className = "" }) {
  const label = online ? "Online" : "Offline";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`absolute bottom-0 right-0 block ${size} rounded-full border-2 border-white ${
        online ? "bg-green-500" : "bg-slate-300"
      } ${className}`}
    />
  );
}

// Inline "● Online" / "● Offline" text, for places with room to spell it out
// (never rely on the dot's color alone to carry the status).
export function PresenceLabel({ online, className = "" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium ${
        online ? "text-green-700" : "text-slate-500"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-green-500" : "bg-slate-300"}`}
      />
      {online ? "Online" : "Offline"}
    </span>
  );
}

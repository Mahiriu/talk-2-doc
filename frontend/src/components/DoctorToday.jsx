import { Link } from "react-router-dom";

// What only the doctor's Today tab has (pages/Appointments.jsx). Its cards are
// the same as the other tabs'; these add the time each patient is due, how long
// the queue has waited, and the day's hours.

function waited(minutes) {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function timeOf(iso) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

// The left column of a card: when this patient is due.
export function RowTime({ row }) {
  if (row.status === "in_progress") return <span className="font-semibold text-blue-700">Now</span>;
  if (row.late) return <span className="font-semibold text-red-600">Due {timeOf(row.when)}</span>;
  return (
    <span className="text-slate-700" title={row.estimated ? "Estimated, around your bookings" : undefined}>
      {row.estimated ? "~" : ""}
      {timeOf(row.when)}
    </span>
  );
}

export function RowWaited({ row }) {
  return <span className="text-xs text-slate-500">Waiting {waited(row.waited_minutes ?? 0)}</span>;
}

// Today's hours and the slots they make, which is what sizes the queue.
// "Slots left" is the number patients see on this doctor's card.
export function TodayHours({ data }) {
  return (
    <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
      {data.total_slots ? (
        <>
          {/* On a phone the hours take the first line, so no dot is left hanging. */}
          <span className="w-full sm:w-auto">
            Today's hours:{" "}
            <span className="font-semibold text-slate-800">
              {data.hours.map((h) => `${timeOf(h.start)} – ${timeOf(h.end)}`).join(", ")}
            </span>
          </span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span>
            {data.total_slots} {data.total_slots === 1 ? "slot" : "slots"}, {data.session_minutes} min each
          </span>
          <span aria-hidden="true">·</span>
          <span title="Slots patients can still book or queue for today">
            {data.open_slots ? `${data.open_slots} ${data.open_slots === 1 ? "slot" : "slots"} left` : "No slots left"}
          </span>
          {data.waiting > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{data.waiting} waiting</span>
            </>
          )}
        </>
      ) : (
        <>
          <span>No consultation hours today.</span>
          <Link to="/doctor-schedule" className="font-semibold text-teal-700 hover:underline">Set your schedule</Link>
        </>
      )}
    </p>
  );
}

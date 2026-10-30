// Turning a doctor's weekly schedule into the times a patient can book.
// Shared by the booking page and the doctor list's "times for this day"
// window, so both always show the same times.
//
// A schedule day is one or more DoctorAvailability windows: a "standard" day
// has a single window (e.g. 11:00–17:15), a "discrete" day several separate
// ranges. Each window is cut into sessions of that day's
// session_length_minutes.

const pad = (n) => String(n).padStart(2, "0");

export function formatClock(hhmmss) {
  if (!hhmmss) return "";
  const [h, m] = String(hhmmss).split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// Bookable sessions for one weekday: [{ start, end, label }], sorted, no
// repeats (overlapping windows can produce the same start).
export function buildSlotsForDay(slotsForDay) {
  const out = [];
  slotsForDay.forEach((slot) => {
    const durationMinutes = slot.session_length_minutes || 30;
    const [sh, sm] = slot.start_time.split(":").map(Number);
    const [eh, em] = slot.end_time.split(":").map(Number);
    let cur = sh * 60 + sm;
    const end = eh * 60 + em;
    while (cur + durationMinutes <= end) {
      const next = cur + durationMinutes;
      const start = `${pad(Math.floor(cur / 60))}:${pad(cur % 60)}:00`;
      const stop = `${pad(Math.floor(next / 60))}:${pad(next % 60)}:00`;
      out.push({ start, end: stop, label: `${formatClock(start)} – ${formatClock(stop)}` });
      cur = next;
    }
  });
  const seen = new Set();
  return out
    .filter((s) => (seen.has(s.start) ? false : seen.add(s.start)))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export const toDateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const minutesOf = (hhmmss) => {
  const [h, m] = String(hhmmss || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

// The next `count` dates (today included) that fall on `dayKey` ("monday"…).
export function upcomingDatesFor(dayKey, count = 4) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 7 && d.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase() !== dayKey; i++) {
    d.setDate(d.getDate() + 1);
  }
  return Array.from({ length: count }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i * 7));
}

// Whether a session overlaps any appointment from GET /appointments/slots/
// ([{ schedule_time, duration_minutes }]).
function overlapsAny(slot, rows) {
  const sStart = minutesOf(slot.start);
  const sEnd = minutesOf(slot.end);
  return rows.some((b) => {
    const bStart = minutesOf(b.schedule_time);
    return sStart < bStart + (Number(b.duration_minutes) || 30) && bStart < sEnd;
  });
}

// A completed booking covers this slot. (`held` rows aren't bookings: another
// patient is at checkout, and the slot frees up if they don't finish.)
export function overlapsBooked(slot, booked) {
  return overlapsAny(slot, (booked || []).filter((b) => !b.held));
}

// Another patient is paying for this slot right now.
export function overlapsHeld(slot, booked) {
  return overlapsAny(slot, (booked || []).filter((b) => b.held));
}

// A session on `dateKey` that has already started.
export function hasStarted(slot, dateKey, now = new Date()) {
  if (dateKey !== toDateKey(now)) return dateKey < toDateKey(now);
  return minutesOf(slot.start) <= now.getHours() * 60 + now.getMinutes();
}

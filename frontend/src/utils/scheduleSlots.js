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

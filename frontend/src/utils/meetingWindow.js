// Keep in sync with backend appointments/schemas.py (MEET_EARLY_JOIN_MINUTES).
export const MEET_EARLY_JOIN_MINUTES = 10;
// Keep in sync with backend payments/policy.py (doctor_late_limit).
export const MEET_LATE_START_MINUTES = 45;

// The window during which a scheduled appointment's meet can be started/joined:
// from MEET_EARLY_JOIN_MINUTES before the scheduled time, through the end of
// the consultation's duration. `startBy` is the last moment a doctor held up by
// another consultation can still start it.
export function getMeetingWindow(scheduleDate, scheduleTime, durationMinutes) {
  const start = new Date(`${scheduleDate}T${scheduleTime}`);
  const early = new Date(start.getTime() - MEET_EARLY_JOIN_MINUTES * 60000);
  const end = new Date(start.getTime() + durationMinutes * 60000);
  const startBy = new Date(Math.max(end.getTime(), start.getTime() + MEET_LATE_START_MINUTES * 60000));
  return { start, early, end, startBy };
}

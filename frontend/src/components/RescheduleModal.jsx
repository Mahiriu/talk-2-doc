import { useState, useEffect, useMemo } from "react";
import { ChevronLeft, ChevronRight, X, Loader2, Calendar, Clock } from "lucide-react";
import { getDoctorAvailability } from "../api/doctorAppointmentHandler";
import { getAvailableSlots, requestReschedule } from "../api/patientAppointmentHandler";

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const pad = (n) => String(n).padStart(2, "0");

function formatTime(hhmmss) {
  if (!hhmmss) return "";
  const [h, m] = hhmmss.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function dayNameFor(year, monthIndex, day) {
  return new Date(year, monthIndex, day).toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
}

function buildMonthGrid(year, monthIndex) {
  const firstDayOffset = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells = [...Array(firstDayOffset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

function buildSlotsForDay(slotsForDay, defaultDuration = 30) {
  const out = [];
  slotsForDay.forEach((slot) => {
    const durationMinutes = slot.session_length_minutes || defaultDuration;
    const [sh, sm] = slot.start_time.split(":").map(Number);
    const [eh, em] = slot.end_time.split(":").map(Number);
    let cur = sh * 60 + sm;
    const end = eh * 60 + em;
    while (cur + durationMinutes <= end) {
      const next = cur + durationMinutes;
      const start = `${pad(Math.floor(cur / 60))}:${pad(cur % 60)}:00`;
      const stop = `${pad(Math.floor(next / 60))}:${pad(next % 60)}:00`;
      out.push({ start, end: stop, label: `${formatTime(start)} – ${formatTime(stop)}` });
      cur = next;
    }
  });
  const seen = new Set();
  return out
    .filter((s) => (seen.has(s.start) ? false : seen.add(s.start)))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export default function RescheduleModal({ open, appointment, doctorName, onClose, onSuccess }) {
  const today = useMemo(() => new Date(), []);
  const todayAtMidnight = useMemo(
    () => new Date(today.getFullYear(), today.getMonth(), today.getDate()),
    [today]
  );

  const [viewYear, setViewYear] = useState(() => today.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => today.getMonth());
  const [selectedDay, setSelectedDay] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [reason, setReason] = useState("");

  const [weeklyAvailability, setWeeklyAvailability] = useState([]);
  const [takenSlots, setTakenSlots] = useState(new Set());
  const [loadingDoctor, setLoadingDoctor] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Reset when opened
  useEffect(() => {
    if (!open || !appointment?.doctor_id) return;
    let active = true;
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDay(null);
    setSelectedSlot(null);
    setReason("");
    setError("");
    setLoadingDoctor(true);

    getDoctorAvailability(appointment.doctor_id)
      .then((data) => {
        if (!active) return;
        setWeeklyAvailability(data || []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Failed to load doctor schedule.");
      })
      .finally(() => {
        if (active) setLoadingDoctor(false);
      });

    return () => {
      active = false;
    };
  }, [open, appointment, today]);

  const availableWeekdays = useMemo(
    () => new Set(weeklyAvailability.filter((a) => a.is_active).map((a) => a.day_of_week)),
    [weeklyAvailability]
  );

  const rows = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const changeMonth = (delta) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    }
    if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
    setSelectedDay(null);
    setSelectedSlot(null);
  };

  const isPastDay = (day) => {
    if (!day) return true;
    const cellDate = new Date(viewYear, viewMonth, day);
    return cellDate < todayAtMidnight;
  };

  const isAvailableDay = (day) => {
    if (!day) return false;
    return availableWeekdays.has(dayNameFor(viewYear, viewMonth, day));
  };

  const scheduleDate = selectedDay ? `${viewYear}-${pad(viewMonth + 1)}-${pad(selectedDay)}` : null;

  // Slots for the selected day of the week
  const slotsForSelectedDay = useMemo(() => {
    if (!selectedDay) return [];
    const dayName = dayNameFor(viewYear, viewMonth, selectedDay);
    const daySlots = weeklyAvailability.filter((a) => a.day_of_week === dayName && a.is_active);
    return buildSlotsForDay(daySlots, appointment?.duration_minutes || 30);
  }, [selectedDay, viewYear, viewMonth, weeklyAvailability, appointment]);

  // Fetch booked slots for the selected date
  useEffect(() => {
    if (!scheduleDate || !appointment?.doctor_id) {
      setTakenSlots(new Set());
      return;
    }
    let active = true;
    setLoadingSlots(true);
    setSelectedSlot(null);

    getAvailableSlots(appointment.doctor_id, scheduleDate)
      .then((booked) => {
        if (!active) return;
        const set = new Set();
        (booked || []).forEach((b) => {
          if (b.schedule_time) {
            const parts = b.schedule_time.split(":");
            set.add(`${pad(parts[0])}:${pad(parts[1])}:00`);
          }
        });
        setTakenSlots(set);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [scheduleDate, appointment]);

  if (!open || !appointment) return null;

  const todayDateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const nowTimeStr = `${pad(today.getHours())}:${pad(today.getMinutes())}:${pad(today.getSeconds())}`;
  const isPastSlot = (slot) => scheduleDate === todayDateStr && slot.start <= nowTimeStr;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!scheduleDate || !selectedSlot) {
      setError("Please select both a date and an available time slot.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await requestReschedule(appointment.id, {
        schedule_date: scheduleDate,
        schedule_time: selectedSlot.start,
        reason: reason.trim(),
      });
      onSuccess(updated);
      onClose();
    } catch (err) {
      setError(err.message || "Failed to submit reschedule request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 sm:p-6">
      <div className="w-full max-w-3xl rounded-xl bg-white text-zinc-900 border border-zinc-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 sm:px-6 border-b border-zinc-200 bg-white">
          <div className="flex items-center gap-3">
            <div className="h-6 w-1 bg-zinc-900 rounded-xs" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-950">
                Reschedule Consultation
              </h2>
              <p className="text-[11px] font-mono text-zinc-500 uppercase tracking-tight">
                {doctorName || "Doctor"} {appointment.consultation_type ? `// ${appointment.consultation_type}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 transition"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Current Slot Info Bar */}
        <div className="border-b border-zinc-200 bg-zinc-50/80 px-5 py-2.5 sm:px-6 text-[11px] font-mono text-zinc-600 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold uppercase tracking-wider text-zinc-500">Current Slot:</span>
            <span className="inline-flex items-center gap-1 font-medium text-zinc-800">
              <Calendar size={12} className="text-zinc-400" />
              {formatShortDate(appointment.schedule_date)}
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-zinc-800">
              <Clock size={12} className="text-zinc-400" />
              {formatTime(appointment.schedule_time)}
            </span>
            <span className="text-zinc-400">({appointment.duration_minutes || 30} min)</span>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Escrow Maintained · ₱0.00 Extra Fee
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {error && (
            <div className="mb-4 rounded border border-red-200 bg-red-50/70 p-3 text-xs text-red-700 font-mono">
              [ERROR] {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Column 1: Doctor Calendar */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                  01 // SELECT DATE
                </span>
                {loadingDoctor && (
                  <span className="text-[10px] font-mono text-zinc-400 flex items-center gap-1">
                    <Loader2 size={10} className="animate-spin" /> Loading
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-zinc-200 bg-zinc-50/40 p-3.5">
                {/* Month navigation */}
                <div className="flex items-center justify-between pb-3 mb-2 border-b border-zinc-200">
                  <button
                    type="button"
                    onClick={() => changeMonth(-1)}
                    className="p-1 rounded text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 transition"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-900 font-mono">
                    {MONTHS[viewMonth]} {viewYear}
                  </span>
                  <button
                    type="button"
                    onClick={() => changeMonth(1)}
                    className="p-1 rounded text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 transition"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>

                {/* Day Grid */}
                <table className="w-full text-center text-xs border-collapse table-fixed">
                  <thead>
                    <tr>
                      {DOW_LABELS.map((d) => (
                        <th key={d} className="pb-2 text-[10px] font-mono font-semibold text-zinc-400">
                          {d}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((day, ci) => {
                          const disabled = isPastDay(day);
                          const available = !disabled && isAvailableDay(day);
                          const isSelected = !disabled && day === selectedDay;

                          return (
                            <td key={ci} className="py-1">
                              {day ? (
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => {
                                    setSelectedDay(day);
                                    setSelectedSlot(null);
                                  }}
                                  className={`relative h-8 w-8 mx-auto rounded text-xs font-mono transition flex flex-col items-center justify-center ${
                                    isSelected
                                      ? "bg-zinc-900 text-white font-bold shadow-xs"
                                      : disabled
                                      ? "text-zinc-300 cursor-not-allowed"
                                      : available
                                      ? "text-zinc-900 font-semibold hover:bg-zinc-200/70 cursor-pointer"
                                      : "text-zinc-600 hover:bg-zinc-100 cursor-pointer"
                                  }`}
                                >
                                  <span>{day}</span>
                                  {available && !isSelected && (
                                    <span className="absolute bottom-1 h-1 w-1 rounded-full bg-emerald-600" />
                                  )}
                                </button>
                              ) : (
                                <span className="block h-8 w-8" />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Legend */}
                <div className="mt-3 pt-2.5 border-t border-zinc-200 flex items-center justify-between text-[10px] font-mono text-zinc-500">
                  <div className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                    <span>Doctor Available</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-zinc-300" />
                    <span>Unavailable</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Column 2: Time Slots & Notes */}
            <div className="flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                    02 // SELECT TIME SLOT
                  </span>
                  {selectedDay && (
                    <span className="text-[10px] font-mono text-zinc-600 font-medium">
                      {formatShortDate(scheduleDate)}
                    </span>
                  )}
                </div>

                {!selectedDay ? (
                  <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50/50 p-6 text-center text-xs font-mono text-zinc-400">
                    AWAITING DATE SELECTION
                    <p className="mt-1 text-[11px] font-sans text-zinc-500">
                      Click an active date on the calendar to view available consultation slots.
                    </p>
                  </div>
                ) : loadingSlots ? (
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50/50 p-6 text-center text-xs font-mono text-zinc-500 flex items-center justify-center gap-2">
                    <Loader2 size={14} className="animate-spin text-zinc-700" />
                    RETRIEVING OPEN SLOTS...
                  </div>
                ) : slotsForSelectedDay.length === 0 ? (
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50/50 p-5 text-center text-xs font-mono text-zinc-500">
                    NO OPERATING HOURS ON THIS DAY
                    <p className="mt-1 text-[11px] font-sans text-zinc-400">
                      Doctor is not scheduled on this day of the week. Please select another date.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                    {slotsForSelectedDay.map((slot) => {
                      const isTaken = takenSlots.has(slot.start);
                      const isPast = !isTaken && isPastSlot(slot);
                      const isDisabled = isTaken || isPast;
                      const isSelected = selectedSlot?.start === slot.start;

                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={isDisabled}
                          onClick={() => setSelectedSlot(slot)}
                          className={`rounded border px-2.5 py-2 text-left font-mono text-xs transition flex flex-col justify-center ${
                            isSelected
                              ? "border-zinc-900 bg-zinc-900 text-white font-semibold shadow-xs"
                              : isDisabled
                              ? "border-zinc-200 bg-zinc-100 text-zinc-400 cursor-not-allowed opacity-60 line-through"
                              : "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50 cursor-pointer"
                          }`}
                        >
                          <span className="font-medium">{formatTime(slot.start)}</span>
                          <span className={`text-[10px] mt-0.5 ${isSelected ? "text-zinc-300" : "text-zinc-500"}`}>
                            {isTaken ? "Booked" : isPast ? "Expired" : "Available"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Reason input */}
              <div className="mt-4 pt-3 border-t border-zinc-200">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  03 // REASON (OPTIONAL)
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  maxLength={300}
                  placeholder="Reason for reschedule (e.g. Work conflict, medical priority)..."
                  className="w-full rounded border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-zinc-200 bg-zinc-50 px-5 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[11px] font-mono text-zinc-500">
            {selectedSlot && scheduleDate ? (
              <span className="text-zinc-800 font-semibold">
                REQUESTING: {formatShortDate(scheduleDate)} @ {formatTime(selectedSlot.start)}
              </span>
            ) : (
              <span>SELECT DATE & SLOT TO PROCEED</span>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-700 hover:bg-zinc-100 transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || !scheduleDate || !selectedSlot}
              className="rounded bg-zinc-900 px-5 py-2 text-xs font-semibold uppercase tracking-wider text-white hover:bg-black transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? "Submitting…" : "Confirm Reschedule"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


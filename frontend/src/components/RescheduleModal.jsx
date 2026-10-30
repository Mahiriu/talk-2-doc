import { useState, useEffect, useMemo } from "react";
import { ChevronLeft, ChevronRight, X, Loader2, Calendar, Clock, AlertCircle } from "lucide-react";
import { getDoctorAvailability, proposeReschedule } from "../api/doctorAppointmentHandler";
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

// `asDoctor`: the doctor proposes the new time (the patient then accepts or
// declines it) instead of the patient requesting one.
function RescheduleModalDialog({ appointment, doctorName, onClose, onSuccess, asDoctor = false }) {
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
  const [takenSlots, setTakenSlots] = useState(() => new Set());
  // Times another patient is paying for right now (not booked yet).
  const [heldSlots, setHeldSlots] = useState(() => new Set());
  const [loadingDoctor, setLoadingDoctor] = useState(true);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Load doctor availability
  useEffect(() => {
    let active = true;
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
  }, [appointment.doctor_id]);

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

  // Fetch booked slots when a date is selected
  useEffect(() => {
    if (!scheduleDate || !appointment?.doctor_id) {
      return;
    }
    let active = true;
    getAvailableSlots(appointment.doctor_id, scheduleDate)
      .then((booked) => {
        if (!active) return;
        const set = new Set();
        const held = new Set();
        (booked || []).forEach((b) => {
          if (b.schedule_time) {
            const parts = b.schedule_time.split(":");
            (b.held ? held : set).add(`${pad(parts[0])}:${pad(parts[1])}:00`);
          }
        });
        setTakenSlots(set);
        setHeldSlots(held);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [scheduleDate, appointment.doctor_id]);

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
      const submit = asDoctor ? proposeReschedule : requestReschedule;
      const updated = await submit(appointment.id, {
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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 sm:p-6">
      <div className="w-full max-w-3xl rounded-2xl bg-white text-slate-800 border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 sm:px-6 border-b border-slate-100 bg-white">
          <div className="flex items-center gap-3">
            <div className="h-6 w-1.5 bg-[#2bb673] rounded-full" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                {asDoctor ? "Propose a New Time" : "Reschedule Consultation"}
              </h2>
              {/* The concern can be long: two lines here, all of it on hover. */}
              <p
                className="line-clamp-2 text-xs text-slate-500 [overflow-wrap:anywhere]"
                title={appointment.consultation_type || undefined}
              >
                {doctorName || "Doctor"}
                {appointment.consultation_type ? ` • ${appointment.consultation_type}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Current Slot Info Bar */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 sm:px-6 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-500">Current Slot:</span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
              <Calendar size={13} className="text-[#2bb673]" />
              {formatShortDate(appointment.schedule_date)}
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
              <Clock size={13} className="text-[#2bb673]" />
              {formatTime(appointment.schedule_time)}
            </span>
            <span className="text-slate-400">({appointment.duration_minutes || 30} mins)</span>
          </div>
          <div className="text-xs text-slate-500 font-medium">
            No additional reschedule fee
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 bg-slate-50/30">
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Column 1: Doctor Calendar */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between">
              <div>
                {/* Month navigation */}
                <div className="flex items-center justify-between gap-2 mb-4">
                  <button
                    type="button"
                    onClick={() => changeMonth(-1)}
                    className="p-1 text-slate-400 hover:text-slate-600 transition cursor-pointer"
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">
                      {MONTHS[viewMonth]} {viewYear}
                    </span>
                    {loadingDoctor && (
                      <Loader2 size={13} className="animate-spin text-[#2bb673]" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => changeMonth(1)}
                    className="p-1 text-slate-400 hover:text-slate-600 transition cursor-pointer"
                    aria-label="Next month"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>

                {/* Day Grid */}
                <table className="w-full text-center text-xs border-collapse">
                  <thead>
                    <tr>
                      {DOW_LABELS.map((d) => (
                        <th key={d} className="pb-2 font-semibold text-[#2bb673]">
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
                                    setTakenSlots(new Set());
                                    setLoadingSlots(true);
                                  }}
                                  className={`h-7 w-7 rounded-md text-xs transition active:brightness-90 ${
                                    isSelected
                                      ? "bg-[#2bb673] text-white font-bold shadow-xs"
                                      : available
                                      ? "bg-[#dcfce7] text-[#199e62] font-semibold hover:brightness-95 cursor-pointer"
                                      : disabled
                                      ? "text-slate-300 cursor-not-allowed"
                                      : "text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  }`}
                                >
                                  {day}
                                </button>
                              ) : (
                                <span className="block h-7 w-7" />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Legend */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex gap-2 text-xs">
                <span className="rounded-md px-3 py-1 bg-[#dcfce7] text-[#199e62] font-medium">
                  Available
                </span>
                <span className="rounded-md px-3 py-1 bg-slate-100 text-slate-400">
                  Unavailable
                </span>
              </div>
            </div>

            {/* Column 2: Time Slots & Notes */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between">
              <div>
                <p className="text-sm font-semibold mb-3 text-slate-800">Time:</p>

                <div className="space-y-2 overflow-y-auto max-h-56 pr-1">
                  {!selectedDay ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Select an available date to see open times.
                    </p>
                  ) : loadingSlots ? (
                    <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                      <Loader2 size={16} className="animate-spin text-[#2bb673]" />
                      <span>Loading available times...</span>
                    </div>
                  ) : slotsForSelectedDay.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      No time slots available on this date.
                    </p>
                  ) : (
                    slotsForSelectedDay.map((slot) => {
                      const isTaken = takenSlots.has(slot.start);
                      const isHeld = !isTaken && heldSlots.has(slot.start);
                      const isPast = !isTaken && !isHeld && isPastSlot(slot);
                      const isCurrentSlot =
                        scheduleDate === appointment.schedule_date &&
                        slot.start.slice(0, 5) === appointment.schedule_time.slice(0, 5);
                      const isDisabled = isTaken || isHeld || isPast || isCurrentSlot;
                      const isChecked = selectedSlot?.start === slot.start;

                      let statusText = "Available";
                      if (isCurrentSlot) statusText = "Current slot";
                      else if (isTaken) statusText = "Already booked";
                      else if (isHeld) statusText = "On hold";
                      else if (isPast) statusText = "Schedule Time Passed";

                      return (
                        <label
                          key={slot.start}
                          className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs border transition ${
                            isDisabled
                              ? "border-slate-200 bg-slate-50/70 opacity-60 cursor-not-allowed"
                              : isChecked
                              ? "border-[#2bb673] bg-[#dcfce7]/30 text-slate-800 cursor-pointer shadow-xs"
                              : "border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <input
                              type="radio"
                              name="reschedule_timeslot"
                              disabled={isDisabled}
                              checked={isChecked}
                              onChange={() => setSelectedSlot(slot)}
                              className="accent-[#2bb673] cursor-pointer"
                            />
                            <span className="font-medium text-slate-800">{slot.label}</span>
                          </span>
                          <span
                            className={`text-[0.6875rem] font-medium ${
                              isDisabled ? "text-red-500" : "text-[#2bb673]"
                            }`}
                          >
                            {statusText}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Reason input */}
              <div className="mt-4 pt-3 border-t border-slate-100">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {asDoctor ? "Message to the patient (Optional)" : "Reason for Reschedule (Optional)"}
                </label>
                {asDoctor && (
                  <p className="mb-1.5 text-[0.6875rem] text-slate-500">
                    The patient can accept the new time or decline it for a full refund. If they don&apos;t answer before
                    either time arrives, the booking is cancelled and refunded.
                  </p>
                )}
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  maxLength={300}
                  placeholder="e.g. Work conflict, medical priority..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#2bb673] focus:ring-1 focus:ring-[#2bb673] focus:outline-none transition resize-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 bg-white px-5 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            {selectedSlot && scheduleDate ? (
              <span>
                Selected: <strong className="text-slate-800 font-semibold">{formatShortDate(scheduleDate)}</strong> at{" "}
                <strong className="text-slate-800 font-semibold">
                  {selectedSlot.label || formatTime(selectedSlot.start)}
                </strong>
              </span>
            ) : (
              <span className="text-slate-400">Select a date and timeframe to continue</span>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || !scheduleDate || !selectedSlot}
              className="rounded-lg bg-[#2bb673] hover:bg-[#199e62] px-5 py-2 text-xs font-semibold text-white transition active:brightness-90 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer"
            >
              {submitting ? "Submitting…" : asDoctor ? "Send Proposal" : "Confirm Reschedule"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RescheduleModal({ open, appointment, doctorName, onClose, onSuccess, asDoctor = false }) {
  if (!open || !appointment) return null;

  return (
    <RescheduleModalDialog
      key={appointment.id}
      appointment={appointment}
      doctorName={doctorName}
      asDoctor={asDoctor}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}

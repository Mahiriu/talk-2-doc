import { useState, useEffect } from "react";
import { Calendar, Clock, X, AlertCircle } from "lucide-react";
import { getDoctorAvailability } from "../api/doctorAppointmentHandler";
import { getAvailableSlots, requestReschedule } from "../api/patientAppointmentHandler";

const pad = (n) => String(n).padStart(2, "0");

function formatTime(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(Number(h), Number(m ?? 0), 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function getDayOfWeek(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
}

function buildSlots(availabilityForDay) {
  const out = [];
  availabilityForDay.forEach((slot) => {
    const durationMinutes = slot.session_length_minutes || 30;
    const [sh, sm] = slot.start_time.split(":").map(Number);
    const [eh, em] = slot.end_time.split(":").map(Number);
    let cur = sh * 60 + sm;
    const end = eh * 60 + em;
    while (cur + durationMinutes <= end) {
      const next = cur + durationMinutes;
      const start = `${pad(Math.floor(cur / 60))}:${pad(cur % 60)}:00`;
      out.push(start);
      cur = next;
    }
  });
  return [...new Set(out)].sort();
}

export default function RescheduleModal({ open, appointment, doctorName, onClose, onSuccess }) {
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedTime, setSelectedTime] = useState("");
  const [reason, setReason] = useState("");
  const [weeklyAvailability, setWeeklyAvailability] = useState([]);
  const [bookedTimes, setBookedTimes] = useState(new Set());
  const [loadingDoctor, setLoadingDoctor] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const todayStr = new Date().toISOString().split("T")[0];

  useEffect(() => {
    if (!open || !appointment?.doctor_id) return;
    let active = true;
    setSelectedDate("");
    setSelectedTime("");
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
        setError(err.message || "Failed to load doctor availability.");
      })
      .finally(() => {
        if (active) setLoadingDoctor(false);
      });

    return () => {
      active = false;
    };
  }, [open, appointment]);

  // When date changes, fetch booked slots
  useEffect(() => {
    if (!selectedDate || !appointment?.doctor_id) {
      setBookedTimes(new Set());
      return;
    }
    let active = true;
    setLoadingSlots(true);
    setSelectedTime("");

    getAvailableSlots(appointment.doctor_id, selectedDate)
      .then((booked) => {
        if (!active) return;
        const set = new Set();
        (booked || []).forEach((b) => {
          // Normalize to HH:MM:00
          if (b.schedule_time) {
            const parts = b.schedule_time.split(":");
            set.add(`${pad(parts[0])}:${pad(parts[1])}:00`);
          }
        });
        setBookedTimes(set);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [selectedDate, appointment]);

  if (!open || !appointment) return null;

  // Filter slots for selected day of week
  const dayName = selectedDate ? getDayOfWeek(selectedDate) : null;
  const matchingAvail = weeklyAvailability.filter(
    (a) => a.day_of_week === dayName && a.is_active
  );
  const generatedSlots = buildSlots(matchingAvail);

  // Filter out booked slots and past slots for today
  const now = new Date();
  const nowTimeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const isToday = selectedDate === todayStr;

  const availableSlots = generatedSlots.filter((slot) => {
    if (bookedTimes.has(slot)) return false;
    if (isToday && slot <= nowTimeStr) return false;
    return true;
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDate || !selectedTime) {
      setError("Please select both a date and time slot.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await requestReschedule(appointment.id, {
        schedule_date: selectedDate,
        schedule_time: selectedTime,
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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl sm:p-7 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">Request Reschedule</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              With {doctorName || "Doctor"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-lg p-1"
          >
            <X size={20} />
          </button>
        </div>

        {/* Current appointment details */}
        <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
          <p className="font-semibold text-slate-700 mb-1">Current Appointment</p>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Calendar size={13} className="text-slate-400" />
              {formatShortDate(appointment.schedule_date)}
            </span>
            <span className="flex items-center gap-1">
              <Clock size={13} className="text-slate-400" />
              {formatTime(appointment.schedule_time)}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Select New Date
            </label>
            <input
              type="date"
              min={todayStr}
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
            />
          </div>

          {selectedDate && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Select Time Slot
              </label>
              {loadingSlots ? (
                <p className="text-xs text-slate-500 py-2">Loading available slots…</p>
              ) : matchingAvail.length === 0 ? (
                <p className="text-xs text-amber-600 py-1">
                  Doctor has no scheduled hours on this day of the week. Please pick another date.
                </p>
              ) : availableSlots.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">
                  No available time slots remaining on this date. Please pick another date.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 max-h-36 overflow-y-auto p-1 border border-slate-100 rounded-lg">
                  {availableSlots.map((slot) => {
                    const isSelected = selectedTime === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setSelectedTime(slot)}
                        className={`rounded-lg px-2 py-1.5 text-xs font-medium transition text-center ${
                          isSelected
                            ? "bg-teal-600 text-white font-semibold"
                            : "bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200"
                        }`}
                      >
                        {formatTime(slot)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Reason for Reschedule <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder="e.g., Conflict in schedule, need a later time slot..."
              className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
            />
          </div>

          {/* Reschedule policy reminder */}
          <div className="flex items-start gap-2 rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900">
            <AlertCircle size={15} className="text-teal-700 shrink-0 mt-0.5" />
            <div className="text-[11px] leading-relaxed">
              <p className="font-medium">No additional charge ($0 fee)</p>
              <p className="text-teal-800">
                Your payment remains valid. Your current slot stays confirmed until your doctor approves this new time.
              </p>
            </div>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedDate || !selectedTime}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? "Submitting…" : "Request Reschedule"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

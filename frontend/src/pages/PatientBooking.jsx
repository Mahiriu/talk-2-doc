import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  UploadCloud,
  Loader2,
  CreditCard,
  Wallet,
  Banknote,
  User,
} from "lucide-react";

import { getCurrentUser, saveUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { resolveMediaUrl } from "../api/axios";
import { getDoctorById, getDoctorAvailability, getDoctorRates, updateAppointmentStatus } from "../api/doctorAppointmentHandler";
import { bookAppointment, getAvailableSlots, getCancellationStatus } from "../api/patientAppointmentHandler";
import { startCheckout, getDoctorPaymentMethods } from "../api/paymentHandler";
import { updateMyPatientProfile } from "../api/patientProfileHandler";
import { isValidPhone } from "../utils/validators";
import StatusModal from "../components/StatusModal";
import Navbar from "../components/Navbar";
import DatePicker from "../components/DatePicker";

const Colors = {
  headerBg: "#d9ebef",
  green: "#2bb673",
  greenDeep: "#199e62",
  blue: "#658fea",
  blueHover: "#5179de",
  red: "#e23d3d",
  ink: "#1f2937",
  muted: "#6b7280",
  faint: "#9ca3af",
  panelBorder: "#eef0f2",
};

// Icons per backend method key (gcash/maya/bank) — the actual set of
// methods, labels, and which ones are enabled always comes from
// getDoctorPaymentMethods(doctorId), since that's per-doctor (configured in
// their Settings > My Earnings > Preferred Payment Methods). This map is
// purely cosmetic.
const METHOD_ICONS = { gcash: Wallet, maya: CreditCard, bank: Banknote };

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

// Keys takenSlots by date+time (not time alone) so a slot taken on one date
// doesn't get mistaken for a taken slot on a different date that happens to
// share the same time-of-day.
const slotKey = (date, time) => `${date}|${time}`;

const pad = (n) => String(n).padStart(2, "0");
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const formatPeso = (amount) => `₱${Number(amount || 0).toLocaleString()}`;

function formatLongDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function formatTime(hhmmss) {
  if (!hhmmss) return "";
  const [h, m] = hhmmss.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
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

// Slices a doctor's availability windows for one weekday into bookable
// chunks, each the length of that day's session_length_minutes with the
// doctor's configured buffer_minutes spacing between them.
function buildSlotsForDay(slotsForDay) {
  const out = [];
  slotsForDay.forEach((slot) => {
    const durationMinutes = slot.session_length_minutes || 30;
    const bufferMinutes = Number(slot.buffer_minutes) || 0;
    const [sh, sm] = slot.start_time.split(":").map(Number);
    const [eh, em] = slot.end_time.split(":").map(Number);
    let cur = sh * 60 + sm;
    const end = eh * 60 + em;
    while (cur + durationMinutes <= end) {
      const next = cur + durationMinutes;
      const start = `${pad(Math.floor(cur / 60))}:${pad(cur % 60)}:00`;
      const stop = `${pad(Math.floor(next / 60))}:${pad(next % 60)}:00`;
      out.push({ start, end: stop, label: `${formatTime(start)} – ${formatTime(stop)}` });
      cur = next + bufferMinutes;
    }
  });
  const seen = new Set();
  return out
    .filter((s) => (seen.has(s.start) ? false : seen.add(s.start)))
    .sort((a, b) => a.start.localeCompare(b.start));
}

function summarizeAvailability(availability) {
  if (!availability.length) return { days: "No availability set", hours: "" };
  const days = [...new Set(availability.map((a) => a.day_of_week))].sort(
    (a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b)
  );
  const isWeekdaysOnly =
    days.length === 5 && ["monday", "tuesday", "wednesday", "thursday", "friday"].every((d) => days.includes(d));
  const dayText = days.length === 7 ? "Every day" : isWeekdaysOnly ? "Monday to Friday" : days.map(capitalize).join(", ");
  const minStart = [...availability.map((a) => a.start_time)].sort()[0];
  const maxEnd = [...availability.map((a) => a.end_time)].sort().slice(-1)[0];
  return { days: dayText, hours: `${formatTime(minStart)} - ${formatTime(maxEnd)}` };
}

// Doctors without a profile picture (or whose photo URL fails to load) get a
// generic person icon instead of a photo; object-contain (rather than cover)
// keeps a real photo from being cropped inside the fixed-size box.
function DoctorPhoto({ photo, name }) {
  const [errored, setErrored] = useState(false);
  const showIcon = !photo || errored;

  return (
    <div className="w-full h-48 sm:h-56 flex items-center justify-center rounded-xl bg-slate-100 mb-4 overflow-hidden">
      {showIcon ? (
        <User size={48} className="text-slate-400" />
      ) : (
        <img
          src={photo}
          alt={name}
          onError={() => setErrored(true)}
          className="w-full h-full object-contain"
        />
      )}
    </div>
  );
}

function DoctorCard({ doctor }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6">
      <DoctorPhoto photo={doctor.photo} name={doctor.name} />
      <h1 className="text-lg font-bold">{doctor.name}</h1>
      <p className="text-sm font-semibold mb-4" style={{ color: Colors.muted }}>
        {doctor.credentials}
      </p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <p className="font-semibold">Specialty</p>
          <p className="text-slate-400">{doctor.specialty}</p>
        </div>
        <div>
          <p className="font-semibold">Experience</p>
          <p className="text-slate-400">
            {doctor.experience != null ? `${doctor.experience} years` : "—"}
          </p>
        </div>
        {doctor.subspecialty && (
          <div className="col-span-2">
            <p className="font-semibold">Subspecialty</p>
            <p className="text-slate-400">{doctor.subspecialty}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function useFilePreview(file) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file || !file.type?.startsWith("image/")) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview;
}

export default function PatientBooking() {
  // Guests can browse doctors freely, but booking requires an account —
  // send a logged-out visitor to register instead of the generic login page.
  useRoleGuard(["patient"], "/login", { guestRedirectTo: "/patient-register" });
  const navigate = useNavigate();
  const location = useLocation();
  const passedDoctor = location.state?.doctor;

  const [step, setStep] = useState(1);

  const doctorId = passedDoctor?.id;
  const user = getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";

  // Step 1: real availability + rates fetched from the backend.
  const [doctorDetail, setDoctorDetail] = useState(null);
  const [availability, setAvailability] = useState([]);
  const [rates, setRates] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [loadingDoctor, setLoadingDoctor] = useState(Boolean(doctorId));
  const [loadError, setLoadError] = useState("");

  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDay, setSelectedDay] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [takenSlots, setTakenSlots] = useState(new Set());
  const [bookedSlotsList, setBookedSlotsList] = useState([]);

  // Step 2: concern is sent to the backend as consultation_type (the doctor's
  // "reason for visit" data); attachment is still UI-only for now.
  const [concern, setConcern] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [agree, setAgree] = useState(false);
  const fileInputRef = useRef(null);
  const attachmentPreview = useFilePreview(attachment);

  // Date of birth/sex/phone pre-fill from the patient's profile when
  // available, but stay editable here since the profile may not have them
  // on file yet. Phone is required — GCash/GrabPay/Maya on PayMongo's
  // checkout page all need one to complete payment, and until now nothing
  // in this app actually enforced having one on file.
  const [dob, setDob] = useState(user?.date_of_birth || "");
  const [sex, setSex] = useState(user?.gender || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [phoneError, setPhoneError] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);

  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState("");
  const [confirmedAppointment, setConfirmedAppointment] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  // How many of the patient's 3 weekly cancellations (across every doctor)
  // are left — surfaced as an upfront warning if they've already run out, so
  // they know cancelling/refunding this booking won't be possible until it
  // refreshes, but it doesn't block them from booking anyway.
  const [cancellationStatus, setCancellationStatus] = useState(null);
  useEffect(() => {
    getCancellationStatus()
      .then(setCancellationStatus)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!doctorId) {
      setLoadingDoctor(false);
      return;
    }
    let active = true;
    setLoadingDoctor(true);
    setLoadError("");

    Promise.all([
      getDoctorById(doctorId).catch(() => null),
      getDoctorAvailability(doctorId),
      getDoctorRates(doctorId),
      getDoctorPaymentMethods(doctorId).catch(() => []),
    ])
      .then(([detail, avail, rts, methods]) => {
        if (!active) return;
        setDoctorDetail(detail);
        setAvailability(avail ?? []);
        setRates(rts ?? []);
        setPaymentMethods(methods ?? []);
      })
      .catch((err) => {
        if (active) setLoadError(err.message);
      })
      .finally(() => {
        if (active) setLoadingDoctor(false);
      });

    return () => {
      active = false;
    };
  }, [doctorId]);

  const doctor = useMemo(
    () => ({
      id: doctorId,
      name: doctorDetail ? `Dr. ${doctorDetail.first_name} ${doctorDetail.last_name}`.trim() : passedDoctor?.name || "Doctor",
      credentials: doctorDetail?.credentials || passedDoctor?.credentials || "MD",
      specialty: doctorDetail?.specialization || passedDoctor?.specialty || "General Medicine",
      subspecialty: passedDoctor?.subspecialty || "",
      experience: doctorDetail?.work_experience_years ?? passedDoctor?.experience ?? null,
      photo: doctorDetail?.profile_picture
        ? resolveMediaUrl(doctorDetail.profile_picture)
        : passedDoctor?.photo || "",
    }),
    [doctorDetail, passedDoctor, doctorId]
  );

  const cheapestRate = useMemo(() => {
    if (!rates.length) return null;
    return [...rates].sort((a, b) => a.rate_amount - b.rate_amount)[0];
  }, [rates]);

  const availableWeekdays = useMemo(() => new Set(availability.map((a) => a.day_of_week)), [availability]);
  const summary = useMemo(() => summarizeAvailability(availability), [availability]);
  const rows = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const todayAtMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  // Any future date can be picked on the calendar; whether the doctor is
  // actually available that day only determines styling and which time
  // slots show up — booking itself is blocked by the lack of slots, not by
  // disabling the date.
  const isPastDay = (day) => {
    if (!day) return true;
    const cellDate = new Date(viewYear, viewMonth, day);
    return cellDate < todayAtMidnight;
  };

  const isAvailableDay = (day) => {
    if (!day) return false;
    return availableWeekdays.has(dayNameFor(viewYear, viewMonth, day));
  };

  const slotsForSelectedDay = useMemo(() => {
    if (!selectedDay) return [];
    const dayName = dayNameFor(viewYear, viewMonth, selectedDay);
    const daySlots = availability.filter((a) => a.day_of_week === dayName && a.is_active);
    return buildSlotsForDay(daySlots);
  }, [selectedDay, viewYear, viewMonth, availability]);

  const changeMonth = (delta) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    setViewMonth(m);
    setViewYear(y);
    setSelectedDay(null);
    setSelectedSlot(null);
  };

  const scheduleDate = selectedDay ? `${viewYear}-${pad(viewMonth + 1)}-${pad(selectedDay)}` : null;

  // Only matters when the selected day is today — any other day is either
  // fully in the future (nothing to gray out) or already blocked by
  // isPastDay on the calendar itself.
  const todayDateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const nowTimeStr = `${pad(today.getHours())}:${pad(today.getMinutes())}:${pad(today.getSeconds())}`;
  const isPastSlot = (slot) => scheduleDate === todayDateStr && slot.start <= nowTimeStr;

  // Proactively marks slots already taken for this doctor on this date, so
  // they show as "Already booked" before the patient ever tries to book one
  // (the 409-catch path below still adds to this set as a fallback).
  useEffect(() => {
    if (!doctorId || !scheduleDate) return;
    let active = true;
    getAvailableSlots(doctorId, scheduleDate)
      .then((booked) => {
        if (!active) return;
        const list = booked ?? [];
        setBookedSlotsList(list);
        setTakenSlots((prev) => {
          const next = new Set(prev);
          list.forEach((b) => next.add(slotKey(scheduleDate, b.schedule_time)));
          return next;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [doctorId, scheduleDate]);

  // Only writes back to the profile when the number actually changed, so
  // re-opening this step repeatedly doesn't spam PATCH requests. The saved
  // phone is what start_checkout() later reads to fill in PayMongo's
  // billing.phone, so this has to land before payment, not just locally.
  const handleContinueFromDetails = async () => {
    if (!isValidPhone(phone)) {
      setPhoneError("Please enter a valid phone number (e.g. 09123456789).");
      return;
    }
    setPhoneError("");
    if (phone.trim() !== (user?.phone || "").trim()) {
      setSavingDetails(true);
      try {
        const updated = await updateMyPatientProfile({ phone: phone.trim() });
        saveUser({ ...user, phone: updated.phone });
      } catch (err) {
        setPhoneError(err.message);
        setSavingDetails(false);
        return;
      }
      setSavingDetails(false);
    }
    setStep(3);
  };

  const bookingFee = cheapestRate?.rate_amount ?? 0;

  const handleBook = async (paymentMethod) => {
    if (booking) return;
    if (!selectedSlot || !cheapestRate || !doctorId) {
      setBookError(
        !cheapestRate
          ? "This doctor hasn't set a consultation fee yet, so booking isn't available right now."
          : "Please select a date and time before choosing a payment method."
      );
      return;
    }
    setBooking(true);
    setBookError("");
    setSelectedPaymentMethod(paymentMethod);
    try {
      // Reuse the appointment from a previous attempt (e.g. the patient
      // picked a different payment method after checkout failed) instead of
      // creating a duplicate booking every time this runs.
      let appt = confirmedAppointment;
      if (!appt) {
        appt = await bookAppointment({
          doctor_id: doctorId,
          consultation_rate_id: cheapestRate.id,
          consultation_type: concern.trim().slice(0, 100),
          schedule_date: scheduleDate,
          schedule_time: selectedSlot.start,
        });
        setConfirmedAppointment(appt);
      }
      const { checkout_url } = await startCheckout(appt.id);
      window.location.href = checkout_url;
    } catch (err) {
      setBookError(err.message);
      if (/booked|conflict|available/i.test(err.message)) {
        setTakenSlots((prev) => new Set(prev).add(slotKey(scheduleDate, selectedSlot.start)));
        setSelectedSlot(null);
        setStep(1);
      }
    } finally {
      setBooking(false);
    }
  };

  // handleBook creates the appointment (status "pending_payment") before the
  // patient ever pays, so if they back out of the wizard afterwards — e.g.
  // checkout failed and they retreat instead of retrying — that row must be
  // cancelled here, or it's left orphaned in the DB with no way for the
  // patient to see or cancel it themselves (pending_payment is hidden from
  // "My Appointments"). Every Back button in the wizard routes through this.
  const goBack = async (leave) => {
    if (cancelling) return;
    const appt = confirmedAppointment;
    if (!appt) {
      leave();
      return;
    }
    setCancelling(true);
    setConfirmedAppointment(null);
    setSelectedPaymentMethod(null);
    setBookError("");
    try {
      await updateAppointmentStatus(appt.id, {
        status: "cancelled",
        reason: "Patient went back before completing payment",
      });
    } catch {
      // Already cancelled/expired/paid by the time we got here — nothing
      // more to do; the important part is we never reuse this appt.id again.
    } finally {
      setCancelling(false);
      leave();
    }
  };

  if (!doctorId) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 text-center px-4">
        <p className="text-slate-600">No doctor was selected for booking.</p>
        <Link to="/patient-overview" className="text-sm font-semibold" style={{ color: Colors.green }}>
          Browse doctors
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      <Navbar active="dashboard" />

      {/* ===================== MAIN ===================== */}
      <main className="flex-1 bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          {step === 1 && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => goBack(() => navigate(-1))}
              className="mb-5 inline-flex items-center gap-1 text-sm font-medium disabled:opacity-40"
              style={{ color: Colors.green }}
            >
              <ArrowLeft size={16} />
              Back
            </button>
          )}

          {loadError && (
            <p className="mb-4 text-sm" style={{ color: Colors.red }}>
              {loadError}
            </p>
          )}

          {cancellationStatus?.limit_reached && (
            <div
              className="mb-4 rounded-lg px-4 py-3 text-xs sm:text-sm"
              style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.red }}
            >
              You've used all {cancellationStatus.max} cancellations allowed this week. If you proceed with booking
              this appointment, you won't be able to cancel it or request a refund until your cancellations refresh
              on {formatLongDate(cancellationStatus.refreshes_at)}.
            </div>
          )}

          {step === 1 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <DoctorCard doctor={doctor} />

              <div className="lg:col-span-2 flex flex-col gap-5">
                {/* Book for as low as */}
                <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <Calendar size={18} style={{ color: Colors.green }} strokeWidth={2.2} />
                    <h3 className="font-semibold text-base">Book for as low as:</h3>
                  </div>
                  {loadingDoctor ? (
                    <p className="text-sm flex items-center gap-2" style={{ color: Colors.muted }}>
                      <Loader2 size={14} className="animate-spin" /> Loading doctor's schedule…
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-start gap-8">
                      <div>
                        <p className="text-xl font-bold">
                          {cheapestRate ? `₱${cheapestRate.rate_amount}` : "—"}
                        </p>
                        <p className="text-xs text-slate-400">
                          {cheapestRate?.duration_minutes ? `Fee (${cheapestRate.duration_minutes} mins)` : "Fee"}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm font-medium">{summary.days}</p>
                        <p className="text-xs text-slate-400">{summary.hours}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Calendar */}
                  <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <button type="button" onClick={() => changeMonth(-1)} className="p-1 text-slate-400 hover:text-slate-600">
                        <ChevronLeft size={18} />
                      </button>
                      <span className="text-sm font-semibold">
                        {MONTHS[viewMonth]} {viewYear}
                      </span>
                      <button type="button" onClick={() => changeMonth(1)} className="p-1 text-slate-400 hover:text-slate-600">
                        <ChevronRight size={18} />
                      </button>
                    </div>

                    <table className="w-full text-center text-xs border-collapse">
                      <thead>
                        <tr>
                          {DOW_LABELS.map((d) => (
                            <th key={d} className="pb-2 font-semibold" style={{ color: Colors.green }}>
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
                                      className="h-7 w-7 rounded-md text-xs transition active:brightness-90"
                                      style={{
                                        backgroundColor: isSelected
                                          ? Colors.green
                                          : available
                                          ? "#dcfce7"
                                          : "transparent",
                                        color: isSelected ? "#fff" : available ? Colors.greenDeep : disabled ? Colors.faint : Colors.ink,
                                        cursor: disabled ? "default" : "pointer",
                                      }}
                                    >
                                      {day}
                                    </button>
                                  ) : (
                                    ""
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="mt-4 flex gap-2 text-xs">
                      <span className="rounded-md px-3 py-1" style={{ backgroundColor: "#dcfce7", color: Colors.greenDeep }}>
                        Available
                      </span>
                      <span className="rounded-md px-3 py-1 bg-slate-100 text-slate-400">Unavailable</span>
                    </div>
                  </div>

                  {/* Time slots */}
                  <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col">
                    <p className="text-sm font-semibold mb-3">Time:</p>
                    <div className="flex-1 space-y-2 overflow-y-auto max-h-72">
                      {!selectedDay ? (
                        <p className="text-xs" style={{ color: Colors.muted }}>
                          Select an available date to see open times.
                        </p>
                      ) : slotsForSelectedDay.length === 0 ? (
                        <p className="text-xs" style={{ color: Colors.muted }}>
                          No time slots available on this date.
                        </p>
                      ) : (
                        slotsForSelectedDay.map((slot) => {
                          const isDirectTaken = takenSlots.has(slotKey(scheduleDate, slot.start));
                          const isOverlapTaken = bookedSlotsList.some((b) => {
                            const [bh, bm] = b.schedule_time.split(":").map(Number);
                            const bStart = bh * 60 + bm;
                            const bEnd = bStart + (b.duration_minutes || 30);
                            const [sh, sm] = slot.start.split(":").map(Number);
                            const [eh, em] = slot.end.split(":").map(Number);
                            const sStart = sh * 60 + sm;
                            const sEnd = eh * 60 + em;
                            return bStart < sEnd && sStart < bEnd;
                          });
                          const isTaken = isDirectTaken || isOverlapTaken;
                          const isPast = !isTaken && isPastSlot(slot);
                          const isDisabled = isTaken || isPast;
                          const isChecked = selectedSlot?.start === slot.start;
                          return (
                            <label
                              key={slot.start}
                              className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
                                isDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                              }`}
                              style={{ border: `1px solid ${Colors.panelBorder}` }}
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="timeslot"
                                  disabled={isDisabled}
                                  checked={isChecked}
                                  onChange={() => setSelectedSlot(slot)}
                                />
                                {slot.label}
                              </span>
                              <span style={{ color: isDisabled ? Colors.red : Colors.green }}>
                                {isTaken ? "Already booked" : isPast ? "Schedule Time Passed" : "Available"}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!selectedSlot}
                      onClick={() => setStep(2)}
                      className="mt-4 self-end rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                      style={{ backgroundColor: Colors.green }}
                    >
                      Continue
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <DoctorCard doctor={doctor} />

              <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm p-5 sm:p-6">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => goBack(() => setStep(1))}
                  className="mb-4 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium disabled:opacity-40"
                  style={{ color: Colors.green, borderColor: Colors.green }}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>

                <h2 className="text-lg font-bold">Patient Concern</h2>
                <p className="text-sm mb-5" style={{ color: Colors.muted }}>
                  Patient details are required for your medical record. Please fill in all the details below.
                </p>

                <label className="block text-sm font-medium mb-1.5">Describe your concern</label>
                <textarea
                  value={concern}
                  onChange={(e) => setConcern(e.target.value.slice(0, 100))}
                  rows={4}
                  maxLength={100}
                  placeholder="Tell the doctor what's going on…"
                  className="w-full rounded-lg border border-gray-200 bg-slate-50 px-3 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                />
                <p className="mt-1 text-right text-xs" style={{ color: Colors.muted }}>
                  {concern.length}/100
                </p>

                <div className="mt-5 mb-2">
                  <span className="block text-sm font-medium text-gray-800">Attach files (optional)</span>
                  <p className="mt-1 text-xs text-gray-500">You can upload documents or images such as:</p>
                  <ul className="list-inside list-disc mt-1 text-xs text-gray-500 space-y-0.5">
                    <li>Past prescriptions</li>
                    <li>Medical records or lab results</li>
                    <li>Photos of visible medical concerns (e.g., rashes or swelling)</li>
                  </ul>
                  <p className="mt-1.5 text-xs text-gray-400">Accepted formats: PDF, JPEG, PNG</p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 bg-slate-50 px-4 py-6 text-sm text-slate-400 transition hover:bg-slate-100"
                >
                  {attachment ? (
                    <span className="flex items-center gap-2 text-slate-600">
                      {attachmentPreview && (
                        <img src={attachmentPreview} alt="preview" className="h-10 w-10 rounded object-cover" />
                      )}
                      {attachment.name}
                    </span>
                  ) : (
                    <>
                      <UploadCloud size={18} />
                      Upload here
                    </>
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept="image/*,.pdf"
                  onChange={(e) => setAttachment(e.target.files?.[0] || null)}
                />

                <div className="mt-6 rounded-lg p-4" style={{ backgroundColor: "#f8fafc", border: `1px solid ${Colors.panelBorder}` }}>
                  <p className="text-xs font-semibold mb-3" style={{ color: Colors.muted }}>
                    Your details (automatically shared with the doctor)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <p><span className="font-medium">Name:</span> {displayName}</p>
                    <p><span className="font-medium">Email:</span> {user?.email || "—"}</p>

                    <label className="block">
                      <span className="block font-medium mb-1">Phone</span>
                      <input
                        type="tel"
                        maxLength={11}
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          setPhoneError("");
                        }}
                        placeholder="09XXXXXXXXX"
                        required
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                      />
                      <span className="mt-1 block text-xs" style={{ color: Colors.muted }}>
                        Required — GCash, GrabPay, and Maya need this to complete payment.
                      </span>
                    </label>

                    <label className="block">
                      <span className="block font-medium mb-1">Date of Birth</span>
                      <DatePicker
                        value={dob}
                        onChange={setDob}
                        label="Date of Birth"
                        maxDate={new Date().toISOString().slice(0, 10)}
                        triggerClassName="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                      />
                    </label>

                    <label className="block">
                      <span className="block font-medium mb-1">Sex</span>
                      <select
                        value={sex}
                        onChange={(e) => setSex(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                      >
                        <option value="">Select…</option>
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                  </div>
                </div>

                <label className="mt-5 flex items-start gap-2 text-xs" style={{ color: Colors.muted }}>
                  <input
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => setAgree(e.target.checked)}
                    className="mt-0.5"
                  />
                  I understand and agree to the{" "}
                  <a href="/ToS" target="_blank" className="underline" style={{ color: Colors.blue }}>
                    Terms and Conditions
                  </a>{" "}
                  and{" "}
                  <a href="/privacy-policy" target="_blank" className="underline" style={{ color: Colors.blue }}>
                    Privacy Policy
                  </a>
                  .
                </label>

                {phoneError && (
                  <p className="mt-3 text-sm" style={{ color: Colors.red }}>
                    {phoneError}
                  </p>
                )}

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    disabled={!agree || !dob || !sex || !concern.trim() || !phone.trim() || savingDetails}
                    onClick={handleContinueFromDetails}
                    className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                    style={{ backgroundColor: Colors.blue }}
                  >
                    {savingDetails && <Loader2 size={14} className="animate-spin" />}
                    {savingDetails ? "Saving…" : "Continue"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <DoctorCard doctor={doctor} />

              <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm p-5 sm:p-6">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => goBack(() => setStep(2))}
                  className="mb-5 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium disabled:opacity-40"
                  style={{ color: Colors.green, borderColor: Colors.green }}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>

                <h2 className="text-lg font-bold mb-4">Booking Fees</h2>

                <div className="rounded-lg border" style={{ borderColor: Colors.panelBorder }}>
                  <div
                    className="flex items-center justify-between px-4 py-3 text-sm border-b"
                    style={{ borderColor: Colors.panelBorder }}
                  >
                    <div>
                      <span>Booking Fee</span>
                      {cheapestRate?.duration_minutes && (
                        <span className="ml-1.5 text-xs text-slate-500 font-normal">
                          ({cheapestRate.duration_minutes}-min consultation)
                        </span>
                      )}
                    </div>
                    <span>{formatPeso(bookingFee)}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3 text-base font-bold">
                    <span>Total :</span>
                    <span>{formatPeso(bookingFee)}</span>
                  </div>
                </div>

                <p className="mt-4 text-xs" style={{ color: Colors.muted }}>
                  Your booking fee will be refunded in full if you cancel the appointment, or if the doctor does not
                  attend the consultation.
                </p>

                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="rounded-full px-10 py-2 text-sm font-semibold text-white transition active:brightness-90"
                    style={{ backgroundColor: Colors.green }}
                  >
                    Continue
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="mx-auto max-w-2xl w-full bg-white rounded-2xl shadow-sm p-5 sm:p-8">
              <button
                type="button"
                disabled={booking || cancelling}
                onClick={() => goBack(() => setStep(3))}
                className="mb-5 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium disabled:opacity-40"
                style={{ color: Colors.green, borderColor: Colors.green }}
              >
                <ArrowLeft size={14} />
                Back
              </button>

              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
                <h2 className="text-lg font-bold">Hello {displayName.split(" ")[0] || displayName}</h2>
                <span className="text-sm" style={{ color: Colors.muted }}>
                  {today.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
                </span>
              </div>
              <p className="text-sm mb-5" style={{ color: Colors.muted }}>
                To proceed with your booking for{" "}
                <span className="font-medium" style={{ color: Colors.blue }}>
                  {doctor.name}
                </span>
                , please select your preferred payment method below.
              </p>

              <div className="rounded-lg border p-4 mb-6" style={{ borderColor: Colors.panelBorder }}>
                <p className="text-xs font-semibold mb-3" style={{ color: Colors.muted }}>
                  Billing summary
                </p>
                <div
                  className="flex items-center justify-between text-sm pb-3 mb-3 border-b"
                  style={{ borderColor: Colors.panelBorder }}
                >
                  <div>
                    <span>Booking Fee</span>
                    {cheapestRate?.duration_minutes && (
                      <span className="ml-1.5 text-xs text-slate-500 font-normal">
                        ({cheapestRate.duration_minutes}-min consultation)
                      </span>
                    )}
                  </div>
                  <span>{formatPeso(bookingFee)}</span>
                </div>
                <div className="flex items-center justify-between text-base font-bold">
                  <span>Total :</span>
                  <span>{formatPeso(bookingFee)}</span>
                </div>
              </div>

              <p className="text-sm font-semibold mb-3">Payment Channel</p>
              {!cheapestRate && (
                <p className="mb-3 text-sm" style={{ color: Colors.red }}>
                  This doctor hasn't set a consultation fee yet, so booking isn't available right now.
                </p>
              )}
              {cheapestRate && !loadingDoctor && paymentMethods.length > 0 && paymentMethods.every((m) => !m.is_enabled) && (
                <p className="mb-3 text-sm" style={{ color: Colors.red }}>
                  This doctor hasn't set up any payment methods yet, so booking isn't available right now.
                </p>
              )}
              <div className="space-y-3">
                {loadingDoctor ? (
                  <p className="text-sm flex items-center gap-2" style={{ color: Colors.muted }}>
                    <Loader2 size={14} className="animate-spin" /> Loading payment options…
                  </p>
                ) : (
                  paymentMethods.map((method) => {
                    const Icon = METHOD_ICONS[method.method] || Wallet;
                    const isActive = booking && selectedPaymentMethod === method.method;
                    const disabled = booking || !cheapestRate || !method.is_enabled;
                    return (
                      <button
                        key={method.method}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleBook(method.method)}
                        className="flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                        style={{ borderColor: Colors.panelBorder }}
                      >
                        <Icon size={22} style={{ color: method.is_enabled ? Colors.green : Colors.faint }} />
                        <span className="flex-1">
                          <span className="block text-sm font-semibold" style={{ color: method.is_enabled ? Colors.ink : Colors.faint }}>
                            {method.label}
                          </span>
                          <span className="block text-xs" style={{ color: method.is_enabled ? Colors.muted : Colors.red }}>
                            {method.is_enabled ? `Pay with ${method.label}` : "Unavailable for this doctor."}
                          </span>
                        </span>
                        {isActive && <Loader2 size={16} className="animate-spin" style={{ color: Colors.green }} />}
                      </button>
                    );
                  })
                )}
              </div>

              {bookError && (
                <p className="mt-4 text-sm" style={{ color: Colors.red }}>
                  {bookError}
                </p>
              )}

              <div className="mt-6 space-y-2 text-xs" style={{ color: Colors.muted }}>
                <p>This is a secure payment step. Your payment details are encrypted and are never stored on our servers.</p>
                <p>
                  Please don't forget — your card provider may send you a One-Time PIN (OTP) to complete the payment.
                </p>
                <p>Please disregard this notice if you have already settled this bill.</p>
              </div>
            </div>
          )}

        </div>
      </main>

      <StatusModal
        open={booking}
        status="loading"
        title={confirmedAppointment ? "Redirecting to payment..." : "Booking your appointment..."}
        message={
          confirmedAppointment
            ? "Please wait while we take you to the secure payment page."
            : "Please wait while we confirm your slot."
        }
        accent={Colors.green}
      />
    </div>
  );
}

import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LayoutDashboard,
  User,
  MessageCircleMore,
  Bell,
  Menu,
  X,
  UploadCloud,
  CheckCircle2,
  Loader2,
  CreditCard,
  Wallet,
  Banknote,
  PartyPopper,
} from "lucide-react";

import Logo from "../assets/logo.png";
import { isAuthenticated, getCurrentUser } from "../api/authService";
import { getDoctorById, getDoctorAvailability, getDoctorRates } from "../api/doctorAppointmentHandler";
import { bookAppointment } from "../api/patientAppointmentHandler";
import { EXAMPLE_DOCTOR_ID } from "./PatientOverview";
import StatusModal from "../components/StatusModal";

// Mock availability/rates for the example doctor on the overview page, so the
// full booking flow can be demoed without a real doctor in the backend.
const EXAMPLE_AVAILABILITY = [
  { day_of_week: "monday", start_time: "09:00:00", end_time: "12:00:00", is_active: true },
  { day_of_week: "wednesday", start_time: "13:00:00", end_time: "17:00:00", is_active: true },
  { day_of_week: "friday", start_time: "09:00:00", end_time: "12:00:00", is_active: true },
];
const EXAMPLE_RATES = [
  { id: "example-rate", rate_amount: 500, duration_minutes: 30 },
];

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

// Flat platform fee added on top of the doctor's consultation rate.
const SERVICE_FEE = 150;

const PAYMENT_METHODS = [
  { id: "gcash", label: "GCash", description: "Pay with GCash", icon: Wallet },
  { id: "card", label: "Credit / Debit", description: "Pay using your debit and credit card", icon: CreditCard },
  { id: "paypal", label: "PayPal", description: "Pay with PayPal", icon: Banknote },
];

const FALLBACK_PHOTO =
  "https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=400&q=80";

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const pad = (n) => String(n).padStart(2, "0");
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const formatPeso = (amount) => `₱${Number(amount || 0).toLocaleString()}`;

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
// chunks the length of a consultation, e.g. 9:00-12:00 in 30-min steps.
function buildSlotsForDay(slotsForDay, durationMinutes) {
  const out = [];
  slotsForDay.forEach((slot) => {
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

function nicknames(name) {
  const parts = name.split(" ").filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColors(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function Avatar({ name, size = "h-8 w-8" }) {
  return (
    <span
      className={`flex ${size} shrink-0 items-center justify-center rounded-full text-xs font-semibold`}
      style={{ background: avatarColors(name || "Patient"), color: "#374151" }}
    >
      {nicknames(name || "Patient")}
    </span>
  );
}

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function DoctorCard({ doctor }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6">
      <img
        src={doctor.photo}
        alt={doctor.name}
        className="w-full h-48 sm:h-56 object-cover rounded-xl mb-4"
      />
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

function DoneModal({ onClose }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-xl">
        <PartyPopper size={40} style={{ color: Colors.green }} className="mx-auto mb-4" />
        <h2 className="text-xl font-bold mb-1">Done!</h2>
        <p className="text-sm mb-6" style={{ color: Colors.muted }}>
          Wait for further announcements.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-6 py-2 text-sm font-semibold text-white transition active:brightness-90"
          style={{ backgroundColor: Colors.green }}
        >
          OK
        </button>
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
  const navigate = useNavigate();
  const location = useLocation();
  const passedDoctor = location.state?.doctor;

  const [openMenu, setOpenMenu] = useState(false);
  const [step, setStep] = useState(1);

  const doctorId = passedDoctor?.id;
  const user = getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";

  // Step 1: real availability + rates fetched from the backend.
  const [doctorDetail, setDoctorDetail] = useState(null);
  const [availability, setAvailability] = useState([]);
  const [rates, setRates] = useState([]);
  const [loadingDoctor, setLoadingDoctor] = useState(Boolean(doctorId));
  const [loadError, setLoadError] = useState("");

  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDay, setSelectedDay] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [takenSlots, setTakenSlots] = useState(new Set());

  // Step 2: concern is sent to the backend as consultation_type (the doctor's
  // "reason for visit" data); attachment is still UI-only for now.
  const [concern, setConcern] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [agree, setAgree] = useState(false);
  const fileInputRef = useRef(null);
  const attachmentPreview = useFilePreview(attachment);

  // Date of birth/sex pre-fill from the patient's profile when available,
  // but stay editable here since the profile may not have them on file yet.
  const [dob, setDob] = useState(user?.date_of_birth || "");
  const [sex, setSex] = useState(user?.gender || "");

  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState("");
  const [confirmedAppointment, setConfirmedAppointment] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(null);
  const [showDoneModal, setShowDoneModal] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { state: { from: location.pathname } });
    }
  }, [navigate, location.pathname]);

  useEffect(() => {
    if (!doctorId) {
      setLoadingDoctor(false);
      return;
    }
    if (doctorId === EXAMPLE_DOCTOR_ID) {
      setDoctorDetail(null);
      setAvailability(EXAMPLE_AVAILABILITY);
      setRates(EXAMPLE_RATES);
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
    ])
      .then(([detail, avail, rts]) => {
        if (!active) return;
        setDoctorDetail(detail);
        setAvailability(avail ?? []);
        setRates(rts ?? []);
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
      photo: passedDoctor?.photo || FALLBACK_PHOTO,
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
    if (!selectedDay || !cheapestRate) return [];
    const dayName = dayNameFor(viewYear, viewMonth, selectedDay);
    const daySlots = availability.filter((a) => a.day_of_week === dayName && a.is_active);
    return buildSlotsForDay(daySlots, cheapestRate.duration_minutes);
  }, [selectedDay, viewYear, viewMonth, availability, cheapestRate]);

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

  const bookingFee = cheapestRate?.rate_amount ?? 0;
  const totalFee = bookingFee + SERVICE_FEE;

  const handleBook = async (paymentMethod) => {
    if (!selectedSlot || !cheapestRate || !doctorId || booking) return;
    setBooking(true);
    setBookError("");
    setSelectedPaymentMethod(paymentMethod);
    try {
      if (doctorId === EXAMPLE_DOCTOR_ID) {
        setConfirmedAppointment({
          schedule_date: scheduleDate,
          schedule_time: selectedSlot.start,
          currency: "PHP",
          consultation_fee: cheapestRate.rate_amount,
          status: "confirmed",
        });
        setStep(5);
        setShowDoneModal(true);
        return;
      }
      const appt = await bookAppointment({
        doctor_id: doctorId,
        consultation_rate_id: cheapestRate.id,
        consultation_type: concern.trim().slice(0, 100),
        schedule_date: scheduleDate,
        schedule_time: selectedSlot.start,
      });
      setConfirmedAppointment(appt);
      setStep(5);
      setShowDoneModal(true);
    } catch (err) {
      setBookError(err.message);
      if (/booked|conflict|available/i.test(err.message)) {
        setTakenSlots((prev) => new Set(prev).add(selectedSlot.start));
        setSelectedSlot(null);
        setStep(1);
      }
    } finally {
      setBooking(false);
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
      {/* ===================== NAV ===================== */}
      <header className="shadow-sm sticky top-0 z-50" style={{ backgroundColor: Colors.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/patient-dashboard">
            <LogoDisplay />
          </Link>
          <div className="hidden items-center gap-5 sm:flex">
            <Link to="/patient-dashboard" aria-label="Dashboard">
              <LayoutDashboard size={18} className="text-slate-700 transition hover:text-teal-600" />
            </Link>
            <User size={18} className="text-teal-500" />
            <MessageCircleMore size={18} className="text-teal-500" />
            <Bell size={18} className="text-teal-500" />
            <button type="button" className="flex items-center gap-1">
              <Avatar name={displayName} />
              <ChevronDown size={14} className="text-slate-500" />
            </button>
          </div>
          <button
            className="p-1 text-slate-700 sm:hidden"
            onClick={() => setOpenMenu((o) => !o)}
            aria-label="Toggle menu"
          >
            {openMenu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {openMenu && (
          <div className="flex items-center gap-5 border-t border-white/40 px-4 py-3 sm:hidden">
            <Link to="/patient-dashboard" aria-label="Dashboard">
              <LayoutDashboard size={18} className="text-slate-700" />
            </Link>
            <User size={18} className="text-teal-500" />
            <MessageCircleMore size={18} className="text-teal-500" />
            <Bell size={18} className="text-teal-500" />
            <Avatar name={displayName} />
          </div>
        )}
      </header>

      {/* ===================== MAIN ===================== */}
      <main className="flex-1 bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          {step === 1 && (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="mb-5 inline-flex items-center gap-1 text-sm font-medium"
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
                        <p className="text-xs text-slate-400">Fee</p>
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
                          const isTaken = takenSlots.has(slot.start);
                          const isChecked = selectedSlot?.start === slot.start;
                          return (
                            <label
                              key={slot.start}
                              className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
                                isTaken ? "cursor-not-allowed" : "cursor-pointer"
                              }`}
                              style={{ border: `1px solid ${Colors.panelBorder}` }}
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="timeslot"
                                  disabled={isTaken}
                                  checked={isChecked}
                                  onChange={() => setSelectedSlot(slot)}
                                />
                                {slot.label}
                              </span>
                              <span style={{ color: isTaken ? Colors.red : Colors.green }}>
                                {isTaken ? "Already booked" : "Available"}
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
                  onClick={() => setStep(1)}
                  className="mb-4 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium"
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

                <label className="mt-5 block text-sm font-medium mb-1.5">Upload concern (optional, PDF/JPEG/PNG)</label>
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
                    <p><span className="font-medium">Phone:</span> {user?.phone || "—"}</p>

                    <label className="block">
                      <span className="block font-medium mb-1">Date of Birth</span>
                      <input
                        type="date"
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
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

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    disabled={!agree || !dob || !sex || !concern.trim()}
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                    style={{ backgroundColor: Colors.blue }}
                  >
                    Continue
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
                  onClick={() => setStep(2)}
                  className="mb-5 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium"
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
                    <span>Booking Fees</span>
                    <span>{formatPeso(bookingFee)}</span>
                  </div>
                  <div
                    className="flex items-center justify-between px-4 py-3 text-sm border-b"
                    style={{ borderColor: Colors.panelBorder }}
                  >
                    <span>Service fees</span>
                    <span>{formatPeso(SERVICE_FEE)}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3 text-base font-bold">
                    <span>Total :</span>
                    <span>{formatPeso(totalFee)}</span>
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
                disabled={booking}
                onClick={() => setStep(3)}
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
                <div className="flex items-center justify-between text-sm mb-2">
                  <span>Booking Fees</span>
                  <span>{formatPeso(bookingFee)}</span>
                </div>
                <div
                  className="flex items-center justify-between text-sm pb-3 mb-3 border-b"
                  style={{ borderColor: Colors.panelBorder }}
                >
                  <span>Service fees</span>
                  <span>{formatPeso(SERVICE_FEE)}</span>
                </div>
                <div className="flex items-center justify-between text-base font-bold">
                  <span>Total :</span>
                  <span>{formatPeso(totalFee)}</span>
                </div>
              </div>

              <p className="text-sm font-semibold mb-3">Payment Channel</p>
              <div className="space-y-3">
                {PAYMENT_METHODS.map((method) => {
                  const Icon = method.icon;
                  const isActive = booking && selectedPaymentMethod === method.id;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      disabled={booking}
                      onClick={() => handleBook(method.id)}
                      className="flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50"
                      style={{ borderColor: Colors.panelBorder }}
                    >
                      <Icon size={22} style={{ color: Colors.green }} />
                      <span className="flex-1">
                        <span className="block text-sm font-semibold">{method.label}</span>
                        <span className="block text-xs" style={{ color: Colors.muted }}>
                          {method.description}
                        </span>
                      </span>
                      {isActive && <Loader2 size={16} className="animate-spin" style={{ color: Colors.green }} />}
                    </button>
                  );
                })}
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

          {step === 5 && confirmedAppointment && (
            <div className="mx-auto max-w-lg bg-white rounded-2xl shadow-sm p-8 text-center">
              <CheckCircle2 size={48} style={{ color: Colors.green }} className="mx-auto mb-4" />
              <h2 className="text-lg font-bold mb-1">Appointment Booked</h2>
              <p className="text-sm mb-6" style={{ color: Colors.muted }}>
                Your appointment with {doctor.name} has been scheduled.
              </p>
              <div className="text-left text-sm space-y-1 rounded-lg p-4 mb-6" style={{ backgroundColor: "#f8fafc" }}>
                <p><span className="font-medium">Date:</span> {confirmedAppointment.schedule_date}</p>
                <p><span className="font-medium">Time:</span> {formatTime(confirmedAppointment.schedule_time)}</p>
                <p><span className="font-medium">Fee:</span> {confirmedAppointment.currency} {confirmedAppointment.consultation_fee}</p>
                <p><span className="font-medium">Status:</span> {capitalize(confirmedAppointment.status)}</p>
              </div>
              <Link
                to="/patient-dashboard"
                className="inline-block rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90"
                style={{ backgroundColor: Colors.green }}
              >
                Go to Dashboard
              </Link>
            </div>
          )}
        </div>
      </main>

      {showDoneModal && <DoneModal onClose={() => setShowDoneModal(false)} />}

      <StatusModal
        open={booking}
        status="loading"
        title="Booking your appointment..."
        message="Please wait while we confirm your slot."
        accent={Colors.green}
      />
    </div>
  );
}

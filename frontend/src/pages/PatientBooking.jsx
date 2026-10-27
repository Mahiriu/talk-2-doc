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
  AlertTriangle,
} from "lucide-react";

import { getCurrentUser, saveUser, getMyDeletionRequest, isAuthenticated } from "../api/authService";
import { savePendingBooking } from "../utils/pendingBooking";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { buildSlotsForDay, overlapsBooked } from "../utils/scheduleSlots";
import { useOnlineDoctors } from "../hooks/usePresence";
import { resolveMediaUrl } from "../api/axios";
import { getDoctorById, getDoctorAvailability, getDoctorRates, updateAppointmentStatus } from "../api/doctorAppointmentHandler";
import { bookAppointment, getAvailableSlots, getCancellationStatus } from "../api/patientAppointmentHandler";
import { startCheckout, getDoctorPaymentMethods, getFeeQuote } from "../api/paymentHandler";
import { buildFeeLines, formatPesoAmount } from "../utils/feeLines";
import TestModeBanner from "../components/TestModeBanner";
import { updateMyPatientProfile } from "../api/patientProfileHandler";
import { getPatientHealthHistory, savePatientHealthHistory } from "../api/emrHandler";
import { isValidPhone } from "../utils/validators";
import StatusModal from "../components/StatusModal";
import DatePicker from "../components/DatePicker";
import { PresenceLabel } from "../components/PresenceBadge";
import { getAffiliations } from "../utils/affiliations";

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

const softInput =
  "w-full rounded-lg border border-gray-200 bg-slate-50 px-3.5 py-2 text-xs outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";
const softTextarea = `${softInput} resize-y`;
const EMPTY_SOCIAL = { tobacco_packs_per_day: "", tobacco_years: "", alcohol_drinks_per: "", alcohol_period: "", drugs: "" };

function YesNoPills({ value, onChange }) {
  return (
    <div className="flex gap-2">
      {[
        { v: true, label: "Yes" },
        { v: false, label: "No" },
      ].map((opt) => (
        <button
          key={String(opt.v)}
          type="button"
          onClick={() => onChange(value === opt.v ? null : opt.v)}
          className="rounded-full border px-4 py-1 text-xs font-semibold transition"
          style={
            value === opt.v
              ? { background: "#dcfce7", borderColor: "#16a34a", color: "#16a34a" }
              : { borderColor: Colors.panelBorder, color: Colors.muted }
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

// Longest "Describe your concern" (matches CONCERN_MAX_LENGTH in
// backend/appointments/api.py).
const CONCERN_MAX = 500;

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

// Bookable times per weekday: utils/scheduleSlots.js (buildSlotsForDay).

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
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <h1 className="text-lg font-bold">{doctor.name}</h1>
        <PresenceLabel online={doctor.isOnline} />
      </div>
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
        {doctor.affiliations?.length > 0 && (
          <div className="col-span-2">
            <p className="font-semibold">Hospital</p>
            <p className="text-slate-400">
              {[doctor.affiliations[0].name, doctor.affiliations[0].location].filter(Boolean).join(" · ")}
              {doctor.affiliations.length > 1 && ` (+${doctor.affiliations.length - 1} more)`}
            </p>
          </div>
        )}
        {doctor.languages && (
          <div className="col-span-2">
            <p className="font-semibold">Languages</p>
            <p className="text-slate-400">{doctor.languages}</p>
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
  // Guests can browse doctors freely, but booking requires an account — a
  // logged-out visitor who clicks "Book Now" is sent to log in (the login
  // page links on to registration for anyone without an account yet).
  useRoleGuard(["patient"], "/login");
  const navigate = useNavigate();
  const location = useLocation();
  const passedDoctor = location.state?.doctor;
  // A date and time already chosen in the doctor list's day window
  // ({ date: "YYYY-MM-DD", start, end }): the wizard opens at step 2 with them
  // selected, and drops back to step 1 if that time turns out to be taken.
  const passedPick = /^\d{4}-\d{2}-\d{2}$/.test(location.state?.pick?.date || "") ? location.state.pick : null;
  const pickDate = passedPick ? new Date(`${passedPick.date}T00:00:00`) : null;

  // A guest is about to be redirected to /login by the guard above — remember
  // the doctor (and time) they picked so logging in brings them straight back here.
  useEffect(() => {
    if (!isAuthenticated() && passedDoctor) savePendingBooking(passedDoctor, passedPick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [step, setStep] = useState(passedPick ? 2 : 1);
  const [pickNotice, setPickNotice] = useState("");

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
  const [viewYear, setViewYear] = useState((pickDate ?? today).getFullYear());
  const [viewMonth, setViewMonth] = useState((pickDate ?? today).getMonth());
  const [selectedDay, setSelectedDay] = useState(pickDate ? pickDate.getDate() : null);
  const [selectedSlot, setSelectedSlot] = useState(
    passedPick
      ? { start: passedPick.start, end: passedPick.end, label: `${formatTime(passedPick.start)} – ${formatTime(passedPick.end)}` }
      : null
  );
  const [takenSlots, setTakenSlots] = useState(new Set());
  const [bookedSlots, setBookedSlots] = useState([]);
  // The date bookedSlots was last fetched for (null until the first answer).
  const [bookedFor, setBookedFor] = useState(null);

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
  const [sex, setSex] = useState(
    user?.gender ? user.gender.charAt(0).toUpperCase() + user.gender.slice(1).toLowerCase() : ""
  );
  const [phone, setPhone] = useState(user?.phone || "");
  const [phoneError, setPhoneError] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);

  useEffect(() => {
    if (user?.gender) {
      const norm = user.gender.charAt(0).toUpperCase() + user.gender.slice(1).toLowerCase();
      setSex((prev) => prev || norm);
    }
    if (user?.date_of_birth) {
      setDob((prev) => prev || user.date_of_birth);
    }
    if (user?.phone) {
      setPhone((prev) => prev || user.phone);
    }
  }, [user]);

  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState("");
  const [confirmedAppointment, setConfirmedAppointment] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  // How many of the patient's 3 monthly cancellations (across every doctor)
  // are left — surfaced as an upfront warning if they've already run out, so
  // they know cancelling/refunding this booking won't be possible until it
  // refreshes, but it doesn't block them from booking anyway.
  const [cancellationStatus, setCancellationStatus] = useState(null);
  useEffect(() => {
    getCancellationStatus()
      .then(setCancellationStatus)
      .catch(() => {});
  }, []);

  const [deletionRequest, setDeletionRequest] = useState(null);
  useEffect(() => {
    getMyDeletionRequest()
      .then(setDeletionRequest)
      .catch(() => {});
  }, []);

  const hasActiveDeletion = Boolean(
    deletionRequest && (deletionRequest.status === "pending" || deletionRequest.status === "approved")
  );

  const [healthHistory, setHealthHistory] = useState({
    pharmacy: "",
    room: "",
    is_pregnant: null,
    is_breastfeeding: null,
    lmp: "",
    allergies: "",
    nkda: false,
    past_medical_surgical: "",
    social_history: { ...EMPTY_SOCIAL },
  });
  const [loadingHealthHistory, setLoadingHealthHistory] = useState(false);
  const [savingHealthHistory, setSavingHealthHistory] = useState(false);
  const [healthHistoryError, setHealthHistoryError] = useState("");

  useEffect(() => {
    if (!doctorId) return;
    let active = true;
    setLoadingHealthHistory(true);
    getPatientHealthHistory({ doctorId })
      .then((data) => {
        if (!active || !data) return;
        setHealthHistory({
          pharmacy: data.pharmacy || "",
          room: data.room || "",
          is_pregnant: data.is_pregnant ?? null,
          is_breastfeeding: data.is_breastfeeding ?? null,
          lmp: data.lmp || "",
          allergies: data.allergies || "",
          nkda: Boolean(data.nkda),
          past_medical_surgical: data.past_medical_surgical || "",
          social_history: { ...EMPTY_SOCIAL, ...(data.social_history || {}) },
        });
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingHealthHistory(false);
      });
    return () => {
      active = false;
    };
  }, [doctorId]);

  const setHistoryField = (key) => (e) => setHealthHistory((h) => ({ ...h, [key]: e.target.value }));
  const setHistorySocial = (key) => (e) =>
    setHealthHistory((h) => ({ ...h, social_history: { ...h.social_history, [key]: e.target.value } }));

  const handleContinueFromHealthHistory = async () => {
    if (savingHealthHistory) return;
    setSavingHealthHistory(true);
    setHealthHistoryError("");
    try {
      await savePatientHealthHistory({
        doctor_id: doctorId,
        pharmacy: (healthHistory.pharmacy || "").trim(),
        room: (healthHistory.room || "").trim(),
        is_pregnant: healthHistory.is_pregnant,
        is_breastfeeding: healthHistory.is_breastfeeding,
        lmp: healthHistory.lmp || null,
        allergies: healthHistory.nkda ? "" : (healthHistory.allergies || "").trim(),
        nkda: healthHistory.nkda,
        past_medical_surgical: (healthHistory.past_medical_surgical || "").trim(),
        social_history: healthHistory.social_history,
      });
      setStep(4);
    } catch (err) {
      setHealthHistoryError(err.message || "Failed to save health history.");
    } finally {
      setSavingHealthHistory(false);
    }
  };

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

  // The doctor's activity status as of page load comes with their profile;
  // the poll keeps it current for as long as the patient stays on the wizard.
  const onlineIds = useOnlineDoctors([doctorId]);
  const doctorIsOnline = onlineIds
    ? onlineIds.has(Number(doctorId))
    : Boolean(doctorDetail ? doctorDetail.is_online : passedDoctor?.isOnline);

  const doctor = useMemo(
    () => ({
      id: doctorId,
      name: doctorDetail ? `Dr. ${doctorDetail.first_name} ${doctorDetail.last_name}`.trim() : passedDoctor?.name || "Doctor",
      credentials: doctorDetail?.credentials || passedDoctor?.credentials || "MD",
      specialty: doctorDetail?.specialization || passedDoctor?.specialty || "General Medicine",
      subspecialty: passedDoctor?.subspecialty || "",
      experience: doctorDetail?.work_experience_years ?? passedDoctor?.experience ?? null,
      affiliations: getAffiliations(doctorDetail),
      languages: doctorDetail?.languages || "",
      photo: doctorDetail?.profile_picture
        ? resolveMediaUrl(doctorDetail.profile_picture)
        : passedDoctor?.photo || "",
      isOnline: doctorIsOnline,
    }),
    [doctorDetail, passedDoctor, doctorId, doctorIsOnline]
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
    if (!doctorId || !scheduleDate) {
      setBookedSlots([]);
      return;
    }
    let active = true;
    getAvailableSlots(doctorId, scheduleDate)
      .then((booked) => {
        if (!active) return;
        setBookedSlots(booked ?? []);
        setBookedFor(scheduleDate);
        setTakenSlots((prev) => {
          const next = new Set(prev);
          (booked ?? []).forEach((b) => next.add(slotKey(scheduleDate, b.schedule_time)));
          return next;
        });
      })
      .catch(() => active && setBookedFor(scheduleDate));
    return () => {
      active = false;
    };
  }, [doctorId, scheduleDate]);

  // Checks whether a candidate slot overlaps with ANY booked appointment or has
  // been explicitly recorded in takenSlots (e.g. from a 409 conflict fallback).
  const isSlotTaken = (slot) => {
    if (!slot || !scheduleDate) return false;
    if (takenSlots.has(slotKey(scheduleDate, slot.start))) return true;
    return overlapsBooked(slot, bookedSlots);
  };

  // A time picked on the doctor list is checked once, as soon as the doctor's
  // schedule and that date's bookings have loaded; if it's no longer bookable
  // the patient is sent back to the date/time step to choose again. (Done
  // while rendering rather than in an effect, so the wrong step never shows.)
  const [pickChecked, setPickChecked] = useState(!passedPick);
  if (!pickChecked && !loadingDoctor && bookedFor === scheduleDate) {
    setPickChecked(true);
    const stillOffered =
      selectedSlot && slotsForSelectedDay.some((s) => s.start === selectedSlot.start && s.end === selectedSlot.end);
    const pickedDay = new Date(`${scheduleDate}T00:00:00`);
    if (!stillOffered || pickedDay < todayAtMidnight || isSlotTaken(selectedSlot) || isPastSlot(selectedSlot)) {
      setSelectedSlot(null);
      setStep(1);
      setPickNotice("The time you picked is no longer available. Please choose another one.");
    }
  }

  // Only writes back to the profile when the number actually changed, so
  // re-opening this step repeatedly doesn't spam PATCH requests. The saved
  // phone is what start_checkout() later reads to fill in PayMongo's
  // billing.phone, so this has to land before payment, not just locally.
  const handleContinueFromDetails = async () => {
    if (hasActiveDeletion) {
      setPhoneError("You cannot book consultations while your account deletion is scheduled. Please cancel your deletion request in Settings.");
      return;
    }
    if (!isValidPhone(phone)) {
      setPhoneError("Please enter a valid phone number (e.g. 09123456789).");
      return;
    }
    setPhoneError("");

    const phoneChanged = phone.trim() !== (user?.phone || "").trim();
    const genderChanged = sex && sex !== user?.gender;
    const dobChanged = dob && dob !== user?.date_of_birth;

    if (phoneChanged || genderChanged || dobChanged) {
      setSavingDetails(true);
      try {
        const patchData = {};
        if (phoneChanged) patchData.phone = phone.trim();
        if (genderChanged) patchData.gender = sex;
        if (dobChanged) patchData.date_of_birth = dob;

        const updated = await updateMyPatientProfile(patchData);
        saveUser({
          ...user,
          phone: updated.phone || user?.phone,
          gender: updated.gender || user?.gender,
          date_of_birth: updated.date_of_birth || user?.date_of_birth,
        });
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
  const cancellationWindowHours = cancellationStatus?.window_hours ?? 24;

  // Fee and tax lines this booking would be charged, from the backend so
  // they match the receipt. Until a quote arrives (or if it fails) the plain
  // consultation fee is shown.
  const [feeQuote, setFeeQuote] = useState(null);
  useEffect(() => {
    if (!cheapestRate?.id) return undefined;
    let active = true;
    getFeeQuote(cheapestRate.id)
      .then((quote) => active && setFeeQuote(quote))
      .catch(() => active && setFeeQuote(null));
    return () => {
      active = false;
    };
  }, [cheapestRate?.id]);
  const feeLines = feeQuote ? buildFeeLines(feeQuote) : [];
  const checkoutTotal = feeQuote ? feeQuote.total_amount : bookingFee;

  const handleBook = async () => {
    if (booking) return;
    if (hasActiveDeletion) {
      setBookError("You cannot book consultations while your account deletion is scheduled. Please cancel your deletion request in Settings.");
      return;
    }
    if (!selectedSlot || !cheapestRate || !doctorId) {
      setBookError(
        !cheapestRate
          ? "This doctor hasn't set a consultation fee yet, so booking isn't available right now."
          : "Please select a date and time before proceeding to payment."
      );
      return;
    }
    setBooking(true);
    setBookError("");
    let appt = confirmedAppointment;
    try {
      // Reuse the appointment from a previous attempt (e.g. the patient
      // went back or failed checkout) instead of
      // creating a duplicate booking every time this runs.
      if (!appt) {
        appt = await bookAppointment({
          doctor_id: doctorId,
          consultation_rate_id: cheapestRate.id,
          consultation_type: concern.trim().slice(0, CONCERN_MAX),
          schedule_date: scheduleDate,
          schedule_time: selectedSlot.start,
        });
        setConfirmedAppointment(appt);
      }
      const { checkout_url } = await startCheckout(appt.id);
      window.location.href = checkout_url;
    } catch (err) {
      setBookError(err.message);
      if (!appt && /booked|conflict|available/i.test(err.message)) {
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
        <Link to="/find-doctors" className="text-sm font-semibold" style={{ color: Colors.green }}>
          Browse doctors
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">

      {/* ===================== MAIN ===================== */}
      <main className="flex-1 bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          {step === 1 && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => goBack(() => (location.state?.fromLogin ? navigate("/patient-dashboard") : navigate(-1)))}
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

          {cancellationStatus && !cancellationStatus.limit_reached && (
            <p className="mb-4 text-xs text-slate-500">
              Cancellation policy: you can cancel within {cancellationStatus.window_hours ?? 24} hours of booking, up to{" "}
              {cancellationStatus.max} times a month.
            </p>
          )}

          {cancellationStatus?.limit_reached && (
            <div
              className="mb-4 rounded-lg px-4 py-3 text-xs sm:text-sm"
              style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.red }}
            >
              You've used all {cancellationStatus.max} cancellations allowed this month. If you proceed with booking
              this appointment, you won't be able to cancel it or request a refund until your cancellations refresh
              on {formatLongDate(cancellationStatus.refreshes_at)}.
            </div>
          )}

          {hasActiveDeletion && (
            <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5 text-amber-900 shadow-sm">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <AlertTriangle size={22} />
                </div>
                <div className="flex-1 text-sm">
                  <h4 className="font-semibold text-amber-900">
                    Account Deletion Scheduled
                  </h4>
                  <p className="mt-1 text-xs sm:text-sm text-amber-800 leading-relaxed">
                    You currently have an active request to delete your account{deletionRequest?.scheduled_deletion_date ? ` (scheduled deletion date: ${formatLongDate(deletionRequest.scheduled_deletion_date)})` : ""}.
                    Consultation booking is disabled until you cancel your account deletion request, or until your request is reviewed and rejected by an administrator.
                  </p>
                  <div className="mt-3.5">
                    <Link
                      to="/settings?section=deletion"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700 active:scale-95"
                    >
                      Cancel Account Deletion in Settings
                    </Link>
                  </div>
                </div>
              </div>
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
                    {pickNotice && (
                      <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
                        {pickNotice}
                      </p>
                    )}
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
                          const isTaken = isSlotTaken(slot);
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
                                  onChange={() => {
                                    setSelectedSlot(slot);
                                    setPickNotice("");
                                  }}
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

                    {hasActiveDeletion && (
                      <p className="mt-2 text-right text-xs font-medium text-amber-700">
                        Booking disabled while account deletion is scheduled
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={!selectedSlot || hasActiveDeletion}
                      onClick={() => setStep(2)}
                      className="mt-4 self-end rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ backgroundColor: hasActiveDeletion ? Colors.faint : Colors.green }}
                    >
                      {hasActiveDeletion ? "Booking Disabled" : "Continue"}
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
                {selectedSlot && scheduleDate && (
                  <p className="mt-1 text-sm font-medium" style={{ color: Colors.greenDeep }}>
                    {formatLongDate(scheduleDate)} · {selectedSlot.label}
                  </p>
                )}
                <p className="text-sm mb-5" style={{ color: Colors.muted }}>
                  Patient details are required for your medical record. Please fill in all the details below.
                </p>

                <label className="block text-sm font-medium mb-1.5">Describe your concern</label>
                <textarea
                  value={concern}
                  onChange={(e) => setConcern(e.target.value.slice(0, CONCERN_MAX))}
                  rows={5}
                  maxLength={CONCERN_MAX}
                  placeholder="Tell the doctor what's going on: your symptoms, how long you've had them, and anything that makes them better or worse…"
                  className="block min-h-[7.5rem] max-h-72 w-full resize-y rounded-lg border border-gray-200 bg-slate-50 px-3 py-2.5 text-sm outline-none transition [overflow-wrap:anywhere] focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                />
                <p
                  className="mt-1 text-right text-xs"
                  style={{ color: concern.length >= CONCERN_MAX ? Colors.red : concern.length >= CONCERN_MAX - 50 ? "#b45309" : Colors.muted }}
                  aria-live="polite"
                >
                  {concern.length}/{CONCERN_MAX}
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
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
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
                    disabled={!agree || !dob || !sex || !concern.trim() || !phone.trim() || savingDetails || hasActiveDeletion}
                    onClick={handleContinueFromDetails}
                    className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                    style={{ backgroundColor: hasActiveDeletion ? Colors.faint : Colors.blue }}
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
                  className="mb-4 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium disabled:opacity-40"
                  style={{ color: Colors.green, borderColor: Colors.green }}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <h2 className="text-lg font-bold">Patient's Health History</h2>
                  {loadingHealthHistory && (
                    <span className="flex items-center gap-1.5 text-xs text-slate-400">
                      <Loader2 size={12} className="animate-spin" /> Fetching previous record…
                    </span>
                  )}
                </div>
                <p className="text-sm mb-5" style={{ color: Colors.muted }}>
                  Please review and complete your health history. This will be securely shared with {doctor.name}.
                </p>

                <div className="space-y-4">
                  {/* Pharmacy & Room */}
                  <div className="rounded-xl border p-4 bg-slate-50/60" style={{ borderColor: Colors.panelBorder }}>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-3">Pharmacy &amp; Clinic Details</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Preferred Pharmacy</label>
                        <input
                          value={healthHistory.pharmacy}
                          onChange={setHistoryField("pharmacy")}
                          placeholder="e.g. Mercury Drug, Watsons"
                          className={softInput}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Room / Unit (Optional)</label>
                        <input
                          value={healthHistory.room}
                          onChange={setHistoryField("room")}
                          placeholder="Room number or clinic unit"
                          className={softInput}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Reproductive & Maternal Health */}
                  {sex !== "Male" && (
                    <div className="rounded-xl border p-4 bg-slate-50/60" style={{ borderColor: Colors.panelBorder }}>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-3">Reproductive Health</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">Pregnant</label>
                          <YesNoPills
                            value={healthHistory.is_pregnant}
                            onChange={(v) => setHealthHistory((h) => ({ ...h, is_pregnant: v }))}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">Breast-feeding</label>
                          <YesNoPills
                            value={healthHistory.is_breastfeeding}
                            onChange={(v) => setHealthHistory((h) => ({ ...h, is_breastfeeding: v }))}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Last Menstrual Period (LMP)</label>
                          <DatePicker
                            value={healthHistory.lmp}
                            onChange={(iso) => setHealthHistory((h) => ({ ...h, lmp: iso }))}
                            label="LMP"
                            maxDate={new Date().toISOString().slice(0, 10)}
                            triggerClassName={softInput}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Allergies */}
                  <div className="rounded-xl border p-4 bg-slate-50/60" style={{ borderColor: Colors.panelBorder }}>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Allergies</h3>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={healthHistory.nkda}
                          onChange={(e) =>
                            setHealthHistory((h) => ({
                              ...h,
                              nkda: e.target.checked,
                              allergies: e.target.checked ? "" : h.allergies,
                            }))
                          }
                        />
                        NKDA (No Known Drug Allergies)
                      </label>
                    </div>
                    <textarea
                      value={healthHistory.allergies}
                      onChange={setHistoryField("allergies")}
                      rows={2}
                      disabled={healthHistory.nkda}
                      placeholder={healthHistory.nkda ? "No known drug allergies reported." : "List any food, drug, or environmental allergies…"}
                      className={`${softTextarea} ${healthHistory.nkda ? "opacity-50 cursor-not-allowed" : ""}`}
                    />
                  </div>

                  {/* Past Medical and Surgical */}
                  <div className="rounded-xl border p-4 bg-slate-50/60" style={{ borderColor: Colors.panelBorder }}>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">Past Medical &amp; Surgical History</h3>
                    <textarea
                      value={healthHistory.past_medical_surgical}
                      onChange={setHistoryField("past_medical_surgical")}
                      rows={3}
                      placeholder="Previous diagnoses, surgeries, hospitalizations, or chronic conditions…"
                      className={softTextarea}
                    />
                  </div>

                  {/* Social History */}
                  <div className="rounded-xl border p-4 bg-slate-50/60" style={{ borderColor: Colors.panelBorder }}>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-3">Social History</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Tobacco — Packs per Day</label>
                        <input
                          value={healthHistory.social_history.tobacco_packs_per_day}
                          onChange={setHistorySocial("tobacco_packs_per_day")}
                          placeholder="e.g. 0.5"
                          className={softInput}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Tobacco — Years Smoking</label>
                        <input
                          value={healthHistory.social_history.tobacco_years}
                          onChange={setHistorySocial("tobacco_years")}
                          placeholder="e.g. 2"
                          className={softInput}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Alcohol — Drinks</label>
                        <input
                          value={healthHistory.social_history.alcohol_drinks_per}
                          onChange={setHistorySocial("alcohol_drinks_per")}
                          placeholder="e.g. 2"
                          className={softInput}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Alcohol Frequency</label>
                        <div className="flex gap-2">
                          {["day", "month"].map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() =>
                                setHealthHistory((h) => ({
                                  ...h,
                                  social_history: { ...h.social_history, alcohol_period: p },
                                }))
                              }
                              className="rounded-full border px-4 py-1.5 text-xs font-semibold capitalize transition"
                              style={
                                healthHistory.social_history.alcohol_period === p
                                  ? { background: "#dcfce7", borderColor: "#16a34a", color: "#16a34a" }
                                  : { borderColor: Colors.panelBorder, color: Colors.muted }
                              }
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Recreational Drugs / Other Substances</label>
                        <input
                          value={healthHistory.social_history.drugs}
                          onChange={setHistorySocial("drugs")}
                          placeholder="Any other recreational substances (if applicable)"
                          className={softInput}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {healthHistoryError && (
                  <p className="mt-3 text-sm" style={{ color: Colors.red }}>
                    {healthHistoryError}
                  </p>
                )}

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    disabled={savingHealthHistory || hasActiveDeletion}
                    onClick={handleContinueFromHealthHistory}
                    className="inline-flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                    style={{ backgroundColor: hasActiveDeletion ? Colors.faint : Colors.blue }}
                  >
                    {savingHealthHistory && <Loader2 size={14} className="animate-spin" />}
                    {savingHealthHistory ? "Saving…" : "Continue to Payment"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <DoctorCard doctor={doctor} />

              <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm p-5 sm:p-6">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => goBack(() => setStep(3))}
                  className="mb-5 inline-flex items-center gap-1 rounded-full border px-4 py-1 text-xs font-medium disabled:opacity-40"
                  style={{ color: Colors.green, borderColor: Colors.green }}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>

                <h2 className="text-lg font-bold mb-4">Booking Fees</h2>
                <TestModeBanner className="mb-4" />

                <div className="rounded-lg border" style={{ borderColor: Colors.panelBorder }}>
                  {(feeLines.length ? feeLines : [{ key: "consultation", label: "Consultation Fee", amount: bookingFee }]).map(
                    (line) => (
                      <div
                        key={line.key}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm border-b"
                        style={{ borderColor: Colors.panelBorder }}
                      >
                        <div className="min-w-0">
                          <span>{line.label}</span>
                          {line.key === "consultation" && cheapestRate?.duration_minutes && (
                            <span className="ml-1.5 text-xs text-slate-500 font-normal">
                              ({cheapestRate.duration_minutes}-min consultation)
                            </span>
                          )}
                        </div>
                        <span className="shrink-0">{formatPesoAmount(line.amount)}</span>
                      </div>
                    )
                  )}
                  <div className="flex items-center justify-between px-4 py-3 text-base font-bold">
                    <span>Total :</span>
                    <span>{formatPesoAmount(checkoutTotal)}</span>
                  </div>
                </div>

                <ul className="mt-4 list-disc space-y-1 pl-4 text-xs" style={{ color: Colors.muted }}>
                  <li>
                    Full automatic refund if you cancel within {cancellationWindowHours} hours of booking, or if the
                    doctor declines, cancels, proposes a new time you decline, or doesn&apos;t join the consultation.
                  </li>
                  <li>
                    After {cancellationWindowHours} hours you can only cancel for an emergency; our team reviews the
                    refund.
                  </li>
                  <li>
                    If you don&apos;t join a consultation your doctor attended, the fee isn&apos;t refunded. You can ask
                    for a review if you had an emergency or a technical problem.
                  </li>
                  <li>
                    The fee covers the booked session length. Your doctor may run over at no extra charge; a shorter
                    session isn&apos;t partially refunded.
                  </li>
                </ul>

                <div className="mt-8 flex flex-col items-center gap-3">
                  <button
                    type="button"
                    disabled={booking || cancelling || hasActiveDeletion}
                    onClick={handleBook}
                    className="rounded-full px-10 py-2 text-sm font-semibold text-white transition active:brightness-90 flex items-center gap-2 disabled:opacity-50"
                    style={{ backgroundColor: hasActiveDeletion ? Colors.faint : Colors.green }}
                  >
                    {booking ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Proceeding to Payment...
                      </>
                    ) : (
                      "Proceed to Payment"
                    )}
                  </button>
                  {bookError && (
                    <p className="text-sm text-center" style={{ color: Colors.red }}>
                      {bookError}
                    </p>
                  )}
                </div>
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

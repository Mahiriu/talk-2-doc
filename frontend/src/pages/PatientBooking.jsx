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
  Clock,
  Zap,
} from "lucide-react";

import { getCurrentUser, getMyDeletionRequest, isAuthenticated } from "../api/authService";
import { savePendingBooking } from "../utils/pendingBooking";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useAuthSession } from "../hooks/useAuthSession";
import { setLogoutReasonIfNone } from "../utils/logoutReason";
import { buildSlotsForDay, overlapsBooked, overlapsHeld } from "../utils/scheduleSlots";
import { useOnlineDoctors } from "../hooks/usePresence";
import { resolveMediaUrl } from "../api/axios";
import { getDoctorById, getDoctorAvailability, getDoctorRates } from "../api/doctorAppointmentHandler";
import { bookAppointment, discardBookingHold, getAvailableSlots, getCancellationStatus, releaseMyBookingHolds } from "../api/patientAppointmentHandler";
import { startCheckout, getDoctorPaymentMethods, getFeeQuote } from "../api/paymentHandler";
import { buildFeeLines, formatPesoAmount } from "../utils/feeLines";
import TestModeBanner from "../components/TestModeBanner";
import { getDoctorQueueInfo, getMyQueueEntry, joinQueue } from "../api/queueHandler";
import { formatWait, useSequentialPoll } from "../hooks/useQueue";
import { getPatientHealthHistory } from "../api/emrHandler";
import StatusModal from "../components/StatusModal";
import DatePicker from "../components/DatePicker";
import { PresenceLabel } from "../components/PresenceBadge";
import BetaTesterBadge from "../components/BetaTesterBadge";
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
// How often the wizard re-checks the doctor's queue while "As soon as
// possible" is chosen.
const QUEUE_RECHECK_MS = 30000;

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
        {doctor.isBetaTester && <BetaTesterBadge />}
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

// Step 1's "When?": join the doctor's queue now, or pick a date and time.
// Shown only while the doctor can see someone today (or the patient is already
// in a queue somewhere, so they can find their place).
function WhenChoice({ doctorName, queueInfo, myQueueEntry, canQueue, isNow, onChange, onContinue, disabled }) {
  const option = (active) =>
    `flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
      active ? "border-teal-500 bg-teal-50 ring-1 ring-teal-500" : "border-slate-200 bg-white hover:bg-slate-50"
    }`;
  return (
    <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6">
      <p className="mb-3 flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-slate-500">
        <span className="h-3 w-0.5 rounded-full bg-teal-500" aria-hidden="true" />
        When? <RequiredMark />
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="When would you like to consult?">
        <button
          type="button"
          role="radio"
          aria-checked={isNow}
          disabled={!canQueue}
          onClick={() => onChange("now")}
          className={`${option(isNow)} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          <Zap size={18} className="mt-0.5 shrink-0 text-teal-600" aria-hidden="true" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              As soon as possible
              {queueInfo?.accepting && (
                <span className="t2d-live-dot h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden="true" />
              )}
            </span>
            <span className="mt-0.5 block text-xs text-slate-500">
              {myQueueEntry
                ? "You're already in a queue."
                : `Join ${doctorName}'s queue · ${queueInfo.waiting} waiting · ${formatWait(queueInfo.estimated_wait_minutes)}`}
            </span>
          </span>
        </button>
        <button type="button" role="radio" aria-checked={!isNow} onClick={() => onChange("scheduled")} className={option(!isNow)}>
          <Calendar size={18} className="mt-0.5 shrink-0 text-teal-600" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-800">Pick a date and time</span>
            <span className="mt-0.5 block text-xs text-slate-500">Book a slot that suits you.</span>
          </span>
        </button>
      </div>
      {myQueueEntry && (
        <Link to={`/queue/${myQueueEntry.id}`} className="mt-3 inline-block text-xs font-semibold text-teal-700 underline">
          See your place in line
        </Link>
      )}
      {isNow && (
        <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock size={13} aria-hidden="true" /> You pay to take your place; the doctor calls you in.
          </p>
          <button
            type="button"
            disabled={disabled}
            onClick={onContinue}
            className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
          >
            Continue
          </button>
        </div>
      )}
    </div>
  );
}

// Marks a field the booking can't go ahead without.
function RequiredMark() {
  return (
    <span className="text-red-500" title="Required">
      *<span className="sr-only"> (required)</span>
    </span>
  );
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
  // Bumped to fetch the date's slots again.
  const [slotsRefresh, setSlotsRefresh] = useState(0);

  // Step 2: concern is sent to the backend as consultation_type (the doctor's
  // "reason for visit" data); attachment is still UI-only for now.
  const [concern, setConcern] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [agree, setAgree] = useState(false);
  const fileInputRef = useRef(null);
  const attachmentPreview = useFilePreview(attachment);

  // Date of birth/sex pre-fill from the patient's profile when available,
  // but stay editable here since the profile may not have them on file yet.
  // Nothing typed into this wizard is saved anywhere until the booking is
  // paid for: it all travels with the booking (handleBook) and the backend
  // writes it to the patient's records once payment goes through.
  const [dob, setDob] = useState(user?.date_of_birth || "");
  const [sex, setSex] = useState(
    user?.gender ? user.gender.charAt(0).toUpperCase() + user.gender.slice(1).toLowerCase() : ""
  );
  const [detailsError, setDetailsError] = useState("");

  useEffect(() => {
    if (user?.gender) {
      const norm = user.gender.charAt(0).toUpperCase() + user.gender.slice(1).toLowerCase();
      setSex((prev) => prev || norm);
    }
    if (user?.date_of_birth) {
      setDob((prev) => prev || user.date_of_birth);
    }
  }, [user]);

  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState("");
  const [confirmedAppointment, setConfirmedAppointment] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  // A scheduled booking is a request: sent here, paid for once the doctor accepts.
  const [requestSent, setRequestSent] = useState(false);


  // When: "now" joins the doctor's "Consult now" queue (appointments/queue.py),
  // "scheduled" books a date and time. A time picked on the doctor list, or
  // a link to the old Consult now page, decides it up front; otherwise
  // "As soon as possible" is preselected while the doctor's queue is open.
  const [mode, setMode] = useState(passedPick ? "scheduled" : location.state?.mode === "now" ? "now" : null);
  const [queueInfo, setQueueInfo] = useState(null);
  const [myQueueEntry, setMyQueueEntry] = useState(null);
  useEffect(() => {
    if (!doctorId) return undefined;
    let active = true;
    Promise.all([getDoctorQueueInfo(doctorId).catch(() => null), getMyQueueEntry().catch(() => null)]).then(
      ([info, mine]) => {
        if (!active) return;
        setQueueInfo(info);
        setMyQueueEntry(mine);
        setMode((m) => m ?? (info?.accepting && !mine ? "now" : "scheduled"));
      }
    );
    return () => {
      active = false;
    };
  }, [doctorId]);
  // "As soon as possible" can be chosen right now.
  const canQueue = Boolean(queueInfo?.accepting) && !myQueueEntry;
  const isNow = mode === "now" && canQueue;

  // While "As soon as possible" is chosen and nothing is being paid yet, keep
  // checking the queue is still open, so the patient learns it closed (or
  // filled up) straight away instead of only when they try to pay.
  useSequentialPoll(
    async () => {
      const info = await getDoctorQueueInfo(doctorId);
      setQueueInfo(info);
      if (!info.accepting) {
        setMode("scheduled");
        setStep(1);
        setPickNotice(
          `${info.not_accepting_reason} Pick a date and time instead — your details are kept.`
        );
      }
    },
    QUEUE_RECHECK_MS,
    isNow && !booking && !confirmedAppointment
  );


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

  // The health history as the booking sends it (saved only once paid).
  const healthHistoryPayload = () => ({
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
      isBetaTester: Boolean(doctorDetail?.is_beta_tester ?? passedDoctor?.isBetaTester),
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

  // A guest, or someone whose session just ended here, is sent to /login by the
  // guard above — remember the doctor and time so logging in brings them back.
  const rememberBooking = () => {
    if (!passedDoctor) return;
    const pick = selectedSlot && scheduleDate ? { date: scheduleDate, start: selectedSlot.start, end: selectedSlot.end } : null;
    savePendingBooking(passedDoctor, pick);
  };
  const { authenticated } = useAuthSession();
  useEffect(() => {
    if (!authenticated) rememberBooking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated]);

  const leaveForLogin = () => {
    rememberBooking();
    setLogoutReasonIfNone("expired");
    navigate("/login", { replace: true });
  };

  // Only matters when the selected day is today — any other day is either
  // fully in the future (nothing to gray out) or already blocked by
  // isPastDay on the calendar itself.
  const todayDateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const nowTimeStr = `${pad(today.getHours())}:${pad(today.getMinutes())}:${pad(today.getSeconds())}`;
  const isPastSlot = (slot) => scheduleDate === todayDateStr && slot.start <= nowTimeStr;

  // Being on this page means any checkout the patient started was left unpaid
  // (the browser's Back button tells the server nothing), so release it now
  // instead of leaving the slot on hold for other patients.
  useEffect(() => {
    if (!doctorId || !isAuthenticated()) return;
    releaseMyBookingHolds(doctorId).catch(() => {});
  }, [doctorId]);

  // The browser's Back button can also restore this page exactly as it was
  // left, without loading it again: start the payment step afresh then too.
  useEffect(() => {
    const onPageShow = (e) => {
      if (!e.persisted || !doctorId) return;
      setConfirmedAppointment(null);
      setBooking(false);
      setBookError("");
      releaseMyBookingHolds(doctorId)
        .catch(() => {})
        .finally(() => setSlotsRefresh((n) => n + 1));
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [doctorId]);

  // Leaving this page inside the app with a hold made (a failed checkout, then
  // the sidebar or the browser's Back) releases it too. Going to the payment
  // page is a full page load, which doesn't run this.
  const heldAppointmentId = useRef(null);
  useEffect(() => {
    heldAppointmentId.current = confirmedAppointment?.id ?? null;
  }, [confirmedAppointment]);
  useEffect(
    () => () => {
      if (heldAppointmentId.current) discardBookingHold(heldAppointmentId.current).catch(() => {});
    },
    []
  );

  // This doctor's bookings and holds on this date, so taken times show before
  // the patient ever tries to book one.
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
      })
      .catch(() => active && setBookedFor(scheduleDate));
    return () => {
      active = false;
    };
  }, [doctorId, scheduleDate, slotsRefresh]);

  // Checks whether a candidate slot overlaps with ANY booked appointment or has
  // been explicitly recorded in takenSlots (e.g. from a 409 conflict fallback).
  const isSlotTaken = (slot) => {
    if (!slot || !scheduleDate) return false;
    if (takenSlots.has(slotKey(scheduleDate, slot.start))) return true;
    return overlapsBooked(slot, bookedSlots);
  };
  // Another patient is paying for it: not booked, but not free either.
  const isSlotHeld = (slot) => Boolean(slot) && overlapsHeld(slot, bookedSlots);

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
    if (!stillOffered || pickedDay < todayAtMidnight || isSlotTaken(selectedSlot) || isSlotHeld(selectedSlot) || isPastSlot(selectedSlot)) {
      setSelectedSlot(null);
      setStep(1);
      setPickNotice("The time you picked is no longer available. Please choose another one.");
    }
  }

  // Checked here, saved to the patient's records only once the booking is paid.
  const handleContinueFromDetails = () => {
    if (hasActiveDeletion) {
      setDetailsError("You cannot book consultations while your account deletion is scheduled. Please cancel your deletion request in Settings.");
      return;
    }
    if (dob && dob > new Date().toISOString().slice(0, 10)) {
      setDetailsError("Date of birth cannot be in the future.");
      return;
    }
    setDetailsError("");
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
    if (!isAuthenticated()) {
      leaveForLogin();
      return;
    }
    if (hasActiveDeletion) {
      setBookError("You cannot book consultations while your account deletion is scheduled. Please cancel your deletion request in Settings.");
      return;
    }
    if ((!isNow && !selectedSlot) || !cheapestRate || !doctorId) {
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
      if (!appt && isNow) {
        // "As soon as possible": a place in the doctor's queue. The same
        // details travel with it and are saved once it's paid.
        const { appointment_id } = await joinQueue(doctorId, {
          consultation_type: concern.trim().slice(0, CONCERN_MAX),
          date_of_birth: dob || null,
          gender: sex || null,
          health_history: healthHistoryPayload(),
        });
        appt = { id: appointment_id };
        setConfirmedAppointment(appt);
      } else if (!isNow) {
        // A scheduled booking is a request: the doctor accepts it first and
        // the patient pays after that, from My Appointments.
        await bookAppointment({
          doctor_id: doctorId,
          consultation_rate_id: cheapestRate.id,
          consultation_type: concern.trim().slice(0, CONCERN_MAX),
          schedule_date: scheduleDate,
          schedule_time: selectedSlot.start,
          date_of_birth: dob || null,
          gender: sex || null,
          health_history: healthHistoryPayload(),
        });
        setRequestSent(true);
        return;
      }
      const { checkout_url } = await startCheckout(appt.id);
      window.location.href = checkout_url;
    } catch (err) {
      // The session ended while this was on its way.
      if (!isAuthenticated()) {
        leaveForLogin();
        return;
      }
      setBookError(err.message);
      if (!appt && isNow) {
        // The queue closed or filled up meanwhile: offer a time instead,
        // keeping everything already typed in.
        setQueueInfo((info) => (info ? { ...info, accepting: false } : info));
        setMode("scheduled");
        setBookError("");
        setPickNotice(`${err.message} You can pick a date and time instead — your details are kept.`);
        setStep(1);
      } else if (!appt && /paying for this time|kept for a patient/i.test(err.message)) {
        // Someone else is taking this time: the patient picks another.
        setBookError("");
        setSelectedSlot(null);
        setPickNotice(err.message);
        setSlotsRefresh((n) => n + 1);
        setStep(1);
      } else if (!appt && /booked|conflict|available/i.test(err.message)) {
        setTakenSlots((prev) => new Set(prev).add(slotKey(scheduleDate, selectedSlot.start)));
        setSelectedSlot(null);
        setStep(1);
      }
    } finally {
      setBooking(false);
    }
  };

  // For "Consult now", handleBook holds a place (an unpaid "pending_payment"
  // booking) before the patient pays. It only counts once it's paid, so if
  // they back out of the wizard afterwards — e.g. checkout failed and they
  // retreat instead of retrying — the hold is deleted here, leaving no record.
  // (A scheduled booking is a request, paid for after the doctor accepts, so
  // it never leaves a hold here.) Every Back button in the wizard routes
  // through this.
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
      await discardBookingHold(appt.id);
    } catch {
      // Already released/paid by the time we got here — nothing more to
      // do; the important part is we never reuse this appt.id again.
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
              Cancellation policy: you can cancel within {cancellationStatus.window_hours ?? 24} hours of paying, up to{" "}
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
                {(queueInfo?.accepting || myQueueEntry) && (
                  <WhenChoice
                    doctorName={doctor.name}
                    queueInfo={queueInfo}
                    myQueueEntry={myQueueEntry}
                    canQueue={canQueue}
                    isNow={isNow}
                    onChange={(next) => {
                      setMode(next);
                      setPickNotice("");
                    }}
                    onContinue={() => setStep(2)}
                    disabled={hasActiveDeletion}
                  />
                )}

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

                {!isNow && (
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
                    <p className="text-sm font-semibold mb-3">Time: <RequiredMark /></p>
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
                          const isHeld = !isTaken && isSlotHeld(slot);
                          const isPast = !isTaken && !isHeld && isPastSlot(slot);
                          const isDisabled = isTaken || isHeld || isPast;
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
                              {isHeld ? (
                                <span className="text-amber-700" title="Another patient is taking this time. It may free up if they don't go ahead.">
                                  On hold
                                </span>
                              ) : (
                                <span style={{ color: isDisabled ? Colors.red : Colors.green }}>
                                  {isTaken ? "Already booked" : isPast ? "Schedule Time Passed" : "Available"}
                                </span>
                              )}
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
                )}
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
                {isNow ? (
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-teal-700">
                    <Zap size={14} aria-hidden="true" /> Joining the queue · estimated wait {formatWait(queueInfo.estimated_wait_minutes)}
                  </p>
                ) : selectedSlot && scheduleDate && (
                  <p className="mt-1 text-sm font-medium" style={{ color: Colors.greenDeep }}>
                    {formatLongDate(scheduleDate)} · {selectedSlot.label}
                  </p>
                )}
                <p className="text-sm mb-5" style={{ color: Colors.muted }}>
                  Patient details are required for your medical record. Fields marked <RequiredMark /> are required.
                </p>

                <label htmlFor="booking-concern" className="block text-sm font-medium mb-1.5">
                  Describe your concern <RequiredMark />
                </label>
                <textarea
                  id="booking-concern"
                  required
                  aria-required="true"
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
                      <span className="block font-medium mb-1">Date of Birth <RequiredMark /></span>
                      <DatePicker
                        value={dob}
                        onChange={setDob}
                        label="Date of Birth"
                        maxDate={new Date().toISOString().slice(0, 10)}
                        triggerClassName="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                      />
                    </label>

                    <label className="block">
                      <span className="block font-medium mb-1">Sex <RequiredMark /></span>
                      <select
                        required
                        aria-required="true"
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
                  . <RequiredMark />
                </label>

                {detailsError && (
                  <p className="mt-3 text-sm" style={{ color: Colors.red }}>
                    {detailsError}
                  </p>
                )}

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    disabled={!agree || !dob || !sex || !concern.trim() || hasActiveDeletion}
                    onClick={handleContinueFromDetails}
                    className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                    style={{ backgroundColor: hasActiveDeletion ? Colors.faint : Colors.blue }}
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

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    disabled={hasActiveDeletion}
                    onClick={() => setStep(4)}
                    className="inline-flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-40"
                    style={{ backgroundColor: hasActiveDeletion ? Colors.faint : Colors.blue }}
                  >
                    {isNow ? "Continue to Payment" : "Continue to Review"}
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

                <h2 className="text-lg font-bold mb-1">Booking Fees</h2>
                <p className="mb-4 text-sm font-medium text-teal-700">
                  {isNow
                    ? `Next available consultation · estimated wait ${formatWait(queueInfo.estimated_wait_minutes)}`
                    : selectedSlot && scheduleDate
                    ? `${formatLongDate(scheduleDate)} · ${selectedSlot.label}`
                    : ""}
                </p>
                <TestModeBanner className="mb-4" />

                <div className="rounded-lg border" style={{ borderColor: Colors.panelBorder }}>
                  {(feeLines.length ? feeLines : [{ key: "consultation", label: "Consultation Fee", amount: bookingFee }]).map(
                    (line, index, lines) => (
                      <div
                        key={line.key}
                        className={`flex items-center justify-between gap-3 ${
                          line.sub ? "pl-8 pr-4 pb-2.5 text-xs text-slate-500" : "px-4 py-2.5 text-sm"
                        } ${lines[index + 1]?.sub ? "" : "border-b"}`}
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

                {isNow ? (
                <ul className="mt-4 list-disc space-y-1 pl-4 text-xs" style={{ color: Colors.muted }}>
                  <li>Paying takes your place in line — first paid, first served.</li>
                  <li>
                    When it&apos;s your turn we alert you, and send a notification and an email. Join within{" "}
                    {queueInfo.call_join_minutes} minutes or you&apos;re skipped and refunded in full.
                  </li>
                  <li>
                    Leave the queue any time before you&apos;re called for a full refund. You&apos;re also refunded in
                    full if the doctor can&apos;t see you today.
                  </li>
                </ul>
                ) : (
                <ul className="mt-4 list-disc space-y-1 pl-4 text-xs" style={{ color: Colors.muted }}>
                  <li>
                    You won&apos;t be charged now. Your doctor reviews your request first; if they don&apos;t answer
                    within 24 hours, it expires.
                  </li>
                  <li>
                    Once they accept, pay from My Appointments by the deadline shown there to confirm it. Unpaid
                    bookings are cancelled at the deadline.
                  </li>
                  <li>
                    After you pay: full automatic refund if you cancel within {cancellationWindowHours} hours of paying,
                    or if the doctor cancels, proposes a new time you decline, or doesn&apos;t join the consultation.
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
                )}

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
                        <Loader2 size={16} className="animate-spin" /> {isNow ? "Proceeding to Payment..." : "Sending Request..."}
                      </>
                    ) : isNow ? (
                      "Proceed to Payment"
                    ) : (
                      "Send Booking Request"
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
        title={
          !isNow ? "Sending your request..." : confirmedAppointment ? "Redirecting to payment..." : "Booking your appointment..."
        }
        message={
          !isNow
            ? "Please wait while we send it to your doctor."
            : confirmedAppointment
            ? "Please wait while we take you to the secure payment page."
            : "Please wait while we confirm your slot."
        }
        accent={Colors.green}
      />

      <StatusModal
        open={requestSent}
        status="success"
        title="Request sent"
        message={`${doctor?.name || "Your doctor"} will review it. You'll get a notification when they accept, then pay from My Appointments to confirm. Nothing has been charged yet.`}
        accent={Colors.green}
        onClose={() => navigate("/appointments", { replace: true })}
      />
    </div>
  );
}

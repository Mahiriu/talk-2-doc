import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  UserPen,
  MapPinned,
  Stethoscope,
  Languages,
  SlidersHorizontal,
  Banknote,
  Check,
  X,
  Wifi,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
} from "lucide-react";

import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { searchDoctors, getDoctorAvailability, getDoctorRates } from "../api/doctorAppointmentHandler";
import { getCurrentUser, getMyDeletionRequest, isAuthenticated } from "../api/authService";
import { getAvailableSlots } from "../api/patientAppointmentHandler";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useDoctorFilterOptions } from "../hooks/useDoctorFilterOptions";
import { savePendingBooking } from "../utils/pendingBooking";
import { formatWait, useOpenQueues } from "../hooks/useQueue";
import { useOnlineDoctors } from "../hooks/usePresence";
import { resolveMediaUrl } from "../api/axios";
import { PH_REGIONS, locationMatchesRegion } from "../utils/phRegions";
import { SPECIALIZATIONS, specialtyMatchesSpecialization } from "../utils/specializations";
import { buildSlotsForDay, formatClock, upcomingDatesFor, toDateKey, overlapsBooked, hasStarted } from "../utils/scheduleSlots";
import Footer from "../components/Footer";
import BackButton from "../components/BackButton";
import DeletionBlockedModal from "../components/DeletionBlockedModal";
import { PresenceDot, PresenceLabel } from "../components/PresenceBadge";
import { AffiliationSummary } from "../components/HospitalAffiliations";
import { getAffiliations, getPracticeLocations } from "../utils/affiliations";

const blue_book = "#7c8ae0";

function Avatar({ doctors }) {
  const [errored, setErrored] = useState(false);
  const nicknames = doctors.name
    .replace("Dr. ", "")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2);

  return (
    <div className="relative h-16 w-16 shrink-0">
      {errored || !doctors.photo ? (
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-teal-100 text-base font-semibold text-teal-700">
          {nicknames}
        </div>
      ) : (
        <img
          src={doctors.photo}
          alt={doctors.name}
          onError={() => setErrored(true)}
          className="h-16 w-16 rounded-full object-cover"
        />
      )}
      <PresenceDot online={doctors.isOnline} size="h-4 w-4" />
    </div>
  );
}

function formatFee(amount) {
  if (amount == null) return null;
  return `₱${Number(amount).toLocaleString()}`;
}

function DoctorInfo({ doctors }) {
  const fee = formatFee(doctors.fee);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <UserPen size={15} className="shrink-0 text-gray-700" />
          <h3 className="font-semibold text-gray-800">{doctors.name}</h3>
        </div>
        <PresenceLabel online={doctors.isOnline} />
      </div>
      {/* Primary hospital, with the rest behind a "+N more" toggle. */}
      <AffiliationSummary affiliations={doctors.affiliations} fallback={doctors.location} />
      {doctors.specialty && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
          <Stethoscope size={14} className="shrink-0 text-gray-400" />
          {doctors.specialty}
        </p>
      )}
      {/* Languages the doctor consults in — only shown once they have listed any. */}
      {doctors.languages && (
        <p className="mt-1 flex items-start gap-1.5 text-xs text-gray-500">
          <Languages size={14} className="mt-px shrink-0 text-gray-400" />
          <span className="min-w-0">{doctors.languages}</span>
        </p>
      )}
      <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-teal-700">
        <Banknote size={14} className="shrink-0 text-teal-500" />
        {fee ? `${fee} per consultation` : "Fee not set"}
      </p>
    </div>
  );
}

// One day of the doctor's weekly schedule: their hours, or "Off". These are
// consultation hours, not whether the doctor is online now (the dot on the
// photo and the "Online" label say that).
// Days with hours are buttons that open that day's times (DayTimesModal);
// on hover they take the app's green-button look: white, green outline (an
// inset shadow, so the chip doesn't change size) and teal text.
function Availability({ slot, onOpen }) {
  const base =
    "flex flex-col items-center justify-center rounded-md px-2.5 py-1 text-center text-[0.625rem] leading-tight transition-colors sm:px-3 sm:py-1.5 sm:text-[0.6875rem]";
  if (!slot.available) {
    return (
      <div className={`${base} bg-gray-100 text-gray-400`} title={`${slot.date}: no consultations`}>
        <span className="font-semibold sm:font-medium">{slot.date}</span>
        <span className="whitespace-nowrap">Off</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(slot)}
      aria-label={`See ${slot.dayName} consultation times`}
      title={`${slot.date}: ${slot.hours} — see times`}
      className={`${base} cursor-pointer bg-green-100 font-medium text-green-700 hover:bg-white hover:text-teal-700 hover:shadow-[inset_0_0_0_1px_#16a34a] focus-visible:bg-white focus-visible:text-teal-700 focus-visible:shadow-[inset_0_0_0_1px_#16a34a] focus-visible:outline-none`}
    >
      <span className="font-semibold sm:font-medium">{slot.date}</span>
      <span className="whitespace-nowrap">{slot.hours}</span>
    </button>
  );
}

// One day of a doctor's schedule as a booking step: pick one of the next few
// dates on that weekday, then a session time (cut the same way as on the
// booking page), and Book Now carries both into the booking wizard, which
// opens past its date/time step. Times already booked on the picked date are
// marked when the visitor is signed in (the slots endpoint needs a login);
// the booking page and the server re-check either way.
function DayTimesModal({ doctor, slot, onClose, onBook }) {
  const isDoctor = getCurrentUser()?.role === "doctor";
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const windows = (doctor.schedule || [])
    .filter((w) => w && w.is_active !== false && String(w.day_of_week).toLowerCase() === slot.key)
    .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
  const times = buildSlotsForDay(windows);
  const lengths = [...new Set(windows.map((w) => w.session_length_minutes || 30))];

  const [dates] = useState(() => upcomingDatesFor(slot.key, 4));
  const [dateKey, setDateKey] = useState(() => toDateKey(dates[0]));
  const [choice, setChoice] = useState(null);
  // Bookings on a date, tagged with that date so a slower answer for a date
  // the patient already left is never shown against the new one.
  const [bookedFor, setBookedFor] = useState({ date: null, rows: [] });
  const checksBooked = isAuthenticated() && !isDoctor;

  useEffect(() => {
    if (!checksBooked) return undefined;
    let active = true;
    getAvailableSlots(doctor.id, dateKey)
      .then((rows) => active && setBookedFor({ date: dateKey, rows: rows ?? [] }))
      .catch(() => active && setBookedFor({ date: dateKey, rows: [] }));
    return () => {
      active = false;
    };
  }, [doctor.id, dateKey, checksBooked]);

  const booked = bookedFor.date === dateKey ? bookedFor.rows : [];
  const loadingBooked = checksBooked && bookedFor.date !== dateKey;
  const statusOf = (t) => (overlapsBooked(t, booked) ? "booked" : hasStarted(t, dateKey) ? "past" : "open");
  // A choice that turns out to be taken once the date's bookings load no
  // longer counts as picked.
  const picked = choice && statusOf(choice) === "open" ? choice : null;

  const pickDate = (key) => {
    setDateKey(key);
    setChoice(null);
  };
  const todayKey = toDateKey(new Date());

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-day-times-title"
        className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-2xl bg-white shadow-xl animate-modal-in sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-green-100 text-green-700">
              <Clock size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="t2d-day-times-title" className="text-base font-bold text-gray-800">{slot.dayName}</h2>
              <p className="text-xs text-gray-500">
                {doctor.name} · {windows.map((w) => `${formatClock(w.start_time)} – ${formatClock(w.end_time)}`).join(", ")}
                {lengths.length === 1 ? ` · ${lengths[0]}-min sessions` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            data-tip="Close"
            className="t2d-tip flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="t2d-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <p className="mb-1.5 text-sm font-semibold text-gray-800">Date:</p>
          <div className="mb-4 grid grid-cols-4 gap-2" role="radiogroup" aria-label="Date">
            {dates.map((d) => {
              const key = toDateKey(d);
              const active = key === dateKey;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => pickDate(key)}
                  className={`rounded-lg px-2 py-1.5 text-center text-xs font-medium transition-colors ${
                    active
                      ? "bg-green-600 text-white"
                      : "bg-green-50 text-green-800 ring-1 ring-inset ring-green-100 hover:bg-white hover:ring-green-600"
                  }`}
                >
                  {key === todayKey ? "Today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </button>
              );
            })}
          </div>

          <p className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-gray-800">
            Time:
            {loadingBooked && <Loader2 size={13} className="animate-spin text-gray-400" aria-label="Checking booked times" />}
          </p>
          {times.length ? (
            <div className="space-y-2" role="radiogroup" aria-label="Time">
              {times.map((t) => {
                const status = statusOf(t);
                const disabled = status !== "open";
                const checked = picked?.start === t.start;
                return (
                  <label
                    key={t.start}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      disabled
                        ? "cursor-not-allowed border-gray-100 opacity-50"
                        : checked
                        ? "cursor-pointer border-green-500 bg-green-50"
                        : "cursor-pointer border-gray-200 hover:border-green-300"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-gray-800">
                      <input
                        type="radio"
                        name={`t2d-day-time-${doctor.id}`}
                        disabled={disabled}
                        checked={checked}
                        onChange={() => setChoice(t)}
                        className="accent-green-600"
                      />
                      {t.label}
                    </span>
                    <span className={disabled ? "text-red-500" : "text-green-600"}>
                      {status === "booked" ? "Already booked" : status === "past" ? "Time passed" : "Available"}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-gray-500">No full session fits in these hours.</p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-gray-300 bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
          >
            Close
          </button>
          {!isDoctor && (
            <GuestSignUpButton
              doctor={doctor}
              pick={picked ? { date: dateKey, start: picked.start, end: picked.end } : null}
              className="rounded-md border bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-indigo-50"
            />
          )}
          {!isDoctor && (
            <button
              type="button"
              disabled={!picked}
              title={picked ? undefined : "Pick a time first"}
              onClick={() => {
                onClose();
                onBook(doctor, { date: dateKey, start: picked.start, end: picked.end });
              }}
              className="rounded-md px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              style={{ backgroundColor: blue_book }}
            >
              Book Now
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// "09:00:00" -> "9AM", "13:30:00" -> "1:30PM"
function shortTime(t) {
  const [h, m] = String(t || "").split(":").map(Number);
  if (Number.isNaN(h)) return "";
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return m ? `${hour}:${String(m).padStart(2, "0")}${suffix}` : `${hour}${suffix}`;
}

// For a logged-out visitor, beside Book Now: create an account first. The
// doctor (and time, if picked) is remembered, so logging in to the new
// account continues to that booking.
function GuestSignUpButton({ doctor, pick = null, className }) {
  const navigate = useNavigate();
  if (isAuthenticated()) return null;
  return (
    <button
      type="button"
      onClick={() => {
        savePendingBooking(doctor, pick);
        navigate("/patient-register");
      }}
      className={className}
      style={{ borderColor: blue_book, color: blue_book }}
    >
      Sign Up
    </button>
  );
}

function CardButtons({ doctors, onBook, walkIn }) {
  const navigate = useNavigate();
  const isDoctor = getCurrentUser()?.role === "doctor";

  return (
    <div className="flex shrink-0 flex-wrap gap-3">
      <button
        data-guide="view-info"
        onClick={() => navigate("/doctor-info", { state: { doctor: doctors } })}
        className="rounded-md border border-gray-300 bg-gray-100 px-5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
      >
        View Info
      </button>
      {!isDoctor && (
        <GuestSignUpButton
          doctor={doctors}
          className="rounded-md border bg-white px-5 py-2 text-sm font-medium transition-colors hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        />
      )}
      {!isDoctor && walkIn && (
        // The doctor is online with their queue open: skip the calendar.
        <button
          type="button"
          onClick={() => navigate(`/consult-now/${doctors.id}`)}
          title={`${walkIn.waiting} waiting · ${formatWait(walkIn.estimated_wait_minutes)}`}
          className="inline-flex items-center gap-1.5 rounded-md bg-teal-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
                    <span className="t2d-live-dot h-1.5 w-1.5 shrink-0 rounded-full bg-white" aria-hidden="true" />
          Consult now
          <span className="rounded-full bg-white/20 px-1.5 text-xs">{walkIn.waiting} waiting</span>
        </button>
      )}
      {!isDoctor && (
        <button
          data-guide="book-now"
          onClick={() => (onBook ? onBook(doctors) : navigate("/patient-booking", { state: { doctor: doctors } }))}
          className="rounded-md px-5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          style={{ backgroundColor: blue_book }}
        >
          Book Now
        </button>
      )}
    </div>
  );
}

function DoctorCards({ doctors, onBook, walkIn }) {
  const navigate = useNavigate();
  const [openDay, setOpenDay] = useState(null);
  const book = (doc, pick) => (onBook ? onBook(doc, pick) : navigate("/patient-booking", { state: { doctor: doc, pick } }));
  return (
    <div className="rounded-xl border border-teal-300 bg-white p-5 shadow-sm md:border-gray-100 md:shadow-md">
      <div className="flex flex-col md:flex-row md:items-start md:gap-8">
        {/* Photo + key info */}
        <div className="flex gap-4 md:flex-1">
          <Avatar doctors={doctors} />
          <DoctorInfo doctors={doctors} />
        </div>

        {/* Bio */}
        <p className="mt-4 text-xs leading-relaxed text-gray-500 md:mt-0 md:flex-1">
          {doctors.bio}
        </p>
      </div>

      {/* Slots + actions (responsive across mobile, tablet, and desktop) */}
      <div className="mt-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="mb-1.5 text-[0.6875rem] font-semibold uppercase tracking-wide text-gray-400">Weekly consultation hours</p>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {(doctors.slots ?? []).map((slot, i) => (
              <Availability key={i} slot={slot} onOpen={setOpenDay} />
            ))}
          </div>
        </div>
        <CardButtons doctors={doctors} onBook={onBook} walkIn={walkIn} />
      </div>
      {openDay && <DayTimesModal doctor={doctors} slot={openDay} onClose={() => setOpenDay(null)} onBook={book} />}
    </div>
  );
}

// Complete set of weekdays matching DoctorAvailability.DayOfWeek choices
const WEEKDAY_CHIPS = [
  { label: "Mon", key: "monday" },
  { label: "Tue", key: "tuesday" },
  { label: "Wed", key: "wednesday" },
  { label: "Thu", key: "thursday" },
  { label: "Fri", key: "friday" },
  { label: "Sat", key: "saturday" },
  { label: "Sun", key: "sunday" },
];

// Every bookable doctor matching `term` (name, place or specialization —
// the backend's `search`), ready for the cards. Each card shows a
// weekly-availability preview and a starting fee, so every listed doctor's
// schedule and rates are fetched too, in parallel (the same public endpoints
// the detail and booking pages use). Specialization and region filters are
// applied afterwards, on this list, since both are free text on a profile.
async function fetchDirectory(term) {
  const data = await searchDoctors({ location: term });
  const items = data.items ?? [];
  const [availabilityByDoctor, ratesByDoctor] = await Promise.all([
    Promise.all(items.map((doc) => getDoctorAvailability(doc.id).catch(() => []))),
    Promise.all(items.map((doc) => getDoctorRates(doc.id).catch(() => []))),
  ]);
  return items.map((doc, i) => {
    // day -> "9AM–5PM" (earliest start to latest end of that day's slots)
    const byDay = {};
    for (const slot of availabilityByDoctor[i] ?? []) {
      if (!slot || slot.is_active === false) continue;
      const day = String(slot.day_of_week || "").toLowerCase().trim();
      const d = (byDay[day] ??= { start: slot.start_time, end: slot.end_time });
      if (slot.start_time < d.start) d.start = slot.start_time;
      if (slot.end_time > d.end) d.end = slot.end_time;
    }
    const weekdays = new Map(Object.entries(byDay).map(([day, d]) => [day, `${shortTime(d.start)}–${shortTime(d.end)}`]));
    const rates = ratesByDoctor[i] ?? [];
    const cheapestFee = rates.length ? rates.reduce((min, r) => Math.min(min, r.rate_amount), Infinity) : null;
    const schedule = (availabilityByDoctor[i] ?? []).filter((slot) => slot && slot.is_active !== false);
    return mapDoctor(doc, weekdays, cheapestFee, schedule);
  });
}

// Stands in for a list that has not loaded yet. One shared empty array (not a
// new [] each render), so memos that depend on it don't rerun for nothing.
const NONE = [];

// Maps the API's Doctor shape (first_name/last_name/specialization/practice_location/...)
// to the shape DoctorCards/Avatar/DoctorInfo expect (name/location/specialty/...).
function mapDoctor(doctor, availableWeekdays, cheapestFee, schedule = []) {
  return {
    id: doctor.id,
    name: `Dr. ${doctor.first_name} ${doctor.last_name}`.trim(),
    credentials: doctor.credentials,
    location: doctor.practice_location,
    hospital: doctor.hospital_name,
    affiliations: getAffiliations(doctor),
    // Every region the doctor has a hospital in — what the region filter checks.
    locations: getPracticeLocations(doctor),
    specialty: doctor.specialization,
    languages: doctor.languages || "",
    experience: doctor.work_experience_years,
    bio: doctor.bio,
    fee: cheapestFee,
    isOnline: Boolean(doctor.is_online),
    photo: doctor.profile_picture ? resolveMediaUrl(doctor.profile_picture) : "",
    // The raw weekly windows, for the day-times window.
    schedule,
    slots: WEEKDAY_CHIPS.map((d) => ({
      date: d.label,
      key: d.key,
      dayName: d.key.charAt(0).toUpperCase() + d.key.slice(1),
      available: availableWeekdays.has(d.key.toLowerCase()),
      hours: availableWeekdays.get(d.key.toLowerCase()) || "",
    })),
  };
}

// Page-number buttons for the paginated list: every page when there are only
// a few, otherwise the first, the last and the ones around the current page,
// with "…" standing in for each gap.
function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("gap-start");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("gap-end");
  pages.push(total);
  return pages;
}

function Pagination({ page, totalPages, rangeStart, rangeEnd, total, onChange }) {
  const arrow =
    "flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <nav
      aria-label="Doctor list pages"
      className="mt-8 flex flex-col items-center justify-between gap-3 text-sm text-gray-500 sm:flex-row"
    >
      <span>
        Showing {rangeStart}–{rangeEnd} of {total.toLocaleString()} doctors
      </span>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)} className={arrow}>
          <ChevronLeft size={16} />
        </button>
        {/* Page numbers from sm up; a phone gets "Page 2 of 7" instead, so
            the row never outgrows a narrow screen. */}
        <div className="hidden items-center gap-1.5 sm:flex">
          {pageNumbers(page, totalPages).map((p) =>
            typeof p === "number" ? (
              <button
                key={p}
                type="button"
                aria-label={`Page ${p}`}
                aria-current={p === page ? "page" : undefined}
                onClick={() => onChange(p)}
                className={`flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 font-medium transition ${
                  p === page
                    ? "border-teal-600 bg-teal-600 text-white"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {p}
              </button>
            ) : (
              <span key={p} aria-hidden="true" className="px-1">
                …
              </span>
            )
          )}
        </div>
        <span className="px-2 font-medium text-gray-700 sm:hidden">
          Page {page} of {totalPages}
        </span>
        <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => onChange(page + 1)} className={arrow}>
          <ChevronRight size={16} />
        </button>
      </div>
    </nav>
  );
}

// The doctor directory: search, filters and the list of doctor cards. It is
// one UI with two homes —
//   /patient-overview  guests (this file's default export): the whole list
//                      on one page, with the site footer
//   /find-doctors      logged-in patients (pages/PatientDoctors.jsx): the
//                      same list `pageSize` doctors at a time, no footer
// App.jsx sends each kind of visitor to the right one.
//
//   allowGuest - true for the public page; false makes it patients-only
//   pageSize   - doctors per page; omit to show the whole list
//   showFooter - whether the site footer follows the list
//   showBack   - a Back button in the top-left corner
//   guestBack  - guests' Back button (back where they came from, or the
//                landing page), on its own row just above the search bar
export function DoctorDirectory({ allowGuest = true, pageSize = null, showFooter = true, showBack = false, guestBack = false }) {
  // A wrong-role logged-in user (e.g. staff) is always redirected away; a
  // guest only when this is the patients-only version.
  useRoleGuard(allowGuest ? ["patient", "doctor"] : ["patient"], "/login", { allowGuest });
  // Landing's own specialization/region dropdowns hand their picks over via
  // router state (arrays of labels — any number of each can be selected).
  const location = useLocation();
  const navigate = useNavigate();
  // ?q= pre-fills the search box — how the patient dashboard's search bar
  // hands over what was typed there.
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get("q")?.trim() || "";
  // Search + results state (replaces the sampleDocs constant)
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const listTopRef = useRef(null);

  // Back goes to wherever the patient came from (dashboard, profile, a
  // doctor's page). Opened directly — a bookmark or a new tab — there is
  // nothing to go back to, so it goes to the dashboard instead.
  const handleBack = () => {
    if (location.key !== "default") navigate(-1);
    else navigate("/patient-dashboard");
  };
  const [deletionRequest, setDeletionRequest] = useState(null);
  const [showDeletionBlockedModal, setShowDeletionBlockedModal] = useState(false);

  useEffect(() => {
    const user = getCurrentUser();
    if (user?.role === "patient") {
      getMyDeletionRequest()
        .then(setDeletionRequest)
        .catch(() => {});
    }
  }, []);

  // `pick` ({ date, start, end }) comes from a day's times window; the
  // booking page then opens with that date and time already chosen.
  const handleBook = (doctor, pick) => {
    if (deletionRequest && (deletionRequest.status === "pending" || deletionRequest.status === "approved")) {
      setShowDeletionBlockedModal(true);
      return;
    }
    navigate("/patient-booking", { state: { doctor, pick } });
  };

  // Neither specialization nor region has a reliable backend field to filter
  // on (both are free text on the doctor's profile), so both are applied
  // client-side against the already-fetched list via keyword matching.
  const [specializations, setSpecializations] = useState(location.state?.specializations ?? []);
  const [regions, setRegions] = useState(location.state?.regions ?? []);
  // Only specializations/regions that currently have a bookable doctor.
  const available = useDoctorFilterOptions();
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const filtersRef = useRef(null);
  const locationRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (filtersRef.current && !filtersRef.current.contains(e.target)) setFiltersOpen(false);
      if (locationRef.current && !locationRef.current.contains(e.target)) setLocationOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

  // The list comes from the shared cache (api/queryClient.js), one entry per
  // search: coming back to this page shows the doctors at once and refreshes
  // them quietly (also when the browser tab is focused again, so schedule
  // changes show up). A new search loads its own entry.
  // Every listed doctor is loaded once; typing in the box filters this list
  // as you type (see textMatches below), with no Enter or wait needed.
  const directoryQuery = useQuery({
    queryKey: ["doctors", "directory", ""],
    queryFn: () => fetchDirectory(""),
  });
  const docs = directoryQuery.data ?? NONE;
  const loading = directoryQuery.isPending;
  const error = directoryQuery.data ? "" : directoryQuery.error?.message || "";

  // The list already filters as you type; pressing Enter or the search icon
  // just refreshes it (e.g. to pick up a doctor who has just been listed).
  const handleSearch = () => {
    setPage(1);
    directoryQuery.refetch();
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  };

  // Both dropdowns are multi-select: picking an option toggles it and leaves
  // the dropdown open so more can be added.
  const toggleValue = (list, value) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  // The two filters narrow each other: each dropdown only offers options
  // that have a doctor in combination with what's picked in the other one.
  const options = available.narrow(specializations, regions);

  // Changing one filter also drops any pick in the other that no longer has
  // a doctor in combination with it, so the results can't end up empty.
  const changeSpecializations = (next) => {
    setPage(1);
    setSpecializations(next);
    const stillOffered = available.narrow(next, []).regions;
    setRegions((prev) => prev.filter((r) => stillOffered.includes(r)));
  };

  const changeRegions = (next) => {
    setPage(1);
    setRegions(next);
    const stillOffered = available.narrow([], next).specializations;
    setSpecializations((prev) => prev.filter((s) => stillOffered.includes(s)));
  };

  const handleSelectSpecialization = (value) => changeSpecializations(toggleValue(specializations, value));

  const handleSelectRegion = (value) => changeRegions(toggleValue(regions, value));

  const clearSpecializations = () => changeSpecializations([]);

  const clearRegions = () => changeRegions([]);

  // Each doctor arrives with its activity status, but that's only a snapshot
  // from when the list loaded — this keeps the online dots current while the
  // page stays open, without refetching every schedule and rate.
  const onlineIds = useOnlineDoctors(docs.map((d) => d.id));
  const liveDocs = onlineIds ? docs.map((d) => ({ ...d, isOnline: onlineIds.has(d.id) })) : docs;

  // Neither has a backend field, so both are applied on the already-fetched
  // list. A doctor is shown if they match ANY selected specialization and ANY
  // selected region (an empty selection means no filter).
  const regionObjs = PH_REGIONS.filter((r) => regions.includes(r.label));
  const specObjs = SPECIALIZATIONS.filter((s) => specializations.includes(s.label));
  // What's typed in the box: every word must appear in the doctor's name,
  // specialization, hospitals or places.
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const textMatches = (d) => {
    if (!words.length) return true;
    const haystack = [d.name, d.specialty, d.location, d.hospital, ...(d.locations || []), ...(d.affiliations || []).map((a) => `${a.name} ${a.location}`)]
      .join(" ")
      .toLowerCase();
    return words.every((w) => haystack.includes(w));
  };
  const matchingDocs = liveDocs
    .filter(textMatches)
    .filter(
      (d) => !regionObjs.length || regionObjs.some((r) => d.locations.some((loc) => locationMatchesRegion(loc, r)))
    )
    .filter((d) => !specObjs.length || specObjs.some((s) => specialtyMatchesSpecialization(d.specialty, s)));
  const onlineCount = matchingDocs.filter((d) => d.isOnline).length;
  const visibleDocs = onlineOnly ? matchingDocs.filter((d) => d.isOnline) : matchingDocs;
  const activeFilterCount = specializations.length + regions.length;

  // Paging happens here, on the already-filtered list, so "page 2" always
  // means the next doctors of whatever the search and filters left.
  const totalPages = pageSize ? Math.max(1, Math.ceil(visibleDocs.length / pageSize)) : 1;
  const safePage = Math.min(page, totalPages);
  const pageStart = pageSize ? (safePage - 1) * pageSize : 0;
  const pagedDocs = pageSize ? visibleDocs.slice(pageStart, pageStart + pageSize) : visibleDocs;
  // Which of the doctors shown take walk-ins right now ("Consult now").
  const openQueues = useOpenQueues(pagedDocs.map((d) => d.id));

  const handlePageChange = (next) => {
    setPage(Math.min(Math.max(1, next), totalPages));
    // Start the new page from its first doctor rather than mid-list.
    listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex flex-col min-h-screen bg-white text-gray-800">

      <main className="flex-1 w-full mx-auto max-w-6xl px-4 pb-16 pt-6 md:px-6 md:pt-10">
        {/* Patients-only version: a Back button in the top-left corner. On a
            phone it sits on its own line above the heading; from md up it
            shares the heading's row, and the heading stays centred on the
            page (its side padding keeps the two from touching). */}
        <div className="relative">
          {showBack && (
            <button
              type="button"
              onClick={handleBack}
              className="mb-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 transition-all duration-300 hover:border-teal-400 hover:bg-teal-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 md:absolute md:left-0 md:top-1/2 md:mb-0 md:-translate-y-1/2"
            >
              <ArrowLeft size={16} />
              Back
            </button>
          )}
          <p className={`text-center text-sm text-gray-500 md:text-lg ${showBack ? "md:px-28" : ""}`}>
            Find Doctors and access care anywhere in the Philippines
          </p>
        </div>

        {/* data-guide attributes mark what the User Guide tour points at
            (see constants/userGuide.js). */}
        {/* One row only from lg up: at tablet width the search box and the
            three buttons don't fit side by side, so the buttons take their
            own row under it. */}
        {guestBack && (
          <div className="mt-6 md:mt-8">
            <BackButton fallback="/" />
          </div>
        )}
        <div data-guide="doctor-search" className={`${guestBack ? "mt-3" : "mt-6 md:mt-8"} flex flex-col gap-3 lg:flex-row lg:items-center`}>
          <div className="relative flex-1">
            <button
              type="button"
              onClick={handleSearch}
              aria-label="Search doctors"
              className="absolute left-4 top-1/2 -translate-y-1/2 text-teal-400 hover:text-teal-500 focus:outline-none"
            >
              <Search size={18} />
            </button>
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search by doctor name or specialization"
              className="w-full rounded-full border border-gray-200 py-2.5 pl-11 pr-4 text-sm text-gray-700 placeholder-gray-400 focus:border-teal-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-3 md:flex-row">
            <button
              type="button"
              onClick={() => {
                setPage(1);
                setOnlineOnly((v) => !v);
              }}
              aria-pressed={onlineOnly}
              title="Show only doctors who are online right now"
              className={`group flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-md border px-5 py-2.5 text-sm transition-all duration-300 cursor-pointer md:w-auto ${
                onlineOnly
                  ? "border-teal-400 bg-teal-300 text-white"
                  : "border-gray-200 text-gray-600 hover:border-teal-400 hover:bg-teal-300 hover:text-white"
              }`}
            >
              <Wifi size={16} />
              Online now
              {!loading && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none transition-colors duration-300 ${
                    onlineOnly
                      ? "bg-white/25 text-white"
                      : "bg-green-100 text-green-700 group-hover:bg-white/25 group-hover:text-white"
                  }`}
                >
                  {onlineCount}
                </span>
              )}
            </button>

            <div className="relative w-full md:w-auto md:flex-none" ref={locationRef}>
              <button
                type="button"
                onClick={() => {
                  setLocationOpen((v) => !v);
                  setFiltersOpen(false);
                }}
                aria-expanded={locationOpen}
                className={`flex w-full items-center justify-center gap-2 rounded-md border px-5 py-2.5 text-sm transition-all duration-300 cursor-pointer md:w-auto ${
                  regions.length
                    ? "border-teal-400 bg-teal-300 text-white"
                    : "border-gray-200 text-gray-600 hover:bg-teal-300 hover:text-white"
                }`}
              >
                <MapPinned size={16} />
                <span className="max-w-[10rem] truncate">
                  {regions.length > 1 ? `${regions.length} regions` : regions[0] || "Select Location"}
                </span>
              </button>

              {locationOpen && (
                <div className="absolute left-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-md border border-gray-100 bg-white p-2 shadow-lg md:left-auto md:right-0">
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-semibold text-gray-500">Region (Philippines)</span>
                    {regions.length > 0 && (
                      <button
                        type="button"
                        onClick={clearRegions}
                        className="text-xs font-medium text-teal-600 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="mt-1 flex flex-col gap-0.5 border-t border-gray-100 pt-1">
                    {available.loading ? (
                      <p className="px-2 py-1.5 text-sm text-gray-400">Loading…</p>
                    ) : options.regions.length === 0 ? (
                      <p className="px-2 py-1.5 text-sm text-gray-400">No regions available yet</p>
                    ) : (
                      options.regions.map((label) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => handleSelectRegion(label)}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-gray-700 hover:bg-teal-50"
                        >
                          {label}
                          {regions.includes(label) && <Check size={14} className="shrink-0 text-teal-500" />}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="relative w-full md:w-auto md:flex-none" ref={filtersRef}>
              <button
                type="button"
                onClick={() => {
                  setFiltersOpen((v) => !v);
                  setLocationOpen(false);
                }}
                aria-expanded={filtersOpen}
                className={`flex w-full items-center justify-center gap-2 rounded-md border px-5 py-2.5 text-sm transition-all duration-300 cursor-pointer md:w-auto ${
                  specializations.length
                    ? "border-teal-400 bg-teal-300 text-white"
                    : "border-teal-400 text-teal-600 hover:bg-teal-300 hover:text-white"
                }`}
              >
                <SlidersHorizontal size={16} />
                <span className="max-w-[10rem] truncate">
                  {specializations.length > 1
                    ? `${specializations.length} specializations`
                    : specializations[0] || "Filters"}
                </span>
              </button>

              {filtersOpen && (
                <div className="absolute right-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-md border border-gray-100 bg-white p-2 shadow-lg">
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-semibold text-gray-500">Specialization</span>
                    {specializations.length > 0 && (
                      <button
                        type="button"
                        onClick={clearSpecializations}
                        className="text-xs font-medium text-teal-600 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="mt-1 flex flex-col gap-0.5 border-t border-gray-100 pt-1">
                    {available.loading ? (
                      <p className="px-2 py-1.5 text-sm text-gray-400">Loading…</p>
                    ) : options.specializations.length === 0 ? (
                      <p className="px-2 py-1.5 text-sm text-gray-400">No specializations available yet</p>
                    ) : (
                      options.specializations.map((label) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => handleSelectSpecialization(label)}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-gray-700 hover:bg-teal-50"
                        >
                          {label}
                          {specializations.includes(label) && <Check size={14} className="shrink-0 text-teal-500" />}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {activeFilterCount > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {specializations.map((label) => (
              <span key={label} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-400 px-4 py-1.5 text-xs font-medium text-white">
                {label}
                <button type="button" onClick={() => handleSelectSpecialization(label)} aria-label={`Remove ${label} filter`}>
                  <X size={12} />
                </button>
              </span>
            ))}
            {regions.map((label) => (
              <span key={label} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-400 px-4 py-1.5 text-xs font-medium text-white">
                {label}
                <button type="button" onClick={() => handleSelectRegion(label)} aria-label={`Remove ${label} filter`}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        <p className="mt-6 text-center text-sm text-gray-500">
          We've found{" "}
          <span className="font-semibold text-gray-700">
            {loading ? "—" : visibleDocs.length.toLocaleString()}
          </span>{" "}
          {visibleDocs.length === 1 ? "physician" : "physicians"} available for online consultation.
        </p>

        <div ref={listTopRef} className="mt-6 flex scroll-mt-24 flex-col gap-5">
          {loading ? (
            <p className="py-10 text-center text-sm text-gray-500">Loading doctors…</p>
          ) : error ? (
            <p className="py-10 text-center text-sm" style={{ color: "#dc2626" }}>
              {error}
            </p>
          ) : visibleDocs.length ? (
            pagedDocs.map((doctors) => <DoctorCards key={doctors.id} doctors={doctors} onBook={handleBook} walkIn={openQueues.get(doctors.id)} />)
          ) : onlineOnly && matchingDocs.length ? (
            <p className="py-10 text-center text-sm text-gray-500">
              None of these doctors are online right now. Turn off “Online now” to see everyone — you can still
              book a doctor who is offline.
            </p>
          ) : (
            <p className="py-10 text-center text-sm text-gray-500">
              No doctors found. Try a different search.
            </p>
          )}
        </div>

        {pageSize && !loading && !error && visibleDocs.length > pageSize && (
          <Pagination
            page={safePage}
            totalPages={totalPages}
            rangeStart={pageStart + 1}
            rangeEnd={Math.min(pageStart + pageSize, visibleDocs.length)}
            total={visibleDocs.length}
            onChange={handlePageChange}
          />
        )}
      </main>

      <DeletionBlockedModal
        open={showDeletionBlockedModal}
        onClose={() => setShowDeletionBlockedModal(false)}
        scheduledDate={deletionRequest?.scheduled_deletion_date}
      />

      {showFooter && <Footer />}
    </div>
  );
}

// The public doctor search, for visitors who are not logged in.
export default function PatientOverview() {
  return <DoctorDirectory guestBack={!isAuthenticated()} />;
}
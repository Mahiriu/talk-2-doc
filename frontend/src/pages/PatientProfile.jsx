import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  X,
  VenusAndMars,
  CalendarDays,
  Phone,
  Mail,
  Stethoscope,
  CalendarClock,
  Search,
  Clock,
  DoorOpen,
  FilePlus2,
  Pencil,
  Camera,
  BadgeCheck,
  Download,
  Loader2,
  ChevronDown,
  FlaskConical,
  Send,
  Pill,
} from "lucide-react";

import { getCurrentUser, saveUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { resolveMediaUrl } from "../api/axios";
import { getPatientAppointments } from "../api/patientAppointmentHandler";
import { getDoctorById } from "../api/doctorAppointmentHandler";
import { listMyEmr, listPrescriptions, listPrescriptionFiles, listMyLabRequests, listMyReferrals } from "../api/emrHandler";
import PrescriptionFileRow from "../components/PrescriptionFileRow";
import BetaTesterBadge from "../components/BetaTesterBadge";
import { getRecordsUnread, markRecordsRead, NOTIFICATIONS_CHANGED_EVENT } from "../api/notificationHandler";
import {
  getMyPatientProfile,
  updateMyPatientProfile,
  uploadMyPatientPhoto,
} from "../api/patientProfileHandler";
import { downloadEmrPdf } from "../utils/emrPdf";
import EmrRevisionHistory from "../components/EmrRevisionHistory";
import { downloadLabRequestPdf } from "../utils/labRequestPdf";
import { downloadReferralPdf } from "../utils/referralPdf";
import { labTestLabel } from "../constants/labTests";
import PhotoCropModal, { useFilePreview } from "../components/PhotoCropModal";
import DatePicker from "../components/DatePicker";
import { isValidPhone } from "../utils/validators";

const Colors = {
  headerBg: "#d9ebef",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  fieldBg: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  greenCard: "#e7f8ee",
  greenCardBorder: "#c8ecd7",
  blue: "#658fea",
  blueHover: "#5179de",
};

const TABS = [
  { key: "account", label: "Account" },
  { key: "doctor", label: "My Doctor" },
  { key: "prescription", label: "Prescription" },
  { key: "notes", label: "Notes" },
  { key: "labs", label: "Lab Requests" },
  { key: "referrals", label: "Referrals" },
];

// One profile tab: a rounded pill with even padding and centered text, so its
// hover ring is round. The active underline is a separate bar that sits on
// the tab row's bottom border (8px margin + 1px border below the pill), where
// the old border-bottom underline was.
function ProfileTab({ label, active, onClick, badge = 0 }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative mb-2 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-center text-sm font-medium transition"
      style={{ color: active ? Colors.blue : Colors.textMute, "--btn-pulse": "rgba(101, 143, 234, 0.45)" }}
    >
      {label}
      {badge > 0 && (
        <span
          aria-label={`${badge} new`}
          className="flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full px-1 text-[0.6875rem] font-semibold leading-none text-white"
          style={{ background: "#dc2626" }}
        >
          {badge > 9 ? "9+" : badge}
        </span>
      )}
      <span
        aria-hidden="true"
        className="absolute inset-x-3 -bottom-[9px] h-0.5 rounded-full"
        style={{ background: active ? Colors.blue : "transparent" }}
      />
    </button>
  );
}

function nicknames(name) {
  const parts = name.split(" ").filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

// Keeps the first 2 and last 5 digits visible, masks the rest — mirrors the
// masked display in the mobile mockup so a phone number isn't shown in full.
function maskPhone(phone) {
  if (!phone) return "";
  const digits = phone.replace(/\s/g, "");
  if (digits.length <= 7) return digits;
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 7)}${digits.slice(-5)}`;
}

function formatBirthdate(dob) {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return dob;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function formatAppointment(date) {
  if (!date || Number.isNaN(date.getTime())) return null;
  return {
    date: date.toLocaleDateString("en-US", { month: "long", day: "numeric" }),
    time: date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  };
}

// Active statuses that can represent upcoming appointments
const ACTIVE_APPOINTMENT_STATUSES = new Set([
  "confirmed",
  "in_progress",
  "pending_confirmation",
  "awaiting_payment",
  "pending",
  "rescheduled",
]);

// The API returns schedule_date + schedule_time as separate fields (no
// combined timestamp), so every place that needs "when" combines them here.
// Accounts for reschedule_date and reschedule_time when an appointment has been rescheduled.
function appointmentDateTime(a) {
  if (!a) return null;
  const dateStr = a.is_reschedule && a.reschedule_date ? a.reschedule_date : a.schedule_date;
  const timeStr = a.is_reschedule && a.reschedule_time ? a.reschedule_time : (a.schedule_time || "00:00:00");
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T${timeStr}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function FieldRow({ icon: Icon, label, value }) {
  return (
    <div
      className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
      style={{ background: Colors.fieldBg }}
    >
      <span className="flex shrink-0 items-center gap-2 text-xs font-medium" style={{ color: Colors.textMute }}>
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          style={{ background: Colors.greenTint, color: Colors.green }}
        >
          <Icon size={12} />
        </span>
        {label}
      </span>
      <span className="min-w-0 truncate text-right text-sm font-semibold" style={{ color: Colors.textDark }}>
        {value || "Not provided yet"}
      </span>
    </div>
  );
}

// Shared full-width card used by the My Doctor / Prescription / Lab Test /
// Other Notes tabs: a title + search row on top, a divided list (or the
// empty state) below.
function ListPanel({ title, search, onSearch, isEmpty, children }) {
  return (
    <div className="rounded-2xl border bg-white" style={{ borderColor: Colors.cardBorder }}>
      <div
        className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        style={{ borderColor: Colors.cardBorder }}
      >
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          {title}
        </h2>
        <div className="relative w-full sm:w-64">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
          <input
            value={search}
            onChange={onSearch}
            placeholder="Search"
            className="w-full rounded-full border bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
            style={{ borderColor: Colors.cardBorder }}
          />
        </div>
      </div>
      <div className={isEmpty ? "" : "divide-y divide-slate-100"}>
        {children}
      </div>
      {isEmpty && <div className="h-14 border-t" style={{ borderColor: Colors.cardBorder }} />}
    </div>
  );
}

function EmptyPanelState({ message }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <FilePlus2 size={36} style={{ color: Colors.green }} />
      <p className="max-w-xs text-sm" style={{ color: Colors.textDark }}>
        {message}
      </p>
      <Link to="/find-doctors" className="text-sm font-medium" style={{ color: Colors.blue }}>
        Find a doctor?
      </Link>
    </div>
  );
}

function PanelLoading() {
  return (
    <p className="py-16 text-center text-sm" style={{ color: Colors.textMute }}>
      Loading…
    </p>
  );
}

function DoctorRow({ doctor, info }) {
  const dateLabel = info.date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const timeLabel = info.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const photoUrl = doctor?.profile_picture ? resolveMediaUrl(doctor.profile_picture) : "";
  const name = doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim() : "Doctor";

  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 items-center gap-3">
        {photoUrl ? (
          <img src={photoUrl} alt={name} className="h-11 w-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
            style={{ background: avatarColor(name), color: "#374151" }}
          >
            {nicknames(name)}
          </span>
        )}
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
              {name}
            </p>
            {doctor?.is_beta_tester && <BetaTesterBadge />}
          </div>
          <p className="truncate text-xs" style={{ color: Colors.textMute }}>
            {doctor?.specialization || "General Medicine"}
          </p>
          {info.appointment.consultation_type && (
            <p className="truncate text-xs" style={{ color: Colors.textMute }} title={info.appointment.consultation_type}>
              {info.appointment.consultation_type}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-6">
        <div className="text-xs" style={{ color: Colors.textMute }}>
          <p className="flex items-center gap-1.5">
            <CalendarDays size={13} />
            {info.isUpcoming ? "Next consultation is on " : "Last consultation was on "}
            {dateLabel}
          </p>
          <p className="mt-1 flex items-center gap-1.5">
            <Clock size={13} />
            {timeLabel}
          </p>
        </div>
        {info.appointment.room_available ? (
          <Link
            to={`/room/${info.appointment.id}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition"
            style={{ background: Colors.blue }}
          >
            <DoorOpen size={13} />
            Go to Room
          </Link>
        ) : (
          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium text-slate-400 bg-slate-100 cursor-not-allowed"
            title="Room access is only available once confirmed by the doctor"
          >
            <DoorOpen size={13} />
            Go to Room
          </span>
        )}
      </div>
    </div>
  );
}

// One consultation's prescription: like a paper Rx slip, every medicine the
// doctor prescribed at that visit together, with one PDF for all of them.
function PrescriptionVisitCard({ visit, onDownload, downloading = false, highlighted = false }) {
  const count = visit.medicines.length;
  // The PDF is written from the typed medicines; an uploaded file is its own copy.
  const canDownload = onDownload && count > 0;
  const summary = [
    count > 0 && `${count} ${count === 1 ? "medicine" : "medicines"}`,
    visit.files.length > 0 && `${visit.files.length} uploaded ${visit.files.length === 1 ? "file" : "files"}`,
  ].filter(Boolean).join(" · ");
  const downloadButton = (full) => (
    <button
      type="button"
      onClick={onDownload}
      disabled={downloading}
      aria-label="Download Prescription"
      className={`${
        full ? "flex w-full justify-center rounded-xl py-2.5" : "hidden rounded-full px-3 py-1.5 sm:inline-flex"
      } items-center gap-1.5 border text-xs font-semibold shadow-2xs transition hover:bg-slate-50 disabled:opacity-50`}
      style={full ? { borderColor: "#bbf7d0", background: "#f0fdf4", color: "#15803d" } : { borderColor: Colors.cardBorder, color: Colors.textDark, background: "#fff" }}
    >
      {downloading ? <Loader2 size={13} className="animate-spin text-emerald-600" /> : <Download size={13} className="text-emerald-600" />}
      <span>{downloading ? "Preparing PDF…" : full ? "Download Prescription (PDF)" : "Download PDF"}</span>
    </button>
  );
  return (
    <div id={`rx-${visit.emrId}`} className={`flex scroll-mt-24 flex-col gap-3 p-4 transition-colors duration-700 sm:p-5 ${highlighted ? "rounded-2xl bg-teal-50/60 ring-2 ring-inset ring-teal-400" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Pill size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
              {summary}
            </p>
            <p className="text-xs" style={{ color: Colors.textMute }}>
              Consultation on {visit.dateLabel}
            </p>
          </div>
        </div>
        {canDownload && downloadButton(false)}
      </div>

      {count > 0 && (
      <ol className="divide-y overflow-hidden rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
        {visit.medicines.map((rx, i) => (
          <li key={rx.id} className="flex gap-3 px-3.5 py-2.5" style={{ borderColor: Colors.cardBorder }}>
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[0.6875rem] font-semibold text-teal-700">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>{rx.medication_name}</p>
              <p className="text-xs" style={{ color: Colors.textMute }}>
                {[rx.dosage, rx.frequency, rx.duration].filter(Boolean).join(" • ")}
              </p>
              {rx.instructions && (
                <p className="mt-0.5 text-xs" style={{ color: Colors.textDark }}>{rx.instructions}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
      )}

      {visit.files.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
          {visit.files.map((file) => (
            <li key={file.id} className="px-3.5 py-2.5" style={{ borderColor: Colors.cardBorder }}>
              <PrescriptionFileRow file={file} />
            </li>
          ))}
        </ul>
      )}

      {visit.doctorName && (
        <p className="text-xs font-medium" style={{ color: Colors.blue }}>
          From: {visit.doctorName}
        </p>
      )}
      {canDownload && (
        <div className="border-t pt-2.5 sm:hidden" style={{ borderColor: Colors.cardBorder }}>
          {downloadButton(true)}
        </div>
      )}
    </div>
  );
}

// One lab request: the tests (each on its own line), why, how to prepare,
// who asked, and a PDF to bring to the laboratory.
function LabRequestRow({ lab, onDownload, downloading = false, highlighted = false }) {
  const tests = [...lab.tests.map((code) => labTestLabel(code)), ...(lab.other_tests ? [lab.other_tests] : [])];
  const downloadButton = (full) => (
    <button
      type="button"
      onClick={onDownload}
      disabled={downloading}
      aria-label="Download lab request"
      className={`${full ? "flex w-full justify-center rounded-xl py-2.5" : "hidden rounded-full px-3 py-1.5 sm:inline-flex"} items-center gap-1.5 border text-xs font-semibold shadow-2xs transition hover:bg-slate-50 disabled:opacity-50`}
      style={{ borderColor: Colors.cardBorder, color: Colors.textDark, background: "#fff" }}
    >
      {downloading ? <Loader2 size={13} className="animate-spin text-emerald-600" /> : <Download size={13} className="text-emerald-600" />}
      <span>{downloading ? "Preparing PDF…" : "Download PDF"}</span>
    </button>
  );
  return (
    <div id={`lab-${lab.id}`} className={`flex scroll-mt-24 flex-col gap-2.5 p-4 transition-colors duration-700 sm:p-5 ${highlighted ? "rounded-2xl bg-teal-50/60 ring-2 ring-inset ring-teal-400" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <FlaskConical size={17} />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" style={{ color: Colors.textDark }}>
              {tests.length} lab {tests.length === 1 ? "test" : "tests"}
              {lab.priority === "urgent" && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-red-600">Urgent</span>
              )}
            </p>
            <p className="text-xs" style={{ color: Colors.textMute }}>
              {lab.reference} · {new Date(lab.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </p>
          </div>
        </div>
        {onDownload && downloadButton(false)}
      </div>
      <ul className="space-y-1 pl-1">
        {tests.map((t) => (
          <li key={t} className="flex items-start gap-2 text-sm" style={{ color: Colors.textDark }}>
            <span className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" aria-hidden="true" />
            {t}
          </li>
        ))}
      </ul>
      <DetailLine label="Reason" value={lab.clinical_impression} />
      {lab.preparation && (
        <p className="rounded-lg px-3 py-2 text-xs" style={{ background: "#fefce8", color: "#a16207" }}>
          <span className="font-semibold">Before your tests: </span>
          {lab.preparation}
        </p>
      )}
      {lab.doctor_name && (
        <p className="text-xs font-medium" style={{ color: Colors.blue }}>
          From: {lab.doctor_name}
        </p>
      )}
      {onDownload && <div className="border-t pt-2.5 sm:hidden" style={{ borderColor: Colors.cardBorder }}>{downloadButton(true)}</div>}
    </div>
  );
}

// One referral: where to go and why, who referred, and the form to bring.
function ReferralRow({ referral, onDownload, downloading = false, highlighted = false }) {
  const emergency = referral.category === "emergency";
  const downloadButton = (full) => (
    <button
      type="button"
      onClick={onDownload}
      disabled={downloading}
      aria-label="Download referral"
      className={`${full ? "flex w-full justify-center rounded-xl py-2.5" : "hidden rounded-full px-3 py-1.5 sm:inline-flex"} items-center gap-1.5 border text-xs font-semibold shadow-2xs transition hover:bg-slate-50 disabled:opacity-50`}
      style={{ borderColor: Colors.cardBorder, color: Colors.textDark, background: "#fff" }}
    >
      {downloading ? <Loader2 size={13} className="animate-spin text-emerald-600" /> : <Download size={13} className="text-emerald-600" />}
      <span>{downloading ? "Preparing PDF…" : "Download PDF"}</span>
    </button>
  );
  return (
    <div id={`ref-${referral.id}`} className={`flex scroll-mt-24 flex-col gap-2.5 p-4 transition-colors duration-700 sm:p-5 ${highlighted ? "rounded-2xl bg-teal-50/60 ring-2 ring-inset ring-teal-400" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Send size={16} />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" style={{ color: Colors.textDark }}>
              {referral.receiving_facility}
              {emergency && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-red-600">Emergency</span>}
            </p>
            <p className="text-xs" style={{ color: Colors.textMute }}>
              {referral.reference} · {new Date(referral.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </p>
          </div>
        </div>
        {onDownload && downloadButton(false)}
      </div>
      <div className="space-y-1">
        <DetailLine label="See" value={referral.receiving_doctor} />
        <DetailLine label="Address" value={referral.receiving_address} />
        <DetailLine label="Contact" value={referral.receiving_contact} />
        <DetailLine label="Referred for" value={referral.reason_labels.join(", ")} />
        <DetailLine label="Details" value={referral.reason_details} />
      </div>
      {emergency && (
        <p className="text-xs font-semibold text-red-600">Please go as soon as possible, and bring this form.</p>
      )}
      {referral.doctor_name && (
        <p className="text-xs font-medium" style={{ color: Colors.blue }}>
          From: {referral.doctor_name}
        </p>
      )}
      {onDownload && <div className="border-t pt-2.5 sm:hidden" style={{ borderColor: Colors.cardBorder }}>{downloadButton(true)}</div>}
    </div>
  );
}

// Detail row used inside the expanded "full record" view — plain label/value
// pairs so a patient with no medical background can still follow along.
function DetailLine({ label, value }) {
  if (!value) return null;
  return (
    <p className="text-xs" style={{ color: Colors.textDark }}>
      <span className="font-semibold" style={{ color: Colors.textMute }}>{label}: </span>
      {value}
    </p>
  );
}

// Doctors' notes are usually written (or drafted by AI Scribe) as S.O.A.P.
// notes: one run of text with "Subjective: … Objective: … Assessment: …
// Plan: …" inside it. This splits that text at those four headings so each
// part can be laid out on its own.
//
// Returns { intro, sections: [{ label, text }] }. `sections` is empty when
// the notes aren't in that format (fewer than two headings found), and the
// caller shows them as ordinary text.
const SOAP_HEADING = /\b(Subjective|Objective|Assessment|Plan)\s*:/gi;

const SOAP_ORDER = ["subjective", "objective", "assessment", "plan"];

function parseSoapNotes(notes) {
  // Only headings that come in S, O, A, P order count, so a stray "plan:"
  // in the middle of a sentence doesn't start a section of its own.
  const matches = [];
  let nextRank = 0;
  for (const m of notes.matchAll(SOAP_HEADING)) {
    const rank = SOAP_ORDER.indexOf(m[1].toLowerCase());
    if (rank >= nextRank) {
      matches.push(m);
      nextRank = rank + 1;
    }
  }
  if (matches.length < 2) return { intro: notes.trim(), sections: [] };
  return {
    intro: notes.slice(0, matches[0].index).trim(),
    sections: matches.map((m, i) => ({
      label: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(),
      text: notes.slice(m.index + m[0].length, matches[i + 1]?.index ?? notes.length).trim(),
    })),
  };
}

// The doctor's notes for one visit. S.O.A.P. notes get one block per part —
// heading above, text below, room between them; anything else keeps its own
// line breaks and gets the same comfortable line height.
function NotesBlock({ notes }) {
  if (!notes) return null;
  const { intro, sections } = parseSoapNotes(notes);
  const body = "whitespace-pre-line break-words text-xs leading-relaxed sm:text-sm sm:leading-relaxed";

  return (
    <div>
      <p className="text-xs font-semibold" style={{ color: Colors.textMute }}>
        Notes
      </p>
      {intro && (
        <p className={`mt-1 ${body}`} style={{ color: Colors.textDark }}>
          {intro}
        </p>
      )}
      {sections.length > 0 && (
        <dl className="mt-2 space-y-3 border-l-2 pl-3 sm:pl-4" style={{ borderColor: Colors.cardBorder }}>
          {sections.map((section, i) => (
            <div key={`${section.label}-${i}`}>
              <dt className="text-xs font-semibold uppercase tracking-wide" style={{ color: Colors.blue }}>
                {section.label}
              </dt>
              <dd className={`mt-0.5 ${body}`} style={{ color: Colors.textDark }}>
                {section.text || "—"}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// A clean, plain-language summary card per visit — shows only what the
// patient needs from the record: what was diagnosed, the doctor's notes,
// and what was prescribed (everything else the doctor captured stays
// internal to the doctor's own working copy of the EMR).
function MedicalRecordCard({ record, prescriptions = [], patientProfile = null, doctor = null }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const dateLabel = new Date(record.date).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      await downloadEmrPdf({
        ...record,
        prescriptions,
        patient_name: record.patient_name || (patientProfile ? `${patientProfile.first_name} ${patientProfile.last_name}`.trim() : ""),
        patient_birthdate: record.patient_birthdate || patientProfile?.date_of_birth,
        patient_age: record.patient_age,
        patient_contact: patientProfile?.phone,
        doctor_name: record.doctor_name || (doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim() : ""),
        doctor_license_number: record.doctor_license_number || record.signed_by_license,
        doctor_ptr_number: record.doctor_ptr_number || record.registration_number,
      });
    } catch (err) {
      setDownloadError(err.message || "Could not generate the PDF. Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold" style={{ color: Colors.textMute }}>{dateLabel}</p>
          {record.doctor_name && (
            <p className="text-xs font-medium" style={{ color: Colors.blue }}>{record.doctor_name}</p>
          )}
        </div>
        {/* Wraps onto a second line on narrow phones instead of pushing the
            card wider (Signed + Amended + Download don't fit in one row). */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {record.signed_at ? (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold"
              style={{ background: Colors.greenTint, color: Colors.green }}
            >
              <BadgeCheck size={12} />
              Signed by {record.signed_by_name || record.doctor_name} on{" "}
              {new Date(record.signed_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </span>
          ) : (
            <span
              className="rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold"
              style={{ background: "#fef9c3", color: "#a16207" }}
            >
              Draft
            </span>
          )}
          {record.amended_at && (
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              title={`Amended on ${new Date(record.amended_at).toLocaleDateString()} — see what changed`}
              className="rounded-full bg-amber-100 px-2.5 py-1 text-[0.6875rem] font-semibold text-amber-800 transition hover:bg-amber-200"
            >
              Amended
            </button>
          )}
          {record.signed_at && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              aria-label="Download Medical Record"
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold shadow-2xs transition hover:bg-slate-50 disabled:cursor-default disabled:opacity-50 cursor-pointer"
              style={{ borderColor: Colors.cardBorder, color: Colors.textDark, background: "#fff" }}
            >
              {downloading ? (
                <Loader2 size={13} className="animate-spin text-emerald-600" />
              ) : (
                <Download size={13} className="text-emerald-600" />
              )}
              <span className="hidden sm:inline">Download</span>
            </button>
          )}
        </div>
      </div>

      {downloadError && (
        <p className="text-[0.6875rem]" style={{ color: "#dc2626" }}>{downloadError}</p>
      )}
      {historyOpen && <EmrRevisionHistory emrId={record.id} onClose={() => setHistoryOpen(false)} />}

      <div className="mt-1 space-y-3">
        <DetailLine label="Diagnosis" value={record.diagnosis} />
        <NotesBlock notes={record.notes} />
      </div>

      {prescriptions.length > 0 && (
        <div className="mt-2 rounded-xl p-3" style={{ background: Colors.fieldBg }}>
          <p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
            Prescriptions
          </p>
          <div className="divide-y divide-slate-200">
            {prescriptions.map((rx) => (
              <div key={rx.id} className="space-y-1 py-2 first:pt-0 last:pb-0">
                <DetailLine label="Medicine Name" value={rx.medication_name} />
                <DetailLine label="Dosage" value={rx.dosage} />
                <DetailLine label="Frequency" value={rx.frequency} />
                <DetailLine label="Duration" value={rx.duration} />
                <DetailLine label="Instructions" value={rx.instructions} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EditProfileModal({ profile, onClose, onSaved }) {
  const [form, setForm] = useState({
    first_name: profile?.first_name || "",
    last_name: profile?.last_name || "",
    email: profile?.email || "",
    gender: profile?.gender || "",
    address: profile?.address || "",
    phone: profile?.phone || "",
    date_of_birth: profile?.date_of_birth || "",
  });
  const [photoFile, setPhotoFile] = useState(null);
  const [rawPhotoFile, setRawPhotoFile] = useState(null);
  const photoPreview = useFilePreview(photoFile);
  const fileInputRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setError("First name and last name are required.");
      return;
    }
    // Checked here so the patient gets a clear message straight away. The
    // number may be left blank (a Google sign-up has none yet), but a number
    // that is typed has to be a real one.
    if (form.phone && !isValidPhone(form.phone)) {
      setError("Enter a valid mobile number: 11 digits starting with 09.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (photoFile) {
        await uploadMyPatientPhoto(photoFile);
      }
      const updated = await updateMyPatientProfile({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email?.trim() || undefined,
        gender: form.gender,
        address: form.address,
        // Left out when blank: the server only accepts a complete number,
        // and "no change" is what an empty box should mean.
        phone: form.phone || undefined,
        date_of_birth: form.date_of_birth || null,
      });
      onSaved(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-gray-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";
  const labelClass = "mb-1 block text-xs font-semibold text-gray-600";

  const currentPhoto = photoPreview || resolveMediaUrl(profile?.profile_picture);
  const previewName = `${form.first_name} ${form.last_name}`.trim() || "Patient";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-8">
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold" style={{ color: Colors.textDark }}>
            Edit Profile
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-m-1 flex items-center justify-center rounded-full p-1 text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>

        <div className="mb-5 flex items-center gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Change profile photo"
            className="relative h-20 w-20 shrink-0 rounded-full"
            style={{ "--btn-pulse": "rgba(37, 99, 235, 0.42)" }}
          >
            <span className="block h-20 w-20 overflow-hidden rounded-full border border-dashed border-gray-300 bg-gray-50">
              {currentPhoto ? (
                <img src={currentPhoto} alt="Profile preview" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center" style={{ background: avatarColor(previewName), color: "#374151" }}>
                  {nicknames(previewName)}
                </span>
              )}
            </span>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white" style={{ background: Colors.blue, color: "white" }}>
              <Camera size={13} />
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              setRawPhotoFile(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />
          <p className="text-xs" style={{ color: Colors.textMute }}>
            Click the photo to upload a new one. You'll be able to zoom and reposition it before saving.
          </p>
        </div>

        {rawPhotoFile && (
          <PhotoCropModal
            file={rawPhotoFile}
            accentColor={Colors.green}
            borderColor={Colors.cardBorder}
            onCancel={() => setRawPhotoFile(null)}
            onConfirm={(cropped) => {
              setPhotoFile(cropped);
              setRawPhotoFile(null);
            }}
          />
        )}

        <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>First Name</label>
            <input className={inputClass} value={form.first_name} onChange={set("first_name")} />
          </div>
          <div>
            <label className={labelClass}>Last Name</label>
            <input className={inputClass} value={form.last_name} onChange={set("last_name")} />
          </div>
          <div>
            <label className={labelClass}>Gender</label>
            <div className="relative">
              <select className={`${inputClass} appearance-none pr-9`} value={form.gender} onChange={set("gender")}>
                <option value="">Select…</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
              <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
            </div>
          </div>
          <div>
            <label className={labelClass}>Birthdate</label>
            <DatePicker
              value={form.date_of_birth}
              onChange={(iso) => setForm((f) => ({ ...f, date_of_birth: iso }))}
              label="Birthdate"
              maxDate={new Date().toISOString().slice(0, 10)}
              triggerClassName={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Mobile Number</label>
            <input
              className={inputClass}
              type="tel"
              inputMode="numeric"
              maxLength={11}
              placeholder="09XXXXXXXXX"
              value={form.phone}
              // Digits only, so letters and spaces can never be typed in.
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, "").slice(0, 11) }))}
            />
          </div>
        </div>

        {error && (
          <p className="mt-4 text-sm" style={{ color: "#dc2626" }}>
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: Colors.cardBorder }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            style={{ background: Colors.blue }}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PatientProfile() {
  useRoleGuard(["patient"]);
  const navigate = useNavigate();
  // The open tab lives in the address (?tab=), so the sidebar's My Records
  // links, the dashboard and search can all open one directly.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab = TABS.some((t) => t.key === requestedTab) ? requestedTab : "account";
  // A notification can point at one form: ?visit= (a prescription's
  // consultation) or ?item= (a lab request or referral).
  const focusKey = searchParams.get("visit")
    ? `rx-${searchParams.get("visit")}`
    : searchParams.get("item") && (tab === "labs" || tab === "referrals")
      ? `${tab === "labs" ? "lab" : "ref"}-${searchParams.get("item")}`
      : null;
  const [highlightKey, setHighlightKey] = useState(null);

  // New prescriptions / lab requests / referrals, shown on the phone tabs
  // (the sidebar shows the same counts on tablets and desktops).
  const [recordsUnread, setRecordsUnread] = useState({});
  useEffect(() => {
    let active = true;
    const load = () => getRecordsUnread().then((c) => active && setRecordsUnread(c || {})).catch(() => {});
    load();
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, load);
    };
  }, []);

  // Opening one of those tabs means the patient has seen what's new there.
  useEffect(() => {
    if (tab === "prescription" || tab === "labs" || tab === "referrals") markRecordsRead(tab).catch(() => {});
  }, [tab]);
  const [search, setSearch] = useState("");

  const [appointments, setAppointments] = useState([]);
  const [loadingAppt, setLoadingAppt] = useState(true);

  const [emrList, setEmrList] = useState([]);
  const [loadingEmr, setLoadingEmr] = useState(true);

  const [prescriptions, setPrescriptions] = useState([]);
  const [prescriptionFiles, setPrescriptionFiles] = useState([]);
  const [loadingPrescriptions, setLoadingPrescriptions] = useState(true);
  const [labRequests, setLabRequests] = useState([]);
  const [loadingLabs, setLoadingLabs] = useState(true);
  const [referrals, setReferrals] = useState([]);
  const [loadingReferrals, setLoadingReferrals] = useState(true);

  const [doctorsById, setDoctorsById] = useState({});
  const [loadingDoctors, setLoadingDoctors] = useState(true);

  const [profile, setProfile] = useState(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let active = true;
    getMyPatientProfile()
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getPatientAppointments()
      .then((data) => {
        if (active) setAppointments(data ?? []);
      })
      .catch(() => {
        if (active) setAppointments([]);
      })
      .finally(() => {
        if (active) setLoadingAppt(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    listMyReferrals()
      .then((data) => {
        if (active) setReferrals(data ?? []);
      })
      .catch(() => {
        if (active) setReferrals([]);
      })
      .finally(() => {
        if (active) setLoadingReferrals(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    listMyLabRequests()
      .then((data) => {
        if (active) setLabRequests(data ?? []);
      })
      .catch(() => {
        if (active) setLabRequests([]);
      })
      .finally(() => {
        if (active) setLoadingLabs(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    listMyEmr()
      .then((data) => {
        if (active) setEmrList(data ?? []);
      })
      .catch(() => {
        if (active) setEmrList([]);
      })
      .finally(() => {
        if (active) setLoadingEmr(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Prescriptions live one level below each EMR, so this is a second wave
  // that only starts once the EMR list resolves — but every EMR is fetched
  // in parallel (Promise.all), not one-by-one, so it stays a single round
  // trip's worth of latency regardless of how many EMRs there are. Nothing
  // to fetch when there are no EMRs, so the "still loading" state below is
  // derived rather than set synchronously for that case.
  useEffect(() => {
    if (!emrList.length) return;
    let active = true;
    Promise.all([
      Promise.all(emrList.map((e) => listPrescriptions(e.id).catch(() => []))),
      Promise.all(emrList.map((e) => listPrescriptionFiles(e.id).catch(() => []))),
    ])
      .then(([lists, fileLists]) => {
        if (!active) return;
        const flat = lists.flat();
        flat.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        setPrescriptions(flat);
        setPrescriptionFiles(fileLists.flat());
      })
      .finally(() => {
        if (active) setLoadingPrescriptions(false);
      });
    return () => {
      active = false;
    };
  }, [emrList]);

  const prescriptionsLoading = loadingEmr || (emrList.length > 0 && loadingPrescriptions);

  const user = profile || getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";
  const photoUrl = user?.profile_picture ? resolveMediaUrl(user.profile_picture) : "";

  const nextAppointment = useMemo(() => {
    const now = new Date();
    const upcoming = appointments
      .filter((a) => ACTIVE_APPOINTMENT_STATUSES.has(a.status))
      .map((a) => ({ a, date: appointmentDateTime(a) }))
      .filter((x) => x.date && x.date >= now)
      .sort((x, y) => x.date - y.date);
    return upcoming[0]?.a ?? null;
  }, [appointments]);

  const appt = useMemo(
    () => (nextAppointment ? formatAppointment(appointmentDateTime(nextAppointment)) : null),
    [nextAppointment]
  );

  // One row per doctor the patient has ever had an appointment with: the
  // soonest upcoming visit if there is one, otherwise the most recent past
  // visit — this is what "My Doctor" lists. Cancelled, refunded, or rejected
  // bookings are ignored so they never appear as upcoming consultations.
  const doctorSummaries = useMemo(() => {
    const now = new Date();
    const byDoctor = new Map();
    appointments.forEach((a) => {
      if (
        a.status === "cancelled" ||
        a.status === "canceled_refunded" ||
        a.status === "doctor_no_show" ||
        a.status === "patient_no_show" ||
        a.status === "rejected" ||
        a.status === "pending_payment"
      ) {
        return;
      }
      const date = appointmentDateTime(a);
      if (!date) return;
      const isUpcoming = ACTIVE_APPOINTMENT_STATUSES.has(a.status) && date >= now;
      const existing = byDoctor.get(a.doctor_id);
      if (!existing) {
        byDoctor.set(a.doctor_id, { appointment: a, date, isUpcoming });
      } else if (isUpcoming && (!existing.isUpcoming || date < existing.date)) {
        byDoctor.set(a.doctor_id, { appointment: a, date, isUpcoming });
      } else if (!isUpcoming && !existing.isUpcoming && date > existing.date) {
        byDoctor.set(a.doctor_id, { appointment: a, date, isUpcoming });
      }
    });
    return Array.from(byDoctor.entries())
      .map(([doctorId, info]) => ({ doctorId, ...info }))
      .sort((x, y) => (x.isUpcoming === y.isUpcoming ? x.date - y.date : x.isUpcoming ? -1 : 1));
  }, [appointments]);

  // Only kicks off once there's actually something to look up; the "still
  // loading" state below is derived instead of set synchronously for the
  // empty case, so this effect never needs to setState outside a promise
  // callback.
  useEffect(() => {
    if (!doctorSummaries.length) return;
    let active = true;
    Promise.all(doctorSummaries.map(({ doctorId }) => getDoctorById(doctorId).catch(() => null)))
      .then((list) => {
        if (!active) return;
        const map = {};
        doctorSummaries.forEach(({ doctorId }, i) => {
          if (list[i]) map[doctorId] = list[i];
        });
        setDoctorsById(map);
      })
      .finally(() => {
        if (active) setLoadingDoctors(false);
      });
    return () => {
      active = false;
    };
  }, [doctorSummaries]);

  const doctorsLoading = loadingAppt || (doctorSummaries.length > 0 && loadingDoctors);

  // Every EMR the patient has (not just ones with a free-text note) is a
  // "medical record" worth showing — the clean summary card renders
  // whichever fields the doctor actually filled in.
  const recordsList = useMemo(
    () =>
      emrList
        .map((e) => ({ ...e, date: e.updated_at || e.created_at }))
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [emrList]
  );

  const q = search.trim().toLowerCase();
  const filteredDoctorSummaries = doctorSummaries.filter(({ doctorId }) => {
    if (!q) return true;
    const d = doctorsById[doctorId];
    const haystack = `${d?.first_name || ""} ${d?.last_name || ""} ${d?.specialization || ""}`.toLowerCase();
    return haystack.includes(q);
  });
  // One entry per consultation (EMR), newest first, medicines in the order
  // the doctor added them.
  const prescriptionVisits = useMemo(() => {
    const byEmr = new Map();
    const visitOf = (emrId) => {
      if (!byEmr.has(emrId)) byEmr.set(emrId, { list: [], files: [] });
      return byEmr.get(emrId);
    };
    prescriptions.forEach((p) => visitOf(p.emr_id).list.push(p));
    prescriptionFiles.forEach((f) => visitOf(f.emr_id).files.push(f));
    return [...byEmr.entries()]
      .map(([emrId, { list, files }]) => {
        const emr = emrList.find((e) => e.id === emrId) || {};
        const medicines = [...list].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        const first = medicines[0] || files[0];
        const when = emr.visit_date ? new Date(`${emr.visit_date}T00:00:00`) : new Date(first.created_at);
        return {
          emrId,
          emr,
          medicines,
          files,
          doctorName: first.doctor_name || emr.doctor_name || "",
          when,
          dateLabel: when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
        };
      })
      .sort((a, b) => b.when - a.when);
  }, [prescriptions, prescriptionFiles, emrList]);
  const filteredVisits = prescriptionVisits.filter(
    (v) =>
      !q ||
      [v.doctorName, v.emr.diagnosis, ...v.medicines.map((p) => `${p.medication_name} ${p.dosage} ${p.instructions}`), ...v.files.map((f) => f.file_name)]
        .join(" ")
        .toLowerCase()
        .includes(q)
  );
  const filteredRecords = recordsList.filter(
    (r) => !q || `${r.diagnosis} ${r.notes}`.toLowerCase().includes(q)
  );
  const prescriptionsByEmr = useMemo(() => {
    const map = {};
    prescriptions.forEach((p) => {
      (map[p.emr_id] ??= []).push(p);
    });
    return map;
  }, [prescriptions]);

  const filteredLabs = labRequests.filter(
    (l) =>
      !q ||
      [l.reference, l.doctor_name, l.clinical_impression, l.other_tests, ...l.tests.map((c) => labTestLabel(c))]
        .join(" ")
        .toLowerCase()
        .includes(q)
  );
  const filteredReferrals = referrals.filter(
    (r) =>
      !q ||
      [r.reference, r.doctor_name, r.receiving_facility, r.receiving_doctor, r.reason_details, ...r.reason_labels]
        .join(" ")
        .toLowerCase()
        .includes(q)
  );
  const [downloadingReferralId, setDownloadingReferralId] = useState(null);
  const handleDownloadReferral = async (referral) => {
    setDownloadingReferralId(referral.id);
    try {
      await downloadReferralPdf(referral);
    } catch (err) {
      console.error("Could not download referral PDF:", err);
    } finally {
      setDownloadingReferralId(null);
    }
  };
  const [downloadingLabId, setDownloadingLabId] = useState(null);
  const handleDownloadLab = async (lab) => {
    setDownloadingLabId(lab.id);
    try {
      await downloadLabRequestPdf(lab);
    } catch (err) {
      console.error("Could not download lab request PDF:", err);
    } finally {
      setDownloadingLabId(null);
    }
  };

  const [downloadingVisitId, setDownloadingVisitId] = useState(null);

  // One Rx slip for the whole consultation, every medicine under the
  // doctor's single signature (utils/emrPdf.js lists them all).
  const handleDownloadVisit = async (visit) => {
    setDownloadingVisitId(visit.emrId);
    try {
      const emr = visit.emr;
      const doc = doctorsById[emr.doctor_id];
      await downloadEmrPdf({
        ...emr,
        prescriptions: visit.medicines,
        patient_name: emr.patient_name || (user ? `${user.first_name} ${user.last_name}`.trim() : ""),
        patient_birthdate: emr.patient_birthdate || user?.date_of_birth,
        patient_age: emr.patient_age,
        patient_contact: user?.phone,
        doctor_name: visit.doctorName || (doc ? `Dr. ${doc.first_name} ${doc.last_name}`.trim() : ""),
        doctor_license_number: emr.doctor_license_number || emr.signed_by_license,
        doctor_ptr_number: emr.doctor_ptr_number || emr.registration_number,
      });
    } catch (err) {
      console.error("Could not download prescription PDF:", err);
    } finally {
      setDownloadingVisitId(null);
    }
  };

  const focusReady =
    (tab === "prescription" && !prescriptionsLoading) || (tab === "labs" && !loadingLabs) || (tab === "referrals" && !loadingReferrals);
  useEffect(() => {
    if (!focusKey || !focusReady) return undefined;
    let clear;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(focusKey);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightKey(focusKey);
      clear = setTimeout(() => setHighlightKey(null), 3500);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(clear);
    };
  }, [focusKey, focusReady]);

  const handleTabChange = (key) => {
    setSearchParams(key === "account" ? {} : { tab: key });
    setSearch("");
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>

      {/* ===================== MAIN ===================== */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* Mobile heading + tabs */}
        <h1 className="mb-4 text-lg font-bold sm:hidden">Profile</h1>
        {/* data-guide marks the tabs for the User Guide tour (see
            constants/userGuide.js) — on both the mobile and desktop rows,
            since only one of the two is ever visible. */}
        {/* Each tab is a rounded pill (so the hover ring is round) with the
            active underline drawn as its own bar on the row's bottom border.
            The row scrolls sideways on narrow phones; its padding keeps the
            ring from being clipped. */}
        <div data-guide="profile-tabs" className="mb-5 flex gap-2 overflow-x-auto border-b px-1 pt-2 sm:hidden" style={{ borderColor: Colors.cardBorder }}>
          {TABS.map((t) => (
            <ProfileTab key={t.key} label={t.label} active={tab === t.key} badge={tab === t.key ? 0 : recordsUnread[t.key] || 0} onClick={() => handleTabChange(t.key)} />
          ))}
        </div>

        {/* Desktop heading + tabs. From tablets up, My Doctor, Prescription
            and Notes are in the sidebar (My Records), so the row just names
            the page — or the record that's open. */}
        <div className="mb-6 hidden items-baseline gap-6 border-b sm:flex" style={{ borderColor: Colors.cardBorder }}>
          <h1 className="pb-3 text-lg font-bold">
            MY<span style={{ color: Colors.green }}>{tab === "account" ? "Profile" : TABS.find((t) => t.key === tab)?.label.replace(/^My /, "")}</span>
          </h1>
          <div data-guide="profile-tabs" className="flex items-baseline gap-3 md:hidden">
            {TABS.map((t) => (
              <ProfileTab key={t.key} label={t.label} active={tab === t.key} badge={tab === t.key ? 0 : recordsUnread[t.key] || 0} onClick={() => handleTabChange(t.key)} />
            ))}
          </div>
        </div>

        {tab === "account" ? (
          <div className="flex flex-col gap-5 lg:grid lg:grid-cols-3">
            {/* Profile card */}
            <div className="relative rounded-2xl bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
              <div className="group absolute right-4 top-4 sm:right-5 sm:top-5">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label="Edit Profile"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm transition active:scale-95"
                  style={{ background: Colors.green }}
                >
                  <Pencil size={15} />
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                  style={{ background: Colors.textDark }}
                >
                  Edit Profile
                </span>
              </div>

              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName}
                  className="mx-auto h-28 w-28 rounded-full object-cover sm:mx-auto sm:h-44 sm:w-44 sm:rounded-2xl"
                />
              ) : (
                <span
                  className="mx-auto flex h-28 w-28 items-center justify-center rounded-full text-2xl font-semibold sm:mx-auto sm:h-44 sm:w-44 sm:rounded-2xl"
                  style={{ background: avatarColor(displayName), color: "#374151" }}
                >
                  {nicknames(displayName)}
                </span>
              )}

              <h2 className="mt-4 text-center text-lg font-bold">{displayName}</h2>

              <div className="mt-5 space-y-3">
                <FieldRow icon={VenusAndMars} label="Gender" value={user?.gender} />
                <FieldRow icon={CalendarDays} label="Birthdate" value={formatBirthdate(user?.date_of_birth)} />
                <FieldRow icon={Phone} label="Mobile Number" value={maskPhone(user?.phone)} />
                <FieldRow icon={Mail} label="Email" value={user?.email} />
              </div>
            </div>

            {/* Sidebar cards */}
            <div className="flex flex-col gap-3 lg:gap-4">
              <Link
                to="/find-doctors"
                className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-white shadow-sm transition hover:brightness-95"
                style={{ background: Colors.blue }}
              >
                <div>
                  <p className="text-sm font-semibold">Find a doctor?</p>
                  <p className="text-xs text-white/80">Browse specialists near you</p>
                </div>
                <Stethoscope size={28} className="shrink-0 text-white/90" />
              </Link>

              <div
                className="rounded-2xl p-4 shadow-sm"
                style={{ background: Colors.greenCard, border: `1px solid ${Colors.greenCardBorder}` }}
              >
                <div className="mb-2 flex items-center gap-2">
                  <CalendarClock size={16} style={{ color: Colors.green }} />
                  <p className="text-xs font-semibold" style={{ color: Colors.green }}>
                    Next Appointment
                  </p>
                </div>
                {loadingAppt ? (
                  <p className="text-xs" style={{ color: Colors.textMute }}>
                    Loading…
                  </p>
                ) : appt ? (
                  <p className="text-sm font-bold" style={{ color: Colors.textDark }}>
                    {appt.date}, {appt.time}
                  </p>
                ) : (
                  <p className="text-xs" style={{ color: Colors.textMute }}>
                    No upcoming appointment
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {tab === "doctor" && (
              <ListPanel
                title="My Doctor"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!doctorsLoading && filteredDoctorSummaries.length === 0}
              >
                {doctorsLoading ? (
                  <PanelLoading />
                ) : filteredDoctorSummaries.length ? (
                  filteredDoctorSummaries.map(({ doctorId, ...info }) => (
                    <DoctorRow key={doctorId} doctor={doctorsById[doctorId]} info={info} />
                  ))
                ) : (
                  <EmptyPanelState message="You don't have a doctor yet. Consult one and they'll appear here." />
                )}
              </ListPanel>
            )}

            {tab === "prescription" && (
              <ListPanel
                title="Prescription"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!prescriptionsLoading && filteredVisits.length === 0}
              >
                {prescriptionsLoading ? (
                  <PanelLoading />
                ) : filteredVisits.length ? (
                  filteredVisits.map((v) => (
                    <PrescriptionVisitCard
                      key={v.emrId}
                      visit={v}
                      highlighted={highlightKey === `rx-${v.emrId}`}
                      onDownload={() => handleDownloadVisit(v)}
                      downloading={downloadingVisitId === v.emrId}
                    />
                  ))
                ) : (
                  <EmptyPanelState message="You don't have any prescriptions yet. Consult a doctor first and they'll appear here." />
                )}
              </ListPanel>
            )}

            {tab === "labs" && (
              <ListPanel
                title="Lab Requests"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!loadingLabs && filteredLabs.length === 0}
              >
                {loadingLabs ? (
                  <PanelLoading />
                ) : filteredLabs.length ? (
                  filteredLabs.map((l) => (
                    <LabRequestRow
                      key={l.id}
                      lab={l}
                      highlighted={highlightKey === `lab-${l.id}`}
                      onDownload={() => handleDownloadLab(l)}
                      downloading={downloadingLabId === l.id}
                    />
                  ))
                ) : (
                  <EmptyPanelState message="You don't have any lab requests yet. When a doctor asks for lab tests, they'll appear here." />
                )}
              </ListPanel>
            )}

            {tab === "referrals" && (
              <ListPanel
                title="Referrals"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!loadingReferrals && filteredReferrals.length === 0}
              >
                {loadingReferrals ? (
                  <PanelLoading />
                ) : filteredReferrals.length ? (
                  filteredReferrals.map((r) => (
                    <ReferralRow
                      key={r.id}
                      referral={r}
                      highlighted={highlightKey === `ref-${r.id}`}
                      onDownload={() => handleDownloadReferral(r)}
                      downloading={downloadingReferralId === r.id}
                    />
                  ))
                ) : (
                  <EmptyPanelState message="You don't have any referrals yet. When a doctor refers you to another facility or specialist, it'll appear here." />
                )}
              </ListPanel>
            )}

            {tab === "notes" && (
              <ListPanel
                title="Notes"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!loadingEmr && filteredRecords.length === 0}
              >
                {loadingEmr ? (
                  <PanelLoading />
                ) : filteredRecords.length ? (
                  filteredRecords.map((r) => (
                    <MedicalRecordCard
                      key={r.id}
                      record={r}
                      prescriptions={prescriptionsByEmr[r.id] || []}
                      patientProfile={user}
                      doctor={doctorsById[r.doctor_id]}
                    />
                  ))
                ) : (
                  <EmptyPanelState message="You don't have any medical records yet. Consult a doctor first and they'll appear here." />
                )}
              </ListPanel>
            )}
          </>
        )}
      </main>

      {editing && (
        <EditProfileModal
          profile={user}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setProfile(updated);
            saveUser({
              ...getCurrentUser(),
              first_name: updated.first_name,
              last_name: updated.last_name,
              email: updated.email,
              gender: updated.gender,
              address: updated.address,
              phone: updated.phone,
              date_of_birth: updated.date_of_birth,
              profile_picture: updated.profile_picture,
            });
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

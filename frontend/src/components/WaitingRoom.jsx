import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Video, Stethoscope, Phone, Mail, History, FileText, X } from "lucide-react";
import MeetingTimer from "./MeetingTimer";
import ConnectionTest from "./ConnectionTest";
import JoinCallModal from "./JoinCallModal";
import ScribeConsentModal from "./ScribeConsentModal";
import ScribeNotesModal from "./ScribeNotesModal";
import Toast from "./Toast";
import { PresenceDot, PresenceLabel } from "./PresenceBadge";
import BetaTesterBadge from "./BetaTesterBadge";
import { closeCall, openCall, setCallAttached, updateCallProps, useCallView } from "../hooks/useActiveCall";
import { ChatComposer, ChatMessageContent, SharedItemsButton, SharedItemsPanel } from "./ChatAttachments";
import { isBareMedia } from "../utils/chatFiles";
import { MEET_EARLY_JOIN_MINUTES, getMeetingWindow } from "../utils/meetingWindow";
import { getScribeTranscript, startScribeProcessing } from "../api/telehealthHandler";
import { clearScribeUploads, settleScribeUploads } from "../utils/scribeUploads";

// The doctor's list of today's patients (Appointments > Today).
const DOCTOR_TODAY = "/appointments?tab=today";

// How often the AI Scribe note draft is checked on while the server works on it.
const SCRIBE_POLL_MS = 4000;

const Colors = {
  green: "#16a34a",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  teal: "#14b8a6",
  tealTint: "#ccfbf1",
  danger: "#dc2626",
};

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function formatLongDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function formatShortDate(dateStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatTime(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(Number(h), Number(m ?? 0), 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function formatMessageTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function isSameDay(d1, d2) {
  return d1.getFullYear() === d2.getFullYear() &&
         d1.getMonth() === d2.getMonth() &&
         d1.getDate() === d2.getDate();
}

function formatMessageDateDivider(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  
  if (isSameDay(d, today)) {
    return `Today, ${formatMessageTime(iso)}`;
  } else if (isSameDay(d, yesterday)) {
    return `Yesterday, ${formatMessageTime(iso)}`;
  } else {
    return `${d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}, ${formatMessageTime(iso)}`;
  }
}

function formatFee(amount, currency) {
  if (amount == null) return null;
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
}

function Avatar({ name, photoUrl, size = "h-12 w-12" }) {
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
  }, [photoUrl]);

  if (!photoUrl || errored) {
    return (
      <span
        className={`flex ${size} shrink-0 items-center justify-center rounded-full text-sm font-semibold`}
        style={{ background: avatarColor(name || "?"), color: "#374151" }}
      >
        {nicknNames(name || "?")}
      </span>
    );
  }
  return (
    <img
      src={photoUrl}
      alt={name}
      onError={() => setErrored(true)}
      className={`${size} shrink-0 rounded-full object-cover`}
    />
  );
}

// The patient's name, age and gender, then the detail rows. Shown in the
// Patient Details card on desktops and in its window on phones and tablets.
function PatientDetailsBody({ patientDetails }) {
  return (
    <>
      <div className="flex items-center gap-3.5 py-4 border-b" style={{ borderColor: Colors.cardBorder }}>
        <Avatar name={patientDetails?.name} photoUrl={patientDetails?.photoUrl} size="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold" style={{ color: Colors.textDark }}>
            {patientDetails?.name || "—"}
          </p>
          <div className="mt-0.5 flex items-center gap-2 flex-wrap text-xs text-slate-500">
            <span>{patientDetails?.age != null ? `${patientDetails.age} years old` : "Age not on file"}</span>
            {patientDetails?.gender && <span>· {patientDetails.gender}</span>}
          </div>
        </div>
      </div>
      <div className="divide-y" style={{ borderColor: Colors.cardBorder }}>
        {/* Sex / gender already shows under the name above, so it has no
            row of its own. */}
        <DetailRow icon={Stethoscope} label="Reason for visit" value={patientDetails?.reason} />
        <DetailRow icon={Phone} label="Phone" value={patientDetails?.phone} />
        <DetailRow icon={Mail} label="Email" value={patientDetails?.email} />
        <DetailRow icon={History} label="Last consultation" value={formatShortDate(patientDetails?.lastConsultation)} />
      </div>
    </>
  );
}

// Phones and tablets: the full Patient Details in a window, opened from the
// short card above the chat. It fits without scrolling; X, Escape or a tap
// outside closes it.
function PatientDetailsModal({ open, patientDetails, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-patient-details-title"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl animate-modal-in"
      >
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: Colors.cardBorder }}>
          <h2 id="t2d-patient-details-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Patient Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close patient details"
            data-tip="Close"
            className="t2d-tip flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>
        <PatientDetailsBody patientDetails={patientDetails} />
      </div>
    </div>,
    document.body
  );
}

// Outline button that fills with teal on hover (the app's View buttons).
const TEAL_HOVER =
  "transition-colors hover:border-teal-600 hover:bg-teal-600 hover:text-white focus-visible:border-teal-600 focus-visible:bg-teal-600 focus-visible:text-white focus-visible:outline-none";

// The reader's photo beside "Seen" (initial on a colored dot when there's no
// photo). 12px, the height of the time line, so bubbles don't shift.
function SeenAvatar({ name, photoUrl }) {
  const [broken, setBroken] = useState(false);
  if (photoUrl && !broken) {
    return <img src={photoUrl} alt="" aria-hidden="true" onError={() => setBroken(true)} className="h-3 w-3 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full text-[0.4375rem] font-bold leading-none"
      style={{ background: avatarColor(name || "?"), color: "#374151" }}
    >
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

function DetailRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-3 py-3 min-w-0 max-w-full">
      <span
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
        style={{ background: Colors.tealTint, color: Colors.teal }}
      >
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1 max-w-full">
        <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: Colors.textMute }}>
          {label}
        </p>
        <p
          className="mt-0.5 text-sm font-medium leading-relaxed [overflow-wrap:anywhere] max-w-full"
          style={{ color: Colors.textDark }}
        >
          {value || "Not on file"}
        </p>
      </div>
    </div>
  );
}

// Reusable "meeting + chat" surface for an appointment (or, later, any other
// scheduled pairing). Fully controlled — the caller owns data-fetching and
// polling; this component only owns local, presentation-only state (whether
// its dialogs are showing). The call itself lives above the routes
// (useActiveCall, ActiveCallHost), so it carries on when this page closes.
// Keeps the call, which renders in ActiveCallHost, up to date with this page.
function PublishCallProps({ appointmentId, ...props }) {
  useEffect(() => {
    setCallAttached(appointmentId, true);
    return () => setCallAttached(appointmentId, false);
  }, [appointmentId]);

  // Every render: this page's data and handlers are what the call shows and uses.
  useEffect(() => {
    updateCallProps(appointmentId, props);
  });

  return null;
}

export default function WaitingRoom({
  backTo = "/appointments",
  roomAvailable,
  roomUnavailableReason,
  otherName,
  otherIsBetaTester = false,
  myName,
  myPhoto,
  otherPhoto,
  otherOnline = false,
  currentUserId,
  scheduleDate,
  scheduleTime,
  durationMinutes,
  status,
  meetingStartedAt,
  isDoctor,
  onStartMeet,
  onEndMeet,
  onMarkNoShow,
  patientJoined = false,
  noShowAvailableAt = null,
  nextAppointmentStart = null,
  overrunWarningMinutes = 5,
  messages,
  onSendMessage,
  onSendAttachment,
  threadId,
  sending,
  patientDetails,
  consultationFee,
  currency,
  isPaid,
  appointmentId,
  scribeConsent = "not_requested",
  onScribeConsent,
  doctorInCall = false,
  patientInCall = false,
  onCallPresence,
  hasEmr,
  emrId,
  autoJoin = false,
}) {
  // callJoined is "have I actually joined this call session". The call stays
  // running (elapsed timer, AI Scribe recording, mic/camera state, presence)
  // while it's minimized to the floating panel: only the doctor's End Meeting
  // (or the meeting ending from the other side) closes it; the patient has no
  // leave button of their own.
  const callJoined = useCallView(appointmentId) !== "none";
  // The Media / Files / Links window for this conversation.
  const [sharedOpen, setSharedOpen] = useState(false);
  // Phones and tablets: the full Patient Details window.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [meetBusy, setMeetBusy] = useState(false);
  const [meetError, setMeetError] = useState("");
  const [joinNotice, setJoinNotice] = useState(null);
  const [showScribeConsent, setShowScribeConsent] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [showScribeNotes, setShowScribeNotes] = useState(false);
  // idle -> uploading (the last recorded segments are still being sent) ->
  // processing (the backend transcribes the segments and drafts the note in
  // the background; partsDone/partsTotal is its progress) -> ready, or
  // error. The audio stays on the server until the note is drafted, so a
  // failure can be retried without re-recording anything.
  const [scribeState, setScribeState] = useState({ status: "idle", transcript: "", notes: "", error: "" });
  // Bumped to abandon a running poll (modal closed, a new meeting, …).
  const scribeRunRef = useRef(0);
  useEffect(() => () => { scribeRunRef.current += 1; }, []);
  const [localHasEmr, setLocalHasEmr] = useState(hasEmr);
  const [localEmrId, setLocalEmrId] = useState(emrId);

  useEffect(() => {
    setLocalHasEmr(hasEmr);
  }, [hasEmr]);

  useEffect(() => {
    setLocalEmrId(emrId);
  }, [emrId]);

  useEffect(() => {
    setScribeState({ status: "idle", transcript: "", notes: "", error: "" });
    scribeRunRef.current += 1;
    setShowScribeNotes(false);
  }, [appointmentId]);

  const [toasts, setToasts] = useState([]);
  const scrollRef = useRef(null);
  const prevConsentRef = useRef(scribeConsent);

  const pushToast = (toast) => setToasts((list) => [...list, { id: `${Date.now()}-${Math.random()}`, ...toast }]);
  const dismissToast = (id) => setToasts((list) => list.filter((t) => t.id !== id));

  const handleEmrSaved = (savedEmr) => {
    setLocalHasEmr(true);
    if (savedEmr?.id) {
      setLocalEmrId(savedEmr.id);
    }
    setScribeState({ status: "idle", transcript: "", notes: "", error: "" });
    scribeRunRef.current += 1;
    pushToast({
      title: "Record saved",
      message: `Consultation notes saved to ${patientDetails?.name || otherName}'s medical record.`,
    });
  };

  // Detects the patient's consent decision arriving via the appointment poll
  // (see Room.jsx) and surfaces it as a toast on the doctor's side only —
  // the patient already knows what they just picked.
  useEffect(() => {
    if (isDoctor && prevConsentRef.current === "not_requested" && scribeConsent !== "not_requested") {
      if (scribeConsent === "accepted") {
        pushToast({ title: "AI Scribe allowed", message: `${otherName} agreed to let you use AI Scribe.` });
      } else if (scribeConsent === "declined") {
        pushToast({
          title: "AI Scribe declined",
          message: `${otherName} declined to be recorded. AI Scribe will be disabled for this session.`,
          variant: "error",
        });
      }
    }
    prevConsentRef.current = scribeConsent;
  }, [scribeConsent, isDoctor, otherName]);

  // For rooms, instead of being archived right after the appointment ended,
  // it remains visible for 3 days so patient and doctor can message each other.
  // After those 3 days have elapsed, the room is archived.
  const isPostBufferExpired = () => {
    if (!scheduleDate) return false;
    const meetDate = new Date(`${scheduleDate}T00:00:00`);
    const expiry = new Date(meetDate);
    expiry.setDate(expiry.getDate() + 3);
    expiry.setHours(23, 59, 59, 999);
    return new Date() > expiry;
  };
  const isArchived = !roomAvailable || (status === "completed" && isPostBufferExpired());

  // Whichever side has joined the call (whether they're currently looking at
  // it or stepped back to this waiting-room view) needs to be kicked out the
  // moment the *other* side ends the meeting (or the appointment gets
  // cancelled from under it) — otherwise the patient (who has no leave button)
  // would be stuck with a call session running in the background forever.
  // The doctor's own "End Meeting" click already closes their own session
  // directly (see handleEnd); this effect is what closes it for whoever
  // didn't click that button.
  useEffect(() => {
    if (callJoined && ["completed", "cancelled", "canceled_refunded", "patient_no_show", "doctor_no_show"].includes(status)) {
      closeCall(appointmentId);
    }
  }, [status, callJoined, appointmentId]);

  // Arrived from the queue's "Call in" or "Join now": that press was the join,
  // so open the call instead of asking for another click here. A patient who
  // hasn't answered the AI Scribe question still answers it first.
  const autoJoinDone = useRef(false);
  useEffect(() => {
    if (!autoJoin || autoJoinDone.current || status !== "in_progress") return;
    autoJoinDone.current = true;
    if (!isDoctor && scribeConsent === "not_requested") {
      setShowScribeConsent(true);
      return;
    }
    openCall(appointmentId, currentUserId);
  }, [autoJoin, status, isDoctor, scribeConsent, appointmentId, currentUserId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  if (!roomAvailable) {
    return (
      <div className="rounded-2xl bg-white p-6 text-center shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
        <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>This room is not available.</p>
        <p className="mt-1 text-xs" style={{ color: Colors.textMute }}>{roomUnavailableReason}</p>
        <Link to={backTo} className="mt-4 inline-block text-sm font-semibold" style={{ color: Colors.green }}>
          {backTo === DOCTOR_TODAY ? "Back to Today" : "Back to Appointments"}
        </Link>
      </div>
    );
  }

  // Figures out, purely from schedule + status, why a join/start click
  // shouldn't proceed right now — returns null when it's fine to proceed.
  // Checked at click time (rather than just disabling the button) so the
  // user gets a clear reason instead of an inert button.
  const describeJoinBlock = () => {
    if (status === "pending_confirmation") {
      return {
        title: "Awaiting Doctor Confirmation",
        message: "You cannot join the consultation until the doctor accepts the appointment request.",
      };
    }
    if (status === "awaiting_payment") {
      return {
        title: "Awaiting Payment",
        message: "The consultation can be joined once it's paid for.",
      };
    }
    if (status === "cancellation_requested") {
      return {
        title: "Cancellation Requested",
        message: "This appointment has a pending cancellation request.",
      };
    }
    if (status === "cancelled" || status === "canceled_refunded") {
      return { title: "Appointment cancelled", message: "This appointment was cancelled and can no longer be joined." };
    }
    if (status === "doctor_no_show" || status === "patient_no_show") {
      return { title: "Consultation missed", message: "This consultation didn't take place and can no longer be joined." };
    }
    if (status === "completed") {
      return {
        title: "Consultation ended",
        message: "The video consultation has ended. You can still message each other here for 3 days following the visit.",
      };
    }
    if (status === "in_progress") return null;

    const { early, startBy } = getMeetingWindow(scheduleDate, scheduleTime, durationMinutes);
    const now = new Date();

    if (now < early) {
      return {
        title: "It's too early to join",
        message: `You can join up to ${MEET_EARLY_JOIN_MINUTES} minutes before the scheduled time (${formatTime(scheduleTime)}).`,
      };
    }
    if (now > startBy) {
      return {
        title: "This session's time has passed",
        message: "The scheduled window for this consultation has ended.",
      };
    }
    if (!isDoctor) {
      return {
        title: "The doctor hasn't started yet",
        message: "Please wait — you'll be able to join as soon as the doctor starts the session.",
      };
    }
    return null;
  };

  const handleStart = async () => {
    const block = describeJoinBlock();
    if (block) {
      setJoinNotice(block);
      return;
    }
    setMeetBusy(true);
    setMeetError("");
    try {
      await onStartMeet();
      setScribeState({ status: "idle", transcript: "", notes: "", error: "" });
      scribeRunRef.current += 1;
      clearScribeUploads(appointmentId); // a new meeting: the backend cleared its audio too
      setShowScribeNotes(false);
      openCall(appointmentId, currentUserId);
    } catch (err) {
      setMeetError(err.message);
    } finally {
      setMeetBusy(false);
    }
  };

  const handlePatientJoin = () => {
    const block = describeJoinBlock();
    if (block) {
      setJoinNotice(block);
      return;
    }
    // Ask permission once per appointment — once the patient has answered,
    // rejoining (e.g. after a dropped connection) goes straight through.
    if (scribeConsent === "not_requested") {
      setShowScribeConsent(true);
      return;
    }
    openCall(appointmentId, currentUserId);
  };

  const handleScribeDecision = async (consent) => {
    setConsentBusy(true);
    try {
      await onScribeConsent?.(consent);
    } finally {
      setConsentBusy(false);
      setShowScribeConsent(false);
      openCall(appointmentId, currentUserId);
    }
  };

  // Runs the AI Scribe pipeline: the call audio was uploaded in segments
  // during the call (CallStub's useScribeRecording), so this waits for the
  // last ones, asks the backend to process them, and polls until the note
  // draft is ready. Processing runs on the server, so a long call can take
  // several minutes without any request timing out; the modal shows
  // progress meanwhile. Also the "Try again" after a failure — segments
  // already transcribed aren't redone.
  const runScribePipeline = async ({ manualIfNoAudio = false } = {}) => {
    const run = ++scribeRunRef.current;
    const live = () => scribeRunRef.current === run;
    setScribeState({ status: "uploading", transcript: "", notes: "", error: "" });
    try {
      const unsent = await settleScribeUploads(appointmentId);
      if (!live()) return;
      if (unsent) {
        throw new Error(
          `${unsent === 1 ? "A part" : `${unsent} parts`} of the recording couldn't be uploaded. Check your connection and press Try again.`
        );
      }
      let result = await startScribeProcessing(appointmentId);
      while (live() && result.status === "processing") {
        setScribeState((s) => ({
          ...s,
          status: "processing",
          partsDone: result.parts_done,
          partsTotal: result.parts_total,
        }));
        await new Promise((r) => setTimeout(r, SCRIBE_POLL_MS));
        if (!live()) return;
        try {
          result = await getScribeTranscript(appointmentId);
        } catch {
          // A blip while polling: keep waiting, the job carries on regardless.
        }
      }
      if (!live()) return;
      if (result.status === "failed") {
        setScribeState((s) => ({ ...s, status: "error", transcript: result.transcript_text || "", error: result.error_message }));
        return;
      }
      clearScribeUploads(appointmentId);
      setScribeState({ status: "ready", transcript: result.transcript_text, notes: result.notes_text, error: "" });
    } catch (err) {
      if (!live()) return;
      if (manualIfNoAudio && /no call audio/i.test(err.message)) {
        // AI Scribe was allowed but never started during the meet.
        setScribeState({ status: "manual", transcript: "", notes: "", error: "", reason: "not_opened" });
        return;
      }
      setScribeState((s) => ({ ...s, status: "error", error: err.message }));
    }
  };

  // `scribeRecorded` comes from CallStub's End Meeting. Ending from the
  // waiting room instead (after leaving the call view) still processes what
  // was recorded before leaving, if AI Scribe was used.
  const handleEnd = async ({ scribeRecorded = false } = {}) => {
    setMeetBusy(true);
    setMeetError("");
    try {
      await onEndMeet();
      closeCall(appointmentId);
      if (isDoctor) {
        if (scribeConsent === "accepted") {
          setShowScribeNotes(true);
          runScribePipeline({ manualIfNoAudio: !scribeRecorded });
        } else {
          // AI Scribe was disabled due to consent rejection, or wasn't opened during the meet
          setScribeState({
            status: "manual",
            transcript: "",
            notes: "",
            error: "",
            reason: scribeConsent === "declined" ? "declined" : "not_opened",
          });
          setShowScribeNotes(true);
        }
      }
    } catch (err) {
      setMeetError(err.message);
    } finally {
      setMeetBusy(false);
    }
  };

  // The doctor waited out the grace period and the patient never joined:
  // record a no-show (no refund) instead of a completed consultation.
  const handleNoShow = async () => {
    setMeetBusy(true);
    setMeetError("");
    try {
      await onMarkNoShow();
      closeCall(appointmentId);
    } catch (err) {
      setMeetError(err.message);
    } finally {
      setMeetBusy(false);
    }
  };

  const canRejoinAsDoctor = isDoctor && status === "in_progress";

  return (
    <>
      {/* Desktops: Patient Details over the meeting card on the left, the chat
          filling the rest. Phones and tablets stack them in that order. */}
      <div className="grid w-full min-w-0 max-w-full grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.75fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:gap-5">
        {/* Phones and tablets: a short Patient Details card; View details
            opens the full details in a window, leaving room for the chat. */}
        <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-white p-4 shadow-sm lg:hidden" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <Avatar name={patientDetails?.name} photoUrl={patientDetails?.photoUrl} size="h-11 w-11" />
          <div className="min-w-0 flex-1">
            <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-500">Patient Details</p>
            <p className="truncate text-sm font-bold" style={{ color: Colors.textDark }}>{patientDetails?.name || "—"}</p>
            <p className="truncate text-xs text-slate-500">
              {patientDetails?.age != null ? `${patientDetails.age} years old` : "Age not on file"}
              {patientDetails?.gender ? ` · ${patientDetails.gender}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            data-tip="See all details"
            className={`t2d-tip inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ${TEAL_HOVER}`}
          >
            View details
          </button>
        </div>

        {/* Patient details panel — always the patient's own info, since that's
            the context relevant to the visit regardless of who's viewing.
            Desktops only; see the short card above for phones and tablets. */}
        <div className="t2d-scroll hidden min-w-0 max-w-full flex-col overflow-hidden rounded-2xl bg-white p-5 shadow-sm sm:p-6 lg:flex lg:min-h-0 lg:flex-1 lg:overflow-y-auto" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: Colors.cardBorder }}>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Patient Details
            </h2>
          </div>
          <PatientDetailsBody patientDetails={patientDetails} />
        </div>

          {/* Start / join the meeting: timer, connection test and the button. */}
            <div className="shrink-0 rounded-2xl bg-white p-5 shadow-sm sm:p-6" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Consultation</h2>
              <div className="mb-2.5">
                <MeetingTimer
                  scheduleDate={scheduleDate}
                  scheduleTime={scheduleTime}
                  durationMinutes={durationMinutes}
                  status={status}
                  meetingStartedAt={meetingStartedAt}
                />
              </div>

              {meetError && (
                <p className="mb-2 text-xs" style={{ color: Colors.danger }}>{meetError}</p>
              )}

              {/* Offered until the consultation is over, but not while this
                  side is in the call — the test needs the camera and mic. */}
              {!callJoined && !["completed", "cancelled"].includes(status) && <ConnectionTest />}

              {isDoctor ? (
                canRejoinAsDoctor ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScribeState({ status: "idle", transcript: "", notes: "", error: "" });
                        scribeRunRef.current += 1;
                        setShowScribeNotes(false);
                        openCall(appointmentId, currentUserId);
                      }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
                      style={{ background: Colors.teal }}
                    >
                      <Video size={15} />
                      {callJoined ? "Back to Call" : "Rejoin Call"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEnd()}
                      disabled={meetBusy}
                      className="flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium disabled:opacity-50"
                      style={{ borderColor: "#fecaca", color: Colors.danger }}
                    >
                      {meetBusy ? "Ending…" : "End Meeting"}
                    </button>
                  </div>
                ) : ["completed", "cancelled"].includes(status) ? (
                  <div className="space-y-2">
                    <p className="text-xs" style={{ color: Colors.textMute }}>
                      {status === "completed" ? "This session is complete." : "This appointment was cancelled."}
                    </p>
                    {/* Straight back to today's list, to see the next patient. */}
                    {backTo === DOCTOR_TODAY && (
                      <Link
                        to={DOCTOR_TODAY}
                        className="flex w-full items-center justify-center rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                        style={{ background: Colors.teal }}
                      >
                        Back to Today
                      </Link>
                    )}
                    {status === "completed" && (
                      <button
                        type="button"
                        onClick={() => {
                          setScribeState({
                            status: "manual",
                            transcript: "",
                            notes: "",
                            error: "",
                            reason: scribeConsent === "declined" ? "declined" : "not_opened",
                          });
                          setShowScribeNotes(true);
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
                      >
                        <FileText size={14} className="text-teal-600" />
                        {localHasEmr ? "Add / Append Consultation Notes" : "Add Consultation Notes"}
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleStart}
                    disabled={meetBusy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
                    style={{ background: Colors.teal }}
                  >
                    <Video size={15} />
                    {meetBusy ? "Starting…" : "Start Meeting"}
                  </button>
                )
              ) : status === "completed" ? (
                <p className="text-xs" style={{ color: Colors.textMute }}>This session is complete.</p>
              ) : status === "cancelled" ? (
                <p className="text-xs" style={{ color: Colors.textMute }}>This appointment was cancelled.</p>
              ) : (
                <button
                  type="button"
                  onClick={handlePatientJoin}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
                  style={{ background: Colors.teal }}
                >
                  <Video size={15} />
                  {callJoined ? "Back to Call" : "Join Meet"}
                </button>
              )}
            </div>
        </div>

        {/* The chat: who you're meeting, the messages and the message box.
            On desktops it runs the full height beside the left column; the
            messages take whatever room is left. */}
        <div className="flex min-w-0 flex-col rounded-2xl bg-white shadow-sm lg:min-h-0" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
            <div className="flex min-w-0 items-center gap-3">
              <span className="relative shrink-0">
                <Avatar name={otherName} photoUrl={otherPhoto} size="h-10 w-10" />
                <PresenceDot online={otherOnline} size="h-3 w-3" />
              </span>
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>{otherName}</p>
                  {otherIsBetaTester && <BetaTesterBadge />}
                  <PresenceLabel online={otherOnline} />
                </div>
                <p className="text-xs" style={{ color: Colors.textMute }}>
                  {formatLongDate(scheduleDate)} · {formatTime(scheduleTime)}
                </p>
              </div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2">
            <SharedItemsButton onClick={() => setSharedOpen(true)} disabled={!threadId} />
            {isArchived && (
              <span
                className="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium"
                style={{ background: "#f3f4f6", color: Colors.textMute }}
              >
                Archived
              </span>
            )}
            {formatFee(consultationFee, currency) && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium"
                style={{ background: Colors.tealTint, color: Colors.teal }}
              >
                {formatFee(consultationFee, currency)}
                {isPaid ? " · Paid" : " · Unpaid"}
              </span>
            )}
            </div>
          </div>

          <div ref={scrollRef} className="h-[62dvh] min-h-[20rem] grow space-y-2 overflow-y-auto px-4 py-3 lg:h-auto lg:min-h-[8rem] lg:flex-1">
            {messages.length === 0 ? (
              <p className="py-8 text-center text-xs" style={{ color: Colors.textMute }}>
                No messages yet — say hello while you wait.
              </p>
            ) : (
              messages.map((m, index) => {
                const mine = m.is_mine ?? Number(m.sender_id) === Number(currentUserId);
                const prevMessage = index > 0 ? messages[index - 1] : null;
                const showDateDivider = !prevMessage || !isSameDay(new Date(m.sent_at), new Date(prevMessage.sent_at));

                return (
                  <div key={m.id}>
                    {showDateDivider && (
                      <div className="my-4 text-center">
                        <span className="text-[0.625rem] font-medium text-gray-400">
                          {formatMessageDateDivider(m.sent_at)}
                        </span>
                      </div>
                    )}
                    <div className={`mb-2 flex flex-col ${mine ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[75%] rounded-2xl text-sm ${isBareMedia(m) ? "" : "px-3 py-2"}`}
                        style={isBareMedia(m) ? undefined : { background: mine ? Colors.teal : "#f3f4f6", color: mine ? "#fff" : Colors.textDark }}
                      >
                        <ChatMessageContent m={m} mine={mine} />
                      </div>
                      <div className="mt-1 flex items-center gap-1 px-1 text-[0.625rem] text-gray-400">
                        <span>{formatMessageTime(m.sent_at)}</span>
                        {mine && (
                          <>
                            <span>•</span>
                            {/* m.is_read relies on future backend implementation */}
                            {m.is_read ? (
                              <span className="inline-flex items-center gap-1">
                                <SeenAvatar name={otherName} photoUrl={otherPhoto} />
                                Seen
                              </span>
                            ) : (
                              <span>Sent</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {isArchived ? (
            <p
              className="border-t px-4 py-3 text-center text-xs"
              style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
            >
              This conversation is archived — read only.
            </p>
          ) : (
            <ChatComposer onSendText={onSendMessage} onSendFile={onSendAttachment} sending={sending} />
          )}
        </div>
      </div>

      {callJoined && (
        <PublishCallProps
          myName={myName}
          otherName={otherName}
          otherIsBetaTester={otherIsBetaTester}
          myPhoto={myPhoto}
          otherPhoto={otherPhoto}
          otherOnline={otherOnline}
          startedAt={meetingStartedAt}
          isDoctor={isDoctor}
          onEnd={handleEnd}
          onMarkNoShow={onMarkNoShow ? handleNoShow : undefined}
          endError={meetError}
          patientJoined={patientJoined}
          noShowAvailableAt={noShowAvailableAt}
          scheduleDate={scheduleDate}
          scheduleTime={scheduleTime}
          durationMinutes={durationMinutes}
          nextAppointmentStart={nextAppointmentStart}
          overrunWarningMinutes={overrunWarningMinutes}
          messages={messages}
          onSendMessage={onSendMessage}
          onSendAttachment={onSendAttachment}
          threadId={threadId}
          sending={sending}
          currentUserId={currentUserId}
          appointmentId={appointmentId}
          otherInCall={isDoctor ? patientInCall : doctorInCall}
          scribeConsent={scribeConsent}
          onPresenceChange={onCallPresence}
        />
      )}

      <PatientDetailsModal open={detailsOpen} patientDetails={patientDetails} onClose={() => setDetailsOpen(false)} />

      <SharedItemsPanel
        open={sharedOpen}
        threadId={threadId}
        currentUserId={currentUserId}
        otherName={otherName}
        onClose={() => setSharedOpen(false)}
      />

      <JoinCallModal
        open={!!joinNotice}
        title={joinNotice?.title}
        message={joinNotice?.message}
        onClose={() => setJoinNotice(null)}
      />

      <ScribeConsentModal
        open={showScribeConsent}
        doctorName={otherName}
        busy={consentBusy}
        onAccept={() => handleScribeDecision("accepted")}
        onDecline={() => handleScribeDecision("declined")}
      />

      {isDoctor && (
        <ScribeNotesModal
          open={showScribeNotes}
          onClose={() => {
            setShowScribeNotes(false);
            setScribeState({ status: "idle", transcript: "", notes: "", error: "" });
            scribeRunRef.current += 1;
          }}
          appointmentId={appointmentId}
          hasEmr={localHasEmr}
          emrId={localEmrId}
          patientName={patientDetails?.name || otherName}
          status={scribeState.status}
          transcript={scribeState.transcript}
          notes={scribeState.notes}
          scribeError={scribeState.error}
          partsDone={scribeState.partsDone}
          partsTotal={scribeState.partsTotal}
          reason={scribeState.reason}
          defaultDate={scheduleDate}
          onRetry={() => runScribePipeline()}
          onSwitchToManual={() =>
            setScribeState({
              status: "manual",
              transcript: scribeState.transcript || "",
              notes: "",
              error: "",
              reason: "error_fallback",
            })
          }
          onSaved={handleEmrSaved}
        />
      )}

      <Toast toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

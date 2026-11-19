import { useState, useEffect, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Calendar,
  Clock,
  DoorOpen,
  ChevronLeft,
  ChevronRight,
  XCircle,
  CalendarClock,
  Banknote,
  Archive,
  FileText,
  FilePlus2,
  ScrollText,
  Star,
  ExternalLink,
  AlertCircle,
  Sun,
  Users,
  Loader2,
  PhoneCall,
  UserMinus,
  CreditCard,
} from "lucide-react";
import { getMeetingWindow } from "../utils/meetingWindow";
import { formatPayBy, isAwaitingPayment, isUnpaidRequest } from "../utils/paymentDue";
import { RowTime, RowWaited, TodayHours } from "../components/DoctorToday";
import { callNextPatient, getDoctorQueue, removeFromQueue } from "../api/queueHandler";
import {
  getDoctorAppointments,
  getDoctorById,
  updateAppointmentStatus,
  acceptAppointment,
  rejectAppointment,
  reviewReschedule,
  voidPayment,
  declineCancellation,
} from "../api/doctorAppointmentHandler";
import {
  getPatientAppointments,
  getCancellationStatus,
  requestCancellation,
  respondToReschedule,
  requestRefundReview,
} from "../api/patientAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { AUTO_REFRESH_MS, userKey } from "../api/queryClient";
import { useAppointmentPresence } from "../hooks/usePresence";
import { resolveMediaUrl, stableMediaUrl } from "../api/axios";
import MeetingTimer from "../components/MeetingTimer";
import JoinCallModal from "../components/JoinCallModal";
import RateAppointmentModal from "../components/RateAppointmentModal";
import TranscriptModal from "../components/TranscriptModal";
import RescheduleModal from "../components/RescheduleModal";
import PaymentModal from "../components/PaymentModal";
import RefundStatusBadge from "../components/RefundStatusBadge";
import { PresenceDot, PresenceLabel } from "../components/PresenceBadge";
import BetaTesterBadge from "../components/BetaTesterBadge";

const Colors = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
};

// Doctors also get Today: bookings and the queue together, each on the same card
// as the other tabs plus the time they're due (components/DoctorToday.jsx).
const TODAY_TAB = { key: "today", label: "Today", Icon: Sun };
// The queue moves faster than the other lists.
const TODAY_REFRESH_MS = 5000;

// A row of Today as the appointment its card is drawn from. Someone still waiting
// in the queue comes with only this much (_timeline in queue_api.py).
function todayAppointment(row) {
  return (
    row.appointment ?? {
      id: row.id,
      status: row.status,
      patient_first_name: row.patient_name,
      patient_last_name: "",
      patient_age: row.patient_age,
      patient_profile_picture: row.patient_profile_picture,
      consultation_fee: row.consultation_fee,
      currency: row.currency,
    }
  );
}

const TABS = [
  { key: "upcoming", label: "Upcoming", Icon: Clock },
  { key: "archive", label: "Archive", Icon: Archive },
  { key: "cancelled", label: "Cancelled", Icon: XCircle },
];

// Outcomes where no consultation took place; they live under Cancelled.
const NOT_HELD_STATUSES = ["cancelled", "canceled_refunded", "doctor_no_show", "patient_no_show"];

function getAppointmentTab(a) {
  if (!a) return "upcoming";
  if (a.status === "completed") {
    return "archive";
  }
  if (NOT_HELD_STATUSES.includes(a.status)) {
    return "cancelled";
  }
  return "upcoming";
}

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function Avatar({ name, src, online }) {
  const [errored, setErrored] = useState(false);
  return (
    <span className="relative h-12 w-12 shrink-0">
      {!src || errored ? (
        <span
          className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-semibold"
          style={{ background: avatarColor(name || "?"), color: "#374151" }}
        >
          {nicknNames(name || "?")}
        </span>
      ) : (
        <img
          src={src}
          alt={name}
          onError={() => setErrored(true)}
          className="h-12 w-12 rounded-full object-cover"
        />
      )}
      <PresenceDot online={online} />
    </span>
  );
}

function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatTime(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(Number(h), Number(m ?? 0), 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
}

function formatLongDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// Patients can only cancel within this many hours of paying (the backend
// enforces it too, and reports its value as window_hours).
const CANCEL_WINDOW_HOURS = 24;

// When the patient's chance to cancel this appointment ends, or null if the
// booking time is unknown (then the backend has the final say). It runs from
// when it was paid for: a request is paid only after the doctor accepts it.
function patientCancelDeadline(a, windowHours) {
  const bookedAt = a?.paid_at || a?.created_at;
  const booked = bookedAt ? new Date(bookedAt) : null;
  if (!booked || Number.isNaN(booked.getTime())) return null;
  return new Date(booked.getTime() + (windowHours ?? CANCEL_WINDOW_HOURS) * 3600 * 1000);
}

function isPast(when) {
  return Boolean(when) && when.getTime() < Date.now();
}

function formatDateTime(when) {
  if (!when) return "—";
  return when.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function statusMeta(status, isReschedule, cancellationReason, rescheduleRequestedBy) {
  switch (status) {
    case "pending_confirmation":
      if (isReschedule && rescheduleRequestedBy === "doctor") {
        return { label: "New Time Proposed", bg: "#fef3c7", color: "#b45309" };
      }
      return isReschedule
        ? { label: "Reschedule Pending", bg: "#fef3c7", color: "#b45309" }
        : { label: "Pending Confirmation", bg: Colors.amberBg, color: Colors.amberText };
    case "awaiting_payment":
      return { label: "Awaiting Payment", bg: "#e0f2fe", color: "#0284c7" };
    case "queued":
      return { label: "In Queue", bg: "#ccfbf1", color: "#0f766e" };
    case "doctor_no_show":
      return { label: "Doctor No-Show", bg: "#fee2e2", color: Colors.danger };
    case "patient_no_show":
      return { label: "Patient No-Show", bg: "#ffedd5", color: "#c2410c" };
    case "confirmed":
      return { label: "Confirmed", bg: Colors.greenTint, color: Colors.green };
    case "rescheduled":
      return { label: "Rescheduled", bg: "#e0f2fe", color: "#0284c7" };
    case "in_progress":
      return { label: "Started", bg: Colors.blueTint, color: Colors.blue };
    case "completed":
      return { label: "Completed", bg: Colors.greenTint, color: Colors.green };
    case "cancellation_requested":
      return { label: "Cancellation Requested", bg: "#fee2e2", color: Colors.danger };
    case "rejected":
      return { label: "Rejected", bg: "#fee2e2", color: Colors.danger };
    case "canceled_refunded":
    case "cancelled":
      if (
        cancellationReason &&
        (cancellationReason.toLowerCase().includes("doctor decline") ||
          cancellationReason.toLowerCase().includes("doctor reject") ||
          cancellationReason.toLowerCase().includes("doctor unavailable"))
      ) {
        return { label: "Rejected", bg: "#fee2e2", color: Colors.danger };
      }
      return { label: "Cancelled", bg: "#fef2f2", color: Colors.danger };
    default:
      return { label: "Pending", bg: Colors.amberBg, color: Colors.amberText };
  }
}

function StatusBadge({ status, isReschedule, cancellationReason, rescheduleRequestedBy }) {
  const { label, bg, color } = statusMeta(status, isReschedule, cancellationReason, rescheduleRequestedBy);
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ background: bg, color }}
    >
      {label}
    </span>
  );
}

function formatWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : formatDateTime(d);
}

// One sentence on where this appointment's refund stands, for either side.
// The review decision (refund_status) and where the money is
// (refund_disbursement_status) are separate: "approved" only becomes
// "refunded" once the money has actually gone back.
function refundSentence(a, isDoctor) {
  if (!a.refund_status) return "";
  const amount = formatFee(a.refund_amount, a.currency);
  if (a.refund_status === "pending") {
    return isDoctor
      ? "A refund request is under admin review; this payout stays on hold until it's decided."
      : "Your refund request is being reviewed by our team.";
  }
  if (a.refund_status === "rejected") {
    return isDoctor ? "The refund request was declined by admin." : "Your refund request was declined.";
  }
  switch (a.refund_disbursement_status) {
    case "refunded":
      return isDoctor
        ? `The patient was refunded ${amount}; this consultation won't be paid out.`
        : `${amount} was refunded to you${a.refund_processed_at ? ` on ${formatWhen(a.refund_processed_at)}` : ""}${a.refund_number ? ` (Refund No. ${a.refund_number})` : ""}.`;
    case "awaiting_claim":
      return isDoctor
        ? "The patient's refund is ready for them to claim."
        : `Your ${amount} refund is ready. Claim it${a.refund_claim_expires_at ? ` before ${formatWhen(a.refund_claim_expires_at)}` : ""} to choose the bank or e-wallet it goes to.`;
    default:
      return isDoctor ? "The patient's refund is being processed." : `Your ${amount} refund is being processed.`;
  }
}

// Per-appointment action buttons (Go to Room, Reschedule, Cancel, …). One
// shared shape so every button in the row lines up; the tone carries meaning.
// flex-1 lets the buttons split a phone-width row evenly, sm:flex-none gives
// them their natural width once there is room.
const ACTION_BUTTON =
  "inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-semibold transition sm:flex-none sm:py-1.5";
const ACTION_TONES = {
  primary: "border-blue-600 bg-blue-600 text-white hover:bg-blue-700 active:scale-95 cursor-pointer",
  muted: "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 cursor-pointer",
  teal: "border-teal-200 bg-white text-teal-700 hover:bg-teal-50 active:scale-95 cursor-pointer",
  danger: "border-red-200 bg-white text-red-600 hover:bg-red-50 active:scale-95 cursor-pointer",
  emerald: "border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 active:scale-95 cursor-pointer",
  amber: "border-amber-200 bg-white text-amber-600 hover:bg-amber-50 active:scale-95 cursor-pointer",
  reviewed: "border-transparent text-emerald-600",
  disabled: "border-slate-200 bg-white text-slate-300 cursor-not-allowed",
};

// Stands in for a list that has not loaded yet. One shared empty array (not
// a new [] each render), so memos that depend on it don't rerun for nothing.
const NONE = [];

function checkStartingSoonOrLive(a) {
  if (!a) return { isStarting: false, isLive: false };
  if (a.status === "in_progress" || Boolean(a.meeting_started_at) || a.doctor_in_call) {
    return { isStarting: true, isLive: true };
  }
  if (a.status === "confirmed" && a.schedule_date && a.schedule_time) {
    try {
      const { early, end } = getMeetingWindow(
        a.schedule_date,
        a.schedule_time,
        a.duration_minutes || 30
      );
      const now = Date.now();
      if (now >= early.getTime() && now <= end.getTime()) {
        return { isStarting: true, isLive: false };
      }
    } catch {
      return { isStarting: false, isLive: false };
    }
  }
  return { isStarting: false, isLive: false };
}

export default function Appointments() {
  useRoleGuard(["patient", "doctor"]);
  const user = getCurrentUser();
  const isDoctor = user?.role === "doctor";

  // ?tab=archive (etc.) opens the page on that tab — the dashboards and
  // their search bar link straight to "rate a doctor" or "create an EMR".
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedTab = searchParams.get("tab");
  const tabs = isDoctor ? [TODAY_TAB, ...TABS] : TABS;
  const [view, setView] = useState(
    tabs.some((t) => t.key === requestedTab) ? requestedTab : isDoctor ? "today" : "upcoming"
  ); // "today" (doctors) | "upcoming" | "archive" | "cancelled"
  // A link to another tab while already on this page (a notification, say).
  const [lastRequestedTab, setLastRequestedTab] = useState(requestedTab);
  if (requestedTab !== lastRequestedTab) {
    setLastRequestedTab(requestedTab);
    if (tabs.some((t) => t.key === requestedTab)) setView(requestedTab);
  }
  const [page, setPage] = useState(1);
  const isToday = view === "today";

  // The list comes from the shared cache (api/queryClient.js), one entry per
  // tab and page: going back to a tab — or to this page — shows its rows at
  // once and refreshes them quietly. Refreshed every few seconds while the
  // tab is visible, so the other party's changes (new bookings, accepted or
  // cancelled requests) show up without a manual reload.
  const queryClient = useQueryClient();
  const me = userKey(user);
  const listKey = [...me, "appointments", isDoctor ? "doctor" : "patient", view, page];
  const listQuery = useQuery({
    queryKey: listKey,
    queryFn: async () => {
      const data = isDoctor
        ? await getDoctorAppointments({ tab: view, page, excludeToday: view === "upcoming" }) // those are on Today
        : await getPatientAppointments({ tab: view, page });
      const items = data.items ?? (Array.isArray(data) ? data : []);
      return { items, count: data.count ?? items.length };
    },
    enabled: !isToday, // Today loads its own timeline
    refetchInterval: AUTO_REFRESH_MS,
  });
  // Everyone the doctor will see today, in the order they'd be seen.
  const todayKey = [...me, "appointments", "doctor", "today"];
  const todayQuery = useQuery({
    queryKey: todayKey,
    queryFn: getDoctorQueue,
    enabled: isToday,
    refetchInterval: TODAY_REFRESH_MS,
  });
  const today = todayQuery.data ?? null;
  const todayRows = today?.timeline ?? NONE;
  const listedRows = listQuery.data?.items ?? NONE;
  const appointments = useMemo(
    () => (isToday ? todayRows.map(todayAppointment) : listedRows),
    [isToday, todayRows, listedRows]
  );
  const count = listQuery.data?.count ?? 0;
  const shownQuery = isToday ? todayQuery : listQuery;
  const loading = shownQuery.isPending;
  // A failed background refresh keeps what is already on screen.
  const error = shownQuery.data ? "" : shownQuery.error?.message || "";

  // Patients see each appointment's doctor by name and photo. Each doctor is
  // looked up once and cached, so paging and switching tabs don't fetch the
  // same doctor again. A lookup that fails just leaves that doctor unnamed.
  const doctorIds = useMemo(
    () => (isDoctor ? NONE : [...new Set(appointments.map((a) => a.doctor_id))]),
    [isDoctor, appointments]
  );
  const doctorsById = useQueries({
    queries: doctorIds.map((id) => ({
      queryKey: ["doctor", id],
      queryFn: () => getDoctorById(id),
      staleTime: 5 * 60_000,
      retry: false,
    })),
    combine: (results) => {
      const byId = {};
      results.forEach((r, i) => {
        if (r.data) byId[doctorIds[i]] = r.data;
      });
      return byId;
    },
  });

  // Changes the cached rows of the tab on screen right away (before the
  // server confirms), then marks this account's data for a fresh load, so
  // the other tabs and the dashboard catch up too.
  const updateRows = (change) => queryClient.setQueryData(listKey, (old) => (old ? change(old) : old));
  const refreshMyData = () => queryClient.invalidateQueries({ queryKey: me });

  const [cancelId, setCancelId] = useState(null);
  // True when the patient is cancelling past the 24-hour window, which is
  // only allowed as an emergency (refund reviewed by an admin).
  const [cancelEmergency, setCancelEmergency] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [cancelSaving, setCancelSaving] = useState(false);

  const [rejectId, setRejectId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectSaving, setRejectSaving] = useState(false);

  const [rescheduleReviewId, setRescheduleReviewId] = useState(null);
  const [rescheduleRejectReason, setRescheduleRejectReason] = useState("");
  const [rescheduleReviewSaving, setRescheduleReviewSaving] = useState(false);

  const [, setVoidPaymentId] = useState(null);
  const [voidSaving, setVoidSaving] = useState(false);

  const [declineCancelId, setDeclineCancelId] = useState(null);
  const [declineCancelReason, setDeclineCancelReason] = useState("");
  const [declineCancelSaving, setDeclineCancelSaving] = useState(false);

  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [rescheduleAppointment, setRescheduleAppointment] = useState(null);

  // Patient: answering a doctor-proposed time, and asking for a refund review
  // of a no-show / completed session.
  const [proposalSaving, setProposalSaving] = useState(false);
  const [reviewRequestId, setReviewRequestId] = useState(null);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState("");

  // Doctor, Today tab: calling in the next patient, and taking someone out of
  // the queue (which needs a reason and refunds them).
  const [callingIn, setCallingIn] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const [removeReason, setRemoveReason] = useState("");
  const [removeSaving, setRemoveSaving] = useState(false);
  const [queueError, setQueueError] = useState("");

  const [roomNotice, setRoomNotice] = useState(null);
  const [ratingAppointment, setRatingAppointment] = useState(null);
  const [transcriptAppointment, setTranscriptAppointment] = useState(null);
  const [payingAppointment, setPayingAppointment] = useState(null);

  // Patient-only: how many of the 3 monthly cancellations (across every
  // doctor) they've used, so the Cancel button can be grayed out once
  // they've run out, and the refresh date can be surfaced up front.
  const [cancellationStatus, setCancellationStatus] = useState(null);

  const refreshCancellationStatus = () => {
    if (isDoctor) return;
    getCancellationStatus()
      .then(setCancellationStatus)
      .catch(() => {});
  };

  useEffect(() => {
    refreshCancellationStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDoctor]);

  const explainRoomUnavailable = (a) => {
    if (a.status === "pending_confirmation" && a.is_reschedule && a.reschedule_requested_by === "doctor") {
      return {
        title: "New time proposed",
        message: isDoctor
          ? "You proposed a new time. The room opens again once the patient accepts it."
          : "Your doctor proposed a new time. Accept or decline it below; the room opens once the time is settled.",
      };
    }
    if (a.status === "pending_confirmation") {
      return {
        title: "Awaiting Doctor Confirmation",
        message: a.is_reschedule
          ? "Your reschedule request is currently awaiting review by the doctor. The room will be available once accepted."
          : "You cannot access the consultation room until your doctor has accepted the appointment request.",
      };
    }
    if (a.status === "awaiting_payment") {
      return {
        title: "Awaiting Payment",
        message: isDoctor
          ? "The patient hasn't paid yet. The room opens once they do."
          : "The room opens once you've paid for this appointment.",
      };
    }
    if (a.status === "doctor_no_show" || a.status === "patient_no_show") {
      return {
        title: "Consultation missed",
        message: "This consultation didn't take place, so its room is no longer available.",
      };
    }
    if (a.status === "cancellation_requested") {
      return {
        title: "Cancellation requested",
        message: "This appointment has an active cancellation request under review.",
      };
    }
    if (a.status === "cancelled" || a.status === "canceled_refunded") {
      return {
        title: "Appointment cancelled",
        message: "This appointment was cancelled, so its room is no longer available.",
      };
    }
    const expires = new Date(`${a.room_expires_at}T00:00:00`);
    const expiresLabel = Number.isNaN(expires.getTime())
      ? a.room_expires_at
      : expires.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    return {
      title: "Room access has closed",
      message: `Room access closes 3 days after the appointment (${expiresLabel}).`,
    };
  };

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));

  // Each appointment arrives with both parties' activity status as of when
  // the list loaded; this keeps the other person's online dot current while
  // the page stays open, without reloading the list itself.
  const presenceById = useAppointmentPresence(appointments.map((a) => a.id));
  const isOtherPartyOnline = (a) => {
    const presence = presenceById?.[a.id] ?? a;
    return Boolean(isDoctor ? presence.patient_is_online : presence.doctor_is_online);
  };

  useEffect(() => {
    setPage(1);
  }, [view]);

  // When an appointment status changes, update in place if it still belongs to this
  // tab, or automatically transfer it out if it now belongs to a different tab (e.g.
  // completed moves to Archive, cancelled moves to Cancelled).
  const handleStatusChange = (updated) => {
    const targetTab = getAppointmentTab(updated);
    if (isToday) {
      // Still active, its card changes in place; otherwise it leaves the day's list.
      queryClient.setQueryData(todayKey, (old) =>
        old
          ? {
              ...old,
              timeline:
                targetTab === "upcoming"
                  ? old.timeline.map((r) =>
                      r.id === updated.id ? { ...r, status: updated.status, appointment: { ...r.appointment, ...updated } } : r
                    )
                  : old.timeline.filter((r) => r.id !== updated.id),
            }
          : old
      );
    } else if (targetTab !== view) {
      updateRows((old) => ({
        items: old.items.filter((a) => a.id !== updated.id),
        count: Math.max(0, old.count - 1),
      }));
    } else {
      updateRows((old) => ({ ...old, items: old.items.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)) }));
    }
    refreshMyData();
  };

  const openCancel = (appointmentId, emergency = false) => {
    setCancelId(appointmentId);
    setCancelEmergency(emergency);
    setCancelReason("");
    setCancelError("");
  };

  const closeCancel = () => {
    setCancelId(null);
    setCancelEmergency(false);
    setCancelReason("");
    setCancelError("");
  };

  const handleProposalResponse = async (appointmentId, decision) => {
    if (
      decision === "reject" &&
      !window.confirm("Decline the new time? The appointment will be cancelled and you'll be refunded in full.")
    ) {
      return;
    }
    setProposalSaving(true);
    try {
      const updated = await respondToReschedule(appointmentId, { decision });
      handleStatusChange(updated);
    } catch (err) {
      alert(err.message || "Failed to answer the proposed time.");
    } finally {
      setProposalSaving(false);
    }
  };

  const submitReviewRequest = async (e, appointmentId) => {
    e.preventDefault();
    setReviewSaving(true);
    setReviewError("");
    try {
      const updated = await requestRefundReview(appointmentId, { reason: reviewReason.trim() });
      handleStatusChange(updated);
      setReviewRequestId(null);
      setReviewReason("");
    } catch (err) {
      setReviewError(err.message);
    } finally {
      setReviewSaving(false);
    }
  };

  const handleDoctorAccept = async (appointmentId) => {
    setActionLoadingId(appointmentId);
    try {
      const updated = await acceptAppointment(appointmentId);
      handleStatusChange(updated);
    } catch (err) {
      alert(err.message || "Failed to accept appointment.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDoctorReject = async (e, appointmentId) => {
    e.preventDefault();
    setRejectSaving(true);
    try {
      const updated = await rejectAppointment(appointmentId, { reason: rejectReason.trim() });
      handleStatusChange(updated);
      setRejectId(null);
      setRejectReason("");
    } catch (err) {
      alert(err.message || "Failed to decline appointment.");
    } finally {
      setRejectSaving(false);
    }
  };

  const handleDoctorRescheduleReview = async (appointmentId, decision, reason = "") => {
    setRescheduleReviewSaving(true);
    try {
      const updated = await reviewReschedule(appointmentId, { decision, reason: reason.trim() });
      handleStatusChange(updated);
      setRescheduleReviewId(null);
      setRescheduleRejectReason("");
    } catch (err) {
      alert(err.message || "Failed to review reschedule request.");
    } finally {
      setRescheduleReviewSaving(false);
    }
  };

  const handleDoctorVoidPayment = async (appointmentId) => {
    setVoidSaving(true);
    try {
      const updated = await voidPayment(appointmentId);
      handleStatusChange(updated);
      setVoidPaymentId(null);
    } catch (err) {
      alert(err.message || "Failed to void payment.");
    } finally {
      setVoidSaving(false);
    }
  };

  const handleDoctorDeclineCancellation = async (e, appointmentId) => {
    e.preventDefault();
    setDeclineCancelSaving(true);
    try {
      const updated = await declineCancellation(appointmentId, { reason: declineCancelReason.trim() });
      handleStatusChange(updated);
      setDeclineCancelId(null);
      setDeclineCancelReason("");
    } catch (err) {
      alert(err.message || "Failed to decline cancellation.");
    } finally {
      setDeclineCancelSaving(false);
    }
  };

  const handleCallIn = async () => {
    setCallingIn(true);
    setQueueError("");
    try {
      const { appointment_id } = await callNextPatient();
      // Calling in already started the session, so go straight into the call.
      navigate(`/room/${appointment_id}`, { state: { autoJoin: true } });
    } catch (err) {
      setQueueError(err.message);
      todayQuery.refetch();
    } finally {
      setCallingIn(false);
    }
  };

  const handleRemoveFromQueue = async (e, appointmentId) => {
    e.preventDefault();
    setRemoveSaving(true);
    setQueueError("");
    try {
      queryClient.setQueryData(todayKey, await removeFromQueue(appointmentId, removeReason.trim()));
      setRemovingId(null);
      setRemoveReason("");
      refreshMyData();
    } catch (err) {
      setQueueError(err.message);
      todayQuery.refetch();
    } finally {
      setRemoveSaving(false);
    }
  };

  const submitCancel = async (e, appointment) => {
    e.preventDefault();
    setCancelSaving(true);
    setCancelError("");
    try {
      if (!isDoctor && appointment.status === "confirmed") {
        // Inside the window: cancelled and refunded at once. Past it, only as
        // an emergency, with the refund reviewed by an admin.
        const updated = await requestCancellation(appointment.id, {
          reason: cancelReason.trim(),
          emergency: cancelEmergency,
        });
        handleStatusChange(updated);
      } else {
        const updated = await updateAppointmentStatus(appointment.id, {
          status: "cancelled",
          reason: cancelReason,
        });
        handleStatusChange(updated);
      }
      closeCancel();
      refreshCancellationStatus();
    } catch (err) {
      setCancelError(err.message);
    } finally {
      setCancelSaving(false);
    }
  };

  // The card that stands out on Today: the live session (always first), otherwise
  // the first patient the doctor can start with, a confirmed booking or whoever
  // "Call in" would call.
  const nextId = todayRows.find((r) => r.status === "in_progress" || r.status === "confirmed" || r.is_next)?.id;

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div>
          <h1 className="text-lg font-bold sm:text-xl">Appointments</h1>
          <p className="text-sm" style={{ color: Colors.textMute }}>
            {view === "today"
              ? "Everyone you'll see today, in order: bookings and the queue together."
              : view === "upcoming"
              ? (isDoctor ? "Consultations booked after today." : "Live and scheduled appointments.")
              : view === "archive"
              ? "Finished consultations — view past conversations, read-only."
              : "Cancelled, refunded and missed consultations."}
          </p>
        </div>

        {!isDoctor && view === "upcoming" && cancellationStatus && (
          <div
            className="mt-4 rounded-xl px-4 py-3 text-xs sm:text-sm"
            style={
              cancellationStatus.limit_reached
                ? { background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }
                : { background: "#f8fafc", border: `1px solid ${Colors.cardBorder}`, color: Colors.textMute }
            }
          >
            {cancellationStatus.limit_reached ? (
              <span className="font-medium text-red-700">
                You've used all {cancellationStatus.max} cancellations allowed this month. The Cancel and refund options are temporarily disabled until {formatLongDate(cancellationStatus.refreshes_at)}.
              </span>
            ) : (
              <span>
                You have <strong className="font-semibold text-slate-800">{cancellationStatus.remaining} of {cancellationStatus.max}</strong> cancellations left this month. Resets on <span className="font-medium text-slate-700">{formatLongDate(cancellationStatus.refreshes_at)}</span>. An appointment can only be cancelled within {cancellationStatus.window_hours ?? CANCEL_WINDOW_HOURS} hours of paying for it.
              </span>
            )}
          </div>
        )}

        {/* data-guide attributes mark what the User Guide tour points at
            (see constants/userGuide.js). */}
        <div data-guide="appointment-tabs" className="t2d-hide-scrollbar mt-4 inline-flex w-full max-w-full rounded-full p-1 sm:w-auto overflow-x-auto" style={{ background: "#eef2f4" }}>
          {tabs.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-medium transition sm:flex-initial whitespace-nowrap cursor-pointer"
              style={
                view === key
                  ? { background: "#fff", color: Colors.textDark, boxShadow: "0 1px 2px rgba(0,0,0,0.06)" }
                  : { color: Colors.textMute }
              }
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            className="mt-5 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}
          >
            {error}
          </div>
        )}

        {isToday && today && <TodayHours data={today} />}
        {queueError && <p className="mt-3 text-sm text-red-600">{queueError}</p>}

        <div className={`${isToday ? "mt-3" : "mt-5"} flex flex-col gap-3`}>
          {loading ? (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading appointments…</p>
          ) : appointments.length ? (
            appointments.map((a) => {
              const todayRow = isToday ? todayRows.find((r) => r.id === a.id) : null;
              const todayDetails = todayRow ? [todayRow.patient_gender, todayRow.concern].filter(Boolean).join(" · ") : "";
              const todayTone = !todayRow || a.id !== nextId ? null : a.status === "in_progress" ? "border border-blue-200 bg-blue-50/70" : "border border-teal-200 bg-teal-50/70";
              const doctor = !isDoctor ? doctorsById[a.doctor_id] : null;
              const displayName = isDoctor
                ? `${a.patient_first_name} ${a.patient_last_name}`.trim()
                : doctor
                ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim()
                : "Doctor";
              const displaySuffix = isDoctor && a.patient_age != null ? `, ${a.patient_age}` : "";
              const avatarSrc = isDoctor
                ? a.patient_profile_picture
                  ? stableMediaUrl(a.patient_profile_picture)
                  : null
                : doctor?.profile_picture
                ? resolveMediaUrl(doctor.profile_picture)
                : null;
              const canPatientReschedule = !isDoctor && a.status === "confirmed";
              // Nothing is paid for a request yet, so withdrawing it skips the
              // cancellation window and the monthly limit.
              const unpaidRequest = isUnpaidRequest(a);
              const cancellationBlocked = !isDoctor && !unpaidRequest && !!cancellationStatus?.limit_reached;
              const cancelDeadline = !isDoctor ? patientCancelDeadline(a, cancellationStatus?.window_hours) : null;
              const cancelWindowClosed = !isDoctor && !unpaidRequest && !cancellationBlocked && isPast(cancelDeadline);
              const canCancel = !isDoctor
                ? unpaidRequest ||
                  (["confirmed", "pending_confirmation"].includes(a.status) && !cancellationBlocked && !cancelWindowClosed)
                : ["confirmed", "in_progress", "awaiting_payment"].includes(a.status);
              const isCancelling = cancelId === a.id;
              const otherOnline = isOtherPartyOnline(a);
              // Past the window a confirmed booking can still be cancelled as
              // an emergency, even at the monthly limit (it still counts toward it).
              const canEmergencyCancel = !isDoctor && a.status === "confirmed" && isPast(cancelDeadline);
              const canDoctorPropose = isDoctor && a.status === "confirmed" && !checkStartingSoonOrLive(a).isLive;
              const isDoctorProposal = a.status === "pending_confirmation" && a.is_reschedule && a.reschedule_requested_by === "doctor";
              const canAskReview = !isDoctor && Boolean(a.refund_review_available_until);
              const showRefundBadge =
                Boolean(a.refund_status) || ((a.status === "cancelled" || a.status === "canceled_refunded") && a.is_paid);
              return (
                <div
                  key={a.id}
                  className={`flex flex-col gap-2.5 rounded-2xl p-3.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4 sm:px-4 sm:py-3 ${todayTone ?? "bg-white"}`}
                  style={todayTone ? undefined : { border: `1px solid ${Colors.cardBorder}` }}
                >
                  {todayRow && (
                    <div className="w-24 shrink-0 text-sm tabular-nums">
                      <RowTime row={todayRow} />
                    </div>
                  )}
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={displayName} src={avatarSrc} online={otherOnline} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                          {displayName}
                          {displaySuffix}
                        </p>
                        {!isDoctor && a.doctor_is_beta_tester && <BetaTesterBadge />}
                        <PresenceLabel online={otherOnline} />
                      </div>
                      {!isDoctor && doctor?.specialization && (
                        <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                          {doctor.specialization}
                        </p>
                      )}
                      {todayDetails && (
                        <p className="line-clamp-1 text-xs [overflow-wrap:anywhere]" style={{ color: Colors.textMute }} title={todayDetails}>
                          {todayDetails}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        {!todayRow && (
                          <>
                            <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                              <Calendar size={14} />
                              {formatShortDate(a.schedule_date)}
                            </span>
                            <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                              <Clock size={14} />
                              {formatTime(a.schedule_time)}
                            </span>
                          </>
                        )}
                        <span
                          className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{ background: Colors.greenTint, color: Colors.green }}
                        >
                          <Banknote size={13} />
                          {formatFee(a.consultation_fee, a.currency)}
                        </span>
                        {todayRow && a.status === "queued" && <RowWaited row={todayRow} />}
                      </div>
                      {todayRow?.is_next && today.can_call_reason && (
                        <p className="mt-1 text-xs text-amber-700">{today.can_call_reason}</p>
                      )}
                    </div>
                  </div>

                  {/* Status and actions as one block: under the name on a phone,
                      and from sm up a compact column on the right (badges
                      over buttons) so the card stays one row tall. If the
                      card is too narrow for both sides it wraps below the
                      name, still right-aligned. */}
                  <div className="flex flex-col gap-2 sm:ml-auto sm:items-end">
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      {a.status !== "queued" && (
                      <MeetingTimer
                        scheduleDate={a.schedule_date}
                        scheduleTime={a.schedule_time}
                        durationMinutes={a.duration_minutes}
                        status={a.status}
                        meetingStartedAt={a.meeting_started_at}
                        compact
                      />
                      )}
                      <StatusBadge
                        status={a.status}
                        isReschedule={a.is_reschedule}
                        cancellationReason={a.cancellation_reason}
                        rescheduleRequestedBy={a.reschedule_requested_by}
                      />
                      {showRefundBadge && (
                        <RefundStatusBadge
                          status={a.refund_status || (a.status === "canceled_refunded" ? "approved" : "pending")}
                          disbursement={
                            a.refund_disbursement_status || (a.status === "canceled_refunded" ? "refunded" : undefined)
                          }
                        />
                      )}
                    </div>

                    {/* Everything the user can do with this appointment. On a
                        phone the buttons share the row equally and wrap when
                        they don't fit; from sm up they keep their natural
                        width. data-guide marks the row for the User Guide tour
                        (see constants/userGuide.js). */}
                    {(() => {
                      const { isStarting, isLive } = checkStartingSoonOrLive(a);
                      const liveBadge = isStarting && (
                        <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[0.625rem] font-bold leading-none animate-pulse">
                          {isLive ? "Live" : "Ready"}
                        </span>
                      );
                      return (
                        <div
                          data-guide="appointment-actions"
                          className="flex flex-wrap items-center gap-2 border-t pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0"
                          style={{ borderColor: Colors.cardBorder }}
                        >
                          {a.status === "queued" && isDoctor ? (
                            // Someone in this doctor's queue: only whoever is next can be called in.
                            <>
                              {todayRow?.is_next && (
                                <button
                                  type="button"
                                  onClick={handleCallIn}
                                  disabled={callingIn || Boolean(today.can_call_reason)}
                                  className={`${ACTION_BUTTON} ${ACTION_TONES.primary} disabled:cursor-not-allowed disabled:opacity-50`}
                                >
                                  {callingIn ? <Loader2 size={14} className="animate-spin" /> : <PhoneCall size={14} />}
                                  Call in
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setRemovingId(removingId === a.id ? null : a.id);
                                  setRemoveReason("");
                                }}
                                aria-label={`Remove ${displayName} from the queue`}
                                className={`${ACTION_BUTTON} ${ACTION_TONES.danger}`}
                              >
                                <UserMinus size={14} />
                                {removingId === a.id ? "Never Mind" : "Remove"}
                              </button>
                            </>
                          ) : a.status === "queued" ? (
                            // A "Consult now" visit waiting to be called in.
                            <Link to={`/queue/${a.id}`} className={`${ACTION_BUTTON} ${ACTION_TONES.primary}`}>
                              <Users size={14} />
                              See your place in line
                            </Link>
                          ) : !isDoctor && isAwaitingPayment(a) ? (
                            // Accepted by the doctor: paying confirms it and opens the room.
                            <button
                              type="button"
                              onClick={() => setPayingAppointment(a)}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.primary}`}
                            >
                              <CreditCard size={14} />
                              Pay Now
                            </button>
                          ) : a.room_available ? (
                            <Link
                              to={`/room/${a.id}`}
                              state={{ appointment: a }}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.primary}`}
                            >
                              <DoorOpen size={14} />
                              {view === "archive" ? "View Conversation" : "Go to Room"}
                              {liveBadge}
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setRoomNotice(explainRoomUnavailable(a))}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.muted}`}
                            >
                              <DoorOpen size={14} />
                              Go to Room
                            </button>
                          )}

                          {canPatientReschedule && (
                            <button
                              type="button"
                              onClick={() => setRescheduleAppointment(a)}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.teal}`}
                            >
                              <CalendarClock size={14} />
                              Reschedule
                            </button>
                          )}

                          {canDoctorPropose && (
                            <button
                              type="button"
                              onClick={() => setRescheduleAppointment({ ...a, asDoctor: true })}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.teal}`}
                            >
                              <CalendarClock size={14} />
                              Propose New Time
                            </button>
                          )}

                          {!isDoctor && a.refund_claim_link && (
                            <a
                              href={a.refund_claim_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`${ACTION_BUTTON} ${ACTION_TONES.primary}`}
                            >
                              <ExternalLink size={14} />
                              Claim Refund
                            </a>
                          )}

                          {canAskReview && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewRequestId(reviewRequestId === a.id ? null : a.id);
                                setReviewReason("");
                                setReviewError("");
                              }}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.amber}`}
                            >
                              <AlertCircle size={14} />
                              {reviewRequestId === a.id ? "Never Mind" : "Ask for Review"}
                            </button>
                          )}

                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => (isCancelling ? closeCancel() : openCancel(a.id))}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.danger}`}
                            >
                              <XCircle size={14} />
                              {isCancelling ? "Never Mind" : "Cancel"}
                            </button>
                          )}
                          {!isDoctor && ["confirmed", "pending_confirmation"].includes(a.status) && cancellationBlocked && !canEmergencyCancel && (
                            <button
                              type="button"
                              disabled
                              title={`You've used all ${cancellationStatus.max} cancellations allowed this month. Cancelling is disabled until ${formatLongDate(cancellationStatus.refreshes_at)}.`}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.disabled}`}
                            >
                              <XCircle size={14} />
                              Cancel (Limit Reached)
                            </button>
                          )}
                          {canEmergencyCancel && (
                            <button
                              type="button"
                              onClick={() => (isCancelling ? closeCancel() : openCancel(a.id, true))}
                              title={`The ${cancellationStatus?.window_hours ?? CANCEL_WINDOW_HOURS}-hour cancellation window has closed. You can still cancel for an emergency; our team reviews the refund.`}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.danger}`}
                            >
                              <XCircle size={14} />
                              {isCancelling ? "Never Mind" : "Emergency Cancel"}
                            </button>
                          )}
                          {!isDoctor && a.status === "pending_confirmation" && cancelWindowClosed && (
                            <button
                              type="button"
                              disabled
                              title={`Appointments can only be cancelled within ${cancellationStatus?.window_hours ?? CANCEL_WINDOW_HOURS} hours of paying. The window for this one closed on ${formatDateTime(cancelDeadline)}.`}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.disabled}`}
                            >
                              <XCircle size={14} />
                              Cancel (Window Closed)
                            </button>
                          )}

                          {/* Doctor, Archive tab */}
                          {view === "archive" && isDoctor && (a.has_emr || a.status === "completed") && (
                            <Link to={`/emr/${a.id}`} className={`${ACTION_BUTTON} ${ACTION_TONES.emerald}`}>
                              {a.has_emr ? <FileText size={14} /> : <FilePlus2 size={14} />}
                              {a.has_emr ? "View/Edit EMR" : "Create EMR"}
                            </Link>
                          )}
                          {view === "archive" && isDoctor && a.has_scribe_transcript && (
                            <button
                              type="button"
                              onClick={() => setTranscriptAppointment(a)}
                              className={`${ACTION_BUTTON} ${ACTION_TONES.emerald}`}
                            >
                              <ScrollText size={14} />
                              View Transcript
                            </button>
                          )}

                          {/* Patient, Archive tab */}
                          {view === "archive" && !isDoctor && a.status === "completed" && (
                            a.has_review ? (
                              <span className={`${ACTION_BUTTON} ${ACTION_TONES.reviewed}`}>
                                <Star size={14} fill="currentColor" />
                                Reviewed
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setRatingAppointment(a)}
                                className={`${ACTION_BUTTON} ${ACTION_TONES.amber}`}
                              >
                                <Star size={14} />
                                Rate Doctor
                              </button>
                            )
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Step 2 Path A & B Doctor: Initial Booking Awaiting Confirmation */}
                  {isDoctor && a.status === "pending_confirmation" && !a.is_reschedule && (
                    <div data-guide="appointment-request" className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 sm:basis-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      {a.is_paid ? (
                        <div>
                          <span className="font-semibold text-amber-950">New Booking Request:</span> Patient has booked and paid for this consultation. Please confirm or decline.
                          <p className="text-amber-700 text-[0.6875rem] mt-0.5">Unreviewed requests expire after 24 hours, and the patient is refunded automatically.</p>
                        </div>
                      ) : (
                        <div>
                          <span className="font-semibold text-amber-950">New Booking Request:</span> Accept to ask the patient to pay. It&apos;s confirmed once they do.
                          <p className="text-amber-700 text-[0.6875rem] mt-0.5">Requests you don&apos;t answer expire after 24 hours. The patient hasn&apos;t been charged.</p>
                        </div>
                      )}
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={actionLoadingId === a.id}
                          onClick={() => handleDoctorAccept(a.id)}
                          className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
                        >
                          {actionLoadingId === a.id ? "Accepting…" : "Accept"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectId(rejectId === a.id ? null : a.id)}
                          className="rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Step 2 Path B Doctor Decline Form */}
                  {isDoctor && a.status === "pending_confirmation" && !a.is_reschedule && rejectId === a.id && (
                    <form onSubmit={(e) => handleDoctorReject(e, a.id)} className="w-full rounded-xl border border-red-200 bg-red-50/50 p-3 text-xs sm:basis-full">
                      <label className="block font-medium text-red-950 mb-1">Reason for declining</label>
                      <input
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        required
                        placeholder="e.g. Schedule full, doctor unavailable..."
                        className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-red-400"
                      />
                      <p className="text-[0.6875rem] text-red-700 mt-1">
                        {a.is_paid
                          ? "Declining refunds the patient in full automatically."
                          : "The patient hasn't paid, so there's nothing to refund."}
                      </p>
                      <div className="mt-2.5 flex justify-end gap-2">
                        <button type="button" onClick={() => { setRejectId(null); setRejectReason(""); }} className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
                          Cancel
                        </button>
                        <button type="submit" disabled={rejectSaving} className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                          {rejectSaving ? "Declining…" : "Confirm Decline"}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Step 2 Patient: Initial Booking Pending Confirmation Notice */}
                  {!isDoctor && a.status === "pending_confirmation" && !a.is_reschedule && (
                    <div className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 sm:basis-full">
                      {a.is_paid ? (
                        <>
                          <span className="font-semibold text-amber-950">Awaiting Doctor Confirmation:</span> Your payment has been securely processed. Your doctor will review and confirm this booking. If it isn't confirmed within 24 hours (or before the appointment time), it's cancelled and you're refunded in full automatically.
                        </>
                      ) : (
                        <>
                          <span className="font-semibold text-amber-950">Awaiting Doctor Confirmation:</span> You haven&apos;t been charged. Once your doctor accepts, you&apos;ll have a few hours to pay. If they don&apos;t answer within 24 hours (or before the appointment time), the request expires.
                        </>
                      )}
                    </div>
                  )}

                  {/* Accepted request: the patient pays to confirm it */}
                  {!isDoctor && isAwaitingPayment(a) && (
                    <div className="w-full rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 sm:basis-full">
                      <span className="font-semibold text-sky-950">Accepted by your doctor:</span> Pay by{" "}
                      <strong>{formatPayBy(a.payment_due_at)}</strong> to confirm this appointment. If it isn&apos;t paid by then, it&apos;s cancelled and the time is released.
                    </div>
                  )}
                  {isDoctor && isAwaitingPayment(a) && (
                    <div className="w-full rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 sm:basis-full">
                      <span className="font-semibold text-sky-950">Waiting for Payment:</span> You accepted this request. The patient has until{" "}
                      <strong>{formatPayBy(a.payment_due_at)}</strong> to pay; if they don&apos;t, it&apos;s cancelled and the time is free again.
                    </div>
                  )}

                  {/* Doctor-proposed time: waiting for the patient */}
                  {isDoctor && isDoctorProposal && (
                    <div className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 sm:basis-full">
                      <span className="font-semibold text-amber-950">New Time Proposed:</span> You asked to move this consultation to{" "}
                      <strong>{formatShortDate(a.reschedule_date)} at {formatTime(a.reschedule_time)}</strong>. Waiting for the patient to accept or decline (declining refunds them in full).
                    </div>
                  )}

                  {/* Doctor-proposed time: the patient answers */}
                  {!isDoctor && isDoctorProposal && (
                    <div className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3.5 text-xs text-amber-950 sm:basis-full">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-amber-900">Your doctor proposed a new time:</span>{" "}
                          <strong>{formatShortDate(a.reschedule_date)} at {formatTime(a.reschedule_time)}</strong>
                          <span className="text-slate-600 text-[0.6875rem] block mt-0.5">
                            Original slot: {formatShortDate(a.schedule_date)} at {formatTime(a.schedule_time)}. Declining cancels the booking with a full refund.
                          </span>
                          {a.reschedule_reason && (
                            <p className="text-slate-700 italic text-[0.6875rem] mt-1">Note: "{a.reschedule_reason}"</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={proposalSaving}
                            onClick={() => handleProposalResponse(a.id, "accept")}
                            className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
                          >
                            {proposalSaving ? "Saving…" : "Accept New Time"}
                          </button>
                          <button
                            type="button"
                            disabled={proposalSaving}
                            onClick={() => handleProposalResponse(a.id, "reject")}
                            className="rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            Decline & Refund
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Step 3 Branch 1 Doctor: Reschedule Request Review */}
                  {isDoctor && a.status === "pending_confirmation" && a.is_reschedule && !isDoctorProposal && (
                    <div className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3.5 text-xs text-amber-950 sm:basis-full space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-amber-900">Reschedule Requested:</span> Patient requested to move session to{" "}
                          <strong>{formatShortDate(a.reschedule_date)} at {formatTime(a.reschedule_time)}</strong>
                          <span className="text-slate-600 text-[0.6875rem] block mt-0.5">
                            Original slot: {formatShortDate(a.schedule_date)} at {formatTime(a.schedule_time)}
                          </span>
                          {a.reschedule_reason && (
                            <p className="text-slate-700 italic text-[0.6875rem] mt-1">
                              Reason: "{a.reschedule_reason}"
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={rescheduleReviewSaving}
                            onClick={() => handleDoctorRescheduleReview(a.id, "accept")}
                            className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
                          >
                            {rescheduleReviewSaving ? "Saving…" : "Accept Reschedule"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRescheduleReviewId(rescheduleReviewId === a.id ? null : a.id)}
                            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Decline Reschedule
                          </button>
                        </div>
                      </div>
                      {rescheduleReviewId === a.id && (
                        <div className="pt-2 border-t border-amber-200/60 mt-2">
                          <label className="block text-[0.6875rem] font-medium text-slate-700 mb-1">
                            Decline reason (optional — consultation will remain at original slot):
                          </label>
                          <div className="flex gap-2">
                            <input
                              value={rescheduleRejectReason}
                              onChange={(e) => setRescheduleRejectReason(e.target.value)}
                              placeholder="e.g. Schedule conflict at requested time"
                              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none"
                            />
                            <button
                              type="button"
                              disabled={rescheduleReviewSaving}
                              onClick={() => handleDoctorRescheduleReview(a.id, "reject", rescheduleRejectReason)}
                              className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                              Keep Original Slot
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Step 3 Branch 1 Patient: Reschedule Request in Review */}
                  {!isDoctor && a.status === "pending_confirmation" && a.is_reschedule && !isDoctorProposal && (
                    <div className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 sm:basis-full">
                      <span className="font-semibold text-amber-950">Reschedule Pending Doctor Review:</span> You requested to move this consultation to{" "}
                      <strong>{formatShortDate(a.reschedule_date)} at {formatTime(a.reschedule_time)}</strong>.
                      Your original booking on {formatShortDate(a.schedule_date)} at {formatTime(a.schedule_time)} remains confirmed until the doctor accepts; if they don't answer by then, the original time stands.
                    </div>
                  )}

                  {/* Step 3 Branch 2 Doctor: Cancellation Request Review */}
                  {isDoctor && a.status === "cancellation_requested" && (
                    <div className="w-full rounded-xl bg-red-50/70 border border-red-200 p-3.5 text-xs text-red-950 sm:basis-full space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-red-900">Cancellation Requested:</span> Patient requested to cancel this consultation.
                          {a.cancellation_reason && (
                            <p className="text-slate-700 italic text-[0.6875rem] mt-0.5">
                              Reason: "{a.cancellation_reason}"
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={voidSaving}
                            onClick={() => handleDoctorVoidPayment(a.id)}
                            className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {voidSaving ? "Processing…" : "Approve Cancellation"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeclineCancelId(declineCancelId === a.id ? null : a.id)}
                            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Decline Request
                          </button>
                        </div>
                      </div>
                      {declineCancelId === a.id && (
                        <div className="pt-2 border-t border-red-200/60 mt-2">
                          <label className="block text-[0.6875rem] font-medium text-slate-700 mb-1">
                            Decline reason (optional — consultation will stay confirmed):
                          </label>
                          <div className="flex gap-2">
                            <input
                              value={declineCancelReason}
                              onChange={(e) => setDeclineCancelReason(e.target.value)}
                              placeholder="e.g. Outside cancellation window"
                              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none"
                            />
                            <button
                              type="button"
                              disabled={declineCancelSaving}
                              onClick={(e) => handleDoctorDeclineCancellation(e, a.id)}
                              className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                              Decline & Keep Confirmed
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Step 3 Branch 2 Patient: Cancellation Requested Notice */}
                  {!isDoctor && a.status === "cancellation_requested" && (
                    <div className="w-full rounded-xl bg-slate-100 border border-slate-200 p-3 text-xs text-slate-700 sm:basis-full">
                      <span className="font-semibold text-slate-800">Cancellation Requested:</span> Your request has been sent to the doctor. Once approved, you're refunded in full automatically.
                    </div>
                  )}

                  {/* Outcome notice: cancelled, refunded or missed */}
                  {NOT_HELD_STATUSES.includes(a.status) && (
                    <div className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 sm:basis-full">
                      <span className="font-semibold text-slate-700">
                        {a.status === "doctor_no_show"
                          ? "Doctor didn't join:"
                          : a.status === "patient_no_show"
                          ? "Patient didn't join:"
                          : a.status === "canceled_refunded"
                          ? "Cancelled & Refunded:"
                          : "Cancelled:"}
                      </span>{" "}
                      {a.status === "doctor_no_show"
                        ? isDoctor
                          ? "This session wasn't started within the grace period, so the patient was refunded in full."
                          : "Your doctor didn't start this session in time, so you're refunded in full automatically."
                        : a.status === "patient_no_show"
                        ? isDoctor
                          ? "The patient never joined. No refund is due; your payout is released after the review window."
                          : `You didn't join this consultation, so the fee isn't refundable.${
                              a.refund_review_available_until
                                ? ` If you had an emergency or a technical problem, ask for a review before ${formatWhen(a.refund_review_available_until)}.`
                                : ""
                            }`
                        : a.cancelled_by
                        ? `Cancelled by the ${a.cancelled_by === "system" ? "system" : a.cancelled_by}.`
                        : "This appointment was cancelled."}{" "}
                      {refundSentence(a, isDoctor)}
                      {a.cancellation_reason && a.status !== "doctor_no_show" && (
                        <span className="block text-[0.6875rem] text-slate-500 mt-0.5">Reason: {a.cancellation_reason}</span>
                      )}
                    </div>
                  )}

                  {/* Completed session with a review requested */}
                  {a.status === "completed" && a.refund_status && (
                    <div className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 sm:basis-full">
                      {refundSentence(a, isDoctor)}
                    </div>
                  )}

                  {reviewRequestId === a.id && (
                    <form
                      onSubmit={(e) => submitReviewRequest(e, a.id)}
                      className="w-full rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-sm sm:basis-full"
                    >
                      <label className="block text-xs font-medium text-slate-700">
                        {a.status === "patient_no_show" ? "Why couldn't you join?" : "What went wrong with the session?"}
                      </label>
                      <textarea
                        value={reviewReason}
                        onChange={(e) => setReviewReason(e.target.value)}
                        required
                        autoFocus
                        rows={2}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                        placeholder="e.g. Hospital emergency, the call wouldn't connect"
                      />
                      <p className="mt-1 text-[0.6875rem] text-slate-500">
                        Our team reviews your request and decides on a refund. The doctor's payout is on hold until then.
                      </p>
                      {reviewError && <p className="mt-2 text-xs text-red-600">{reviewError}</p>}
                      <div className="mt-3 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setReviewRequestId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={reviewSaving}
                          className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
                        >
                          {reviewSaving ? "Sending…" : "Send for Review"}
                        </button>
                      </div>
                    </form>
                  )}

                  {removingId === a.id && (
                    <form
                      onSubmit={(e) => handleRemoveFromQueue(e, a.id)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm sm:basis-full"
                    >
                      <label htmlFor={`remove-reason-${a.id}`} className="block text-xs font-medium text-slate-700">
                        Reason the patient will see{" "}
                        <span className="text-red-500" title="Required">
                          *<span className="sr-only"> (required)</span>
                        </span>
                      </label>
                      <input
                        id={`remove-reason-${a.id}`}
                        aria-required="true"
                        value={removeReason}
                        onChange={(e) => setRemoveReason(e.target.value.slice(0, 300))}
                        required
                        autoFocus
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                        placeholder="e.g. Needs an in-person visit"
                      />
                      <p className="mt-1 text-[0.6875rem] text-slate-500">The patient is refunded in full automatically.</p>
                      <div className="mt-3.5 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setRemovingId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={removeSaving || !removeReason.trim()}
                          className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                        >
                          {removeSaving ? "Removing…" : "Remove & Refund"}
                        </button>
                      </div>
                    </form>
                  )}

                  {isCancelling && (
                    <form
                      onSubmit={(e) => submitCancel(e, a)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm sm:basis-full"
                    >
                      <label htmlFor={`cancel-reason-${a.id}`} className="block text-xs font-medium text-slate-700">
                        {cancelEmergency ? "What's the emergency?" : "Reason for cancellation"}{" "}
                        <span className="text-red-500" title="Required">
                          *<span className="sr-only"> (required)</span>
                        </span>
                      </label>
                      <input
                        id={`cancel-reason-${a.id}`}
                        aria-required="true"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        required
                        autoFocus
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                        placeholder="e.g. Patient schedule conflict, personal emergency"
                      />
                      <p className="mt-1 text-[0.6875rem] text-slate-500">
                        {!a.is_paid && isDoctor
                          ? "The patient hasn't paid yet, so there's nothing to refund."
                          : isDoctor
                          ? "The patient is refunded in full automatically."
                          : isUnpaidRequest(a)
                          ? "You haven't been charged, and this doesn't count toward your monthly cancellations."
                          : cancelEmergency
                          ? "The cancellation window has closed, so our team reviews emergency cancellations before refunding. Add any details that help (e.g. hospital admission)."
                          : a.is_paid
                          ? "You're cancelling within your cancellation window, so you're refunded in full automatically."
                          : "This booking will be cancelled."}
                      </p>
                      {cancelError && <p className="mt-2 text-xs text-red-600">{cancelError}</p>}
                      <div className="mt-3.5 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={closeCancel}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={cancelSaving}
                          className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                        >
                          {cancelSaving
                            ? "Submitting…"
                            : cancelEmergency
                            ? "Cancel & Request Refund Review"
                            : "Confirm Cancellation"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
              {isToday ? (
                "No further appointments due today."
              ) : view === "upcoming" ? (
                "No upcoming appointments."
              ) : view === "archive" ? (
                "No completed consultations in archive."
              ) : (
                "No cancelled appointments found."
              )}
            </div>
          )}
        </div>

        {!isToday && count > pageSize && (
          <div className="mt-5 flex items-center justify-between text-sm" style={{ color: Colors.textMute }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              <ChevronLeft size={16} />
              Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </main>

      <JoinCallModal
        open={!!roomNotice}
        title={roomNotice?.title}
        message={roomNotice?.message}
        onClose={() => setRoomNotice(null)}
      />

      <RateAppointmentModal
        open={!!ratingAppointment}
        appointmentId={ratingAppointment?.id}
        doctorName={
          ratingAppointment && doctorsById[ratingAppointment.doctor_id]
            ? `Dr. ${doctorsById[ratingAppointment.doctor_id].first_name} ${doctorsById[ratingAppointment.doctor_id].last_name}`.trim()
            : ""
        }
        onClose={() => setRatingAppointment(null)}
        onSubmitted={(review) => {
          updateRows((old) => ({
            ...old,
            items: old.items.map((a) => (a.id === review.appointment_id ? { ...a, has_review: true } : a)),
          }));
          refreshMyData();
          setRatingAppointment(null);
        }}
      />

      <TranscriptModal
        open={!!transcriptAppointment}
        appointment={transcriptAppointment}
        onClose={() => setTranscriptAppointment(null)}
      />

      {payingAppointment && (
        <PaymentModal
          appointment={payingAppointment}
          doctorName={
            doctorsById[payingAppointment.doctor_id]
              ? `Dr. ${doctorsById[payingAppointment.doctor_id].first_name} ${doctorsById[payingAppointment.doctor_id].last_name}`.trim()
              : ""
          }
          cancelWindowHours={cancellationStatus?.window_hours}
          onClose={() => setPayingAppointment(null)}
        />
      )}

      <RescheduleModal
        open={!!rescheduleAppointment}
        appointment={rescheduleAppointment}
        doctorName={
          rescheduleAppointment?.asDoctor
            ? `Patient: ${rescheduleAppointment.patient_first_name} ${rescheduleAppointment.patient_last_name}`.trim()
            : rescheduleAppointment && doctorsById[rescheduleAppointment.doctor_id]
            ? `Dr. ${doctorsById[rescheduleAppointment.doctor_id].first_name} ${doctorsById[rescheduleAppointment.doctor_id].last_name}`.trim()
            : ""
        }
        asDoctor={Boolean(rescheduleAppointment?.asDoctor)}
        onClose={() => setRescheduleAppointment(null)}
        onSuccess={(updated) => {
          handleStatusChange(updated);
          setRescheduleAppointment(null);
        }}
      />
    </div>
  );
}

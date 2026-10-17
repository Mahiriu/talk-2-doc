import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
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
} from "lucide-react";
import { getMeetingWindow } from "../utils/meetingWindow";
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
} from "../api/patientAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { AUTO_REFRESH_MS, userKey } from "../api/queryClient";
import { useAppointmentPresence } from "../hooks/usePresence";
import { resolveMediaUrl } from "../api/axios";
import MeetingTimer from "../components/MeetingTimer";
import JoinCallModal from "../components/JoinCallModal";
import RateAppointmentModal from "../components/RateAppointmentModal";
import TranscriptModal from "../components/TranscriptModal";
import RescheduleModal from "../components/RescheduleModal";
import RefundStatusBadge from "../components/RefundStatusBadge";
import { PresenceDot, PresenceLabel } from "../components/PresenceBadge";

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

const TABS = [
  { key: "upcoming", label: "Upcoming", Icon: Clock },
  { key: "soon", label: "Soon", Icon: CalendarClock },
  { key: "archive", label: "Archive", Icon: Archive },
  { key: "cancelled", label: "Cancelled", Icon: XCircle },
];

function getAppointmentTab(a) {
  if (!a) return "upcoming";
  if (a.status === "completed") {
    return "archive";
  }
  if (a.status === "cancelled" || a.status === "canceled_refunded") {
    return "cancelled";
  }
  if (a.status === "in_progress" || Boolean(a.meeting_started_at) || a.doctor_in_call) {
    return "upcoming";
  }
  if (a.schedule_date) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const oneWeek = new Date(today);
    oneWeek.setDate(today.getDate() + 7);
    oneWeek.setHours(23, 59, 59, 999);

    const apptDate = new Date(`${a.schedule_date}T00:00:00`);
    if (!Number.isNaN(apptDate.getTime())) {
      if (apptDate > oneWeek) {
        return "soon";
      }
      return "upcoming";
    }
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

// Patients can only cancel within this many hours of booking (the backend
// enforces it too, and reports its value as window_hours).
const CANCEL_WINDOW_HOURS = 24;

// When the patient's chance to cancel this appointment ends, or null if the
// booking time is unknown (then the backend has the final say).
function patientCancelDeadline(a, windowHours) {
  const booked = a?.created_at ? new Date(a.created_at) : null;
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

function statusMeta(status, isReschedule, cancellationReason) {
  switch (status) {
    case "pending_confirmation":
      return isReschedule
        ? { label: "Reschedule Pending", bg: "#fef3c7", color: "#b45309" }
        : { label: "Pending Confirmation", bg: Colors.amberBg, color: Colors.amberText };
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

function StatusBadge({ status, isReschedule, cancellationReason }) {
  const { label, bg, color } = statusMeta(status, isReschedule, cancellationReason);
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ background: bg, color }}
    >
      {label}
    </span>
  );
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
  const requestedTab = searchParams.get("tab");
  const [view, setView] = useState(
    TABS.some((t) => t.key === requestedTab) ? requestedTab : "upcoming"
  ); // "upcoming" | "soon" | "archive" | "cancelled"
  const [page, setPage] = useState(1);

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
        ? await getDoctorAppointments({ tab: view, page })
        : await getPatientAppointments({ tab: view, page });
      const items = data.items ?? (Array.isArray(data) ? data : []);
      return { items, count: data.count ?? items.length };
    },
    refetchInterval: AUTO_REFRESH_MS,
  });
  const appointments = listQuery.data?.items ?? NONE;
  const count = listQuery.data?.count ?? 0;
  const loading = listQuery.isPending;
  // A failed background refresh keeps what is already on screen.
  const error = listQuery.data ? "" : listQuery.error?.message || "";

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

  const [roomNotice, setRoomNotice] = useState(null);
  const [ratingAppointment, setRatingAppointment] = useState(null);
  const [transcriptAppointment, setTranscriptAppointment] = useState(null);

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
    if (a.status === "pending_confirmation") {
      return {
        title: "Awaiting Doctor Confirmation",
        message: a.is_reschedule
          ? "Your reschedule request is currently awaiting review by the doctor. The room will be available once accepted."
          : "You cannot access the consultation room until your doctor has accepted the appointment request.",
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
    if (targetTab !== view) {
      updateRows((old) => ({
        items: old.items.filter((a) => a.id !== updated.id),
        count: Math.max(0, old.count - 1),
      }));
    } else {
      updateRows((old) => ({ ...old, items: old.items.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)) }));
    }
    refreshMyData();
  };

  const openCancel = (appointmentId) => {
    setCancelId(appointmentId);
    setCancelReason("");
    setCancelError("");
  };

  const closeCancel = () => {
    setCancelId(null);
    setCancelReason("");
    setCancelError("");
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

  const submitCancel = async (e, appointment) => {
    e.preventDefault();
    setCancelSaving(true);
    setCancelError("");
    try {
      if (!isDoctor && appointment.status === "confirmed") {
        // Step 3 Branch 2: Patient Requests Cancellation -> moves to CANCELLATION_REQUESTED
        const updated = await requestCancellation(appointment.id, { reason: cancelReason.trim() });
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

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div>
          <h1 className="text-lg font-bold sm:text-xl">Appointments</h1>
          <p className="text-sm" style={{ color: Colors.textMute }}>
            {view === "upcoming"
              ? (isDoctor ? "Live and scheduled consultations for this week." : "Live and scheduled appointments for this week.")
              : view === "soon"
              ? (isDoctor ? "Consultations booked beyond the current week." : "Appointments booked beyond the current week.")
              : view === "archive"
              ? "Finished consultations — view past conversations, read-only."
              : "Cancelled and refunded consultations."}
          </p>
        </div>

        {!isDoctor && (view === "upcoming" || view === "soon") && cancellationStatus && (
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
                You have <strong className="font-semibold text-slate-800">{cancellationStatus.remaining} of {cancellationStatus.max}</strong> cancellations left this month. Resets on <span className="font-medium text-slate-700">{formatLongDate(cancellationStatus.refreshes_at)}</span>. An appointment can only be cancelled within {cancellationStatus.window_hours ?? CANCEL_WINDOW_HOURS} hours of booking it.
              </span>
            )}
          </div>
        )}

        {/* data-guide attributes mark what the User Guide tour points at
            (see constants/userGuide.js). */}
        <div data-guide="appointment-tabs" className="mt-4 inline-flex w-full max-w-md rounded-full p-1 sm:w-auto overflow-x-auto" style={{ background: "#eef2f4" }}>
          {TABS.map(({ key, label, Icon }) => (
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

        <div className="mt-5 flex flex-col gap-3">
          {loading ? (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading appointments…</p>
          ) : appointments.length ? (
            appointments.map((a) => {
              const doctor = !isDoctor ? doctorsById[a.doctor_id] : null;
              const displayName = isDoctor
                ? `${a.patient_first_name} ${a.patient_last_name}`.trim()
                : doctor
                ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim()
                : "Doctor";
              const displaySuffix = isDoctor && a.patient_age != null ? `, ${a.patient_age}` : "";
              const avatarSrc = isDoctor
                ? a.patient_profile_picture
                  ? resolveMediaUrl(a.patient_profile_picture)
                  : null
                : doctor?.profile_picture
                ? resolveMediaUrl(doctor.profile_picture)
                : null;
              const canPatientReschedule = !isDoctor && a.status === "confirmed";
              const cancellationBlocked = !isDoctor && !!cancellationStatus?.limit_reached;
              const cancelDeadline = !isDoctor ? patientCancelDeadline(a, cancellationStatus?.window_hours) : null;
              const cancelWindowClosed = !isDoctor && !cancellationBlocked && isPast(cancelDeadline);
              const canCancel = !isDoctor
                ? ["confirmed", "pending_confirmation"].includes(a.status) && !cancellationBlocked && !cancelWindowClosed
                : ["confirmed", "in_progress"].includes(a.status);
              const isCancelling = cancelId === a.id;
              const otherOnline = isOtherPartyOnline(a);
              return (
                <div
                  key={a.id}
                  className="flex flex-col gap-2.5 rounded-2xl bg-white p-3.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4 sm:px-4 sm:py-3"
                  style={{ border: `1px solid ${Colors.cardBorder}` }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={displayName} src={avatarSrc} online={otherOnline} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                          {displayName}
                          {displaySuffix}
                        </p>
                        <PresenceLabel online={otherOnline} />
                      </div>
                      {!isDoctor && doctor?.specialization && (
                        <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                          {doctor.specialization}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                          <Calendar size={14} />
                          {formatShortDate(a.schedule_date)}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                          <Clock size={14} />
                          {formatTime(a.schedule_time)}
                        </span>
                        <span
                          className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{ background: Colors.greenTint, color: Colors.green }}
                        >
                          <Banknote size={13} />
                          {formatFee(a.consultation_fee, a.currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Status and actions as one block: under the name on a phone,
                      and from sm up a compact column on the right (badges
                      over buttons) so the card stays one row tall. If the
                      card is too narrow for both sides it wraps below the
                      name, still right-aligned. */}
                  <div className="flex flex-col gap-2 sm:ml-auto sm:items-end">
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <MeetingTimer
                        scheduleDate={a.schedule_date}
                        scheduleTime={a.schedule_time}
                        durationMinutes={a.duration_minutes}
                        status={a.status}
                        meetingStartedAt={a.meeting_started_at}
                        compact
                      />
                      <StatusBadge
                        status={a.status}
                        isReschedule={a.is_reschedule}
                        cancellationReason={a.cancellation_reason}
                      />
                      {(a.status === "cancelled" || a.status === "canceled_refunded") && (a.is_paid || a.refund_status || a.status === "canceled_refunded") && (
                        <RefundStatusBadge
                          status={
                            a.refund_status
                              ? a.refund_status
                              : a.status === "canceled_refunded"
                              ? "approved"
                              : a.is_paid
                              ? "pending"
                              : null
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
                          {a.room_available ? (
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
                          {!isDoctor && ["confirmed", "pending_confirmation"].includes(a.status) && cancellationBlocked && (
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
                          {!isDoctor && ["confirmed", "pending_confirmation"].includes(a.status) && cancelWindowClosed && (
                            <button
                              type="button"
                              disabled
                              title={`Appointments can only be cancelled within ${cancellationStatus?.window_hours ?? CANCEL_WINDOW_HOURS} hours of booking. The window for this one closed on ${formatDateTime(cancelDeadline)}.`}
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
                      <div>
                        <span className="font-semibold text-amber-950">New Booking Request:</span> Patient has booked and paid for this consultation. Please confirm or decline.
                        <p className="text-amber-700 text-[0.6875rem] mt-0.5">Unreviewed requests automatically expire after 24 hours (refund pending admin review).</p>
                      </div>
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
                      <p className="text-[0.6875rem] text-red-700 mt-1">Declining creates a refund request for admin review.</p>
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
                      <span className="font-semibold text-amber-950">Awaiting Doctor Confirmation:</span> Your payment has been securely processed. Your doctor will review and confirm this booking. If not confirmed within 24 hours, the request will expire and a refund request will be submitted for admin review.
                    </div>
                  )}

                  {/* Step 3 Branch 1 Doctor: Reschedule Request Review */}
                  {isDoctor && a.status === "pending_confirmation" && a.is_reschedule && (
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
                  {!isDoctor && a.status === "pending_confirmation" && a.is_reschedule && (
                    <div className="w-full rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 sm:basis-full">
                      <span className="font-semibold text-amber-950">Reschedule Pending Doctor Review:</span> You requested to move this consultation to{" "}
                      <strong>{formatShortDate(a.reschedule_date)} at {formatTime(a.reschedule_time)}</strong>.
                      Your original booking on {formatShortDate(a.schedule_date)} at {formatTime(a.schedule_time)} remains confirmed until the doctor accepts.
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
                      <span className="font-semibold text-slate-800">Cancellation Requested:</span> Your request has been sent to the doctor. Once approved, a refund request will be submitted for admin review.
                    </div>
                  )}

                  {/* Status: Cancelled or Canceled & Refunded Notice */}
                  {(a.status === "cancelled" || a.status === "canceled_refunded") && (
                    <div className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 sm:basis-full">
                      <span className="font-semibold text-slate-700">
                        {a.status === "canceled_refunded" ? "Cancelled & Refunded:" : "Cancelled:"}
                      </span>{" "}
                      {a.status === "canceled_refunded"
                        ? "This appointment was cancelled and a full refund was released back to the payment account."
                        : a.refund_status === "pending"
                        ? "This appointment was cancelled. Refund request is currently pending admin approval."
                        : a.refund_status === "rejected"
                        ? "This appointment was cancelled. Refund request was declined by admin."
                        : "This appointment was cancelled."}
                      {a.cancellation_reason && (
                        <span className="block text-[0.6875rem] text-slate-500 mt-0.5">Reason: {a.cancellation_reason}</span>
                      )}
                    </div>
                  )}

                  {isCancelling && (
                    <form
                      onSubmit={(e) => submitCancel(e, a)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm sm:basis-full"
                    >
                      <label className="block text-xs font-medium text-slate-700">
                        Reason for cancellation {!isDoctor && a.status === "confirmed" ? "request" : ""}
                      </label>
                      <input
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        required
                        autoFocus
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                        placeholder="e.g. Patient schedule conflict, personal emergency"
                      />
                      {!isDoctor && a.status === "confirmed" && (
                        <p className="mt-1 text-[0.6875rem] text-slate-500">
                          Submitting this request will send it to the doctor to approve cancellation and submit a refund request for admin review.
                        </p>
                      )}
                      {!isDoctor && a.is_paid && a.status !== "confirmed" && (
                        <p className="mt-1.5 text-xs text-slate-500">
                          Cancelling this paid appointment will submit a refund request for admin approval.
                        </p>
                      )}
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
                            : !isDoctor && a.status === "confirmed"
                            ? "Request Cancellation & Refund"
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
              {view === "upcoming" ? (
                "No upcoming appointments scheduled for this week."
              ) : view === "soon" ? (
                "No appointments booked beyond this week."
              ) : view === "archive" ? (
                "No completed consultations in archive."
              ) : (
                "No cancelled appointments found."
              )}
            </div>
          )}
        </div>

        {count > pageSize && (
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

      <RescheduleModal
        open={!!rescheduleAppointment}
        appointment={rescheduleAppointment}
        doctorName={
          rescheduleAppointment && doctorsById[rescheduleAppointment.doctor_id]
            ? `Dr. ${doctorsById[rescheduleAppointment.doctor_id].first_name} ${doctorsById[rescheduleAppointment.doctor_id].last_name}`.trim()
            : ""
        }
        onClose={() => setRescheduleAppointment(null)}
        onSuccess={(updated) => {
          handleStatusChange(updated);
          setRescheduleAppointment(null);
        }}
      />
    </div>
  );
}

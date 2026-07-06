import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { X, Mail, Phone, Calendar, Clock, FileText, Loader2, DoorOpen } from "lucide-react";
import { getAppointmentDetail, updateAppointmentStatus } from "../api/doctorAppointmentHandler";
import { resolveMediaUrl } from "../api/axios";

const Colors = {
  green: "#16a34a",
  greenTint: "#dcfce7",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  teal: "#14b8a6",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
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
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function formatTime(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(Number(h), Number(m ?? 0), 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function statusMeta(status) {
  switch (status) {
    case "in_progress":
      return { label: "Started", bg: Colors.blueTint, color: Colors.blue };
    case "completed":
      return { label: "Completed", bg: Colors.greenTint, color: Colors.green };
    case "cancelled":
      return { label: "Cancelled", bg: "#fef2f2", color: Colors.danger };
    default: // pending, confirmed
      return { label: "Pending", bg: Colors.amberBg, color: Colors.amberText };
  }
}

function StatusPill({ status }) {
  const { label, bg, color } = statusMeta(status);
  return (
    <span
      className="inline-flex w-fit items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ background: bg, color }}
    >
      {label}
    </span>
  );
}

export default function AppointmentDetailModal({ appointmentId, onClose, onStatusChange }) {
  const [appointment, setAppointment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [savingCancel, setSavingCancel] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getAppointmentDetail(appointmentId);
      setAppointment(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  // Re-fetch whenever a different appointment is opened, so no state from a
  // previously viewed patient can leak into this render.
  useEffect(() => {
    setAppointment(null);
    setCancelling(false);
    setCancelReason("");
    setCancelError("");
    load();
  }, [load]);

  const submitCancel = async (e) => {
    e.preventDefault();
    setSavingCancel(true);
    setCancelError("");
    try {
      const updated = await updateAppointmentStatus(appointmentId, { status: "cancelled", reason: cancelReason });
      setAppointment(updated);
      setCancelling(false);
      onStatusChange?.(updated);
    } catch (err) {
      setCancelError(err.message);
    } finally {
      setSavingCancel(false);
    }
  };

  const fullName = appointment ? `${appointment.patient_first_name} ${appointment.patient_last_name}`.trim() : "";
  const canCancel = appointment && ["pending", "confirmed", "in_progress"].includes(appointment.status);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b px-5 py-4" style={{ borderColor: Colors.cardBorder }}>
          <div>
            <h2 className="text-lg font-bold" style={{ color: Colors.textDark }}>Appointment Details</h2>
            <p className="text-xs" style={{ color: Colors.textMute }}>Complete Information for this appointment</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-700">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: Colors.textMute }}>
              <Loader2 size={18} className="animate-spin" />
              Loading appointment…
            </div>
          ) : error && !appointment ? (
            <p className="py-16 text-center text-sm" style={{ color: Colors.danger }}>{error}</p>
          ) : appointment ? (
            <>
              {error && (
                <div
                  className="mb-4 rounded-xl px-3 py-2 text-xs"
                  style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}
                >
                  {error}
                </div>
              )}

              {/* Patient */}
              <div className="rounded-2xl p-3" style={{ border: `1px solid ${Colors.cardBorder}`, background: "#fafafa" }}>
                <div className="flex items-center gap-3">
                  {appointment.patient_profile_picture ? (
                    <img
                      src={resolveMediaUrl(appointment.patient_profile_picture)}
                      alt={fullName}
                      className="h-14 w-14 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      className="flex h-14 w-14 items-center justify-center rounded-full text-base font-semibold"
                      style={{ background: avatarColor(fullName || "?"), color: "#374151" }}
                    >
                      {nicknNames(fullName || "?")}
                    </span>
                  )}
                  <div>
                    <p className="font-semibold" style={{ color: Colors.textDark }}>{fullName}</p>
                    <p className="text-xs" style={{ color: Colors.textMute }}>
                      Age: {appointment.patient_age ?? "—"}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-col gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                  <span className="flex items-center gap-1.5">
                    <Mail size={13} />
                    {appointment.patient_email || "—"}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Phone size={13} />
                    {appointment.patient_phone || "—"}
                  </span>
                </div>
              </div>

              {/* Appointment Information */}
              <h3 className="mt-5 text-sm font-bold" style={{ color: Colors.textDark }}>Appointment Information</h3>
              <div className="mt-3 grid grid-cols-2 gap-4">
                <div>
                  <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                    <Calendar size={13} />
                    Date
                  </span>
                  <p className="mt-1 text-sm font-semibold" style={{ color: Colors.textDark }}>
                    {formatLongDate(appointment.schedule_date)}
                  </p>
                </div>
                <div>
                  <span className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textMute }}>
                    <Clock size={13} />
                    Time
                  </span>
                  <p className="mt-1 text-sm font-semibold" style={{ color: Colors.textDark }}>
                    {formatTime(appointment.schedule_time)}
                  </p>
                </div>
                <div>
                  <span className="text-xs" style={{ color: Colors.textMute }}>Reason for Consultation</span>
                  <p className="mt-1 text-sm font-semibold" style={{ color: Colors.textDark }}>
                    {appointment.consultation_type || "—"}
                  </p>
                </div>
                <div>
                  <span className="text-xs" style={{ color: Colors.textMute }}>Status</span>
                  <div className="mt-1">
                    <StatusPill status={appointment.status} />
                  </div>
                </div>
              </div>

              {/* Clinical Notes */}
              <div className="mt-5">
                <span className="flex items-center gap-1.5 text-sm font-bold" style={{ color: Colors.textDark }}>
                  <FileText size={14} />
                  Clinical Notes
                </span>
                <div
                  className="mt-2 rounded-xl p-3 text-sm"
                  style={{ border: `1px solid ${Colors.cardBorder}`, background: "#fafafa", color: Colors.textDark }}
                >
                  {appointment.clinical_notes || "No clinical notes recorded for this appointment yet."}
                </div>
              </div>

              {/* Last consultation */}
              <div className="mt-4">
                <p className="text-xs" style={{ color: Colors.textMute }}>Last Consultation</p>
                <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
                  {appointment.last_consultation ? formatShortDate(appointment.last_consultation) : "No prior visits"}
                </p>
              </div>

              {/* Cancel reason form */}
              {cancelling && (
                <form
                  onSubmit={submitCancel}
                  className="mt-4 rounded-xl p-3 text-sm"
                  style={{ border: `1px solid #fecaca`, background: "#fef2f2" }}
                >
                  <label className="block text-xs font-medium" style={{ color: Colors.danger }}>
                    Reason for cancellation
                  </label>
                  <input
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-red-200 px-2.5 py-1.5 text-sm"
                    placeholder="e.g. Patient requested reschedule"
                  />
                  {cancelError && <p className="mt-2 text-xs" style={{ color: Colors.danger }}>{cancelError}</p>}
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCancelling(false)}
                      className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={savingCancel}
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                      style={{ background: Colors.danger }}
                    >
                      {savingCancel ? "Cancelling…" : "Confirm Cancellation"}
                    </button>
                  </div>
                </form>
              )}

              {/* Actions */}
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  className="flex-1 rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40"
                  style={{ borderColor: "#d1d5db", color: Colors.textDark }}
                >
                  Reschedule
                </button>
                <button
                  type="button"
                  onClick={() => setCancelling(true)}
                  disabled={!canCancel}
                  className="flex-1 rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40"
                  style={{ borderColor: "#fecaca", color: Colors.danger }}
                >
                  Cancel Appointment
                </button>
                {appointment.room_available ? (
                  <Link
                    to={`/room/${appointmentId}`}
                    state={{ appointment }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white"
                    style={{ background: Colors.teal }}
                  >
                    <DoorOpen size={15} />
                    Go to Room
                  </Link>
                ) : (
                  <span
                    className="flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold"
                    style={{ background: "#f3f4f6", color: "#9ca3af" }}
                  >
                    <DoorOpen size={15} />
                    Go to Room
                  </span>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

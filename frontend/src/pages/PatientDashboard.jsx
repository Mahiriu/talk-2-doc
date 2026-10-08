import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Calendar, DoorOpen, MapPin } from "lucide-react";

import { getPatientAppointments } from "../api/patientAppointmentHandler";
import { getDoctorById, searchDoctors } from "../api/doctorAppointmentHandler";
import { getCurrentUser, getMyDeletionRequest } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useOnlineDoctors } from "../hooks/usePresence";
import Navbar from "../components/Navbar";
import JoinCallModal from "../components/JoinCallModal";
import DeletionBlockedModal from "../components/DeletionBlockedModal";
import { PresenceDot, PresenceLabel } from "../components/PresenceBadge";

// `meet_available` (from AppointmentOutSchema) is the backend's precise
// "can this call be joined right now" signal — false once the appointment is
// completed or cancelled, so it's what gates the button rather than
// re-deriving status/time logic here.
function explainMeetUnavailable(a) {
  if (a.status === "cancelled" || a.status === "canceled_refunded") {
    return {
      title: "Appointment cancelled",
      message: "This appointment was cancelled, so the call is no longer available.",
    };
  }
  if (a.status === "pending_confirmation") {
    return {
      title: "Awaiting Doctor Confirmation",
      message: a.is_reschedule
        ? "Your reschedule request is currently awaiting doctor review. The room will be available once accepted."
        : "You cannot access the room until your doctor has accepted the appointment request.",
    };
  }
  if (a.status === "cancellation_requested") {
    return {
      title: "Cancellation requested",
      message: "Cancellation request is being reviewed by the clinic.",
    };
  }
  if (a.status === "completed") {
    return {
      title: "Session has ended",
      message: "This consultation has already ended. You can no longer join this call.",
    };
  }
  return {
    title: "Call not available yet",
    message: "You can join a few minutes before the scheduled time.",
  };
}

// The API returns schedule_date + schedule_time as separate fields (no
// combined timestamp), so this combines them into a real Date to sort/split by.
// Accounts for reschedule_date and reschedule_time when an appointment has been rescheduled.
function appointmentDateTime(a) {
  if (!a) return null;
  const dateStr = a.is_reschedule && a.reschedule_date ? a.reschedule_date : a.schedule_date;
  const timeStr = a.is_reschedule && a.reschedule_time ? a.reschedule_time : (a.schedule_time || "00:00:00");
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T${timeStr}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const Colors = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  teal: "#14b8a6",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueSoft: "#dbeafe",
  panel: "#f8fafc",
  danger: "#dc2626",
};

// Preview count for the dashboard's compact "Other Doctors" panel — the full
// list lives on PatientOverview, this is just a taste of who else is available.
const OTHER_DOCTORS_LIMIT = 3;

function mapOtherDoctor(doctor) {
  return {
    id: doctor.id,
    name: `Dr. ${doctor.first_name} ${doctor.last_name}`.trim(),
    credentials: doctor.credentials || "MD",
    field: doctor.specialization || "General Medicine",
    location: doctor.practice_location || "Location not set",
    photoUrl: doctor.profile_picture ? resolveMediaUrl(doctor.profile_picture) : "",
    isOnline: Boolean(doctor.is_online),
  };
}

function nicknames(name) {
  if (!name) return "";
  const parts = name
    .split(" ")
    .filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

function avatarColors(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

// `online` is the doctor's activity status, shown as a dot on the avatar.
function Avatar({ name, photoUrl, online, size = "h-10 w-10" }) {
  return (
    <span className={`relative ${size} shrink-0`}>
      {photoUrl ? (
        <img
          src={photoUrl}
          alt={name}
          className={`${size} rounded-full object-cover`}
        />
      ) : (
        <span
          className={`flex ${size} items-center justify-center rounded-full text-xs font-semibold`}
          style={{ background: avatarColors(name), color: "#374151" }}
        >
          {nicknames(name)}
        </span>
      )}
      <PresenceDot online={online} size="h-3 w-3" />
    </span>
  );
}

function CardView({ a, doctor, online, onBlockedJoin }) {
  const date = appointmentDateTime(a);
  const name = doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim() : "Doctor";
  const photoUrl = doctor?.profile_picture
    ? resolveMediaUrl(doctor.profile_picture)
    : a.doctor_profile_picture
    ? resolveMediaUrl(a.doctor_profile_picture)
    : "";
  return (
    <div
      className="rounded-xl p-3 transition hover:shadow-sm"
      style={{ background: Colors.panel, border: `1px solid ${Colors.cardBorder}` }}
    >
      <div className="flex items-start gap-3">
        <Avatar name={name} photoUrl={photoUrl} online={online} size="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
              {name}
            </p>
            <span className="shrink-0 text-xs font-medium" style={{ color: Colors.textMute }}>
              {date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}
            </span>
          </div>
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-xs" style={{ color: Colors.textMute }}>
              {doctor?.specialization || "General Medicine"}
            </p>
            <span className="shrink-0 text-xs" style={{ color: Colors.textMute }}>
              {date ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                {a.consultation_type}
              </p>
              <PresenceLabel online={online} />
            </div>
            {a.status === "pending_confirmation" && (
              <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 border border-amber-200">
                {a.is_reschedule ? "Reschedule Pending" : "Pending Confirmation"}
              </span>
            )}
            {a.status === "cancellation_requested" && (
              <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 border border-red-200">
                Cancellation Pending
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="mt-2 flex justify-end">
        {a.meet_available ? (
          <Link
            to={`/room/${a.id}`}
            state={{ appointment: a }}
            className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
            style={{ background: Colors.blue }}
          >
            <DoorOpen size={13} />
            Go to Room
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => onBlockedJoin(a)}
            className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition"
            style={{ background: "#f3f4f6", color: "#9ca3af", cursor: "not-allowed" }}
          >
            <DoorOpen size={13} />
            Go to Room
          </button>
        )}
      </div>
    </div>
  );
}

function AppointmentPanelView({ tab, setTab, viewing, loading, error, doctorsById, isDoctorOnline, onBlockedJoin }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm sm:p-5" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <h2 className="text-center text-sm font-semibold" style={{ color: Colors.textDark }}>
        Appointments Viewing
      </h2>
      <div className="mt-4 flex border-b" style={{ borderColor: Colors.cardBorder }}>
        {[
          { key: "upcoming", label: "Upcoming" },
          { key: "recent", label: "Recent" },
        ].map((t) => {
          const itsActive = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className="flex-1 pb-2 text-sm font-medium transition"
              style={{
                color: itsActive ? Colors.teal : Colors.textMute,
                borderBottom: `2px solid ${itsActive ? Colors.teal : "transparent"}`,
                marginBottom: "-1px",
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="py-6 text-center text-xs" style={{ color: Colors.textMute }}>
            Loading appointments…
          </p>
        ) : error ? (
          <p className="py-6 text-center text-xs" style={{ color: Colors.danger }}>
            {error}
          </p>
        ) : viewing.length ? (
          viewing.map((a) => (
            <CardView
              key={a.id}
              a={a}
              doctor={doctorsById[a.doctor_id]}
              online={isDoctorOnline(a.doctor_id, doctorsById[a.doctor_id]?.is_online ?? a.doctor_is_online)}
              onBlockedJoin={onBlockedJoin}
            />
          ))
        ) : (
          <p className="py-6 text-center text-xs" style={{ color: Colors.textMute }}>
            No appointments to show.
          </p>
        )}
      </div>
    </div>
  );
}

export default function PatientDashboard() {
  useRoleGuard(["patient"]);
  const navigate = useNavigate();
  const [tab, setTab] = useState("upcoming");

  const user = getCurrentUser();
  const firstName = user?.first_name?.trim() || "Patient";

  // Fetched appointment state (replaces sample_Upcoming / sample_Recent)
  const [upcoming, setUpcoming] = useState([]);
  const [recent, setRecent] = useState([]);
  const [doctorsById, setDoctorsById] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [callNotice, setCallNotice] = useState(null);

  const [otherDoctors, setOtherDoctors] = useState([]);
  const [otherDoctorsLoading, setOtherDoctorsLoading] = useState(true);
  const [deletionRequest, setDeletionRequest] = useState(null);
  const [showDeletionBlockedModal, setShowDeletionBlockedModal] = useState(false);

  useEffect(() => {
    getMyDeletionRequest()
      .then(setDeletionRequest)
      .catch(() => {});
  }, []);

  const handleBookDoctor = (d) => {
    if (deletionRequest && (deletionRequest.status === "pending" || deletionRequest.status === "approved")) {
      setShowDeletionBlockedModal(true);
      return;
    }
    navigate("/patient-booking", {
      state: {
        doctor: {
          id: d.id,
          name: d.name,
          credentials: d.credentials,
          specialty: d.field,
        },
      },
    });
  };

  const handleBlockedJoin = (a) => setCallNotice(explainMeetUnavailable(a));

  useEffect(() => {
    let active = true; // guard against setting state after unmount

    const load = async () => {
      try {
        const data = await getPatientAppointments();
        if (!active) return;

        // Cancelled/completed appointments are no longer actionable, so they
        // always land in "Recent" (history) regardless of their scheduled
        // date — "Upcoming" is reserved for calls the patient can still join.
        const now = new Date();
        const isEnded = (a) => a.status === "cancelled" || a.status === "canceled_refunded" || a.status === "completed";
        setUpcoming(data.filter((a) => !isEnded(a) && appointmentDateTime(a) >= now));
        setRecent(data.filter((a) => isEnded(a) || appointmentDateTime(a) < now));

        const doctorIds = [...new Set(data.map((a) => a.doctor_id))];
        const doctors = await Promise.all(doctorIds.map((id) => getDoctorById(id).catch(() => null)));
        if (!active) return;
        const map = {};
        doctorIds.forEach((id, i) => {
          if (doctors[i]) map[id] = doctors[i];
        });
        setDoctorsById(map);

        // "Other Doctors" = real registered doctors, shown regardless of
        // booking history so a doctor never disappears from the list just
        // because the patient has booked them before.
        try {
          const results = await searchDoctors({});
          if (!active) return;
          setOtherDoctors(
            (results.items ?? []).slice(0, OTHER_DOCTORS_LIMIT).map(mapOtherDoctor)
          );
        } finally {
          if (active) setOtherDoctorsLoading(false);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const viewing = tab === "upcoming" ? upcoming : recent;

  // Activity status. Every doctor arrives with it as of page load; the poll
  // keeps the dots current while the dashboard stays open. Until its first
  // result lands, fall back to what came with the doctor.
  const onlineIds = useOnlineDoctors([...Object.keys(doctorsById).map(Number), ...otherDoctors.map((d) => d.id)]);
  const isDoctorOnline = (doctorId, fallback) => (onlineIds ? onlineIds.has(doctorId) : Boolean(fallback));

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-white to-teal-100/40" style={{ color: Colors.textDark }}>
      <Navbar active="dashboard" />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold leading-tight sm:text-3xl">
              <span style={{ color: Colors.green }}>Welcome back</span>, {firstName}
            </h1>
          </div>
          <button
            onClick={() => navigate("/patient-overview")}
            className="inline-flex items-center justify-center gap-2 self-start rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 active:scale-95"
            style={{ background: Colors.teal }}
          >
            <Calendar size={16} />
            Book Appointment
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">

            <div className="lg:hidden">
              <AppointmentPanelView tab={tab} setTab={setTab} viewing={viewing} loading={loading} error={error} doctorsById={doctorsById} isDoctorOnline={isDoctorOnline} onBlockedJoin={handleBlockedJoin} />
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-sm sm:p-6" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: Colors.cardBorder }}>
                <h2 className="text-base font-semibold sm:text-lg" style={{ color: Colors.textDark }}>
                  Other Doctors
                </h2>
                <button
                  onClick={() => navigate("/patient-overview")}
                  className="text-sm font-medium hover:underline"
                  style={{ color: Colors.textMute }}
                >
                  See all
                </button>
              </div>

              <div className="divide-y" style={{ borderColor: Colors.cardBorder }}>
                {otherDoctorsLoading ? (
                  <p className="py-6 text-center text-xs" style={{ color: Colors.textMute }}>
                    Loading doctors…
                  </p>
                ) : otherDoctors.length ? (
                  otherDoctors.map((d) => (
                    <div
                      key={d.id}
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={d.name} photoUrl={d.photoUrl} online={isDoctorOnline(d.id, d.isOnline)} />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                              {d.name}
                            </p>
                            <PresenceLabel online={isDoctorOnline(d.id, d.isOnline)} />
                          </div>
                          <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                            {d.field}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-xs" style={{ color: Colors.textMute }}>
                            <MapPin size={12} className="shrink-0" />
                            {d.location}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 sm:shrink-0">
                        <button
                          onClick={() =>
                            navigate("/doctor-info", {
                              state: {
                                doctor: {
                                  id: d.id,
                                  name: d.name,
                                  credentials: d.credentials,
                                  specialty: d.field,
                                },
                              },
                            })
                          }
                          className="flex-1 rounded-lg px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-300 sm:flex-none bg-slate-200"
                        >
                          View Info
                        </button>
                        <button
                          onClick={() => handleBookDoctor(d)}
                          className="flex-1 rounded-lg px-4 py-2 text-xs font-medium text-white transition active:scale-95 sm:flex-none"
                          style={{ background: Colors.blue }}
                        >
                          Book Now
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="py-6 text-center text-xs" style={{ color: Colors.textMute }}>
                    No other doctors to show right now.
                  </p>
                )}
              </div>
            </div>
          </div>

          <aside className="hidden lg:col-span-1 lg:block">
            <AppointmentPanelView tab={tab} setTab={setTab} viewing={viewing} loading={loading} error={error} doctorsById={doctorsById} isDoctorOnline={isDoctorOnline} onBlockedJoin={handleBlockedJoin} />
          </aside>
        </div>
      </main>

      <JoinCallModal
        open={!!callNotice}
        title={callNotice?.title}
        message={callNotice?.message}
        onClose={() => setCallNotice(null)}
      />

      <DeletionBlockedModal
        open={showDeletionBlockedModal}
        onClose={() => setShowDeletionBlockedModal(false)}
        scheduledDate={deletionRequest?.scheduled_deletion_date}
      />
    </div>
  );
}
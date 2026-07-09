import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Calendar, Video, MapPin } from "lucide-react";

import { getPatientAppointments } from "../api/patientAppointmentHandler";
import { getDoctorById } from "../api/doctorAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { EXAMPLE_DOCTOR_ID } from "./PatientOverview";
import Navbar from "../components/Navbar";

// The API returns schedule_date + schedule_time as separate fields (no
// combined timestamp), so this combines them into a real Date to sort/split by.
function appointmentDateTime(a) {
  if (!a?.schedule_date) return null;
  const d = new Date(`${a.schedule_date}T${a.schedule_time || "00:00:00"}`);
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

const sample_otherDoctors = [
  { id: 1, name: "Doc mcstuffin E Gininaw", field: "General Medicine", location: "Mabalacat City, Pampanga (Region III)" },
  { id: 2, name: "Doc mcstuffin E Gininaw", field: "General Medicine", location: "San Fernado City, Pampanga (Region III)" },
  { id: 3, name: "MT. DL Aubrey Dianne Asikaso", field: "General Medicine", location: "Angeles City, Pampanga (Region III)" },
];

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

function Avatar({ name, size = "h-10 w-10" }) {
  return (
    <span
      className={`flex ${size} shrink-0 items-center justify-center rounded-full text-xs font-semibold`}
      style={{ background: avatarColors(name), color: "#374151" }}
    >
      {nicknames(name)}
    </span>
  );
}

function CardView({ a, doctor }) {
  const date = appointmentDateTime(a);
  const name = doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim() : "Doctor";
  return (
    <div
      className="rounded-xl p-3 transition hover:shadow-sm"
      style={{ background: Colors.panel, border: `1px solid ${Colors.cardBorder}` }}
    >
      <div className="flex items-start gap-3">
        <Avatar name={name} size="h-9 w-9" />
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
          <p className="mt-1 truncate text-xs" style={{ color: Colors.textMute }}>
            {a.consultation_type}
          </p>
        </div>
      </div>
      <div className="mt-2 flex justify-end">
        <Link
          to={`/room/${a.id}`}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95"
          style={{ background: Colors.blue }}
        >
          <Video size={13} />
          Join Call
        </Link>
      </div>
    </div>
  );
}

function AppointmentPanelView({ tab, setTab, viewing, loading, error, doctorsById }) {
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
          viewing.map((a) => <CardView key={a.id} a={a} doctor={doctorsById[a.doctor_id]} />)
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
  const navigate = useNavigate();
  const [tab, setTab] = useState("upcoming");

  const user = getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";

  // Fetched appointment state (replaces sample_Upcoming / sample_Recent)
  const [upcoming, setUpcoming] = useState([]);
  const [recent, setRecent] = useState([]);
  const [doctorsById, setDoctorsById] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true; // guard against setting state after unmount

    const load = async () => {
      try {
        const data = await getPatientAppointments();
        if (!active) return;

        const now = new Date();
        const visible = data.filter((a) => a.status !== "cancelled");
        setUpcoming(visible.filter((a) => appointmentDateTime(a) >= now));
        setRecent(visible.filter((a) => appointmentDateTime(a) < now));

        const doctorIds = [...new Set(data.map((a) => a.doctor_id))];
        const doctors = await Promise.all(doctorIds.map((id) => getDoctorById(id).catch(() => null)));
        if (!active) return;
        const map = {};
        doctorIds.forEach((id, i) => {
          if (doctors[i]) map[id] = doctors[i];
        });
        setDoctorsById(map);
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

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-white to-teal-100/40" style={{ color: Colors.textDark }}>
      <Navbar active="dashboard" />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold leading-tight sm:text-3xl">
              <span style={{ color: Colors.green }}>Welcome back</span>,
            </h1>
            <p className="text-2xl font-bold sm:text-3xl" style={{ color: Colors.textDark }}>
              {displayName}
            </p>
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
              <AppointmentPanelView tab={tab} setTab={setTab} viewing={viewing} loading={loading} error={error} doctorsById={doctorsById} />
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
                {sample_otherDoctors.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={d.name} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                          {d.name}
                        </p>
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
                            // These sample doctors aren't real backend records, so route
                            // them through the same demo sentinel id PatientOverview uses.
                            state: {
                              doctor: {
                                id: EXAMPLE_DOCTOR_ID,
                                name: d.name,
                                credentials: "MD",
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
                        onClick={() =>
                          navigate("/patient-booking", {
                            // These sample doctors aren't real backend records, so route
                            // them through the same demo sentinel id PatientOverview uses.
                            state: {
                              doctor: {
                                id: EXAMPLE_DOCTOR_ID,
                                name: d.name,
                                credentials: "MD",
                                specialty: d.field,
                              },
                            },
                          })
                        }
                        className="flex-1 rounded-lg px-4 py-2 text-xs font-medium text-white transition active:scale-95 sm:flex-none"
                        style={{ background: Colors.blue }}
                      >
                        Book Now
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <aside className="hidden lg:col-span-1 lg:block">
            <AppointmentPanelView tab={tab} setTab={setTab} viewing={viewing} loading={loading} error={error} doctorsById={doctorsById} />
          </aside>
        </div>
      </main>
    </div>
  );
}
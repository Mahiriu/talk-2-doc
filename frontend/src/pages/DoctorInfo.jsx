import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Calendar,
  MapPin,
  Lightbulb,
  GraduationCap,
  ClipboardList,
  Loader2,
  LayoutDashboard,
  User,
  MessageCircleMore,
  Bell,
} from "lucide-react";

import Logo from "../assets/logo.png";
import Footer from "../components/Footer";
import { getDoctorById, getDoctorAvailability, getDoctorRates } from "../api/doctorAppointmentHandler";
import { isAuthenticated, getCurrentUser } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { EXAMPLE_DOCTOR_ID } from "./PatientOverview";

const Colors = {
  headerBg: "#d9ebef",
  bodyTint: "#d8eceb",
  green: "#2bb673",
  greenDeep: "#199e62",
  blue: "#658fea",
  blueHover: "#5179de",
  doctorBorder: "#9fb6ee",
  footer: "#006a5d",
  ink: "#1f2937",
  muted: "#6b7280",
  faint: "#9ca3af",
};

const FALLBACK_PHOTO =
  "https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=400&q=80";

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const formatPeso = (amount) => `₱${Number(amount || 0).toLocaleString()}`;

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

// Mock availability/rates/profile for the example doctor on the overview
// page, so this page can be demoed without a real doctor in the backend.
const EXAMPLE_AVAILABILITY = [
  { day_of_week: "monday", start_time: "09:00:00", end_time: "12:00:00", is_active: true },
  { day_of_week: "wednesday", start_time: "13:00:00", end_time: "17:00:00", is_active: true },
  { day_of_week: "friday", start_time: "09:00:00", end_time: "12:00:00", is_active: true },
];
const EXAMPLE_RATES = [
  { id: "example-rate", rate_amount: 500, duration_minutes: 30 },
];
const EXAMPLE_DETAIL = {
  credentials: "MD, FPCP",
  bio: "Dr. Santos focuses on adult primary care, with a special interest in chronic disease management and preventive health.",
  education: "University of the Philippines College of Medicine",
  practice_location: "Quezon City, Metro Manila",
};

function CardsHeading({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-2 mb-5">
      <Icon size={20} style={{ color: Colors.green }} strokeWidth={2.2} />
      <h2 className="text-lg sm:text-xl font-semibold text-black">{children}</h2>
    </div>
  );
}

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function patientNicknames(name) {
  const parts = name.split(" ").filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function patientAvatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function PatientAvatar({ name }) {
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
      style={{ background: patientAvatarColor(name || "Patient"), color: "#374151" }}
    >
      {patientNicknames(name || "Patient")}
    </span>
  );
}

export default function DoctorInfo() {
  const [openMenu, setOpenMenu] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const passedDoctor = location.state?.doctor;
  const doctorId = passedDoctor?.id;

  const loggedIn = isAuthenticated();
  const currentUser = getCurrentUser();
  const displayName = currentUser ? `${currentUser.first_name} ${currentUser.last_name}`.trim() : "Patient";

  const [doctorDetail, setDoctorDetail] = useState(null);
  const [availability, setAvailability] = useState([]);
  const [rates, setRates] = useState([]);
  const [loading, setLoading] = useState(Boolean(doctorId));
  const [loadError, setLoadError] = useState("");

  const today = new Date();
  const viewYear = today.getFullYear();
  const viewMonth = today.getMonth();
  const rows = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const scrollTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  useEffect(() => {
    if (!doctorId) {
      setLoading(false);
      return;
    }
    if (doctorId === EXAMPLE_DOCTOR_ID) {
      setDoctorDetail(EXAMPLE_DETAIL);
      setAvailability(EXAMPLE_AVAILABILITY);
      setRates(EXAMPLE_RATES);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError("");

    Promise.all([
      getDoctorById(doctorId).catch(() => null),
      getDoctorAvailability(doctorId),
      getDoctorRates(doctorId),
    ])
      .then(([detail, avail, rts]) => {
        if (!active) return;
        setDoctorDetail(detail);
        setAvailability(avail ?? []);
        setRates(rts ?? []);
      })
      .catch((err) => {
        if (active) setLoadError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doctorId]);

  const doctor = useMemo(
    () => ({
      id: doctorId,
      name: doctorDetail?.first_name
        ? `Dr. ${doctorDetail.first_name} ${doctorDetail.last_name}`.trim()
        : passedDoctor?.name || "Doctor",
      credentials: doctorDetail?.credentials || passedDoctor?.credentials || "MD",
      specialty: doctorDetail?.specialization || passedDoctor?.specialty || "General Medicine",
      experience: doctorDetail?.work_experience_years ?? passedDoctor?.experience ?? null,
      bio: doctorDetail?.bio || "",
      education: doctorDetail?.education || "",
      practiceLocation: doctorDetail?.practice_location || "",
      photo: doctorDetail?.profile_picture
        ? resolveMediaUrl(doctorDetail.profile_picture)
        : passedDoctor?.photo || FALLBACK_PHOTO,
    }),
    [doctorDetail, passedDoctor, doctorId]
  );

  const cheapestRate = useMemo(() => {
    if (!rates.length) return null;
    return [...rates].sort((a, b) => a.rate_amount - b.rate_amount)[0];
  }, [rates]);

  const availableWeekdays = useMemo(() => new Set(availability.map((a) => a.day_of_week)), [availability]);
  const summary = useMemo(() => summarizeAvailability(availability), [availability]);

  if (!doctorId) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 text-center px-4">
        <p className="text-slate-600">No doctor was selected.</p>
        <Link to="/patient-overview" className="text-sm font-semibold" style={{ color: Colors.green }}>
          Browse doctors
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      {/* ===================== NAV ===================== */}
      <nav
        className="shadow-sm sticky top-0 z-50"
        style={{ backgroundColor: Colors.headerBg }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
          <Link to="/" onClick={scrollTop}>
            <LogoDisplay />
          </Link>
          <div className="hidden md:flex items-center gap-5">
            {loggedIn ? (
              <>
                <Link to="/patient-dashboard" aria-label="Dashboard">
                  <LayoutDashboard size={18} className="text-slate-700 transition hover:text-teal-600" />
                </Link>
                <User size={18} className="text-teal-500" />
                <MessageCircleMore size={18} className="text-teal-500" />
                <Bell size={18} className="text-teal-500" />
                <Link to="/patient-dashboard">
                  <PatientAvatar name={displayName} />
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300"
                >
                  Sign In
                </Link>
                <Link
                  to="/patient-register"
                  className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300"
                >
                  Register
                </Link>
                <Link
                  to="/doctor-register"
                  className="text-sm font-medium text-slate-700 border rounded-full px-4 py-1.5 hover:bg-white transition-all duration-300"
                  style={{ borderColor: Colors.doctorBorder }}
                >
                  Are you a Doctor?
                </Link>
              </>
            )}
          </div>

          <button
            className="md:hidden p-2 rounded-md hover:bg-slate-100 transition-all duration-300"
            onClick={() => setOpenMenu(!openMenu)}
            aria-label="Toggle menu"
          >
            <div className="space-y-1.5">
              <span className="block w-6 h-0.5 bg-slate-700"></span>
              <span className="block w-6 h-0.5 bg-slate-700"></span>
              <span className="block w-6 h-0.5 bg-slate-700"></span>
            </div>
          </button>
        </div>

        {openMenu && (
          <div className="md:hidden bg-white border-t border-slate-100 px-4 py-3 space-y-2">
            {loggedIn ? (
              <div className="flex items-center gap-5 py-1">
                <Link to="/patient-dashboard" aria-label="Dashboard">
                  <LayoutDashboard size={18} className="text-slate-700" />
                </Link>
                <User size={18} className="text-teal-500" />
                <MessageCircleMore size={18} className="text-teal-500" />
                <Bell size={18} className="text-teal-500" />
                <Link to="/patient-dashboard">
                  <PatientAvatar name={displayName} />
                </Link>
              </div>
            ) : (
              <>
                <Link to="/login" className="block py-2 text-sm font-medium text-slate-700">
                  Sign In
                </Link>
                <Link
                  to="/patient-register"
                  className="block py-2 text-sm font-medium text-slate-700"
                >
                  Register
                </Link>
                <Link
                  to="/doctor-register"
                  className="block py-2 text-sm font-medium text-teal-700"
                >
                  Are you a Doctor?
                </Link>
              </>
            )}
          </div>
        )}
      </nav>

      {/* ===================== MAIN ===================== */}
      <main className="flex-1 bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="mb-5 text-sm text-slate-500 hover:text-slate-700 transition"
          >
            ← Return
          </button>

          {loadError && (
            <p className="mb-4 text-sm" style={{ color: "#e23d3d" }}>
              {loadError}
            </p>
          )}

          {/* Doctor card + booking card */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row gap-5">
                <img
                  src={doctor.photo}
                  alt={doctor.name}
                  className="w-full h-auto max-h-80 sm:w-36 sm:h-40 sm:max-h-none object-cover rounded-xl flex-shrink-0"
                />

                <div className="flex-1">
                  <h1 className="text-xl font-bold">{doctor.name}</h1>
                  <p className="text-base font-semibold mb-5">{doctor.credentials}</p>

                  <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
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
                    {doctor.practiceLocation && (
                      <div className="col-span-2">
                        <p className="font-semibold">Practice Location</p>
                        <p className="text-slate-400">{doctor.practiceLocation}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6 flex flex-col">
              <div className="flex items-center gap-2 mb-5">
                <Calendar size={18} style={{ color: Colors.green }} strokeWidth={2.2} />
                <h3 className="font-semibold text-base">Book for as low as:</h3>
              </div>

              {loading ? (
                <p className="text-sm flex items-center gap-2 mb-6" style={{ color: Colors.muted }}>
                  <Loader2 size={14} className="animate-spin" /> Loading doctor's schedule…
                </p>
              ) : (
                <div className="flex items-start gap-8 mb-6">
                  <div>
                    <p className="text-xl font-bold">{cheapestRate ? formatPeso(cheapestRate.rate_amount) : "—"}</p>
                    <p className="text-xs text-slate-400">Fee</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium">{summary.days}</p>
                    <p className="text-xs text-slate-400">{summary.hours}</p>
                  </div>
                </div>
              )}

              <button
                onClick={() => navigate("/patient-booking", { state: { doctor } })}
                className="mt-auto self-end rounded-lg px-5 py-2 text-sm font-semibold cursor-pointer text-white transition-all duration-300"
                style={{ backgroundColor: Colors.blue }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = Colors.blueHover)}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = Colors.blue)}
              >
                Book Now
              </button>
            </div>
          </div>

          {/* Calendar */}
          <section className="mt-10">
            <CardsHeading icon={Calendar}>Doctor's Calendar — {MONTHS[viewMonth]} {viewYear}</CardsHeading>
            <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-8 mx-auto max-w-2xl overflow-x-auto">
              <table className="w-full min-w-[440px] text-center text-sm border-collapse">
                <thead>
                  <tr>
                    {DOW_LABELS.map((a) => (
                      <th
                        key={a}
                        className="pb-4 font-semibold tracking-wide"
                        style={{ color: Colors.green }}
                      >
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((day, ci) => {
                        const available = day && availableWeekdays.has(dayNameFor(viewYear, viewMonth, day));
                        return (
                          <td
                            key={ci}
                            className="py-2.5"
                            style={{
                              color: !day ? "transparent" : available ? Colors.greenDeep : Colors.faint,
                              fontWeight: available ? 600 : 400,
                              textDecoration: day && !available ? "line-through" : "none",
                            }}
                          >
                            {day || "·"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 flex gap-2 text-xs justify-center">
                <span className="rounded-md px-3 py-1" style={{ backgroundColor: "#dcfce7", color: Colors.greenDeep }}>
                  Available
                </span>
                <span className="rounded-md px-3 py-1 bg-slate-100 text-slate-400">Unavailable</span>
              </div>
            </div>
          </section>

          {/* Basic Information */}
          <section className="mt-10">
            <CardsHeading icon={ClipboardList}>Basic Information</CardsHeading>
            <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6 space-y-5">
              <div className="flex items-start gap-2 text-sm">
                <MapPin size={16} className="mt-0.5 flex-shrink-0" style={{ color: Colors.green }} />
                <p>
                  <span className="font-semibold">Location:</span>{" "}
                  <span style={{ color: Colors.muted }}>{doctor.practiceLocation || "Not provided yet."}</span>
                </p>
              </div>

              <div className="flex items-start gap-2 text-sm">
                <Lightbulb size={16} style={{ color: Colors.green }} className="mt-0.5 flex-shrink-0" />
                <div>
                  <p className="font-semibold mb-1">About:</p>
                  <p className="leading-relaxed" style={{ color: Colors.muted }}>
                    {doctor.bio || "This doctor hasn't added a bio yet."}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Education */}
          <section className="mt-10">
            <CardsHeading icon={GraduationCap}>Education</CardsHeading>
            <div className="bg-white rounded-2xl shadow-sm p-5">
              <div className="flex items-center gap-2 mb-2">
                <GraduationCap size={16} style={{ color: Colors.green }} />
                <p className="font-semibold text-sm">Med School</p>
              </div>
              <p className="text-xs tracking-wide pl-6" style={{ color: Colors.muted }}>
                {doctor.education || "Not provided yet."}
              </p>
            </div>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}

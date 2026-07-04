import { useState, useEffect, useRef } from "react";
import {
  Search,
  MapPin,
  UserPen,
  MapPinned,
  Stethoscope,
  SlidersHorizontal,
  Menu,
  X,
  Activity,
  LayoutDashboard,
  User,
  MessageCircleMore,
  Bell,
} from "lucide-react";

import Logo from "../assets/logo.png";
import { Link, useNavigate } from "react-router-dom";

import { searchDoctors } from "../api/doctorAppointmentHandler";
import { isAuthenticated, getCurrentUser } from "../api/authService";
import Footer from "../components/Footer";

const mint = "#d8eceb";
const blue_book = "#7c8ae0";

// Sentinel id recognized by PatientBooking.jsx — lets you click "Book Now" and
// walk through the full booking flow without a real doctor in the backend.
export const EXAMPLE_DOCTOR_ID = "example-doctor";

const exampleDoctor = {
  id: EXAMPLE_DOCTOR_ID,
  name: "Dr. Maria Santos",
  credentials: "MD, FPCP",
  location: "Quezon City, Metro Manila",
  specialty: "Internal Medicine",
  subspecialty: "Diabetes Management",
  experience: 9,
  bio: "Dr. Santos focuses on adult primary care, with a special interest in chronic disease management and preventive health.",
  photo: "",
  slots: [
    { date: "Mon", available: true },
    { date: "Tue", available: true },
    { date: "Wed", available: false },
    { date: "Thu", available: true },
  ],
};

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

function Avatar({ doctors }) {
  const [errored, setErrored] = useState(false);
  const nicknames = doctors.name
    .replace("Dr. ", "")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2);

  if (errored || !doctors.photo) {
    return (
      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-teal-100 text-base font-semibold text-teal-700">
        {nicknames}
      </div>
    );
  }
  return (
    <img
      src={doctors.photo}
      alt={doctors.name}
      onError={() => setErrored(true)}
      className="h-16 w-16 shrink-0 rounded-full object-cover"
    />
  );
}

function DoctorInfo({ doctors }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <UserPen size={15} className="text-gray-700" />
        <h3 className="font-semibold text-gray-800">{doctors.name}</h3>
      </div>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
        <MapPin size={14} className="shrink-0 text-gray-400" />
        {doctors.location}
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
        <Stethoscope size={14} className="shrink-0 text-gray-400" />
        {doctors.specialty}
      </p>
    </div>
  );
}

function Availability({ slot }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-md px-3 py-1.5 text-center text-[11px] leading-tight ${
        slot.available
          ? "bg-green-100 text-green-700"
          : "bg-gray-100 text-gray-400"
      }`}
    >
      <span className="font-medium">{slot.date}</span>
      <span>{slot.available ? "Available" : "Unavailable"}</span>
    </div>
  );
}

function CardButtons({ doctors }) {
  const navigate = useNavigate();

  return (
    <div className="flex shrink-0 gap-3">
      <button
        onClick={() => navigate("/doctor-info", { state: { doctor: doctors } })}
        className="rounded-md border border-gray-300 bg-gray-100 px-5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
      >
        View Info
      </button>
      <button
        onClick={() => navigate("/patient-booking", { state: { doctor: doctors } })}
        className="rounded-md px-5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        style={{ backgroundColor: blue_book }}
      >
        Book Now
      </button>
    </div>
  );
}

function DoctorCards({ doctors }) {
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

      {/* Slots (desktop) + actions */}
      <div className="mt-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="hidden gap-2 md:flex">
          {(doctors.slots ?? []).map((slot, i) => (
            <Availability key={i} slot={slot} />
          ))}
        </div>
        <CardButtons doctors={doctors} />
      </div>
    </div>
  );
}

// Maps the API's Doctor shape (first_name/last_name/specialization/practice_location/...)
// to the shape DoctorCards/Avatar/DoctorInfo expect (name/location/specialty/...).
function mapDoctor(doctor) {
  return {
    id: doctor.id,
    name: `Dr. ${doctor.first_name} ${doctor.last_name}`.trim(),
    credentials: doctor.credentials,
    location: doctor.practice_location,
    specialty: doctor.specialization,
    experience: doctor.work_experience_years,
    bio: doctor.bio,
    photo: "",
    slots: [],
  };
}

export default function PatientOverview() {
  const [openMenu, setOpenMenu] = useState(false);

  const loggedIn = isAuthenticated();
  const user = getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";

  // Search + results state (replaces the sampleDocs constant)
  const [specialization, setSpecialization] = useState("");
  const [docs, setDocs] = useState([]);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Guards against an older request's response overwriting a newer one.
  const requestIdRef = useRef(0);

  const runSearch = async (query) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");

    try {
      const data = await searchDoctors({ specialization: query });
      if (requestIdRef.current !== requestId) return;
      // Expected shape: { items: [...], count: <number> }.
      setDocs((data.items ?? []).map(mapDoctor));
      setTotal(data.count ?? null);
    } catch (err) {
      if (requestIdRef.current === requestId) setError(err.message);
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  };

  // Load every registered doctor on first render.
  useEffect(() => {
    runSearch("");
  }, []);

  const handleSearch = () => runSearch(specialization);

  const handleSearchKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  };

  return (
    <div className="min-h-screen bg-white text-gray-800">
      <header style={{ backgroundColor: mint }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 md:px-6 md:py-4">
          <Link to="/">
          <LogoDisplay />
          </Link>
          <nav className="hidden items-center gap-5 md:flex">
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
                <Link to="/login" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Log In</Link>
                <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
                <Link to="/doctor-register" className="text-sm font-medium text-teal-600 border border-teal-400 rounded-full px-4 py-1.5 hover:bg-teal-50 transition-all duration-300">Are you a Doctor?</Link>
              </>
            )}
          </nav>
          <button
            onClick={() => setOpenMenu((o) => !o)}
            aria-label="Toggle menu"
            aria-expanded={openMenu}
            className="rounded-md p-1 text-gray-700 md:hidden"
          >
            {openMenu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {openMenu && (
          <nav className="flex flex-col gap-1 px-4 pb-4 md:hidden">
            {loggedIn ? (
              <div className="flex items-center gap-5 py-2">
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
                <button className="rounded-md px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-teal-300 hover:text-white transition-all duration-300">
                 <Link to="/login" className="block py-2 text-sm font-medium text-slate-700"> Log In</Link>
                </button>
                <button className="rounded-md px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-teal-300 hover:text-white transition-all duration-300">
                   <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
                </button>
                <button className="mt-1 rounded-full border border-teal-400 px-4 py-2 text-sm font-medium text-teal-600 hover:bg-teal-300 hover:text-white transition-all duration-300">
                  <Link to="/doctor-register" className="block py-2 text-sm font-medium text-teal-700"> Are you a Doctor?</Link>
                </button>
              </>
            )}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 md:px-6 md:pt-10">
        <p className="text-center text-sm text-gray-500 md:text-lg">
          Find Doctors and access care anywhere in the Philippines
        </p>

        <div className="mt-6 flex flex-col gap-3 md:mt-8 md:flex-row md:items-center">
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
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Specialization"
              className="w-full rounded-full border border-gray-200 py-2.5 pl-11 pr-4 text-sm text-gray-700 placeholder-gray-400 focus:border-teal-400 focus:outline-none"
            />
          </div>

          <div className="flex gap-3">
            <button className="flex flex-1 items-center justify-center gap-2 rounded-full border border-gray-200 px-5 py-2.5 text-sm text-gray-600 hover:bg-teal-300 hover:text-white transition-all duration-300 cursor-pointer md:flex-none">
              <MapPinned size={16}/>
              Select Location
            </button>
            <button className="flex flex-1 items-center justify-center gap-2 rounded-full border border-teal-400 px-5 py-2.5 text-sm text-teal-600 hover:bg-teal-300 hover:text-white transition-all duration-300 cursor-pointer md:flex-none">
              <SlidersHorizontal size={16} />
              Filters
            </button>
          </div>
        </div>

        <div className="mt-3">
          <span className="inline-block rounded-full bg-emerald-400 px-4 py-1.5 text-xs font-medium text-white">
            Filters (5)
          </span>
        </div>

        <p className="mt-6 text-center text-sm text-gray-500">
          We've found{" "}
          <span className="font-semibold text-gray-700">
            {total != null ? total.toLocaleString() : "—"}
          </span>{" "}
          physicians available for online consultation.
        </p>

        <div className="mt-6 flex flex-col gap-5">
          <DoctorCards doctors={exampleDoctor} />

          {loading ? (
            <p className="py-10 text-center text-sm text-gray-500">Loading doctors…</p>
          ) : error ? (
            <p className="py-10 text-center text-sm" style={{ color: "#dc2626" }}>
              {error}
            </p>
          ) : docs.length ? (
            docs.map((doctors) => <DoctorCards key={doctors.id} doctors={doctors} />)
          ) : (
            <p className="py-10 text-center text-sm text-gray-500">
              No doctors found. Try a different search.
            </p>
          )}
        </div>
      </main>

<Footer />
    </div>
  );
}
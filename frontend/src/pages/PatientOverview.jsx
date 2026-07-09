import { useState, useEffect, useRef } from "react";
import {
  Search,
  MapPin,
  UserPen,
  MapPinned,
  Stethoscope,
  SlidersHorizontal,
  Banknote,
} from "lucide-react";

import { useNavigate } from "react-router-dom";

import { searchDoctors, getDoctorAvailability, getDoctorRates } from "../api/doctorAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";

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
  fee: 500,
  photo: "",
  slots: [
    { date: "Mon", available: true },
    { date: "Tue", available: true },
    { date: "Wed", available: false },
    { date: "Thu", available: true },
  ],
};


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

function formatFee(amount) {
  if (amount == null) return null;
  return `₱${Number(amount).toLocaleString()}`;
}

function DoctorInfo({ doctors }) {
  const fee = formatFee(doctors.fee);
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
      <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-teal-700">
        <Banknote size={14} className="shrink-0 text-teal-500" />
        {fee ? `${fee} per consultation` : "Fee not set"}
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
  const isDoctor = getCurrentUser()?.role === "doctor";

  return (
    <div className="flex shrink-0 gap-3">
      <button
        onClick={() => navigate("/doctor-info", { state: { doctor: doctors } })}
        className="rounded-md border border-gray-300 bg-gray-100 px-5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
      >
        View Info
      </button>
      {!isDoctor && (
        <button
          onClick={() => navigate("/patient-booking", { state: { doctor: doctors } })}
          className="rounded-md px-5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          style={{ backgroundColor: blue_book }}
        >
          Book Now
        </button>
      )}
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

// Preview strip on each card only has room for a few days, so this shows the
// same four weekdays as the demo doctor rather than trying to fit all seven.
const WEEKDAY_CHIPS = [
  { label: "Mon", key: "monday" },
  { label: "Tue", key: "tuesday" },
  { label: "Wed", key: "wednesday" },
  { label: "Thu", key: "thursday" },
];

// Maps the API's Doctor shape (first_name/last_name/specialization/practice_location/...)
// to the shape DoctorCards/Avatar/DoctorInfo expect (name/location/specialty/...).
function mapDoctor(doctor, availableWeekdays, cheapestFee) {
  return {
    id: doctor.id,
    name: `Dr. ${doctor.first_name} ${doctor.last_name}`.trim(),
    credentials: doctor.credentials,
    location: doctor.practice_location,
    specialty: doctor.specialization,
    experience: doctor.work_experience_years,
    bio: doctor.bio,
    fee: cheapestFee,
    photo: doctor.profile_picture ? resolveMediaUrl(doctor.profile_picture) : "",
    slots: WEEKDAY_CHIPS.map((d) => ({ date: d.label, available: availableWeekdays.has(d.key) })),
  };
}

export default function PatientOverview() {
  // Search + results state (replaces the sampleDocs constant)
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState([]);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Guards against an older request's response overwriting a newer one.
  const requestIdRef = useRef(0);

  // `location` is sent to the backend as its `search` param, which matches
  // doctor name, practice location, AND specialization — so this one box
  // covers "search doctors by name" as well as "search by specialty".
  const runSearch = async (q) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");

    try {
      const data = await searchDoctors({ location: q });
      if (requestIdRef.current !== requestId) return;
      // Expected shape: { items: [...], count: <number> }.
      const items = data.items ?? [];

      // Each card shows a weekly-availability preview and a starting fee, so
      // fetch every listed doctor's schedule and rates in parallel (same
      // public endpoints the detail and booking pages already use) rather
      // than leaving those spots empty.
      const [availabilityByDoctor, ratesByDoctor] = await Promise.all([
        Promise.all(items.map((doc) => getDoctorAvailability(doc.id).catch(() => []))),
        Promise.all(items.map((doc) => getDoctorRates(doc.id).catch(() => []))),
      ]);
      if (requestIdRef.current !== requestId) return;

      setDocs(
        items.map((doc, i) => {
          const weekdays = new Set(availabilityByDoctor[i].map((slot) => slot.day_of_week));
          const rates = ratesByDoctor[i] ?? [];
          const cheapestFee = rates.length
            ? rates.reduce((min, r) => Math.min(min, r.rate_amount), Infinity)
            : null;
          return mapDoctor(doc, weekdays, cheapestFee);
        })
      );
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

  const handleSearch = () => runSearch(query);

  const handleSearchKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  };

  return (
    <div className="min-h-screen bg-white text-gray-800">
      <Navbar />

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
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search by doctor name or specialization"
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
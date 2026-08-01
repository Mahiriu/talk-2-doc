import { useState, useEffect, useRef } from "react";
import {
  Search,
  MapPin,
  UserPen,
  MapPinned,
  Stethoscope,
  SlidersHorizontal,
  Banknote,
  Check,
  X,
} from "lucide-react";

import { useNavigate } from "react-router-dom";

import { searchDoctors, getDoctorAvailability, getDoctorRates } from "../api/doctorAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { resolveMediaUrl } from "../api/axios";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";

const blue_book = "#7c8ae0";

// Common medical specializations offered by doctors on the platform. Doctors
// enter their own specialization as free text on their profile (e.g.
// "Cardiologist" or "Pediatrics, Neonatal care"), so exact/substring matching
// against the canonical label misses many real entries. Each option instead
// carries alternate keywords and is matched client-side the same way as
// PH_REGIONS below.
// Keywords are matched as word-start prefixes (see specialtyMatchesSpecialization)
// so a stem like "cardiolog" also catches "Cardiologist" — except entries
// ending in "$", which are short/ambiguous whole words (e.g. "ent") that
// need a full word-boundary match to avoid matching inside unrelated words
// like "entrance".
const SPECIALIZATIONS = [
  { label: "General Medicine", keywords: ["general medicine", "general practice", "general practitioner", "gp$"] },
  { label: "Family Medicine", keywords: ["family medicine", "family doctor", "family physician"] },
  { label: "Internal Medicine", keywords: ["internal medicine", "internist"] },
  { label: "Pediatrics", keywords: ["pediatric", "paediatric"] },
  { label: "Obstetrics & Gynecology", keywords: ["obstetric", "gynecolog", "gynaecolog", "ob-gyn", "obgyn", "ob gyn"] },
  { label: "Cardiology", keywords: ["cardiolog", "cardiac"] },
  { label: "Dermatology", keywords: ["dermatolog"] },
  { label: "Psychiatry", keywords: ["psychiatr"] },
  { label: "Neurology", keywords: ["neurolog"] },
  { label: "Orthopedics", keywords: ["orthoped", "orthopaed"] },
  { label: "Ophthalmology", keywords: ["ophthalmolog"] },
  { label: "ENT (Otorhinolaryngology)", keywords: ["ent$", "otorhinolaryngolog", "otolaryngolog"] },
  { label: "Pulmonology", keywords: ["pulmonolog", "chest medicine"] },
  { label: "Endocrinology", keywords: ["endocrinolog"] },
  { label: "Gastroenterology", keywords: ["gastroenterolog"] },
  { label: "Nephrology", keywords: ["nephrolog"] },
  { label: "Oncology", keywords: ["oncolog"] },
  { label: "Urology", keywords: ["urolog"] },
  { label: "General Surgery", keywords: ["general surgery", "surgeon", "surgery"] },
  { label: "Infectious Disease", keywords: ["infectious disease"] },
  { label: "Allergy & Immunology", keywords: ["allerg", "immunolog"] },
  { label: "Rheumatology", keywords: ["rheumatolog"] },
];

// The Philippines' 17 official administrative regions. Practice location is
// free text (e.g. "Angeles City, Pampanga" or just "Pampanga"), so each
// region also carries the provinces/major cities that belong to it — not
// just its own name — since doctors far more often type a province than the
// region it's part of. Matched word-bounded on the client so "Region I"
// doesn't also match "Region II"/"Region IX"/etc., and short/ambiguous
// province names (e.g. "Leyte" vs "Southern Leyte") don't collide across
// regions.
const PH_REGIONS = [
  {
    label: "National Capital Region (NCR)",
    keywords: [
      "ncr", "metro manila", "national capital region",
      "manila", "quezon city", "makati", "pasig", "taguig", "mandaluyong",
      "marikina", "pasay", "parañaque", "paranaque", "las piñas", "las pinas", "muntinlupa",
      "caloocan", "malabon", "navotas", "valenzuela", "pateros",
    ],
  },
  {
    label: "Cordillera Administrative Region (CAR)",
    keywords: ["car", "cordillera", "abra", "apayao", "benguet", "ifugao", "kalinga", "mountain province", "baguio"],
  },
  {
    label: "Region I – Ilocos Region",
    keywords: ["region i", "ilocos", "ilocos norte", "ilocos sur", "la union", "pangasinan"],
  },
  {
    label: "Region II – Cagayan Valley",
    keywords: ["region ii", "cagayan valley", "batanes", "isabela", "nueva vizcaya", "quirino"],
  },
  {
    label: "Region III – Central Luzon",
    keywords: [
      "region iii", "central luzon", "aurora", "bataan", "bulacan",
      "nueva ecija", "pampanga", "tarlac", "zambales", "angeles city",
    ],
  },
  {
    label: "Region IV-A – CALABARZON",
    keywords: ["region iv-a", "calabarzon", "batangas", "cavite", "laguna", "quezon province", "rizal"],
  },
  {
    label: "MIMAROPA Region",
    keywords: ["mimaropa", "region iv-b", "marinduque", "occidental mindoro", "oriental mindoro", "mindoro", "palawan", "romblon"],
  },
  {
    label: "Region V – Bicol Region",
    keywords: ["region v", "bicol", "albay", "camarines norte", "camarines sur", "catanduanes", "masbate", "sorsogon"],
  },
  {
    label: "Region VI – Western Visayas",
    keywords: ["region vi", "western visayas", "aklan", "antique", "capiz", "guimaras", "iloilo", "negros occidental"],
  },
  {
    label: "Region VII – Central Visayas",
    keywords: ["region vii", "central visayas", "bohol", "cebu", "negros oriental", "siquijor"],
  },
  {
    label: "Region VIII – Eastern Visayas",
    keywords: ["region viii", "eastern visayas", "biliran", "eastern samar", "leyte", "southern leyte", "northern samar", "samar"],
  },
  {
    label: "Region IX – Zamboanga Peninsula",
    keywords: ["region ix", "zamboanga peninsula", "zamboanga del norte", "zamboanga del sur", "zamboanga sibugay"],
  },
  {
    label: "Region X – Northern Mindanao",
    keywords: ["region x", "northern mindanao", "bukidnon", "camiguin", "lanao del norte", "misamis occidental", "misamis oriental", "cagayan de oro"],
  },
  {
    label: "Region XI – Davao Region",
    keywords: ["region xi", "davao", "compostela valley"],
  },
  {
    label: "Region XII – SOCCSKSARGEN",
    keywords: ["region xii", "soccsksargen", "cotabato", "sarangani", "south cotabato", "sultan kudarat"],
  },
  {
    label: "Region XIII – Caraga",
    keywords: ["region xiii", "caraga", "agusan del norte", "agusan del sur", "dinagat islands", "surigao del norte", "surigao del sur"],
  },
  {
    label: "Bangsamoro Autonomous Region (BARMM)",
    keywords: ["barmm", "bangsamoro", "basilan", "lanao del sur", "maguindanao", "sulu", "tawi-tawi"],
  },
];

function escapeRegExp(s) {
  return s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
}

// Region keywords are complete words/phrases (province and city names), so
// both ends are word-bounded — otherwise a short one like "car" would also
// match inside "Carmen" or "Cardiology".
function locationMatchesRegion(location, region) {
  if (!location) return false;
  const text = location.toLowerCase();
  return region.keywords.some((kw) => new RegExp(`\\b${escapeRegExp(kw)}\\b`, "i").test(text));
}

// Specialization keywords are deliberately word-start stems (e.g. "cardiolog"
// so it also catches "Cardiologist"), so only the leading edge is
// word-bounded — except entries ending in "$", which mark a short/ambiguous
// whole word (e.g. "ent", "gp") that needs both ends bounded so it doesn't
// also match inside unrelated words like "entrance".
function specialtyMatchesSpecialization(specialty, spec) {
  if (!specialty) return false;
  const text = specialty.toLowerCase();
  return spec.keywords.some((kw) => {
    const whole = kw.endsWith("$");
    const stem = whole ? kw.slice(0, -1) : kw;
    const pattern = whole ? `\\b${escapeRegExp(stem)}\\b` : `\\b${escapeRegExp(stem)}`;
    return new RegExp(pattern, "i").test(text);
  });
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
  // Also reachable by logged-out visitors (Landing page's "Find a Doctor"),
  // so a guest is left alone; only a wrong-role logged-in user (e.g. staff)
  // gets redirected away.
  useRoleGuard(["patient", "doctor"], "/login", { allowGuest: true });
  // Search + results state (replaces the sampleDocs constant)
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Neither specialization nor region has a reliable backend field to filter
  // on (both are free text on the doctor's profile), so both are applied
  // client-side against the already-fetched list via keyword matching.
  const [specialization, setSpecialization] = useState("");
  const [region, setRegion] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const filtersRef = useRef(null);
  const locationRef = useRef(null);

  // Guards against an older request's response overwriting a newer one.
  const requestIdRef = useRef(0);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (filtersRef.current && !filtersRef.current.contains(e.target)) setFiltersOpen(false);
      if (locationRef.current && !locationRef.current.contains(e.target)) setLocationOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // `location` is sent to the backend as its `search` param, which matches
  // doctor name, practice location, AND specialization — so this one box
  // covers "search doctors by name" as well as "search by specialty".
  // Specialization/region are never sent to the backend — both are free text
  // on the doctor's profile, so they're matched client-side (see
  // specialtyMatchesSpecialization/locationMatchesRegion) against every
  // fetched doctor instead.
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

  const handleSelectSpecialization = (value) => {
    setSpecialization((prev) => (value === prev ? "" : value));
    setFiltersOpen(false);
  };

  const handleSelectRegion = (value) => {
    setRegion((prev) => (value === prev ? "" : value));
    setLocationOpen(false);
  };

  const clearSpecialization = () => setSpecialization("");

  const clearRegion = () => setRegion("");

  // Neither has a backend field, so both are applied on the already-fetched list.
  const regionObj = PH_REGIONS.find((r) => r.label === region);
  const specObj = SPECIALIZATIONS.find((s) => s.label === specialization);
  const visibleDocs = docs
    .filter((d) => !regionObj || locationMatchesRegion(d.location, regionObj))
    .filter((d) => !specObj || specialtyMatchesSpecialization(d.specialty, specObj));
  const activeFilterCount = (specialization ? 1 : 0) + (region ? 1 : 0);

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
            <div className="relative flex-1 md:flex-none" ref={locationRef}>
              <button
                type="button"
                onClick={() => {
                  setLocationOpen((v) => !v);
                  setFiltersOpen(false);
                }}
                aria-expanded={locationOpen}
                className={`flex w-full items-center justify-center gap-2 rounded-md border px-5 py-2.5 text-sm transition-all duration-300 cursor-pointer md:w-auto ${
                  region
                    ? "border-teal-400 bg-teal-300 text-white"
                    : "border-gray-200 text-gray-600 hover:bg-teal-300 hover:text-white"
                }`}
              >
                <MapPinned size={16} />
                <span className="max-w-[10rem] truncate">{region || "Select Location"}</span>
              </button>

              {locationOpen && (
                <div className="absolute left-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-md border border-gray-100 bg-white p-2 shadow-lg md:left-auto md:right-0">
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-semibold text-gray-500">Region (Philippines)</span>
                    {region && (
                      <button
                        type="button"
                        onClick={clearRegion}
                        className="text-xs font-medium text-teal-600 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="mt-1 flex flex-col gap-0.5 border-t border-gray-100 pt-1">
                    {PH_REGIONS.map((r) => (
                      <button
                        key={r.label}
                        type="button"
                        onClick={() => handleSelectRegion(r.label)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-gray-700 hover:bg-teal-50"
                      >
                        {r.label}
                        {region === r.label && <Check size={14} className="shrink-0 text-teal-500" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="relative flex-1 md:flex-none" ref={filtersRef}>
              <button
                type="button"
                onClick={() => {
                  setFiltersOpen((v) => !v);
                  setLocationOpen(false);
                }}
                aria-expanded={filtersOpen}
                className={`flex w-full items-center justify-center gap-2 rounded-md border px-5 py-2.5 text-sm transition-all duration-300 cursor-pointer md:w-auto ${
                  specialization
                    ? "border-teal-400 bg-teal-300 text-white"
                    : "border-teal-400 text-teal-600 hover:bg-teal-300 hover:text-white"
                }`}
              >
                <SlidersHorizontal size={16} />
                <span className="max-w-[10rem] truncate">{specialization || "Filters"}</span>
              </button>

              {filtersOpen && (
                <div className="absolute right-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-md border border-gray-100 bg-white p-2 shadow-lg">
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-semibold text-gray-500">Specialization</span>
                    {specialization && (
                      <button
                        type="button"
                        onClick={clearSpecialization}
                        className="text-xs font-medium text-teal-600 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="mt-1 flex flex-col gap-0.5 border-t border-gray-100 pt-1">
                    {SPECIALIZATIONS.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => handleSelectSpecialization(s.label)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-gray-700 hover:bg-teal-50"
                      >
                        {s.label}
                        {specialization === s.label && <Check size={14} className="shrink-0 text-teal-500" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {activeFilterCount > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {specialization && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-400 px-4 py-1.5 text-xs font-medium text-white">
                {specialization}
                <button type="button" onClick={clearSpecialization} aria-label="Remove specialization filter">
                  <X size={12} />
                </button>
              </span>
            )}
            {region && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-400 px-4 py-1.5 text-xs font-medium text-white">
                {region}
                <button type="button" onClick={clearRegion} aria-label="Remove region filter">
                  <X size={12} />
                </button>
              </span>
            )}
          </div>
        )}

        <p className="mt-6 text-center text-sm text-gray-500">
          We've found{" "}
          <span className="font-semibold text-gray-700">
            {loading ? "—" : visibleDocs.length.toLocaleString()}
          </span>{" "}
          physicians available for online consultation.
        </p>

        <div className="mt-6 flex flex-col gap-5">
          {loading ? (
            <p className="py-10 text-center text-sm text-gray-500">Loading doctors…</p>
          ) : error ? (
            <p className="py-10 text-center text-sm" style={{ color: "#dc2626" }}>
              {error}
            </p>
          ) : visibleDocs.length ? (
            visibleDocs.map((doctors) => <DoctorCards key={doctors.id} doctors={doctors} />)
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
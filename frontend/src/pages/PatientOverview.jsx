import { useState } from "react";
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
} from "lucide-react";

import Logo from "../assets/logo.png";

const mint = "#d8eceb";
const blue_book = "#7c8ae0";

const sampleDocs = [
  {
    id: 1,
    name: "Dr. Mara Sy",
    location: "Angeles City, Pampanga (Region III)",
    specialty: "MD- General Medicine",
    photo: "https://i.pravatar.cc/150?img=5",
    bio: "General practitioner with over a decade of primary-care experience. Focuses on preventive health, chronic-condition management, and same-day online consultations for families.",
    slots: [
      { date: "April 1", available: true },
      { date: "April 2", available: false },
      { date: "April 3", available: true },
      { date: "April 4", available: true },
      { date: "April 5", available: false },
    ],
  },
  {
    id: 2,
    name: "Dr. Rafael Domingo",
    location: "Quezon City, Metro Manila (NCR)",
    specialty: "MD- Cardiology",
    photo: "https://i.pravatar.cc/150?img=12",
    bio: "Board-certified cardiologist specializing in hypertension, heart-failure follow-ups, and remote ECG review for patients managing long-term cardiac care.",
    slots: [
      { date: "April 1", available: false },
      { date: "April 2", available: true },
      { date: "April 3", available: true },
      { date: "April 4", available: false },
      { date: "April 5", available: true },
    ],
  },
  {
    id: 3,
    name: "Dr. Liza Mercado",
    location: "Cebu City, Cebu (Region VII)",
    specialty: "MD- Pediatrics",
    photo: "https://i.pravatar.cc/150?img=20",
    bio: "Pediatrician caring for newborns through adolescents. Handles routine check-ups, vaccination guidance, and quick advice for worried parents over video calls.",
    slots: [
      { date: "April 1", available: true },
      { date: "April 2", available: true },
      { date: "April 3", available: false },
      { date: "April 4", available: true },
      { date: "April 5", available: true },
    ],
  },
  {
    id: 4,
    name: "Dr. Anton Villanueva",
    location: "Davao City, Davao del Sur (Region XI)",
    specialty: "MD- Internal Medicine",
    photo: "https://i.pravatar.cc/150?img=33",
    bio: "Internist managing diabetes, thyroid disorders, and other adult chronic illnesses, with a practical approach to medication and lifestyle planning.",
    slots: [
      { date: "April 1", available: true },
      { date: "April 2", available: false },
      { date: "April 3", available: false },
      { date: "April 4", available: true },
      { date: "April 5", available: true },
    ],
  },
  {
    id: 5,
    name: "Dr. Camille Reyes",
    location: "Baguio City, Benguet (CAR)",
    specialty: "MD- Dermatology",
    photo: "https://i.pravatar.cc/150?img=45",
    bio: "Dermatologist treating acne, eczema, and skin allergies. Offers teledermatology reviews where patients share photos before a guided treatment plan.",
    slots: [
      { date: "April 1", available: false },
      { date: "April 2", available: true },
      { date: "April 3", available: true },
      { date: "April 4", available: true },
      { date: "April 5", available: false },
    ],
  },
  {
    id: 6,
    name: "Dr. Grace Pelaez",
    location: "Iloilo City, Iloilo (Region VI)",
    specialty: "MD- Obstetrics & Gynecology",
    photo: "https://i.pravatar.cc/150?img=24",
    bio: "OB-GYN supporting prenatal care, family planning, and women's health concerns through private, judgment-free online consultations.",
    slots: [
      { date: "April 1", available: true },
      { date: "April 2", available: true },
      { date: "April 3", available: true },
      { date: "April 4", available: false },
      { date: "April 5", available: false },
    ],
  },
  {
    id: 7,
    name: "Dr. Miguel Aquino",
    location: "Cagayan de Oro, Misamis Oriental (Region X)",
    specialty: "MD- Orthopedics",
    photo: "https://i.pravatar.cc/150?img=51",
    bio: "Orthopedic surgeon advising on joint pain, sports injuries, and post-operative recovery, with clear guidance on when an in-person visit is needed.",
    slots: [
      { date: "April 1", available: false },
      { date: "April 2", available: false },
      { date: "April 3", available: true },
      { date: "April 4", available: true },
      { date: "April 5", available: true },
    ],
  },
  {
    id: 8,
    name: "Dr. Patricia Lim",
    location: "Makati City, Metro Manila (NCR)",
    specialty: "MD- Psychiatry",
    photo: "https://i.pravatar.cc/150?img=32",
    bio: "Psychiatrist offering confidential support for anxiety, depression, and stress management, combining talk-based sessions with careful medication review.",
    slots: [
      { date: "April 1", available: true },
      { date: "April 2", available: false },
      { date: "April 3", available: true },
      { date: "April 4", available: false },
      { date: "April 5", available: true },
    ],
  },
  {
    id: 9,
    name: "Dr. Emmanuel Tan",
    location: "Bacolod City, Negros Occidental (Region VI)",
    specialty: "MD- Family Medicine",
    photo: "https://i.pravatar.cc/150?img=60",
    bio: "Family physician treating patients of all ages, from coughs and fevers to long-term wellness check-ins for the whole household.",
    slots: [
      { date: "April 1", available: true },
      { date: "April 2", available: true },
      { date: "April 3", available: false },
      { date: "April 4", available: true },
      { date: "April 5", available: false },
    ],
  },
  {
    id: 10,
    name: "Dr. Sofia Castillo",
    location: "Zamboanga City (Region IX)",
    specialty: "MD- ENT (Otolaryngology)",
    photo: "https://i.pravatar.cc/150?img=16",
    bio: "ENT specialist handling sinus issues, ear infections, and throat concerns, with practical home-care advice between appointments.",
    slots: [
      { date: "April 1", available: false },
      { date: "April 2", available: true },
      { date: "April 3", available: true },
      { date: "April 4", available: false },
      { date: "April 5", available: true },
    ],
  },
];

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="" className="h-10 w-10" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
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

  if (errored) {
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

function CardButtons() {
  return (
    <div className="flex shrink-0 gap-3">
      <button className="rounded-md border border-gray-300 bg-gray-100 px-5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400">
        View Info
      </button>
      <button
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
          {doctors.slots.map((slot, i) => (
            <Availability key={i} slot={slot} />
          ))}
        </div>
        <CardButtons />
      </div>
    </div>
  );
}

export default function PatientOverview() {
  const [openMenu, setOpenMenu] = useState(false);

  return (
    <div className="min-h-screen bg-white text-gray-800">
      <header style={{ backgroundColor: mint }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 md:px-6 md:py-4">
          <LogoDisplay />
          <nav className="hidden items-center gap-6 md:flex">
            <button className="text-sm font-medium text-gray-700 hover:text-gray-900 transition-all duration-300 cursor-pointer">
              Sign In
            </button>
            <button className="text-sm font-medium text-gray-700 hover:text-gray-900 transition-all duration-300 cursor-pointer">
              Register
            </button>
            <button className="rounded-full border border-teal-400 px-4 py-1.5 text-sm font-medium text-teal-600 transition-all duration-300 cursor-pointer hover:bg-teal-50">
              Are you a Doctor?
            </button>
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
            <button className="rounded-md px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-teal-300 hover:text-white transition-all duration-300">
              Sign In
            </button>
            <button className="rounded-md px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-teal-300 hover:text-white transition-all duration-300">
              Register
            </button>
            <button className="mt-1 rounded-full border border-teal-400 px-4 py-2 text-sm font-medium text-teal-600 hover:bg-teal-300 hover:text-white transition-all duration-300">
              Are you a Doctor?
            </button>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 md:px-6 md:pt-10">
        <p className="text-center text-sm text-gray-500 md:text-lg">
          Find Doctors and access care anywhere in the Philippines
        </p>

        <div className="mt-6 flex flex-col gap-3 md:mt-8 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-teal-400"
            />
            <input
              type="text"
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
          <span className="font-semibold text-gray-700">872,348</span> physicians
          available for online consultation.
        </p>

        <div className="mt-6 flex flex-col gap-5">
          {sampleDocs.map((doctors) => (
            <DoctorCards key={doctors.id} doctors={doctors} />
          ))}
        </div>
      </main>
    </div>
  );
}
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
import {Link, useNavigate} from "react-router-dom";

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
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function FooterDisplay() {
    return (
        <div className="flex items-center gap-2">
            <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
            <span className="text-white text-xl font-semibold">Talk2Doc</span>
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
          <Link to="/">
          <LogoDisplay />
          </Link>
          <nav className="hidden items-center gap-6 md:flex">
            <Link to="/login" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Log In</Link>
            <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
            <Link to="/doctor-register" className="text-sm font-medium text-teal-600 border border-teal-400 rounded-full px-4 py-1.5 hover:bg-teal-50 transition-all duration-300">Are you a Doctor?</Link>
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
             <Link to="/login" className="block py-2 text-sm font-medium text-slate-700"> Log In</Link>
            </button>
            <button className="rounded-md px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-teal-300 hover:text-white transition-all duration-300">
               <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
            </button>
            <button className="mt-1 rounded-full border border-teal-400 px-4 py-2 text-sm font-medium text-teal-600 hover:bg-teal-300 hover:text-white transition-all duration-300">
              <Link to="/doctor-register" className="block py-2 text-sm font-medium text-teal-700"> Are you a Doctor?</Link> 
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

<footer className="relative overflow-hidden bg-teal-800 text-slate-100">
  <div className="pointer-events-none absolute inset-0 sm:block text-teal-400/30">
  <svg viewBox="0 0 560 420" preserveAspectRatio="none" className="h-full w-full">
    <g fill="none" stroke ="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
      {[
        {r: 90, m:1.65}, //properties: inner line
        {r: 200, m:1.75}, //properties: middle line
        {r: 270, m:2.7}, //properties: outer line
      ].map(({r,m})=> (<polyline key={r} points={`${400 - r},420 400 ${420 - r * m} ${400 + r}, 420`}/>))}
    </g>
  </svg>
  </div>

  <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-12">
    <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-10">
      <div>
        <Link to="/">
        <FooterDisplay />
        </Link>
        <p className="mt-4 text-sm text-teal-100/80 max-w-xs">
        Secure and simple online consultations for freelance physicians— anytime, anywhere.
        </p>

        <div className="mt-5 flex items-center gap-4 text-teal-100">
          <a href="#" aria-label="X" className="hover:text-white transition-colors duration-300">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M18.9 1.2h3.7l-8.1 9.2 9.5 12.4h-7.4l-5.8-7.6-6.7 7.6H.4l8.6-9.8L0 1.2h7.6l5.2 6.9 6.1-6.9Zm-1.3 19.5h2L6.5 3.3H4.3l13.3 17.4Z" /></svg>
          </a>

          <a href="#" aria-label="LinkedIn" className="hover:text-white transition-colors duration-300">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M4.98 3.5A2.5 2.5 0 1 0 5 8.5a2.5 2.5 0 0 0 0-5ZM3 9h4v12H3V9Zm6 0h3.8v1.7h.05c.53-1 1.83-2.05 3.75-2.05C20.4 8.65 22 10.6 22 14v7h-4v-6.2c0-1.5-.03-3.4-2.07-3.4-2.07 0-2.39 1.6-2.39 3.3V21H9V9Z" /></svg>
          </a>

          <a href="#" aria-label="Instagram" className="hover:text-white transition-colors duration-300">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.25.07 1.65.07 4.85s0 3.6-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.25.06-1.65.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.6 2.2 15.2 2.2 12s0-3.6.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.4 2.21 8.8 2.2 12 2.2Zm0 1.8c-3.15 0-3.5 0-4.74.07-.9.04-1.39.19-1.72.32-.43.17-.74.37-1.06.69-.32.32-.52.63-.69 1.06-.13.33-.28.82-.32 1.72C3.4 8.5 3.4 8.85 3.4 12s0 3.5.07 4.74c.04.9.19 1.39.32 1.72.17.43.37.74.69 1.06.32.32.63.52 1.06.69.33.13.82.28 1.72.32 1.24.07 1.59.07 4.74.07s3.5 0 4.74-.07c.9-.04 1.39-.19 1.72-.32.43-.17.74-.37 1.06-.69.32-.32.52-.63.69-1.06.13-.33.28-.82.32-1.72.07-1.24.07-1.59.07-4.74s0-3.5-.07-4.74c-.04-.9-.19-1.39-.32-1.72a2.85 2.85 0 0 0-.69-1.06 2.85 2.85 0 0 0-1.06-.69c-.33-.13-.82-.28-1.72-.32C15.5 4 15.15 4 12 4Zm0 3.05A4.95 4.95 0 1 1 7.05 12 4.95 4.95 0 0 1 12 7.05Zm0 8.16A3.21 3.21 0 1 0 8.79 12 3.21 3.21 0 0 0 12 15.21Zm6.3-8.36a1.16 1.16 0 1 1-1.15-1.16 1.16 1.16 0 0 1 1.15 1.16Z" /></svg>
          </a>

          <a href="#" aria-label="Facebook" className="hover:text-white transition-colors duration-300">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.5 1.5-3.9 3.78-3.9 1.1 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.9h-2.34v7A10 10 0 0 0 22 12Z" /></svg>
          </a>
        </div>

        <button onClick={() => window.scrollTo({top:0, behavior:"smooth"})} className="mt-8 inline-flex items-center gap-2 rounded-full border border-teal-500/60 px-4 py-1.5 text-xs font-semibold text-teal-50 hover:bg-teal-700 hover:cursor-pointer transition-all duration-300">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5 12l7-7 7 7" /></svg>
          BACK TO TOP
        </button>
      </div>

   <div className="grid grid-cols-2 gap-8">
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Site Map</h4>
          <ul className="space-y-2.5 text-sm text-teal-100/80">
           {[
           { label: "Find a Doctor", to: "/patient-overview" },
           { label: "Sign Up/Log In", to: "/login" },
           { label: "Conditions", to: "#" },
           { label: "Services", to: "#" },
           { label: "Support Center", to: "/contact-us" },
           { label: "FAQ", to: "#" },
            ].map((l) => (
          <li key={l.label}>
          <Link to={l.to} className="hover:text-white transition-colors">
          {l.label}
          </Link>
          </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Legal</h4>
          <ul className="space-y-2.5 text-sm text-teal-100/80">
           {[
           { label: "Privacy Policy", to: "/privacy-policy" },
           { label: "Terms of Service", to: "/ToS" },
           { label: "Cookies", to: "#" },
            ].map((l) => (
          <li key={l.label}>
          <Link to={l.to} className="hover:text-white transition-colors">
          {l.label}
          </Link>
          </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  </div>

</footer>
    </div>
  );
}
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Calendar,
  MapPin,
  Globe,
  Lightbulb,
  Star,
  GraduationCap,
  Award,
  ClipboardList,
  MessageSquare,
} from "lucide-react";

import Logo from "../assets/logo.png";
import Footer from "../components/Footer";

const Colors = {
  headerBg: "#d9ebef",
  bodyTint: "#d8eceb",
  green: "#2bb673",
  greenDeep: "#199e62",
  blue: "#658fea",
  blueHover: "#5179de",
  doctorBorder: "#9fb6ee",
  footer: "#006a5d",
  star: "#f5b50a",
  ink: "#1f2937",
  muted: "#6b7280",
  faint: "#9ca3af",
};

/* Sample comments */
const sampleReviews = [
  {
    date: "March 20, 2026",
    text:
      "Dr. Mara Sy is a highly competent and compassionate physician known for her patient-centered approach and strong clinical expertise. She communicates clearly, takes time to understand her patients' concerns, and provides thorough, effective care.",
  },
  {
    date: "March 20, 2026",
    text:
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  },
  {
    date: "February 02, 2026",
    text:
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
  },
  {
    date: "January 12, 2026",
    text:
      "Tempus leo eu neque sed diam urna tempor. Pulvinar vivamus fringilla lacus nec metus bibendum egestas. Iaculis massa nisl malesuada lacinia integer nunc posuere. Ut hendrerit semper vel class aptent taciti sociosqu.",
  },
];

const Days = ["SAT", "SUN", "MON", "TUE", "WED", "THU", "FRI"];

function buildCalendar() {
  const offset = 6;
  const totalDays = 31;
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let a = 1; a <= totalDays; a++) {
    cells.push(`04/${String(a).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

function CardsHeading({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-2 mb-5">
      <Icon size={20} style={{ color: Colors.green }} strokeWidth={2.2} />
      <h2 className="text-lg sm:text-xl font-semibold text-black">{children}</h2>
    </div>
  );
}

function Stars({ count = 5, size = 13 }) {
  return (
    <span className="inline-flex items-center gap-0.5 align-middle">
      {Array.from({ length: count }).map((_, i) => (
        <Star
          key={i}
          size={size}
          style={{ color: Colors.star }}
          fill={Colors.star}
        />
      ))}
    </span>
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

// This page is currently a static design preview (no doctor id is fetched
// yet), so we hand the booking flow this sample profile until DoctorInfo is
// wired up to load a real doctor by id.
const sampleDoctor = {
  id: 1,
  name: "Dr. Mara Sy",
  credentials: "LPT, MD",
  specialty: "General Medicine",
  subspecialty: "Occupational & Industrial Medicine",
  experience: 8,
  photo: "https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=400&q=80",
};

export default function DoctorInfo() {
  const [openMenu, setOpenMenu] = useState(false);
  const rows = buildCalendar();
  const navigate = useNavigate();

  const scrollTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      {/* ===================== NAV ===================== */}
      <nav
        className="shadow-sm sticky top-0 z-50"
        style={{ backgroundColor: Colors.headerBg }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
          <Link to="/">
          <LogoDisplay />
          </Link>
          <div className="hidden md:flex items-center gap-6">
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
          </div>
        )}
      </nav>

      {/* ===================== MAIN ===================== */}
      <main className="flex-1 bg-gradient-to-bl from-slate-100 via-teal-50 to-teal-100">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          <p className="text-sm mb-5 text-slate-500">Return</p>

          {/* Doctor card + booking card */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row gap-5">
                <img
                  src="https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=400&q=80"
                  alt="Dr. Mara Sy"
                  className="w-full h-auto max-h-80 sm:w-36 sm:h-40 sm:max-h-none object-cover rounded-xl flex-shrink-0"
                />

                <div className="flex-1">
                  <h1 className="text-xl font-bold">Dr. Mara Sy</h1>
                  <p className="text-base font-semibold mb-5">LPT, MD</p>

                  <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
                    <div>
                      <p className="font-semibold">Specialty</p>
                      <p className="text-slate-400">General Medicine</p>
                    </div>
                    <div>
                      <p className="font-semibold">Experience</p>
                      <p className="text-slate-400">8 years</p>
                    </div>
                    <div>
                      <p className="font-semibold">Subspecialty</p>
                      <p className="text-slate-400">
                        Occupational &amp; <br />
                        Industrial Medicine
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6 flex flex-col">
              <div className="flex items-center gap-2 mb-5">
                <Calendar size={18} style={{ color: Colors.green }} strokeWidth={2.2} />
                <h3 className="font-semibold text-base">Book for as low as:</h3>
              </div>

              <div className="flex items-start gap-8 mb-5">
                <div>
                  <p className="text-xl font-bold">₱500</p>
                  <p className="text-xs text-slate-400">Fee</p>
                </div>
                <div>
                  <p className="text-sm font-medium">Monday to Friday</p>
                  <p className="text-xs text-slate-400">9:00 AM - 10:00 PM</p>
                </div>
              </div>

              <div className="mb-6">
                <p className="text-lg font-bold flex items-center gap-1">
                  4.85
                  <Star size={16} style={{ color: Colors.star }} fill={Colors.star} />
                </p>
                <p className="text-xs text-slate-400">84 reviews</p>
              </div>

              <button
                onClick={() => navigate("/patient-booking", { state: { doctor: sampleDoctor } })}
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
            <CardsHeading icon={Calendar}>Doctor's Calendar</CardsHeading>
            <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-8 mx-auto max-w-2xl overflow-x-auto">
              <table className="w-full min-w-[440px] text-center text-sm border-collapse">
                <thead>
                  <tr>
                    {Days.map((a) => (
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
                      {row.map((cell, ci) => {
                        const weekends = ci === 0 || ci === 1; // Saturday & Sunday
                        return (
                          <td
                            key={ci}
                            className="py-2.5"
                            style={{
                              color: !cell
                                ? "transparent"
                                : weekends
                                ? Colors.faint
                                : Colors.ink,
                              textDecoration:
                                cell && weekends ? "line-through" : "none",
                            }}
                          >
                            {cell || "·"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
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
                  <span style={{ color: Colors.muted }}>Angeles City, Pampanga (Region III)</span>
                </p>
              </div>
              <div className="flex items-start gap-2 text-sm">
                <Globe size={16} className="mt-0.5 flex-shrink-0" style={{ color: Colors.green }} />
                <p>
                  <span className="font-semibold">Experienced Language:</span>{" "}
                  <span style={{ color: Colors.muted }}>English, Tagalog, Kapampangan</span>
                </p>
              </div>

              <div className="flex items-start gap-2 text-sm">
                <Lightbulb size={16} style={{ color: Colors.green }} className="mt-0.5 flex-shrink-0" />
                <div>
                  <p className="font-semibold mb-1">About:</p>
                  <p className="leading-relaxed" style={{ color: Colors.muted }}>
                    Dr. Mara Sy is a Philippine-licensed physician who previously served as a resident
                    doctor in a leading tertiary hospital under the Department of Health (DOH). She
                    specializes in internal medicine, with a focus on preventive care, chronic disease
                    management, and patient-centered treatment. During her residency, she handled over
                    1,000 patient cases, managing a wide range of conditions including cardiovascular
                    diseases, diabetes, infectious diseases, and emergency medical cases. She was
                    recognized as an Outstanding Resident Physician for her exemplary clinical performance
                    and commitment to patient care. Dr. Sy graduated in the top 10% of her Doctor of
                    Medicine batch and is currently pursuing further specialization as a diplomate in
                    Internal Medicine. She also holds certifications in Advanced Cardiac Life Support
                    (ACLS) and Basic Life Support (BLS), and actively participates in medical outreach
                    programs and health education initiatives in underserved communities.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Education + Certification */}
          <section className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <CardsHeading icon={GraduationCap}>Education</CardsHeading>
              <div className="bg-white rounded-2xl shadow-sm p-5">
                <div className="flex items-center gap-2 mb-2">
                  <GraduationCap size={16} style={{ color: Colors.green }} />
                  <p className="font-semibold text-sm">Med School</p>
                </div>
                <p className="text-xs tracking-wide pl-6" style={{ color: Colors.muted }}>
                  UNIVERSITY OF SANTO TOMAS, 2014
                </p>
              </div>
            </div>

            <div>
              <CardsHeading icon={Award}>Certification</CardsHeading>
              <div className="bg-white rounded-2xl shadow-sm p-5">
                <div className="flex items-center gap-2 mb-2">
                  <Award size={16} style={{ color: Colors.green }} />
                  <p className="font-semibold text-sm">Local Board Certification</p>
                </div>
                <p className="text-xs tracking-wide pl-6" style={{ color: Colors.muted }}>
                  Philippine Pediatric Society
                </p>
              </div>
            </div>
          </section>

          {/* Reviews */}
          <section className="mt-10">
            <CardsHeading icon={MessageSquare}>Reviews</CardsHeading>
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold">4.85/5</span>
                  <Stars size={14} />
                </div>
                <p className="text-xs mt-1" style={{ color: Colors.muted }}>
                  Based on 84 reviews
                </p>
              </div>

              {sampleReviews.map((r, i) => (
                <div
                  key={i}
                  className={`p-5 ${
                    i !== sampleReviews.length - 1 ? "border-b border-gray-100" : ""
                  }`}
                >
                  <Stars size={12} />
                  <p className="text-xs mt-2 mb-2" style={{ color: Colors.muted }}>
                    {r.date}
                  </p>
                  <p className="text-sm leading-relaxed" style={{ color: Colors.muted }}>
                    {r.text}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

 <Footer />
    </div>
  );
}
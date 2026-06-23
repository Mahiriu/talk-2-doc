import { useState } from "react";
import { Link } from "react-router-dom";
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
      <img src={Logo} alt="Talk2Doc" className="h-10 w-10" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

export default function DoctorInfo() {
  const [openMenu, setOpenMenu] = useState(false);
  const rows = buildCalendar();

  const scrollTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      {/* ===================== NAV ===================== */}
      <nav
        className="shadow-sm sticky top-0 z-50"
        style={{ backgroundColor: Colors.headerBg }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
          <LogoDisplay />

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

      {/* ===================== FOOTER ===================== */}
      <footer
        className="relative overflow-hidden text-slate-100"
        style={{ backgroundColor: Colors.footer }}
      >
        <div className="pointer-events-none absolute inset-0 hidden sm:block text-teal-300/30">
          <svg viewBox="0 0 560 420" preserveAspectRatio="none" className="h-full w-full">
            <g
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            >
              {[
                { r: 90, m: 1.65 }, // inner line
                { r: 200, m: 1.75 }, // middle line
                { r: 270, m: 2.7 }, // outer line
              ].map(({ r, m }) => (
                <polyline
                  key={r}
                  points={`${400 - r},420 400,${420 - r * m} ${400 + r},420`}
                />
              ))}
            </g>
          </svg>
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-10">
            <div>
              <div className="flex items-center gap-2">
                <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
                <span className="text-lg font-bold text-white">Talk2Doc</span>
              </div>
              <p className="mt-4 text-sm text-teal-100/80 max-w-xs">
                Secure and simple online consultations for freelance physicians— anytime, anywhere.
              </p>

              <div className="mt-5 flex items-center gap-4 text-teal-100">
                <a href="#" aria-label="X" className="hover:text-white transition-colors duration-300">
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M18.9 1.2h3.7l-8.1 9.2 9.5 12.4h-7.4l-5.8-7.6-6.7 7.6H.4l8.6-9.8L0 1.2h7.6l5.2 6.9 6.1-6.9Zm-1.3 19.5h2L6.5 3.3H4.3l13.3 17.4Z" />
                  </svg>
                </a>

                <a href="#" aria-label="LinkedIn" className="hover:text-white transition-colors duration-300">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M4.98 3.5A2.5 2.5 0 1 0 5 8.5a2.5 2.5 0 0 0 0-5ZM3 9h4v12H3V9Zm6 0h3.8v1.7h.05c.53-1 1.83-2.05 3.75-2.05C20.4 8.65 22 10.6 22 14v7h-4v-6.2c0-1.5-.03-3.4-2.07-3.4-2.07 0-2.39 1.6-2.39 3.3V21H9V9Z" />
                  </svg>
                </a>

                <a href="#" aria-label="Instagram" className="hover:text-white transition-colors duration-300">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.25.07 1.65.07 4.85s0 3.6-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.25.06-1.65.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.6 2.2 15.2 2.2 12s0-3.6.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.4 2.21 8.8 2.2 12 2.2Zm0 1.8c-3.15 0-3.5 0-4.74.07-.9.04-1.39.19-1.72.32-.43.17-.74.37-1.06.69-.32.32-.52.63-.69 1.06-.13.33-.28.82-.32 1.72C3.4 8.5 3.4 8.85 3.4 12s0 3.5.07 4.74c.04.9.19 1.39.32 1.72.17.43.37.74.69 1.06.32.32.63.52 1.06.69.33.13.82.28 1.72.32 1.24.07 1.59.07 4.74.07s3.5 0 4.74-.07c.9-.04 1.39-.19 1.72-.32.43-.17.74-.37 1.06-.69.32-.32.52-.63.69-1.06.13-.33.28-.82.32-1.72.07-1.24.07-1.59.07-4.74s0-3.5-.07-4.74c-.04-.9-.19-1.39-.32-1.72a2.85 2.85 0 0 0-.69-1.06 2.85 2.85 0 0 0-1.06-.69c-.33-.13-.82-.28-1.72-.32C15.5 4 15.15 4 12 4Zm0 3.05A4.95 4.95 0 1 1 7.05 12 4.95 4.95 0 0 1 12 7.05Zm0 8.16A3.21 3.21 0 1 0 8.79 12 3.21 3.21 0 0 0 12 15.21Zm6.3-8.36a1.16 1.16 0 1 1-1.15-1.16 1.16 1.16 0 0 1 1.15 1.16Z" />
                  </svg>
                </a>

                <a href="#" aria-label="Facebook" className="hover:text-white transition-colors duration-300">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.5 1.5-3.9 3.78-3.9 1.1 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.9h-2.34v7A10 10 0 0 0 22 12Z" />
                  </svg>
                </a>
              </div>

              <button
                onClick={scrollTop}
                className="mt-8 inline-flex items-center gap-2 rounded-full border border-teal-500/60 px-4 py-1.5 text-xs font-semibold text-teal-50 hover:bg-teal-700 hover:cursor-pointer transition-all duration-300"
              >
                <svg
                  className="w-3.5 h-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5 12l7-7 7 7" />
                </svg>
                BACK TO TOP
              </button>
            </div>

            <div className="grid grid-cols-2 gap-8">
              <div>
                <h4 className="text-sm font-semibold text-white mb-4">Site Map</h4>
                <ul className="space-y-2.5 text-sm text-teal-100/80">
                  {["Find a Doctor", "Sign Up/Log In", "Conditions", "Services", "Support Center", "FAQ"].map(
                    (l) => (
                      <li key={l}>
                        <a href="#" className="hover:text-white transition-colors">
                          {l}
                        </a>
                      </li>
                    )
                  )}
                </ul>
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white mb-4">Legal</h4>
                <ul className="space-y-2.5 text-sm text-teal-100/80">
                  {["Privacy Policy", "Terms of Service", "Cookies"].map((l) => (
                    <li key={l}>
                      <a href="#" className="hover:text-white transition-colors">
                        {l}
                      </a>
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
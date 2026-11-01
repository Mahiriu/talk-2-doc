import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Calendar,
  MapPin,
  Hospital,
  Lightbulb,
  Languages,
  GraduationCap,
  ClipboardList,
  Loader2,
  User,
  Star,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

import Footer from "../components/Footer";
import { getDoctorById, getDoctorAvailability, getDoctorRates, getDoctorReviews } from "../api/doctorAppointmentHandler";
import { getCurrentUser, getMyDeletionRequest, isAuthenticated } from "../api/authService";
import { savePendingBooking } from "../utils/pendingBooking";
import { useOpenQueues } from "../hooks/useQueue";
import { AvailableNowBadge } from "../components/QueueUI";
import { resolveMediaUrl } from "../api/axios";
import { useOnlineDoctors } from "../hooks/usePresence";
import DeletionBlockedModal from "../components/DeletionBlockedModal";
import { PresenceLabel } from "../components/PresenceBadge";
import BetaTesterBadge from "../components/BetaTesterBadge";
import { AffiliationList } from "../components/HospitalAffiliations";
import { getAffiliations } from "../utils/affiliations";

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

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const REVIEWS_PAGE_SIZE = 5;
const STAR_FILTERS = [0, 5, 4, 3, 2, 1];

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const formatPeso = (amount) => `₱${Number(amount || 0).toLocaleString()}`;

function formatReviewDate(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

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
  if (!availability || !availability.length) return { days: "No availability set", hours: "" };
  const validAvail = availability.filter((a) => a && a.day_of_week);
  if (!validAvail.length) return { days: "No availability set", hours: "" };
  const days = [...new Set(validAvail.map((a) => a.day_of_week))].sort(
    (a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b)
  );
  const isWeekdaysOnly =
    days.length === 5 && ["monday", "tuesday", "wednesday", "thursday", "friday"].every((d) => days.includes(d));
  const dayText = days.length === 7 ? "Every day" : isWeekdaysOnly ? "Monday to Friday" : days.map(capitalize).join(", ");
  const starts = validAvail.map((a) => a.start_time).filter(Boolean).sort();
  const ends = validAvail.map((a) => a.end_time).filter(Boolean).sort();
  const minStart = starts[0];
  const maxEnd = ends[ends.length - 1];
  return { days: dayText, hours: minStart && maxEnd ? `${formatTime(minStart)} - ${formatTime(maxEnd)}` : "" };
}

// Doctors without a profile picture (or whose photo URL fails to load) get a
// generic person icon instead of a photo; object-contain (rather than cover)
// keeps a real photo from being cropped inside the fixed-size box.
function DoctorPhoto({ photo, name }) {
  const [errored, setErrored] = useState(false);
  const showIcon = !photo || errored;

  return (
    <div className="w-full h-56 sm:w-36 sm:h-40 flex items-center justify-center rounded-xl bg-slate-100 flex-shrink-0 overflow-hidden">
      {showIcon ? (
        <User size={40} className="text-slate-400" />
      ) : (
        <img
          src={photo}
          alt={name}
          onError={() => setErrored(true)}
          className="w-full h-full object-contain"
        />
      )}
    </div>
  );
}

function ReviewAvatar({ name, src }) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) {
    return (
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
        style={{ background: avatarColor(name || "?"), color: "#374151" }}
      >
        {nicknNames(name || "?")}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      onError={() => setErrored(true)}
      className="h-10 w-10 shrink-0 rounded-full object-cover"
    />
  );
}

function StarRow({ rating, size = 14 }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} fill={n <= rating ? "#f59e0b" : "none"} style={{ color: n <= rating ? "#f59e0b" : "#d1d5db" }} />
      ))}
    </div>
  );
}

function CardsHeading({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-2 mb-5">
      <Icon size={20} style={{ color: Colors.green }} strokeWidth={2.2} />
      <h2 className="text-lg sm:text-xl font-semibold text-black">{children}</h2>
    </div>
  );
}

function anonymizeName(name) {
  if (!name) return "Anonymous";
  const parts = name.split(" ").filter(Boolean);
  if (parts.length === 0) return "Anonymous";
  if (parts.length === 1) return parts[0][0].toUpperCase() + ".";
  return parts[0][0].toUpperCase() + ". " + parts[parts.length - 1][0].toUpperCase() + ".";
}
export default function DoctorInfo() {
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const passedDoctor = location.state?.doctor;
  const doctorId =
    passedDoctor?.id ||
    searchParams.get("doctorId") ||
    searchParams.get("id") ||
    sessionStorage.getItem("last_viewed_doctor_id");

  const isDoctor = getCurrentUser()?.role === "doctor";
  // A signed-in patient or doctor already has the app's sidebar for getting around.
  const showFooter = !isDoctor && getCurrentUser()?.role !== "patient";
  // Online with slots left today: an "Available now" badge; Book Now then
  // offers their queue ("As soon as possible") as well as a time.
  const walkIn = useOpenQueues(doctorId ? [Number(doctorId)] : []).get(Number(doctorId));

  const [doctorDetail, setDoctorDetail] = useState(null);
  const [availability, setAvailability] = useState([]);
  const [rates, setRates] = useState([]);
  const [loading, setLoading] = useState(Boolean(doctorId));
  const [loadError, setLoadError] = useState("");
  const [reviews, setReviews] = useState([]);
  const [reviewsCount, setReviewsCount] = useState(0);
  const [deletionRequest, setDeletionRequest] = useState(null);
  const [showDeletionBlockedModal, setShowDeletionBlockedModal] = useState(false);
  const [reviewsPage, setReviewsPage] = useState(1);
  const [ratingFilter, setRatingFilter] = useState(0);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsError, setReviewsError] = useState("");

  const today = new Date();
  const viewYear = today.getFullYear();
  const viewMonth = today.getMonth();
  const rows = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  useEffect(() => {
    const user = getCurrentUser();
    if (user?.role === "patient") {
      getMyDeletionRequest()
        .then(setDeletionRequest)
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (doctorId) {
      sessionStorage.setItem("last_viewed_doctor_id", String(doctorId));
    }
  }, [doctorId]);

  useEffect(() => {
    if (!doctorId) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setLoadError("");

    Promise.all([
      getDoctorById(doctorId).catch(() => null),
      getDoctorAvailability(doctorId).catch(() => []),
      getDoctorRates(doctorId).catch(() => []),
    ])
      .then(([detail, avail, rts]) => {
        if (!active) return;
        setDoctorDetail(detail);
        setAvailability(avail ?? []);
        setRates(rts ?? []);
      })
      .catch((err) => {
        if (active) setLoadError(err.message || "Failed to load doctor information.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doctorId]);

  useEffect(() => {
    if (!doctorId) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReviewsLoading(true);
    setReviewsError("");

    getDoctorReviews(doctorId, { page: reviewsPage, rating: ratingFilter || undefined })
      .then((data) => {
        if (!active) return;
        setReviews(data?.items ?? []);
        setReviewsCount(data?.count ?? 0);
      })
      .catch((err) => {
        if (active) setReviewsError(err.message || "Failed to load reviews.");
      })
      .finally(() => {
        if (active) setReviewsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doctorId, reviewsPage, ratingFilter]);

  const reviewsTotalPages = Math.max(1, Math.ceil(reviewsCount / REVIEWS_PAGE_SIZE));

  // Activity status: the profile carries it as of page load, the poll keeps
  // it current. doctorId can be a string here (URL/sessionStorage), hence Number().
  const onlineIds = useOnlineDoctors([doctorId]);
  const doctorIsOnline = onlineIds
    ? onlineIds.has(Number(doctorId))
    : Boolean(doctorDetail ? doctorDetail.is_online : passedDoctor?.isOnline);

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
      hospitalName: doctorDetail?.hospital_name || "",
      languages: doctorDetail?.languages || "",
      affiliations: getAffiliations(doctorDetail),
      photo: doctorDetail?.profile_picture
        ? resolveMediaUrl(doctorDetail.profile_picture)
        : passedDoctor?.photo || "",
      isOnline: doctorIsOnline,
      isBetaTester: Boolean(doctorDetail?.is_beta_tester ?? passedDoctor?.isBetaTester),
    }),
    [doctorDetail, passedDoctor, doctorId, doctorIsOnline]
  );

  const handleBookNow = () => {
    if (deletionRequest && (deletionRequest.status === "pending" || deletionRequest.status === "approved")) {
      setShowDeletionBlockedModal(true);
      return;
    }
    navigate("/patient-booking", { state: { doctor } });
  };

  const cheapestRate = useMemo(() => {
    if (!rates || !rates.length) return null;
    return [...rates].filter((r) => r && r.rate_amount != null).sort((a, b) => a.rate_amount - b.rate_amount)[0] || null;
  }, [rates]);

  const availableWeekdays = useMemo(() => new Set((availability || []).map((a) => a.day_of_week)), [availability]);
  const summary = useMemo(() => summarizeAvailability(availability), [availability]);

  if (!doctorId) {
    return (
      <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
        <main className="flex-1 flex flex-col items-center justify-center gap-4 bg-slate-50 text-center px-4 py-20">
          <div className="max-w-md rounded-2xl bg-white p-8 shadow-xs border border-slate-200">
            <User size={48} className="mx-auto text-slate-400 mb-3" />
            <h2 className="text-lg font-bold text-slate-900 mb-2">No Doctor Selected</h2>
            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
              Please choose a doctor from the directory to view their credentials, schedule, and consultation rates.
            </p>
            <Link
              to="/patient-overview"
              className="inline-flex items-center justify-center rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 transition"
            >
              Browse Doctors Directory
            </Link>
          </div>
        </main>
        {showFooter && <Footer />}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">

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
                <DoctorPhoto photo={doctor.photo} name={doctor.name} />

                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h1 className="text-xl font-bold">{doctor.name}</h1>
                    {doctor.isBetaTester && <BetaTesterBadge />}
                    <PresenceLabel online={doctor.isOnline} />
                  </div>
                  {doctor.isBetaTester && (
                    <p className="mt-0.5 text-xs text-slate-500">This doctor is helping test Talk2Doc during its beta.</p>
                  )}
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
                    <p className="text-xs text-slate-400">
                      {cheapestRate?.duration_minutes ? `Fee (${cheapestRate.duration_minutes} mins)` : "Fee"}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm font-medium">{summary.days}</p>
                    <p className="text-xs text-slate-400">{summary.hours}</p>
                  </div>
                </div>
              )}

              {!isDoctor && walkIn && (
                <div className="mb-3 flex justify-end">
                  <AvailableNowBadge spotsLeft={walkIn.spots_left} estimatedWaitMinutes={walkIn.estimated_wait_minutes} />
                </div>
              )}
              {!isDoctor && (
                <div className="mt-auto flex flex-wrap justify-end gap-2 self-end">
                  {/* Logged-out visitors can create an account first; the
                      doctor is remembered so logging in continues to booking. */}
                  {!isAuthenticated() && (
                    <button
                      type="button"
                      onClick={() => {
                        savePendingBooking(doctor);
                        navigate("/patient-register");
                      }}
                      className="rounded-lg border bg-white px-5 py-2 text-sm font-semibold cursor-pointer transition-colors hover:bg-slate-50"
                      style={{ borderColor: Colors.blue, color: Colors.blue }}
                    >
                      Sign Up
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleBookNow}
                    className="rounded-lg px-5 py-2 text-sm font-semibold cursor-pointer text-white transition-all duration-300"
                    style={{ backgroundColor: Colors.blue }}
                    onMouseOver={(e) => (e.currentTarget.style.backgroundColor = Colors.blueHover)}
                    onMouseOut={(e) => (e.currentTarget.style.backgroundColor = Colors.blue)}
                  >
                    Book Now
                  </button>
                </div>
              )}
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
                        const cellDate = day ? new Date(viewYear, viewMonth, day) : null;
                        const todayStart = new Date();
                        todayStart.setHours(0, 0, 0, 0);
                        const isPast = cellDate ? cellDate < todayStart : false;
                        
                        const isAvailableDay = day && availableWeekdays.has(dayNameFor(viewYear, viewMonth, day));
                        const available = isAvailableDay && !isPast;
                        
                        return (
                          <td
                            key={ci}
                            className="py-2.5"
                            style={{
                              color: !day ? "transparent" : available ? Colors.greenDeep : Colors.faint,
                              fontWeight: available ? 600 : 400,
                              textDecoration: day && !available ? "line-through" : "none",
                              opacity: isPast ? 0.5 : 1,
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

              {/* Every hospital the doctor practices at, primary first. */}
              {doctor.affiliations.length > 0 && (
                <div className="flex items-start gap-2 text-sm">
                  <Hospital size={16} className="mt-0.5 flex-shrink-0" style={{ color: Colors.green }} />
                  <div className="min-w-0">
                    <p className="mb-2 font-semibold">
                      {doctor.affiliations.length > 1 ? "Hospital affiliations:" : "Hospital / Clinic:"}
                    </p>
                    <AffiliationList affiliations={doctor.affiliations} mutedColor={Colors.muted} />
                  </div>
                </div>
              )}

              {doctor.languages && (
                <div className="flex items-start gap-2 text-sm">
                  <Languages size={16} className="mt-0.5 flex-shrink-0" style={{ color: Colors.green }} />
                  <p>
                    <span className="font-semibold">Languages:</span>{" "}
                    <span style={{ color: Colors.muted }}>{doctor.languages}</span>
                  </p>
                </div>
              )}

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

          {/* Reviews */}
          <section className="mt-10">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Star size={20} style={{ color: Colors.green }} strokeWidth={2.2} />
                <h2 className="text-lg sm:text-xl font-semibold text-black">Reviews</h2>
              </div>
              {doctorDetail?.review_count > 0 && (
                <div className="flex items-center gap-1.5 text-sm">
                  <Star size={16} fill="#f59e0b" style={{ color: "#f59e0b" }} />
                  <span className="font-semibold">{doctorDetail.review_average?.toFixed(1)}</span>
                  <span className="text-slate-400">
                    ({doctorDetail.review_count} review{doctorDetail.review_count === 1 ? "" : "s"})
                  </span>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6">
              <div className="mb-5 flex flex-wrap gap-2">
                {STAR_FILTERS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setRatingFilter(n);
                      setReviewsPage(1);
                    }}
                    className="rounded-full border px-3 py-1.5 text-xs font-medium transition"
                    style={
                      ratingFilter === n
                        ? { background: Colors.green, borderColor: Colors.green, color: "white" }
                        : { borderColor: "#e2e8f0", color: Colors.muted }
                    }
                  >
                    {n === 0 ? "All" : `${n} ★`}
                  </button>
                ))}
              </div>

              {reviewsError && (
                <p className="mb-4 text-sm" style={{ color: "#e23d3d" }}>
                  {reviewsError}
                </p>
              )}

              {reviewsLoading ? (
                <p className="py-8 text-center text-sm" style={{ color: Colors.muted }}>
                  Loading reviews…
                </p>
              ) : reviews.length ? (
                <div className="divide-y divide-slate-100">
                  {reviews.map((r) => {
                    const reviewerName = r.display_mode === "anonymous" ? "Anonymous" : anonymizeName(r.patient_name);
                    return (
                      <div key={r.id} className="py-4 first:pt-0 last:pb-0">
                        <div className="flex items-start gap-3">
                          <ReviewAvatar
                            name={reviewerName}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                              <p className="truncate text-sm font-semibold">{reviewerName}</p>
                              <p className="shrink-0 text-xs text-slate-400">{formatReviewDate(r.created_at)}</p>
                            </div>
                            <StarRow rating={r.rating} />
                            {r.comment ? (
                              <p className="mt-1.5 text-sm leading-relaxed" style={{ color: Colors.muted }}>
                                {r.comment}
                              </p>
                            ) : (
                              <p className="mt-1.5 text-sm italic" style={{ color: Colors.faint }}>
                                No comment left.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-8 text-center text-sm" style={{ color: Colors.muted }}>
                  {ratingFilter ? `No ${ratingFilter}-star reviews yet.` : "No reviews yet."}
                </p>
              )}

              {reviewsCount > REVIEWS_PAGE_SIZE && (
                <div
                  className="mt-5 flex items-center justify-between border-t pt-4 text-sm"
                  style={{ color: Colors.muted, borderColor: "#eef0f2" }}
                >
                  <button
                    type="button"
                    onClick={() => setReviewsPage((p) => Math.max(1, p - 1))}
                    disabled={reviewsPage <= 1}
                    className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
                  >
                    <ChevronLeft size={16} />
                    Prev
                  </button>
                  <span>
                    Page {reviewsPage} of {reviewsTotalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReviewsPage((p) => Math.min(reviewsTotalPages, p + 1))}
                    disabled={reviewsPage >= reviewsTotalPages}
                    className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      <DeletionBlockedModal
        open={showDeletionBlockedModal}
        onClose={() => setShowDeletionBlockedModal(false)}
        scheduledDate={deletionRequest?.scheduled_deletion_date}
      />

      {showFooter && <Footer />}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  MessageCircleMore,
  Bell,
  CircleUserRound,
  Menu,
  X,
  VenusAndMars,
  HeartHandshake,
  CalendarDays,
  MapPin,
  Phone,
  Mail,
  Stethoscope,
  KeyRound,
  CalendarClock,
  Search,
  Clock,
  Video,
  FilePlus2,
  Pencil,
  Camera,
} from "lucide-react";

import Logo from "../assets/logo.png";
import { getCurrentUser, isAuthenticated, saveUser } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { getPatientAppointments } from "../api/patientAppointmentHandler";
import { getDoctorById } from "../api/doctorAppointmentHandler";
import { listMyEmr, listPrescriptions } from "../api/emrHandler";
import {
  getMyPatientProfile,
  updateMyPatientProfile,
  uploadMyPatientPhoto,
} from "../api/patientProfileHandler";
import ProfileMenu from "../components/ProfileMenu";
import PhotoCropModal, { useFilePreview } from "../components/PhotoCropModal";

function PatientHistoryIcon({ size = 24, color = "currentColor", ...props }) {
  return (
    <svg width={size} height={size} viewBox="0 0 25 25" fill="none" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path d="M12.5003 9.37498C14.5139 9.37498 16.1462 7.74268 16.1462 5.72915C16.1462 3.71561 14.5139 2.08331 12.5003 2.08331C10.4868 2.08331 8.85449 3.71561 8.85449 5.72915C8.85449 7.74268 10.4868 9.37498 12.5003 9.37498Z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.0835 21.3541C2.0835 16.7515 6.28089 13.0208 11.4585 13.0208" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.7085 22.3958C20.2973 22.3958 22.396 20.2971 22.396 17.7083C22.396 15.1195 20.2973 13.0208 17.7085 13.0208C15.1197 13.0208 13.021 15.1195 13.021 17.7083C13.021 20.2971 15.1197 22.3958 17.7085 22.3958Z" stroke={color} strokeWidth="2" />
      <path d="M17.1875 16.1458V18.2291H19.2708" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

const Colors = {
  headerBg: "#d9ebef",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  fieldBg: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  greenCard: "#e7f8ee",
  greenCardBorder: "#c8ecd7",
  blue: "#658fea",
  blueHover: "#5179de",
};

const navItems = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/patient-dashboard" },
  { key: "appointments", label: "My Appointments", Icon: PatientHistoryIcon, to: "/patient-dashboard" },
  { key: "messages", label: "Messages", Icon: MessageCircleMore },
  { key: "alerts", label: "Notifications", Icon: Bell },
  { key: "profile", label: "Profile", Icon: CircleUserRound, active: true },
];

const TABS = [
  { key: "account", label: "Account" },
  { key: "doctor", label: "My Doctor" },
  { key: "prescription", label: "Prescription" },
  { key: "labtest", label: "Lab Test" },
  { key: "notes", label: "Other notes" },
];

function nicknames(name) {
  const parts = name.split(" ").filter((p) => !p.includes(".") && p.length > 1);
  const pick = parts.length ? parts : name.split(" ");
  return pick.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

// Keeps the first 2 and last 5 digits visible, masks the rest — mirrors the
// masked display in the mobile mockup so a phone number isn't shown in full.
function maskPhone(phone) {
  if (!phone) return "";
  const digits = phone.replace(/\s/g, "");
  if (digits.length <= 7) return digits;
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 7)}${digits.slice(-5)}`;
}

function formatBirthdate(dob) {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return dob;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function formatAppointment(date) {
  if (!date || Number.isNaN(date.getTime())) return null;
  return {
    date: date.toLocaleDateString("en-US", { month: "long", day: "numeric" }),
    time: date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  };
}

// The API returns schedule_date + schedule_time as separate fields (no
// combined timestamp), so every place that needs "when" combines them here.
function appointmentDateTime(a) {
  if (!a?.schedule_date) return null;
  const d = new Date(`${a.schedule_date}T${a.schedule_time || "00:00:00"}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function FieldRow({ icon: Icon, label, value }) {
  return (
    <div
      className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
      style={{ background: Colors.fieldBg }}
    >
      <span className="flex shrink-0 items-center gap-2 text-xs font-medium" style={{ color: Colors.textMute }}>
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          style={{ background: Colors.greenTint, color: Colors.green }}
        >
          <Icon size={12} />
        </span>
        {label}
      </span>
      <span className="min-w-0 truncate text-right text-sm font-semibold" style={{ color: Colors.textDark }}>
        {value || "Not provided yet"}
      </span>
    </div>
  );
}

// Shared full-width card used by the My Doctor / Prescription / Lab Test /
// Other Notes tabs: a title + search row on top, a divided list (or the
// empty state) below.
function ListPanel({ title, search, onSearch, isEmpty, children }) {
  return (
    <div className="rounded-2xl border bg-white" style={{ borderColor: Colors.cardBorder }}>
      <div
        className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        style={{ borderColor: Colors.cardBorder }}
      >
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          {title}
        </h2>
        <div className="relative w-full sm:w-64">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
          <input
            value={search}
            onChange={onSearch}
            placeholder="Search"
            className="w-full rounded-full border bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
            style={{ borderColor: Colors.cardBorder }}
          />
        </div>
      </div>
      <div className={isEmpty ? "" : "divide-y"} style={{ borderColor: Colors.cardBorder }}>
        {children}
      </div>
      {isEmpty && <div className="h-14 border-t" style={{ borderColor: Colors.cardBorder }} />}
    </div>
  );
}

function EmptyPanelState({ message }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <FilePlus2 size={36} style={{ color: Colors.green }} />
      <p className="max-w-xs text-sm" style={{ color: Colors.textDark }}>
        {message}
      </p>
      <Link to="/patient-overview" className="text-sm font-medium" style={{ color: Colors.blue }}>
        Find a doctor?
      </Link>
    </div>
  );
}

function PanelLoading() {
  return (
    <p className="py-16 text-center text-sm" style={{ color: Colors.textMute }}>
      Loading…
    </p>
  );
}

function DoctorRow({ doctor, info }) {
  const dateLabel = info.date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const timeLabel = info.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const photoUrl = doctor?.profile_picture ? resolveMediaUrl(doctor.profile_picture) : "";
  const name = doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}`.trim() : "Doctor";

  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 items-center gap-3">
        {photoUrl ? (
          <img src={photoUrl} alt={name} className="h-11 w-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
            style={{ background: avatarColor(name), color: "#374151" }}
          >
            {nicknames(name)}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
            {name}
          </p>
          <p className="truncate text-xs" style={{ color: Colors.textMute }}>
            {doctor?.specialization || "General Medicine"}
          </p>
          {info.appointment.consultation_type && (
            <p className="truncate text-xs" style={{ color: Colors.textMute }}>
              {info.appointment.consultation_type}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-6">
        <div className="text-xs" style={{ color: Colors.textMute }}>
          <p className="flex items-center gap-1.5">
            <CalendarDays size={13} />
            {info.isUpcoming ? "Next consultation is on " : "Last consultation was on "}
            {dateLabel}
          </p>
          <p className="mt-1 flex items-center gap-1.5">
            <Clock size={13} />
            {timeLabel}
          </p>
        </div>
        <button
          type="button"
          disabled={!info.joinable}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed"
          style={{ background: info.joinable ? Colors.blue : "#9ca3af" }}
        >
          <Video size={13} />
          Join Call
        </button>
      </div>
    </div>
  );
}

function PrescriptionRow({ prescription }) {
  const meta = [prescription.dosage, prescription.frequency, prescription.duration].filter(Boolean).join(" • ");
  return (
    <div className="flex flex-col gap-1 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
          {prescription.medication_name}
        </p>
        <p className="shrink-0 text-xs" style={{ color: Colors.textMute }}>
          {new Date(prescription.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
        </p>
      </div>
      {meta && (
        <p className="text-xs" style={{ color: Colors.textMute }}>
          {meta}
        </p>
      )}
      {prescription.instructions && (
        <p className="text-xs" style={{ color: Colors.textMute }}>
          {prescription.instructions}
        </p>
      )}
    </div>
  );
}

function NoteRow({ note }) {
  return (
    <div className="flex flex-col gap-1 p-4 sm:p-5">
      <p className="text-xs font-semibold" style={{ color: Colors.textMute }}>
        {new Date(note.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
      </p>
      <p className="text-sm" style={{ color: Colors.textDark }}>
        {note.text}
      </p>
    </div>
  );
}

function EditProfileModal({ profile, onClose, onSaved }) {
  const [form, setForm] = useState({
    first_name: profile?.first_name || "",
    last_name: profile?.last_name || "",
    email: profile?.email || "",
    gender: profile?.gender || "",
    address: profile?.address || "",
    phone: profile?.phone || "",
    date_of_birth: profile?.date_of_birth || "",
  });
  const [photoFile, setPhotoFile] = useState(null);
  const [rawPhotoFile, setRawPhotoFile] = useState(null);
  const photoPreview = useFilePreview(photoFile);
  const fileInputRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.first_name.trim() || !form.last_name.trim() || !form.email.trim()) {
      setError("First name, last name, and email are required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (photoFile) {
        await uploadMyPatientPhoto(photoFile);
      }
      const updated = await updateMyPatientProfile({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim(),
        gender: form.gender,
        address: form.address,
        phone: form.phone,
        date_of_birth: form.date_of_birth || null,
      });
      onSaved(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-gray-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";
  const labelClass = "mb-1 block text-xs font-semibold text-gray-600";

  const currentPhoto = photoPreview || resolveMediaUrl(profile?.profile_picture);
  const previewName = `${form.first_name} ${form.last_name}`.trim() || "Patient";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-8">
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold" style={{ color: Colors.textDark }}>
            Edit Profile
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>

        <div className="mb-5 flex items-center gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Change profile photo"
            className="relative h-20 w-20 shrink-0"
          >
            <span className="block h-20 w-20 overflow-hidden rounded-full border border-dashed border-gray-300 bg-gray-50">
              {currentPhoto ? (
                <img src={currentPhoto} alt="Profile preview" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center" style={{ background: avatarColor(previewName), color: "#374151" }}>
                  {nicknames(previewName)}
                </span>
              )}
            </span>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white" style={{ background: Colors.blue, color: "white" }}>
              <Camera size={13} />
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              setRawPhotoFile(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />
          <p className="text-xs" style={{ color: Colors.textMute }}>
            Click the photo to upload a new one. You'll be able to zoom and reposition it before saving.
          </p>
        </div>

        {rawPhotoFile && (
          <PhotoCropModal
            file={rawPhotoFile}
            accentColor={Colors.green}
            borderColor={Colors.cardBorder}
            onCancel={() => setRawPhotoFile(null)}
            onConfirm={(cropped) => {
              setPhotoFile(cropped);
              setRawPhotoFile(null);
            }}
          />
        )}

        <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>First Name</label>
            <input className={inputClass} value={form.first_name} onChange={set("first_name")} />
          </div>
          <div>
            <label className={labelClass}>Last Name</label>
            <input className={inputClass} value={form.last_name} onChange={set("last_name")} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Email</label>
            <input type="email" className={inputClass} value={form.email} onChange={set("email")} />
          </div>
          <div>
            <label className={labelClass}>Gender</label>
            <select className={inputClass} value={form.gender} onChange={set("gender")}>
              <option value="">Select…</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Birthdate</label>
            <input type="date" className={inputClass} value={form.date_of_birth || ""} onChange={set("date_of_birth")} />
          </div>
          <div>
            <label className={labelClass}>Mobile Number</label>
            <input className={inputClass} value={form.phone} onChange={set("phone")} />
          </div>
          <div>
            <label className={labelClass}>Address</label>
            <input className={inputClass} value={form.address} onChange={set("address")} />
          </div>
        </div>

        {error && (
          <p className="mt-4 text-sm" style={{ color: "#dc2626" }}>
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: Colors.cardBorder }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            style={{ background: Colors.blue }}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PatientProfile() {
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState(false);
  const [tab, setTab] = useState("account");
  const [inviteCode, setInviteCode] = useState("");
  const [search, setSearch] = useState("");

  const [appointments, setAppointments] = useState([]);
  const [loadingAppt, setLoadingAppt] = useState(true);

  const [emrList, setEmrList] = useState([]);
  const [loadingEmr, setLoadingEmr] = useState(true);

  const [prescriptions, setPrescriptions] = useState([]);
  const [loadingPrescriptions, setLoadingPrescriptions] = useState(true);

  const [doctorsById, setDoctorsById] = useState({});
  const [loadingDoctors, setLoadingDoctors] = useState(true);

  const [profile, setProfile] = useState(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { state: { from: "/patient-profile" } });
    }
  }, [navigate]);

  useEffect(() => {
    let active = true;
    getMyPatientProfile()
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getPatientAppointments()
      .then((data) => {
        if (active) setAppointments(data ?? []);
      })
      .catch(() => {
        if (active) setAppointments([]);
      })
      .finally(() => {
        if (active) setLoadingAppt(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    listMyEmr()
      .then((data) => {
        if (active) setEmrList(data ?? []);
      })
      .catch(() => {
        if (active) setEmrList([]);
      })
      .finally(() => {
        if (active) setLoadingEmr(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Prescriptions live one level below each EMR, so this is a second wave
  // that only starts once the EMR list resolves — but every EMR is fetched
  // in parallel (Promise.all), not one-by-one, so it stays a single round
  // trip's worth of latency regardless of how many EMRs there are. Nothing
  // to fetch when there are no EMRs, so the "still loading" state below is
  // derived rather than set synchronously for that case.
  useEffect(() => {
    if (!emrList.length) return;
    let active = true;
    Promise.all(emrList.map((e) => listPrescriptions(e.id).catch(() => [])))
      .then((lists) => {
        if (!active) return;
        const flat = lists.flat();
        flat.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        setPrescriptions(flat);
      })
      .finally(() => {
        if (active) setLoadingPrescriptions(false);
      });
    return () => {
      active = false;
    };
  }, [emrList]);

  const prescriptionsLoading = loadingEmr || (emrList.length > 0 && loadingPrescriptions);

  const user = profile || getCurrentUser();
  const displayName = user ? `${user.first_name} ${user.last_name}`.trim() : "Patient";
  const photoUrl = user?.profile_picture ? resolveMediaUrl(user.profile_picture) : "";

  const nextAppointment = useMemo(() => {
    const now = new Date();
    const upcoming = appointments
      .map((a) => ({ a, date: appointmentDateTime(a) }))
      .filter((x) => x.date && x.date >= now)
      .sort((x, y) => x.date - y.date);
    return upcoming[0]?.a ?? null;
  }, [appointments]);

  const appt = useMemo(
    () => (nextAppointment ? formatAppointment(appointmentDateTime(nextAppointment)) : null),
    [nextAppointment]
  );

  // One row per doctor the patient has ever had an appointment with: the
  // soonest upcoming visit if there is one, otherwise the most recent past
  // visit — this is what "My Doctor" lists.
  const doctorSummaries = useMemo(() => {
    const now = new Date();
    const byDoctor = new Map();
    appointments.forEach((a) => {
      const date = appointmentDateTime(a);
      if (!date) return;
      const isUpcoming = date >= now;
      const existing = byDoctor.get(a.doctor_id);
      if (!existing) {
        byDoctor.set(a.doctor_id, { appointment: a, date, isUpcoming });
      } else if (isUpcoming && (!existing.isUpcoming || date < existing.date)) {
        byDoctor.set(a.doctor_id, { appointment: a, date, isUpcoming });
      } else if (!isUpcoming && !existing.isUpcoming && date > existing.date) {
        byDoctor.set(a.doctor_id, { appointment: a, date, isUpcoming });
      }
    });
    return Array.from(byDoctor.entries())
      .map(([doctorId, info]) => ({
        doctorId,
        ...info,
        joinable: info.isUpcoming && Math.abs(info.date.getTime() - now.getTime()) <= 15 * 60 * 1000,
      }))
      .sort((x, y) => (x.isUpcoming === y.isUpcoming ? x.date - y.date : x.isUpcoming ? -1 : 1));
  }, [appointments]);

  // Only kicks off once there's actually something to look up; the "still
  // loading" state below is derived instead of set synchronously for the
  // empty case, so this effect never needs to setState outside a promise
  // callback.
  useEffect(() => {
    if (!doctorSummaries.length) return;
    let active = true;
    Promise.all(doctorSummaries.map(({ doctorId }) => getDoctorById(doctorId).catch(() => null)))
      .then((list) => {
        if (!active) return;
        const map = {};
        doctorSummaries.forEach(({ doctorId }, i) => {
          if (list[i]) map[doctorId] = list[i];
        });
        setDoctorsById(map);
      })
      .finally(() => {
        if (active) setLoadingDoctors(false);
      });
    return () => {
      active = false;
    };
  }, [doctorSummaries]);

  const doctorsLoading = loadingAppt || (doctorSummaries.length > 0 && loadingDoctors);

  const notesList = useMemo(
    () =>
      emrList
        .filter((e) => e.notes && e.notes.trim())
        .map((e) => ({ id: e.id, text: e.notes, date: e.updated_at || e.created_at }))
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [emrList]
  );

  const q = search.trim().toLowerCase();
  const filteredDoctorSummaries = doctorSummaries.filter(({ doctorId }) => {
    if (!q) return true;
    const d = doctorsById[doctorId];
    const haystack = `${d?.first_name || ""} ${d?.last_name || ""} ${d?.specialization || ""}`.toLowerCase();
    return haystack.includes(q);
  });
  const filteredPrescriptions = prescriptions.filter(
    (p) => !q || `${p.medication_name} ${p.instructions}`.toLowerCase().includes(q)
  );
  const filteredNotes = notesList.filter((n) => !q || n.text.toLowerCase().includes(q));

  const handleTabChange = (key) => {
    setTab(key);
    setSearch("");
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      {/* ===================== HEADER ===================== */}
      <header className="relative w-full" style={{ background: Colors.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/">
            <LogoDisplay />
          </Link>

          <div className="hidden items-center gap-4 sm:flex">
            {navItems.map(({ key, Icon, active, to }) => {
              const icon = (
                <Icon key={key} size={18} className={`cursor-pointer ${active ? "text-slate-900" : "text-teal-500"}`} />
              );
              return to ? (
                <Link key={key} to={to}>
                  {icon}
                </Link>
              ) : (
                icon
              );
            })}
            <ProfileMenu name={displayName} photoUrl={photoUrl} />
          </div>

          <div className="flex items-center gap-3 sm:hidden">
            <ProfileMenu name={displayName} photoUrl={photoUrl} />
            <button
              type="button"
              onClick={() => setOpenMenu((v) => !v)}
              aria-label={openMenu ? "Close menu" : "Open menu"}
              aria-expanded={openMenu}
              className="text-slate-700"
            >
              {openMenu ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {openMenu && (
          <div
            className="absolute right-4 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2 shadow-lg sm:hidden"
            style={{ border: `1px solid ${Colors.cardBorder}` }}
          >
            {navItems.map(({ key, label, Icon, active, to }) => {
              const content = (
                <>
                  <Icon size={18} />
                  {label}
                </>
              );
              const className = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-slate-50";
              const style = { color: active ? Colors.textDark : "#14b8a6" };
              return to ? (
                <Link key={key} to={to} onClick={() => setOpenMenu(false)} className={className} style={style}>
                  {content}
                </Link>
              ) : (
                <button key={key} type="button" onClick={() => setOpenMenu(false)} className={className} style={style}>
                  {content}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* ===================== MAIN ===================== */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* Mobile heading + tabs */}
        <h1 className="mb-4 text-lg font-bold sm:hidden">Profile</h1>
        <div className="mb-5 flex gap-5 overflow-x-auto border-b sm:hidden" style={{ borderColor: Colors.cardBorder }}>
          {TABS.map((t) => {
            const isActive = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleTabChange(t.key)}
                className="shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition"
                style={{
                  color: isActive ? Colors.blue : Colors.textMute,
                  borderBottom: isActive ? `2px solid ${Colors.blue}` : "2px solid transparent",
                  marginBottom: "-1px",
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Desktop heading + tabs */}
        <div className="mb-6 hidden items-baseline gap-6 border-b sm:flex" style={{ borderColor: Colors.cardBorder }}>
          <h1 className="pb-3 text-lg font-bold">
            MY<span style={{ color: Colors.green }}>Profile</span>
          </h1>
          <div className="flex items-baseline gap-6">
            {TABS.map((t) => {
              const isActive = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => handleTabChange(t.key)}
                  className="pb-3 text-sm font-medium transition"
                  style={{
                    color: isActive ? Colors.blue : Colors.textMute,
                    borderBottom: isActive ? `2px solid ${Colors.blue}` : "2px solid transparent",
                    marginBottom: "-1px",
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {tab === "account" ? (
          <div className="flex flex-col gap-5 lg:grid lg:grid-cols-3">
            {/* Profile card */}
            <div className="relative rounded-2xl bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
              <div className="group absolute right-4 top-4 sm:right-5 sm:top-5">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label="Edit Profile"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm transition active:scale-95"
                  style={{ background: Colors.green }}
                >
                  <Pencil size={15} />
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                  style={{ background: Colors.textDark }}
                >
                  Edit Profile
                </span>
              </div>

              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName}
                  className="mx-auto h-28 w-28 rounded-full object-cover sm:mx-auto sm:h-44 sm:w-44 sm:rounded-2xl"
                />
              ) : (
                <span
                  className="mx-auto flex h-28 w-28 items-center justify-center rounded-full text-2xl font-semibold sm:mx-auto sm:h-44 sm:w-44 sm:rounded-2xl"
                  style={{ background: avatarColor(displayName), color: "#374151" }}
                >
                  {nicknames(displayName)}
                </span>
              )}

              <h2 className="mt-4 text-center text-lg font-bold">{displayName}</h2>

              <div className="mt-5 space-y-3">
                <FieldRow icon={VenusAndMars} label="Gender" value={user?.gender} />
                <FieldRow icon={HeartHandshake} label="Status" value={user?.status} />
                <FieldRow icon={CalendarDays} label="Birthdate" value={formatBirthdate(user?.date_of_birth)} />
                <FieldRow icon={MapPin} label="Address" value={user?.address} />
                <FieldRow icon={Phone} label="Mobile Number" value={maskPhone(user?.phone)} />
                <FieldRow icon={Mail} label="Email" value={user?.email} />
              </div>
            </div>

            {/* Sidebar cards */}
            <div className="flex flex-wrap gap-3 lg:flex lg:flex-col lg:gap-4">
              <Link
                to="/patient-overview"
                className="order-3 flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-white shadow-sm transition hover:brightness-95 lg:order-1"
                style={{ background: Colors.blue }}
              >
                <div>
                  <p className="text-sm font-semibold">Find a doctor?</p>
                  <p className="text-xs text-white/80">Browse specialists near you</p>
                </div>
                <Stethoscope size={28} className="shrink-0 text-white/90" />
              </Link>

              <div
                className="order-1 basis-[calc(50%-0.375rem)] rounded-2xl p-4 shadow-sm lg:order-2 lg:w-full lg:basis-auto"
                style={{ background: Colors.greenCard, border: `1px solid ${Colors.greenCardBorder}` }}
              >
                <div className="mb-2 flex items-center gap-2">
                  <KeyRound size={16} style={{ color: Colors.green }} />
                  <p className="text-xs font-semibold" style={{ color: Colors.green }}>
                    Invite Code
                  </p>
                </div>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Input Code Manually"
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs outline-none"
                  style={{ borderColor: Colors.greenCardBorder, color: Colors.textDark }}
                />
              </div>

              <div
                className="order-2 basis-[calc(50%-0.375rem)] rounded-2xl p-4 shadow-sm lg:order-3 lg:w-full lg:basis-auto"
                style={{ background: Colors.greenCard, border: `1px solid ${Colors.greenCardBorder}` }}
              >
                <div className="mb-2 flex items-center gap-2">
                  <CalendarClock size={16} style={{ color: Colors.green }} />
                  <p className="text-xs font-semibold" style={{ color: Colors.green }}>
                    Next Appointment
                  </p>
                </div>
                {loadingAppt ? (
                  <p className="text-xs" style={{ color: Colors.textMute }}>
                    Loading…
                  </p>
                ) : appt ? (
                  <p className="text-sm font-bold" style={{ color: Colors.textDark }}>
                    {appt.date}, {appt.time}
                  </p>
                ) : (
                  <p className="text-xs" style={{ color: Colors.textMute }}>
                    No upcoming appointment
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {tab === "doctor" && (
              <ListPanel
                title="My Doctor"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!doctorsLoading && filteredDoctorSummaries.length === 0}
              >
                {doctorsLoading ? (
                  <PanelLoading />
                ) : filteredDoctorSummaries.length ? (
                  filteredDoctorSummaries.map(({ doctorId, ...info }) => (
                    <DoctorRow key={doctorId} doctor={doctorsById[doctorId]} info={info} />
                  ))
                ) : (
                  <EmptyPanelState message="You don't have a doctor yet. Consult one and they'll appear here." />
                )}
              </ListPanel>
            )}

            {tab === "prescription" && (
              <ListPanel
                title="Prescription"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!prescriptionsLoading && filteredPrescriptions.length === 0}
              >
                {prescriptionsLoading ? (
                  <PanelLoading />
                ) : filteredPrescriptions.length ? (
                  filteredPrescriptions.map((p) => <PrescriptionRow key={p.id} prescription={p} />)
                ) : (
                  <EmptyPanelState message="You don't have any prescriptions yet. Consult a doctor first and they'll appear here." />
                )}
              </ListPanel>
            )}

            {tab === "labtest" && (
              <ListPanel title="Lab Test" search={search} onSearch={(e) => setSearch(e.target.value)} isEmpty>
                <EmptyPanelState message="You don't have any lab tests yet. Consult a doctor first and they'll appear here." />
              </ListPanel>
            )}

            {tab === "notes" && (
              <ListPanel
                title="Other Notes"
                search={search}
                onSearch={(e) => setSearch(e.target.value)}
                isEmpty={!loadingEmr && filteredNotes.length === 0}
              >
                {loadingEmr ? (
                  <PanelLoading />
                ) : filteredNotes.length ? (
                  filteredNotes.map((n) => <NoteRow key={n.id} note={n} />)
                ) : (
                  <EmptyPanelState message="You don't have any notes yet. Consult a doctor first and they'll appear here." />
                )}
              </ListPanel>
            )}
          </>
        )}
      </main>

      {editing && (
        <EditProfileModal
          profile={user}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setProfile(updated);
            saveUser({
              ...getCurrentUser(),
              first_name: updated.first_name,
              last_name: updated.last_name,
              email: updated.email,
              gender: updated.gender,
              address: updated.address,
              phone: updated.phone,
              date_of_birth: updated.date_of_birth,
              profile_picture: updated.profile_picture,
            });
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Users,
  Star,
  Hourglass,
  BadgeCheck,
  Camera,
  Pencil,
  X,
  CalendarClock,
  FileText,
  ChevronDown,
  Check,
  Plus,
  Trash2,
} from "lucide-react";

import { getCurrentUser, saveUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { resolveMediaUrl } from "../api/axios";
import { getLicenseStatus, isValidLicenseNumber } from "../utils/validators";
import { PH_REGIONS } from "../utils/phRegions";
import { getAffiliations, MAX_AFFILIATIONS } from "../utils/affiliations";
import { LANGUAGES, parseLanguages, joinLanguages } from "../constants/languages";
import { TELEHEALTH_SPECIALIZATIONS, parseSpecializations, joinSpecializations } from "../utils/specializations";
import {
  getMyDoctorProfile,
  updateMyDoctorProfile,
  saveMyAffiliations,
  getHospitalSuggestions,
  uploadMyDoctorPhoto,
  getMyAvailability,
  getMyLicenses,
  getMyVerificationDocuments,
  uploadVerificationDocument,
  submitForVerification,
  getMyVerificationHistory,
} from "../api/doctorProfileHandler";
import PhotoCropModal, { useFilePreview } from "../components/PhotoCropModal";
import RenewLicenseModal from "../components/RenewLicenseModal";
import WhatYouCanDoCard from "../components/WhatYouCanDoCard";
import BetaTesterBadge from "../components/BetaTesterBadge";
import ImageLightboxModal from "../components/ImageLightboxModal";
import VerificationStepsCard from "../components/VerificationStepsCard";
import SubmittedToast from "../components/SubmittedToast";
import { AffiliationList } from "../components/HospitalAffiliations";
import { useTheme } from "../hooks/useTheme";
import { useClickOutside } from "../hooks/useClickOutside";
import { ID_DOCUMENT_TYPES } from "../constants/verification";
import { getVerificationSteps } from "../utils/verificationSteps";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp)$/i;
const isImageFile = (name) => Boolean(name && IMAGE_EXTENSIONS.test(name));

const DocDash = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  danger: "#dc2626",
};

// Fixed categorical order, validated for CVD-safety (see dataviz skill).
// "Others" always takes the neutral gray, never a generated hue.
const REASON_COLORS = ["#2a78d6", "#1baf7a", "#eda100", "#008300", "#4a3aa7"];
const OTHERS_COLOR = "#c3c2b7";
// The same chart in dark mode: one hue, magenta, stepped from bright to deep
// so the biggest reason is the brightest (the list beside it names each one,
// so identity never rests on the shade alone). Sits on the gray chart
// container, t2d-chart-card.
const REASON_COLORS_DARK = ["#fcc2e3", "#f799cf", "#f06fb9", "#e545a3", "#d1338f"];
const OTHERS_COLOR_DARK = "#8a94a6";

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function accountAgeLabel(memberSince) {
  if (!memberSince) return "—";
  const start = new Date(memberSince);
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  if (now.getDate() < start.getDate()) months -= 1;
  months = Math.max(months, 0);
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  if (years >= 1) return `${years} yr${years > 1 ? "s" : ""}${remMonths ? ` ${remMonths} mo` : ""}`;
  if (months >= 1) return `${months} mo${months > 1 ? "s" : ""}`;
  return "New";
}

const WEEKDAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function formatTime(hhmmss) {
  if (!hhmmss) return "";
  const [h, m] = hhmmss.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// Mirrors the day/hour summary shown to patients on the booking pages, so a
// doctor sees their schedule reflected the same way here after saving it.
function summarizeSchedule(slots) {
  if (!slots.length) return null;
  const days = [...new Set(slots.map((s) => s.day_of_week))].sort(
    (a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b)
  );
  const isWeekdaysOnly =
    days.length === 5 && ["monday", "tuesday", "wednesday", "thursday", "friday"].every((d) => days.includes(d));
  const dayText = days.length === 7 ? "Every day" : isWeekdaysOnly ? "Monday to Friday" : days.map(capitalize).join(", ");
  const minStart = [...slots.map((s) => s.start_time)].sort()[0];
  const maxEnd = [...slots.map((s) => s.end_time)].sort().slice(-1)[0];
  return `${dayText} · ${formatTime(minStart)} - ${formatTime(maxEnd)}`;
}

function StatTile({ label, value, sub, icon }) {
  return (
    <div className="flex flex-col justify-between rounded-2xl bg-white p-4 sm:p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs sm:text-sm font-medium leading-snug" style={{ color: DocDash.textDark }}>
          {label}
        </span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: DocDash.greenTint, color: DocDash.green }}>
          {icon}
        </span>
      </div>
      <div className="mt-3 text-2xl lg:text-3xl font-bold" style={{ color: DocDash.textDark }}>
        {value}
      </div>
      {sub && (
        <div className="mt-2 text-xs" style={{ color: DocDash.textMute }}>
          {sub}
        </div>
      )}
    </div>
  );
}

function FieldRow({ label, value }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: DocDash.textMute }}>
        {label}
      </p>
      <p className="mt-0.5 text-sm font-medium" style={{ color: DocDash.textDark }}>
        {value || "Not provided yet"}
      </p>
    </div>
  );
}

// Part-to-whole composition of visit reasons: a segmented bar + a directly
// labeled list (color dot + reason + dashed leader + percentage). Each
// reason keeps the same fixed-order categorical hue as its bar segment, so
// identity never depends on color alone. See the dataviz skill for the
// palette/spec this follows.
function TopVisitReasonsChart({ reasons }) {
  const dark = useTheme() === "dark";
  const reasonColors = dark ? REASON_COLORS_DARK : REASON_COLORS;
  const othersColor = dark ? OTHERS_COLOR_DARK : OTHERS_COLOR;
  if (!reasons.length) {
    return (
      <p className="py-6 text-center text-xs" style={{ color: DocDash.textMute }}>
        No visit reasons recorded yet.
      </p>
    );
  }

  const total = reasons.reduce((sum, r) => sum + r.count, 0);
  const items = reasons.map((r, i) => ({
    ...r,
    pct: total ? (r.count / total) * 100 : 0,
    color: r.reason === "Others" ? othersColor : reasonColors[i % reasonColors.length],
  }));

  return (
    <div>
      <div className="space-y-2.5">
        {items.map((it) => (
          <div key={it.reason} className="flex items-center gap-2 text-sm">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: it.color }} />
            <span className="min-w-0 shrink-0 truncate max-w-[45%]" style={{ color: DocDash.textDark }} title={it.reason}>
              {it.reason}
            </span>
            <span className="flex-1 border-b border-dashed" style={{ borderColor: DocDash.cardBorder, transform: "translateY(-3px)" }} />
            <span className="shrink-0 text-xs font-semibold" style={{ color: DocDash.textMute }}>
              {it.pct.toFixed(0)}%
            </span>
          </div>
        ))}
      </div>

      <div className="mt-5 flex h-3 w-full gap-[2px] overflow-hidden rounded-full">
        {items.map((it, i) => (
          <div
            key={it.reason}
            style={{
              width: `${it.pct}%`,
              background: it.color,
              borderTopLeftRadius: i === 0 ? 9999 : 0,
              borderBottomLeftRadius: i === 0 ? 9999 : 0,
              borderTopRightRadius: i === items.length - 1 ? 9999 : 0,
              borderBottomRightRadius: i === items.length - 1 ? 9999 : 0,
            }}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[0.6875rem]" style={{ color: DocDash.textMute }}>
        <span>{items[0]?.pct.toFixed(0)}%</span>
        <span>{items[items.length - 1]?.pct.toFixed(0)}%</span>
      </div>
    </div>
  );
}

// Rows need a stable key of their own: they have no id until saved, and the
// name can't be the key while it is being typed.
let affiliationRowSeq = 0;
const newAffiliationRow = (values = {}) => ({
  key: `row-${++affiliationRowSeq}`,
  hospital_name: "",
  location: "",
  role: "",
  is_primary: false,
  ...values,
});

// The "Hospital affiliations" part of the Edit Profile form: one small card
// per hospital (name, region, optional role), a radio to pick the primary
// one, and an Add button up to MAX_AFFILIATIONS. Controlled — the modal owns
// the rows and saves them with everything else.
function AffiliationsEditor({ rows, onChange, suggestions, inputClass, labelClass }) {
  const listId = "hospital-name-suggestions";
  const update = (key, changes) => onChange(rows.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  const makePrimary = (key) => onChange(rows.map((r) => ({ ...r, is_primary: r.key === key })));
  const remove = (key) => {
    const next = rows.filter((r) => r.key !== key);
    // Removing the primary hands the role to the next hospital in the list.
    if (next.length && !next.some((r) => r.is_primary)) next[0] = { ...next[0], is_primary: true };
    onChange(next);
  };
  const add = () => onChange([...rows, newAffiliationRow({ is_primary: rows.length === 0 })]);

  return (
    <div className="sm:col-span-2">
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className={`${labelClass} mb-0`}>Hospital affiliations</span>
        <span className="text-xs" style={{ color: DocDash.textMute }}>
          {rows.length} of {MAX_AFFILIATIONS}
        </span>
      </div>
      <p className="mb-2.5 text-xs leading-relaxed" style={{ color: DocDash.textMute }}>
        List the hospitals or clinics you practice at. Patients see the primary one first, and your region comes from it.
      </p>

      <datalist id={listId}>
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <div className="space-y-2.5">
        {rows.map((row, i) => (
          <div
            key={row.key}
            className={`rounded-lg border p-3 ${row.is_primary ? "border-teal-300 bg-teal-50/40" : "border-gray-200"}`}
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                className={`${inputClass} bg-white sm:col-span-2`}
                value={row.hospital_name}
                onChange={(e) => update(row.key, { hospital_name: e.target.value })}
                list={listId}
                maxLength={255}
                aria-label={`Hospital ${i + 1} name`}
                placeholder="Hospital or clinic name"
              />
              <div className="relative">
                <select
                  className={`${inputClass} appearance-none bg-white pr-8`}
                  value={row.location}
                  onChange={(e) => update(row.key, { location: e.target.value })}
                  aria-label={`Hospital ${i + 1} region`}
                >
                  <option value="">Select its region</option>
                  {/* A region saved before the list was standardized stays selectable. */}
                  {row.location && !PH_REGIONS.some((r) => r.label === row.location) && (
                    <option value={row.location}>{row.location}</option>
                  )}
                  {PH_REGIONS.map((r) => (
                    <option key={r.label} value={r.label}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
              </div>
              <input
                className={`${inputClass} bg-white`}
                value={row.role}
                onChange={(e) => update(row.key, { role: e.target.value })}
                maxLength={120}
                aria-label={`Hospital ${i + 1} role or department`}
                placeholder="Role or department (optional)"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
                <input
                  type="radio"
                  name="primary-hospital"
                  checked={row.is_primary}
                  onChange={() => makePrimary(row.key)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                Primary hospital
              </label>
              <button
                type="button"
                onClick={() => remove(row.key)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50"
              >
                <Trash2 size={13} />
                Remove
              </button>
            </div>
          </div>
        ))}
      </div>

      {rows.length < MAX_AFFILIATIONS && (
        <button
          type="button"
          onClick={add}
          className={`flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2.5 text-sm font-medium text-teal-700 transition hover:border-teal-400 hover:bg-teal-50/50 ${
            rows.length ? "mt-2.5" : ""
          }`}
        >
          <Plus size={15} />
          {rows.length ? "Add another hospital" : "Add a hospital"}
        </button>
      )}
    </div>
  );
}

function EditProfileModal({ profile, onClose, onSaved }) {
  const [affiliations, setAffiliations] = useState(() =>
    getAffiliations(profile).map((a) =>
      newAffiliationRow({ hospital_name: a.name, location: a.location, role: a.role, is_primary: a.isPrimary })
    )
  );
  const [hospitalSuggestions, setHospitalSuggestions] = useState([]);
  useEffect(() => {
    getHospitalSuggestions()
      .then(setHospitalSuggestions)
      .catch(() => {});
  }, []);

  const [form, setForm] = useState({
    first_name: profile.first_name || "",
    last_name: profile.last_name || "",
    email: profile.email || "",
    gender: profile.gender || "",
    address: profile.address || "",
    specializations: parseSpecializations(profile.specialization),
    languages: parseLanguages(profile.languages),
    work_experience_years: profile.work_experience_years ?? "",
    education: profile.education || "",
    license_number: profile.license_number || "",
    practice_location: profile.practice_location || "",
    hospital_name: profile.hospital_name || "",
  });
  const [photoFile, setPhotoFile] = useState(null);
  const [rawPhotoFile, setRawPhotoFile] = useState(null);
  const photoPreview = useFilePreview(photoFile);
  const fileInputRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Specialization is multi-select: the dropdown stays open while options
  // are toggled and closes on an outside click.
  const [specOpen, setSpecOpen] = useState(false);
  const specRef = useRef(null);
  // Languages: the same kind of multi-select dropdown.
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef(null);
  useClickOutside(langRef, () => setLangOpen(false), langOpen);
  // A previously saved value that isn't one of the standard options (older
  // free-text entries) stays listed so it isn't silently dropped on save.
  const [specializationOptions] = useState(() => [
    ...parseSpecializations(profile.specialization).filter((s) => !TELEHEALTH_SPECIALIZATIONS.includes(s)),
    ...TELEHEALTH_SPECIALIZATIONS,
  ]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (specRef.current && !specRef.current.contains(e.target)) setSpecOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

  const toggleSpecialization = (spec) =>
    setForm((f) => ({
      ...f,
      specializations: f.specializations.includes(spec)
        ? f.specializations.filter((s) => s !== spec)
        : [...f.specializations, spec],
    }));

  const toggleLanguage = (language) =>
    setForm((f) => ({
      ...f,
      languages: f.languages.includes(language)
        ? f.languages.filter((l) => l !== language)
        : [...f.languages, language],
    }));

  const handleSave = async () => {
    if (form.license_number.trim() && !isValidLicenseNumber(form.license_number.trim())) {
      setError("PRC License number must be numbers with a maximum of 7 digits.");
      return;
    }
    // A row left completely blank is just an unused "Add a hospital".
    const hospitals = affiliations
      .map((r) => ({ ...r, hospital_name: r.hospital_name.trim(), role: r.role.trim() }))
      .filter((r) => r.hospital_name || r.location || r.role);
    const unnamed = hospitals.find((r) => !r.hospital_name);
    if (unnamed) {
      setError("Enter a name for each hospital, or remove the ones you don't need.");
      return;
    }
    const noRegion = hospitals.find((r) => !r.location);
    if (noRegion) {
      setError(`Select the region for ${noRegion.hospital_name}.`);
      return;
    }
    const names = hospitals.map((r) => r.hospital_name.toLowerCase());
    if (new Set(names).size !== names.length) {
      setError("The same hospital is listed more than once.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (photoFile) {
        await uploadMyDoctorPhoto(photoFile);
      }
      // Hospitals are saved as a whole list. With at least one, the doctor's
      // region and hospital name follow the primary one (the server keeps
      // them in step), so the profile call below leaves both alone.
      await saveMyAffiliations(
        hospitals.map(({ hospital_name, location, role, is_primary }) => ({ hospital_name, location, role, is_primary }))
      );
      // Name is deliberately omitted — doctors can't change it once
      // registered, so there's nothing for this call to send for it.
      const updated = await updateMyDoctorProfile({
        email: form.email?.trim() || undefined,
        gender: form.gender,
        address: form.address,
        specialization: joinSpecializations(form.specializations),
        languages: joinLanguages(form.languages),
        work_experience_years: form.work_experience_years === "" ? null : Number(form.work_experience_years),
        education: form.education,
        license_number: form.license_number.trim() || null,
        practice_location: hospitals.length ? undefined : form.practice_location,
      });
      saveUser({
        ...getCurrentUser(),
        first_name: updated.first_name,
        last_name: updated.last_name,
        email: updated.email,
        gender: updated.gender,
        address: updated.address,
        profile_picture: updated.profile_picture,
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

  const currentPhoto = photoPreview || resolveMediaUrl(profile.profile_picture);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-8">
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold" style={{ color: DocDash.textDark }}>
            Edit Profile
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-m-1 flex items-center justify-center rounded-full p-1 text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>

        <div className="mb-5 flex items-center gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Change profile photo"
            className="relative h-20 w-20 shrink-0 rounded-full"
          >
            <span className="block h-20 w-20 overflow-hidden rounded-full border border-dashed border-gray-300 bg-gray-50">
              {currentPhoto ? (
                <img src={currentPhoto} alt="Profile preview" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center" style={{ background: avatarColor(form.first_name || "Doctor"), color: "#374151" }}>
                  {nicknNames(`${form.first_name} ${form.last_name}`.trim() || "Doctor")}
                </span>
              )}
            </span>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white" style={{ background: DocDash.teal, color: "white" }}>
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
          <p className="text-xs" style={{ color: DocDash.textMute }}>
            Click the photo to upload a new one. You'll be able to zoom and reposition it before saving.
          </p>
        </div>

        {rawPhotoFile && (
          <PhotoCropModal
            file={rawPhotoFile}
            onCancel={() => setRawPhotoFile(null)}
            onConfirm={(cropped) => {
              setPhotoFile(cropped);
              setRawPhotoFile(null);
            }}
          />
        )}

        <div className="mb-4">
          <label className={labelClass}>Name</label>
          <p className="text-sm font-medium" style={{ color: DocDash.textDark }}>
            {form.first_name} {form.last_name}
          </p>
          <p className="mt-0.5 text-xs" style={{ color: DocDash.textMute }}>
            Your name was set during registration and can't be changed.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Gender</label>
            <div className="relative">
              <select className={`${inputClass} appearance-none pr-9`} value={form.gender} onChange={set("gender")}>
                <option value="">Select…</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
              <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
            </div>
          </div>
          <div>
            <label className={labelClass}>Experience (years)</label>
            <input type="number" min="0" className={inputClass} value={form.work_experience_years} onChange={set("work_experience_years")} />
          </div>
          <div>
            <label className={labelClass}>Specialization</label>
            <div className="relative" ref={specRef}>
              <button
                type="button"
                onClick={() => setSpecOpen((open) => !open)}
                aria-haspopup="listbox"
                aria-expanded={specOpen}
                title={joinSpecializations(form.specializations)}
                className={`${inputClass} pr-8 text-left`}
              >
                <span className={`block truncate ${form.specializations.length ? "" : "text-gray-400"}`}>
                  {form.specializations.length > 1
                    ? `${form.specializations[0]} +${form.specializations.length - 1}`
                    : form.specializations[0] || "Select your specialization(s)"}
                </span>
              </button>
              <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />

              {specOpen && (
                <div
                  role="listbox"
                  aria-multiselectable="true"
                  className="absolute left-0 top-full z-10 mt-1 max-h-56 w-full min-w-[15rem] overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg"
                >
                  {specializationOptions.map((spec) => {
                    const isSelected = form.specializations.includes(spec);
                    return (
                      <button
                        key={spec}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => toggleSpecialization(spec)}
                        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-teal-50 ${
                          isSelected ? "font-medium text-teal-700" : "text-gray-700"
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            isSelected ? "border-teal-500 bg-teal-500" : "border-gray-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check size={12} className="text-white" />}
                        </span>
                        <span className="truncate">{spec}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {form.specializations.length > 1 && (
              <p className="mt-1 text-xs" style={{ color: DocDash.textMute }}>
                {joinSpecializations(form.specializations)}
              </p>
            )}
          </div>
          <div>
            <label className={labelClass}>Education</label>
            <input className={inputClass} value={form.education} onChange={set("education")} />
          </div>
          {/* Languages the doctor can consult in, as a multi-select dropdown
              (same pattern as Specialization above): it stays open while
              languages are ticked and closes on a press anywhere else.
              Patients see the choices on the doctor list, the doctor's page
              and while booking. Each option glows a soft light green while
              the pointer is on it (t2d-option-pulse in index.css). */}
          <div className="sm:col-span-2">
            <div className="mb-1 flex items-center justify-between gap-3">
              <label className={`${labelClass} mb-0`} id="doctor-languages-label">
                Experienced Languages
              </label>
              <span className="text-xs" style={{ color: DocDash.textMute }}>
                {form.languages.length} selected
              </span>
            </div>
            <div className="relative" ref={langRef}>
              <button
                type="button"
                onClick={() => setLangOpen((open) => !open)}
                aria-haspopup="listbox"
                aria-expanded={langOpen}
                aria-labelledby="doctor-languages-label"
                title={joinLanguages(form.languages)}
                className={`${inputClass} pr-8 text-left`}
              >
                <span className={`block truncate ${form.languages.length ? "" : "text-gray-400"}`}>
                  {form.languages.length > 1
                    ? `${joinLanguages(form.languages).split(", ")[0]} +${form.languages.length - 1}`
                    : form.languages[0] || "Select the languages you consult in"}
                </span>
              </button>
              <ChevronDown
                size={15}
                className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 transition-transform duration-200 ${
                  langOpen ? "rotate-180" : ""
                }`}
              />

              {langOpen && (
                <div
                  role="listbox"
                  aria-multiselectable="true"
                  aria-labelledby="doctor-languages-label"
                  className="absolute left-0 top-full z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg"
                >
                  {LANGUAGES.map((language) => {
                    const isSelected = form.languages.includes(language);
                    return (
                      <button
                        key={language}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => toggleLanguage(language)}
                        className={`t2d-option-pulse flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                          isSelected ? "font-medium text-teal-700" : "text-gray-700"
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            isSelected ? "border-teal-500 bg-teal-500" : "border-gray-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check size={12} className="text-white" />}
                        </span>
                        <span className="truncate">{language}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {form.languages.length > 1 && (
              <p className="mt-1 text-xs" style={{ color: DocDash.textMute }}>
                {joinLanguages(form.languages)}
              </p>
            )}
          </div>
          <AffiliationsEditor
            rows={affiliations}
            onChange={setAffiliations}
            suggestions={hospitalSuggestions}
            inputClass={inputClass}
            labelClass={labelClass}
          />
          {/* With no hospital listed there is nothing to take the region
              from, so it is asked for directly. */}
          {affiliations.length === 0 && (
            <div className="sm:col-span-2">
              <label className={labelClass}>Region</label>
              <div className="relative">
                <select
                  className={`${inputClass} appearance-none pr-8`}
                  value={form.practice_location}
                  onChange={set("practice_location")}
                >
                  <option value="">Select your region</option>
                  {PH_REGIONS.map((r) => (
                    <option key={r.label} value={r.label}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
              </div>
            </div>
          )}
          <div className="sm:col-span-2">
            <label className={labelClass}>PRC License Number</label>
            <input
              className={inputClass}
              value={form.license_number}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 7);
                setForm((f) => ({ ...f, license_number: val }));
              }}
              maxLength={7}
              inputMode="numeric"
              placeholder="e.g. 1234567"
            />
            <p className="mt-1 text-xs" style={{ color: DocDash.textMute }}>Maximum 7 digits (numbers only)</p>
          </div>
        </div>

        {error && (
          <p className="mt-4 text-sm" style={{ color: DocDash.danger }}>
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: DocDash.cardBorder }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            style={{ background: DocDash.teal }}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// Verification documents — the doctor's side of staff's Verification Account
// List/Detail pages. The license photos/number/dates come from registration
// (DoctorRegister.jsx) and are shown read-only here; the doctor only needs to
// pick and upload one valid government ID. Re-uploading the same type
// replaces it (matches the backend's update_or_create on (doctor, document_type)).
// --------------------------------------------------------------------------

// `license` and `docs` are fetched once by the parent (DoctorProfile) and
// shared with WhatYouCanDoCard, so a renewal/upload made in either card is
// reflected in both — call `onUpdated` after any change instead of refetching
// locally.
function DoctorIdPrivacyModal({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm transition-opacity">
      <div className="relative w-full max-w-md scale-100 transform overflow-hidden rounded-2xl bg-white p-6 shadow-xl transition-all">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 focus:outline-none"
        >
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
          </svg>
        </button>

        <h3 className="mb-4 text-lg font-bold text-gray-900">Valid ID Privacy & Consent</h3>
        
        <div className="space-y-4 text-sm text-gray-600">
          <div>
            <strong className="text-gray-900 block mb-1">1. Legitimate Medical Purpose</strong>
            To protect patients and comply with telehealth regulatory standards, we are legally required to verify the true identity of all participating healthcare providers. Your Valid ID is strictly used by our staff to cross-reference and authenticate your identity against your medical license.
          </div>
          
          <div>
            <strong className="text-gray-900 block mb-1">2. Mandatory Verification Requirement</strong>
            Unlike patient registration, submitting a valid government ID is a mandatory regulatory requirement for all doctors on this platform. We cannot verify your provider account without your explicit consent to process this ID.
          </div>

          <div>
            <strong className="text-gray-900 block mb-1">3. Minimum Security Safeguards</strong>
            Uploaded IDs are encrypted in transit via TLS/HTTPS, securely stored with restricted access, and utilized exclusively by our verification team. They are automatically purged when they are no longer legally required for auditing.
          </div>
        </div>

        <button
          onClick={onClose}
          className="mt-6 w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition active:brightness-90"
          style={{ background: DocDash.blue }}
        >
          I Understand
        </button>
      </div>
    </div>
  );
}

function VerificationDocumentsCard({ license, docs, verified, latestStatus, onUpdated, onSubmitted }) {
  const [idConsent, setIdConsent] = useState(false);
  const [showIdModal, setShowIdModal] = useState(false);
  const [idType, setIdType] = useState(ID_DOCUMENT_TYPES[0].key);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [lightbox, setLightbox] = useState({ open: false, src: null, title: "" });
  const fileInputRef = useRef(null);

  const openLightbox = (src, title) => src && setLightbox({ open: true, src, title });

  const licenseStatus = license ? getLicenseStatus(license.registration_date, license.expiry_date) : null;
  const licenseOk = licenseStatus === "Active";
  const idDoc = docs.find((d) => ID_DOCUMENT_TYPES.some(({ key }) => key === d.document_type));
  const idFileUrl = idDoc ? resolveMediaUrl(idDoc.file_url) : null;
  const idIsImage = idFileUrl && isImageFile(idDoc.original_filename);
  const canSubmit = Boolean(license) && licenseOk && Boolean(idDoc) && !verified && latestStatus !== "pending";

  const handleSubmit = async () => {
    setSubmitting(true);
    setError("");
    try {
      await submitForVerification();
      onUpdated();
      onSubmitted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      await uploadVerificationDocument(idType, file);
      onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    // data-guide marks this card for the User Guide tour (see constants/userGuide.js).
    <div data-guide="verification" className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
      <h3 className="text-sm font-semibold" style={{ color: DocDash.textDark }}>
        Verification Documents
      </h3>
      <p className="mt-0.5 text-xs" style={{ color: DocDash.textMute }}>
        Upload a valid ID so staff can review and verify your account.
      </p>
      {error && (
        <p className="mt-2 text-xs" style={{ color: DocDash.danger }}>{error}</p>
      )}

      <div className="mt-4 rounded-xl border p-3" style={{ borderColor: DocDash.cardBorder }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium" style={{ color: DocDash.textDark }}>Medical License</p>
            {licenseStatus && (
              <span
                className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${
                  licenseStatus === "Active"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : licenseStatus === "Expiring"
                    ? "bg-amber-50 text-amber-700 border border-amber-200"
                    : "bg-red-50 text-red-700 border border-red-200"
                }`}
              >
                {licenseStatus}
              </span>
            )}
          </div>
          {license && (
            <button
              type="button"
              onClick={() => setRenewing(true)}
              className="rounded-lg border px-3 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              style={{ borderColor: DocDash.cardBorder }}
            >
              Renew / Update
            </button>
          )}
        </div>
        {license ? (
          <>
            <div className="mt-2 flex flex-wrap gap-3">
              {license.license_image_url && (
                <img
                  src={resolveMediaUrl(license.license_image_url)}
                  alt="License front"
                  className="h-16 w-24 cursor-pointer rounded-lg object-cover transition hover:opacity-80"
                  onClick={() => openLightbox(resolveMediaUrl(license.license_image_url), "License front")}
                />
              )}
              {license.license_image_back_url && (
                <img
                  src={resolveMediaUrl(license.license_image_back_url)}
                  alt="License back"
                  className="h-16 w-24 cursor-pointer rounded-lg object-cover transition hover:opacity-80"
                  onClick={() => openLightbox(resolveMediaUrl(license.license_image_back_url), "License back")}
                />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
              <span style={{ color: DocDash.textMute }}>
                PRC #{license.license_number || "—"} • Expires {license.expiry_date ? new Date(license.expiry_date).toLocaleDateString() : "—"}
              </span>
              <span style={{ color: DocDash.green }}>
                Submitted at registration — click Renew / Update to change.
              </span>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 text-xs" style={{ color: DocDash.textMute }}>No license on file.</p>
            <button
              type="button"
              onClick={() => setRenewing(true)}
              className="mt-2 w-full rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90 sm:w-auto"
              style={{ background: DocDash.blue }}
            >
              Submit License
            </button>
          </>
        )}
      </div>

      {licenseStatus && !licenseOk && (
        <div className="mt-3 rounded-xl px-3 py-2.5 text-xs font-medium" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: DocDash.danger }}>
          <p>
            Your medical license is {licenseStatus.toLowerCase()}. Please renew your medical license before proceeding with verification.
          </p>
          <button
            type="button"
            onClick={() => setRenewing(true)}
            className="mt-2 w-full rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90 sm:w-auto"
            style={{ background: DocDash.danger }}
          >
            Renew License
          </button>
        </div>
      )}

      {renewing && (
        <RenewLicenseModal
          open={renewing}
          currentLicense={license}
          onClose={() => setRenewing(false)}
          onRenewed={() => {
            setRenewing(false);
            onUpdated();
          }}
        />
      )}

      <div className="mt-4">
        <p className="mb-1.5 text-xs font-semibold" style={{ color: DocDash.textDark }}>Valid ID</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            value={idType}
            onChange={(e) => setIdType(e.target.value)}
            className="flex-1 rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none"
            style={{ borderColor: DocDash.cardBorder }}
          >
            {ID_DOCUMENT_TYPES.map(({ key, label }) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || !idConsent}
            className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: DocDash.blue, color: DocDash.blue }}
          >
            {uploading ? "Uploading..." : docs.some((d) => d.document_type === idType) ? "Replace" : "Upload"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>

        <div className="mt-3 flex items-start gap-2">
          <input
            id="doctorIdConsent"
            type="checkbox"
            checked={idConsent}
            onChange={(e) => setIdConsent(e.target.checked)}
            className="mt-0.5 shrink-0 rounded border-gray-300 focus:ring-blue-500"
            style={{ color: DocDash.blue }}
          />
          <label htmlFor="doctorIdConsent" className="text-xs text-gray-500 leading-tight">
            I consent to the collection of my government ID for mandatory provider verification.{" "}
            <button
              type="button"
              onClick={() => setShowIdModal(true)}
              className="-mx-1 rounded-md px-1 text-center hover:underline focus:outline-none"
              style={{ color: DocDash.blue }}
            >
              Learn more
            </button>
          </label>
        </div>
        
        <DoctorIdPrivacyModal open={showIdModal} onClose={() => setShowIdModal(false)} />
        {idDoc && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border p-2.5" style={{ borderColor: DocDash.cardBorder }}>
            {idIsImage ? (
              <img
                src={idFileUrl}
                alt={idDoc.document_type_label}
                className="h-16 w-24 shrink-0 cursor-pointer rounded-lg object-cover transition hover:opacity-80"
                onClick={() => openLightbox(idFileUrl, idDoc.document_type_label)}
              />
            ) : (
              <a
                href={idFileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-16 w-24 shrink-0 items-center justify-center rounded-lg border border-dashed transition hover:bg-slate-50"
                style={{ borderColor: DocDash.cardBorder, color: DocDash.textMute }}
              >
                <FileText size={22} />
              </a>
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-medium" style={{ color: DocDash.textDark }}>
                {idDoc.original_filename || idDoc.document_type_label}
              </p>
              <p className="mt-0.5 text-xs" style={{ color: DocDash.green }}>
                {idDoc.document_type_label} uploaded {new Date(idDoc.uploaded_at).toLocaleDateString()}
              </p>
            </div>
          </div>
        )}
      </div>

      <ImageLightboxModal
        open={lightbox.open}
        src={lightbox.src}
        title={lightbox.title}
        onClose={() => setLightbox({ open: false, src: null, title: "" })}
      />

      {verified ? (
        <p className="mt-4 text-xs font-semibold" style={{ color: DocDash.green }}>
          Your account is verified.
        </p>
      ) : latestStatus === "pending" ? (
        <p className="mt-4 text-xs font-semibold" style={{ color: "#b45309" }}>
          Your verification request is pending staff review.
        </p>
      ) : (
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit || submitting}
          className="mt-4 w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: DocDash.blue }}
        >
          {submitting ? "Submitting…" : "Submit for Verification"}
        </button>
      )}
    </div>
  );
}

export default function DoctorProfile() {
  useRoleGuard(["doctor"]);
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [scheduleSummary, setScheduleSummary] = useState(null);
  const [latestVerification, setLatestVerification] = useState(null);
  const [license, setLicense] = useState(null);
  const [verificationDocs, setVerificationDocs] = useState([]);
  const [showSubmittedToast, setShowSubmittedToast] = useState(false);

  // Single source of truth for license/verification-document/status data,
  // shared by WhatYouCanDoCard and VerificationDocumentsCard so an action in
  // either one (renew license, upload ID, submit for verification) is
  // reflected in both instead of only the card that triggered it.
  const refreshVerificationData = () => {
    getMyLicenses()
      .then((rows) => setLicense(rows?.[0] || null))
      .catch(() => {});
    getMyVerificationDocuments()
      .then(setVerificationDocs)
      .catch(() => {});
    getMyVerificationHistory()
      .then((history) => setLatestVerification(history?.[0] || null))
      .catch(() => {
        // Non-critical: the profile page still renders fine without this banner.
      });
  };

  useEffect(() => {
    let active = true;
    getMyDoctorProfile()
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    getMyAvailability()
      .then((slots) => {
        if (active) setScheduleSummary(summarizeSchedule(slots));
      })
      .catch(() => {
        // Non-critical: the profile page still renders fine without this summary.
      });
    refreshVerificationData();
    return () => {
      active = false;
    };
  }, []);

  const displayName = profile ? `Dr. ${profile.first_name} ${profile.last_name}`.trim() : "Doctor";
  const photoUrl = resolveMediaUrl(profile?.profile_picture);
  const verificationSteps = getVerificationSteps({ license, docs: verificationDocs, latestVerification });

  return (
    <div className="min-h-screen w-full" style={{ background: DocDash.page, color: DocDash.textDark }}>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <h1 className="mb-6 text-lg sm:text-xl font-bold">
          Doctor <span style={{ color: DocDash.green }}>Profile</span>
        </h1>

        {error && (
          <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: DocDash.danger }}>
            {error}
          </div>
        )}

        {profile && !profile.verification_status && (
          !license ? (
            <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#eff6ff", border: "1px solid #bfdbfe", color: DocDash.blue }}>
              Finish setting up your account — submit your medical license below to get verified. Until then, you
              can set up your profile, but you can't accept appointments, create booking schedules, or join meets.
            </div>
          ) : latestVerification?.status === "needs_more_info" ? (
            <div className="mb-6">
              <WhatYouCanDoCard
                key={latestVerification.id}
                verification={latestVerification}
                license={license}
                existingDocs={verificationDocs}
                onUpdated={refreshVerificationData}
              />
            </div>
          ) : latestVerification?.status === "rejected" ? (
            <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: DocDash.danger }}>
              <span className="font-semibold">Your verification was rejected: </span>
              {latestVerification.review_notes} Please fix the issue above and submit again.
            </div>
          ) : (
            <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#fffbeb", border: "1px solid #fde68a", color: "#b45309" }}>
              Your account is pending verification. Until then, you can set up your profile, but you can't accept
              appointments, create booking schedules, or join meets.
            </div>
          )
        )}

        {loading || !profile ? (
          <p className="py-10 text-center text-sm" style={{ color: DocDash.textMute }}>
            Loading profile…
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Left column: profile card + field list */}
            <div className="space-y-5 lg:col-span-2">
              <div className="relative rounded-2xl bg-white p-5 shadow-sm sm:p-6" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
                <div className="group absolute right-4 top-4 sm:right-5 sm:top-5">
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    aria-label="Edit Profile"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm transition active:scale-95"
                    style={{ background: DocDash.green }}
                  >
                    <Pencil size={15} />
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                    style={{ background: DocDash.textDark }}
                  >
                    Edit Profile
                  </span>
                </div>

                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <div className="relative h-24 w-24 shrink-0">
                    {photoUrl ? (
                      <img src={photoUrl} alt={displayName} className="h-24 w-24 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-24 w-24 items-center justify-center rounded-full text-2xl font-semibold" style={{ background: avatarColor(displayName), color: "#374151" }}>
                        {nicknNames(displayName)}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      {profile.verification_status && (
                        <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: DocDash.greenTint, color: DocDash.green }}>
                          Available
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <h2 className="text-xl font-bold truncate" style={{ color: DocDash.textDark }}>
                        {displayName}
                      </h2>
                      {profile.verification_status && <BadgeCheck size={18} style={{ color: DocDash.blue }} />}
                      {profile.is_beta_tester && <BetaTesterBadge />}
                    </div>
                    <p className="text-sm" style={{ color: DocDash.textMute }}>
                      {profile.specialization || "Specialization not set"}
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate("/doctor-schedule")}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition active:brightness-90"
                      style={{ background: DocDash.blue }}
                    >
                      <CalendarClock size={14} />
                      Set Schedule
                    </button>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 border-t pt-5 sm:grid-cols-2" style={{ borderColor: DocDash.cardBorder }}>
                  <FieldRow label="Gender" value={profile.gender} />
                  <FieldRow label="Experience" value={profile.work_experience_years != null ? `${profile.work_experience_years} years` : null} />
                  <FieldRow label="Education" value={profile.education} />
                  <FieldRow label="PRC License number" value={profile.license_number} />
                  <FieldRow label="Specialization" value={profile.specialization} />
                  <FieldRow label="Email" value={profile.email} />
                  <FieldRow label="Region" value={profile.practice_location} />
                  <FieldRow label="Schedule" value={scheduleSummary} />
                  <div className="sm:col-span-2">
                    <FieldRow label="Experienced languages" value={profile.languages} />
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: DocDash.textMute }}>
                      Hospital affiliations
                    </p>
                    {getAffiliations(profile).length ? (
                      <div className="mt-1.5" style={{ color: DocDash.textDark }}>
                        <AffiliationList affiliations={getAffiliations(profile)} mutedColor={DocDash.textMute} />
                      </div>
                    ) : (
                      <p className="mt-0.5 text-sm font-medium" style={{ color: DocDash.textDark }}>
                        Not provided yet
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {!verificationSteps.allComplete && (
                <VerificationStepsCard
                  steps={verificationSteps.steps}
                  completedCount={verificationSteps.completedCount}
                  total={verificationSteps.total}
                />
              )}

              <VerificationDocumentsCard
                license={license}
                docs={verificationDocs}
                verified={profile.verification_status}
                latestStatus={latestVerification?.status}
                onUpdated={refreshVerificationData}
                onSubmitted={() => setShowSubmittedToast(true)}
              />
            </div>

            {/* Right column: stats + chart */}
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1">
                <StatTile label="Total patients" value={profile.total_patients} icon={<Users size={18} />} />
                <StatTile
                  label="Reviews"
                  value={profile.review_average != null ? `${profile.review_average}/5.0` : "—"}
                  sub={`Based on ${profile.review_count} review${profile.review_count === 1 ? "" : "s"}`}
                  icon={<Star size={18} />}
                />
                <StatTile label="Account age" value={accountAgeLabel(profile.member_since)} sub={`Member since ${profile.member_since}`} icon={<Hourglass size={18} />} />
              </div>

              <div className="t2d-chart-card rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
                <h3 className="mb-4 text-sm font-semibold" style={{ color: DocDash.textDark }}>
                  Top Patient Visit Reasons
                </h3>
                <TopVisitReasonsChart reasons={profile.top_visit_reasons} />
              </div>
            </div>
          </div>
        )}
      </main>

      {editing && profile && (
        <EditProfileModal
          profile={profile}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setProfile(updated);
            setEditing(false);
          }}
        />
      )}

      <SubmittedToast show={showSubmittedToast} onDone={() => setShowSubmittedToast(false)} />
    </div>
  );
}

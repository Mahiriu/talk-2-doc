import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Users,
  Star,
  Hourglass,
  Bell,
  LayoutDashboard,
  FileText,
  MessageCircleMore,
  Menu,
  X,
  BadgeCheck,
  Check,
  Camera,
  Pencil,
  CircleUserRound,
} from "lucide-react";

import Logo from "../assets/logo.png";
import { getCurrentUser, isAuthenticated, saveUser } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import {
  getMyDoctorProfile,
  updateMyDoctorProfile,
  uploadMyDoctorPhoto,
} from "../api/doctorProfileHandler";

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

const navItems = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/doctor-dashboard" },
  { key: "records", label: "Records", Icon: FileText, to: "/patient-records" },
  { key: "history", label: "Patient History", Icon: PatientHistoryIcon },
  { key: "messages", label: "Messages", Icon: MessageCircleMore },
  { key: "alerts", label: "Notifications", Icon: Bell },
  { key: "profile", label: "Profile", Icon: CircleUserRound, to: "/doctor-profile", active: true },
];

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
    color: r.reason === "Others" ? OTHERS_COLOR : REASON_COLORS[i % REASON_COLORS.length],
  }));

  return (
    <div>
      <div className="space-y-2.5">
        {items.map((it) => (
          <div key={it.reason} className="flex items-center gap-2 text-sm">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: it.color }} />
            <span className="shrink-0 truncate max-w-[45%]" style={{ color: DocDash.textDark }}>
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
      <div className="mt-2 flex justify-between text-[11px]" style={{ color: DocDash.textMute }}>
        <span>{items[0]?.pct.toFixed(0)}%</span>
        <span>{items[items.length - 1]?.pct.toFixed(0)}%</span>
      </div>
    </div>
  );
}

function useFilePreview(file) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file || !file.type?.startsWith("image/")) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview;
}

// Loads an image's natural pixel dimensions from an object URL, so the
// cropper can compute a "cover" scale before anything is drawn.
function useImageNaturalSize(src) {
  const [size, setSize] = useState(null);
  useEffect(() => {
    if (!src) {
      setSize(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (active) setSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src]);
  return size;
}

const CROP_STAGE = 260; // on-screen circular frame size, in px
const CROP_OUTPUT = 480; // exported square image size, in px

// A small, dependency-free pan/zoom cropper: drag to reposition, slider to
// zoom, then rasterize the visible circle into a square canvas (the app
// already renders avatars as circles via CSS, so a square crop is enough).
function PhotoCropModal({ file, onCancel, onConfirm }) {
  const objectUrl = useFilePreview(file);
  const naturalSize = useImageNaturalSize(objectUrl);
  const [zoomFactor, setZoomFactor] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const baseScale = naturalSize ? Math.max(CROP_STAGE / naturalSize.w, CROP_STAGE / naturalSize.h) : 1;
  const scale = baseScale * zoomFactor;
  const dispW = naturalSize ? naturalSize.w * scale : CROP_STAGE;
  const dispH = naturalSize ? naturalSize.h * scale : CROP_STAGE;
  const maxOffsetX = Math.max(0, (dispW - CROP_STAGE) / 2);
  const maxOffsetY = Math.max(0, (dispH - CROP_STAGE) / 2);
  const clamp = (val, max) => Math.min(max, Math.max(-max, val));

  useEffect(() => {
    setOffset((o) => ({ x: clamp(o.x, maxOffsetX), y: clamp(o.y, maxOffsetY) }));
    // Bounds only need re-clamping when zoom or the loaded image changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomFactor, naturalSize]);

  const handlePointerDown = (e) => {
    setDragging(true);
    dragRef.current = { startX: e.clientX, startY: e.clientY, startOffset: offset };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handlePointerMove = (e) => {
    if (!dragging || !dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset({
      x: clamp(dragRef.current.startOffset.x + dx, maxOffsetX),
      y: clamp(dragRef.current.startOffset.y + dy, maxOffsetY),
    });
  };
  const stopDragging = () => {
    setDragging(false);
    dragRef.current = null;
  };

  const handleConfirm = () => {
    if (!naturalSize) return;
    const left = (CROP_STAGE - dispW) / 2 + offset.x;
    const top = (CROP_STAGE - dispH) / 2 + offset.y;
    const sSize = Math.min(CROP_STAGE / scale, naturalSize.w, naturalSize.h);
    const sx = Math.max(0, Math.min(naturalSize.w - sSize, -left / scale));
    const sy = Math.max(0, Math.min(naturalSize.h - sSize, -top / scale));

    const canvas = document.createElement("canvas");
    canvas.width = CROP_OUTPUT;
    canvas.height = CROP_OUTPUT;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, CROP_OUTPUT, CROP_OUTPUT);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const baseName = file.name.replace(/\.[^.]+$/, "") || "profile-photo";
          onConfirm(new File([blob], `${baseName}.jpg`, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.92
      );
    };
    img.src = objectUrl;
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <h3 className="mb-4 text-center text-sm font-bold" style={{ color: DocDash.textDark }}>
          Adjust Photo
        </h3>

        <div
          className="relative mx-auto touch-none select-none overflow-hidden rounded-full bg-slate-100"
          style={{ width: CROP_STAGE, height: CROP_STAGE, cursor: dragging ? "grabbing" : "grab" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
          onPointerLeave={stopDragging}
        >
          {objectUrl && naturalSize && (
            <img
              src={objectUrl}
              alt="Crop preview"
              draggable={false}
              className="absolute select-none"
              style={{
                width: dispW,
                height: dispH,
                left: (CROP_STAGE - dispW) / 2 + offset.x,
                top: (CROP_STAGE - dispH) / 2 + offset.y,
              }}
            />
          )}
          <div
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ boxShadow: `inset 0 0 0 2px ${DocDash.cardBorder}` }}
          />
        </div>

        <div className="mt-5 flex items-center gap-3">
          <span className="text-xs" style={{ color: DocDash.textMute }}>
            Zoom
          </span>
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoomFactor}
            onChange={(e) => setZoomFactor(Number(e.target.value))}
            className="flex-1"
            style={{ accentColor: DocDash.green }}
          />
        </div>
        <p className="mt-1 text-center text-[11px]" style={{ color: DocDash.textMute }}>
          Drag the photo to reposition it, and use the slider to zoom.
        </p>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
            style={{ borderColor: DocDash.cardBorder }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!naturalSize}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            style={{ background: DocDash.green }}
          >
            Use Photo
          </button>
        </div>
      </div>
    </div>
  );
}

function EditProfileModal({ profile, onClose, onSaved }) {
  const [form, setForm] = useState({
    first_name: profile.first_name || "",
    last_name: profile.last_name || "",
    email: profile.email || "",
    gender: profile.gender || "",
    address: profile.address || "",
    specialization: profile.specialization || "",
    work_experience_years: profile.work_experience_years ?? "",
    education: profile.education || "",
    license_number: profile.license_number || "",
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
        await uploadMyDoctorPhoto(photoFile);
      }
      const updated = await updateMyDoctorProfile({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim(),
        gender: form.gender,
        address: form.address,
        specialization: form.specialization,
        work_experience_years: form.work_experience_years === "" ? null : Number(form.work_experience_years),
        education: form.education,
        license_number: form.license_number.trim() || null,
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
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>

        <div className="mb-5 flex items-center gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-dashed border-gray-300 bg-gray-50"
          >
            {currentPhoto ? (
              <img src={currentPhoto} alt="Profile preview" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center" style={{ background: avatarColor(form.first_name || "Doctor"), color: "#374151" }}>
                {nicknNames(`${form.first_name} ${form.last_name}`.trim() || "Doctor")}
              </span>
            )}
            <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full" style={{ background: DocDash.teal, color: "white" }}>
              <Camera size={12} />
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
            <label className={labelClass}>Experience (years)</label>
            <input type="number" min="0" className={inputClass} value={form.work_experience_years} onChange={set("work_experience_years")} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Address</label>
            <input className={inputClass} value={form.address} onChange={set("address")} />
          </div>
          <div>
            <label className={labelClass}>Specialization</label>
            <input className={inputClass} value={form.specialization} onChange={set("specialization")} />
          </div>
          <div>
            <label className={labelClass}>Education</label>
            <input className={inputClass} value={form.education} onChange={set("education")} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>License Number</label>
            <input className={inputClass} value={form.license_number} onChange={set("license_number")} />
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

export default function DoctorProfile() {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const user = getCurrentUser();
    if (!isAuthenticated() || user?.role !== "doctor") {
      navigate("/login", { state: { from: "/doctor-profile" } });
    }
  }, [navigate]);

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
    return () => {
      active = false;
    };
  }, []);

  const displayName = profile ? `Dr. ${profile.first_name} ${profile.last_name}`.trim() : "Doctor";
  const photoUrl = resolveMediaUrl(profile?.profile_picture);

  return (
    <div className="min-h-screen w-full" style={{ background: DocDash.page, color: DocDash.textDark }}>
      <header className="relative w-full" style={{ background: DocDash.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/">
            <LogoDisplay />
          </Link>
          <div className="hidden items-center gap-3 sm:flex sm:gap-4">
            {navItems.map(({ key, Icon, active, to }) => {
              const icon = <Icon key={key} size={18} className={`cursor-pointer ${active ? "text-slate-900" : "text-teal-500"}`} />;
              return to ? (
                <Link key={key} to={to}>
                  {icon}
                </Link>
              ) : (
                icon
              );
            })}
            <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full text-xs font-semibold" style={{ background: "#cbe7dd", color: DocDash.green }}>
              {photoUrl ? <img src={photoUrl} alt={displayName} className="h-full w-full object-cover" /> : nicknNames(displayName)}
            </span>
          </div>

          <div className="flex items-center gap-3 sm:hidden">
            <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full text-xs font-semibold" style={{ background: "#cbe7dd", color: DocDash.green }}>
              {photoUrl ? <img src={photoUrl} alt={displayName} className="h-full w-full object-cover" /> : nicknNames(displayName)}
            </span>
            <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-label={menuOpen ? "Close menu" : "Open menu"} aria-expanded={menuOpen} className="text-slate-700">
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="absolute right-4 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2 shadow-lg sm:hidden" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
            {navItems.map(({ key, label, Icon, active, to }) => {
              const content = (
                <>
                  <Icon size={18} />
                  {label}
                </>
              );
              const className = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-slate-50";
              const style = { color: active ? DocDash.textDark : DocDash.teal };
              return to ? (
                <Link key={key} to={to} onClick={() => setMenuOpen(false)} className={className} style={style}>
                  {content}
                </Link>
              ) : (
                <button key={key} type="button" onClick={() => setMenuOpen(false)} className={className} style={style}>
                  {content}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <h1 className="mb-6 text-lg sm:text-xl font-bold">
          Doctor <span style={{ color: DocDash.green }}>Profile</span>
        </h1>

        {error && (
          <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: DocDash.danger }}>
            {error}
          </div>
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
                    {profile.verification_status && (
                      <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white" style={{ background: DocDash.green }}>
                        <Check size={13} color="white" strokeWidth={3} />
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
                    </div>
                    <p className="text-sm" style={{ color: DocDash.textMute }}>
                      {profile.specialization || "Specialization not set"}
                    </p>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 border-t pt-5 sm:grid-cols-2" style={{ borderColor: DocDash.cardBorder }}>
                  <FieldRow label="Gender" value={profile.gender} />
                  <FieldRow label="Address" value={profile.address} />
                  <FieldRow label="Experience" value={profile.work_experience_years != null ? `${profile.work_experience_years} years` : null} />
                  <FieldRow label="Education" value={profile.education} />
                  <FieldRow label="License number" value={profile.license_number} />
                  <FieldRow label="Specialization" value={profile.specialization} />
                  <FieldRow label="Email" value={profile.email} />
                </div>
              </div>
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

              <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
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
    </div>
  );
}

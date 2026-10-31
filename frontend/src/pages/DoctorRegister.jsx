import React, { useState, useRef, useEffect } from 'react';
import { Camera, CheckCircle2, ChevronDown, Eye, EyeOff, LoaderCircle, Upload } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import BackButton from "../components/BackButton";
import { registerDoctor, scanDoctorLicense, extractError, markRegistrationSession, endRegistrationSession } from "../api/authService"; // <-- service
import {
  isValidName,
  isValidSuffix,
  isValidPhone,
  isValidEmail,
  isPastOrPresentDate,
  isValidLicenseNumber,
  isValidDate,
  isDateAfter,
  getLicenseStatus,
} from "../utils/validators";
import { loadSession, saveSession, clearSession } from "../utils/sessionForm";
import { PH_REGIONS } from "../utils/phRegions";
import Logo from "../assets/logo.png";
import StatusModal from "../components/StatusModal";
import VerifyEmailWaiting from "../components/VerifyEmailWaiting";
import {
  savePendingVerification,
  loadPendingVerification,
  clearPendingVerification,
} from "../hooks/useEmailVerificationWatcher";
import ScanFilledModal from "../components/ScanFilledModal";
import DatePicker from "../components/DatePicker";
import CameraCaptureModal from "../components/CameraCaptureModal";
import { prepareLicenseImage, IMAGE_ACCEPT } from "../utils/imageProcessing";

const SESSION_KEY = "t2d_doctor_register";

const TEAL = "#0E8C7D";
const TEAL_BORDER = "#A6DDD3";
const LINK = "#2563EB";
const PAGE_BG =
  "linear-gradient(150deg, #d4efe8 0%, #b4e3d9 48%, #84cfc2 100%)";

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function Field({ label, className = "", required = false, children }) {
  return (
    <div className={className}>
      <label className="block text-sm font-semibold text-slate-700 mb-1.5">
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}

function ErrorText({ children }) {
  if (!children) return null;
  return <p className="mt-4 text-center text-sm text-red-500">{children}</p>;
}

const pill =
  "w-full rounded-full border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

const rectangle =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function GhostButton({ children, onClick, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-full border bg-white px-9 py-2 text-sm font-semibold transition hover:bg-teal-50 active:scale-95 disabled:opacity-60"
      style={{ color: TEAL, borderColor: TEAL_BORDER }}
    >
      {children}
    </button>
  );
}

function CardHeader() {
  return (
    <div className="text-center">
      <h1 className="text-3xl font-bold text-gray-900">Register</h1>
      <p className="mt-1.5 text-sm text-gray-400">
        Please fill in the details below to create your account.
      </p>
    </div>
  );
}

function Step1({ form, set, error, onNext }) {
  // DatePicker hands back a plain "YYYY-MM-DD" string, not an input change
  // event — wraps the existing event-shaped `set(key)` setter instead of
  // threading a raw setForm through an extra prop.
  const setDate = (key) => (iso) => set(key)({ target: { value: iso } });
  return (
    <>
      <CardHeader />

      <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
        <Field label="First Name" required>
          <input className={pill} placeholder="Enter you first name" value={form.fName} onChange={set("fName")} />
        </Field>
        <Field label="Middle Name">
          <input className={pill} placeholder="Enter your middle name" value={form.mName} onChange={set("mName")} />
        </Field>
        <Field label="Last Name" required>
          <input className={pill} placeholder="Enter you last name" value={form.lName} onChange={set("lName")} />
        </Field>
        <Field label="Suffix">
          <input className={pill} placeholder="ex. Jr." value={form.suffix} onChange={set("suffix")} />
        </Field>
        <Field label="Date of Birth" required>
          <DatePicker
            value={form.dob}
            onChange={setDate("dob")}
            label="Date of Birth"
            maxDate={new Date().toISOString().slice(0, 10)}
            triggerClassName={pill}
          />
        </Field>
        <Field label="Phone Number" required>
          <input className={pill} placeholder="09XXXXXXXXX" inputMode="numeric" maxLength={11} value={form.phone} onChange={set("phone")} />
        </Field>
        <Field label="Email" className="sm:col-span-2" required>
          <input className={pill} placeholder="your@gmail.com" type="email" value={form.email} onChange={set("email")} />
        </Field>
        <Field label="Location" className="sm:col-span-2" required>
          <div className="relative w-full">
            <select
              className={pill + " appearance-none pr-9"}
              value={form.location}
              onChange={set("location")}
            >
              <option value="" disabled>
                Select your region
              </option>
              {PH_REGIONS.map((r) => (
                <option key={r.label} value={r.label}>
                  {r.label}
                </option>
              ))}
            </select>
            <ChevronDown
              size={16}
              className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-gray-400"
            />
          </div>
        </Field>
      </div>

      <p className="mt-6 text-center text-sm text-gray-400">
        Already have an account?{" "}
        <Link to="/login" className="font-semibold hover:underline" style={{ color: LINK }}>
          Log in
        </Link>
      </p>

      <ErrorText>{error}</ErrorText>

      <div className="mt-4 flex justify-end">
        <GhostButton onClick={onNext}>Next</GhostButton>
      </div>
    </>
  );
}

// Builds an object URL preview for an image File and revokes the previous
// one whenever the file changes, so we don't leak blob URLs.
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

function DocumentUploadBox({ label, file, onSelect }) {
  const inputRef = useRef(null);
  const preview = useFilePreview(file);
  const [dragging, setDragging] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState("");

  // Every photo — picked, dropped or taken — is checked and shrunk here
  // before the parent sees it, so a rejected file never replaces a good one.
  const pick = async (picked) => {
    if (!picked) return;
    try {
      setError("");
      onSelect(await prepareLicenseImage(picked));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-gray-600">
        {label} <span className="text-red-500">*</span>
      </p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          pick(e.dataTransfer.files?.[0]);
        }}
        className="flex h-24 w-28 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-dashed bg-gray-50 px-2 text-center transition hover:bg-gray-100 hover:cursor-pointer"
        style={{ borderColor: dragging ? TEAL : "#D1D5DB" }}
      >
        {preview ? (
          <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <>
            <Upload className="h-5 w-5 text-gray-400" />
            <span className="font-semibold leading-none" style={{ color: TEAL, fontSize: "11px" }}>
              Click to Upload
            </span>
            <span className="leading-tight text-gray-400" style={{ fontSize: "9px" }}>
              or drag and drop
            </span>
            <span className="leading-tight text-gray-400" style={{ fontSize: "9px" }}>
              JPG, PNG, WEBP · Max 10 MB
            </span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={() => setCameraOpen(true)}
        className="mt-1.5 flex w-28 items-center justify-center gap-1 rounded-full border bg-white py-1 text-xs font-semibold transition hover:bg-teal-50 hover:cursor-pointer"
        style={{ color: TEAL, borderColor: TEAL_BORDER }}
      >
        <Camera className="h-3.5 w-3.5" /> Use camera
      </button>

      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={IMAGE_ACCEPT}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = ""; // lets the same file be picked again after an error
        }}
      />
      {file && !error && (
        <p className="mt-1 truncate text-gray-500" style={{ maxWidth: "7rem", fontSize: "11px" }}>
          {file.name}
        </p>
      )}
      {error && (
        <p className="mt-1 text-red-500" style={{ maxWidth: "7rem", fontSize: "11px" }}>{error}</p>
      )}

      <CameraCaptureModal
        open={cameraOpen}
        label={label}
        onCapture={pick}
        onClose={() => setCameraOpen(false)}
      />
    </div>
  );
}

// The scan only fills Step 2. Name and profession are used to warn, never to
// overwrite what the doctor typed in Step 1.
function namesMatch(a, b) {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  return x.includes(y) || y.includes(x);
}

function licenseScanWarnings(result, form) {
  const warnings = [];
  if (result.last_name && form.lName && !namesMatch(result.last_name, form.lName)) {
    warnings.push(`The last name on your ID (${result.last_name}) doesn't match the one you entered (${form.lName}).`);
  }
  if (result.first_name && form.fName && !namesMatch(result.first_name, form.fName)) {
    warnings.push(`The first name on your ID (${result.first_name}) doesn't match the one you entered (${form.fName}).`);
  }
  if (result.profession && !isPhysicianProfession(result.profession)) {
    warnings.push(`Your ID lists the profession as "${result.profession}". Talk2Doc doctor accounts need a PRC physician ID. Please make sure you uploaded the right one.`);
  }
  return warnings;
}

// Some IDs show the doctor's specialty instead of "Physician". Those still
// qualify, so they get a green note instead of a warning.
const PHYSICIAN_RE = /physician|medicine/i;
const SPECIALTY_RE =
  /pediatric|paediatric|surg|obstetric|gyn|cardio|neuro|dermat|psychiatr|ophthalm|otolaryng|radiol|anesthes|anaesthes|patholog|oncolog|urolog|orthop|gastro|endocrin|nephrol|pulmon|rheumat|hematol|infectious|geriatr|emergency|family/i;

function isPhysicianProfession(profession) {
  return PHYSICIAN_RE.test(profession) || SPECIALTY_RE.test(profession);
}

function licenseScanNote(result) {
  const p = result.profession;
  if (!p || PHYSICIAN_RE.test(p) || !SPECIALTY_RE.test(p)) return null;
  return `Your ID lists your specialty as "${p}". You qualify as a licensed physician, so you can continue.`;
}

// What the scan found that the doctor should double-check, one bullet each:
// a scan problem (not a PRC ID, unreadable, server error) or a mismatch
// with Step 1. A clean scan shows nothing here — its confirmation is the
// ScanFilledModal pop-up.
function ScanStatus({ scan, form }) {
  if (scan.status === "idle") return null;
  if (scan.status === "scanning") {
    return (
      <p className="mt-3 flex items-center gap-2 text-xs text-gray-500" role="status">
        <LoaderCircle className="h-4 w-4 animate-spin" style={{ color: TEAL }} />
        Reading your license...
      </p>
    );
  }
  const issues =
    scan.status === "done"
      ? scan.result
        ? licenseScanWarnings(scan.result, form)
        : []
      : [scan.message];
  const note = scan.status === "done" && scan.result ? licenseScanNote(scan.result) : null;
  if (!issues.length && !note) return null;
  return (
    <div className="mt-3 text-xs" role="status">
      {note && (
        <p className="flex items-start gap-1.5 font-medium" style={{ color: TEAL }}>
          <CheckCircle2 className="mt-px h-4 w-4 shrink-0" />
          {note}
        </p>
      )}
      {issues.length > 0 && (
        <div className={note ? "mt-2" : undefined}>
          <p className="font-medium text-red-500">Please check before continuing:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-red-500">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Step2({ form, set, error, frontFile, onFrontSelect, backFile, onBackSelect, scan, onPrev, onNext }) {
  const setDate = (key) => (iso) => set(key)({ target: { value: iso } });
  const statuses = ["Active", "Expiring", "Expired"];
  const currentStatus = getLicenseStatus(form.regDate, form.expiryDate);
  const uploadedCount = [frontFile, backFile].filter(Boolean).length;

  return (
    <>
      <CardHeader />
      <div className="mt-7 flex items-center justify-between">
        <h2 className="text-lg font-bold text-gray-900">Medical License</h2>
        <span
          className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
          style={
            uploadedCount === 2
              ? { backgroundColor: "#D1FAE5", color: "#059669" }
              : { backgroundColor: "#F3F4F6", color: "#6B7280" }
          }
        >
          {uploadedCount}/2 uploaded
        </span>
      </div>
      <p className="mt-1 text-xs text-gray-400">
        Upload or take clear photos of the front and back of your PRC ID. We'll read the
        details automatically and fill them in below. Your photos are processed by our AI
        provider for this purpose only.
      </p>

      <div className="mt-4 flex gap-5">
        <DocumentUploadBox label="Front" file={frontFile} onSelect={onFrontSelect} />
        <DocumentUploadBox label="Back" file={backFile} onSelect={onBackSelect} />
      </div>

      <ScanStatus scan={scan} form={form} />

      <div className="mt-5">
        <Field label="PRC License / Registration Number" required>
          <input
            className={rectangle}
            value={form.regNumber}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, "").slice(0, 7);
              set("regNumber")({ target: { value: val } });
            }}
            maxLength={7}
            inputMode="numeric"
            placeholder="e.g. 1234567"
          />
          <p className="mt-1 text-xs text-gray-400">Maximum of 7 digits (numbers only).</p>
        </Field>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
        <Field label="PRC Registration Date" required>
          <DatePicker
            value={form.regDate}
            onChange={setDate("regDate")}
            label="Registration Date"
            maxDate={new Date().toISOString().slice(0, 10)}
            triggerClassName={rectangle}
          />
          <p className="mt-1 text-xs text-gray-400">Note: please input your latest registration date.</p>
        </Field>
        <Field label="PRC ID Expiration Date" required>
          <DatePicker
            value={form.expiryDate}
            onChange={setDate("expiryDate")}
            label="Expiration Date"
            minDate={form.regDate || undefined}
            triggerClassName={rectangle}
          />
        </Field>
      </div>

      <div className="mt-5">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Validity Status
          <span className="ml-1.5 font-normal text-gray-400">(auto-detected from your license dates)</span>
        </label>
        <div className="flex flex-wrap gap-3">
          {statuses.map((s) => {
            const active = currentStatus === s;
            return (
              <span
                key={s}
                className="rounded-lg border px-6 py-2 text-sm font-medium"
                style={
                  active
                    ? { backgroundColor: TEAL, borderColor: TEAL, color: "#fff" }
                    : { backgroundColor: "#fff", borderColor: "#D1D5DB", color: "#374151" }
                }
              >
                {s}
              </span>
            );
          })}
        </div>
        {currentStatus === "Expiring" && (
          <p className="mt-2 text-xs font-medium text-amber-600">
            Notice: Your license is reaching its expiry date. Please consider getting it renewed.
          </p>
        )}
        {currentStatus === "Expired" && (
          <p className="mt-2 text-xs font-medium text-red-500">
            Notice: Your license is expired, please renew it before proceeding.
          </p>
        )}
      </div>

      <ErrorText>{error}</ErrorText>

      <div className="mt-8 flex justify-between">
        <GhostButton onClick={onPrev}>Previous</GhostButton>
        <GhostButton onClick={onNext} disabled={currentStatus === "Expired" || scan.status === "scanning"}>
          Next
        </GhostButton>
      </div>
    </>
  );
}

function Step3({ form, set, error, rules, loading, agree, setAgree, agreeDpa, setAgreeDpa, onPrev, onSubmit }) {
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  return (
    <>
      <CardHeader />
      <h2 className="mt-7 text-lg font-bold text-gray-900">Create Password</h2>

      <div className="mt-5">
        <label className="block text-sm font-semibold text-gray-700 mb-1.5">
          Password <span className="text-red-500">*</span>
        </label>
        <div className="relative">
          <input
            type={showPw ? "text" : "password"}
            className={pill + " pr-11 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
            placeholder="Enter your password"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={form.pass}
            onChange={set("pass")}
          />
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-800"
            aria-label={showPw ? "Hide password" : "Show password"}
          >
            {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-sm font-semibold text-gray-700">Set up a strong password with at least</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-6 text-xs">
          {rules.map((r) => (
            <li key={r.label} style={{ color: r.ok ? "#059669" : "#6b7280" }}>
              {r.label}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5">
        <label className="block text-sm font-semibold text-gray-700 mb-1.5">
          Confirm Password <span className="text-red-500">*</span>
        </label>
        <div className="relative">
          <input
            type={showConfirm ? "text" : "password"}
            className={pill + " pr-11 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
            placeholder="Confirm your password"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={form.confirm}
            onChange={set("confirm")}
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-800"
            aria-label={showConfirm ? "Hide password" : "Show password"}
          >
            {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {form.confirm && form.confirm !== form.pass && (
          <p className="mt-1 text-xs text-red-500">Passwords don't match.</p>
        )}
      </div>

      <div className="mt-5 flex items-start gap-2.5">
        <input
          id="agreeToTerms"
          type="checkbox"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 focus:ring-2 focus:ring-teal-200"
          style={{ accentColor: TEAL }}
        />
        <label
          htmlFor="agreeToTerms"
          className="text-xs leading-relaxed text-gray-400 cursor-pointer select-none"
        >
          By clicking Register, you confirm that you have read, understood and accepted our{" "}
          <a href="/ToS" target="_blank" className="underline" style={{ color: LINK }}>
            Terms and Conditions
          </a>{" "}
          and{" "}
          <a href="/privacy-policy" target="_blank" className="underline" style={{ color: LINK }}>
            Privacy Policy
          </a>
        </label>
      </div>

      <div className="mt-4 flex items-start gap-2.5">
        <input
          id="agreeDpa"
          type="checkbox"
          checked={agreeDpa}
          onChange={(e) => setAgreeDpa(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 focus:ring-2 focus:ring-teal-200"
          style={{ accentColor: TEAL }}
        />
        <label
          htmlFor="agreeDpa"
          className="text-xs leading-relaxed text-gray-400 cursor-pointer select-none"
        >
          I consent to the collection, processing, and storage of my personal and sensitive professional information in compliance with the{" "}
          <a href="/privacy-policy" target="_blank" className="underline" style={{ color: LINK }}>
            Data Privacy Act of 2012 (RA 10173)
          </a>
          .
        </label>
      </div>

      <ErrorText>{error}</ErrorText>

      <div className="mt-7 flex justify-between">
        <GhostButton onClick={onPrev}>Previous</GhostButton>
        <GhostButton onClick={onSubmit} disabled={loading || !agree || !agreeDpa}>
          {loading ? "Registering..." : "Register"}
        </GhostButton>
      </div>
    </>
  );
}

const defaultDoctorSession = {
  step: 1,
  form: {
    fName: "", mName: "", lName: "", suffix: "", dob: "", phone: "", email: "", location: "",
    licenseNumber: "", regNumber: "", regDate: "", expiryDate: "",
    pass: "", confirm: "",
  },
  agree: false,
  agreeDpa: false,
};

const IDLE_SCAN = { status: "idle", message: "", result: null };

export default function DoctorRegister() {
  const [saved] = useState(() => loadSession(SESSION_KEY, defaultDoctorSession));
  const [step, setStep] = useState(saved.step);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusModal, setStatusModal] = useState(null);
  // Registered, waiting for the email link to be opened (on any device).
  // Restored after a reload so the page returns to the waiting window.
  const [pendingVerification, setPendingVerification] = useState(loadPendingVerification);

  const navigate = useNavigate();

  // The password fields aren't restored or saved with the rest of the form: a
  // password must not sit readable in the browser. Asked for again after a reload.
  const [form, setForm] = useState({ ...saved.form, pass: "", confirm: "" });

  // Selected files can't survive sessionStorage (browsers don't allow
  // serializing File objects), so they're re-prompted if the user navigates
  // away and back; everything else on this page is restored.
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);

  // The scan runs from the file handlers (not an effect) once both photos
  // are in. scanIdRef makes sure an older, slower scan can't overwrite the
  // result of a newer one when a photo is replaced mid-scan.
  const [scan, setScan] = useState(IDLE_SCAN);
  // Shows the "Details filled in" pop-up after a scan fills the form.
  const [filledNotice, setFilledNotice] = useState(false);
  const scanIdRef = useRef(0);

  const runScan = async (front, back) => {
    const id = ++scanIdRef.current;
    setScan({ status: "scanning", message: "", result: null });
    try {
      const r = await scanDoctorLicense(front, back);
      if (id !== scanIdRef.current) return;
      if (!r.is_prc_id) {
        setScan({
          status: "error",
          message: "These photos don't look like a PRC ID. Please check them, or enter your details manually.",
          result: null,
        });
        return;
      }
      const filled = Boolean(r.registration_number || r.registration_date || r.expiry_date);
      if (filled) {
        setForm((f) => ({
          ...f,
          regNumber: r.registration_number || f.regNumber,
          regDate: r.registration_date || f.regDate,
          expiryDate: r.expiry_date || f.expiryDate,
        }));
        setFilledNotice(true);
      }
      setScan({
        status: filled ? "done" : "error",
        message: filled
          ? "Details filled in from your ID. Please check them and correct any mistakes."
          : "We couldn't read the details from your photos. Please enter them manually.",
        result: r,
      });
    } catch (err) {
      if (id !== scanIdRef.current) return;
      setScan({ status: "error", message: extractError(err), result: null });
    }
  };

  // Each photo arrives after it has been shrunk (asynchronously), so the
  // handler that receives it can be from an older render. The ref always
  // holds both latest photos, so whichever arrives second starts the scan.
  const photosRef = useRef({ front: null, back: null });

  const selectFront = (file) => {
    photosRef.current.front = file;
    setFrontFile(file);
    const { back } = photosRef.current;
    if (file && back) runScan(file, back);
  };

  const selectBack = (file) => {
    photosRef.current.back = file;
    setBackFile(file);
    const { front } = photosRef.current;
    if (file && front) runScan(front, file);
  };
  const [agree, setAgree] = useState(Boolean(saved.agree));
  const [agreeDpa, setAgreeDpa] = useState(Boolean(saved.agreeDpa));

  useEffect(() => {
    saveSession(SESSION_KEY, { step, form: { ...form, pass: "", confirm: "" }, agree, agreeDpa });
  }, [step, form, agree, agreeDpa]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const rules = [
    { label: "8 characters", ok: form.pass.length >= 8 },
    { label: "1 number", ok: /[0-9]/.test(form.pass) },
    { label: "1 special character", ok: /[^A-Za-z0-9]/.test(form.pass) },
    { label: "1 uppercase alphabet", ok: /[A-Z]/.test(form.pass) },
    { label: "1 lowercase alphabet", ok: /[a-z]/.test(form.pass) },
  ];

  const validateStep1 = () => {
    if (!form.fName || !form.lName || !form.dob || !form.phone || !form.email || !form.location.trim()) {
      setError("Please fill in all required fields before continuing.");
      return false;
    }
    if (!isValidName(form.fName) || !isValidName(form.lName) || (form.mName && !isValidName(form.mName))) {
      setError("Names can only contain letters, spaces, hyphens, and apostrophes.");
      return false;
    }
    if (!isValidSuffix(form.suffix)) {
      setError("Suffix can only contain letters and periods (e.g. Jr., III).");
      return false;
    }
    if (!isPastOrPresentDate(form.dob)) {
      setError("Please enter a valid date of birth.");
      return false;
    }
    if (!isValidPhone(form.phone)) {
      setError("Please enter a valid phone number (e.g. 09123456789).");
      return false;
    }
    if (!isValidEmail(form.email)) {
      setError("Please enter a valid email address.");
      return false;
    }
    setError("");
    return true;
  };

  const validateStep2 = () => {
    if (!form.regNumber || !form.regDate || !form.expiryDate) {
      setError("Please fill in all required fields before continuing.");
      return false;
    }
    if (!isValidLicenseNumber(form.regNumber)) {
      setError("PRC License / Registration number must be numbers with a maximum of 7 digits.");
      return false;
    }
    if (!isPastOrPresentDate(form.regDate)) {
      setError("Please enter a valid date of registration.");
      return false;
    }
    if (!isValidDate(form.expiryDate)) {
      setError("Please enter a valid expiry date.");
      return false;
    }
    if (!isDateAfter(form.expiryDate, form.regDate)) {
      setError("Expiry date must be after the date of registration.");
      return false;
    }
    if (!frontFile || !backFile) {
      setError("Please upload both the front and back of your medical license.");
      return false;
    }
    if (getLicenseStatus(form.regDate, form.expiryDate) === "Expired") {
      setError("Notice: Your license is expired, please renew it before proceeding.");
      return false;
    }
    setError("");
    return true;
  };

  const validateStep3 = () => {
    if (!rules.every((r) => r.ok)) {
      setError("Your password does not meet all requirements.");
      return false;
    }
    if (form.pass !== form.confirm) {
      setError("Passwords don't match.");
      return false;
    }
    if (!agree || !agreeDpa) {
      setError("You must agree to both the Terms and Conditions / Privacy Policy and the Data Privacy Act (DPA) consent to proceed.");
      return false;
    }
    setError("");
    return true;
  };

  const goTo = (target) => {
    setError("");
    setStep(target);
  };

  // Runs once VerifyEmailWaiting sees the account verified.
  const handleVerified = () => {
    clearPendingVerification();
    setPendingVerification(null);
    endRegistrationSession();
    clearSession(SESSION_KEY);
    setStatusModal({ status: "success", title: "Account Verified!", message: "You can now log in." });
  };

  // The account is gone, so the next submit creates it again. Back on the first
  // step: moving forward from there re-prompts for license photos lost to a reload.
  const handleRegistrationCancelled = () => {
    clearPendingVerification();
    setPendingVerification(null);
    goTo(1);
  };

  // The component handles validation + UI state. The network call and field
  // mapping live in registerDoctor() inside the service.
  const handleRegister = async () => {
    if (!validateStep3()) return;
    setError("");
    setLoading(true);
    setStatusModal({ status: "loading", title: "Creating your account...", message: "Please wait while we set things up." });
    try {
      await registerDoctor(form, frontFile, backFile);   // <-- one clean call, mapping done inside
      setStatusModal(null);
      markRegistrationSession();
      setPendingVerification(savePendingVerification(form.email.trim()));
    } catch (err) {
      setStatusModal(null);
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full flex-col" style={{ background: PAGE_BG }}>
      {/* Same top bar as LogIn.jsx / PatientRegister.jsx: the logo, the
          Back button under it, and the card centred below. */}
      <header className="flex flex-col items-start gap-3 px-5 py-4 sm:px-8 sm:py-6">
        <Link to="/">
          <LogoDisplay />
        </Link>
        <BackButton />
      </header>

      <main className="flex flex-1 items-start justify-center px-4 pb-16 sm:items-center">
      <div className="w-full max-w-2xl rounded-3xl bg-white p-7 shadow-xl ring-1 ring-gray-100 sm:p-9">
        {step === 1 && (
          <Step1
            form={form}
            set={set}
            error={error}
            onNext={() => { if (validateStep1()) goTo(2); }}
          />
        )}
        {step === 2 && (
          <Step2
            form={form}
            set={set}
            error={error}
            frontFile={frontFile}
            onFrontSelect={selectFront}
            backFile={backFile}
            onBackSelect={selectBack}
            scan={scan}
            onPrev={() => goTo(1)}
            onNext={() => { if (validateStep2()) goTo(3); }}
          />
        )}
        {step === 3 && (
          <Step3
            form={form}
            set={set}
            error={error}
            rules={rules}
            loading={loading}
            agree={agree}
            setAgree={setAgree}
            agreeDpa={agreeDpa}
            setAgreeDpa={setAgreeDpa}
            onPrev={() => goTo(2)}
            onSubmit={handleRegister}
          />
        )}
      </div>
      </main>

      <ScanFilledModal open={filledNotice} onClose={() => setFilledNotice(false)} />

      <StatusModal
        open={Boolean(statusModal)}
        status={statusModal?.status}
        title={statusModal?.title}
        message={statusModal?.message}
        accent={TEAL}
        onClose={statusModal?.status === "success" ? () => navigate("/login") : undefined}
      />

      {pendingVerification && (
        <VerifyEmailWaiting
          email={pendingVerification.email}
          sentAt={pendingVerification.sentAt}
          accent={TEAL}
          onVerified={handleVerified}
          onResent={() => setPendingVerification(savePendingVerification(pendingVerification.email))}
          onCancelled={handleRegistrationCancelled}
        />
      )}
    </div>
  );
}
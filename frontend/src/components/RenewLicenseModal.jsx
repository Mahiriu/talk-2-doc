import { useRef, useState, useEffect } from "react";
import { Camera, X } from "lucide-react";

import { renewMyLicense } from "../api/doctorProfileHandler";
import {
  isValidLicenseNumber,
  isPastOrPresentDate,
  isValidDate,
  isDateAfter,
} from "../utils/validators";
import DatePicker from "./DatePicker";
import { prepareLicenseImage, IMAGE_ACCEPT } from "../utils/imageProcessing";

const TEAL = "#14b8a6";
const TEXT_DARK = "#1f2731";
const TEXT_MUTE = "#5c6166";
const CARD_BORDER = "#eef0f2";
const DANGER = "#dc2626";

const inputClass =
  "w-full rounded-lg border border-gray-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";
const labelClass = "mb-1 block text-xs font-semibold text-gray-600";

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
  const [fileError, setFileError] = useState("");

  // Same rule as registration: JPEG, PNG or WEBP only, shrunk before upload.
  const pick = async (picked) => {
    if (!picked) return;
    try {
      setFileError("");
      onSelect(await prepareLicenseImage(picked));
    } catch (err) {
      setFileError(err.message);
    }
  };

  return (
    <div>
      <p className={labelClass}>
        {label} <span className="text-red-500">*</span>
      </p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex h-24 w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-dashed border-gray-300 bg-gray-50 px-2 text-center transition hover:bg-gray-100"
      >
        {preview ? (
          <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <>
            <Camera className="h-5 w-5 text-gray-400" />
            <span className="text-xs font-semibold" style={{ color: TEAL }}>
              Click to upload
            </span>
            <span className="text-[0.6875rem] text-gray-400">JPG, PNG, WEBP · Max 10 MB</span>
          </>
        )}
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
      {file && !fileError && (
        <p className="mt-1 truncate text-xs text-gray-500">{file.name}</p>
      )}
      {fileError && <p className="mt-1 text-xs text-red-500">{fileError}</p>}
    </div>
  );
}

// Lets a doctor whose license is expiring/expired submit fresh license
// details + photos. Always creates a new DoctorLicense row via POST
// /me/license (same endpoint used at registration), which resets
// verification to pending — matching how the backend already treats every
// license submission as one to be re-reviewed.
export default function RenewLicenseModal({ open, currentLicense, onClose, onRenewed }) {
  const [form, setForm] = useState({
    license_number: "",
    registration_number: "",
    registration_date: "",
    expiry_date: "",
    issuing_authority: "",
  });
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setForm({
      license_number: currentLicense?.license_number || "",
      registration_number: currentLicense?.registration_number || "",
      registration_date: "",
      expiry_date: "",
      issuing_authority: currentLicense?.issuing_authority || "",
    });
    setFrontFile(null);
    setBackFile(null);
    setError("");
  }, [open, currentLicense]);

  if (!open) return null;

  const maxExpiryDateIso = form.registration_date
    ? (() => {
        const d = new Date(form.registration_date);
        if (Number.isNaN(d.getTime())) return undefined;
        const maxD = new Date(d.getFullYear() + 3, d.getMonth(), d.getDate());
        return maxD.toISOString().slice(0, 10);
      })()
    : undefined;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const validate = () => {
    if (
      !form.license_number.trim() ||
      !form.registration_number.trim() ||
      !form.registration_date ||
      !form.expiry_date
    ) {
      return "Please fill in all required fields.";
    }
    if (!isValidLicenseNumber(form.license_number) || !isValidLicenseNumber(form.registration_number)) {
      return "License and registration numbers must be numbers with a maximum of 7 digits.";
    }
    if (!isPastOrPresentDate(form.registration_date)) {
      return "Please enter a valid date of registration.";
    }
    if (!isValidDate(form.expiry_date)) {
      return "Please enter a valid expiry date.";
    }
    if (!isDateAfter(form.expiry_date, form.registration_date)) {
      return "Expiry date must be after the date of registration.";
    }
    const regDate = new Date(form.registration_date);
    const maxExpiry = new Date(regDate.getFullYear() + 3, regDate.getMonth(), regDate.getDate());
    const expDate = new Date(form.expiry_date);
    if (expDate > maxExpiry) {
      return "Medical license validity cannot exceed 3 years from the date of registration.";
    }
    if (!frontFile || !backFile) {
      return "Please upload both the front and back of your renewed license.";
    }
    return "";
  };

  const handleSave = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const license = await renewMyLicense(
        {
          license_number: form.license_number.trim(),
          registration_number: form.registration_number.trim(),
          registration_date: form.registration_date,
          expiry_date: form.expiry_date,
          issuing_authority: form.issuing_authority.trim(),
        },
        frontFile,
        backFile
      );
      onRenewed(license);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-8">
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold" style={{ color: TEXT_DARK }}>
            Renew Medical License
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="text-slate-400 hover:text-slate-600 disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <p className="mb-4 text-xs" style={{ color: TEXT_MUTE }}>
          Submit your renewed license details and photos. This resets your account to pending staff
          re-verification.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <DocumentUploadBox label="License Front" file={frontFile} onSelect={setFrontFile} />
          <DocumentUploadBox label="License Back" file={backFile} onSelect={setBackFile} />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Medical License Number (PRC)</label>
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
            <p className="mt-1 text-xs" style={{ color: TEXT_MUTE }}>Max 7 digits</p>
          </div>
          <div>
            <label className={labelClass}>Registration Number</label>
            <input
              className={inputClass}
              value={form.registration_number}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 7);
                setForm((f) => ({ ...f, registration_number: val }));
              }}
              maxLength={7}
              inputMode="numeric"
              placeholder="e.g. 1234567"
            />
            <p className="mt-1 text-xs" style={{ color: TEXT_MUTE }}>Max 7 digits</p>
          </div>
          <div>
            <label className={labelClass}>Date of Registration</label>
            <DatePicker
              value={form.registration_date}
              onChange={(iso) => setForm((f) => ({ ...f, registration_date: iso }))}
              label="Date of Registration"
              maxDate={new Date().toISOString().slice(0, 10)}
              triggerClassName={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Expiry Date</label>
            <DatePicker
              value={form.expiry_date}
              onChange={(iso) => setForm((f) => ({ ...f, expiry_date: iso }))}
              label="Expiry Date"
              minDate={form.registration_date || undefined}
              maxDate={maxExpiryDateIso}
              triggerClassName={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Issuing Authority</label>
            <input className={inputClass} value={form.issuing_authority} onChange={set("issuing_authority")} />
          </div>
        </div>

        {error && (
          <p className="mt-4 text-sm" style={{ color: DANGER }}>
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: CARD_BORDER }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            style={{ background: TEAL }}
          >
            {saving ? "Saving…" : "Save & Submit"}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useState, useRef, useEffect } from "react";
import { Camera } from "lucide-react";
import { submitParentalConsent } from "../api/patientProfileHandler";
import { extractError } from "../api/authService";
import { FAMILY_ROLES, GUARDIAN_ID_TYPES } from "../constants/parentalConsent";

const TEAL = "#0E8C7D";

const rectangle =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

// Builds/revokes an object URL preview for a selected image File. Copied from
// DoctorRegister.jsx (same duplication pattern already used by RenewLicenseModal.jsx)
// so this modal doesn't depend on DoctorRegister's unexported local helpers.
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

// Pixel-identical to DoctorRegister.jsx's DocumentUploadBox, per the styling
// requirement for ID media inputs.
function DocumentUploadBox({ label, file, onSelect }) {
  const inputRef = useRef(null);
  const preview = useFilePreview(file);

  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-gray-600">
        {label} <span className="text-red-500">*</span>
      </p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex h-24 w-28 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-dashed border-gray-300 bg-gray-50 px-2 text-center transition hover:bg-gray-100 hover:cursor-pointer"
      >
        {preview ? (
          <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <>
            <Camera className="h-5 w-5 text-gray-400" />
            <span className="font-semibold leading-none" style={{ color: TEAL, fontSize: "11px" }}>
              Click to Upload
            </span>
            <span className="leading-tight text-gray-400" style={{ fontSize: "9px" }}>
              or drag and drop
            </span>
            <span className="leading-tight text-gray-400" style={{ fontSize: "9px" }}>
              Max File Size: 10 MB
            </span>
          </>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept="image/*,.pdf"
        onChange={(e) => onSelect(e.target.files?.[0] || null)}
      />
      {file && (
        <p className="mt-1 truncate text-gray-500" style={{ maxWidth: "7rem", fontSize: "11px" }}>
          {file.name}
        </p>
      )}
    </div>
  );
}

// Blocking modal shown right after registering a minor patient — no close
// button, no backdrop dismiss, no skip. The still-valid access token saved by
// registerPatient() (PatientRegister.jsx hasn't logged out yet) authenticates
// the POST this modal makes. Submit stays disabled until every field is filled.
export default function ParentalConsentModal({ open, onSubmitted }) {
  const [guardianName, setGuardianName] = useState("");
  const [familyRole, setFamilyRole] = useState("");
  const [idType, setIdType] = useState("");
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const canSubmit =
    guardianName.trim() && familyRole && idType && frontFile && backFile && consentChecked && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError("");
    try {
      await submitParentalConsent({ guardianName: guardianName.trim(), familyRole, idType }, frontFile, backFile);
      onSubmitted();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-8">
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl sm:p-7">
        <h2 className="text-lg font-bold text-gray-900">Parental Consent Required</h2>
        <p className="mt-1 text-xs text-gray-500">
          Since you're under 18, a parent or legal guardian must provide consent before you can continue.
        </p>

        <div className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">
              Guardian's Full Name <span className="text-red-500">*</span>
            </label>
            <input
              className={rectangle}
              placeholder="Enter guardian's full name"
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">
              Relationship to Patient <span className="text-red-500">*</span>
            </label>
            <select className={rectangle} value={familyRole} onChange={(e) => setFamilyRole(e.target.value)}>
              <option value="">Select relationship…</option>
              {FAMILY_ROLES.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">
              Guardian's Valid ID Type <span className="text-red-500">*</span>
            </label>
            <select className={rectangle} value={idType} onChange={(e) => setIdType(e.target.value)}>
              <option value="">Select ID type…</option>
              {GUARDIAN_ID_TYPES.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-semibold text-slate-700">
              Guardian's Valid ID Photos <span className="text-red-500">*</span>
            </p>
            <div className="flex gap-5">
              <DocumentUploadBox label="Front" file={frontFile} onSelect={setFrontFile} />
              <DocumentUploadBox label="Back" file={backFile} onSelect={setBackFile} />
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <input
              id="parentalConsentCheckbox"
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 focus:ring-2 focus:ring-teal-200"
              style={{ accentColor: TEAL }}
            />
            <label htmlFor="parentalConsentCheckbox" className="cursor-pointer select-none text-xs leading-relaxed text-gray-600">
              I confirm that I am the parent/legal guardian of the registering patient and I consent to their
              registration and use of Talk2Doc.
            </label>
          </div>
        </div>

        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit}
          className="mt-6 w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: TEAL }}
        >
          {submitting ? "Submitting…" : "Submit Consent"}
        </button>
      </div>
    </div>
  );
}

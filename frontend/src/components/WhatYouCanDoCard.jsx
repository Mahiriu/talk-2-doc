import { useEffect, useRef, useState } from "react";
import { ListChecks, IdCard, MessageSquareWarning, UploadCloud, FileEdit } from "lucide-react";
import { getVerificationRequirements } from "../api/verificationHandler";
import { getMyLicenses, uploadVerificationDocument } from "../api/doctorProfileHandler";
import RenewLicenseModal from "./RenewLicenseModal";
import { ID_DOCUMENT_TYPES } from "../constants/verification";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  green: "#16a34a",
  amberBg: "#fffbeb",
  amberBorder: "#fde68a",
  amberText: "#b45309",
  danger: "#dc2626",
};

// Codes here open the license-details modal (they're all fields/photos that
// live on DoctorLicense and are edited together via RenewLicenseModal).
// Keep in sync with backend/doctors/requirements.py's REQUIREMENT_CHOICES.
const LICENSE_CODES = new Set([
  "license_certificate_clarity",
  "license_number_format",
  "registration_number_format",
  "issuing_authority",
  "license_validity_dates",
]);
const ID_CODE = "valid_id_clarity";

function RequirementBadge({ children }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ background: Colors.blueTint, color: Colors.blue }}
    >
      {children}
    </span>
  );
}

// Reusable, self-contained doctor-facing card: given the doctor's latest
// verification record, shows exactly what staff flagged ("What you can
// do:") with the right input for each item — a license-details editor,
// an ID re-upload control, or a plain message for "Other". Renders nothing
// unless there's something to act on. Drop it anywhere a doctor's
// verification status is shown (currently DoctorProfile.jsx). Render with
// `key={verification.id}` so a new request remounts it fresh instead of
// carrying over the previous request's upload feedback.
export default function WhatYouCanDoCard({ verification, onUpdated }) {
  const [options, setOptions] = useState([]);
  const [license, setLicense] = useState(null);
  const [renewing, setRenewing] = useState(false);
  const [idType, setIdType] = useState(ID_DOCUMENT_TYPES[0].key);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [idUploaded, setIdUploaded] = useState(false);
  const fileInputRef = useRef(null);

  const codes = verification?.requested_requirements || [];
  const licenseCodes = codes.filter((c) => LICENSE_CODES.has(c));
  const wantsId = codes.includes(ID_CODE);
  const wantsOther = codes.includes("other");
  const show = verification?.status === "needs_more_info" && codes.length > 0;

  useEffect(() => {
    if (!show) return;
    getVerificationRequirements().then(setOptions).catch(() => {});
    getMyLicenses()
      .then((rows) => setLicense(rows?.[0] || null))
      .catch(() => {});
  }, [show]);

  if (!show) return null;

  const labelFor = (code) => options.find((o) => o.code === code)?.label || code;

  const handleIdUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setUploadError("");
    try {
      await uploadVerificationDocument(idType, file);
      setIdUploaded(true);
      onUpdated?.();
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <div className="flex items-start gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          style={{ background: Colors.blueTint, color: Colors.blue }}
        >
          <ListChecks size={18} />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-bold" style={{ color: Colors.textDark }}>What you can do:</h3>
          <p className="mt-0.5 text-xs" style={{ color: Colors.textMute }}>
            Staff flagged the items below before they can approve your verification.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {licenseCodes.length > 0 && (
          <div className="rounded-xl border p-3.5" style={{ borderColor: Colors.cardBorder }}>
            <div className="flex items-center gap-2">
              <FileEdit size={15} style={{ color: Colors.textMute }} />
              <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>License details</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {licenseCodes.map((code) => (
                <RequirementBadge key={code}>{labelFor(code)}</RequirementBadge>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRenewing(true)}
              className="mt-3 w-full rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90 sm:w-auto"
              style={{ background: Colors.blue }}
            >
              Update License Details
            </button>
          </div>
        )}

        {wantsId && (
          <div className="rounded-xl border p-3.5" style={{ borderColor: Colors.cardBorder }}>
            <div className="flex items-center gap-2">
              <IdCard size={15} style={{ color: Colors.textMute }} />
              <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>{labelFor(ID_CODE)}</p>
            </div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <select
                value={idType}
                onChange={(e) => setIdType(e.target.value)}
                className="flex-1 rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none"
                style={{ borderColor: Colors.cardBorder }}
              >
                {ID_DOCUMENT_TYPES.map(({ key, label }) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="shrink-0 rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90 disabled:opacity-50"
                style={{ background: Colors.blue }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <UploadCloud size={14} />
                  {uploading ? "Uploading…" : "Upload"}
                </span>
              </button>
              <input ref={fileInputRef} type="file" accept="image/*,.pdf" className="hidden" onChange={handleIdUpload} />
            </div>
            {idUploaded && (
              <p className="mt-1.5 text-xs font-medium" style={{ color: Colors.green }}>
                Uploaded — ready to resubmit for verification.
              </p>
            )}
            {uploadError && (
              <p className="mt-1.5 text-xs" style={{ color: Colors.danger }}>{uploadError}</p>
            )}
          </div>
        )}

        {wantsOther && verification.review_notes && (
          <div className="rounded-xl px-3.5 py-3" style={{ background: Colors.amberBg, border: `1px solid ${Colors.amberBorder}` }}>
            <div className="flex items-center gap-2">
              <MessageSquareWarning size={15} style={{ color: Colors.amberText }} />
              <p className="text-xs font-semibold" style={{ color: Colors.amberText }}>Message from staff</p>
            </div>
            <p className="mt-1 text-sm" style={{ color: Colors.textDark }}>{verification.review_notes}</p>
          </div>
        )}
      </div>

      <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>
        Once you've made these updates, use "Submit for Verification" below to notify staff again.
      </p>

      {renewing && (
        <RenewLicenseModal
          open={renewing}
          currentLicense={license}
          onClose={() => setRenewing(false)}
          onRenewed={() => {
            setRenewing(false);
            onUpdated?.();
          }}
        />
      )}
    </div>
  );
}

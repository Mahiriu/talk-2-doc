import { useEffect, useRef, useState } from "react";
import { ListChecks, IdCard, MessageSquareWarning, UploadCloud, FileEdit, FileText } from "lucide-react";
import { getVerificationRequirements } from "../api/verificationHandler";
import {
  uploadVerificationDocument,
  submitForVerification,
} from "../api/doctorProfileHandler";
import { resolveMediaUrl } from "../api/axios";
import RenewLicenseModal from "./RenewLicenseModal";
import { ID_DOCUMENT_TYPES } from "../constants/verification";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp)$/i;
const isImageFile = (name) => Boolean(name && IMAGE_EXTENSIONS.test(name));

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
//
// `license` and `existingDocs` are owned by the parent (DoctorProfile) and
// shared with VerificationDocumentsCard, so a renewal/upload made here shows
// up there too without a page reload — call `onUpdated` after any change.
export default function WhatYouCanDoCard({ verification, license = null, existingDocs = [], onUpdated }) {
  const [options, setOptions] = useState([]);
  const [renewing, setRenewing] = useState(false);
  const [licenseUpdated, setLicenseUpdated] = useState(false);
  const [idType, setIdType] = useState(ID_DOCUMENT_TYPES[0].key);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const fileInputRef = useRef(null);

  const codes = verification?.requested_requirements || [];
  const licenseCodes = codes.filter((c) => LICENSE_CODES.has(c));
  const wantsId = codes.includes(ID_CODE);
  const wantsOther = codes.includes("other");
  const show = verification?.status === "needs_more_info" && codes.length > 0;

  useEffect(() => {
    if (!show) return;
    getVerificationRequirements().then(setOptions).catch(() => {});
  }, [show]);

  // Revoke the previous local preview URL whenever it's replaced/unmounted,
  // so picking several files in a row doesn't leak object URLs.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!show) return null;

  const labelFor = (code) => options.find((o) => o.code === code)?.label || code;

  const existingDocForType = existingDocs.find((d) => d.document_type === idType);
  const previewSrc =
    previewUrl || (existingDocForType && isImageFile(existingDocForType.original_filename)
      ? resolveMediaUrl(existingDocForType.file_url)
      : null);
  const previewFileName = selectedFile?.name || (!previewSrc ? existingDocForType?.original_filename : null);

  const handleFileChosen = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(file.type.startsWith("image/") ? URL.createObjectURL(file) : null);
    setSubmitError("");
  };

  // Merges "upload the new ID" and "resubmit for review" into one action so
  // fixing the flagged ID doesn't require scrolling down to the separate
  // Submit for Verification button further down the page.
  const handleUploadAndSubmit = async () => {
    if (!selectedFile) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await uploadVerificationDocument(idType, selectedFile);
      await submitForVerification();
      setSubmitted(true);
      // Give the doctor a moment to actually see the grayed-out confirmation
      // before onUpdated's refetch flips the parent's status away from
      // needs_more_info and unmounts this whole card out from under them.
      setTimeout(() => onUpdated?.(), 1500);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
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
              onClick={() => !licenseUpdated && setRenewing(true)}
              disabled={licenseUpdated}
              className="mt-3 w-full rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              style={{ background: licenseUpdated ? "#9ca3af" : Colors.blue }}
            >
              {licenseUpdated ? "This has been displayed for verification" : "Update License Details"}
            </button>
          </div>
        )}

        {wantsId && (
          <div className="rounded-xl border p-3.5" style={{ borderColor: Colors.cardBorder }}>
            <div className="flex items-center gap-2">
              <IdCard size={15} style={{ color: Colors.textMute }} />
              <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>{labelFor(ID_CODE)}</p>
            </div>

            <div className="mt-2.5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => !submitted && fileInputRef.current?.click()}
                disabled={submitted}
                aria-label="Choose an ID photo"
                className="flex h-24 w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed transition disabled:cursor-not-allowed disabled:opacity-60"
                style={{ borderColor: Colors.cardBorder, background: "#f9fafb" }}
              >
                {previewSrc ? (
                  <img src={previewSrc} alt="Selected ID" className="h-full w-full object-cover" />
                ) : previewFileName ? (
                  <span className="flex flex-col items-center gap-1 px-1.5 text-center text-[0.625rem]" style={{ color: Colors.textDark }}>
                    <FileText size={18} style={{ color: Colors.textMute }} />
                    <span className="line-clamp-2 break-all">{previewFileName}</span>
                  </span>
                ) : (
                  <span className="flex flex-col items-center gap-1 px-1.5 text-center text-[0.6875rem]" style={{ color: Colors.textMute }}>
                    <UploadCloud size={18} />
                    Click to choose a file
                  </span>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <select
                  value={idType}
                  onChange={(e) => setIdType(e.target.value)}
                  disabled={submitted}
                  className="w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none disabled:opacity-50"
                  style={{ borderColor: Colors.cardBorder }}
                >
                  {ID_DOCUMENT_TYPES.map(({ key, label }) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleUploadAndSubmit}
                  disabled={submitted || submitting || !selectedFile}
                  className="mt-2 w-full rounded-full px-4 py-2 text-xs font-semibold text-white transition active:brightness-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{ background: submitted ? "#9ca3af" : Colors.blue }}
                >
                  <span className="inline-flex items-center justify-center gap-1.5">
                    {!submitted && <UploadCloud size={14} />}
                    {submitted
                      ? "Information has been displayed for review"
                      : submitting
                      ? "Uploading…"
                      : "Upload"}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={handleFileChosen}
                  disabled={submitted}
                />
              </div>
            </div>

            {submitError && (
              <p className="mt-1.5 text-xs" style={{ color: Colors.danger }}>{submitError}</p>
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

      {(licenseCodes.length > 0 || wantsOther) && (
        <p className="mt-4 text-xs" style={{ color: Colors.textMute }}>
          {licenseCodes.length > 0
            ? "Once you've updated your license details, use \"Submit for Verification\" below to notify staff again."
            : "Once you've addressed the message above, use \"Submit for Verification\" below to notify staff again."}
        </p>
      )}

      {renewing && (
        <RenewLicenseModal
          open={renewing}
          currentLicense={license}
          onClose={() => setRenewing(false)}
          onRenewed={() => {
            setRenewing(false);
            setLicenseUpdated(true);
            onUpdated?.();
          }}
        />
      )}
    </div>
  );
}

// Single source of truth for the doctor's self-service verification progress
// (used by DoctorProfile's detailed checklist and DoctorDashboard's summary
// widget). All 4 steps are within the doctor's own control — staff approval
// happens after step 4 and is tracked separately by the existing
// verification_status / latestVerification banners.
import { getLicenseStatus } from "./validators";
import { ID_DOCUMENT_TYPES } from "../constants/verification";

export function getVerificationSteps({ license, docs = [], latestVerification }) {
  const steps = [
    {
      key: "license_submitted",
      label: "Submit your medical license",
      complete: Boolean(license),
    },
    {
      key: "license_active",
      label: "Keep your license active",
      complete: license
        ? getLicenseStatus(license.registration_date, license.expiry_date) === "Active"
        : false,
    },
    {
      key: "valid_id",
      label: "Upload a valid government ID",
      complete: docs.some((d) => ID_DOCUMENT_TYPES.some(({ key }) => key === d.document_type)),
    },
    {
      key: "submitted",
      label: "Submit your account for verification",
      complete: Boolean(latestVerification) && latestVerification.status !== "rejected",
    },
  ];

  const completedCount = steps.filter((s) => s.complete).length;
  return { steps, completedCount, total: steps.length, allComplete: completedCount === steps.length };
}

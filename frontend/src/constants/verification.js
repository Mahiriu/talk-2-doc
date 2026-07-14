// Shared with DoctorProfile.jsx's VerificationDocumentsCard and
// WhatYouCanDoCard so both places offer the exact same set of valid ID
// types (must match DoctorVerificationDocument.VALID_ID_TYPES on the backend).
export const ID_DOCUMENT_TYPES = [
  { key: "national_id", label: "National ID (PhilSys)" },
  { key: "passport", label: "Passport" },
  { key: "drivers_license", label: "Driver's License" },
  { key: "prc_id", label: "PRC ID" },
  { key: "voters_id", label: "Voter's ID" },
];

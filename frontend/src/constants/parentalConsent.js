// Used by the guardian consent section of PatientRegister.jsx — must match
// ParentalConsent.FamilyRole / ParentalConsent.IdType on the backend
// (backend/accounts/models.py), same convention as constants/verification.js.
export const FAMILY_ROLES = [
  { key: "parent", label: "Parent" },
  { key: "legal_guardian", label: "Legal Guardian" },
  { key: "grandparent", label: "Grandparent" },
  { key: "sibling", label: "Sibling" },
  { key: "other_relative", label: "Other Relative" },
];

export const GUARDIAN_ID_TYPES = [
  { key: "national_id", label: "National ID (PhilSys)" },
  { key: "passport", label: "Passport" },
  { key: "drivers_license", label: "Driver's License" },
  { key: "voters_id", label: "Voter's ID" },
  { key: "umid", label: "UMID" },
  { key: "postal_id", label: "Postal ID" },
];

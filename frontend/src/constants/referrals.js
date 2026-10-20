// Choices on a referral. Codes match Referral.REASONS / Referral.Category in
// backend/medical_records/models.py.

export const REFERRAL_REASONS = [
  { code: "consultation", label: "Consultation" },
  { code: "diagnostics", label: "Diagnostics" },
  { code: "treatment", label: "Treatment / procedure" },
  { code: "others", label: "Others" },
];

export const REFERRAL_CATEGORIES = [
  { code: "outpatient", label: "Outpatient" },
  { code: "emergency", label: "Emergency" },
];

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

// Vital signs, in the order they're written.
export const VITAL_SIGNS = [
  { key: "bp", label: "BP", unit: "mmHg", placeholder: "120/80" },
  { key: "hr", label: "Heart rate", unit: "bpm", placeholder: "72" },
  { key: "rr", label: "Resp. rate", unit: "/min", placeholder: "16" },
  { key: "o2", label: "O₂ sat", unit: "%", placeholder: "98" },
  { key: "temp", label: "Temp", unit: "°C", placeholder: "36.8" },
  { key: "weight", label: "Weight", unit: "kg", placeholder: "60" },
];

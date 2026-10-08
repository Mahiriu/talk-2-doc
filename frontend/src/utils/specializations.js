import { escapeRegExp } from "./phRegions";

// Common medical specializations offered by doctors on the platform. Doctors
// enter their own specialization as free text on their profile (e.g.
// "Cardiologist" or "Pediatrics, Neonatal care"), so exact/substring matching
// against the canonical label misses many real entries. Each option instead
// carries alternate keywords and is matched client-side the same way as
// PH_REGIONS.
// Keywords are matched as word-start prefixes (see specialtyMatchesSpecialization)
// so a stem like "cardiolog" also catches "Cardiologist" — except entries
// ending in "$", which are short/ambiguous whole words (e.g. "ent") that
// need a full word-boundary match to avoid matching inside unrelated words
// like "entrance".
export const SPECIALIZATIONS = [
  { label: "General Medicine", keywords: ["general medicine", "general practice", "general practitioner", "gp$"] },
  { label: "Family Medicine", keywords: ["family medicine", "family doctor", "family physician"] },
  { label: "Internal Medicine", keywords: ["internal medicine", "internist"] },
  { label: "Pediatrics", keywords: ["pediatric", "paediatric"] },
  { label: "Obstetrics & Gynecology", keywords: ["obstetric", "gynecolog", "gynaecolog", "ob-gyn", "obgyn", "ob gyn"] },
  { label: "Cardiology", keywords: ["cardiolog", "cardiac"] },
  { label: "Dermatology", keywords: ["dermatolog"] },
  { label: "Psychiatry", keywords: ["psychiatr"] },
  { label: "Neurology", keywords: ["neurolog"] },
  { label: "Orthopedics", keywords: ["orthoped", "orthopaed"] },
  { label: "Ophthalmology", keywords: ["ophthalmolog"] },
  { label: "ENT (Otorhinolaryngology)", keywords: ["ent$", "otorhinolaryngolog", "otolaryngolog"] },
  { label: "Pulmonology", keywords: ["pulmonolog", "chest medicine"] },
  { label: "Endocrinology", keywords: ["endocrinolog"] },
  { label: "Gastroenterology", keywords: ["gastroenterolog"] },
  { label: "Nephrology", keywords: ["nephrolog"] },
  { label: "Oncology", keywords: ["oncolog"] },
  { label: "Urology", keywords: ["urolog"] },
  { label: "General Surgery", keywords: ["general surgery", "surgeon", "surgery"] },
  { label: "Infectious Disease", keywords: ["infectious disease"] },
  { label: "Allergy & Immunology", keywords: ["allerg", "immunolog"] },
  { label: "Rheumatology", keywords: ["rheumatolog"] },
];

export const TELEHEALTH_SPECIALIZATIONS = SPECIALIZATIONS.map((s) => s.label);

// A doctor can hold several specializations; they're stored on the profile
// as one comma-separated string (e.g. "Cardiology, Internal Medicine"), which
// the keyword matching below already handles as-is.
export function parseSpecializations(value) {
  return (value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function joinSpecializations(list) {
  return list.join(", ");
}

// Specialization keywords are deliberately word-start stems (e.g. "cardiolog"
// so it also catches "Cardiologist"), so only the leading edge is
// word-bounded — except entries ending in "$", which mark a short/ambiguous
// whole word (e.g. "ent", "gp") that needs both ends bounded so it doesn't
// also match inside unrelated words like "entrance".
export function specialtyMatchesSpecialization(specialty, spec) {
  if (!specialty) return false;
  const text = specialty.toLowerCase();
  return spec.keywords.some((kw) => {
    const whole = kw.endsWith("$");
    const stem = whole ? kw.slice(0, -1) : kw;
    const pattern = whole ? `\\b${escapeRegExp(stem)}\\b` : `\\b${escapeRegExp(stem)}`;
    return new RegExp(pattern, "i").test(text);
  });
}

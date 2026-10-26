// Choices, validation and wording for prescription templates ("My
// Prescriptions"). Codes and rules match backend/medical_records/
// prescription_options.py — the server checks everything again.

export const DOSE_UNITS = [
  { code: "mg", one: "mg", many: "mg" },
  { code: "mcg", one: "mcg", many: "mcg" },
  { code: "g", one: "g", many: "g" },
  { code: "ml", one: "mL", many: "mL" },
  { code: "iu", one: "IU", many: "IU" },
  { code: "unit", one: "unit", many: "units" },
  { code: "tablet", one: "tablet", many: "tablets" },
  { code: "capsule", one: "capsule", many: "capsules" },
  { code: "drop", one: "drop", many: "drops" },
  { code: "puff", one: "puff", many: "puffs" },
  { code: "sachet", one: "sachet", many: "sachets" },
  { code: "patch", one: "patch", many: "patches" },
  { code: "suppository", one: "suppository", many: "suppositories" },
  { code: "application", one: "application", many: "applications" },
];

export const FREQUENCIES = [
  { code: "once_daily", label: "Once a day" },
  { code: "twice_daily", label: "Twice a day" },
  { code: "three_times_daily", label: "Three times a day" },
  { code: "four_times_daily", label: "Four times a day" },
  { code: "every_4_hours", label: "Every 4 hours" },
  { code: "every_6_hours", label: "Every 6 hours" },
  { code: "every_8_hours", label: "Every 8 hours" },
  { code: "every_12_hours", label: "Every 12 hours" },
  { code: "at_bedtime", label: "At bedtime" },
  { code: "before_meals", label: "Before meals" },
  { code: "after_meals", label: "After meals" },
  { code: "once_weekly", label: "Once a week" },
  { code: "as_needed", label: "As needed" },
];

export const DURATION_UNITS = [
  { code: "day", one: "day", many: "days", max: 365 },
  { code: "week", one: "week", many: "weeks", max: 52 },
  { code: "month", one: "month", many: "months", max: 12 },
];

export const MAX_ITEMS = 15;

// Common generic medicines in Philippine primary care: offered as
// suggestions while typing and used to catch likely misspellings. Any other
// medicine can still be entered.
export const COMMON_MEDICINES = [
  "Acetylcysteine", "Aciclovir", "Albendazole", "Allopurinol", "Ambroxol", "Amlodipine", "Amoxicillin",
  "Amoxicillin + Clavulanic acid", "Ascorbic acid", "Atorvastatin", "Azithromycin", "Betahistine", "Bisoprolol",
  "Butamirate", "Carbocisteine", "Cefalexin", "Cefixime", "Cefuroxime", "Celecoxib", "Cetirizine",
  "Chlorphenamine", "Ciprofloxacin", "Clarithromycin", "Clindamycin", "Clopidogrel", "Clotrimazole",
  "Co-trimoxazole", "Dextromethorphan", "Diclofenac", "Dicycloverine", "Domperidone", "Doxycycline",
  "Ferrous sulfate", "Fluconazole", "Folic acid", "Furosemide", "Gliclazide", "Guaifenesin",
  "Hydrochlorothiazide", "Hydrocortisone", "Hyoscine butylbromide", "Ibuprofen", "Insulin glargine",
  "Lagundi", "Levocetirizine", "Levothyroxine", "Loperamide", "Loratadine", "Losartan", "Mefenamic acid",
  "Metformin", "Methylprednisolone", "Metoclopramide", "Metoprolol", "Metronidazole", "Montelukast",
  "Multivitamins", "Mupirocin", "Naproxen", "Nifedipine", "Nitrofurantoin", "Omeprazole",
  "Oral rehydration salts", "Paracetamol", "Phenylephrine", "Prednisone", "Pantoprazole", "Ranitidine",
  "Salbutamol", "Sambong", "Simvastatin", "Tramadol", "Zinc sulfate",
];

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 .,'()&/+-]*$/;
const MEDICINE_RE = /^[A-Za-z0-9][A-Za-z0-9 .,'()+/%-]*$/;

export const cleanText = (value) => String(value ?? "").trim().replace(/\s+/g, " ");

export const EMPTY_ITEM = {
  medication_name: "",
  dose_amount: "",
  dose_unit: "",
  frequency: "",
  duration_value: "",
  duration_unit: "day",
  instructions: "",
};

// Keystroke filters: a dose is digits with one decimal point (max 3 places),
// a duration whole digits — letters and stray symbols never get in.
export function filterDose(value) {
  const digits = String(value).replace(/[^0-9.]/g, "");
  const [whole, ...rest] = digits.split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 3)}` : whole;
}

export const filterWhole = (value) => String(value).replace(/[^0-9]/g, "").slice(0, 3);

function checkName(value, label, low, high, pattern = NAME_RE) {
  const text = cleanText(value);
  if (!text) return `${label} is required.`;
  if (text.length < low) return `${label} must be at least ${low} characters.`;
  if (text.length > high) return `${label} must be ${high} characters or fewer.`;
  if (!/[A-Za-z]/.test(text)) return `${label} must contain letters.`;
  if (!pattern.test(text)) return `${label} has characters that aren't allowed.`;
  return "";
}

// { field: message } for one medicine line; empty when it's fine.
export function validateItem(item) {
  const errors = {};
  const name = checkName(item.medication_name, "Medicine name", 2, 120, MEDICINE_RE);
  if (name) errors.medication_name = name;

  const amountText = String(item.dose_amount ?? "").trim();
  const amount = Number(amountText);
  if (!amountText) errors.dose_amount = "Enter the dose.";
  else if (!/^\d+(\.\d{1,3})?$/.test(amountText) || !Number.isFinite(amount)) errors.dose_amount = "Dose must be a number, up to 3 decimal places.";
  else if (amount <= 0) errors.dose_amount = "Dose must be greater than 0.";
  else if (amount > 10000) errors.dose_amount = "Dose looks too large. Check the amount and unit.";
  if (!DOSE_UNITS.some((u) => u.code === item.dose_unit)) errors.dose_unit = "Choose a unit.";

  if (!FREQUENCIES.some((f) => f.code === item.frequency)) errors.frequency = "Choose how often.";

  const unit = DURATION_UNITS.find((u) => u.code === item.duration_unit);
  const durationText = String(item.duration_value ?? "").trim();
  if (!unit) errors.duration_unit = "Choose days, weeks or months.";
  if (!durationText) errors.duration_value = "Enter how long.";
  else if (!/^\d+$/.test(durationText)) errors.duration_value = "Duration must be a whole number.";
  else if (unit && (Number(durationText) < 1 || Number(durationText) > unit.max)) {
    errors.duration_value = `Must be between 1 and ${unit.max} ${unit.many}.`;
  }

  if (cleanText(item.instructions).length > 300) errors.instructions = "Instructions must be 300 characters or fewer.";
  return errors;
}

// { name, condition, notes, items: [{...}], list } — `list` holds errors that
// aren't tied to one field (no medicines, duplicates).
export function validateTemplate(template) {
  const errors = { items: [] };
  const name = checkName(template.name, "Template name", 3, 80);
  if (name) errors.name = name;
  const condition = checkName(template.condition, "Condition", 2, 80);
  if (condition) errors.condition = condition;
  if (cleanText(template.notes).length > 500) errors.notes = "Notes must be 500 characters or fewer.";
  Object.assign(errors, validateItems(template.items));
  return errors;
}

export function validateItems(items) {
  const errors = { items: items.map(validateItem) };
  if (!items.length) errors.list = "Add at least one medicine.";
  else if (items.length > MAX_ITEMS) errors.list = `At most ${MAX_ITEMS} medicines.`;
  const seen = new Map();
  items.forEach((item, i) => {
    const key = cleanText(item.medication_name).toLowerCase();
    if (!key) return;
    if (seen.has(key)) {
      errors.items[i] = { ...errors.items[i], medication_name: `Already listed as medicine ${seen.get(key) + 1}.` };
    } else seen.set(key, i);
  });
  return errors;
}

export const hasErrors = (errors) =>
  Boolean(errors.name || errors.condition || errors.notes || errors.list || errors.items?.some((e) => Object.keys(e).length));

// --- how a line reads on a prescription -------------------------------------

const trimNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? String(Number(n.toFixed(3))) : String(value);
};

export function doseText(amount, unitCode) {
  const unit = DOSE_UNITS.find((u) => u.code === unitCode);
  if (!unit || amount === "" || amount == null) return "";
  return `${trimNumber(amount)} ${Number(amount) === 1 ? unit.one : unit.many}`;
}

export const frequencyLabel = (code) => FREQUENCIES.find((f) => f.code === code)?.label || "";

export function durationText(value, unitCode) {
  const unit = DURATION_UNITS.find((u) => u.code === unitCode);
  if (!unit || value === "" || value == null) return "";
  return `${value} ${Number(value) === 1 ? unit.one : unit.many}`;
}

export const lineSummary = (item) =>
  [doseText(item.dose_amount, item.dose_unit), frequencyLabel(item.frequency), durationText(item.duration_value, item.duration_unit)]
    .filter(Boolean)
    .join(" · ");

// --- spelling ---------------------------------------------------------------

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = temp;
    }
  }
  return row[b.length];
}

// A likely intended medicine for a misspelt name ("Amoxicilin" -> "Amoxicillin"),
// or "" when the name is already on the list or nothing is close.
export function suggestMedicine(name) {
  const typed = cleanText(name).toLowerCase();
  if (typed.length < 4) return "";
  if (COMMON_MEDICINES.some((m) => m.toLowerCase() === typed)) return "";
  let best = "";
  let bestDistance = Infinity;
  for (const medicine of COMMON_MEDICINES) {
    const d = editDistance(typed, medicine.toLowerCase());
    if (d < bestDistance) {
      best = medicine;
      bestDistance = d;
    }
  }
  const allowed = typed.length <= 6 ? 1 : typed.length <= 10 ? 2 : 3;
  return bestDistance > 0 && bestDistance <= allowed ? best : "";
}

// --- reading back a hand-typed prescription ("Save as template") -------------

// Best-effort split of a free-text prescription into template fields; the
// doctor checks the result in the editor before saving.
export function parsePrescription(rx) {
  const item = { ...EMPTY_ITEM, medication_name: cleanText(rx.medication_name), instructions: cleanText(rx.instructions).slice(0, 300) };
  const dose = /^\s*(\d+(?:\.\d+)?)\s*([A-Za-z]+)/.exec(rx.dosage || "");
  if (dose) {
    const word = dose[2].toLowerCase();
    const unit = DOSE_UNITS.find((u) => [u.code, u.one.toLowerCase(), u.many.toLowerCase()].includes(word));
    item.dose_amount = filterDose(dose[1]);
    if (unit) item.dose_unit = unit.code;
  }
  const freq = cleanText(rx.frequency).toLowerCase();
  const frequency = FREQUENCIES.find((f) => f.label.toLowerCase() === freq);
  if (frequency) item.frequency = frequency.code;
  const duration = /^\s*(\d+)\s*([A-Za-z]+)/.exec(rx.duration || "");
  if (duration) {
    const word = duration[2].toLowerCase();
    const unit = DURATION_UNITS.find((u) => [u.code, u.one, u.many].includes(word));
    item.duration_value = duration[1];
    if (unit) item.duration_unit = unit.code;
  }
  return item;
}

// --- safety prompts when applying a template ----------------------------------

// Common allergy classes and the medicines they cover. Only used to warn;
// the doctor decides.
const ALLERGY_CLASSES = {
  penicillin: ["amoxicillin", "ampicillin", "cloxacillin", "co-amoxiclav", "penicillin"],
  sulfa: ["co-trimoxazole", "sulfamethoxazole", "sulfasalazine"],
  nsaid: ["ibuprofen", "mefenamic", "naproxen", "diclofenac", "celecoxib", "aspirin"],
  aspirin: ["aspirin", "ibuprofen", "mefenamic", "naproxen", "diclofenac"],
  cephalosporin: ["cefalexin", "cefixime", "cefuroxime", "ceftriaxone"],
  macrolide: ["azithromycin", "clarithromycin", "erythromycin"],
};

// ["Patient is allergic to penicillin — check Amoxicillin."] for the given
// medicine names and the patient's allergy text.
export function allergyWarnings(medicineNames, allergiesText) {
  const allergies = String(allergiesText || "")
    .toLowerCase()
    .split(/[,;\n/]+/)
    .map((a) => a.trim())
    .filter((a) => a.length >= 3);
  const warnings = [];
  for (const name of medicineNames) {
    const med = cleanText(name).toLowerCase();
    if (!med) continue;
    const hit = allergies.find((allergy) => {
      if (med.includes(allergy) || allergy.includes(med)) return true;
      return Object.entries(ALLERGY_CLASSES).some(
        ([cls, members]) => allergy.includes(cls) && members.some((m) => med.includes(m))
      );
    });
    if (hit) warnings.push(`Patient is allergic to ${hit} — check ${cleanText(name)}.`);
  }
  return warnings;
}

// Does a template's condition match the record's diagnosis? (Shared words of
// 3+ letters, ignoring common filler.)
const FILLER = new Set(["and", "the", "with", "without", "acute", "chronic", "due", "for", "likely", "adult", "child"]);
const words = (text) =>
  new Set(String(text || "").toLowerCase().match(/[a-z]{3,}/g)?.filter((w) => !FILLER.has(w)) || []);
export function matchesDiagnosis(template, diagnosis) {
  const diag = words(diagnosis);
  if (!diag.size) return false;
  return [...words(`${template.condition} ${template.name}`)].some((w) => diag.has(w));
}

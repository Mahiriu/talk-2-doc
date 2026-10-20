// The laboratory tests a doctor can tick on a lab request, grouped the way
// they're usually ordered. Codes match backend/medical_records/lab_tests.py.
// `fasting` marks tests the patient should fast for; `short` is the label
// on a chip, `label` the full name on the request itself.

export const LAB_TEST_GROUPS = [
  {
    key: "blood",
    title: "Blood tests",
    tests: [
      { code: "cbc", short: "CBC with platelets", label: "Complete Blood Count (CBC) with platelet count" },
      { code: "lipid", short: "Lipid profile", label: "Lipid profile (total cholesterol, triglycerides, HDL, LDL)", fasting: true },
      { code: "fbs", short: "Fasting blood sugar", label: "Fasting Blood Sugar (FBS)", fasting: true },
      { code: "ogtt", short: "OGTT", label: "Oral Glucose Tolerance Test (OGTT)", fasting: true },
      { code: "hba1c", short: "HbA1c", label: "HbA1c (glycosylated hemoglobin)" },
      { code: "creatinine", short: "Creatinine", label: "Creatinine" },
    ],
  },
  {
    key: "imaging",
    title: "Imaging & heart",
    tests: [
      { code: "cxr", short: "Chest X-ray", label: "Chest X-ray" },
      { code: "ecg", short: "ECG", label: "Electrocardiogram (ECG)" },
    ],
  },
  {
    key: "specimen",
    title: "Urine, stool & other samples",
    tests: [
      { code: "urinalysis", short: "Urinalysis", label: "Urinalysis" },
      { code: "fecalysis", short: "Fecalysis", label: "Fecalysis" },
      { code: "fobt", short: "Fecal occult blood", label: "Fecal occult blood test (FOBT)" },
      { code: "sputum", short: "Sputum microscopy", label: "Sputum microscopy" },
      { code: "pap", short: "Pap smear", label: "Pap smear" },
    ],
  },
];

export const LAB_TESTS = LAB_TEST_GROUPS.flatMap((g) => g.tests);

const BY_CODE = Object.fromEntries(LAB_TESTS.map((t) => [t.code, t]));

export const labTestLabel = (code) => BY_CODE[code]?.label || code;

// The preparation note suggested for a set of tests (the doctor can edit it).
export function suggestedPreparation(codes) {
  const notes = [];
  if (codes.some((c) => BY_CODE[c]?.fasting)) {
    notes.push("Fast for 8–10 hours before the blood test. Water is allowed.");
  }
  if (codes.includes("ogtt")) notes.push("Plan to stay about 2 hours at the laboratory for the OGTT.");
  if (codes.some((c) => ["urinalysis", "fecalysis", "fobt"].includes(c))) {
    notes.push("Bring the urine or stool sample in a clean container, collected the same morning.");
  }
  if (codes.includes("sputum")) notes.push("Collect the sputum early in the morning, before eating.");
  if (codes.includes("pap")) notes.push("Schedule the Pap smear when you're not on your period.");
  return notes.join(" ");
}

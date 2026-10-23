// The Review of Systems checklist on the EMR form: the 14 systems of the
// CMS documentation guidelines, each with the symptoms most often asked
// about in primary care. Codes match backend/medical_records/review_of_systems.py.
//
// A record stores { positive: { system: [symptom codes] }, normal: [systems] }:
// a system is normal (reviewed, nothing found), has positive findings, or
// wasn't reviewed (in neither).

export const ROS_SYSTEMS = [
  {
    key: "constitutional",
    label: "Constitutional",
    symptoms: [
      ["fever", "Fever"], ["chills", "Chills"], ["fatigue", "Fatigue"], ["weight_loss", "Weight loss"],
      ["weight_gain", "Weight gain"], ["night_sweats", "Night sweats"], ["appetite_change", "Appetite change"],
    ],
  },
  {
    key: "eyes",
    label: "Eyes",
    symptoms: [
      ["blurred_vision", "Blurred vision"], ["double_vision", "Double vision"], ["eye_pain", "Eye pain"],
      ["redness", "Redness"], ["discharge", "Discharge"],
    ],
  },
  {
    key: "ent",
    label: "Ears, Nose, Mouth & Throat",
    symptoms: [
      ["ear_pain", "Ear pain"], ["hearing_loss", "Hearing loss"], ["tinnitus", "Ringing in ears"],
      ["nasal_congestion", "Nasal congestion"], ["nosebleeds", "Nosebleeds"], ["sore_throat", "Sore throat"],
      ["mouth_sores", "Mouth sores"],
    ],
  },
  {
    key: "cardiovascular",
    label: "Cardiovascular",
    symptoms: [
      ["chest_pain", "Chest pain"], ["palpitations", "Palpitations"], ["leg_swelling", "Leg swelling"],
      ["dyspnea_on_exertion", "Breathless on exertion"], ["orthopnea", "Breathless lying flat"],
    ],
  },
  {
    key: "respiratory",
    label: "Respiratory",
    symptoms: [
      ["cough", "Cough"], ["shortness_of_breath", "Shortness of breath"], ["wheezing", "Wheezing"],
      ["sputum", "Sputum"], ["hemoptysis", "Coughing up blood"],
    ],
  },
  {
    key: "gastrointestinal",
    label: "Gastrointestinal",
    symptoms: [
      ["nausea", "Nausea"], ["vomiting", "Vomiting"], ["abdominal_pain", "Abdominal pain"], ["diarrhea", "Diarrhea"],
      ["constipation", "Constipation"], ["heartburn", "Heartburn"], ["blood_in_stool", "Blood in stool"],
    ],
  },
  {
    key: "genitourinary",
    label: "Genitourinary",
    symptoms: [
      ["dysuria", "Painful urination"], ["frequency", "Frequent urination"], ["hematuria", "Blood in urine"],
      ["incontinence", "Incontinence"], ["genital_discharge", "Discharge"],
    ],
  },
  {
    key: "musculoskeletal",
    label: "Musculoskeletal",
    symptoms: [
      ["joint_pain", "Joint pain"], ["joint_swelling", "Joint swelling"], ["muscle_pain", "Muscle pain"],
      ["back_pain", "Back pain"], ["stiffness", "Stiffness"],
    ],
  },
  {
    key: "skin",
    label: "Skin",
    symptoms: [
      ["rash", "Rash"], ["itching", "Itching"], ["new_lesion", "New or changing mole"], ["dry_skin", "Dry skin"],
      ["hair_nail_changes", "Hair or nail changes"],
    ],
  },
  {
    key: "neurological",
    label: "Neurological",
    symptoms: [
      ["headache", "Headache"], ["dizziness", "Dizziness"], ["numbness", "Numbness or tingling"],
      ["weakness", "Weakness"], ["fainting", "Fainting"], ["seizures", "Seizures"],
    ],
  },
  {
    key: "psychiatric",
    label: "Psychiatric",
    symptoms: [
      ["low_mood", "Low mood"], ["anxiety", "Anxiety"], ["sleep_problems", "Sleep problems"],
      ["memory_problems", "Memory problems"], ["suicidal_thoughts", "Thoughts of self-harm"],
    ],
  },
  {
    key: "endocrine",
    label: "Endocrine",
    symptoms: [
      ["excessive_thirst", "Excessive thirst"], ["excessive_urination", "Excessive urination"],
      ["heat_intolerance", "Heat intolerance"], ["cold_intolerance", "Cold intolerance"],
    ],
  },
  {
    key: "hematologic",
    label: "Blood & Lymph",
    symptoms: [["easy_bruising", "Easy bruising"], ["easy_bleeding", "Easy bleeding"], ["swollen_glands", "Swollen glands"]],
  },
  {
    key: "allergic",
    label: "Allergic & Immunologic",
    symptoms: [["seasonal_allergies", "Seasonal allergies"], ["hives", "Hives"], ["frequent_infections", "Frequent infections"]],
  },
];

export const EMPTY_ROS = { positive: {}, normal: [] };

// Normalises whatever the API returned (older records have {}).
export function toRos(value) {
  return { positive: { ...(value?.positive || {}) }, normal: [...(value?.normal || [])] };
}

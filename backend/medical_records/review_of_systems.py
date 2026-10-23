"""The Review of Systems checklist on the EMR form.

The 14 systems of the CMS documentation guidelines, each with the symptoms
most often asked about in primary care. Codes are what the database stores
(Emr.ros_checklist); labels are what doctors see. Keep this list in step with
frontend/src/constants/reviewOfSystems.js.

Emr.ros_checklist shape:
    {"positive": {"constitutional": ["fever", "fatigue"], ...},
     "normal": ["eyes", "respiratory", ...]}
A system is either normal (reviewed, nothing found), has positive findings,
or was not reviewed (absent from both).
"""

ROS_SYSTEMS = {
    "constitutional": ("Constitutional", {
        "fever": "Fever", "chills": "Chills", "fatigue": "Fatigue", "weight_loss": "Weight loss",
        "weight_gain": "Weight gain", "night_sweats": "Night sweats", "appetite_change": "Appetite change",
    }),
    "eyes": ("Eyes", {
        "blurred_vision": "Blurred vision", "double_vision": "Double vision", "eye_pain": "Eye pain",
        "redness": "Redness", "discharge": "Discharge",
    }),
    "ent": ("Ears, Nose, Mouth & Throat", {
        "ear_pain": "Ear pain", "hearing_loss": "Hearing loss", "tinnitus": "Ringing in ears",
        "nasal_congestion": "Nasal congestion", "nosebleeds": "Nosebleeds", "sore_throat": "Sore throat",
        "mouth_sores": "Mouth sores",
    }),
    "cardiovascular": ("Cardiovascular", {
        "chest_pain": "Chest pain", "palpitations": "Palpitations", "leg_swelling": "Leg swelling",
        "dyspnea_on_exertion": "Breathless on exertion", "orthopnea": "Breathless lying flat",
    }),
    "respiratory": ("Respiratory", {
        "cough": "Cough", "shortness_of_breath": "Shortness of breath", "wheezing": "Wheezing",
        "sputum": "Sputum", "hemoptysis": "Coughing up blood",
    }),
    "gastrointestinal": ("Gastrointestinal", {
        "nausea": "Nausea", "vomiting": "Vomiting", "abdominal_pain": "Abdominal pain", "diarrhea": "Diarrhea",
        "constipation": "Constipation", "heartburn": "Heartburn", "blood_in_stool": "Blood in stool",
    }),
    "genitourinary": ("Genitourinary", {
        "dysuria": "Painful urination", "frequency": "Frequent urination", "hematuria": "Blood in urine",
        "incontinence": "Incontinence", "genital_discharge": "Discharge",
    }),
    "musculoskeletal": ("Musculoskeletal", {
        "joint_pain": "Joint pain", "joint_swelling": "Joint swelling", "muscle_pain": "Muscle pain",
        "back_pain": "Back pain", "stiffness": "Stiffness",
    }),
    "skin": ("Skin", {
        "rash": "Rash", "itching": "Itching", "new_lesion": "New or changing mole", "dry_skin": "Dry skin",
        "hair_nail_changes": "Hair or nail changes",
    }),
    "neurological": ("Neurological", {
        "headache": "Headache", "dizziness": "Dizziness", "numbness": "Numbness or tingling",
        "weakness": "Weakness", "fainting": "Fainting", "seizures": "Seizures",
    }),
    "psychiatric": ("Psychiatric", {
        "low_mood": "Low mood", "anxiety": "Anxiety", "sleep_problems": "Sleep problems",
        "memory_problems": "Memory problems", "suicidal_thoughts": "Thoughts of self-harm",
    }),
    "endocrine": ("Endocrine", {
        "excessive_thirst": "Excessive thirst", "excessive_urination": "Excessive urination",
        "heat_intolerance": "Heat intolerance", "cold_intolerance": "Cold intolerance",
    }),
    "hematologic": ("Blood & Lymph", {
        "easy_bruising": "Easy bruising", "easy_bleeding": "Easy bleeding", "swollen_glands": "Swollen glands",
    }),
    "allergic": ("Allergic & Immunologic", {
        "seasonal_allergies": "Seasonal allergies", "hives": "Hives", "frequent_infections": "Frequent infections",
    }),
}


def clean_ros_checklist(value):
    """Validates a checklist from the form and returns it in canonical form
    (catalogue order, no repeats, a system never both normal and positive).
    Raises ValueError naming the first unknown code."""
    value = value or {}
    positive_in = value.get("positive") or {}
    normal_in = set(value.get("normal") or [])
    if not isinstance(positive_in, dict):
        raise ValueError("positive")
    for system in [*positive_in, *normal_in]:
        if system not in ROS_SYSTEMS:
            raise ValueError(system)

    positive, normal = {}, []
    for system, (_, symptoms) in ROS_SYSTEMS.items():
        picked = set(positive_in.get(system) or [])
        unknown = picked - set(symptoms)
        if unknown:
            raise ValueError(f"{system}.{sorted(unknown)[0]}")
        if picked:
            positive[system] = [code for code in symptoms if code in picked]
        elif system in normal_in:
            normal.append(system)
    return {"positive": positive, "normal": normal}


def ros_summary(checklist):
    """One line per reviewed system, e.g. "Respiratory: Cough, Wheezing" or
    "Eyes: normal" — for revision diffs and text renderings."""
    checklist = checklist or {}
    positive = checklist.get("positive") or {}
    normal = set(checklist.get("normal") or [])
    lines = []
    for system, (label, symptoms) in ROS_SYSTEMS.items():
        if positive.get(system):
            lines.append(f"{label}: " + ", ".join(symptoms.get(c, c) for c in positive[system]))
        elif system in normal:
            lines.append(f"{label}: normal")
    return "\n".join(lines)

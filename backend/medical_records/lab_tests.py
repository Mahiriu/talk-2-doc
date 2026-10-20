"""The laboratory tests a doctor can tick on a lab request.

A standard list of common primary-care tests. Codes are what the database
stores; labels are what doctors and patients see. Keep this list in step with
frontend/src/constants/labTests.js.
"""

LAB_TESTS = {
    "cbc": "Complete Blood Count (CBC) with platelet count",
    "lipid": "Lipid profile (total cholesterol, triglycerides, HDL, LDL)",
    "fbs": "Fasting Blood Sugar (FBS)",
    "ogtt": "Oral Glucose Tolerance Test (OGTT)",
    "hba1c": "HbA1c (glycosylated hemoglobin)",
    "creatinine": "Creatinine",
    "cxr": "Chest X-ray",
    "ecg": "Electrocardiogram (ECG)",
    "urinalysis": "Urinalysis",
    "fecalysis": "Fecalysis",
    "fobt": "Fecal occult blood test (FOBT)",
    "sputum": "Sputum microscopy",
    "pap": "Pap smear",
}


def test_labels(codes):
    return [LAB_TESTS[c] for c in codes if c in LAB_TESTS]

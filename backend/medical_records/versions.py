"""EMR version history and health-history change tracking.

Every change to an EMR (creation, a draft save, signing, an amendment, an item
added to or voided on a signed record) writes an EmrRevision holding the
record's content right after the change. Comparing a revision with the one
before it gives "what changed", which is what the version history shows.
"""

from datetime import date

from django.db.models import Max

from core.encryption import decrypt_value

from .lab_tests import test_labels
from .models import Emr, EmrRevision, PatientHealthHistory, PatientHealthHistoryChange
from .review_of_systems import ros_summary

# Field -> label, in the order the form shows them. These are what a
# revision snapshots and compares.
FIELD_LABELS = {
    "name": "Record name",
    "visit_date": "Date of visit",
    "patient_type": "Patient type",
    "facility": "Facility",
    "chief_complaint": "Chief complaint",
    "hpi_onset": "Onset",
    "hpi_severity": "Severity",
    "hpi_description": "Description",
    "hpi_worse_when": "Worse when",
    "hpi_better_when": "Better when",
    "notes": "Notes",
    "diagnosis": "Diagnosis",
    "ros_checklist": "Review of systems",
    "review_of_systems": "Review of systems — other findings",
    "pharmacy": "Pharmacy",
    "room": "Room / unit",
    "is_pregnant": "Pregnant",
    "is_breastfeeding": "Breast-feeding",
    "lmp": "LMP",
    "allergies": "Allergies",
    "nkda": "NKDA",
    "past_medical_surgical": "Past medical and surgical",
    "social_history": "Social history",
}

ITEM_LABELS = {
    "prescriptions": "Prescription",
    "prescription_files": "Uploaded prescription",
    "lab_requests": "Lab request",
    "referrals": "Referral",
}

# Health-history fields an EMR shares with PatientHealthHistory.
HISTORY_FIELDS = [
    "pharmacy", "room", "is_pregnant", "is_breastfeeding", "lmp",
    "allergies", "nkda", "past_medical_surgical", "social_history",
]


def _json(value):
    return value.isoformat() if isinstance(value, date) else value


def _item_entries(emr):
    rx = [
        {"id": p.id, "label": " · ".join(filter(None, [p.medication_name, p.dosage, p.frequency, p.duration])),
         "voided": bool(p.voided_at)}
        for p in emr.prescriptions.order_by("id")
    ]
    files = [
        {"id": f.id, "label": f.file_name, "voided": bool(f.voided_at)}
        for f in emr.prescription_files.order_by("id")
    ]
    labs = [
        {"id": lr.id, "label": f"{lr.reference}: " + ", ".join(test_labels(lr.tests) + ([lr.other_tests] if lr.other_tests else [])),
         "voided": bool(lr.voided_at)}
        for lr in emr.lab_requests.order_by("id")
    ]
    refs = [
        {"id": r.id, "label": f"{r.reference}: {r.receiving_facility}", "voided": bool(r.voided_at)}
        for r in emr.referrals.order_by("id")
    ]
    return {"prescriptions": rx, "prescription_files": files, "lab_requests": labs, "referrals": refs}


def snapshot(emr):
    data = {field: _json(getattr(emr, field)) for field in FIELD_LABELS}
    data["items"] = _item_entries(emr)
    return data


def record_revision(emr, kind, user=None, reason=""):
    """Saves the record's current content as its next version."""
    last = emr.revisions.aggregate(v=Max("version"))["v"] or 0
    version = last + 1
    revision = EmrRevision.objects.create(
        emr=emr,
        version=version,
        kind=kind,
        reason=(reason or "").strip(),
        snapshot=snapshot(emr),
        changed_by=user,
        changed_by_name=_display_name(user),
    )
    if emr.current_version != version:
        emr.current_version = version
        emr.save(update_fields=["current_version"])
    return revision


def _display_name(user):
    if user is None:
        return ""
    name = f"{user.first_name} {user.last_name}".strip()
    return f"Dr. {name}" if getattr(user, "role", "") == "doctor" and name else name


# --- showing a change ---------------------------------------------------------

def display_value(field, value):
    if field in Emr.ENCRYPTED_FIELDS:
        return decrypt_value(value or "")
    if field == "ros_checklist":
        return ros_summary(value)
    if field == "social_history":
        sh = value or {}
        parts = []
        if sh.get("tobacco_packs_per_day") or sh.get("tobacco_years"):
            parts.append(f"Tobacco {sh.get('tobacco_packs_per_day') or '?'} packs/day for {sh.get('tobacco_years') or '?'} years")
        if sh.get("alcohol_drinks_per"):
            parts.append(f"Alcohol {sh['alcohol_drinks_per']} drinks per {sh.get('alcohol_period') or 'period'}")
        if sh.get("drugs"):
            parts.append(f"Drugs: {sh['drugs']}")
        return "; ".join(parts)
    if value is True:
        return "Yes"
    if value is False:
        return "No"
    if value is None:
        return ""
    return str(value)


def changes_between(before, after):
    """[{field, label, before, after}] for what differs between two
    snapshots (before may be None for the first version)."""
    if before is None:
        return []
    out = []
    for field, label in FIELD_LABELS.items():
        old, new = display_value(field, before.get(field)), display_value(field, after.get(field))
        if old == new:
            continue
        if field == "ros_checklist":
            # Only the systems that changed, so a long checklist doesn't
            # bury the one line that differs.
            old_lines, new_lines = old.splitlines(), new.splitlines()
            old = "\n".join(line for line in old_lines if line not in new_lines)
            new = "\n".join(line for line in new_lines if line not in old_lines)
        out.append({"field": field, "label": label, "before": old, "after": new})

    old_items, new_items = before.get("items") or {}, after.get("items") or {}
    for group, label in ITEM_LABELS.items():
        old_by_id = {i["id"]: i for i in old_items.get(group, [])}
        for item in new_items.get(group, []):
            prev = old_by_id.pop(item["id"], None)
            if prev is None:
                out.append({"field": group, "label": f"{label} added", "before": "", "after": item["label"]})
            elif item["voided"] and not prev["voided"]:
                out.append({"field": group, "label": f"{label} voided", "before": item["label"], "after": ""})
        for item in old_by_id.values():
            out.append({"field": group, "label": f"{label} removed", "before": item["label"], "after": ""})
    return out


# --- health history -----------------------------------------------------------

def update_health_history(patient, doctor, values, source, user=None):
    """Writes `values` (a subset of HISTORY_FIELDS) onto the patient's
    history with this doctor, logging each field that actually changes."""
    history, _ = PatientHealthHistory.objects.get_or_create(patient=patient, doctor=doctor)
    changes = []
    for field, new in values.items():
        if field not in HISTORY_FIELDS:
            continue
        old = getattr(history, field)
        if _json(old) == _json(new):
            continue
        changes.append(PatientHealthHistoryChange(
            history=history,
            field=field,
            old_value=display_value(field, _json(old)),
            new_value=display_value(field, _json(new)),
            source=source,
            changed_by=user,
            changed_by_name=_display_name(user),
        ))
        setattr(history, field, new)
    if changes:
        history.save()
        PatientHealthHistoryChange.objects.bulk_create(changes)
    return history

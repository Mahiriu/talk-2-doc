"""Saves every existing EMR's current content as its first kept version, so
version history and "what changed" work for records written before
versions were stored. Earlier edits weren't kept and can't be rebuilt."""

from django.db import migrations

from medical_records.lab_tests import test_labels
from medical_records.versions import FIELD_LABELS, _json


def _items(emr):
    return {
        "prescriptions": [
            {"id": p.id, "label": " · ".join(filter(None, [p.medication_name, p.dosage, p.frequency, p.duration])),
             "voided": False}
            for p in emr.prescriptions.order_by("id")
        ],
        "lab_requests": [
            {"id": lr.id, "label": f"LR-{lr.id:06d}: " + ", ".join(test_labels(lr.tests) + ([lr.other_tests] if lr.other_tests else [])),
             "voided": False}
            for lr in emr.lab_requests.order_by("id")
        ],
        "referrals": [
            {"id": r.id, "label": f"RF-{r.id:06d}: {r.receiving_facility}", "voided": False}
            for r in emr.referrals.order_by("id")
        ],
    }


def backfill(apps, schema_editor):
    Emr = apps.get_model("medical_records", "Emr")
    EmrRevision = apps.get_model("medical_records", "EmrRevision")
    for emr in Emr.objects.filter(revisions__isnull=True).iterator():
        snapshot = {field: _json(getattr(emr, field)) for field in FIELD_LABELS}
        snapshot["items"] = _items(emr)
        version = max(emr.current_version or 1, 1)
        revision = EmrRevision.objects.create(
            emr=emr,
            version=version,
            kind="signed" if emr.signed_at else "edited",
            reason="Version history starts here; earlier edits weren't kept.",
            snapshot=snapshot,
            changed_by_name=emr.signed_by_name if emr.signed_at else "",
        )
        EmrRevision.objects.filter(pk=revision.pk).update(created_at=emr.signed_at or emr.updated_at)
        if emr.current_version != version:
            Emr.objects.filter(pk=emr.pk).update(current_version=version)


class Migration(migrations.Migration):

    dependencies = [
        ("medical_records", "0009_emr_versions_amendments_ros"),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]

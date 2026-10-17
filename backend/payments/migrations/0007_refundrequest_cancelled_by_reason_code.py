from django.db import migrations, models

EXPIRED_REASON = "Booking confirmation request expired without doctor review"


def backfill(apps, schema_editor):
    """Works out who cancelled, and why, for refund requests created before
    these columns existed — from the status-history row that cancelled the
    appointment. Rows that can't be classified are left blank."""
    RefundRequest = apps.get_model("payments", "RefundRequest")
    History = apps.get_model("appointments", "AppointmentStatusHistory")

    for refund in RefundRequest.objects.select_related("appointment"):
        entry = (
            History.objects.filter(appointment_id=refund.appointment_id, new_status="cancelled")
            .select_related("changed_by")
            .order_by("changed_at")
            .first()
        )
        history_reason = entry.reason if entry else ""
        role = entry.changed_by.role if entry and entry.changed_by else ""

        if refund.reason == EXPIRED_REASON or history_reason.startswith("Request expired"):
            cancelled_by, reason_code = "system", "booking_expired"
        elif refund.reason.startswith("Doctor declined appointment") or history_reason.startswith("Doctor declined appointment"):
            cancelled_by, reason_code = "doctor", "doctor_declined"
        elif history_reason.startswith("Doctor approved cancellation"):
            if entry.old_status == "cancellation_requested":
                cancelled_by, reason_code = "patient", "patient_cancellation_approved"
            else:
                cancelled_by, reason_code = "doctor", "doctor_cancelled"
        elif role == "patient":
            cancelled_by, reason_code = "patient", "patient_cancelled"
        elif role == "doctor":
            cancelled_by, reason_code = "doctor", "doctor_cancelled"
        else:
            continue

        refund.cancelled_by = cancelled_by
        refund.reason_code = reason_code
        refund.save(update_fields=["cancelled_by", "reason_code"])


class Migration(migrations.Migration):

    dependencies = [
        ('appointments', '0008_appointment_is_reschedule_and_more'),
        ('payments', '0006_reset_doctor_earnings_fees'),
    ]

    operations = [
        migrations.AddField(
            model_name='refundrequest',
            name='cancelled_by',
            field=models.CharField(blank=True, choices=[('patient', 'Patient'), ('doctor', 'Doctor'), ('system', 'System')], max_length=20),
        ),
        migrations.AddField(
            model_name='refundrequest',
            name='reason_code',
            field=models.CharField(blank=True, choices=[('patient_cancelled', 'Patient cancelled the appointment'), ('patient_cancellation_approved', 'Patient requested cancellation, approved by the doctor'), ('doctor_cancelled', 'Doctor cancelled the appointment'), ('doctor_declined', 'Doctor declined the booking request'), ('booking_expired', 'Doctor did not respond to the booking request in time')], max_length=40),
        ),
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]

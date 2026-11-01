from django.db import migrations, models
from django.db.models import Q


# Every doctor starts with the badge, except these two.
def remove_badge_from_excluded_doctors(apps, schema_editor):
    Doctor = apps.get_model("accounts", "Doctor")
    Doctor.objects.filter(
        Q(user__first_name__icontains="reiann", user__last_name__icontains="david")
        | Q(user__first_name__icontains="davidson")
        | Q(user__last_name__icontains="davidson")
    ).update(is_beta_tester=False)


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0023_user_profile_picture_length'),
    ]

    operations = [
        migrations.AddField(
            model_name='doctor',
            name='is_beta_tester',
            field=models.BooleanField(default=True),
        ),
        migrations.RunPython(remove_badge_from_excluded_doctors, migrations.RunPython.noop),
    ]

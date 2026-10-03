from decimal import Decimal
from django.db import migrations, models

def reset_fees(apps, schema_editor):
    DoctorEarning = apps.get_model('payments', 'DoctorEarning')
    for earning in DoctorEarning.objects.all():
        earning.platform_fee = Decimal("0.00")
        earning.net_amount = earning.gross_amount
        earning.save(update_fields=['platform_fee', 'net_amount'])

class Migration(migrations.Migration):

    dependencies = [
        ('payments', '0005_refundrequest'),
    ]

    operations = [
        migrations.RunPython(reset_fees, migrations.RunPython.noop),
    ]

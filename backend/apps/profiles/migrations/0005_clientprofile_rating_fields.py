from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("profiles", "0004_clientprofile_organization_details")]

    operations = [
        migrations.AddField(
            model_name="clientprofile",
            name="average_rating",
            field=models.DecimalField(decimal_places=2, default=0, max_digits=3),
        ),
        migrations.AddField(
            model_name="clientprofile",
            name="review_count",
            field=models.PositiveIntegerField(default=0),
        ),
    ]

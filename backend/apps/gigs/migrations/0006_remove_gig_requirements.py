from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("gigs", "0005_giginterest_invitation_state"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="gig",
            name="requirements",
        ),
    ]

from django.db import migrations, models
from django.db.models import Q


class Migration(migrations.Migration):
    dependencies = [
        ("gigs", "0006_remove_gig_requirements"),
    ]

    operations = [
        migrations.AddConstraint(
            model_name="giginterest",
            constraint=models.UniqueConstraint(
                condition=Q(status="invite_accepted"),
                fields=("gig",),
                name="unique_accepted_invitation_per_gig",
            ),
        ),
    ]

import uuid

from django.db import migrations, models


def activate_legacy_users(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    User.objects.filter(status="pending_verification", email_verified_at__isnull=True).update(status="active")


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0003_neutral_account_role"),
    ]

    operations = [
        migrations.AlterField(
            model_name="user",
            name="status",
            field=models.CharField(
                choices=[
                    ("active", "Active"),
                    ("suspended", "Suspended"),
                    ("pending_verification", "Pending Verification"),
                ],
                default="active",
                max_length=32,
            ),
        ),
        migrations.CreateModel(
            name="AuthCode",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("purpose", models.CharField(choices=[("email_verification", "Email verification"), ("password_reset", "Password reset")], max_length=32)),
                ("code_hash", models.CharField(max_length=64)),
                ("expires_at", models.DateTimeField()),
                ("used_at", models.DateTimeField(blank=True, null=True)),
                ("attempts", models.PositiveSmallIntegerField(default=0)),
                ("user", models.ForeignKey(on_delete=models.deletion.CASCADE, related_name="auth_codes", to="accounts.user")),
            ],
            options={
                "indexes": [models.Index(fields=["user", "purpose", "expires_at"], name="accounts_au_user_id_2d3d8c_idx")],
            },
        ),
        migrations.RunPython(activate_legacy_users, migrations.RunPython.noop),
    ]

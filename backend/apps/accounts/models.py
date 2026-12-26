from django.contrib.auth.models import AbstractUser
from django.db import models

from apps.common.models import TimeStampedUUIDModel


class User(TimeStampedUUIDModel, AbstractUser):
    class Role(models.TextChoices):
        ACCOUNT = "account", "Account"
        CLIENT = "client", "Client"
        TALENT = "talent", "Talent"
        ADMIN = "admin", "Admin"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        SUSPENDED = "suspended", "Suspended"
        PENDING_VERIFICATION = "pending_verification", "Pending Verification"

    username = models.CharField(max_length=150, unique=True)
    email = models.EmailField(unique=True, null=True, blank=True)
    phone = models.CharField(max_length=20, unique=True, null=True, blank=True)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.ACCOUNT)
    status = models.CharField(max_length=32, choices=Status.choices, default=Status.ACTIVE)
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    email_verified_at = models.DateTimeField(null=True, blank=True)

    REQUIRED_FIELDS = ["email"]

    def __str__(self):
        return self.username

    def capability_values(self):
        values = list(self.capability_assignments.values_list("capability", flat=True))
        if values:
            return values
        if self.role == self.Role.TALENT:
            return [UserCapability.Capability.TALENT]
        if self.role == self.Role.CLIENT:
            return [UserCapability.Capability.ORGANIZER]
        return []

    def has_capability(self, capability):
        return capability in self.capability_values()


class UserCapability(TimeStampedUUIDModel):
    class Capability(models.TextChoices):
        TALENT = "talent", "Talent"
        ORGANIZER = "organizer", "Organizer"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="capability_assignments")
    capability = models.CharField(max_length=24, choices=Capability.choices)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "capability"], name="unique_user_capability"),
        ]
        indexes = [models.Index(fields=["user", "capability"])]

    def __str__(self):
        return f"{self.user_id}:{self.capability}"


class VerificationRecord(TimeStampedUUIDModel):
    class VerificationType(models.TextChoices):
        IDENTITY = "identity", "Identity"
        PAYMENT = "payment", "Payment"
        PROFESSIONAL = "professional", "Professional"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="verification_records")
    verification_type = models.CharField(max_length=32, choices=VerificationType.choices)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    document_url = models.URLField(blank=True)
    reviewed_by = models.ForeignKey(
        "accounts.User",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_verifications",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"{self.user_id}:{self.verification_type}:{self.status}"


class AuthCode(TimeStampedUUIDModel):
    class Purpose(models.TextChoices):
        EMAIL_VERIFICATION = "email_verification", "Email verification"
        PASSWORD_RESET = "password_reset", "Password reset"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="auth_codes")
    purpose = models.CharField(max_length=32, choices=Purpose.choices)
    code_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)

    class Meta:
        indexes = [
            models.Index(
                fields=["user", "purpose", "expires_at"],
                name="accounts_au_user_id_2d3d8c_idx",
            )
        ]

    def __str__(self):
        return f"{self.user_id}:{self.purpose}:{self.expires_at.isoformat()}"

import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from apps.accounts.models import AuthCode, User


class AuthCodeError(Exception):
    pass


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def issue_auth_code(user: User, purpose: str) -> str:
    AuthCode.objects.filter(user=user, purpose=purpose, used_at__isnull=True).update(used_at=timezone.now())
    code = f"{secrets.randbelow(1_000_000):06d}"
    AuthCode.objects.create(
        user=user,
        purpose=purpose,
        code_hash=_hash_code(code),
        expires_at=timezone.now() + timedelta(minutes=settings.AUTH_CODE_TTL_MINUTES),
    )
    return code


def send_auth_code(user: User, purpose: str) -> None:
    code = issue_auth_code(user, purpose)
    if purpose == AuthCode.Purpose.EMAIL_VERIFICATION:
        subject = "Verify your Musician's Arena email"
        body = (
            f"Hi {user.username},\n\n"
            f"Use this six-digit code to verify your Musician's Arena account: {code}\n\n"
            f"This code expires in {settings.AUTH_CODE_TTL_MINUTES} minutes. If you did not create this account, you can ignore this email."
        )
    else:
        subject = "Reset your Musician's Arena password"
        body = (
            f"Hi {user.username},\n\n"
            f"Use this six-digit code to reset your Musician's Arena password: {code}\n\n"
            f"This code expires in {settings.AUTH_CODE_TTL_MINUTES} minutes. If you did not request a reset, you can ignore this email."
        )
    send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [user.email], fail_silently=False)


def consume_auth_code(user: User, purpose: str, code: str) -> AuthCode:
    challenge = (
        AuthCode.objects.filter(
            user=user,
            purpose=purpose,
            used_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        .order_by("-created_at")
        .first()
    )
    if not challenge:
        raise AuthCodeError("This code has expired. Request a new code and try again.")
    if challenge.attempts >= settings.AUTH_CODE_MAX_ATTEMPTS:
        raise AuthCodeError("Too many incorrect attempts. Request a new code and try again.")

    challenge.attempts += 1
    if not secrets.compare_digest(challenge.code_hash, _hash_code(code.strip())):
        challenge.save(update_fields=["attempts", "updated_at"])
        raise AuthCodeError("That code is not correct. Check your email and try again.")

    challenge.used_at = timezone.now()
    challenge.save(update_fields=["attempts", "used_at", "updated_at"])
    return challenge

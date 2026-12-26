from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from django.db import transaction
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AuthCode, User, UserCapability
from apps.accounts.serializers import (
    AddCapabilitySerializer,
    AuthResponseSerializer,
    DeleteAccountSerializer,
    EmailVerificationConfirmSerializer,
    EmailVerificationRequestSerializer,
    LoginSerializer,
    PendingRegistrationRetrySerializer,
    PasswordResetConfirmSerializer,
    RegisterSerializer,
    UserSummarySerializer,
)
from apps.accounts.services import AuthCodeError, consume_auth_code, send_auth_code
from apps.notifications.models import PushDevice
from apps.profiles.models import ClientProfile, TalentMedia, TalentProfile, TalentSkill, UserProfile
from apps.common.throttling import ScopedWriteThrottleMixin


class RegisterView(ScopedWriteThrottleMixin, generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_register"

    def create(self, request, *args, **kwargs):
        email = request.data.get("email")
        pending_user = None
        if isinstance(email, str) and email.strip():
            pending_user = User.objects.filter(email__iexact=email.strip()).first()

        if (
            pending_user
            and pending_user.status == User.Status.PENDING_VERIFICATION
            and not pending_user.email_verified_at
        ):
            retry_serializer = PendingRegistrationRetrySerializer(data=request.data)
            retry_serializer.is_valid(raise_exception=True)
            details = retry_serializer.validated_data
            matches_pending_account = (
                pending_user.username.casefold() == details["username"].casefold()
                and pending_user.phone == details["phone"]
                and pending_user.check_password(details["password"])
            )
            if not matches_pending_account:
                return Response(
                    {"detail": "We couldn't match those details to an unverified signup. Check your original username, phone number, and password."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            send_auth_code(pending_user, AuthCode.Purpose.EMAIL_VERIFICATION)
            return Response(
                {
                    "verification_required": True,
                    "email": pending_user.email,
                    "username": pending_user.username,
                    "message": "A fresh verification code has been sent to your email.",
                },
                status=status.HTTP_201_CREATED,
            )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        send_auth_code(user, AuthCode.Purpose.EMAIL_VERIFICATION)
        return Response(
            {
                "verification_required": True,
                "email": user.email,
                "username": user.username,
                "message": "We sent a verification code to your email.",
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_login"

    @extend_schema(tags=["Auth"], summary="Log in", request=LoginSerializer, responses=AuthResponseSerializer)
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(AuthResponseSerializer.from_user(serializer.validated_data["user"]))


class SendEmailVerificationView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_verification"

    def post(self, request):
        serializer = EmailVerificationRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"]).first()
        if user and user.is_active and not user.email_verified_at:
            send_auth_code(user, AuthCode.Purpose.EMAIL_VERIFICATION)
        return Response({"message": "If an account exists, a verification code has been sent."})


class ConfirmEmailVerificationView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_verification"

    def post(self, request):
        serializer = EmailVerificationConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"], is_active=True).first()
        if not user:
            return Response({"detail": "The verification details are not valid."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            consume_auth_code(user, AuthCode.Purpose.EMAIL_VERIFICATION, serializer.validated_data["code"])
        except AuthCodeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        user.email_verified_at = timezone.now()
        user.status = User.Status.ACTIVE
        user.save(update_fields=["email_verified_at", "status", "updated_at"])
        return Response(AuthResponseSerializer.from_user(user))


class RequestPasswordResetView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_password_reset"

    def post(self, request):
        serializer = EmailVerificationRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"], is_active=True).first()
        if user:
            send_auth_code(user, AuthCode.Purpose.PASSWORD_RESET)
        return Response({"message": "If an account exists, a password reset code has been sent."})


class ConfirmPasswordResetView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_password_reset"

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"], is_active=True).first()
        if not user:
            return Response({"detail": "The reset details are not valid."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            consume_auth_code(user, AuthCode.Purpose.PASSWORD_RESET, serializer.validated_data["code"])
        except AuthCodeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        user.set_password(serializer.validated_data["new_password"])
        user.email_verified_at = user.email_verified_at or timezone.now()
        user.status = User.Status.ACTIVE
        user.save(update_fields=["password", "email_verified_at", "status", "updated_at"])
        Token.objects.filter(user=user).delete()
        return Response({"message": "Your password has been reset. You can now sign in."})


class AddCapabilityView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "profile_write"

    @extend_schema(tags=["Auth"], summary="Add a capability to the current account", request=AddCapabilitySerializer, responses=UserSummarySerializer)
    def post(self, request):
        serializer = AddCapabilitySerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        capability = serializer.validated_data["capability"]
        UserCapability.objects.create(user=request.user, capability=capability)
        if capability == UserCapability.Capability.TALENT:
            display_name = serializer.validated_data["display_name"]
            categories = serializer.validated_data["skill_category_ids"]
            profile, _ = UserProfile.objects.get_or_create(user=request.user, defaults={"display_name": display_name})
            if profile.display_name != display_name:
                profile.display_name = display_name
                profile.save(update_fields=["display_name", "updated_at"])
            talent_profile, _ = TalentProfile.objects.get_or_create(
                user=request.user,
                defaults={
                    "primary_category": categories[0],
                    "years_of_experience": serializer.validated_data.get("years_of_experience", 0),
                },
            )
            talent_profile.primary_category = categories[0]
            talent_profile.years_of_experience = serializer.validated_data.get("years_of_experience", 0)
            talent_profile.save(update_fields=["primary_category", "years_of_experience", "updated_at"])
            TalentSkill.objects.bulk_create(
                [TalentSkill(talent_profile=talent_profile, category=category) for category in categories],
                ignore_conflicts=True,
            )
        else:
            ClientProfile.objects.get_or_create(
                user=request.user,
                defaults={
                    "organization_name": serializer.validated_data["organization_name"],
                    "location": serializer.validated_data["organization_location"],
                    "description": serializer.validated_data["organization_description"],
                },
            )
        return Response(UserSummarySerializer(request.user).data, status=status.HTTP_201_CREATED)


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(tags=["Auth"], summary="Get current authenticated user", responses=UserSummarySerializer)
    def get(self, request):
        return Response(AuthResponseSerializer.from_user(request.user)["user"])


class DeleteAccountView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "account_delete"

    @extend_schema(tags=["Auth"], summary="Delete (deactivate) the current account", request=DeleteAccountSerializer)
    @transaction.atomic
    def post(self, request):
        serializer = DeleteAccountSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        user = request.user
        anonymized_handle = f"deleted-user-{user.id.hex}"
        user.username = anonymized_handle
        user.email = None
        user.phone = None
        user.first_name = ""
        user.last_name = ""
        user.is_active = False
        user.status = user.Status.SUSPENDED
        user.set_unusable_password()
        user.save()

        profile = UserProfile.objects.filter(user=user).first()
        if profile:
            if profile.profile_image:
                profile.profile_image.delete(save=False)
            profile.display_name = "Deleted account"
            profile.first_name = ""
            profile.last_name = ""
            profile.profile_image = ""
            profile.profile_image_url = ""
            profile.cover_image_url = ""
            profile.bio = ""
            profile.city = ""
            profile.region = ""
            profile.save(
                update_fields=[
                    "display_name",
                    "first_name",
                    "last_name",
                    "profile_image",
                    "profile_image_url",
                    "cover_image_url",
                    "bio",
                    "city",
                    "region",
                    "updated_at",
                ]
            )

        client_profile = ClientProfile.objects.filter(user=user).first()
        if client_profile:
            client_profile.organization_name = ""
            client_profile.location = ""
            client_profile.description = ""
            client_profile.save(update_fields=["organization_name", "location", "description", "updated_at"])

        talent_profile = TalentProfile.objects.filter(user=user).first()
        if talent_profile:
            for media in TalentMedia.objects.filter(talent_profile=talent_profile):
                if media.file:
                    media.file.delete(save=False)
                media.delete()
            talent_profile.stage_name = ""
            talent_profile.hourly_rate_min = None
            talent_profile.hourly_rate_max = None
            talent_profile.fixed_price_min = None
            talent_profile.fixed_price_max = None
            talent_profile.is_featured = False
            talent_profile.save(
                update_fields=[
                    "stage_name",
                    "hourly_rate_min",
                    "hourly_rate_max",
                    "fixed_price_min",
                    "fixed_price_max",
                    "is_featured",
                    "updated_at",
                ]
            )

        PushDevice.objects.filter(user=user).update(is_active=False)

        Token.objects.filter(user=user).delete()

        return Response(status=status.HTTP_204_NO_CONTENT)

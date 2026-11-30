from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from django.db import transaction
from rest_framework.authtoken.models import Token
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserCapability
from apps.accounts.serializers import (
    AddCapabilitySerializer,
    AuthResponseSerializer,
    DeleteAccountSerializer,
    LoginSerializer,
    RegisterSerializer,
    UserSummarySerializer,
)
from apps.notifications.models import PushDevice
from apps.profiles.models import ClientProfile, TalentMedia, TalentProfile, TalentSkill, UserProfile
from apps.common.throttling import ScopedWriteThrottleMixin


class RegisterView(ScopedWriteThrottleMixin, generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_register"

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(AuthResponseSerializer.from_user(user), status=status.HTTP_201_CREATED)


class LoginView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    throttle_scope = "auth_login"

    @extend_schema(tags=["Auth"], summary="Log in", request=LoginSerializer, responses=AuthResponseSerializer)
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(AuthResponseSerializer.from_user(serializer.validated_data["user"]))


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

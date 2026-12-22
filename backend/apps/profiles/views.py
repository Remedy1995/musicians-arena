from rest_framework import generics, permissions
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework import status
from django_filters.rest_framework import DjangoFilterBackend

from apps.accounts.models import User
from apps.common.throttling import ScopedWriteThrottleMixin
from apps.common.pagination import OptionalMarketplacePagination
from apps.profiles.filters import TalentProfileFilter
from apps.profiles.models import EventType, TalentCategory, TalentMedia, TalentProfile, UserProfile
from apps.profiles.serializers import (
    EventTypeSerializer,
    MeSerializer,
    TalentCategorySerializer,
    TalentMediaCreateUpdateSerializer,
    TalentMediaSerializer,
    TalentProfileDetailSerializer,
    TalentProfileListSerializer,
    TalentProfileUpdateSerializer,
    UserProfilePhotoUploadSerializer,
    UserProfileSerializer,
)


class TalentCategoryListView(generics.ListAPIView):
    queryset = TalentCategory.objects.order_by("name")
    serializer_class = TalentCategorySerializer
    permission_classes = [permissions.AllowAny]


class EventTypeListView(generics.ListAPIView):
    queryset = EventType.objects.order_by("name")
    serializer_class = EventTypeSerializer
    permission_classes = [permissions.AllowAny]


def ensure_user_profile(user):
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={"display_name": user.username},
    )
    return profile


def ensure_talent_profile(user):
    if not user.has_capability("talent"):
        raise PermissionDenied("Only talent accounts can manage talent profiles.")
    ensure_user_profile(user)
    profile, _ = TalentProfile.objects.get_or_create(user=user)
    return profile


class TalentProfileListView(generics.ListAPIView):
    serializer_class = TalentProfileListSerializer
    permission_classes = [permissions.AllowAny]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    search_fields = [
        "user__username",
        "user__profile__display_name",
        "user__profile__first_name",
        "user__profile__last_name",
        "user__profile__bio",
        "user__profile__city",
        "user__profile__region",
        "user__profile__country",
        "stage_name",
        "primary_category__name",
        "skills__category__name",
        "event_types__event_type__name",
    ]
    ordering_fields = ["average_rating", "review_count", "booking_count", "created_at"]
    filterset_class = TalentProfileFilter
    pagination_class = OptionalMarketplacePagination

    def get_queryset(self):
        return (
            TalentProfile.objects.select_related("user", "user__profile", "primary_category")
            .prefetch_related("skills__category", "event_types__event_type")
            .filter(user__is_active=True, user__capability_assignments__capability="talent")
            .distinct()
            .order_by("-is_featured", "-average_rating", "-created_at")
        )


class TalentProfileDetailView(generics.RetrieveAPIView):
    serializer_class = TalentProfileDetailSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        return TalentProfile.objects.select_related("user", "user__profile", "primary_category").filter(user__is_active=True).prefetch_related(
            "skills__category",
            "event_types__event_type",
            "media",
        )


class MyProfileView(generics.RetrieveUpdateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = MeSerializer

    def get_object(self):
        ensure_user_profile(self.request.user)
        return self.request.user


class MyProfilePhotoUploadView(ScopedWriteThrottleMixin, generics.UpdateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    serializer_class = UserProfilePhotoUploadSerializer
    throttle_scope = "media_upload"

    def get_object(self):
        return ensure_user_profile(self.request.user)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        profile = serializer.save()
        return Response(UserProfileSerializer(profile, context={"request": request}).data, status=status.HTTP_200_OK)


class TalentProfileUpdateView(ScopedWriteThrottleMixin, generics.RetrieveUpdateAPIView):
    serializer_class = TalentProfileUpdateSerializer
    throttle_scope = "profile_write"

    def get_object(self):
        return ensure_talent_profile(self.request.user)


class TalentMediaListCreateView(ScopedWriteThrottleMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    queryset = TalentMedia.objects.none()
    throttle_scope = "media_upload"

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False) or not self.request.user.is_authenticated:
            return TalentMedia.objects.none()
        talent_profile = ensure_talent_profile(self.request.user)
        return TalentMedia.objects.filter(talent_profile=talent_profile).order_by("sort_order", "-created_at")

    def get_serializer_class(self):
        if self.request.method == "POST":
            return TalentMediaCreateUpdateSerializer
        return TalentMediaSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.request.user.is_authenticated and self.request.user.has_capability("talent"):
            context["talent_profile"] = ensure_talent_profile(self.request.user)
        return context

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        media = serializer.save()
        return Response(TalentMediaSerializer(media, context=self.get_serializer_context()).data, status=status.HTTP_201_CREATED)


class TalentMediaDetailView(ScopedWriteThrottleMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    queryset = TalentMedia.objects.none()
    throttle_scope = "media_upload"

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False) or not self.request.user.is_authenticated:
            return TalentMedia.objects.none()
        talent_profile = ensure_talent_profile(self.request.user)
        return TalentMedia.objects.filter(talent_profile=talent_profile)

    def get_serializer_class(self):
        if self.request.method in {"PATCH", "PUT"}:
            return TalentMediaCreateUpdateSerializer
        return TalentMediaSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["talent_profile"] = ensure_talent_profile(self.request.user)
        return context

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        media = serializer.save()
        return Response(TalentMediaSerializer(media, context=self.get_serializer_context()).data)

    def perform_destroy(self, instance):
        if instance.file:
            instance.file.delete(save=False)
        instance.delete()

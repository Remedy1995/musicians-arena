from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, OuterRef, Q
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.accounts.models import User
from apps.bookings.models import Booking
from apps.common.pagination import OptionalMarketplacePagination
from apps.bookings.serializers import BookingSerializer
from apps.common.throttling import ScopedWriteThrottleMixin
from apps.gigs.filters import GigFilter
from apps.gigs.models import Gig, GigInterest
from apps.gigs.serializers import (
    GigCreateUpdateSerializer,
    GigDetailSerializer,
    GigInterestCreateSerializer,
    GigInterestConversionSerializer,
    GigInvitationCreateSerializer,
    GigInvitationResponseSerializer,
    GigInterestSerializer,
    GigInterestStatusSerializer,
    GigListSerializer,
)
from apps.messaging.models import Conversation
from apps.messaging.serializers import ConversationSerializer
from apps.messaging.services import create_system_message, get_or_create_conversation
from apps.notifications.services import (
    notify_gig_invitation_response,
    notify_gig_invitation_sent,
    notify_gig_interest_converted_to_booking,
    notify_gig_interest_status_changed,
    notify_gig_interest_submitted,
)


@extend_schema_view(
    get=extend_schema(tags=["Gigs"], summary="List public gigs"),
    post=extend_schema(tags=["Gigs"], summary="Create a public gig"),
)
class GigListCreateView(ScopedWriteThrottleMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    queryset = Gig.objects.none()
    search_fields = [
        "title",
        "description",
        "city",
        "region",
        "venue_name",
        "venue_address",
        "event_type__name",
        "required_categories__category__name",
    ]
    ordering_fields = ["event_date", "created_at", "budget_max"]
    filterset_class = GigFilter
    pagination_class = OptionalMarketplacePagination
    throttle_scope = "gig_write"

    def get_queryset(self):
        queryset = (
            Gig.objects.select_related("organizer", "organizer__profile", "event_type")
            .prefetch_related("required_categories__category")
            .annotate(interests_count=Count("interests", distinct=True))
            .order_by("-is_urgent", "event_date", "-created_at")
        )
        active_booking = Booking.objects.filter(gig_id=OuterRef("pk")).exclude(
            status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]
        )
        accepted_invitation = GigInterest.objects.filter(
            gig_id=OuterRef("pk"),
            status=GigInterest.Status.INVITE_ACCEPTED,
        )
        queryset = queryset.annotate(
            has_active_booking=Exists(active_booking),
            has_accepted_invitation=Exists(accepted_invitation),
        )
        user = self.request.user
        if not user.is_authenticated:
            return queryset.filter(
                status=Gig.Status.OPEN,
                visibility=Gig.Visibility.PUBLIC,
                organizer__is_active=True,
                has_active_booking=False,
                has_accepted_invitation=False,
            ).distinct()

        if user.has_capability("talent"):
            accepted_for_user = accepted_invitation.filter(talent_id=user.id)
            queryset = queryset.annotate(has_accepted_invitation_for_user=Exists(accepted_for_user)).filter(
                status=Gig.Status.OPEN,
                organizer__is_active=True,
                has_active_booking=False,
            ).filter(
                Q(has_accepted_invitation=False) | Q(has_accepted_invitation_for_user=True)
            ).filter(
                Q(visibility=Gig.Visibility.PUBLIC)
                | Q(visibility=Gig.Visibility.VERIFIED_ONLY, organizer__isnull=False)
                | Q(organizer=user)
            )
            return queryset.distinct()

        return queryset.filter(status=Gig.Status.OPEN, organizer__is_active=True).distinct()

    def get_serializer_class(self):
        if self.request.method == "POST":
            return GigCreateUpdateSerializer
            
        return GigListSerializer

    def create(self, request, *args, **kwargs):
        if not request.user.has_capability("organizer"):
            raise PermissionDenied("Organizer capability is required to create gigs.")
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        gig = serializer.save()
        return Response(GigDetailSerializer(gig, context={"request": request}).data, status=status.HTTP_201_CREATED)


@extend_schema(tags=["Gigs"], summary="List gigs created by the organizer")
class MyGigListView(generics.ListAPIView):
    serializer_class = GigListSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = Gig.objects.none()
    pagination_class = OptionalMarketplacePagination

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Gig.objects.none()
        if not self.request.user.has_capability("organizer"):
            raise PermissionDenied("Organizer capability is required to view organizer gigs.")
        return (
            Gig.objects.filter(organizer=self.request.user)
            .exclude(status=Gig.Status.CANCELLED)
            .select_related("organizer", "organizer__profile", "event_type")
            .prefetch_related("required_categories__category")
            .annotate(interests_count=Count("interests", distinct=True))
            .annotate(
                has_active_booking=Exists(
                    Booking.objects.filter(gig_id=OuterRef("pk")).exclude(
                        status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]
                    )
                ),
                has_accepted_invitation=Exists(
                    GigInterest.objects.filter(
                        gig_id=OuterRef("pk"),
                        status=GigInterest.Status.INVITE_ACCEPTED,
                    )
                ),
            )
            .order_by("-created_at")
        )


@extend_schema_view(
    get=extend_schema(tags=["Gigs"], summary="Retrieve a gig"),
    patch=extend_schema(tags=["Gigs"], summary="Update an organizer gig"),
    delete=extend_schema(tags=["Gigs"], summary="Cancel an organizer gig"),
)
class GigDetailView(ScopedWriteThrottleMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    queryset = Gig.objects.none()
    throttle_scope = "gig_write"

    def get_queryset(self):
        queryset = (
            Gig.objects.select_related("organizer", "organizer__profile", "event_type")
            .filter(organizer__is_active=True)
            .prefetch_related("required_categories__category", "interests__talent", "interests__talent__profile")
            .annotate(interests_count=Count("interests", distinct=True))
            .annotate(
                has_active_booking=Exists(
                    Booking.objects.filter(gig_id=OuterRef("pk")).exclude(
                        status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]
                    )
                ),
                has_accepted_invitation=Exists(
                    GigInterest.objects.filter(
                        gig_id=OuterRef("pk"),
                        status=GigInterest.Status.INVITE_ACCEPTED,
                    )
                ),
            )
        )
        user = self.request.user
        if not user.is_authenticated:
            return queryset.filter(has_accepted_invitation=False)
        if user.has_capability("talent"):
            accepted_for_user = GigInterest.objects.filter(
                gig_id=OuterRef("pk"),
                talent_id=user.id,
                status=GigInterest.Status.INVITE_ACCEPTED,
            )
            return queryset.annotate(
                has_accepted_invitation_for_user=Exists(accepted_for_user)
            ).filter(
                Q(has_accepted_invitation=False)
                | Q(has_accepted_invitation_for_user=True)
                | Q(organizer=user)
            )
        return queryset

    def get_serializer_class(self):
        if self.request.method in {"PATCH", "PUT"}:
            return GigCreateUpdateSerializer
        return GigDetailSerializer

    def update(self, request, *args, **kwargs):
        gig = self.get_object()
        if request.user.id != gig.organizer_id:
            raise PermissionDenied("Only the organizer can update this gig.")
        if gig.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists():
            raise ValidationError("This gig cannot be edited after a booking has started.")
        serializer = self.get_serializer(gig, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        gig = serializer.save()
        return Response(GigDetailSerializer(gig, context={"request": request}).data)

    def destroy(self, request, *args, **kwargs):
        gig = self.get_object()
        if request.user.id != gig.organizer_id:
            raise PermissionDenied("Only the organizer can cancel this gig.")
        if gig.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists():
            raise ValidationError("This gig cannot be deleted after a booking has started.")
        gig.status = Gig.Status.CANCELLED
        gig.save(update_fields=["status", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["Gigs"], summary="Talent shows interest in a public gig")
class GigInterestCreateView(ScopedWriteThrottleMixin, generics.CreateAPIView):
    serializer_class = GigInterestCreateSerializer
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "gig_interest_write"

    def create(self, request, *args, **kwargs):
        if not request.user.has_capability("talent"):
            raise PermissionDenied("Talent capability is required to show interest in gigs.")

        gig = generics.get_object_or_404(
            Gig.objects.prefetch_related("required_categories__category"),
            id=self.kwargs["gig_id"],
            status=Gig.Status.OPEN,
        )

        if gig.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists():
            raise ValidationError("This opportunity is already in a booking and is not accepting new interest.")
        if gig.interests.filter(status=GigInterest.Status.INVITE_ACCEPTED).exists():
            raise ValidationError("This opportunity already has an accepted invitation and is not accepting new interest.")

        if GigInterest.objects.filter(gig=gig, talent=request.user).exists():
            raise ValidationError("You have already shown interest in this gig.")

        required_ids = set(gig.required_categories.values_list("category_id", flat=True))
        talent_skill_ids = set(request.user.talent_profile.skills.values_list("category_id", flat=True))
        if request.user.talent_profile.primary_category_id:
            talent_skill_ids.add(request.user.talent_profile.primary_category_id)
        if required_ids and not required_ids.intersection(talent_skill_ids):
            raise ValidationError("Your profile does not meet the required talent categories for this gig.")

        serializer = self.get_serializer(data=request.data, context={"request": request, "gig": gig})
        serializer.is_valid(raise_exception=True)
        interest = serializer.save()
        notify_gig_interest_submitted(organizer=gig.organizer, interest=interest)
        return Response(GigInterestSerializer(interest, context={"request": request}).data, status=status.HTTP_201_CREATED)


@extend_schema(tags=["Gigs"], summary="Organizer updates interest status")
class GigInterestStatusUpdateView(ScopedWriteThrottleMixin, generics.UpdateAPIView):
    serializer_class = GigInterestStatusSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = GigInterest.objects.select_related("gig", "talent", "talent__profile")
    throttle_scope = "gig_management_write"

    def update(self, request, *args, **kwargs):
        interest = self.get_object()
        if request.user.id != interest.gig.organizer_id:
            raise PermissionDenied("Only the organizer can manage gig interests.")
        if request.data.get("status") == GigInterest.Status.INVITED:
            if interest.gig.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists():
                raise ValidationError("This opportunity is already in a booking and cannot accept another invitation.")
            if interest.gig.interests.filter(status=GigInterest.Status.INVITE_ACCEPTED).exclude(pk=interest.pk).exists():
                raise ValidationError("This opportunity already has an accepted invitation and cannot accept another invitation.")
        serializer = self.get_serializer(interest, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        if interest.status == GigInterest.Status.INVITED and interest.initiated_by != GigInterest.InitiatedBy.ORGANIZER:
            interest.initiated_by = GigInterest.InitiatedBy.ORGANIZER
            interest.save(update_fields=["initiated_by", "updated_at"])
        notify_gig_interest_status_changed(interest=interest)

        conversation_payload = None
        if interest.status in {GigInterest.Status.SHORTLISTED, GigInterest.Status.INVITED}:
            conversation, created = get_or_create_conversation(
                initiated_by=request.user,
                participant=interest.talent,
                gig=interest.gig,
                conversation_type=Conversation.ConversationType.GIG,
            )
            if created:
                create_system_message(
                    conversation=conversation,
                    body=f"Invitation sent for the opportunity gig: {interest.gig.title}.",
                )
            conversation_payload = ConversationSerializer(conversation, context={"request": request}).data

        return Response(
            {
                "interest": GigInterestSerializer(interest, context={"request": request}).data,
                "conversation": conversation_payload,
            }
        )


@extend_schema(tags=["Gigs"], summary="Organizer invites a talent to an opportunity gig")
class GigInvitationCreateView(ScopedWriteThrottleMixin, generics.CreateAPIView):
    serializer_class = GigInvitationCreateSerializer
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "gig_management_write"

    def create(self, request, *args, **kwargs):
        if not request.user.has_capability("organizer"):
            raise PermissionDenied("Organizer capability is required to invite talent.")
        gig = generics.get_object_or_404(
            Gig.objects.select_related("organizer").prefetch_related("required_categories__category"),
            id=self.kwargs["gig_id"],
            organizer=request.user,
            status=Gig.Status.OPEN,
        )
        if gig.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists():
            raise ValidationError("This opportunity is already in a booking and cannot accept another invitation.")
        if gig.interests.filter(status=GigInterest.Status.INVITE_ACCEPTED).exists():
            raise ValidationError("This opportunity already has an accepted invitation and cannot accept another invitation.")
        serializer = self.get_serializer(data=request.data, context={"request": request, "gig": gig})
        serializer.is_valid(raise_exception=True)
        interest = serializer.save()
        notify_gig_invitation_sent(interest=interest)
        conversation, created = get_or_create_conversation(
            initiated_by=request.user,
            participant=interest.talent,
            gig=gig,
            conversation_type=Conversation.ConversationType.GIG,
        )
        if created:
            create_system_message(
                conversation=conversation,
                body=f"Invitation sent for the opportunity gig: {gig.title}.",
            )
        return Response(
            {
                "interest": GigInterestSerializer(interest, context={"request": request}).data,
                "conversation": ConversationSerializer(conversation, context={"request": request}).data,
            },
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["Gigs"], summary="Talent responds to an opportunity invitation")
class GigInvitationResponseView(ScopedWriteThrottleMixin, generics.UpdateAPIView):
    serializer_class = GigInvitationResponseSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = GigInterest.objects.select_related("gig", "talent", "talent__profile")
    throttle_scope = "gig_interest_write"

    def update(self, request, *args, **kwargs):
        interest = self.get_object()
        if request.user.id != interest.talent_id:
            raise PermissionDenied("Only the invited talent can respond to this invitation.")
        if interest.status == GigInterest.Status.INVITE_ACCEPTED:
            raise ValidationError("This invitation has already been accepted. Continue with the booking conversation.")
        if interest.gig.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists():
            raise ValidationError("This opportunity has moved into booking. Open the booking conversation for the next step.")
        if interest.status != GigInterest.Status.INVITED or interest.initiated_by != GigInterest.InitiatedBy.ORGANIZER:
            raise ValidationError("This invitation is no longer available for a response. Refresh to see the next step.")
        serializer = self.get_serializer(interest, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                if (
                    serializer.validated_data["status"] == GigInterest.Status.INVITE_ACCEPTED
                    and GigInterest.objects.select_for_update().filter(
                        gig=interest.gig,
                        status=GigInterest.Status.INVITE_ACCEPTED,
                    ).exclude(pk=interest.pk).exists()
                ):
                    raise ValidationError("This opportunity already has an accepted invitation.")
                interest.status = serializer.validated_data["status"]
                interest.save(update_fields=["status", "updated_at"])
        except IntegrityError as exc:
            raise ValidationError("This opportunity already has an accepted invitation.") from exc
        notify_gig_invitation_response(interest=interest)
        conversation, created = get_or_create_conversation(
            initiated_by=interest.gig.organizer,
            participant=interest.talent,
            gig=interest.gig,
            conversation_type=Conversation.ConversationType.GIG,
        )
        if created:
            create_system_message(
                conversation=conversation,
                body=f"Your invitation response for '{interest.gig.title}' is ready for review.",
            )
        return Response(
            {
                "interest": GigInterestSerializer(interest, context={"request": request}).data,
                "conversation": ConversationSerializer(conversation, context={"request": request}).data,
            }
        )


@extend_schema(tags=["Gigs"], summary="Convert a gig interest into a booking")
class GigInterestConvertToBookingView(ScopedWriteThrottleMixin, generics.CreateAPIView):
    serializer_class = GigInterestConversionSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = GigInterest.objects.select_related("gig", "talent", "talent__profile", "gig__event_type")
    throttle_scope = "booking_create"

    def create(self, request, *args, **kwargs):
        interest = self.get_object()
        if request.user.id != interest.gig.organizer_id:
            raise PermissionDenied("Only the organizer can convert gig interests into bookings.")
        serializer = self.get_serializer(data=request.data, context={"request": request, "interest": interest})
        serializer.is_valid(raise_exception=True)
        booking = serializer.save()
        notify_gig_interest_converted_to_booking(interest=interest, booking=booking)
        conversation, created = get_or_create_conversation(
            initiated_by=request.user,
            participant=interest.talent,
            booking=booking,
            gig=interest.gig,
            conversation_type=Conversation.ConversationType.BOOKING,
        )
        if created:
            create_system_message(
                conversation=conversation,
                body=f"Gig interest for '{interest.gig.title}' has been converted into a booking request.",
            )
        return Response(
            {
                "booking": BookingSerializer(booking, context={"request": request}).data,
                "conversation": ConversationSerializer(conversation, context={"request": request}).data,
            },
            status=status.HTTP_201_CREATED,
        )

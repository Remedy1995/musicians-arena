from django.db.models import Q
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, permissions
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.bookings.models import Booking
from apps.bookings.serializers import (
    BookingActionSerializer,
    BookingOfferSerializer,
    BookingSerializer,
    CounterOfferSerializer,
    DisputeCreateSerializer,
    DisputeResolutionSerializer,
    DisputeSerializer,
)
from apps.common.throttling import ScopedWriteThrottleMixin
from apps.notifications.services import notify_booking_action, notify_booking_created, notify_dispute_opened


@extend_schema_view(
    get=extend_schema(tags=["Bookings"], summary="List bookings"),
    post=extend_schema(tags=["Bookings"], summary="Create booking"),
)
class BookingListCreateView(ScopedWriteThrottleMixin, generics.ListCreateAPIView):
    serializer_class = BookingSerializer
    queryset = Booking.objects.none()
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "booking_create"

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Booking.objects.none()
        user = self.request.user
        return Booking.objects.filter(Q(client=user) | Q(talent=user)).select_related("client", "talent", "event_type")

    def perform_create(self, serializer):
        if not self.request.user.has_capability("organizer"):
            raise PermissionDenied("Organizer capability is required to create bookings.")
        booking = serializer.save()
        notify_booking_created(booking=booking)


class BookingDetailView(generics.RetrieveAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        return Booking.objects.filter(Q(client=user) | Q(talent=user)).select_related("client", "talent", "event_type")

    serializer_class = BookingSerializer


class BookingActionView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "booking_action_write"

    @extend_schema(
        tags=["Bookings"],
        summary="Perform a booking action",
        request=BookingActionSerializer,
        responses=BookingSerializer,
    )
    def post(self, request, pk):
        booking = self._get_booking(request.user, pk)
        serializer = BookingActionSerializer(data=request.data, context={"request": request, "booking": booking})
        serializer.is_valid(raise_exception=True)

        action = serializer.validated_data["action"]
        if action in {"accept", "reject"}:
            permission_error = self._accept_reject_permission_error(booking, request.user)
            if permission_error:
                raise PermissionDenied(permission_error)
        if action == "confirm" and request.user.id != booking.client_id:
            raise PermissionDenied("Only the client can confirm this booking.")
        if action == "complete" and request.user.id != booking.client_id:
            raise PermissionDenied("Only the client can confirm completion.")

        booking = serializer.save()
        if action == "accept":
            notify_booking_action(booking=booking, action="accept")
        elif action == "reject":
            notify_booking_action(booking=booking, action="reject")
        elif action == "cancel":
            notify_booking_action(booking=booking, action="cancel")
        elif action == "confirm":
            notify_booking_action(booking=booking, action="confirm")
        elif action == "complete":
            notify_booking_action(booking=booking, action="complete")
        elif action == "report_no_show":
            notify_booking_action(booking=booking, action="no_show")
            dispute = booking.disputes.order_by("-created_at").first()
            if dispute:
                notify_dispute_opened(dispute=dispute)
        return Response(BookingSerializer(booking, context={"request": request}).data)

    def _get_booking(self, user, pk):
        booking = generics.get_object_or_404(
            Booking.objects.select_related("client", "talent", "event_type"),
            Q(pk=pk) & (Q(client=user) | Q(talent=user)),
        )
        return booking

    def _accept_reject_permission_error(self, booking, user):
        if booking.status == Booking.Status.PENDING:
            if user.id == booking.talent_id:
                return None
            return "Only the assigned talent can accept or reject this booking request."

        latest_offer = booking.offers.order_by("-created_at").first()
        if booking.status not in {Booking.Status.COUNTERED, Booking.Status.DISPUTED}:
            return "This booking is no longer open for acceptance or rejection. Refresh to see the latest status."
        if not latest_offer or latest_offer.status != "pending":
            return "This booking no longer has an offer waiting for your response. Refresh to see the latest status."
        if latest_offer.proposed_by_id == user.id:
            return "Your counteroffer is waiting for the other party's response."

        return None


class BookingCounterOfferView(ScopedWriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "booking_action_write"

    @extend_schema(
        tags=["Bookings"],
        summary="Submit a booking counteroffer",
        request=CounterOfferSerializer,
        responses=BookingOfferSerializer,
    )
    def post(self, request, pk):
        booking = generics.get_object_or_404(
            Booking.objects.select_related("client", "talent", "event_type"),
            Q(pk=pk) & (Q(client=request.user) | Q(talent=request.user)),
        )
        serializer = CounterOfferSerializer(data=request.data, context={"request": request, "booking": booking})
        serializer.is_valid(raise_exception=True)
        counteroffer = serializer.save()
        notify_booking_action(booking=booking, action="counter")
        return Response(BookingOfferSerializer(counteroffer).data)


class BookingDisputeListCreateView(ScopedWriteThrottleMixin, generics.ListCreateAPIView):
    queryset = Booking.objects.none()
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "booking_action_write"

    def get_booking(self):
        return generics.get_object_or_404(
            Booking.objects.select_related("client", "talent", "event_type"),
            Q(pk=self.kwargs["booking_pk"]) & (Q(client=self.request.user) | Q(talent=self.request.user)),
        )

    def get_queryset(self):
        booking = self.get_booking()
        return booking.disputes.select_related("raised_by", "resolved_by").order_by("-created_at")

    def get_serializer_class(self):
        if self.request.method == "POST":
            return DisputeCreateSerializer
        return DisputeSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["booking"] = self.get_booking()
        return context


class BookingDisputeDetailView(ScopedWriteThrottleMixin, generics.RetrieveUpdateAPIView):
    queryset = Booking.objects.none()
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "booking_action_write"

    def get_queryset(self):
        filters = Q(pk=self.kwargs["booking_pk"])
        if self.request.user.role != User.Role.ADMIN:
            filters &= Q(client=self.request.user) | Q(talent=self.request.user)
        base = generics.get_object_or_404(Booking.objects.select_related("client", "talent"), filters)
        return base.disputes.select_related("raised_by", "resolved_by")

    def get_serializer_class(self):
        if self.request.method in {"PATCH", "PUT"}:
            return DisputeResolutionSerializer
        return DisputeSerializer

    def update(self, request, *args, **kwargs):
        if request.user.role != User.Role.ADMIN:
            raise PermissionDenied("Only admin accounts can resolve disputes.")
        return super().update(request, *args, **kwargs)

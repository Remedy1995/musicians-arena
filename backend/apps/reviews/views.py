from django.db.models import Q
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, permissions, status
from rest_framework.response import Response

from apps.bookings.models import Booking
from apps.common.throttling import ScopedWriteThrottleMixin
from apps.notifications.services import notify_review_received
from apps.reviews.serializers import ReviewCreateSerializer, ReviewSerializer


@extend_schema_view(
    get=extend_schema(tags=["Reviews"], summary="List reviews left on a booking"),
    post=extend_schema(tags=["Reviews"], summary="Leave a review for a completed booking"),
)
class BookingReviewListCreateView(ScopedWriteThrottleMixin, generics.ListCreateAPIView):
    queryset = Booking.objects.none()
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "profile_write"

    def get_booking(self):
        return generics.get_object_or_404(
            Booking.objects.select_related("client", "talent"),
            Q(pk=self.kwargs["booking_pk"]) & (Q(client=self.request.user) | Q(talent=self.request.user)),
        )

    def get_queryset(self):
        booking = self.get_booking()
        return booking.reviews.select_related("reviewer", "reviewee").order_by("-created_at")

    def get_serializer_class(self):
        if self.request.method == "POST":
            return ReviewCreateSerializer
        return ReviewSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["booking"] = self.get_booking()
        return context

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        review = serializer.save()
        notify_review_received(review=review)
        return Response(ReviewSerializer(review).data, status=status.HTTP_201_CREATED)

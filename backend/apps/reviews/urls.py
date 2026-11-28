from django.urls import path

from apps.reviews.views import BookingReviewListCreateView


urlpatterns = [
    path("bookings/<uuid:booking_pk>/reviews/", BookingReviewListCreateView.as_view(), name="booking-review-list-create"),
]

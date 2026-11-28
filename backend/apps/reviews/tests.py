from datetime import date, time
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User, UserCapability
from apps.bookings.models import Booking
from apps.profiles.models import ClientProfile, TalentCategory, TalentProfile, UserProfile
from apps.reviews.models import Review


class BookingReviewFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.organizer = User.objects.create_user(
            username="organizer_two",
            email="organizer2@example.com",
            phone="233200000003",
            password="Password123",
        )
        self.talent = User.objects.create_user(
            username="talent_two",
            email="talent2@example.com",
            phone="233200000004",
            password="Password123",
        )
        UserCapability.objects.create(user=self.organizer, capability=UserCapability.Capability.ORGANIZER)
        UserCapability.objects.create(user=self.talent, capability=UserCapability.Capability.TALENT)
        UserProfile.objects.create(user=self.organizer, display_name="Grace Chapel")
        UserProfile.objects.create(user=self.talent, display_name="Ama Keys")
        ClientProfile.objects.create(user=self.organizer, organization_name="Grace Chapel", location="Accra", description="A church community")
        category = TalentCategory.objects.create(name="Vocalist", slug="vocalist")
        self.talent_profile = TalentProfile.objects.create(user=self.talent, primary_category=category)
        self.booking = Booking.objects.create(
            client=self.organizer,
            talent=self.talent,
            status=Booking.Status.COMPLETED,
            title="Sunday worship service",
            event_date=date(2026, 9, 6),
            start_time=time(8, 0),
            venue_address="Grace Chapel, Accra",
            city="Accra",
            region="Greater Accra",
            quoted_amount="500.00",
        )

    @patch("apps.reviews.views.notify_review_received")
    def test_client_can_review_completed_booking_and_talent_rating_updates(self, notify_review):
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 5, "comment": "Great energy, arrived early."},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        review = Review.objects.get(booking=self.booking, reviewer=self.organizer)
        self.assertEqual(review.reviewee_id, self.talent.id)
        self.assertEqual(review.rating, 5)
        notify_review.assert_called_once_with(review=review)

        self.talent_profile.refresh_from_db()
        self.assertEqual(self.talent_profile.review_count, 1)
        self.assertEqual(float(self.talent_profile.average_rating), 5.0)

    def test_cannot_review_a_booking_twice(self):
        self.client.force_authenticate(self.organizer)
        self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 4, "comment": ""},
            format="json",
        )

        response = self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 3, "comment": "Trying again"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Review.objects.filter(booking=self.booking, reviewer=self.organizer).count(), 1)

    def test_cannot_review_a_booking_that_is_not_completed(self):
        self.booking.status = Booking.Status.CONFIRMED
        self.booking.save(update_fields=["status"])
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 5, "comment": ""},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_non_participant_cannot_review_booking(self):
        outsider = User.objects.create_user(
            username="outsider_one",
            email="outsider@example.com",
            phone="233200000005",
            password="Password123",
        )
        self.client.force_authenticate(outsider)

        response = self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 5, "comment": ""},
            format="json",
        )

        self.assertEqual(response.status_code, 404)

    def test_rating_out_of_range_is_rejected(self):
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 6, "comment": ""},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    @patch("apps.reviews.views.notify_review_received")
    def test_talent_can_review_organizer_and_organizer_rating_updates(self, notify_review):
        self.client.force_authenticate(self.talent)

        response = self.client.post(
            f"/api/v1/bookings/{self.booking.id}/reviews/",
            {"rating": 4, "comment": "Clear brief and good communication."},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        review = Review.objects.get(booking=self.booking, reviewer=self.talent)
        self.assertEqual(review.reviewee_id, self.organizer.id)
        notify_review.assert_called_once_with(review=review)

        organizer_profile = self.booking.client.client_profile
        organizer_profile.refresh_from_db()
        self.assertEqual(organizer_profile.review_count, 1)
        self.assertEqual(float(organizer_profile.average_rating), 4.0)

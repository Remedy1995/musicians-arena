from datetime import date, time
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.bookings.models import Booking, BookingOffer


class BookingAcceptanceFlowTests(TestCase):
    def setUp(self):
        self.api_client = APIClient()
        self.organizer = User.objects.create_user(
            username="booking_organizer",
            email="booking-organizer@example.com",
            phone="233200000011",
            password="Password123",
        )
        self.talent = User.objects.create_user(
            username="booking_talent",
            email="booking-talent@example.com",
            phone="233200000012",
            password="Password123",
        )
        self.booking = Booking.objects.create(
            client=self.organizer,
            talent=self.talent,
            title="Keyboardist needed",
            description="Sunday service",
            event_date=date(2026, 12, 12),
            start_time=time(10, 0),
            venue_address="Accra",
            city="Accra",
            region="Greater Accra",
            quoted_amount=Decimal("500.00"),
            deposit_amount=Decimal("500.00"),
            balance_amount=Decimal("0.00"),
            status=Booking.Status.PENDING,
        )

    def _accept_payload(self):
        return {
            "action": "accept",
            "quoted_amount": "500.00",
            "deposit_amount": "500.00",
            "balance_amount": "0.00",
        }

    @patch("apps.notifications.services.broadcast_booking_update")
    def test_status_transition_broadcasts_after_commit(self, broadcast_update):
        with self.captureOnCommitCallbacks(execute=True):
            self.booking.transition_status(
                to_status=Booking.Status.CONFIRMED,
                changed_by=self.organizer,
                reason="Deposit received.",
            )

        broadcast_update.assert_called_once_with(
            booking_id=str(self.booking.id),
            participant_ids={str(self.organizer.id), str(self.talent.id)},
            status=Booking.Status.CONFIRMED,
        )

    @patch("apps.bookings.views.notify_booking_action")
    def test_assigned_talent_can_accept_a_pending_booking(self, notify_action):
        self.api_client.force_authenticate(self.talent)

        response = self.api_client.post(
            f"/api/v1/bookings/{self.booking.id}/action/",
            self._accept_payload(),
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.status, Booking.Status.AWAITING_DEPOSIT)
        notify_action.assert_called_once_with(booking=self.booking, action="accept")

    def test_organizer_cannot_accept_the_initial_booking_request(self):
        self.api_client.force_authenticate(self.organizer)

        response = self.api_client.post(
            f"/api/v1/bookings/{self.booking.id}/action/",
            self._accept_payload(),
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["detail"], "Only the assigned talent can accept or reject this booking request.")
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.status, Booking.Status.PENDING)

    def test_counteroffer_author_cannot_accept_their_own_counteroffer(self):
        self.booking.status = Booking.Status.COUNTERED
        self.booking.save(update_fields=["status", "updated_at"])
        BookingOffer.objects.create(
            booking=self.booking,
            proposed_by=self.talent,
            amount=Decimal("500.00"),
            status=BookingOffer.Status.PENDING,
        )
        self.api_client.force_authenticate(self.talent)

        response = self.api_client.post(
            f"/api/v1/bookings/{self.booking.id}/action/",
            self._accept_payload(),
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["detail"], "Your counteroffer is waiting for the other party's response.")

    @patch("apps.bookings.views.notify_booking_action")
    def test_counteroffer_recipient_can_accept_the_latest_offer(self, notify_action):
        self.booking.status = Booking.Status.COUNTERED
        self.booking.save(update_fields=["status", "updated_at"])
        BookingOffer.objects.create(
            booking=self.booking,
            proposed_by=self.talent,
            amount=Decimal("500.00"),
            status=BookingOffer.Status.PENDING,
        )
        self.api_client.force_authenticate(self.organizer)

        response = self.api_client.post(
            f"/api/v1/bookings/{self.booking.id}/action/",
            self._accept_payload(),
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.status, Booking.Status.AWAITING_DEPOSIT)
        notify_action.assert_called_once_with(booking=self.booking, action="accept")

from datetime import date, time
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.bookings.models import Booking
from apps.notifications.models import PushDevice
from apps.notifications.services import broadcast_booking_update, notify_payment_received
from apps.payments.models import Payment


class PushDeviceRegistrationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="push_user",
            email="push@example.com",
            password="Password123",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_registering_the_same_token_reuses_one_device(self):
        payload = {
            "expo_push_token": "ExponentPushToken[test-token]",
            "platform": "android",
            "device_name": "Test handset",
        }

        first_response = self.client.post("/api/v1/notifications/devices/", payload, format="json")
        second_response = self.client.post(
            "/api/v1/notifications/devices/",
            {**payload, "device_name": "Updated handset"},
            format="json",
        )

        self.assertEqual(first_response.status_code, 200)
        self.assertEqual(second_response.status_code, 200)
        self.assertEqual(PushDevice.objects.filter(user=self.user).count(), 1)
        self.assertEqual(PushDevice.objects.get(user=self.user).device_name, "Updated handset")


class BookingRealtimeUpdateTests(TestCase):
    @patch("asgiref.sync.async_to_sync")
    @patch("channels.layers.get_channel_layer")
    def test_booking_update_is_sent_to_each_participant(self, get_channel_layer, async_to_sync):
        channel_layer = MagicMock()
        send = MagicMock()
        get_channel_layer.return_value = channel_layer
        async_to_sync.return_value = send

        broadcast_booking_update(
            booking_id="booking-123",
            participant_ids={"client-123", "talent-456"},
            status="confirmed",
        )

        self.assertEqual(send.call_count, 2)
        expected_payload = {
            "type": "notification.message",
            "payload": {
                "event": "booking.updated",
                "booking_id": "booking-123",
                "status": "confirmed",
            },
        }
        send.assert_any_call("notifications_client-123", expected_payload)
        send.assert_any_call("notifications_talent-456", expected_payload)

    @patch("apps.notifications.services.dispatch_notification")
    def test_part_payment_notifies_organizer_and_talent(self, dispatch_notification):
        organizer = User.objects.create_user(
            username="payment_organizer",
            email="payment-organizer@example.com",
            password="Password123",
        )
        talent = User.objects.create_user(
            username="payment_talent",
            email="payment-talent@example.com",
            password="Password123",
        )
        booking = Booking.objects.create(
            client=organizer,
            talent=talent,
            status=Booking.Status.AWAITING_DEPOSIT,
            title="Payment notification gig",
            event_date=date(2026, 12, 31),
            start_time=time(18, 0),
            venue_address="Accra",
            city="Accra",
            region="Greater Accra",
            quoted_amount=Decimal("100.00"),
            deposit_amount=Decimal("40.00"),
            balance_amount=Decimal("60.00"),
        )
        payment = Payment.objects.create(
            booking=booking,
            payer=organizer,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("20.00"),
            currency_code="GHS",
            status=Payment.Status.SUCCESSFUL,
            fund_state=Payment.FundState.HELD,
        )

        notify_payment_received(payment=payment)

        self.assertEqual(dispatch_notification.call_count, 2)
        recipients = {call.kwargs["user_id"] for call in dispatch_notification.call_args_list}
        self.assertEqual(recipients, {organizer.id, talent.id})
        bodies = [call.kwargs["body"] for call in dispatch_notification.call_args_list]
        self.assertTrue(all("GHS 80.00 remains outstanding" in body for body in bodies))

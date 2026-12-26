import io
import urllib.error
from decimal import Decimal
from datetime import datetime, timedelta
from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from unittest.mock import MagicMock, patch
from rest_framework.test import APIClient

from apps.accounts.models import UserCapability
from apps.bookings.models import Booking
from apps.bookings.serializers import BookingActionSerializer
from apps.payments.models import Payment, Payout, PayoutRecipient, Refund
from apps.payments.services import (
    apply_cancellation_policy,
    create_successful_held_payment,
    payment_totals,
    refresh_booking_after_payment,
    release_completion_payout,
    initialize_paystack_payment,
    initialize_paystack_mobile_money_payment,
    check_paystack_mobile_money_payment,
    payment_target_for_type,
    execute_paystack_payout,
    execute_paystack_refund,
    _paystack_request,
    PaystackError,
    process_paystack_transfer_webhook,
    process_paystack_refund_webhook,
    retry_recipient_pending_payouts,
    verify_paystack_payment,
)


class WalletSummaryViewTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="wallet_user",
            email="wallet@example.com",
            phone="233200000003",
            password="Password123",
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_wallet_summary_starts_with_explicit_zero_balances(self):
        response = self.client.get("/api/v1/payments/wallet/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["balance_available"], "0")
        self.assertEqual(response.data["funds_held"], "0")
        self.assertEqual(response.data["transactions"], [])


class PaymentRequestTests(TestCase):
    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example")
    @patch("apps.payments.services.urllib.request.urlopen")
    def test_payment_requests_use_api_safe_headers(self, urlopen):
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = b'{"status": true, "data": {"balance": 0}}'
        urlopen.return_value = response

        self.assertEqual(_paystack_request("GET", "/balance"), {"balance": 0})

        request = urlopen.call_args.args[0]
        self.assertEqual(request.get_header("User-agent"), "MusiciansArena/1.0 (+https://musicianz.site)")
        self.assertEqual(request.get_header("Accept"), "application/json")

    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example")
    @patch("apps.payments.services.urllib.request.urlopen")
    def test_http_rejection_is_not_reported_as_connectivity_failure(self, urlopen):
        urlopen.side_effect = urllib.error.HTTPError(
            url="https://api.paystack.co/balance",
            code=403,
            msg="Forbidden",
            hdrs=None,
            fp=io.BytesIO(b"error code: 1010\n"),
        )

        with self.assertRaisesMessage(PaystackError, "The payment service rejected the request."):
            _paystack_request("GET", "/balance")

    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example")
    @patch("apps.payments.services.urllib.request.urlopen")
    def test_provider_rejection_message_is_preserved(self, urlopen):
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = b'{"status": false, "message": "Insufficient balance"}'
        urlopen.return_value = response

        with self.assertRaisesMessage(PaystackError, "Insufficient balance"):
            _paystack_request("POST", "/transfer", {})


class PayoutRecipientViewTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="payout_user",
            email="payout@example.com",
            phone="233200000003",
            password="Password123",
        )
        UserCapability.objects.create(user=self.user, capability=UserCapability.Capability.TALENT)
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_provider_catalog_returns_names_without_provider_codes(self, paystack_request):
        paystack_request.return_value = [
            {"id": 66, "name": "MTN Mobile Money", "code": "MTN"},
        ]

        response = self.client.get("/api/v1/payments/payout-providers/?recipient_type=mobile_money")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [{"id": "66", "name": "MTN Mobile Money"}])
        self.assertNotIn("code", response.data[0])

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_recipient_resolves_provider_code_on_the_backend(self, paystack_request):
        paystack_request.side_effect = [
            [{"id": 66, "name": "MTN Mobile Money", "code": "MTN"}],
            {"recipient_code": "RCP_test"},
        ]

        response = self.client.post(
            "/api/v1/payments/payout-recipient/",
            {
                "recipient_type": "mobile_money",
                "display_name": "Talent",
                "account_number": "0551234987",
                "provider_id": "66",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["provider_id"], "66")
        self.assertEqual(response.data["provider_name"], "MTN Mobile Money")
        self.assertNotIn("bank_code", response.data)
        self.assertEqual(paystack_request.call_args_list[1].args[2]["bank_code"], "MTN")

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    def test_recipient_readback_returns_mask_and_provider(self):
        PayoutRecipient.objects.create(
            user=self.user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Talent",
            masked_account="****4987",
            bank_code="MTN",
            recipient_code="RCP_saved",
            metadata_json={
                "provider": "paystack",
                "provider_id": "66",
                "provider_name": "MTN Mobile Money",
            },
        )

        response = self.client.get("/api/v1/payments/payout-recipient/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["masked_account"], "****4987")
        self.assertEqual(response.data["provider_id"], "66")
        self.assertEqual(response.data["provider_name"], "MTN Mobile Money")
        self.assertNotIn("account_number", response.data)

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_existing_recipient_can_update_name_without_reentering_account(self, paystack_request):
        recipient = PayoutRecipient.objects.create(
            user=self.user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Old name",
            masked_account="****4987",
            bank_code="MTN",
            recipient_code="RCP_saved",
            metadata_json={
                "provider": "paystack",
                "provider_id": "66",
                "provider_name": "MTN Mobile Money",
            },
        )
        paystack_request.return_value = [
            {"id": 66, "name": "MTN Mobile Money", "code": "MTN"},
        ]

        response = self.client.post(
            "/api/v1/payments/payout-recipient/",
            {
                "recipient_type": "mobile_money",
                "display_name": "New name",
                "account_number": "",
                "provider_id": "66",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        recipient.refresh_from_db()
        self.assertEqual(recipient.display_name, "New name")
        self.assertEqual(recipient.masked_account, "****4987")
        self.assertEqual(recipient.recipient_code, "RCP_saved")
        self.assertEqual(paystack_request.call_count, 1)

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_provider_change_requires_a_new_account_number(self, paystack_request):
        PayoutRecipient.objects.create(
            user=self.user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Talent",
            masked_account="****4987",
            bank_code="MTN",
            recipient_code="RCP_saved",
            metadata_json={"provider_id": "66", "provider_name": "MTN Mobile Money"},
        )
        paystack_request.return_value = [
            {"id": 67, "name": "Telecel Cash", "code": "VOD"},
        ]

        response = self.client.post(
            "/api/v1/payments/payout-recipient/",
            {
                "recipient_type": "mobile_money",
                "display_name": "Talent",
                "account_number": "",
                "provider_id": "67",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("change the payout provider", response.data["detail"])

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    def test_raw_provider_code_is_rejected(self):
        response = self.client.post(
            "/api/v1/payments/payout-recipient/",
            {
                "recipient_type": "mobile_money",
                "display_name": "Talent",
                "account_number": "0551234987",
                "provider_id": "66",
                "bank_code": "MTN",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("managed by the platform", str(response.data))


class BookingPaymentPolicyTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.client_user = user_model.objects.create_user(
            username="client",
            email="client@example.com",
            phone="233200000001",
            password="Password123",
            role="client",
        )
        self.talent_user = user_model.objects.create_user(
            username="talent",
            email="talent@example.com",
            phone="233200000002",
            password="Password123",
            role="talent",
        )

    def make_booking(self, *, event_days_from_now=10):
        return Booking.objects.create(
            client=self.client_user,
            talent=self.talent_user,
            status=Booking.Status.AWAITING_DEPOSIT,
            title="31st Night Service",
            description="Worship service",
            event_date=timezone.localdate() + timedelta(days=event_days_from_now),
            start_time=datetime.strptime("18:00", "%H:%M").time(),
            venue_address="Accra",
            city="Accra",
            region="Greater Accra",
            quoted_amount=Decimal("100.00"),
            deposit_amount=Decimal("40.00"),
            balance_amount=Decimal("60.00"),
            currency_code="GHS",
        )

    def test_deposit_is_held_and_confirms_booking_without_payout(self):
        booking = self.make_booking()

        payment = create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)

        booking.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(booking.status, Booking.Status.CONFIRMED)
        self.assertEqual(payment.fund_state, Payment.FundState.HELD)
        self.assertFalse(booking.payouts.exists())
        self.assertEqual(payment_totals(booking)["held_amount"], Decimal("40.00"))

    def test_part_payment_is_allowed_and_keeps_deposit_open(self):
        booking = self.make_booking()
        payment = create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("20.00"),
        )

        with self.captureOnCommitCallbacks(execute=True):
            refresh_booking_after_payment(booking=booking, changed_by=self.client_user, payment=payment)

        booking.refresh_from_db()
        self.assertEqual(booking.status, Booking.Status.AWAITING_DEPOSIT)
        self.assertEqual(payment_totals(booking)["deposit_paid"], Decimal("20.00"))
        self.assertEqual(payment_totals(booking)["outstanding_amount"], Decimal("80.00"))

    def test_gateway_payment_amount_cannot_exceed_milestone_outstanding(self):
        booking = self.make_booking()

        self.assertEqual(
            payment_target_for_type(
                booking=booking,
                payment_type=Payment.PaymentType.DEPOSIT,
                requested_amount=Decimal("20.00"),
            ),
            Decimal("20.00"),
        )
        with self.assertRaisesMessage(PaystackError, "Payment amount cannot exceed the outstanding amount"):
            payment_target_for_type(
                booking=booking,
                payment_type=Payment.PaymentType.DEPOSIT,
                requested_amount=Decimal("40.01"),
            )

    def test_completion_keeps_funds_held_when_transfers_are_disabled(self):
        booking = self.make_booking()
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.BALANCE,
            amount=Decimal("60.00"),
        )

        booking.transition_status(
            to_status=Booking.Status.COMPLETED,
            changed_by=self.client_user,
            reason="Organizer confirmed completion.",
        )
        payout = release_completion_payout(booking=booking)

        self.assertIsNotNone(payout)
        self.assertEqual(payout.status, Payout.Status.FAILED)
        self.assertEqual(
            payout.metadata_json["last_error"],
            "Payout transfers are not enabled for this environment.",
        )
        self.assertEqual(payout.gross_amount, Decimal("100.00"))
        self.assertEqual(payout.commission_amount, Decimal("10.00"))
        self.assertEqual(payout.net_amount, Decimal("90.00"))
        self.assertFalse(booking.payments.filter(fund_state=Payment.FundState.RELEASED).exists())
        self.assertEqual(
            booking.payments.filter(fund_state=Payment.FundState.HELD).count(),
            2,
        )

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_missing_recipient_restores_held_funds_after_completion(self, paystack_request):
        booking = self.make_booking()
        for payment_type, amount in [
            (Payment.PaymentType.DEPOSIT, Decimal("40.00")),
            (Payment.PaymentType.BALANCE, Decimal("60.00")),
        ]:
            create_successful_held_payment(
                booking=booking,
                payer=self.client_user,
                payment_type=payment_type,
                amount=amount,
                provider="paystack",
                provider_reference=f"payment-{payment_type}",
            )
        booking.transition_status(
            to_status=Booking.Status.COMPLETED,
            changed_by=self.client_user,
            reason="Organizer confirmed completion.",
        )
        payout = release_completion_payout(booking=booking)

        execute_paystack_payout(payout_id=payout.id)

        payout.refresh_from_db()
        self.assertEqual(payout.status, Payout.Status.FAILED)
        self.assertEqual(
            payout.metadata_json["last_error"],
            "Talent has not configured an active payout recipient.",
        )
        self.assertEqual(
            booking.payments.filter(fund_state=Payment.FundState.HELD).count(),
            2,
        )
        self.assertFalse(paystack_request.called)

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True, PAYSTACK_MIN_TRANSFER_AMOUNT="1.00")
    @patch("apps.payments.services._paystack_request")
    def test_payout_below_provider_minimum_stays_held(self, paystack_request):
        booking = self.make_booking()
        for payment_type, amount in [
            (Payment.PaymentType.DEPOSIT, Decimal("0.40")),
            (Payment.PaymentType.BALANCE, Decimal("0.60")),
        ]:
            payment = create_successful_held_payment(
                booking=booking,
                payer=self.client_user,
                payment_type=payment_type,
                amount=amount,
            )
            payment.fund_state = Payment.FundState.RELEASE_PENDING
            payment.save(update_fields=["fund_state", "updated_at"])
        payout = Payout.objects.create(
            booking=booking,
            payee=self.talent_user,
            gross_amount=Decimal("1.00"),
            commission_amount=Decimal("0.10"),
            net_amount=Decimal("0.90"),
            status=Payout.Status.PENDING,
            payout_method=Payout.PayoutMethod.MOBILE_MONEY,
        )
        PayoutRecipient.objects.create(
            user=self.talent_user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Talent",
            masked_account="****4987",
            bank_code="MTN",
            recipient_code="RCP_saved",
            status=PayoutRecipient.Status.ACTIVE,
            metadata_json={"provider_id": "66", "provider_name": "MTN Mobile Money"},
        )

        execute_paystack_payout(payout_id=payout.id)

        payout.refresh_from_db()
        self.assertEqual(payout.status, Payout.Status.FAILED)
        self.assertIn("provider minimum of 1.00 GHS", payout.metadata_json["last_error"])
        self.assertFalse(paystack_request.called)
        self.assertEqual(
            booking.payments.filter(fund_state=Payment.FundState.HELD).count(),
            2,
        )

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.tasks.execute_payout_task.delay")
    def test_configuring_a_recipient_retries_a_missing_recipient_payout(self, enqueue_payout):
        booking = self.make_booking()
        payout = Payout.objects.create(
            booking=booking,
            payee=self.talent_user,
            gross_amount=Decimal("100.00"),
            commission_amount=Decimal("10.00"),
            net_amount=Decimal("90.00"),
            status=Payout.Status.FAILED,
            payout_method=Payout.PayoutMethod.MOBILE_MONEY,
            metadata_json={"last_error": "Talent has not configured an active payout recipient."},
        )

        with self.captureOnCommitCallbacks(execute=True):
            retry_recipient_pending_payouts(user=self.talent_user)

        payout.refresh_from_db()
        self.assertEqual(payout.status, Payout.Status.PENDING)
        enqueue_payout.assert_called_once_with(str(payout.id))

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.tasks.execute_payout_task.delay")
    def test_enabling_transfers_retries_a_configuration_blocked_payout(self, enqueue_payout):
        booking = self.make_booking()
        payout = Payout.objects.create(
            booking=booking,
            payee=self.talent_user,
            gross_amount=Decimal("100.00"),
            commission_amount=Decimal("10.00"),
            net_amount=Decimal("90.00"),
            status=Payout.Status.FAILED,
            payout_method=Payout.PayoutMethod.MOBILE_MONEY,
            metadata_json={"last_error": "Payout transfers are not enabled for this environment."},
        )

        with self.captureOnCommitCallbacks(execute=True):
            retry_recipient_pending_payouts(user=self.talent_user)

        payout.refresh_from_db()
        self.assertEqual(payout.status, Payout.Status.PENDING)
        enqueue_payout.assert_called_once_with(str(payout.id))

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.tasks.execute_payout_task.delay")
    def test_reconciler_enqueues_pending_payout_with_active_recipient(self, enqueue_payout):
        booking = self.make_booking()
        payout = Payout.objects.create(
            booking=booking,
            payee=self.talent_user,
            gross_amount=Decimal("100.00"),
            commission_amount=Decimal("10.00"),
            net_amount=Decimal("90.00"),
            status=Payout.Status.PENDING,
            payout_method=Payout.PayoutMethod.MOBILE_MONEY,
        )
        PayoutRecipient.objects.create(
            user=self.talent_user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Talent",
            masked_account="****4987",
            bank_code="MTN",
            recipient_code="RCP_saved",
            status=PayoutRecipient.Status.ACTIVE,
            metadata_json={"provider_id": "66", "provider_name": "MTN Mobile Money"},
        )

        from apps.payments.tasks import reconcile_pending_payouts_task

        self.assertEqual(reconcile_pending_payouts_task(), 1)
        enqueue_payout.assert_called_once_with(str(payout.id))

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.tasks.execute_payout_task.delay")
    def test_reconciler_does_not_retry_payout_with_existing_transfer_reference(self, enqueue_payout):
        booking = self.make_booking()
        Payout.objects.create(
            booking=booking,
            payee=self.talent_user,
            gross_amount=Decimal("100.00"),
            commission_amount=Decimal("10.00"),
            net_amount=Decimal("90.00"),
            status=Payout.Status.PENDING,
            payout_method=Payout.PayoutMethod.MOBILE_MONEY,
            provider_reference="ma_payout_existing",
            metadata_json={"last_error": "Paystack rejected the recipient."},
        )
        PayoutRecipient.objects.create(
            user=self.talent_user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Talent",
            masked_account="****4987",
            bank_code="MTN",
            recipient_code="RCP_saved",
            status=PayoutRecipient.Status.ACTIVE,
            metadata_json={"provider_id": "66", "provider_name": "MTN Mobile Money"},
        )

        from apps.payments.tasks import reconcile_pending_payouts_task

        self.assertEqual(reconcile_pending_payouts_task(), 0)
        enqueue_payout.assert_not_called()

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.tasks.execute_payout_task.delay")
    def test_reconciler_repairs_failed_payout_funds_without_retrying_known_transfer(self, enqueue_payout):
        booking = self.make_booking()
        payment = create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.FULL,
            amount=Decimal("100.00"),
        )
        payment.fund_state = Payment.FundState.RELEASE_PENDING
        payment.save(update_fields=["fund_state", "updated_at"])
        Payout.objects.create(
            booking=booking,
            payee=self.talent_user,
            gross_amount=Decimal("100.00"),
            commission_amount=Decimal("10.00"),
            net_amount=Decimal("90.00"),
            status=Payout.Status.FAILED,
            payout_method=Payout.PayoutMethod.MOBILE_MONEY,
            provider_reference="ma_payout_known_failure",
            metadata_json={"last_error": "Provider rejected transfer."},
        )

        from apps.payments.tasks import reconcile_pending_payouts_task

        self.assertEqual(reconcile_pending_payouts_task(), 0)
        payment.refresh_from_db()
        self.assertEqual(payment.fund_state, Payment.FundState.HELD)
        enqueue_payout.assert_not_called()

    def test_completion_is_not_available_before_event_end(self):
        booking = self.make_booking()
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.BALANCE,
            amount=Decimal("60.00"),
        )

        serializer = BookingActionSerializer(
            data={"action": "complete"},
            context={"request": SimpleNamespace(user=self.client_user), "booking": booking},
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("scheduled event has ended", str(serializer.errors))

        booking.event_date = timezone.localdate() - timedelta(days=1)
        booking.save(update_fields=["event_date", "updated_at"])
        serializer = BookingActionSerializer(
            data={"action": "complete"},
            context={"request": SimpleNamespace(user=self.client_user), "booking": booking},
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)

    def test_in_progress_booking_can_be_completed_after_event_end(self):
        booking = self.make_booking()
        booking.status = Booking.Status.IN_PROGRESS
        booking.event_date = timezone.localdate() - timedelta(days=1)
        booking.save(update_fields=["status", "event_date", "updated_at"])
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.BALANCE,
            amount=Decimal("60.00"),
        )

        serializer = BookingActionSerializer(
            data={"action": "complete"},
            context={"request": SimpleNamespace(user=self.client_user), "booking": booking},
        )

        self.assertTrue(serializer.is_valid(), serializer.errors)

    def test_late_client_cancellation_compensates_talent_from_deposit(self):
        booking = self.make_booking(event_days_from_now=1)
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)
        booking.transition_status(
            to_status=Booking.Status.CANCELLED,
            changed_by=self.client_user,
            reason="Organizer cancelled late.",
        )

        apply_cancellation_policy(
            booking=booking,
            cancelled_by=self.client_user,
            reason="Organizer cancelled late.",
        )

        booking.refresh_from_db()
        payout = booking.payouts.get()
        self.assertEqual(booking.cancellation_policy, Booking.CancellationPolicy.CLIENT_LATE_CANCELLATION)
        self.assertEqual(booking.talent_compensation_amount, Decimal("40.00"))
        self.assertEqual(booking.refund_due_amount, Decimal("0.00"))
        self.assertEqual(payout.trigger_reason, Payout.TriggerReason.LATE_CANCELLATION_COMPENSATION)
        self.assertEqual(payout.net_amount, Decimal("36.00"))
        self.assertFalse(booking.refunds.exists())

    def test_early_client_cancellation_refunds_held_deposit(self):
        booking = self.make_booking(event_days_from_now=10)
        create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)
        booking.transition_status(
            to_status=Booking.Status.CANCELLED,
            changed_by=self.client_user,
            reason="Organizer cancelled early.",
        )

        apply_cancellation_policy(
            booking=booking,
            cancelled_by=self.client_user,
            reason="Organizer cancelled early.",
        )

        booking.refresh_from_db()
        refund = booking.refunds.get()
        self.assertEqual(booking.cancellation_policy, Booking.CancellationPolicy.CLIENT_FREE_CANCELLATION)
        self.assertEqual(booking.refund_due_amount, Decimal("40.00"))
        self.assertEqual(booking.talent_compensation_amount, Decimal("0.00"))
        self.assertEqual(refund.status, Refund.Status.PENDING)
        self.assertFalse(booking.payouts.exists())

    def test_late_client_cancellation_splits_balance_refund_and_deposit_compensation(self):
        booking = self.make_booking(event_days_from_now=1)
        deposit = create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)
        balance = create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.BALANCE,
            amount=Decimal("60.00"),
        )

        booking.transition_status(
            to_status=Booking.Status.CANCELLED,
            changed_by=self.client_user,
            reason="Organizer cancelled late.",
        )
        apply_cancellation_policy(
            booking=booking,
            cancelled_by=self.client_user,
            reason="Organizer cancelled late.",
        )

        deposit.refresh_from_db()
        balance.refresh_from_db()
        self.assertEqual(deposit.fund_state, Payment.FundState.RELEASE_PENDING)
        self.assertEqual(balance.fund_state, Payment.FundState.REFUND_PENDING)
        self.assertFalse(booking.payment_policy_json.get("settlement_requires_manual_allocation"))

    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example", PAYSTACK_PAYMENT_CHANNELS=["card", "mobile_money"])
    @patch("apps.payments.services._paystack_request")
    def test_paystack_initialization_uses_exact_deposit_and_stores_checkout(self, paystack_request):
        booking = self.make_booking()
        paystack_request.return_value = {
            "authorization_url": "https://checkout.paystack.com/example",
            "access_code": "example-code",
            "reference": "paystack-reference",
        }

        payment, checkout = initialize_paystack_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
        )

        self.assertEqual(payment.amount, Decimal("40.00"))
        self.assertEqual(payment.status, Payment.Status.PROCESSING)
        self.assertEqual(payment.provider_reference, "paystack-reference")
        self.assertEqual(checkout["access_code"], "example-code")
        payload = paystack_request.call_args.args[2]
        self.assertEqual(payload["amount"], 4000)
        self.assertEqual(payload["currency"], "GHS")

    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example")
    @patch("apps.payments.services._paystack_request")
    def test_mobile_money_charge_uses_server_amount_and_provider(self, paystack_request):
        booking = self.make_booking()
        paystack_request.return_value = {
            "reference": "mobile-money-reference",
            "status": "pay_offline",
            "display_text": "Please complete authorization process on your mobile phone",
        }

        payment, charge = initialize_paystack_mobile_money_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            provider="mtn",
            phone="+233 55 123 4567",
        )

        payload = paystack_request.call_args.args[2]
        self.assertEqual(payload["amount"], 4000)
        self.assertEqual(payload["mobile_money"], {"phone": "0551234567", "provider": "mtn"})
        self.assertEqual(payment.status, Payment.Status.PROCESSING)
        self.assertEqual(charge["status"], "pay_offline")

    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example")
    @patch("apps.payments.services._paystack_request")
    def test_mobile_money_status_success_holds_funds(self, paystack_request):
        booking = self.make_booking()
        paystack_request.return_value = {
            "reference": "mobile-money-reference",
            "status": "pay_offline",
            "display_text": "Approve on your phone",
        }
        payment, _ = initialize_paystack_mobile_money_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            provider="mtn",
            phone="0551234567",
        )
        paystack_request.return_value = {
            "reference": payment.provider_reference,
            "amount": 4000,
            "currency": "GHS",
            "status": "success",
            "gateway_response": "Approved",
            "fees": 100,
        }

        updated, charge = check_paystack_mobile_money_payment(payment=payment)

        booking.refresh_from_db()
        self.assertEqual(updated.status, Payment.Status.SUCCESSFUL)
        self.assertEqual(updated.fund_state, Payment.FundState.HELD)
        self.assertEqual(charge["status"], "success")
        self.assertEqual(booking.status, Booking.Status.CONFIRMED)

    @override_settings(PAYSTACK_SECRET_KEY="sk_test_example")
    @patch("apps.payments.services._paystack_request")
    def test_paystack_verification_holds_funds_and_confirms_booking(self, paystack_request):
        booking = self.make_booking()
        paystack_request.return_value = {
            "authorization_url": "https://checkout.paystack.com/example",
            "access_code": "example-code",
            "reference": "paystack-reference",
        }
        payment, _ = initialize_paystack_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
        )
        paystack_request.return_value = {
            "reference": payment.provider_reference,
            "amount": 4000,
            "currency": "GHS",
            "status": "success",
            "gateway_response": "Approved",
            "fees": 100,
        }

        verified = verify_paystack_payment(payment=payment)

        booking.refresh_from_db()
        verified.refresh_from_db()
        self.assertEqual(verified.status, Payment.Status.SUCCESSFUL)
        self.assertEqual(verified.fund_state, Payment.FundState.HELD)
        self.assertEqual(verified.provider_fee_amount, Decimal("1.00"))
        self.assertEqual(booking.status, Booking.Status.CONFIRMED)

    @override_settings(PAYSTACK_TRANSFERS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_payout_uses_stable_reference_and_releases_on_transfer_webhook(self, paystack_request):
        booking = self.make_booking()
        for payment_type, amount in [
            (Payment.PaymentType.DEPOSIT, Decimal("40.00")),
            (Payment.PaymentType.BALANCE, Decimal("60.00")),
        ]:
            create_successful_held_payment(
                booking=booking,
                payer=self.client_user,
                payment_type=payment_type,
                amount=amount,
                provider="paystack",
                provider_reference=f"payment-{payment_type}",
            )
        booking.transition_status(
            to_status=Booking.Status.COMPLETED,
            changed_by=self.client_user,
            reason="Organizer confirmed completion.",
        )
        payout = release_completion_payout(booking=booking)
        PayoutRecipient.objects.create(
            user=self.talent_user,
            recipient_type=PayoutRecipient.RecipientType.MOBILE_MONEY,
            display_name="Talent",
            masked_account="****0002",
            recipient_code="RCP_test",
        )
        paystack_request.return_value = {"status": "success", "transfer_code": "TRF_test"}

        execute_paystack_payout(payout_id=payout.id)

        payout.refresh_from_db()
        self.assertEqual(payout.status, Payout.Status.PROCESSING)
        self.assertEqual(payout.provider_reference, payout.idempotency_key)
        process_paystack_transfer_webhook(
            event="transfer.success",
            data={"reference": payout.provider_reference, "status": "success"},
        )

        payout.refresh_from_db()
        self.assertEqual(payout.status, Payout.Status.PAID)
        self.assertTrue(booking.payments.filter(fund_state=Payment.FundState.RELEASED).exists())

    @override_settings(PAYSTACK_REFUNDS_ENABLED=True)
    @patch("apps.payments.services._paystack_request")
    def test_refund_tracks_provider_processing_and_completion(self, paystack_request):
        booking = self.make_booking(event_days_from_now=10)
        payment = create_successful_held_payment(
            booking=booking,
            payer=self.client_user,
            payment_type=Payment.PaymentType.DEPOSIT,
            amount=Decimal("40.00"),
            provider="paystack",
            provider_reference="payment-refund",
        )
        refresh_booking_after_payment(booking=booking, changed_by=self.client_user)
        booking.transition_status(
            to_status=Booking.Status.CANCELLED,
            changed_by=self.client_user,
            reason="Organizer cancelled early.",
        )
        apply_cancellation_policy(booking=booking, cancelled_by=self.client_user, reason="Organizer cancelled early.")
        refund = booking.refunds.get()
        paystack_request.return_value = {"status": "pending", "id": "REF_test"}

        execute_paystack_refund(refund_id=refund.id)

        process_paystack_refund_webhook(
            event="refund.processed",
            data={"id": "REF_test", "transaction": {"id": "provider-transaction"}},
        )

        refund.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(refund.status, Refund.Status.PAID)
        self.assertEqual(payment.fund_state, Payment.FundState.REFUNDED)

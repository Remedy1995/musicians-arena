from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from django.conf import settings
from django.db.models import Sum
import json

from apps.bookings.models import Booking
from apps.payments.models import Payment, Payout, PayoutRecipient, Refund
from apps.payments.serializers import (
    BookingPaymentSummarySerializer,
    PaymentSerializer,
    PayoutRecipientCreateSerializer,
    PayoutProviderSerializer,
    PayoutRecipientSerializer,
    PayoutSerializer,
    RecordPaymentSerializer,
    PaystackCheckoutSerializer,
    PaystackInitializeSerializer,
    PaystackMobileMoneyChargeSerializer,
    PaystackMobileMoneyResponseSerializer,
    PaystackMobileMoneyStatusSerializer,
    PaystackVerifySerializer,
    serialize_booking_payment_summary,
)
from apps.payments.services import (
    PaystackError,
    initialize_paystack_payment,
    initialize_paystack_mobile_money_payment,
    check_paystack_mobile_money_payment,
    list_paystack_payout_providers,
    process_paystack_webhook,
    retry_recipient_pending_payouts,
    verify_paystack_payment,
    verify_paystack_signature,
)


def _get_booking_for_user(user, booking_id):
    booking = generics.get_object_or_404(
        Booking.objects.select_related("client", "talent"),
        id=booking_id,
    )
    if user.id not in {booking.client_id, booking.talent_id}:
        raise PermissionDenied("You do not have access to this booking.")
    return booking


@extend_schema_view(
    get=extend_schema(tags=["Payments"], summary="List payments for the current user"),
)
class PaymentListView(generics.ListAPIView):
    serializer_class = PaymentSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = Payment.objects.none()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Payment.objects.none()
        return Payment.objects.filter(payer=self.request.user).select_related("booking").order_by("-created_at")


@extend_schema_view(
    get=extend_schema(tags=["Payments"], summary="List payouts for the current user"),
)
class PayoutListView(generics.ListAPIView):
    serializer_class = PayoutSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = Payout.objects.none()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Payout.objects.none()
        return Payout.objects.filter(payee=self.request.user).select_related("booking").order_by("-created_at")


@extend_schema(tags=["Payments"], summary="Manage the current user's payout recipient")
class PayoutRecipientView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        recipient = PayoutRecipient.objects.filter(user=request.user).first()
        if not recipient:
            return Response(None, status=status.HTTP_200_OK)
        return Response(PayoutRecipientSerializer(recipient).data, status=status.HTTP_200_OK)

    def post(self, request):
        if not request.user.has_capability("talent"):
            raise PermissionDenied("Talent capability is required to configure a payout recipient.")
        serializer = PayoutRecipientCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        try:
            recipient = serializer.save()
        except PaystackError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        retry_recipient_pending_payouts(user=request.user)
        return Response(PayoutRecipientSerializer(recipient).data, status=status.HTTP_200_OK)


@extend_schema(tags=["Payments"], summary="List backend-managed Ghana payout providers")
class PayoutProviderListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        recipient_type = request.query_params.get("recipient_type", "")
        if recipient_type not in {
            PayoutRecipient.RecipientType.MOBILE_MONEY,
            PayoutRecipient.RecipientType.GHIPSS,
        }:
            return Response(
                {"detail": "Choose mobile_money or ghipss as the payout recipient type."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not settings.PAYSTACK_TRANSFERS_ENABLED:
            return Response(
                {"detail": "Payout providers are not enabled for this environment."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            providers = list_paystack_payout_providers(recipient_type)
        except PaystackError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        return Response(PayoutProviderSerializer(providers, many=True).data, status=status.HTTP_200_OK)


@extend_schema(tags=["Payments"], summary="Get the current user's wallet summary")
class WalletSummaryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        successful_payments = Payment.objects.filter(
            payer=user,
            status=Payment.Status.SUCCESSFUL,
        ).exclude(payment_type=Payment.PaymentType.REFUND)
        payouts = Payout.objects.filter(payee=user)
        refunds = Refund.objects.filter(recipient=user)

        def total(queryset, **filters):
            return queryset.filter(**filters).aggregate(total=Sum("amount" if queryset.model is Refund else "net_amount"))[
                "total"
            ] or 0

        paid_payouts = total(payouts, status=Payout.Status.PAID)
        pending_payouts = total(payouts, status__in=[Payout.Status.PENDING, Payout.Status.PROCESSING])
        paid_refunds = total(refunds, status=Refund.Status.PAID)
        pending_refunds = total(refunds, status__in=[Refund.Status.PENDING, Refund.Status.PROCESSING])
        held_amount = successful_payments.filter(
            fund_state__in=[
                Payment.FundState.HELD,
                Payment.FundState.RELEASE_PENDING,
                Payment.FundState.REFUND_PENDING,
                Payment.FundState.DISPUTED,
            ]
        ).aggregate(total=Sum("amount"))["total"] or 0
        disbursed_amount = successful_payments.aggregate(total=Sum("amount"))["total"] or 0

        transactions = []
        for payment in successful_payments.order_by("-created_at")[:10]:
            transactions.append(
                {
                    "id": str(payment.id),
                    "kind": "payment",
                    "direction": "out",
                    "label": payment.get_payment_type_display(),
                    "amount": str(payment.amount),
                    "currency_code": payment.currency_code,
                    "status": payment.fund_state,
                    "created_at": payment.created_at,
                }
            )
        for payout in payouts.order_by("-created_at")[:10]:
            transactions.append(
                {
                    "id": str(payout.id),
                    "kind": "payout",
                    "direction": "in",
                    "label": "Talent payout",
                    "amount": str(payout.net_amount),
                    "currency_code": "GHS",
                    "status": payout.status,
                    "created_at": payout.created_at,
                }
            )
        for refund in refunds.order_by("-created_at")[:10]:
            transactions.append(
                {
                    "id": str(refund.id),
                    "kind": "refund",
                    "direction": "in",
                    "label": "Booking refund",
                    "amount": str(refund.amount),
                    "currency_code": refund.currency_code,
                    "status": refund.status,
                    "created_at": refund.created_at,
                }
            )
        transactions.sort(key=lambda item: item["created_at"], reverse=True)

        return Response(
            {
                "currency_code": "GHS",
                "balance_available": str(paid_payouts + paid_refunds),
                "balance_pending": str(pending_payouts + pending_refunds),
                "funds_received": str(paid_payouts + paid_refunds),
                "funds_disbursed": str(disbursed_amount),
                "funds_held": str(held_amount),
                "refunds_received": str(paid_refunds),
                "transactions": transactions[:20],
                "settlement_note": "Booking payouts are released after completion confirmation and provider settlement. No manual cash-out is required for booking payouts.",
            },
            status=status.HTTP_200_OK,
        )

@extend_schema(tags=["Payments"], summary="Get booking payment summary", responses=BookingPaymentSummarySerializer)
class BookingPaymentSummaryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, booking_id):
        booking = _get_booking_for_user(request.user, booking_id)
        serializer = serialize_booking_payment_summary(booking, user=request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)


@extend_schema(tags=["Payments"], summary="Record a booking payment", request=RecordPaymentSerializer, responses=PaymentSerializer)
class BookingPaymentCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, booking_id):
        if not settings.PAYMENT_ALLOW_MANUAL_RECORDING or request.user.role != "admin":
            return Response(
                {"detail": "Manual payment recording is disabled. Complete payment through secure checkout."},
                status=status.HTTP_404_NOT_FOUND,
            )
        booking = _get_booking_for_user(request.user, booking_id)
        if request.user.id != booking.client_id:
            raise PermissionDenied("Only the booking client can record payments.")
        serializer = RecordPaymentSerializer(data=request.data, context={"request": request, "booking": booking})
        serializer.is_valid(raise_exception=True)
        payment = serializer.save()
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)


@extend_schema(
    tags=["Payments"],
    summary="Initialize a Paystack checkout for a booking payment",
    request=PaystackInitializeSerializer,
    responses=PaystackCheckoutSerializer,
)
class PaystackInitializeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, booking_id):
        booking = _get_booking_for_user(request.user, booking_id)
        if request.user.id != booking.client_id:
            raise PermissionDenied("Only the booking organizer can pay for this booking.")
        serializer = PaystackInitializeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment, checkout = initialize_paystack_payment(
                booking=booking,
                payer=request.user,
                payment_type=serializer.validated_data["payment_type"],
                amount=serializer.validated_data.get("amount"),
            )
        except PaystackError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        payload = {
            "payment_id": payment.id,
            "payment_type": payment.payment_type,
            "amount": payment.amount,
            "currency_code": payment.currency_code,
            "provider_reference": payment.provider_reference,
            "authorization_url": checkout.get("authorization_url", ""),
            "access_code": checkout.get("access_code", ""),
        }
        return Response(PaystackCheckoutSerializer(payload).data, status=status.HTTP_200_OK)


@extend_schema(
    tags=["Payments"],
    summary="Start an in-app Ghana mobile-money payment",
    request=PaystackMobileMoneyChargeSerializer,
    responses=PaystackMobileMoneyResponseSerializer,
)
class PaystackMobileMoneyChargeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, booking_id):
        booking = _get_booking_for_user(request.user, booking_id)
        if request.user.id != booking.client_id:
            raise PermissionDenied("Only the booking organizer can pay for this booking.")
        serializer = PaystackMobileMoneyChargeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment, charge = initialize_paystack_mobile_money_payment(
                booking=booking,
                payer=request.user,
                payment_type=serializer.validated_data["payment_type"],
                provider=serializer.validated_data["provider"],
                phone=serializer.validated_data["phone"],
                amount=serializer.validated_data.get("amount"),
            )
        except PaystackError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        return Response(
            PaystackMobileMoneyResponseSerializer(
                {
                    "payment_id": payment.id,
                    "payment_type": payment.payment_type,
                    "amount": payment.amount,
                    "currency_code": payment.currency_code,
                    "provider_reference": payment.provider_reference,
                    "provider": serializer.validated_data["provider"],
                    "status": charge.get("status") or payment.status,
                    "display_text": charge.get("display_text") or "",
                }
            ).data,
            status=status.HTTP_200_OK,
        )


@extend_schema(
    tags=["Payments"],
    summary="Check an in-app mobile-money payment",
    request=PaystackMobileMoneyStatusSerializer,
    responses=PaystackMobileMoneyResponseSerializer,
)
class PaystackMobileMoneyStatusView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, booking_id):
        booking = _get_booking_for_user(request.user, booking_id)
        serializer = PaystackMobileMoneyStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = Payment.objects.filter(
            booking=booking,
            provider="paystack",
            provider_reference=serializer.validated_data["reference"],
        ).first()
        if not payment:
            return Response({"detail": "Payment reference was not found for this booking."}, status=status.HTTP_404_NOT_FOUND)
        if request.user.id != payment.payer_id:
            raise PermissionDenied("Only the payment organizer can check this payment.")
        try:
            payment, charge = check_paystack_mobile_money_payment(payment=payment)
        except PaystackError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            PaystackMobileMoneyResponseSerializer(
                {
                    "payment_id": payment.id,
                    "payment_type": payment.payment_type,
                    "amount": payment.amount,
                    "currency_code": payment.currency_code,
                    "provider_reference": payment.provider_reference,
                    "provider": payment.metadata_json.get("paystack", {}).get("provider", ""),
                    "status": charge.get("status") or payment.status,
                    "display_text": charge.get("display_text") or "",
                }
            ).data,
            status=status.HTTP_200_OK,
        )


@extend_schema(
    tags=["Payments"],
    summary="Verify a Paystack checkout and place funds on hold",
    request=PaystackVerifySerializer,
    responses=PaymentSerializer,
)
class PaystackVerifyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, booking_id):
        booking = _get_booking_for_user(request.user, booking_id)
        serializer = PaystackVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = Payment.objects.filter(
            booking=booking,
            provider="paystack",
            provider_reference=serializer.validated_data["reference"],
        ).first()
        if not payment:
            return Response({"detail": "Payment reference was not found for this booking."}, status=status.HTTP_404_NOT_FOUND)
        if request.user.id != payment.payer_id:
            raise PermissionDenied("Only the payment organizer can verify this checkout.")
        try:
            payment = verify_paystack_payment(payment=payment)
        except PaystackError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentSerializer(payment).data, status=status.HTTP_200_OK)


@method_decorator(csrf_exempt, name="dispatch")
@extend_schema(exclude=True)
class PaystackWebhookView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        if not verify_paystack_signature(raw_body=request.body, signature=request.headers.get("x-paystack-signature", "")):
            return Response({"detail": "Invalid webhook signature."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            payload = json.loads(request.body.decode("utf-8"))
            process_paystack_webhook(payload=payload)
        except (json.JSONDecodeError, PaystackError):
            # Acknowledge only validly signed payloads; Paystack will retry if processing fails.
            return Response({"detail": "Webhook could not be processed."}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"status": True}, status=status.HTTP_200_OK)

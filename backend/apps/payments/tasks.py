from celery import shared_task
from django.conf import settings

from apps.payments.models import Payment, Payout
from apps.payments.services import RETRYABLE_PAYOUT_ERRORS, execute_paystack_payout, execute_paystack_refund


@shared_task(bind=True, max_retries=5)
def execute_payout_task(self, payout_id):
    try:
        payout = execute_paystack_payout(payout_id=payout_id)
    except Exception as exc:
        try:
            payout = Payout.objects.get(id=payout_id)
        except Payout.DoesNotExist:
            raise self.retry(exc=exc, countdown=min(300, 30 * (self.request.retries + 1)))

        reference = payout.provider_reference or payout.idempotency_key or f"ma_payout_{payout.id.hex}"
        payout.idempotency_key = reference
        payout.provider_reference = reference
        payout.status = Payout.Status.FAILED if self.request.retries >= self.max_retries else Payout.Status.PENDING
        payout.metadata_json = {
            **(payout.metadata_json or {}),
            "last_error": str(exc),
        }
        payout.save(update_fields=["idempotency_key", "provider_reference", "status", "metadata_json", "updated_at"])
        if payout.status == Payout.Status.FAILED:
            Payment.objects.filter(
                booking_id=payout.booking_id,
                fund_state=Payment.FundState.RELEASE_PENDING,
            ).update(fund_state=Payment.FundState.HELD)
            from apps.notifications.services import notify_payout_event

            notify_payout_event(payout=payout, event="failed")
            return str(payout.id)
        raise self.retry(exc=exc, countdown=min(300, 30 * (self.request.retries + 1)))
    return str(payout.id)


@shared_task
def reconcile_pending_payouts_task():
    """Recover payout dispatches missed while the API or worker was unavailable."""
    # Older failed attempts may have left funds in the intermediate state. Repair
    # that state on every pass before considering any new transfer dispatches.
    Payment.objects.filter(
        booking_id__in=Payout.objects.filter(status=Payout.Status.FAILED).values("booking_id"),
        fund_state=Payment.FundState.RELEASE_PENDING,
    ).update(fund_state=Payment.FundState.HELD)
    if not settings.PAYSTACK_TRANSFERS_ENABLED:
        return 0

    payout_ids = Payout.objects.filter(
        status__in=[Payout.Status.PENDING, Payout.Status.FAILED],
        provider_reference="",
        payee__payout_recipient__status="active",
    ).order_by("created_at").values_list("id", flat=True)

    enqueued = 0
    for payout_id in payout_ids:
        payout = Payout.objects.get(id=payout_id)
        last_error = (payout.metadata_json or {}).get("last_error")
        if payout.status == Payout.Status.FAILED and last_error not in RETRYABLE_PAYOUT_ERRORS:
            continue
        if payout.status == Payout.Status.FAILED:
            payout.status = Payout.Status.PENDING
            payout.metadata_json = {
                key: value for key, value in (payout.metadata_json or {}).items() if key != "last_error"
            }
            payout.save(update_fields=["status", "metadata_json", "updated_at"])
        execute_payout_task.delay(str(payout.id))
        enqueued += 1
    return enqueued


@shared_task(bind=True, max_retries=5)
def execute_refund_task(self, refund_id):
    try:
        refund = execute_paystack_refund(refund_id=refund_id)
    except Exception as exc:
        raise self.retry(exc=exc, countdown=min(300, 30 * (self.request.retries + 1)))
    return str(refund.id)

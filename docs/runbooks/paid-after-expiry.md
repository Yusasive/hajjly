# Runbook: Payment After Hold Expiry & Missed Webhooks

**Alarms:** `PAID_AFTER_EXPIRY_NO_SEAT`, `WEBHOOK_FAILURE`, `WEBHOOK_MISSED`

## 1. `PAID_AFTER_EXPIRY_NO_SEAT` (Critical)
**What happened:** A traveller completed a Paystack payment after their hold expired AND the cohort had already filled up (`seatsTaken == capacity`), so Hajjly could not reclaim a seat.

**Automatic behaviour:** The API automatically created a `100%` refund record (`PAYMENT_ISSUE` cause) and logged `PAID_AFTER_EXPIRY_NO_SEAT`.

**Action required (within 2 business hours):**
1. Open `/staff/refunds` and locate the `REQUESTED` refund linked to the booking reference from the alert log.
2. Verify the Paystack transaction in the Paystack Dashboard matches the exact amount and currency.
3. Have two admins approve the refund (four-eyes rule) so Paystack returns 100% to the traveller.
4. Message the traveller in `/staff/support` (or confirm the automated refund notification was delivered) explaining the seat had filled and offering transfer to an upcoming cohort if they wish.

## 2. `WEBHOOK_FAILURE` / `WEBHOOK_MISSED` (>3 in 24h)
**What happened:** Paystack webhooks are failing signature verification, blocked by WAF, or failing to reach `/api/v1/webhooks/paystack`. The 15-minute stale-payment check is catching payments instead.

**Triage:**
1. Check AWS WAF sampled requests on the `paystack-webhook-ip-allowlist` rule. Confirm Paystack has not added a new webhook source IP; if they have, update `paystack_webhook_cidrs` in Terraform and apply.
2. Check `/hajjly/production/api` and `/hajjly/production/worker` logs for `WEBHOOK_FAILURE` or signature mismatch (`PAYSTACK_SECRET_KEY` rotation mismatch).
3. Verify the webhook URL in Paystack Dashboard is `https://api.hajjly.com/api/v1/webhooks/paystack`.

# Runbook: Failed Refunds & Overdue Reconciliation

**Alarms:** `REFUND_FAILED`, `RECONCILIATION_OVERDUE`

## 1. `REFUND_FAILED` (Critical)
**What happened:** A refund failed after 5 automatic retry attempts at Paystack, or Paystack sent a `refund.failed` webhook.

**Triage & Resolution:**
1. Open `/staff/refunds` and filter by **Failed**.
2. Inspect the `error` / provider reason on the refund card and check the corresponding transaction in Paystack Dashboard.
3. Common causes:
   - **Insufficient Paystack balance (split already settled to operator):** Trigger the operator refund-recovery clause per the signed operator agreement; once funds are returned or topped up in Paystack, retry the refund from `/staff/refunds` (requires fresh four-eyes approval).
   - **Temporary Paystack API outage:** Wait for Paystack status page green, then re-approve/retry the refund.
   - **Customer bank/card rejected refund:** Contact the traveller via `/staff/support` to arrange verified manual settlement, document the transfer reference, and resolve in reconciliation.

## 2. `RECONCILIATION_OVERDUE` (>48h unresolved)
**What happened:** One or more `ReconciliationItem` rows (`MISSING_IN_HAJJLY`, `MISSING_AT_PROVIDER`, or `AMOUNT_MISMATCH`) remain unresolved more than 48 hours after the nightly run.

**Triage & Resolution:**
1. Open `/staff/reconciliation` and review every unresolved item.
2. Cross-check `providerReference` against Paystack Dashboard Transactions, Refunds, and Settlements.
3. For `MISSING_IN_HAJJLY`: verify whether a payment was made outside Hajjly's checkout or via a duplicate charge; initiate refund if unauthorized/duplicate.
4. For `AMOUNT_MISMATCH`: check whether Paystack fee bearer (`PAYSTACK_FEE_BEARER`) or partial refund caused the delta.
5. Record a clear written resolution note in `/staff/reconciliation` to close the item (audit-logged).

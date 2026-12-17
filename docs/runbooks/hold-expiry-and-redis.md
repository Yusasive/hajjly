# Runbook: Hold Expiry Backlog, Outbox Lag & Redis Outage

**Alarms:** `HOLD_SWEEPER_BACKLOG`, `OUTBOX_LAG`, `QUEUE_BACKLOG`

## 1. Symptoms & Impact
- `HOLD_SWEEPER_BACKLOG`: The 5-minute Postgres sweeper expired > 10 overdue holds in one run. Delayed BullMQ hold-expiry jobs are not firing on time (usually worker crash or Redis connectivity issue).
- `OUTBOX_LAG`: Oldest unpublished `OutboxEvent` is > 2 minutes old. Downstream receipts, notifications, and document scans are delayed.
- `QUEUE_BACKLOG`: One or more BullMQ queues exceed 50 waiting/active jobs.

## 2. Triage Steps
1. **Check ECS `worker` service health:**
   ```bash
   aws ecs describe-services --cluster hajjly-production --services worker
   ```
   Confirm `runningCount >= 1` and inspect recent stopped tasks for OOM (`ExitCode 137`) or ClamAV sidecar health failures.
2. **Inspect CloudWatch Logs (`/hajjly/production/worker`):**
   Filter for `level >= 50` or `ECONNREFUSED` / `READONLY` / `ETIMEDOUT`.
3. **Check ElastiCache Redis metrics:**
   Verify CPU, `DatabaseMemoryUsagePercentage`, `Evictions`, and `CurrConnections`.
4. **Verify Postgres holds are still expiring:**
   Remember: `HoldSweeper` uses Postgres only, so seats are still safely released every 5 minutes even during a complete Redis outage.

## 3. Remediation
- **Worker crashed / stuck:** Force a fresh deployment:
  ```bash
  aws ecs update-service --cluster hajjly-production --service worker --force-new-deployment
  ```
- **Queue backlog spike (e.g. cohort cancellation notifications):** Scale worker tasks temporarily (`--desired-count 2`) until `QUEUE_BACKLOG` clears, then scale back to 1.
- **Outbox poison-pill row:** Inspect the oldest unpublished `OutboxEvent` (`attempts`, `lastError`). Fix the underlying provider/config issue; the relay retries automatically with backoff.

## 4. Verification
- Confirm `OUTBOX_LAG` and `QUEUE_BACKLOG` alarms return to `OK`.
- Confirm zero `HELD` bookings remain past `holdExpiresAt + 5 minutes`.

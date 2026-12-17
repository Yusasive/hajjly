# Hajjly Operational Runbooks

Production incident response procedures for every CloudWatch alarm defined in [monitoring.tf](../../infra/terraform/modules/platform/monitoring.tf) (TRD Section 15).

## Alert-to-Runbook Index

| CloudWatch Alarm | Severity | Runbook |
|---|---|---|
| `HOLD_SWEEPER_BACKLOG` (>10 overdue holds/run) | High | [hold-expiry-and-redis.md](hold-expiry-and-redis.md) |
| `OUTBOX_LAG` (unpublished > 2 min) | High | [hold-expiry-and-redis.md](hold-expiry-and-redis.md) |
| `QUEUE_BACKLOG` (>50 waiting jobs) | High | [hold-expiry-and-redis.md](hold-expiry-and-redis.md) |
| `PAID_AFTER_EXPIRY_NO_SEAT` | Critical | [paid-after-expiry.md](paid-after-expiry.md) |
| `WEBHOOK_FAILURE` / `WEBHOOK_MISSED` (>3 in 24h) | High | [paid-after-expiry.md](paid-after-expiry.md) |
| `REFUND_FAILED` | Critical | [failed-refunds-and-reconciliation.md](failed-refunds-and-reconciliation.md) |
| `RECONCILIATION_OVERDUE` (>48h unresolved) | High | [failed-refunds-and-reconciliation.md](failed-refunds-and-reconciliation.md) |
| `document_malware` / `document_scan_failed` | High | [malware-and-clamav.md](malware-and-clamav.md) |
| RDS PITR restore / Secret & KMS rotation | Routine / DR | [secrets-and-pitr.md](secrets-and-pitr.md) |
| Staging & Production Go-Live Checklist | Launch / SRE | [staging-go-live-checklist.md](staging-go-live-checklist.md) |

## Access Rules (TRD 14.2)
- Production runs in a dedicated AWS account accessed via AWS SSO only.
- Break-glass container access uses **SSM Session Manager** (`aws ecs execute-command`); every session is logged to CloudWatch.
- Never paste passport numbers, NIN, OTPs, passwords, or refresh tokens into Slack, tickets, or shell history.

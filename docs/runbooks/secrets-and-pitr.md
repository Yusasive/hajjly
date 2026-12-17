# Runbook: Secret Rotation & RDS PITR Restore Drill

## 1. Monthly RDS Point-In-Time Recovery (PITR) Drill (TRD 14.4)
**Target:** RPO ≤ 5 minutes, RTO ≤ 4 hours.

1. In the target AWS account, restore the RDS instance to a scratch instance 5 minutes before `now`:
   ```bash
   aws rds restore-db-instance-to-point-in-time \
     --source-db-instance-identifier hajjly-production-db \
     --target-db-instance-identifier hajjly-pitr-drill-$(date +%Y%m%d) \
     --use-latest-restorable-time \
     --db-subnet-group-name hajjly-production \
     --no-publicly-accessible
   ```
2. Wait for `available`, connect via SSM from an ephemeral task, and verify:
   - Row counts on `User`, `Cohort`, `Booking`, `Payment`, `AuditLog`.
   - `AuditLog` append-only trigger is intact (attempting `DELETE` fails).
3. Record start time, completion time, and verification result in the operations log.
4. Delete the scratch RDS instance immediately after verification (`--skip-final-snapshot`).

## 2. Key & Secret Rotation
### `FIELD_ENCRYPTION_KEYS` (Zero-Downtime Rotation)
1. Generate a new 32-byte key: `echo "k2:$(openssl rand -base64 32)"`.
2. Prepend it to `FIELD_ENCRYPTION_KEYS` in AWS Secrets Manager (`hajjly-<env>/app`): `k2:<new>,k1:<old>`.
   - The first key encrypts new writes; all listed keys decrypt existing ciphertexts (`MFA secrets`, `NIN`, `groupInviteUrl`).
3. Force a rolling deploy of `api` and `worker`.
4. After re-encrypting existing rows (if rotating due to compromise), remove `k1` and redeploy.

### `JWT_ACCESS_SECRET` / `OTP_PEPPER`
- Rotating `JWT_ACCESS_SECRET` invalidates current 15-minute access tokens; users automatically obtain new ones via their refresh token cookie on the next request.
- Update the value in AWS Secrets Manager (`hajjly-<env>/app`) and force-redeploy `api` and `worker`.

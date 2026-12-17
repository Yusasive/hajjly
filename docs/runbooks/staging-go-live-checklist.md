# Runbook: Staging & Production Go-Live Checklist (S6)

Step-by-step cloud provisioning, secret configuration, and pre-launch verification checklist for deploying Hajjly to AWS (API + Worker + RDS + Redis + S3 + CloudFront + WAF) and Vercel (Web).

## 1. Prerequisites & Business Gates (M0)
- [ ] Dedicated AWS accounts created for `staging` and `production` (AWS SSO access only; root MFA enabled).
- [ ] Domain DNS hosted in Route 53 (`hajjly.com`, `staging.hajjly.com`, `api.staging.hajjly.com`, `api.hajjly.com`).
- [ ] Paystack live & test accounts created; pilot operator NAHCON licence & Paystack subaccount route confirmed; fee bearer confirmed (`subaccount` vs `account`).
- [ ] Google Cloud OAuth 2.0 Web Client created with authorised origins (`https://staging.hajjly.com`, `https://hajjly.com`).
- [ ] Termii SMS sender ID `"Hajjly"` approved; WhatsApp Cloud API P0 templates submitted and approved.
- [ ] Sentry projects created for `hajjly-api` and `hajjly-web`.

## 2. Provision AWS Infrastructure (Terraform)
```bash
# Staging
cd infra/terraform/envs/staging
cp backend.hcl.example backend.hcl   # fill in state bucket + DynamoDB lock table
cp terraform.tfvars.example terraform.tfvars
terraform init -backend-config=backend.hcl
terraform plan -out=staging.tfplan
terraform apply staging.tfplan
```

Repeat in `infra/terraform/envs/production` for production.

## 3. Populate AWS Secrets Manager
Populate the application secret JSON in AWS Secrets Manager (`hajjly/<env>/app`):
- `JWT_ACCESS_SECRET` (64+ random hex bytes)
- `JWT_REFRESH_SECRET` (64+ random hex bytes)
- `OTP_PEPPER` (64+ random hex bytes)
- `FIELD_ENCRYPTION_KEYS` (`v1:<32-byte-base64-key>`)
- `GOOGLE_CLIENT_ID`
- `PAYSTACK_SECRET_KEY` (`sk_test_...` for staging, `sk_live_...` for production)
- `TERMII_API_KEY`, `TERMII_BASE_URL`, `TERMII_SENDER_ID=Hajjly`
- `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`
- `SENTRY_DSN`
- `MALWARE_SCANNER=clamav` (enforced in staging/production)

## 4. Configure GitHub Actions & Vercel
- **GitHub Environments (`staging` and `production`):**
  - Variables: `AWS_REGION`, `AWS_DEPLOY_ROLE_ARN`, `ECR_REPOSITORY`, `ECS_CLUSTER`, `ECS_API_SERVICE`, `ECS_WORKER_SERVICE`, `API_PUBLIC_URL`.
  - Enable required reviewers on the `production` environment.
- **Vercel (`apps/web`, region `dub1`):**
  - `NEXT_PUBLIC_API_URL=https://api.staging.hajjly.com/api/v1` (or `api.hajjly.com`)
  - `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
  - `NEXT_PUBLIC_SENTRY_DSN`

## 5. Bootstrap First Admin & Verify Health
```bash
# Via ECS Exec (logged to CloudWatch)
pnpm --filter @hajjly/api admin:create \
  --email founder@hajjly.com \
  --first Yusuf \
  --last Abdullahi \
  --password "<strong-initial-password>"
```
- Confirm `GET https://api.staging.hajjly.com/api/v1/health` returns `200 OK` (DB + Redis healthy).
- Sign in at `/auth`, enrol TOTP MFA, invite an agent and a pilot operator, and verify both receive their automatic set-password invite email.

## 6. Pre-Launch Verification Drills
1. **Paystack split-settlement test (AC2):** Complete a test-card booking; confirm operator subaccount receives package price and Hajjly receives only `transaction_charge`.
2. **ClamAV upload test:** Upload an EICAR test file; confirm it is quarantined and `document_malware` alarm fires.
3. **k6 load test (200 VUs + 20 req/s):**
   ```bash
   BASE_URL=https://api.staging.hajjly.com/api/v1 COHORT_SLUG=<slug> k6 run load-tests/browse-and-reserve.js
   ```
   Verify p95 < 500ms, 0% 5xx, and zero oversold seats.
4. **RDS PITR restore drill:** Follow [secrets-and-pitr.md](secrets-and-pitr.md) to restore a staging snapshot to a temporary instance and verify row counts.
5. **CloudWatch alarm fire-drill:** Confirm SNS notifications reach on-call email/Slack for `HOLD_SWEEPER_BACKLOG`, `OUTBOX_LAG`, `REFUND_FAILED`, and `PAID_AFTER_EXPIRY_NO_SEAT`.
6. **External penetration test & Pilot UAT:** Remediate any High/Critical findings, then tag `v1.0.0` to trigger `.github/workflows/deploy-production.yml`.

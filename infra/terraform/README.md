# Infrastructure

`modules/platform` builds one environment: VPC (public, private and database subnets), KMS keys, RDS Postgres 16, ElastiCache Redis 7 (AOF, TLS, auth), S3 buckets (documents, receipts, public), ECR, ECS Fargate (api, worker, migrate task), ALB, autoscaling, Secrets Manager and an optional GitHub OIDC deploy role.

`envs/staging` and `envs/production` call the module. **Each runs in its own AWS account**; the provider's `allowed_account_ids` refuses to apply into the wrong one.

## First-time setup per environment

1. Create the state bucket in the target account (versioned, encrypted, public access blocked), e.g. `hajjly-terraform-state-staging`.
2. Make sure the account has the GitHub OIDC identity provider (`token.actions.githubusercontent.com`).
3. Copy `backend.hcl.example` to `backend.hcl` and `<env>.tfvars.example` to `<env>.tfvars`, then fill them in. Set `github_repository = "owner/repo"` to create the deploy role.
4. `terraform init -backend-config=backend.hcl && terraform apply -var-file=<env>.tfvars`
   The first apply has no image yet, so services will not become healthy until the first deploy.
5. Add provider credentials to the `hajjly-<env>/providers` secret as JSON keys: `SMTP_URL`, `EMAIL_FROM`, `TERMII_API_KEY`, `TERMII_BASE_URL`, `TERMII_SENDER_ID`, `PAYSTACK_SECRET_KEY` (test key in staging, live key in production; the API refuses a test key in production). When `whatsapp_provider = "cloud"` also add `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN`; when `termii_delivery_reports = true` add `TERMII_WEBHOOK_SECRET`. Add the keys before switching the variable on: ECS will not start a task that references a missing key.
   In the Paystack dashboard set the webhook URL to `https://api.<domain>/api/v1/webhooks/paystack`.
6. Run the migrate task once (or let the first deploy do it), then create the least-privilege app role with `apps/api/prisma/sql/app-role.sql`, using `DB_APP_PASSWORD` from the `hajjly-<env>/app` secret.
7. Set the GitHub repository variables listed at the top of `.github/workflows/deploy-staging.yml`.

## Not yet here (scheduled)

- AWS WAF on the ALB, Paystack webhook IP allow-list rule, CloudFront for public images: **M7**.
- Route 53 records and ACM certificates for `api.<domain>`: **M7** (pass `certificate_arn` once issued).
- Region choice (ADR-008) and production apply: after legal advice, before **M8**.

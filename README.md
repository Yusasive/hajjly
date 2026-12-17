# Hajjly

Digital Hajj and Umrah agent: book a seat in a curated cohort, pay the operator through a licensed provider, submit documents and track the application. Hajjly never holds traveller funds.

| Document | What it covers |
|---|---|
| [Hajjly_PRD.md](Hajjly_PRD.md) | Product requirements |
| [Hajjly_TRD.md](Hajjly_TRD.md) | Technical requirements |
| [Hajjly_Architecture.md](Hajjly_Architecture.md) | Architecture strategy and rules |
| [Hajjly_Milestones.md](Hajjly_Milestones.md) | Delivery milestones and exit criteria |
| [docs/openapi.json](docs/openapi.json) | Deterministic OpenAPI 3.1.0 API specification (120 routes) |
| [docs/runbooks/README.md](docs/runbooks/README.md) | Production incident response & go-live runbooks |

## Layout

```
apps/api         NestJS 11: HTTP api (src/main.ts) and worker (src/worker.ts), Prisma schema and migrations
apps/web         Next.js 15: traveller, operator (/operator) and staff (/staff) routes
packages/shared  Zod schemas, enums, error codes, money and phone helpers (used by api and web)
packages/ui      Shared React components and design tokens
infra/terraform  AWS: platform module, staging and production environments
scripts          Guardrails: schema lint, architecture lint, JavaScript budget
```

## Local development

Requires Node 24 (`.nvmrc`), pnpm 9 and Docker.

```bash
pnpm install
pnpm db:up                                    # Postgres :5432, Redis :6395, MailHog :8025, LocalStack :4566
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm --filter @hajjly/shared build
pnpm --filter @hajjly/api db:deploy           # apply migrations
pnpm --filter @hajjly/api build && pnpm --filter @hajjly/api seed:dev   # SAMPLE operator, package and cohorts

pnpm --filter @hajjly/api dev                 # api on http://localhost:4000/api/v1
pnpm --filter @hajjly/api dev:worker          # outbox relay and queue consumers
pnpm --filter @hajjly/web dev                 # web on http://localhost:3000
```

Malware scanning of uploads is off locally (`MALWARE_SCANNER=none`). To try real scanning: `docker compose --profile scan up -d clamav`, wait a few minutes for its virus database, then set `MALWARE_SCANNER=clamav` in `apps/api/.env`. Staging and production refuse to start without it.

Messages locally: SMS and WhatsApp print in the worker terminal (`[dev sms]`, `[dev whatsapp]`), email lands in MailHog, in-app notices show under the bell. Refunds need a second admin by default (`REFUND_APPROVAL_THRESHOLD_MINOR=0`).

Port clash with another project? Set `HAJJLY_REDIS_PORT` or `HAJJLY_POSTGRES_PORT` before `pnpm db:up` and change `REDIS_URL` / `DATABASE_URL` in `apps/api/.env` to match.

Sign-in & verification codes: email verification and password reset codes land in MailHog at http://localhost:8025. For Google SSO locally, set `GOOGLE_CLIENT_ID` in `apps/api/.env` and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in `apps/web/.env.local`.

Staff and operators (seeded: `admin@hajjly.local`, `agent@hajjly.local`, `operator@hajjly.local`, password `HajjlyDev123!`) sign in by email and password, then set up an authenticator app on first sign-in. To create the first admin anywhere else: `pnpm --filter @hajjly/api admin:create --email … --first … --last … --password …`.

## Checks (all run in CI)

```bash
pnpm check          # runs all 5 guardrails: schema, AC10 UI audit, zero-downtime migrations, OpenAPI drift, architecture/depcruise
pnpm typecheck
pnpm test           # api tests (23 suites) run against real Postgres and Redis via Testcontainers (Docker required)
pnpm build && node scripts/bundle-budget.mjs apps/web   # 170 KB gzipped JS per traveller route
pnpm --filter @hajjly/web test:e2e                      # Playwright desktop + mobile E2E & WCAG 2.1 AA suite
```

## Operations & DLQ CLI

```bash
pnpm --filter @hajjly/api outbox:dlq -- inspect --limit 50 --queue all
pnpm --filter @hajjly/api outbox:dlq -- replay --id <outboxId> --reason "INC-123 root cause fixed"
```

## Rules that the checks enforce

- Every state change, its `AuditLog` row and its `OutboxEvent` row are written in one transaction. Use `AuditService.record(tx, …)` and `OutboxService.write(tx, …)`.
- Statuses change only in `*.state-machine.ts` files.
- A context imports another context only through its `index.ts`.
- Only `src/integrations/` imports provider SDKs.
- Money is `BigInt` kobo with a currency; the API returns it as a string.
- Never log OTPs, tokens, passport numbers or NIN (redaction is tested).

## Deploying

See [infra/terraform/README.md](infra/terraform/README.md) and [docs/runbooks/staging-go-live-checklist.md](docs/runbooks/staging-go-live-checklist.md). Staging deploys automatically after CI passes on `main` once the deploy role variables are set; production deploys on signed `v*` tags via GitHub `production` environment approval.

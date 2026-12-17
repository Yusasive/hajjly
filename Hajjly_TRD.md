# Hajjly: Technical Requirements Document

**Version:** 1.8
**Date:** 17 December 2026
**Owner:** Yusuf Abdullahi Temidayo
**Status:** Draft for engineering review
**Related:** Hajjly Product Requirements Document v1.1 (Hajjly_PRD.md), Hajjly Architecture Strategy v1.0 (Hajjly_Architecture.md)

**Changes in 1.1:** transactional outbox replaces in-memory event publishing; added `RefreshToken`, `IdempotencyKey`, `OutboxEvent`, `ReconciliationRun` and `ReconciliationItem` models; stale-payment verification job; webhook allow-list moved to AWS WAF; same-site domain layout and Vercel region pinning; separate production AWS account; architecture checks in CI. See Hajjly_Architecture.md Section 15.

**Changes in 1.2 (from building M1):** pinned framework majors (Section 2); request validation uses the shared Zod schemas directly instead of class-validator DTOs; the browser does not ship Zod (field errors come from the API) to stay within the JavaScript budget; `User.firstName` and `lastName` are nullable until onboarding, with a new `onboardedAt`; Termii SMS moved forward to M1 because staging refuses the development SMS logger.

**Changes in 1.3 (from building M2):**
- Staff and operators enter a TOTP code on **every** sign-in, not only on new devices. Stricter than 9.1 and simpler; revisit if it slows staff down.
- Field encryption is AES-256-GCM with versioned keys from Secrets Manager (`FIELD_ENCRYPTION_KEYS`, encrypted at rest by the KMS data key). A direct KMS envelope adapter can replace the key source without changing stored values' format.
- Access tokens carry `aud: access` and MFA challenge tokens `aud: mfa`; each is rejected where the other is expected.
- The Hajjly service fee is set on a package by admins only. New packages start at zero, and publishing is blocked until it is set.
- Operators cannot edit a package once a published cohort uses it; admins can, and each edit bumps the version that new bookings record.
- Cohorts gain DRAFT → CANCELLED for proposals that will not run. Cancelling a published cohort waits for the refund flow (M6).
- Every route must declare `@Public()` or `@Roles()`; a test fails CI otherwise, and the roles guard denies undeclared routes.

**Changes in 1.4 (from building M3):**
- Travellers must complete their profile and accept the current privacy notice before reserving or applying (422 `PRECONDITION_FAILED`, with `details.next = /onboarding`).
- A declined application keeps its booking as `CANCELLED` with reason `APPLICATION_DECLINED`, rather than deleting it (5.1 said "no booking kept"), so the history stays auditable. Withdrawals likewise mark the application `WITHDRAWN` and the booking `CANCELLED`.
- People can apply to a community cohort that is `FULL`; approval then waitlists them until a seat frees.
- One application per traveller per cohort (the existing unique index). Re-applying after a decline or withdrawal is not supported yet.
- Price, fee, refund schedule and terms version are copied at application time and copied again at approval, so the traveller pays what was current when their seat was held.
- Expiry and reminder jobs are scheduled by the worker from the `booking.held` outbox event, not by the API. Reminders are recorded as `booking.hold_reminder` events for the notifications pipeline (M6). If Redis loses a reminder job it is not re-created; expiry is always covered by the Postgres-only sweeper.
- Cohort seat counts change only through `CohortSeats` (Catalogue), called inside the booking transaction; booking statuses only through `BookingStateMachine`.

**Changes in 1.5 (from building M4):**
- Webhook and verify processing are idempotent through a Postgres row lock on the payment (`SELECT … FOR UPDATE`) and the "already SUCCESS" check, rather than a Redis lock. Identical webhook deliveries also share a queue job ID.
- Any successful payment we cannot honour gets an automatic 100% refund record (`REQUESTED`, system-initiated): paid after expiry with no seat, a second checkout paid for the same booking, or a payment for a cancelled booking. Executing refunds arrives in M6. `Refund.initiatedById` is nullable for these.
- A payment whose verified amount or currency differs from what we asked for never marks the booking paid; it is audited and alerted.
- Bookings store the terms text with the version (`termsMarkdownSnapshot`); the pay page shows exactly what is accepted.
- Phone-only travellers give an email at checkout (Paystack requires one); it is kept on the payment (`customerEmail`) for the receipt.
- Offline transfers go to the operator in full, so Hajjly's fee is owed by the operator; the payment is flagged (`feeOwedByOperator`) for reconciliation.
- Subaccounts: the admin picks the bank, Paystack resolves the account name, and the admin must confirm it before the subaccount is created. `percentage_charge` is 0; Hajjly's fee is the flat `transaction_charge`.
- Not built: the one-time 30-minute hold extension in 6.3. Deferred until the pilot shows it is needed.

**Changes in 1.6 (from building M5):**
- `Document` gains `UPLOADING` (URL issued, file not confirmed), `fileName`, `uploadId` (multipart), `formData` (field-encrypted, for FORM items such as next of kin), `scannedAt` and `supersededAt`. A partial unique index allows one current document per checklist item. A re-upload replaces the previous one (DELETED, superseded) unless it is APPROVED.
- Uploads need the traveller's current `DOCUMENT_STORAGE` consent and a PAID booking. They are frozen from `SENT_TO_OPERATOR` onwards until staff move the file back to `UNDER_REVIEW` (a new `SENT_TO_OPERATOR -> UNDER_REVIEW` transition).
- Completion checks size, real type (first bytes, not the browser's word) and the SHA-256 the browser computed. A mismatch deletes the file and answers `FILE_REJECTED`. A missing multipart part answers `UPLOAD_INCOMPLETE` with `missingParts`, and `GET /documents/:id/upload` resumes. The API completes multipart uploads itself (ListParts), so S3 CORS needs no exposed headers.
- The S3 client sends checksums only when an operation requires them. Recent AWS SDK versions sign an empty-body CRC32 into presigned part URLs otherwise, and S3 refuses every browser PUT. Integrity comes from the SHA-256 check.
- Metadata stripping is done without re-encoding: JPEG APP1, APP3 to APP13, APP15 and comments, and PNG text, EXIF and time chunks. APP0, APP2 (ICC) and APP14 are kept. Side effect: phone photos lose their EXIF orientation and may show rotated to staff.
- Scanning runs on its own queue (`document-scans`, 3 attempts), fed by `document.received`. Staff and operators can open a file only after the scan. `MALWARE_SCANNER=none` is refused in staging and production, and the worker task gets a ClamAV sidecar (4 GB task). It uses `clamav/clamav-debian`, because the Alpine-based `clamav/clamav` has no ARM64 build and the tasks run on ARM64.
- Operator decision (O-05) is stored on the booking (`operatorDecision`, reason, time, user). A rejection is final, emits `booking.operator_rejected` for admin refund review (M6), and leaves the booking PAID until then.
- `SUBMITTED` counts RECEIVED, UNDER_REVIEW and APPROVED items, set on completion. An agent opening or reviewing any document moves `SUBMITTED` to `UNDER_REVIEW`. `StageEvent.changedById` is null for system changes, and `fromStage` is recorded.
- The manifest is CSV only (no XLSX), with cells neutralised against spreadsheet formulas. Staff can download it too (`GET /staff/cohorts/:id/manifest`). The staff queue is `GET /staff/queue` with `cohortId`, `stage`, `needs` and `mine` filters, capped at 500 rows without cursor paging for the pilot.
- Retention also aborts unfinished uploads after 24 hours and removes files of replaced documents that could not be deleted at the time. The open-refund and open-support checks read the Money and Engagement tables directly until Engagement has its own module (M6).


**Changes in 1.7 (from building M6):**
- **Refund calculator:** a pure function in `packages/shared`, used for the staff preview, the traveller's quote (T-12) and the refund itself. Percentages round down to the kobo, and a refund never exceeds what is left after earlier refunds.
- **Refund causes:**
  - TRAVELLER follows the booking's schedule snapshot.
  - COHORT_CANCELLED, OPERATOR_REJECTED and PAYMENT_ISSUE refund everything.
  - VISA_REFUSED refunds the package price less operator costs entered by the admin. The service fee is not refunded (to confirm).
- **Who approves (four-eyes):**
  - Agents request refunds; admins initiate them. Cancelling the booking happens in the same step; a zero refund only cancels.
  - `REFUND_APPROVAL_THRESHOLD_MINOR` defaults to 0 until the business sets it (M6 gate), so a second admin approves every refund.
  - Any deduction for operator costs always needs a second admin.
  - System-created refunds need one admin.
- **Refund statuses:** APPROVED can go straight to COMPLETED for offline payments, which an admin records with the bank transfer reference. FAILED can go back to APPROVED (retry).
- **No double refunds:**
  - Each Paystack refund carries `merchant_note = hajjly-refund:<id>`, and the worker looks for it before calling `POST /refund`.
  - A 4xx from Paystack fails the refund at once; other errors retry 5 times.
  - Refund webhooks are hints: the status is read from Paystack. A stale check every 15 minutes covers missed webhooks.
  - A provider amount that differs is alerted and never settled automatically.
- **Cohort lifecycle:**
  - Admins can cancel published cohorts. `cohort.cancelled` carries the admin's ID, and the worker cancels every booking (declining pending applications) and creates 100% refunds.
  - `POST /staff/cohorts/:id/refunds/approve` approves them in bulk, without letting an admin approve their own.
  - Confirming needs `seatsPaid >= minimumSize`.
  - A worker job confirms or cancels at the payment deadline and moves cohorts to DEPARTED and COMPLETED (which starts document retention).
  - Transfer to another cohort is not built: the money sits with the original operator's subaccount.
- **Notifications:**
  - Templates live in code (`packages/shared/src/notifications.ts`) with their allowed variables. Admin edits are stored as `NotificationTemplate` rows and used from the next message.
  - Placeholders are plain `{{variable}}` (no Handlebars helpers), reading only values that were passed in.
  - Dedupe is a unique key on `Notification (eventId, userId, templateKey, channel)`.
  - Each notice checks current data before going out, so a "pay now" notice is not sent once the booking is paid.
  - Operators get one notice per paid booking (OPERATOR_NEW_BOOKING) instead of separate "new booking" and "payment received" notices.
  - The account verification code stays outside the pipeline, sent directly by the OTP service.
- **Channels and fallback:**
  - Essential notices go on every channel the user has, so the SMS-to-email fallback only adds an email when none exists for that event.
  - WhatsApp sends the Meta-approved template named after the key (lower case), with `|`-separated parameters. It is `off` by default and `log` is refused in staging and production.
  - Delivery reports from Termii (`X-Termii-Signature`, HMAC-SHA512) and WhatsApp (`X-Hub-Signature-256`) are queued. The Termii field names are to be confirmed against a live account.
- **Reconciliation:**
  - One run per Lagos calendar day. A completed day is returned as it is; a failed or stuck run starts again on the same row.
  - Settlements check that every settled transaction is a payment we recorded. Operator-share arithmetic waits for real settlement data.
  - Items are resolved with a note and never changed to MATCHED.
- **Support:** OPEN, PENDING_TRAVELLER and RESOLVED. A staff reply assigns the thread to that agent if it has no assignee. A traveller writing again reopens a resolved thread.
- **Terraform:** WhatsApp and Termii webhook secrets are only referenced when switched on (`whatsapp_provider`, `termii_delivery_reports`), because ECS will not start a task that references a missing secret key.

**Changes in 1.8 (Auth/UI refactor & International Standards Strengthening S1–S5, 17 Dec 2026):**
- **Authentication:** Travellers sign up and sign in with **Email + Password** (`scrypt`, 6-digit email verification code, forgot/reset password) or **Google SSO** (verified locally against Google's RS256 JWKS with issuer/audience checks). Staff (`ADMIN`, `AGENT`) and Operators (`OPERATOR`) sign in with **Email + Password + TOTP MFA** and receive an automatic 24-hour set-password invite email on creation. Passwordless OTP sign-in is removed.
- **Account security & NDPA:** 5 consecutive failed logins trigger a 15-minute Redis lockout (`429 ACCOUNT_LOCKED`). Users can change passwords (`POST /me/password`), view/revoke active sessions (`GET /me/sessions`, `POST /me/sessions/revoke-all`), and download their NDPA data export (`GET /me/export`, audited as `DATA_EXPORTED`).
- **API contracts & CI guardrails:** Deterministic OpenAPI 3.1.0 spec (`docs/openapi.json`) generated from NestJS controllers and verified on every PR (`pnpm check:openapi`), alongside zero-downtime migration linting (`pnpm check:migrations`), AC10 schema & UI audits (`pnpm check:schema`, `pnpm check:ui`), and architecture/dependency linting (`pnpm check:arch`).
- **Observability & resilience:** `x-request-id` propagates through `OutboxEvent` payloads into BullMQ worker `RequestContext`; Paystack and Termii adapters are wrapped in a `CircuitBreaker` (5 transient failures → 30s open → half-open probe); PII-scrubbed Sentry Envelope reporting is wired across API 5xx, worker failures, and `apps/web/app/error.tsx`; expired `IdempotencyKey` and >30d revoked `RefreshToken` rows are pruned by `HousekeepingService`; outbox/BullMQ DLQ inspection & audited replay is provided via `pnpm --filter @hajjly/api outbox:dlq`.
- **Web UI, QA & WCAG 2.1 AA:** Multi-page public site (`/`, `/how-it-works`, `/why-hajjly`, `/faq`), unified emerald design system across `@hajjly/ui` and all 4 role portals (Traveller, Operator, Agent, Super Admin), plus a Playwright desktop + mobile E2E & `@axe-core/playwright` WCAG 2.1 AA CI gate (`web-e2e` job in `ci.yml`).
- **Operations:** 7 operational runbooks in `docs/runbooks/` covering all CloudWatch alarms, ClamAV, failed refunds, secret rotation, RDS PITR, and staging/production go-live.
---

## 1. Purpose and scope

This document describes how the Hajjly MVP will be built. It turns the PRD's P0 requirements into architecture, data model, APIs, state machines, integrations and delivery standards. P1 and P2 items are noted where they affect today's design so we don't have to rebuild later.

The most important technical constraint comes straight from the PRD: **Hajjly never holds traveller funds.** No table, column, endpoint or screen may represent a balance, wallet or savings. Every payment row has a non-null foreign key to exactly one booking.

---

## 2. Tech stack

| Layer | Choice | Reason |
|---|---|---|
| Frontend | Next.js 15 (App Router), TypeScript 5.9, Tailwind CSS 4, shadcn-style components in `packages/ui` | SSR for fast first load on slow networks, one codebase for traveller, operator and staff apps |
| Client state and data | TanStack Query, React Hook Form, Zod | Server state caching, typed forms, shared validation schemas |
| Backend | NestJS 11, TypeScript | Modular structure, guards for RBAC, good fit for queues and webhooks |
| ORM | Prisma 6 | Typed queries, migrations, readable schema |
| Database | PostgreSQL 16 (AWS RDS) | Transactions and row locks for seat counting, JSONB for application answers |
| Cache, locks, queues | Redis 7 (AWS ElastiCache), BullMQ | Seat hold expiry jobs, notification queue, rate limiting, OTP storage |
| File storage | AWS S3 with SSE-KMS | Encrypted document storage with presigned URLs |
| Payments | Paystack (primary), Flutterwave (fallback) | Nigerian methods, subaccount split settlement, refunds API |
| Email | Resend or AWS SES | Transactional email |
| SMS and WhatsApp | Termii (SMS, OTP), WhatsApp Cloud API via Termii or Meta directly | Nigerian numbers, DND-safe OTP routes |
| Hosting | Frontend on Vercel. API and workers on AWS ECS Fargate | Simple frontend deploys, container control for backend |
| Observability | Sentry, AWS CloudWatch, Better Stack uptime | Errors, logs, uptime alerts |
| CI/CD | GitHub Actions | Lint, test, build, migrate, deploy |
| Analytics | PostHog (self-serve, consent-gated) | Funnel events |

**Pinned majors.** Newer majors exist (Next.js 16, NestJS 12, Prisma 7, TypeScript 7). The MVP stays on Next.js 15, NestJS 11, Prisma 6 and TypeScript 5.9, which still receive maintenance releases and are proven with Nest's decorator metadata. Upgrading is a separate decision after the pilot, with Dependabot keeping patch and minor versions current.

---

## 3. System architecture

### 3.1 High-level view

```
                    +-------------------------------+
                    |   Next.js web app (Vercel)    |
                    |  /           traveller        |
                    |  /operator   operator portal  |
                    |  /staff      agent and admin  |
                    +---------------+---------------+
                                    | HTTPS (JSON, JWT)
                                    v
+-----------+       +-------------------------------+       +------------------+
| Paystack  |<----->|   NestJS API (ECS Fargate)    |<----->| PostgreSQL (RDS) |
| webhooks  |       |   REST /api/v1                |       +------------------+
+-----------+       +---------------+---------------+
                                    |                       +------------------+
                                    +---------------------->| Redis            |
                                    |                       | cache, BullMQ    |
                                    v                       +--------+---------+
                    +-------------------------------+                |
                    |  Worker service (ECS Fargate) |<---------------+
                    |  hold expiry, notifications,  |
                    |  reconciliation, retention    |
                    +---------------+---------------+
                                    |
          +-------------------------+--------------------------+
          v                         v                          v
   +-------------+          +---------------+          +---------------+
   | S3 + KMS    |          | Email (SES)   |          | Termii SMS /  |
   | documents   |          |               |          | WhatsApp      |
   +-------------+          +---------------+          +---------------+
```

### 3.2 Deployment units

1. **web**: Next.js app. Three route groups with separate layouts and guards: `(traveller)`, `operator`, `staff`.
2. **api**: NestJS HTTP service. Stateless, horizontally scalable.
3. **worker**: Same NestJS codebase, started with a worker entrypoint that runs BullMQ processors and cron jobs only. No HTTP routes.

API and worker share one repo and one Prisma client.

### 3.3 Repository layout (monorepo, pnpm workspaces + Turborepo)

```
hajjly/
  apps/
    web/                 Next.js
    api/                 NestJS (HTTP + worker entrypoints)
  packages/
    shared/              Zod schemas, enums, DTO types shared by web and api
    ui/                  Shared React components
    config/              ESLint, TS, Tailwind presets
  infra/
    terraform/           AWS resources
  .github/workflows/
```

### 3.4 Backend modules (NestJS)

| Module | Responsibility |
|---|---|
| `auth` | OTP sign-in, JWT issue and refresh, TOTP MFA for staff and operators, sessions |
| `users` | Profiles, roles, notification preferences, consent records |
| `operators` | Operator onboarding, licence details, Paystack subaccount link |
| `packages` | Operator packages, inclusions, price, refund schedule, document checklist template |
| `cohorts` | Cohort CRUD, publishing, status transitions, seat counts |
| `applications` | Community cohort applications and review |
| `bookings` | Seat holds, booking state machine, transfers, cancellations |
| `payments` | Paystack initialise, verify, webhook handling, offline payments, receipts |
| `refunds` | Refund calculation from schedule, Paystack refund calls, status tracking |
| `reconciliation` | Nightly matching of payments, refunds and settlements against the provider |
| `documents` | Checklist, presigned uploads, review, retention |
| `stages` | Application stage tracker and history |
| `support` | Threads, messages, assignment, status |
| `notifications` | Template rendering, channel routing, delivery log |
| `audit` | Append-only audit log writer and viewer |
| `outbox` | Writes domain events in the caller's transaction; relay publishes them to BullMQ |
| `reports` | Read-only aggregates (P1) |
| `integrations` | Provider adapters behind interfaces: `PaymentProvider`, `SmsProvider`, `EmailProvider`, `WhatsAppProvider`, `FileStorage` |

Modules are grouped into contexts (Identity, Catalogue, Booking, Money, Fulfilment, Engagement, Platform) with one-way dependency rules enforced in CI. Only `cohorts` writes seat counts, only Money writes `Payment` and `Refund`, and only `integrations` imports provider SDKs. See Hajjly_Architecture.md Section 5.3.

---

## 4. Data model

### 4.1 Conventions

- Primary keys are UUID v7 (time-ordered).
- Money is stored as **integer minor units** (kobo) in `BIGINT` with a `currency` column. Never floats.
- All tables have `created_at` and `updated_at` (timestamptz, UTC).
- Soft delete is not used for financial or audit tables. Records there are immutable or move through statuses.
- Enum values are uppercase snake case in the database.

### 4.2 Entity relationship summary

```
User 1---* Booking *---1 Cohort *---1 Package *---1 Operator
User 1---* Application *---1 Cohort
Booking 1---* Payment
Booking 1---* Refund
Booking 1---* Document
Booking 1---* StageEvent
User 1---* SupportThread 1---* Message
User 1---* Notification
OperatorUser *---1 Operator
User 1---* RefreshToken
ReconciliationRun 1---* ReconciliationItem *---0..1 Payment
AuditLog (actor -> any entity)
OutboxEvent (aggregate -> any entity)
IdempotencyKey (user + key -> stored response)
```

There is deliberately **no** Wallet, Balance, Savings or Ledger-of-user-funds entity.

### 4.3 Prisma schema (MVP)

```prisma
enum Role {
  TRAVELLER
  OPERATOR
  AGENT
  ADMIN
}

enum UserStatus {
  ACTIVE
  SUSPENDED
}

enum CohortStatus {
  DRAFT
  OPEN
  FULL
  CONFIRMED
  DEPARTED
  COMPLETED
  CANCELLED
}

enum CohortAccess {
  OPEN
  APPLICATION
}

enum ApplicationStatus {
  PENDING
  APPROVED
  DECLINED
  WAITLISTED
  WITHDRAWN
}

enum BookingStatus {
  PENDING_APPROVAL
  HELD
  PAID
  EXPIRED
  CANCELLED
  TRANSFERRED
}

enum PaymentStatus {
  INITIATED
  SUCCESS
  FAILED
  ABANDONED
}

enum PaymentMethod {
  PAYSTACK
  OFFLINE_TRANSFER
}

enum RefundStatus {
  REQUESTED
  APPROVED
  PROCESSING
  COMPLETED
  FAILED
  REJECTED
}

enum DocumentStatus {
  RECEIVED
  UNDER_REVIEW
  APPROVED
  NEEDS_FIXING
  DELETED
}

enum Stage {
  SUBMITTED
  UNDER_REVIEW
  SENT_TO_OPERATOR
  VISA_PROCESSING
  VISA_APPROVED
  READY_TO_TRAVEL
  VISA_REFUSED
}

model User {
  id            String     @id @default(uuid(7)) @db.Uuid
  role          Role       @default(TRAVELLER)
  status        UserStatus @default(ACTIVE)
  firstName     String?    // null until onboarding: passwordless sign-up verifies phone or email first
  lastName      String?
  phone         String?    @unique
  email         String?    @unique
  phoneVerified Boolean    @default(false)
  emailVerified Boolean    @default(false)
  profession    String?
  city          String?
  interests     String[]
  communityTags String[]
  onboardedAt   DateTime?
  mfaSecret     String?    // encrypted, staff and operators only
  operatorId    String?    @db.Uuid
  operator      Operator?  @relation(fields: [operatorId], references: [id])
  createdAt     DateTime   @default(now())
  updatedAt     DateTime   @updatedAt

  bookings      Booking[]
  applications  Application[]
  consents      Consent[]
  refreshTokens RefreshToken[]
}

model RefreshToken {
  id         String    @id @default(uuid(7)) @db.Uuid
  userId     String    @db.Uuid
  user       User      @relation(fields: [userId], references: [id])
  familyId   String    @db.Uuid   // all rotations of one sign-in share a family
  tokenHash  String    @unique    // SHA-256 of the token, never the token itself
  expiresAt  DateTime
  rotatedAt  DateTime?            // set when exchanged for a new token
  revokedAt  DateTime?            // set on logout or on reuse of a rotated token
  ip         String?
  userAgent  String?
  createdAt  DateTime  @default(now())

  @@index([userId])
  @@index([familyId])
}

model Consent {
  id        String   @id @default(uuid(7)) @db.Uuid
  userId    String   @db.Uuid
  user      User     @relation(fields: [userId], references: [id])
  type      String   // PRIVACY_NOTICE, DOCUMENT_STORAGE, ANALYTICS, MARKETING
  version   String
  granted   Boolean
  createdAt DateTime @default(now())
}

model Operator {
  id                  String   @id @default(uuid(7)) @db.Uuid
  name                String
  licenceNumber       String
  licenceExpiresAt    DateTime?
  contactEmail        String
  contactPhone        String
  paystackSubaccount  String?  // ACCT_xxx
  status              String   @default("PENDING") // PENDING, ACTIVE, SUSPENDED
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt

  users    User[]
  packages Package[]
}

model Package {
  id               String   @id @default(uuid(7)) @db.Uuid
  operatorId       String   @db.Uuid
  operator         Operator @relation(fields: [operatorId], references: [id])
  name             String
  inclusions       Json     // [{ label, detail }]
  priceMinor       BigInt   // operator package price in kobo
  serviceFeeMinor  BigInt   // Hajjly fee in kobo
  currency         String   @default("NGN")
  termsMarkdown    String
  refundSchedule   Json     // [{ daysBeforeDepartureMin, percentOfPackage, serviceFeeRefundable }]
  documentChecklist Json    // [{ type, label, required, notes }]
  version          Int      @default(1)
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  cohorts Cohort[]
}

model Cohort {
  id                  String       @id @default(uuid(7)) @db.Uuid
  packageId           String       @db.Uuid
  package             Package      @relation(fields: [packageId], references: [id])
  title               String
  slug                String       @unique
  communityTag        String?      // null means Open community
  access              CohortAccess @default(OPEN)
  departureDate       DateTime     @db.Date
  returnDate          DateTime     @db.Date
  capacity            Int
  minimumSize         Int
  seatsTaken          Int          @default(0) // held + paid, maintained transactionally
  seatsPaid           Int          @default(0)
  holdHours           Int          @default(48)
  applicationDeadline DateTime?
  paymentDeadline     DateTime
  status              CohortStatus @default(DRAFT)
  groupInviteUrl      String?      // encrypted at rest, shown only to PAID travellers
  createdAt           DateTime     @default(now())
  updatedAt           DateTime     @updatedAt

  bookings     Booking[]
  applications Application[]

  @@index([status, departureDate])
}

model Application {
  id         String            @id @default(uuid(7)) @db.Uuid
  cohortId   String            @db.Uuid
  cohort     Cohort            @relation(fields: [cohortId], references: [id])
  userId     String            @db.Uuid
  user       User              @relation(fields: [userId], references: [id])
  answers    Json
  status     ApplicationStatus @default(PENDING)
  reviewerId String?           @db.Uuid
  reviewNote String?
  reviewedAt DateTime?
  createdAt  DateTime          @default(now())
  updatedAt  DateTime          @updatedAt

  @@unique([cohortId, userId])
}

model Booking {
  id                    String        @id @default(uuid(7)) @db.Uuid
  reference             String        @unique // HJL-2027-000123
  userId                String        @db.Uuid
  user                  User          @relation(fields: [userId], references: [id])
  cohortId              String        @db.Uuid
  cohort                Cohort        @relation(fields: [cohortId], references: [id])
  applicationId         String?       @unique @db.Uuid
  status                BookingStatus
  packagePriceMinor     BigInt        // copied at booking time
  serviceFeeMinor       BigInt        // copied at booking time
  totalMinor            BigInt
  currency              String
  refundScheduleSnapshot Json         // copied at booking time
  termsVersion          Int
  termsAcceptedAt       DateTime?
  holdExpiresAt         DateTime?
  paidAt                DateTime?
  cancelledAt           DateTime?
  cancelReason          String?
  transferredToId       String?       @db.Uuid
  currentStage          Stage?
  assignedAgentId       String?       @db.Uuid
  createdAt             DateTime      @default(now())
  updatedAt             DateTime      @updatedAt

  payments  Payment[]
  refunds   Refund[]
  documents Document[]
  stages    StageEvent[]

  @@index([cohortId, status])
  @@index([status, holdExpiresAt])
}

// One active booking per user per cohort, enforced with a partial unique index in raw SQL:
// CREATE UNIQUE INDEX booking_one_active_per_user_cohort
//   ON "Booking" ("userId", "cohortId")
//   WHERE status IN ('PENDING_APPROVAL','HELD','PAID');

model Payment {
  id                String        @id @default(uuid(7)) @db.Uuid
  bookingId         String        @db.Uuid   // NOT NULL: no payment without a booking
  booking           Booking       @relation(fields: [bookingId], references: [id])
  amountMinor       BigInt
  currency          String
  method            PaymentMethod
  provider          String?       // paystack, flutterwave
  providerReference String?       @unique
  status            PaymentStatus @default(INITIATED)
  operatorShareMinor BigInt?
  hajjlyFeeMinor    BigInt?
  proofFileKey      String?       // offline payments
  recordedById      String?       @db.Uuid // offline payments
  receiptNumber     String?       @unique
  rawProviderData   Json?
  paidAt            DateTime?
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt
}

model Refund {
  id                String       @id @default(uuid(7)) @db.Uuid
  bookingId         String       @db.Uuid
  booking           Booking      @relation(fields: [bookingId], references: [id])
  paymentId         String       @db.Uuid
  amountMinor       BigInt
  reason            String
  calculation       Json         // which schedule row applied and why
  status            RefundStatus @default(REQUESTED)
  providerReference String?
  initiatedById     String       @db.Uuid
  approvedById      String?      @db.Uuid
  completedAt       DateTime?
  createdAt         DateTime     @default(now())
  updatedAt         DateTime     @updatedAt
}

model Document {
  id              String         @id @default(uuid(7)) @db.Uuid
  bookingId       String         @db.Uuid
  booking         Booking        @relation(fields: [bookingId], references: [id])
  type            String         // PASSPORT, PHOTO, YELLOW_FEVER, MENINGITIS, NIN, ...
  fileKey         String?        // S3 key, null after deletion
  mimeType        String
  sizeBytes       Int
  sha256          String
  status          DocumentStatus @default(RECEIVED)
  rejectionReason String?
  reviewerId      String?        @db.Uuid
  reviewedAt      DateTime?
  deleteAfter     DateTime?
  deletedAt       DateTime?
  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt

  @@index([bookingId, type])
  @@index([deleteAfter])
}

model StageEvent {
  id          String   @id @default(uuid(7)) @db.Uuid
  bookingId   String   @db.Uuid
  booking     Booking  @relation(fields: [bookingId], references: [id])
  stage       Stage
  note        String?
  changedById String   @db.Uuid
  createdAt   DateTime @default(now())
}

model SupportThread {
  id         String   @id @default(uuid(7)) @db.Uuid
  userId     String   @db.Uuid
  bookingId  String?  @db.Uuid
  subject    String
  status     String   @default("OPEN") // OPEN, PENDING_TRAVELLER, RESOLVED
  assigneeId String?  @db.Uuid
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  messages Message[]
}

model Message {
  id          String        @id @default(uuid(7)) @db.Uuid
  threadId    String        @db.Uuid
  thread      SupportThread @relation(fields: [threadId], references: [id])
  senderId    String        @db.Uuid
  body        String
  attachments Json?
  createdAt   DateTime      @default(now())
}

model NotificationTemplate {
  id        String   @id @default(uuid(7)) @db.Uuid
  key       String   // PAYMENT_RECEIVED, SEAT_RELEASED, ...
  channel   String   // EMAIL, SMS, WHATSAPP, IN_APP
  subject   String?
  body      String   // Handlebars
  essential Boolean  @default(false)
  version   Int      @default(1)
  updatedById String? @db.Uuid
  updatedAt DateTime @updatedAt

  @@unique([key, channel])
}

model Notification {
  id          String    @id @default(uuid(7)) @db.Uuid
  userId      String    @db.Uuid
  templateKey String
  channel     String
  payload     Json
  status      String    @default("QUEUED") // QUEUED, SENT, DELIVERED, FAILED
  providerRef String?
  error       String?
  readAt      DateTime?
  sentAt      DateTime?
  createdAt   DateTime  @default(now())
}

model AuditLog {
  id         BigInt   @id @default(autoincrement())
  actorId    String?  @db.Uuid  // null for system jobs
  actorRole  String
  action     String   // BOOKING_CANCELLED, DOCUMENT_APPROVED, REFUND_INITIATED, ...
  entityType String
  entityId   String
  before     Json?
  after      Json?
  ip         String?
  userAgent  String?
  createdAt  DateTime @default(now())

  @@index([entityType, entityId])
}

// Written in the same transaction as the state change it describes.
// The relay publishes unsent rows to BullMQ (at least once); consumers are idempotent.
model OutboxEvent {
  id            BigInt    @id @default(autoincrement())
  eventType     String    // booking.held, payment.succeeded, cohort.cancelled, ...
  aggregateType String    // Booking, Payment, Cohort, ...
  aggregateId   String
  payload       Json
  attempts      Int       @default(0)
  lastError     String?
  publishedAt   DateTime?
  createdAt     DateTime  @default(now())

  @@index([publishedAt, id])
}

// Durable idempotency for money endpoints. Redis caches lookups; this table is the record.
model IdempotencyKey {
  id             String   @id @default(uuid(7)) @db.Uuid
  userId         String   @db.Uuid
  key            String   // value of the Idempotency-Key header
  method         String
  path           String
  requestHash    String   // SHA-256 of the body; a reused key with a different body is rejected
  responseStatus Int?
  responseBody   Json?
  lockedUntil    DateTime? // set while the first request is in flight
  expiresAt      DateTime  // 24 hours after creation
  createdAt      DateTime  @default(now())

  @@unique([userId, key])
  @@index([expiresAt])
}

model ReconciliationRun {
  id                 String   @id @default(uuid(7)) @db.Uuid
  provider           String   // paystack
  periodStart        DateTime
  periodEnd          DateTime
  status             String   @default("RUNNING") // RUNNING, COMPLETED, FAILED
  matchedCount       Int      @default(0)
  missingInHajjly    Int      @default(0)
  missingAtProvider  Int      @default(0)
  amountMismatch     Int      @default(0)
  error              String?
  startedAt          DateTime @default(now())
  finishedAt         DateTime?

  items ReconciliationItem[]

  @@unique([provider, periodStart, periodEnd])
}

model ReconciliationItem {
  id                String            @id @default(uuid(7)) @db.Uuid
  runId             String            @db.Uuid
  run               ReconciliationRun @relation(fields: [runId], references: [id])
  kind              String            // TRANSACTION, REFUND, SETTLEMENT
  result            String            // MATCHED, MISSING_IN_HAJJLY, MISSING_AT_PROVIDER, AMOUNT_MISMATCH
  providerReference String?
  paymentId         String?           @db.Uuid
  refundId          String?           @db.Uuid
  expectedMinor     BigInt?
  actualMinor       BigInt?
  resolution        String?           // free text, set by staff
  resolvedById      String?           @db.Uuid
  resolvedAt        DateTime?
  createdAt         DateTime          @default(now())

  @@index([runId, result])
}
```

### 4.4 Database guards against misuse

- `AuditLog`: the application database role has `INSERT` and `SELECT` only. `UPDATE` and `DELETE` are revoked. A trigger also raises on update or delete as a second guard.
- `Payment.bookingId` is `NOT NULL` with a foreign key. A CI check (schema lint) fails the build if any model or column name matches `wallet|balance|savings|stored_value|topup`.
- Check constraints:
  - `Cohort`: `seatsTaken >= 0 AND seatsTaken <= capacity AND seatsPaid <= seatsTaken AND minimumSize <= capacity`
  - `Payment`: `amountMinor > 0`
  - `Refund`: `amountMinor > 0`

---

## 5. State machines

All transitions go through a single service method per entity (`BookingService.transition`, `CohortService.transition`) that validates the move and writes the change, the audit log entry and an `OutboxEvent` row in the same database transaction. Notifications, receipts and other side effects are driven from the outbox, never from in-memory events, so a crash after commit cannot lose them.

### 5.1 Booking

```
                      (community cohort)
  [start] --apply--> PENDING_APPROVAL --approve--> HELD
     |                     |
     |                     +--decline/withdraw--> (no booking kept; application closed)
     |
     +--reserve (open cohort)--> HELD
                                   |
               +-------------------+-------------------+
               |                   |                   |
         payment success     hold expires        traveller/admin cancels
               |                   |                   |
               v                   v                   v
             PAID               EXPIRED            CANCELLED
               |
     +---------+----------+
     |                    |
  admin cancels      admin transfers
  (refund flow)      to another cohort
     |                    |
     v                    v
  CANCELLED          TRANSFERRED (new HELD or PAID booking created in target cohort)
```

| From | To | Trigger | Seat effect |
|---|---|---|---|
| none | HELD | Reserve on OPEN cohort | `seatsTaken + 1` |
| none | PENDING_APPROVAL | Apply on APPLICATION cohort | none |
| PENDING_APPROVAL | HELD | Agent approves | `seatsTaken + 1` |
| HELD | PAID | Payment verified | `seatsPaid + 1` |
| HELD | EXPIRED | Hold expiry job | `seatsTaken - 1` |
| HELD | CANCELLED | Traveller or admin | `seatsTaken - 1` |
| PAID | CANCELLED | Admin (refund flow) | `seatsTaken - 1`, `seatsPaid - 1` |
| PAID | TRANSFERRED | Admin moves traveller | source `-1/-1`, target `+1/+1` |

Approval of an application only succeeds if a seat is available. If the cohort is full at that moment, the application moves to WAITLISTED.

### 5.2 Cohort

| From | To | Trigger | Guard |
|---|---|---|---|
| DRAFT | OPEN | Admin publishes | Package, dates, deadlines, operator active with subaccount |
| OPEN | FULL | `seatsTaken = capacity` (automatic) | |
| FULL | OPEN | `seatsTaken < capacity` (automatic) | Before payment deadline |
| OPEN or FULL | CONFIRMED | Admin, or automatic at payment deadline | `seatsPaid >= minimumSize` |
| OPEN or FULL | CANCELLED | Admin, or automatic at payment deadline | `seatsPaid < minimumSize`, or manual reason |
| CONFIRMED | DEPARTED | Daily job on `departureDate` | |
| DEPARTED | COMPLETED | Daily job on `returnDate` | |
| CONFIRMED | CANCELLED | Admin only, with reason | Triggers full refund flow |

Cancelling a cohort enqueues a job that, for each PAID booking, creates a refund at 100% (or a transfer if the traveller picks one) and cancels every HELD booking.

### 5.3 Application stage tracker

`SUBMITTED -> UNDER_REVIEW -> SENT_TO_OPERATOR -> VISA_PROCESSING -> VISA_APPROVED -> READY_TO_TRAVEL`, with `VISA_REFUSED` as a terminal branch from `VISA_PROCESSING`.

- `SUBMITTED` is set automatically when all required documents have been uploaded.
- `UNDER_REVIEW` is set when an agent opens the first document for review.
- `SENT_TO_OPERATOR` requires every required document to be APPROVED.
- Agents can set stages up to `SENT_TO_OPERATOR`. Operators set `VISA_PROCESSING` onwards.
- Every change writes a `StageEvent` row and updates `Booking.currentStage`.

---

## 6. Seat holds and concurrency

This is the part most likely to break under load, so it is spelled out.

### 6.1 Reserving a seat

Inside one database transaction:

```sql
-- 1. Atomically claim a seat. Returns 0 rows if full or not bookable.
UPDATE "Cohort"
SET    "seatsTaken" = "seatsTaken" + 1,
       "updatedAt"  = now()
WHERE  id = $cohortId
  AND  status = 'OPEN'
  AND  "seatsTaken" < capacity
  AND  "paymentDeadline" > now()
RETURNING "seatsTaken", capacity, "holdHours";

-- 2. If a row came back, insert the booking as HELD with
--    holdExpiresAt = LEAST(now() + holdHours, paymentDeadline),
--    and copy price, fee, refund schedule and terms version from the package.
--    The partial unique index blocks a second active booking for the same user.

-- 3. If seatsTaken = capacity, set status = 'FULL' in the same transaction.
```

The conditional `UPDATE` takes a row lock on the cohort, so two people racing for the last seat are serialised. Only one gets a row back. The loser gets HTTP 409 `COHORT_FULL`.

### 6.2 Hold expiry

Two layers so no hold is ever missed:

1. **Delayed job.** On creating a hold, enqueue a BullMQ job `booking.expire-hold` with `delay = holdExpiresAt - now` and `jobId = booking.id` (idempotent).
2. **Sweeper.** A cron job every 5 minutes selects `status = 'HELD' AND holdExpiresAt < now()` and expires them. This covers lost jobs and Redis restarts.

The expiry handler runs in a transaction: re-read the booking with `SELECT ... FOR UPDATE`, exit if it is no longer HELD, otherwise set EXPIRED, decrement `seatsTaken`, flip cohort FULL back to OPEN if needed, and write the audit row.

### 6.3 Payment arriving after expiry

If a successful payment webhook arrives for a booking that has just expired:

- If a seat is still free, re-claim it with the same conditional update and mark the booking PAID.
- If not, mark the payment SUCCESS, set the booking to CANCELLED with reason `PAID_AFTER_EXPIRY_NO_SEAT`, and auto-create a 100% refund. Alert admin.

To make this rare, the payment page refuses to start a new Paystack transaction when fewer than 10 minutes remain on the hold, and offers to extend once by 30 minutes if seats are not under pressure (admin setting).

### 6.4 Reminders

When a hold is created, schedule reminder jobs at 24 hours and 2 hours before `holdExpiresAt` (skipped if the hold window is shorter). Each job checks the booking is still HELD before sending.

---

## 7. Payments

### 7.1 Provider abstraction

```ts
interface PaymentProvider {
  initialise(input: {
    bookingId: string;
    reference: string;
    email: string;
    amountMinor: bigint;
    currency: 'NGN';
    subaccountCode: string;
    hajjlyFeeMinor: bigint;
    callbackUrl: string;
    metadata: Record<string, string>;
  }): Promise<{ authorizationUrl: string; providerReference: string }>;

  verify(reference: string): Promise<VerifiedPayment>;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
  refund(input: { providerReference: string; amountMinor: bigint; reason: string }):
    Promise<{ refundReference: string; status: string }>;
}
```

`PaystackProvider` is built for MVP. `FlutterwaveProvider` implements the same interface later.

### 7.2 Split settlement with Paystack subaccounts

- Each operator gets a Paystack **subaccount** during onboarding (`POST /subaccount`) using their settlement bank account. The code (`ACCT_xxx`) is stored on `Operator.paystackSubaccount`. A cohort cannot be published if its operator has no subaccount.
- On initialise (`POST /transaction/initialize`):
  - `amount` = `booking.totalMinor` (package price + service fee)
  - `subaccount` = operator's subaccount code
  - `transaction_charge` = `booking.serviceFeeMinor` (flat amount Hajjly keeps)
  - `bearer` = `account` (Hajjly's main account bears Paystack's processing fee, so the operator receives exactly the package price). Product owner can change this.
  - `metadata` = `{ bookingId, bookingReference, cohortId }`
- Result: the operator's share settles directly to the operator. Hajjly's main account only ever receives the service fee. Hajjly never holds the package money.

### 7.3 Payment flow

```
Traveller        Web               API                    Paystack
   |  Pay now     |                  |                        |
   |------------->| POST /bookings/:id/payments               |
   |              |----------------->| check HELD, terms      |
   |              |                  | accepted, >10 min left |
   |              |                  | insert Payment INITIATED
   |              |                  |----- initialize ------>|
   |              |                  |<---- auth URL ---------|
   |              |<-- auth URL -----|                        |
   |<-- redirect to Paystack checkout ------------------------>|
   |                                  |                        |
   |                                  |<--- webhook charge.success
   |                                  | verify signature       |
   |                                  | verify transaction ---->|
   |                                  | idempotent update:     |
   |                                  | Payment SUCCESS,       |
   |                                  | Booking PAID, receipt, |
   |                                  | audit, notify          |
   |<-- callback URL: /bookings/:id?ref=... (polls status) ---|
```

Rules:

- The webhook is the source of truth. The callback page only shows status by polling `GET /bookings/:id`.
- Webhook handler verifies the `x-paystack-signature` header (HMAC SHA512 of the raw body with the secret key) before anything else, then calls `GET /transaction/verify/:reference` and checks amount, currency and reference match the stored Payment.
- Idempotency: the handler takes a Redis lock on the reference, and the update is conditional on `status = 'INITIATED'`. Duplicate webhooks are acknowledged with 200 and ignored.
- The webhook endpoint returns 200 quickly and pushes the work to a `payments.process-webhook` queue with retries.
- Paystack webhook source IPs are allow-listed in production with an AWS WAF IP-set rule scoped to `/api/v1/webhooks/paystack`. The load balancer stays open to browser traffic, so it cannot do this itself. The HMAC signature check remains the primary control.
- **Stale payment check.** A worker job every 15 minutes calls `verify` for every Payment still INITIATED more than 10 minutes after creation and applies the result through the same idempotent handler as the webhook. This catches lost webhooks within minutes. Payments still INITIATED after 24 hours are marked ABANDONED. The callback page also triggers a `verify` for its own reference.

### 7.4 Receipts

On PAID, generate receipt number `HJL-RCT-{year}-{seq}`, render a PDF (React PDF or Puppeteer in the worker), store it in S3 under `receipts/`, and email it. The receipt shows package price, service fee, total, operator name, cohort, booking reference and refund terms version.

### 7.5 Offline payments (P-05)

Admin records an offline payment with amount, date, bank reference and a proof upload. It moves the booking to PAID only if the amount equals `totalMinor`. It is audit-logged with the admin's ID. Offline payments are flagged in reconciliation for manual matching.

### 7.6 Refunds

1. Admin opens a booking and clicks Cancel and refund (or a cohort cancellation job creates refunds in bulk).
2. `RefundCalculator` reads `booking.refundScheduleSnapshot`, days until departure and the cancellation cause (`TRAVELLER`, `COHORT_CANCELLED`, `VISA_REFUSED`), and returns the amount plus a `calculation` JSON explaining which rule applied.
3. Refund is created as REQUESTED. A second admin approves refunds above a configurable threshold (four-eyes rule). Below the threshold, the initiating admin's action counts as approval.
4. On approval, call `POST /refund` on Paystack with the transaction reference and amount. Status moves to PROCESSING.
5. Paystack `refund.processed` or `refund.failed` webhooks move it to COMPLETED or FAILED. Failed refunds alert admin.

Note on split refunds: Paystack refunds come out of the main account balance. For operator-share refunds, the operator agreement must allow Hajjly to recover the amount (for example by deduction from future settlements or by the operator refunding directly). This is a legal and ops dependency, flagged in Section 15.

### 7.7 Reconciliation (P-07)

A nightly job pulls the previous day's transactions, refunds and settlements from Paystack (`GET /transaction`, `GET /refund`, `GET /settlement`) and matches them to `Payment` and `Refund` rows by reference. Each run is one `ReconciliationRun` (unique per provider and period, so a re-run does not duplicate) with one `ReconciliationItem` per record: MATCHED, MISSING_IN_HAJJLY, MISSING_AT_PROVIDER or AMOUNT_MISMATCH. Staff resolve non-matched items in the staff dashboard with a note. Mismatches are never corrected automatically.

---

## 8. Documents

### 8.1 Upload flow

1. Client calls `POST /bookings/:id/documents/upload-url` with `type`, `mimeType`, `sizeBytes`.
2. API checks the caller owns the booking, the type is on the checklist, the MIME type is one of `image/jpeg`, `image/png`, `application/pdf`, and the size is 10 MB or less.
3. API returns an S3 presigned POST (5-minute expiry) for key `documents/{bookingId}/{documentId}/{uuid}` with server-side encryption `aws:kms` and content-length and content-type conditions.
4. Client uploads directly to S3 with progress. For resumable uploads on bad networks, files over 5 MB use S3 multipart upload with presigned part URLs, and the client retries failed parts.
5. Client calls `POST /documents/:id/complete`. The API checks the object exists, records size and SHA-256, and sets status RECEIVED.
6. A worker job runs a malware scan (ClamAV container) and strips EXIF metadata from images. Infected files are deleted and the document goes to NEEDS_FIXING with reason "File could not be accepted".

### 8.2 Access control

- The S3 bucket blocks all public access. Only the API and worker task roles can read or write.
- Viewing a document always goes through `GET /documents/:id/view-url`, which checks access and returns a 60-second presigned GET URL. Every view is audit-logged.
- Allowed viewers: the traveller who owns the booking, agents and admins, and users of the operator that runs the booking's cohort. Operators only see documents after the booking is PAID.
- The KMS key policy restricts decrypt to the API and worker roles.

### 8.3 Retention

When a cohort moves to COMPLETED, set `deleteAfter = returnDate + 90 days` on each document. A daily job deletes the S3 objects for documents past `deleteAfter` whose booking has no open refund or support thread, sets `fileKey = null` and `status = DELETED`, and writes an audit entry. S3 versioning on the documents bucket uses a lifecycle rule that expires non-current versions after 7 days so deletions are real.

---

## 9. Authentication and authorisation

### 9.1 Sign-in

- **Travellers:** passwordless one-time code to phone (Termii) or email. Code is 6 digits, stored hashed in Redis with a 10-minute TTL, maximum 5 attempts, resend after 60 seconds. Rate-limited per phone, per email and per IP.
- **Operators and staff:** email plus one-time code, then TOTP MFA (authenticator app) on every new device. MFA secret is encrypted with KMS before storage.
- On success, issue a short-lived access JWT (15 minutes) and a rotating refresh token (30 days for travellers, 12 hours for staff and operators). Refresh tokens are stored hashed in Postgres with a family ID so reuse of an old token revokes the family.
- Refresh tokens live in the `RefreshToken` table: hash only, with a family ID. Presenting a token that has already been rotated revokes the whole family and signs the user out everywhere.
- Tokens are set as `HttpOnly`, `Secure`, `SameSite=Lax` cookies. The API also checks a CSRF token header on state-changing requests.
- **Domains:** the web app is served on `hajjly.com` (and `app.hajjly.com` if needed) and the API on `api.hajjly.com`. Both are the same site, so `SameSite=Lax` cookies work between Vercel and AWS without third-party cookies. Cookies are scoped to `.hajjly.com`.

### 9.2 Role-based access

NestJS guards: `@Roles(...)` for role checks and policy classes for resource ownership.

| Resource | Traveller | Operator | Agent | Admin |
|---|---|---|---|---|
| Browse published cohorts | Yes | Yes | Yes | Yes |
| Own bookings, payments, documents | Own only | No | All | All |
| Bookings for a cohort | No | Own operator's cohorts | All | All |
| Approve applications | No | No | Yes | Yes |
| Review documents | No | View only, own cohorts, PAID only | Yes | Yes |
| Update stages | No | VISA_PROCESSING onwards, own cohorts | Up to SENT_TO_OPERATOR | All |
| Packages | No | Own | View | All |
| Create and publish cohorts | No | Propose | No | Yes |
| Refunds | No | No | Request | Initiate and approve |
| Offline payments | No | No | No | Yes |
| Templates, staff roles, operators | No | No | No | Yes |
| Audit log | No | No | No | View |

---

## 10. API design

### 10.1 Conventions

- REST over HTTPS, base path `/api/v1`, JSON bodies, camelCase fields.
- Money in responses is returned as a string of minor units plus currency, for example `{ "amountMinor": "45000000", "currency": "NGN" }`, to avoid BigInt precision issues in JavaScript.
- Validation uses the shared Zod schemas from `packages/shared` directly (a `ZodPipe` on each body), so the web app and API share one definition. Validation errors return `VALIDATION_FAILED` with `details.fields`, which the web app shows on the matching inputs.
- Errors follow one shape:

```json
{
  "error": {
    "code": "COHORT_FULL",
    "message": "This cohort has no seats left.",
    "details": {}
  }
}
```

- Pagination is cursor-based: `?cursor=...&limit=20`, response includes `nextCursor`.
- Mutating endpoints that create money movements (payment initialise, offline payment, refund initiate and approve) require an `Idempotency-Key` header. Keys are stored durably in the `IdempotencyKey` table for 24 hours with the request hash and response. Redis caches lookups but is not the record. A reused key with a different body returns 422 `IDEMPOTENCY_KEY_REUSED`. A reused key while the first request is still running returns 409.
- OpenAPI spec generated with `@nestjs/swagger`, published at `/api/docs` in non-production environments.

### 10.2 Endpoints (MVP)

**Auth**

| Method | Path | Description |
|---|---|---|
| POST | `/auth/otp/request` | Send code to phone or email |
| POST | `/auth/otp/verify` | Verify code, return session |
| POST | `/auth/mfa/verify` | TOTP step for staff and operators |
| POST | `/auth/refresh` | Rotate tokens |
| POST | `/auth/logout` | Revoke session |

**Traveller**

| Method | Path | Description |
|---|---|---|
| GET | `/me` | Profile |
| PATCH | `/me` | Update profile |
| POST | `/me/consents` | Record consent |
| GET | `/cohorts` | List published cohorts. Filters: `month`, `community`, `minPrice`, `maxPrice`, `hasSeats` |
| GET | `/cohorts/:slug` | Cohort detail with package, terms, refund schedule, seats left |
| POST | `/cohorts/:id/reservations` | Reserve a seat (OPEN cohorts). Returns HELD booking |
| POST | `/cohorts/:id/applications` | Apply (APPLICATION cohorts) |
| GET | `/bookings` | My bookings |
| GET | `/bookings/:id` | Booking detail, stage, documents checklist, payments |
| POST | `/bookings/:id/accept-terms` | Record acceptance of terms version |
| POST | `/bookings/:id/payments` | Initialise payment, returns checkout URL |
| POST | `/bookings/:id/cancel` | Cancel a HELD booking (P1 for PAID) |
| GET | `/bookings/:id/refund-quote` | Preview refund amount under terms (P1) |
| POST | `/bookings/:id/documents/upload-url` | Presigned upload |
| POST | `/documents/:id/complete` | Confirm upload |
| GET | `/documents/:id/view-url` | Short-lived view link |
| GET | `/bookings/:id/receipt` | Receipt PDF link |
| GET | `/support/threads` | My threads |
| POST | `/support/threads` | New request |
| POST | `/support/threads/:id/messages` | Reply |
| GET | `/notifications` | In-app notices |
| PATCH | `/notifications/preferences` | Channel preferences |

**Operator** (prefix `/operator`)

| Method | Path | Description |
|---|---|---|
| GET/POST/PATCH | `/packages` | Manage packages |
| POST | `/cohort-proposals` | Propose a departure |
| GET | `/cohorts` | My cohorts with counts |
| GET | `/cohorts/:id/bookings` | Bookings with document status |
| POST | `/bookings/:id/stage` | Set VISA_PROCESSING, VISA_APPROVED, VISA_REFUSED, READY_TO_TRAVEL |
| POST | `/bookings/:id/reject` | Reject a booking with reason (triggers admin refund review) |
| GET | `/cohorts/:id/manifest` | CSV or XLSX manifest, audit-logged |

**Staff** (prefix `/staff`)

| Method | Path | Description |
|---|---|---|
| GET/POST/PATCH | `/cohorts` | Create, edit cohorts |
| POST | `/cohorts/:id/publish` | DRAFT to OPEN |
| POST | `/cohorts/:id/confirm` | To CONFIRMED |
| POST | `/cohorts/:id/cancel` | To CANCELLED, triggers refunds |
| GET | `/applications?status=PENDING` | Review queue |
| POST | `/applications/:id/decision` | Approve, decline, waitlist |
| GET | `/queue` | Application queue: stage, missing docs, next action, assignee |
| POST | `/documents/:id/review` | Approve or needs fixing with reason |
| POST | `/bookings/:id/stage` | Set stages up to SENT_TO_OPERATOR |
| POST | `/bookings/:id/assign` | Assign agent |
| POST | `/bookings/:id/offline-payments` | Record offline payment (admin) |
| POST | `/bookings/:id/refunds` | Initiate refund |
| POST | `/refunds/:id/approve` | Second approval |
| GET | `/reconciliation` | Reconciliation runs |
| GET | `/reconciliation/:runId/items?result=...` | Items in a run, filtered by result |
| POST | `/reconciliation/items/:id/resolve` | Mark an item resolved with a note (admin) |
| GET/PATCH | `/support/threads` | Inbox, assign, status |
| GET/POST/PATCH | `/operators` | Onboard operators, create subaccount |
| GET/PATCH | `/templates` | Edit notification templates |
| GET/POST/PATCH | `/staff-users` | Manage staff roles |
| GET | `/audit-logs` | Search audit log |

**Webhooks**

| Method | Path | Description |
|---|---|---|
| POST | `/webhooks/paystack` | Charge and refund events |
| POST | `/webhooks/termii` | Delivery reports |
| POST | `/webhooks/whatsapp` | Delivery and read status |

---

## 11. Notifications

### 11.1 Pipeline

1. Domain services write events (`booking.held`, `payment.succeeded`, `document.needs_fixing`, ...) to `OutboxEvent` in the same transaction as the change. The outbox relay in the worker polls unsent rows every second (`SELECT ... FOR UPDATE SKIP LOCKED`), publishes them to BullMQ and sets `publishedAt`. Delivery is at least once.
2. A `NotificationDispatcher` consumes the events, maps each one to a template key and the recipients, and skips any event ID it has already handled.
3. For each recipient and channel allowed by their preferences (essential templates ignore preferences), it inserts a `Notification` row and enqueues a `notifications.send` job.
4. Channel workers render the Handlebars template, call the provider adapter, and update status. Retries: 5 attempts with exponential backoff. Final failure is logged and, for essential SMS, falls back to email.

### 11.2 Channels

| Channel | Provider | Notes |
|---|---|---|
| SMS | Termii | Use the DND-safe route for OTPs. Sender ID registered as "Hajjly" |
| WhatsApp | WhatsApp Cloud API | Pre-approved utility templates for payment, stage and reminder messages |
| Email | SES or Resend | Domain with SPF, DKIM and DMARC set up |
| In-app | Database rows, polled every 30 seconds or on page focus | Server-sent events can come later |

### 11.3 Template editing

Admins edit templates in the staff app with a preview using sample data. Each save bumps `version`. Variables are whitelisted per template key so an admin can't reference fields that don't exist. WhatsApp templates must still be approved by Meta, so editing those only changes the variable mapping, not the approved text.

---

## 12. Frontend

### 12.1 Route map

```
/                         Landing, featured cohorts
/cohorts                  List with filters
/cohorts/[slug]           Detail, reserve or apply
/auth                     Sign in
/onboarding               Profile setup, consent
/bookings                 My bookings
/bookings/[id]            Tracker, checklist, payment, receipt
/bookings/[id]/pay        Terms acceptance and payment start
/bookings/[id]/documents  Upload and status
/support                  Threads

/operator                 Dashboard
/operator/packages
/operator/cohorts/[id]    Bookings, stages, manifest

/staff                    Dashboard
/staff/cohorts
/staff/applications
/staff/queue
/staff/documents/[id]
/staff/refunds
/staff/reconciliation
/staff/support
/staff/operators
/staff/templates
/staff/audit
```

### 12.2 Performance on slow networks

- Server components for cohort list and detail pages so the first paint has content without client JavaScript.
- Image optimisation through `next/image`, AVIF and WebP, small responsive sizes.
- JavaScript budget: 170 KB gzipped for traveller routes. Staff and operator bundles are split and never loaded on traveller pages.
- Cache published cohort pages with ISR (revalidate every 60 seconds) and fetch the live seat count separately so it is always fresh.
- Uploads compress images in the browser to a maximum of 2000 px on the long edge before sending.

### 12.3 UI principles

Calm, editorial and trustworthy. Price breakdown and refund terms always appear in plain language before any pay button. Slots remaining is a prominent but honest number, never fake urgency. Every booking screen answers one question first: "What do I need to do next?"

---

## 13. Security

| Area | Control |
|---|---|
| Transport | TLS 1.2+ everywhere. HSTS on the web app |
| Data at rest | RDS encryption with KMS. S3 SSE-KMS. Encrypted Redis |
| Field-level encryption | MFA secrets, group invite URLs and NIN encrypted with an application key from KMS (envelope encryption) |
| Secrets | AWS Secrets Manager. Nothing in env files committed to git |
| Input | DTO validation on every endpoint. Prisma parameterised queries only |
| Rate limiting | `@nestjs/throttler` backed by Redis: auth endpoints 5 per minute per identifier, general 100 per minute per user |
| Headers | Helmet on API. CSP on web app restricting scripts to self and Paystack checkout |
| CORS | Only the web app origin |
| Dependency safety | Dependabot, `pnpm audit` in CI, Snyk or GitHub code scanning |
| Logging | No passport numbers, NIN, OTPs or tokens in logs. A Pino redaction list enforces this |
| Staff access | MFA mandatory. Sessions expire after 12 hours. IP and device recorded in audit log |
| Pre-launch | External penetration test focused on document access, IDOR on bookings, and webhook spoofing |

---

## 14. Infrastructure and environments

### 14.1 Environments

| Env | Purpose | Payments |
|---|---|---|
| local | Docker Compose with Postgres, Redis, LocalStack (S3, KMS), MailHog | Paystack test keys |
| staging | Full copy of production on smaller instances | Paystack test keys |
| production | Live | Paystack live keys |

### 14.2 AWS resources (Terraform)

- VPC with public subnets (load balancer) and private subnets (ECS, RDS, ElastiCache).
- ECS Fargate: `api` service (2 tasks minimum, autoscale on CPU), `worker` service (1 task, autoscale on queue depth).
- RDS PostgreSQL 16, Multi-AZ in production, automated daily snapshots kept 14 days, point-in-time recovery enabled.
- ElastiCache Redis with AOF persistence so queued jobs survive restarts.
- S3 buckets: `hajjly-documents` (private, KMS, versioned with lifecycle), `hajjly-receipts` (private), `hajjly-public` (cohort images, behind CloudFront).
- AWS WAF on the API load balancer: managed rule groups, rate-based rules and the Paystack IP-set rule for the webhook path.
- Region: `eu-west-1` or `af-south-1`. Pick based on latency testing from Lagos and Abuja and on NDPA cross-border transfer guidance.
- Vercel server-side function region pinned to the region nearest the API (for example `dub1` for `eu-west-1`, `cpt1` for `af-south-1`) so server rendering does not cross continents on each request.
- **Accounts:** production runs in its own AWS account, separate from staging and tooling, under AWS Organizations with SSO. Human access to production goes through SSM Session Manager only and is logged.

### 14.3 CI/CD

1. On pull request: lint, type check, unit tests, integration tests (Testcontainers Postgres and Redis), schema lint for forbidden terms, build, and the architecture checks:
   - module boundary rules with `dependency-cruiser`
   - no status updates outside `*.state-machine.ts`
   - provider SDK imports only in `integrations/`
   - every transition test asserts an `AuditLog` and an `OutboxEvent` row
   - every queue handler test runs the job twice and asserts one effect
   - log redaction test for passport numbers, NIN, OTPs and tokens
   - traveller bundle size budget (170 KB gzipped)
2. On merge to `main`: build Docker images, push to ECR, run `prisma migrate deploy` against staging, deploy to staging, run smoke tests.
3. Production deploy on a tagged release with manual approval. Migrations must be backward compatible (expand, then contract) so a rollback of the app does not need a database rollback.

### 14.4 Backups and recovery

- RPO: 5 minutes (point-in-time recovery). RTO: 4 hours.
- A restore to a scratch instance is tested monthly and the result is recorded.

---

## 15. Observability

- **Errors:** Sentry on web, API and worker, with release tracking.
- **Logs:** Structured JSON with Pino, shipped to CloudWatch, with a request ID passed from web to API to worker jobs.
- **Metrics and alerts:**
  - API 5xx rate above 2% for 5 minutes
  - p95 latency above 1.5 seconds on traveller endpoints
  - Paystack webhook failures or queue backlog above 50 jobs
  - Oldest unpublished `OutboxEvent` older than 2 minutes
  - Stale payment check finding payments that succeeded at Paystack without a webhook (more than 3 in a day)
  - Any open `ReconciliationItem` that is not MATCHED after 48 hours
  - Any `PAID_AFTER_EXPIRY_NO_SEAT` event
  - Refund FAILED
  - Hold sweeper finding more than 10 overdue holds in one run (means delayed jobs are failing)
  - Notification failure rate above 5% per channel
- **Uptime:** External checks on `/health` (API) and the home page every minute.

---

## 16. Testing strategy

| Level | Scope | Tools |
|---|---|---|
| Unit | Refund calculator, state machine transitions, price snapshotting, template rendering | Jest |
| Integration | Booking, payment and refund flows against real Postgres and Redis | Jest, Testcontainers |
| Concurrency | 50 parallel reservations for the last 3 seats: exactly 3 succeed, `seatsTaken` never exceeds capacity | Custom k6 or Jest script |
| Webhooks | Signature failure, duplicate events, out-of-order events, payment after expiry | Recorded Paystack fixtures |
| End to end | Full traveller journey on staging with Paystack test cards | Playwright |
| Access control | Every endpoint called with every role, including IDOR attempts on other users' bookings and documents | Jest matrix test |
| Load | 200 concurrent users browsing, 20 reservations per second for 2 minutes | k6 |
| Accessibility | Traveller routes | axe-core in Playwright |

The MVP acceptance criteria in PRD Section 12.1 each map to at least one automated end-to-end test.

---

## 17. Delivery plan

Estimated for a team of 1 backend, 1 frontend and a shared designer and QA.

| Sprint (2 weeks) | Backend | Frontend |
|---|---|---|
| 1 | Repo, CI with architecture checks, infra, Prisma schema, auth with OTP and refresh token families, users, audit and outbox modules | Design system, auth screens, onboarding |
| 2 | Operators, packages, cohorts, state machine, staff RBAC and MFA | Cohort list and detail, staff cohort management |
| 3 | Reservations, applications, seat concurrency, hold expiry jobs | Reserve and apply flows, booking page, application review screen |
| 4 | Paystack integration, subaccounts, webhooks, stale payment check, idempotency keys, receipts, offline payments | Terms and payment flow, receipt view, offline payment form |
| 5 | Documents (presigned upload, scan, review), stages, retention job | Checklist and upload with resume, staff queue, document review, operator portal |
| 6 | Refunds, reconciliation, notifications pipeline and templates, support | Refund screens, support inbox, template editor, in-app notices |
| 7 | Hardening: load and concurrency tests, pen test fixes, monitoring, production account, WAF, domains and region pinning | Performance pass, accessibility pass, end-to-end tests |
| 8 | Pilot cohort setup, operator onboarding, launch | UAT fixes, launch |

---

## 18. Dependencies and risks

| Risk or dependency | Impact | Mitigation |
|---|---|---|
| Pilot operator cannot open a Paystack subaccount | Split settlement fails, which breaks the no-holding-funds rule | Confirm in week 1. Fallback is Flutterwave split payments. Last resort is offline payment direct to the operator's account, recorded by admin |
| Refund recovery from operator share | Hajjly could be out of pocket on refunds | Operator agreement must cover refund recovery. Legal to draft before launch |
| Agent licensing (NAHCON or state requirements) | Launch blocker | Product owner to confirm in sprint 1 |
| WhatsApp template approval delays | Fewer WhatsApp updates at launch | Submit templates in sprint 3. SMS and email cover all essential messages |
| Shariah review of service fee and refund terms | Terms may change late | Fees and schedules are data, not code, so changes don't need a release |
| Data residency under NDPA | Hosting region decision | Get legal advice before provisioning production |
| Visa refusal handling | Disputes over refunds | Operator's visa refusal costs must be listed in package terms before publishing |

---

## 19. Open technical decisions

1. Paystack bearer: does Hajjly or the operator absorb processing fees? (Default: Hajjly.)
2. AWS region: `eu-west-1` or `af-south-1`.
3. Email provider: SES or Resend.
4. WhatsApp through Termii or directly through Meta Cloud API.
5. Refund four-eyes threshold amount.
6. Whether staged payments (P1) will use two separate Paystack transactions against the same booking (recommended, fits the current model with no schema change beyond a `kind` column on Payment).

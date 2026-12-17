# Hajjly: Architecture Strategy

**Version:** 1.1
**Date:** 17 December 2026
**Owner:** Yusuf Abdullahi Temidayo
**Status:** Production-ready (local verification complete)
**Related:** Hajjly_PRD.md (v1.1), Hajjly_TRD.md (v1.8), Hajjly_Milestones.md (v1.2)

> **v1.1 Architecture Update (17 Dec 2026):** Authentication uses Email+Password (`scrypt`) + local RS256 JWKS Google SSO for travellers and Email+Password+TOTP MFA for staff/operators (with Redis 5-attempt lockout). Cross-process correlation propagates `x-request-id` through `OutboxEvent` into BullMQ worker `RequestContext`. External provider adapters (`PaystackProvider`, `TermiiSmsProvider`) use circuit breakers + timeouts, error reporting uses PII-scrubbed Sentry envelopes, API contracts are checked via `docs/openapi.json` (`pnpm check:openapi`), and CI enforces desktop + mobile WCAG 2.1 AA accessibility via Playwright + `@axe-core/playwright`.

---

## 1. Purpose

The TRD says **what** we build: the stack, the schema and the endpoints. This document says **why the system is shaped the way it is**, which rules keep it safe as it grows, and how it should change from the pilot to Hajj season. Section 15 lists the changes this review made to the TRD (now v1.1).

---

## 2. Architectural drivers

These are ranked. When two of them pull in different directions, the higher one wins.

| Rank | Driver | Why it matters | What it forces in the design |
|---|---|---|---|
| 1 | **Never hold traveller funds** | A legal, regulatory and religious red line. If it is broken, the business is broken. | Split settlement at the provider. Every payment is tied to one booking. No balance entity anywhere. Checked automatically in CI. |
| 2 | **Seat counts are always correct** | Overselling a seat on a pilgrimage cannot be fixed by an apology. | One writer for seat counts, atomic conditional updates, and two independent ways of expiring holds. |
| 3 | **Identity documents stay confidential** | Passport scans and NIN are the most sensitive data we hold (NDPA 2023). | A separate encrypted store, short-lived access links, audited views and real deletion. |
| 4 | **Every action can be audited** | Disputes over refunds and visas will happen. | Append-only audit log written in the same transaction as the change. |
| 5 | **Works on slow mobile networks** | The traveller is on mid-range Android over Nigerian 4G. | Server-rendered pages, small JavaScript budget, resumable uploads. |
| 6 | **A two-engineer team can run it** | The team is small and has no dedicated ops person. | One deployable backend, managed services and boring technology. |
| 7 | **Providers can be replaced** | Paystack, Termii and Meta each carry pricing, policy or outage risk. | Adapters behind interfaces, so no provider types leak into the domain. |

---

## 3. Principles

1. **The provider holds the money and we hold the record.** Hajjly stores facts about payments, never stored value.
2. **One owner per piece of state.** Each table has exactly one module that writes to it. Other modules ask that module or react to its events.
3. **State changes only through state machines.** Booking, cohort, refund, document and stage statuses change through one `transition()` method per entity. Nothing else updates a status column.
4. **Change, audit and outbox in one transaction.** A state change, its audit row and its outgoing event either all commit or none do.
5. **The webhook is the source of truth, and every handler is idempotent.** Assume each external event arrives late, twice or out of order.
6. **Prices and terms are copied onto the booking when it is made.** A traveller is held to the terms they accepted, not the current ones.
7. **Policy lives in data, not code.** Fees, refund schedules, hold windows, checklists and templates are configuration, so a Shariah or legal change does not need a release.
8. **Deny by default.** Every endpoint declares its role and an ownership policy. A missing policy fails the build.
9. **Guardrails are tested, not just written down.** Each rule above has an automated check (Section 13).
10. **Build for the pilot and design for Hajj season.** Do not build scale we do not need yet, but do not make choices that block it.

---

## 4. Architectural style: a modular monolith

**Decision:** one NestJS codebase deployed as two processes (`api` and `worker`) over one PostgreSQL database, with hard internal module boundaries.

**Why not microservices:** the hardest guarantees (seat counts, payment against booking, audit) need ACID transactions that span bookings, cohorts, payments and audit. Splitting them would replace one database transaction with sagas and eventual consistency, which a two-person team should not have to run. The traffic does not need it either.

**What keeps it modular:**
- Each module exposes a public service interface and events, and keeps its repositories private.
- Import rules are enforced in CI with `dependency-cruiser` or ESLint boundaries (Section 5.2).
- Each module owns its own tables. Cross-module reads go through the owner's service or a read model, not through joins written in another module.

**When to split a module out** (any one of these is enough):
- It needs to scale very differently from the rest. Notifications during a Hajj-season broadcast are the likely first case.
- It needs a different security boundary. A document vault could become its own service with its own AWS account.
- A separate team takes ownership of it.

Because boundaries are already enforced, extracting a module later is a deployment change, not a rewrite.

---

## 5. System views

### 5.1 Context

```mermaid
flowchart LR
  T[Traveller<br/>mobile web] --> H
  O[Partner operator] --> H
  S[Hajjly agent / admin] --> H
  H((Hajjly platform))
  H <--> PS[Paystack<br/>payments, split, refunds]
  H -.-> FW[Flutterwave<br/>fallback, Phase 2]
  H --> TM[Termii<br/>SMS, OTP]
  H --> WA[WhatsApp Cloud API]
  H --> EM[SES / Resend<br/>email]
  H --> AWS[(AWS S3 + KMS<br/>documents)]
  H -.-> NS[Nusuk / operator systems<br/>Phase 3]
  PS -->|settles package price| OB[Operator bank account]
  PS -->|settles service fee only| HB[Hajjly bank account]
```

The two settlement arrows are the core of the design. Package money flows from the traveller through Paystack straight to the operator, and it never touches Hajjly's account.

### 5.2 Containers

```mermaid
flowchart TB
  subgraph Edge
    CF[CloudFront + WAF]
    VC[Vercel: Next.js web<br/>traveller / operator / staff]
  end
  subgraph AWS VPC
    ALB[Application Load Balancer]
    subgraph Private subnets
      API[api service<br/>NestJS, stateless, 2+ tasks]
      WK[worker service<br/>BullMQ processors + cron]
      CLAM[ClamAV sidecar]
      PG[(PostgreSQL 16<br/>Multi-AZ)]
      RD[(Redis 7<br/>queues, locks, OTP, rate limits)]
    end
  end
  S3D[(S3 documents<br/>SSE-KMS, private)]
  S3R[(S3 receipts)]
  S3P[(S3 public images)]

  VC -->|HTTPS JSON, cookies| CF --> ALB --> API
  API --> PG
  API --> RD
  WK --> PG
  WK --> RD
  WK --> CLAM
  API -->|presign only| S3D
  VC -.->|direct upload via presigned URL| S3D
  WK --> S3D
  WK --> S3R
  CF --> S3P
```

| Container | Responsibility | Scales on | State |
|---|---|---|---|
| web (Vercel) | Server-rendered pages, three route groups, no business rules | Vercel, automatic | None |
| api | HTTP, validation, auth, commands, webhook intake | CPU, 2 to 6 tasks | None |
| worker | Queues, cron, outbox relay, PDFs, scans, reconciliation | Queue depth, 1 to 4 tasks | None |
| PostgreSQL | System of record | Vertical first, read replica later | All business data |
| Redis | Queues, locks, OTP, rate limits, idempotency keys | Vertical | Short-lived only, and nothing that cannot be rebuilt |
| S3 | Documents, receipts, public images | Managed | Files |

**Rule:** Redis is never the only copy of anything that matters. Holds expire through the database sweeper even if Redis is wiped, and outbox rows are re-queued from Postgres.

### 5.3 Modules and bounded contexts

The TRD's 16 modules are grouped into seven contexts with one-way dependencies.

```mermaid
flowchart TB
  subgraph Platform
    AUD[audit]
    INT[integrations<br/>provider adapters]
    OUT[outbox]
  end
  subgraph Identity
    AUTH[auth]
    USR[users]
  end
  subgraph Catalogue
    OPR[operators]
    PKG[packages]
    COH[cohorts]
  end
  subgraph Booking
    APP[applications]
    BKG[bookings]
  end
  subgraph Money
    PAY[payments]
    REF[refunds]
    REC[reconciliation]
  end
  subgraph Fulfilment
    DOC[documents]
    STG[stages]
  end
  subgraph Engagement
    NOT[notifications]
    SUP[support]
    RPT[reports]
  end

  Booking --> Catalogue
  Booking --> Identity
  Money --> Booking
  Fulfilment --> Booking
  Engagement -.->|events only| Booking
  Engagement -.->|events only| Money
  Engagement -.->|events only| Fulfilment
```

**Dependency rules (enforced in CI):**

| Rule | Reason |
|---|---|
| Everything may use Platform. Platform uses nothing. | Shared infrastructure stays free of domain logic. |
| Only `cohorts` writes `seatsTaken` and `seatsPaid`. Bookings calls `CohortSeats.claim()` and `release()` inside its transaction. | One writer for seat counts (driver 2). |
| Only Money writes `Payment` and `Refund`. Money moves a booking to PAID by calling `BookingService.transition()`, never by updating the row. | Money stays separate from booking logic, and the booking state machine stays the only gate. |
| Engagement only reacts to events. It never calls domain services to change state. | Notifications and support can be split out later without touching the core. |
| Only `integrations` imports a provider SDK (Paystack, Termii, AWS). | Providers can be replaced (driver 7). |
| Reports reads through views or a read replica, never through domain repositories. | Analytics queries cannot lock the booking tables. |

---

## 6. Data architecture

### 6.1 Ownership

| Context | Owns tables |
|---|---|
| Identity | User, Consent, RefreshToken*, OtpChallenge (Redis) |
| Catalogue | Operator, Package, Cohort |
| Booking | Application, Booking |
| Money | Payment, Refund, ReconciliationRun*, ReconciliationItem* |
| Fulfilment | Document, StageEvent |
| Engagement | SupportThread, Message, NotificationTemplate, Notification |
| Platform | AuditLog, OutboxEvent*, IdempotencyKey* |

\* Added to the TRD schema in v1.1. See Section 15.

### 6.2 Consistency strategy

| Concern | Strategy |
|---|---|
| Seat counts | Strong. A conditional `UPDATE ... WHERE seatsTaken < capacity` takes the row lock, in the same transaction as the booking insert. |
| Booking to payment | Strong. The payment webhook handler locks the booking with `SELECT ... FOR UPDATE` and updates Payment and Booking together. |
| Domain events to notifications, PDFs and analytics | Eventual, through a **transactional outbox**. The event row commits with the change, and the relay publishes it to BullMQ at least once. Consumers are idempotent. |
| Hajjly records versus Paystack | Eventual, settled by the nightly reconciliation. Mismatches become work items for staff and are never auto-corrected. |
| Cohort page cache versus live seats | Cohort pages are cached for 60 seconds, and the seat count is always fetched live. |

**Why an outbox:** the TRD emits events in memory through `EventEmitter2` after the commit. If the process crashes between the commit and the enqueue, a "payment received" message or a receipt is silently lost. With the outbox, the change and the message commit together.

### 6.3 Money rules

- Integer kobo (`BIGINT`), always paired with a currency. API responses send amounts as strings.
- `Payment.bookingId` is `NOT NULL`. There is no table with a running total per user.
- Amounts are calculated only in `packages` (price at publish time) and `refunds` (`RefundCalculator`). Both are pure functions with full unit test coverage.
- Every refund stores a `calculation` JSON explaining which rule applied. It is shown to staff and used in disputes.

### 6.4 Data classification

| Class | Examples | Storage | Who can access |
|---|---|---|---|
| Restricted | Passport scans, NIN, MFA secrets | S3 with SSE-KMS, or envelope-encrypted columns | Owner, assigned staff, and the booked operator once PAID. Every view is audited. |
| Confidential | Name, phone, email, booking and payment records | RDS encrypted at rest | Role and ownership policies |
| Internal | Templates, cohort drafts, reconciliation | RDS | Staff |
| Public | Published cohorts, package summaries, images | RDS and CloudFront | Anyone |

Restricted data never appears in logs (Pino redaction), analytics events or error reports (Sentry `beforeSend` scrubbing).

---

## 7. Critical flows

### 7.1 Reserve, pay and settle

```mermaid
sequenceDiagram
  participant T as Traveller
  participant API
  participant DB as Postgres
  participant Q as Outbox / BullMQ
  participant PS as Paystack
  participant W as Worker

  T->>API: POST /cohorts/:id/reservations
  API->>DB: TX: claim seat (conditional UPDATE), insert Booking HELD,<br/>snapshot price and terms, audit, outbox(booking.held)
  API-->>T: 201 HELD, expires at X
  Q->>W: schedule expire-hold and reminders

  T->>API: POST /bookings/:id/payments (Idempotency-Key)
  API->>DB: check HELD, terms accepted, more than 10 min left. Insert Payment INITIATED
  API->>PS: initialize(amount, subaccount, transaction_charge = fee)
  API-->>T: checkout URL
  T->>PS: pays

  PS->>API: webhook charge.success
  API->>API: verify HMAC signature, enqueue, return 200
  W->>PS: verify(reference): amount, currency, reference match
  W->>DB: TX: lock booking, Payment SUCCESS, Booking PAID,<br/>seatsPaid + 1, audit, outbox(payment.succeeded)
  Q->>W: receipt PDF, notifications, analytics
  PS-->>PS: settle package price to operator, service fee to Hajjly
```

### 7.2 Other flows (design notes)

- **Hold expiry:** a delayed job and a 5-minute sweeper both call the same idempotent `expireHold(bookingId)`, which re-checks the status under lock.
- **Payment after expiry:** re-claim a seat if one is free. If none is, mark the booking CANCELLED with `PAID_AFTER_EXPIRY_NO_SEAT`, create an automatic 100% refund and page an admin.
- **Cohort cancellation:** one command sets the cohort to CANCELLED and writes a `cohort.cancelled` outbox event. A worker fans out one job per booking, each idempotent on `(cohortId, bookingId)`, so a crash halfway through resumes cleanly.
- **Document upload:** the browser uploads directly to S3, so the API never streams file bytes. The API issues presigned URLs, checks the object on completion, and hands it to the worker for the malware scan and EXIF stripping.

---

## 8. Asynchronous processing

| Queue | Producer | Retries | Idempotency key | On final failure |
|---|---|---|---|---|
| `outbox.relay` (poller, every 1 s) | Outbox table | Unlimited (row stays unsent) | Outbox ID | Alert if the oldest unsent row is over 2 minutes old |
| `booking.expire-hold` | booking.held | 5 | Booking ID | The sweeper catches it |
| `booking.reminder` | booking.held | 3 | `bookingId:offset` | Logged |
| `payments.process-webhook` | Webhook intake | 8, exponential | Provider reference | Dead-letter queue and alert |
| `refunds.execute` | refund.approved | 5 | Refund ID | Refund FAILED and alert |
| `cohort.cancel-fanout` | cohort.cancelled | 5 per booking | `cohortId:bookingId` | Dead-letter queue and alert |
| `documents.scan` | document.received | 3 | Document ID | NEEDS_FIXING and alert |
| `notifications.send` | All domain events | 5, exponential | Notification ID | SMS falls back to email for essential messages |
| `receipts.render` | payment.succeeded | 5 | Payment ID | Alert. The traveller can download the receipt later. |
| Cron: hold sweeper | Every 5 min | — | — | Alert if it finds more than 10 overdue holds |
| Cron: cohort deadlines and status | Hourly | — | — | Alert |
| Cron: reconciliation | Nightly | 3 | Run date | Alert |
| Cron: document retention | Daily | 3 | Document ID | Alert |

Every job handler starts by re-reading state under lock and exiting if the work is already done. Being safe to retry is a requirement, not an optimisation.

---

## 9. Security architecture

### 9.1 Trust zones

| Zone | Contents | Controls |
|---|---|---|
| Public internet | Browsers, Paystack, Termii and Meta webhooks | TLS 1.2+, WAF managed rules, rate limits |
| Edge | Vercel, CloudFront, ALB | WAF IP set allow-list on `/webhooks/paystack`, CSP and HSTS |
| Application | api and worker tasks | Private subnets, task IAM roles, no inbound access except from the ALB |
| Data | RDS, Redis, S3, KMS | No public endpoints. KMS decrypt only for the api and worker roles. S3 Block Public Access. |
| Admin | Terraform and break-glass database access | SSO with MFA, access through SSM Session Manager only, every session logged |

### 9.2 Identity and access

- Three audiences (traveller, operator, staff), each with its own session lifetime and MFA rules (TRD 9.1).
- **Domains:** serve the web app on `hajjly.com` (or `app.hajjly.com`) and the API on `api.hajjly.com`. They are then the same site, so `SameSite=Lax` cookies work across Vercel and AWS without third-party cookies.
- Authorisation happens in two layers: a role guard on the route, then an ownership policy on the resource. A CI test calls every endpoint as every role, including attempts to read other users' bookings and documents by ID.

### 9.3 Keys

| Key | Purpose | Rotation |
|---|---|---|
| KMS `documents` | S3 SSE for documents and receipts | Automatic yearly |
| KMS `app-fields` | Envelope encryption for MFA secrets, NIN and group invite URLs | Automatic yearly, with re-encryption on read |
| Paystack secret | API calls and webhook HMAC | Secrets Manager, rotated on staff change |
| JWT signing | Access tokens | Every 90 days, two keys valid during the overlap |

---

## 10. Infrastructure and deployment

- **Region:** pick `eu-west-1` or `af-south-1` by measuring latency from Lagos and Abuja and taking NDPA legal advice. Do not assume Cape Town is closer: traffic from Lagos often routes faster to Europe. **Put Vercel's function region next to the API region** so server-side rendering does not cross continents on every request.
- **Environments:** local (Docker Compose with LocalStack), staging (same layout, smaller instances, Paystack test keys) and production. Each is a separate Terraform workspace. Production goes in its own AWS account.
- **Releases:** expand-then-contract migrations. The API is deployed with rolling updates. Workers drain before stopping (BullMQ graceful shutdown) so a deploy never kills a payment job halfway.
- **Feature flags:** a simple database-backed flag table for risky switches such as the hold extension and Flutterwave routing. No third-party flag service at this size.

---

## 11. Reliability and failure modes

| Failure | Effect | Designed response |
|---|---|---|
| Paystack is down | Travellers cannot pay | Payment page shows a clear retry message. Admin can extend holds for the cohort in bulk. The Flutterwave adapter is the Phase 2 failover. |
| Paystack webhook lost | Booking stuck in HELD after a real payment | The callback page asks the API to verify the reference. A job every 15 minutes verifies INITIATED payments older than 10 minutes. Nightly reconciliation catches anything left. |
| Redis wiped | Delayed jobs and OTPs lost | The sweeper expires holds from Postgres. Outbox rows are re-queued. Users request a new OTP. AOF persistence makes this rare. |
| Worker crashes mid-job | Job half done | Handlers are idempotent and BullMQ retries. Cohort cancellation resumes from where it stopped. |
| API crashes after commit | Event not queued | Not possible with the outbox: the event committed with the change. |
| SMS provider down | OTP and essential messages fail | Email OTP is offered. Essential messages fall back to email. |
| S3 or KMS unavailable | Uploads and views fail | Uploads retry on the client. Bookings and payments keep working. |
| Database failover | 30 to 120 seconds of errors | Multi-AZ RDS. Prisma retries on connection errors. Holds are not extended automatically, so admin reviews any that expired during the outage. |
| Region outage | Full outage | Accepted for the MVP (RTO 4 hours, restore from snapshot in another region). Revisit before Hajj season. |

**Targets:** 99.5% uptime for the MVP, RPO 5 minutes, RTO 4 hours.

---

## 12. Scaling path

| Stage | Load assumption | Architecture | Trigger to move on |
|---|---|---|---|
| **1. Pilot** | 1 to 3 cohorts, fewer than 2,000 users | As described above. Smallest RDS Multi-AZ, 2 API tasks, 1 worker | Over 10 open cohorts, or p95 latency above 800 ms |
| **2. Growth** | 10 to 50 cohorts, 10,000 to 50,000 users, several operators | Add an RDS read replica for staff queues and reports. Autoscale workers on queue depth. CDN-cache cohort pages per slug. Notification sending gets its own worker pool. | Hajj season planned, or bursts of 50+ reservations per second |
| **3. Season peak** | Hajj or Ramadan Umrah launches with hundreds of people trying to book at once | Waiting room in front of reservations (a Redis token queue that admits N per second). Pre-warmed API tasks. Notifications possibly a separate service. Read-heavy pages fully static. | Multiple countries or currencies |
| **4. Multi-market** | Diaspora markets | Currency on every money column (already there). Per-market payment providers through the adapter. Region-specific data residency, possibly separate deployments per market. | — |

The cohort row lock is the deliberate bottleneck, and it is per cohort, so different cohorts do not block each other. A single hot cohort can take a few hundred claims per second, well above any realistic seat count. The waiting room in stage 3 protects the user experience, not the database.

---

## 13. Fitness functions (architecture checks in CI)

| Guarantee | Automated check |
|---|---|
| No custody of funds | Schema lint rejects `wallet`, `balance`, `savings`, `stored_value`, `topup`. A test asserts that `Payment.bookingId` is NOT NULL. |
| Module boundaries | `dependency-cruiser` rules from Section 5.3 |
| Status changes only through state machines | Lint rule: no `status:` in a Prisma `update` outside `*.state-machine.ts` |
| Seats never oversold | Concurrency test: 50 parallel claims for 3 seats |
| Access control | Matrix test of every endpoint against every role, including IDOR cases |
| Audit coverage | Every state-machine transition test also asserts an AuditLog row |
| Idempotent handlers | Each queue handler test runs the job twice and asserts one effect |
| No sensitive data in logs | A test logs a fixture with a passport number and NIN and asserts they are redacted |
| Performance budget | Bundle size check (170 KB traveller JS) and Lighthouse CI on cohort pages |
| Provider isolation | Lint: provider SDK imports allowed only in `integrations/` |

---

## 14. Evolution (Phase 2 and 3)

| Future need | Why the current design is ready for it |
|---|---|
| Native apps | All logic is behind `/api/v1`. Add bearer-token auth alongside cookies. Push notifications become another channel adapter. |
| Flutterwave fallback | Implement the `PaymentProvider` interface and add `provider` routing per operator. `Payment.provider` already exists. |
| Staged payments (P-08) | Several `Payment` rows per booking with a `kind` (DEPOSIT or FINAL; never "balance", which the schema lint rejects). The booking stays HELD until fully paid, or a new `PARTIALLY_PAID` status is added. Still no balance entity, since each payment belongs to its booking. |
| Waitlists and transfers | New `WaitlistEntry` table owned by Booking. A seat release triggers an outbox event that offers the seat to the next person in line. |
| Reports | A read replica and SQL views first. A warehouse only if needed. |
| Nusuk and operator integrations | A new adapter in `integrations`. Stage updates arrive as events into the `stages` module, the same way as manual updates. |
| Hajj cohorts | Same cohort model. Add quota fields and extra checklist items as package data. |
| More languages | Templates keyed by `(key, channel, locale)`. Next.js i18n routing. |

---

## 15. Changes made to the TRD

All nine changes below were applied in TRD v1.1 and scheduled in Milestones v1.1.

| # | Change | Reason |
|---|---|---|
| 1 | Add `OutboxEvent` and a relay worker. Replace post-commit `EventEmitter2` publishing. | Events (receipts, notifications) cannot be lost on a crash. |
| 2 | Add a `RefreshToken` model (hash, family ID, expiry, revokedAt). | The TRD describes token families but the schema has no table for them. |
| 3 | Add `ReconciliationRun` and `ReconciliationItem` models. | Referenced in TRD 7.7 but missing from the schema. |
| 4 | Store `IdempotencyKey` in Postgres for payment and refund endpoints, with Redis as a cache in front. | The idempotency record must survive Redis loss for money operations. |
| 5 | Add a job that verifies stale INITIATED payments every 15 minutes. | Catches lost webhooks within minutes instead of overnight. |
| 6 | Enforce the webhook IP allow-list with an AWS WAF rule on the webhook path, not at the ALB. | The ALB is public for browser traffic and has no per-path IP filtering. |
| 7 | Serve the API on a subdomain of the web domain and pin the Vercel function region to the API region. | Cookies work as the same site, and server-side rendering stays fast. |
| 8 | Add module boundary checks and the other fitness functions (Section 13) to the CI pipeline in TRD 14.3. | Rules that are not tested drift. |
| 9 | Run the production AWS account separately from staging. | Limits the damage of a staging credential leak. |

---

## 16. Decision log

| ID | Decision | Status |
|---|---|---|
| ADR-001 | Modular monolith with api and worker processes on one database | Accepted |
| ADR-002 | Split settlement through Paystack subaccounts. Hajjly receives only the service fee. | Accepted (depends on the pilot operator subaccount) |
| ADR-003 | Seat claims by conditional UPDATE on the cohort row, not by Redis locks | Accepted |
| ADR-004 | Transactional outbox for all domain events | Accepted (TRD v1.1) |
| ADR-005 | Direct-to-S3 presigned uploads with multipart upload for large files | Accepted |
| ADR-006 | Web on Vercel, backend on AWS ECS Fargate | Accepted. Revisit if cross-cloud latency fails the 3-second target. |
| ADR-007 | Policy (fees, refunds, holds, checklists, templates) stored as data | Accepted |
| ADR-008 | AWS region | Open: `eu-west-1` or `af-south-1` |
| ADR-009 | Paystack fee bearer | Open: Hajjly by default |
| ADR-010 | WhatsApp through Termii or directly through the Meta Cloud API | Open |
| ADR-011 | Waiting room for peak launches | Deferred to stage 3 |

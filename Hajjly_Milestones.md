# Hajjly: Delivery Milestones

**Version:** 1.1
**Date:** 4 December 2026
**Owner:** Yusuf Abdullahi Temidayo
**Status:** Draft for product owner and engineering review
**Related:** Hajjly_PRD.md (v1.1), Hajjly_TRD.md (v1.1), Hajjly_Architecture.md (v1.0)

**Changes in 1.1:** added the TRD 1.1 architecture items (outbox, refresh token families, idempotency keys, stale payment check, reconciliation models, WAF, domains and region pinning, separate production account, CI architecture checks) to M1, M4, M6 and M7.

---

## 1. How to read this

- Milestones follow the eight two-week sprints in TRD Section 17 (1 backend, 1 frontend, shared design and QA). Week numbers count from the sprint 1 start date, which is still to be set.
- Each milestone has a **demo** (what we show at the end) and **exit criteria** (what must be true to close it). A milestone is not closed until every exit criterion is met on staging.
- Requirement IDs (T-, O-, A-, P-) come from the PRD. "AC" numbers are the MVP acceptance criteria in PRD Section 12.1.
- Business decisions that block engineering are listed as **gates** on the milestone that needs them.

## 2. Summary

| #   | Milestone                  | Ends                   | Main outcome                                                       | MVP acceptance criteria closed |
| --- | -------------------------- | ---------------------- | ------------------------------------------------------------------ | ------------------------------ |
| M0  | Decisions and dependencies | Week 2                 | Pilot operator, payment route and licensing confirmed              | None (enables all)             |
| M1  | Platform foundation        | Week 2                 | A user can sign up with a one-time code on staging                 | None                           |
| M2  | Cohort catalogue           | Week 4                 | Admin publishes a cohort; travellers can browse it                 | None                           |
| M3  | Booking engine             | Week 6                 | Seats can be held, applied for, expired and released correctly     | AC1, AC3, AC7                  |
| M4  | Payments                   | Week 8                 | A held seat can be paid for, split to the operator, with a receipt | AC2                            |
| M5  | Documents and tracking     | Week 10                | Documents flow from traveller to agent to operator                 | AC4, AC5, AC6                  |
| M6  | MVP feature complete       | Week 12                | Refunds, reconciliation, notifications and support work            | AC8, AC9                       |
| M7  | Launch readiness           | Week 14                | Security, load and end-to-end tests pass                           | AC10, AC11                     |
| M8  | Pilot launch               | Week 16                | Production live with the pilot cohort open for booking             | MVP accepted                   |
| M9  | Pilot close-out            | Pilot return + 90 days | Pilot cohort travelled and returned; metrics reported              | —                              |
| M10 | Phase 2                    | To plan after M9       | P1 scope                                                           | —                              |
| M11 | Phase 3                    | To plan after M10      | P2 scope                                                           | —                              |

---

## 3. Milestones

### M0. Decisions and dependencies (runs alongside sprint 1, ends week 2)

Business and legal items that engineering cannot settle but will be blocked by. Owner: product owner.

| Item                                                                                                                 | Needed by                               | Source             |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------ |
| Pilot operator named, and confirmed able to open a Paystack subaccount                                               | Week 2 (hard), M4 at the latest         | PRD Q2, TRD risk 1 |
| Agent licensing route (NAHCON or state board) confirmed                                                              | Week 2                                  | PRD Q5, TRD risk 3 |
| Product owner sign-off on PRD Section 14 assumptions (fee, hold windows, WhatsApp group, retention, refund defaults) | Week 2                                  | PRD 14             |
| AWS region chosen after legal advice on NDPA data residency                                                          | Week 2 (before production provisioning) | TRD 19.2, risk 6   |
| Pilot cohort details: month, community, capacity, minimum size, payment deadline                                     | Week 4 (M2)                             | PRD Q4, Q7         |
| Paystack fee bearer decided                                                                                          | Week 6 (before M4 build)                | TRD 19.1           |
| Refund four-eyes threshold set                                                                                       | Week 10 (before M6 build)               | TRD 19.5           |
| Operator agreement drafted, including refund recovery from operator share                                            | Week 12                                 | TRD risk 2         |
| Shariah review of service fee and refund terms booked                                                                | Week 12                                 | PRD Q6             |
| Staged payments (P-08): yes or no for Phase 2                                                                        | Before M10 planning                     | PRD Q1             |

**Exit:** the first four rows are answered in writing. If the pilot operator cannot open a subaccount, the Flutterwave fallback or offline-payment route is chosen now, not in sprint 4.

### M1. Platform foundation (sprint 1, ends week 2)

**Status (4 Dec 2026):** code complete locally; every exit criterion below that can be checked without an AWS account passes. Remaining: apply Terraform to the staging account, set the deploy variables, and confirm the Termii request format against a real account. The Termii SMS adapter moved forward from M6 because staging refuses the development SMS logger.

**Scope**

- Monorepo (pnpm, Turborepo), shared Zod package, lint and TypeScript presets.
- CI on GitHub Actions: lint, type check, tests, build, and the schema lint that fails on `wallet|balance|savings|stored_value|topup`.
- Architecture checks in CI (TRD 14.3): module boundaries with `dependency-cruiser`, no status updates outside state machines, provider SDKs only in `integrations/`, log redaction test.
- Terraform for staging: VPC, ECS, RDS, ElastiCache, S3 and KMS. Local Docker Compose stack.
- Full MVP Prisma schema including `RefreshToken`, `OutboxEvent` and `IdempotencyKey`; partial unique index on active bookings; check constraints; append-only `AuditLog` (grants revoked plus trigger).
- Outbox module and relay worker, so every later module writes events through it from day one.
- Traveller OTP sign-in by phone and email, JWT and rotating refresh tokens with family revocation on reuse, rate limits.
- Users, profile and consent records. Audit module.
- Design system, sign-in and onboarding screens.

**Requirements:** T-01, T-02, A-01 (audit log part).

**Demo:** a new user signs up on staging with a phone code, completes a profile and accepts the privacy notice.

**Exit criteria**

- [ ] Merge to `main` deploys to staging automatically.
- [ ] Schema lint blocks a test PR that adds a `balance` column.
- [ ] An `UPDATE` or `DELETE` on `AuditLog` fails at the database.
- [ ] OTP limits work: 5 attempts, 10-minute expiry, 60-second resend.
- [ ] Reusing a rotated refresh token revokes the whole token family.
- [ ] A test PR that imports a repository across module boundaries fails CI.
- [ ] An event written to the outbox is delivered to its queue after the API process is killed straight after the commit.

### M2. Cohort catalogue (sprint 2, ends week 4)

**Status (5 Dec 2026):** built and tested locally. All four exit criteria pass in automated tests, and the demo runs end to end in `test/catalogue.e2e.spec.ts`. Gate still open: real pilot cohort details; local development uses labelled SAMPLE seed data (`pnpm --filter @hajjly/api seed:dev`).

**Scope**

- Operator onboarding record (licence, contacts, status). Paystack subaccount creation can be stubbed until M4.
- Packages with inclusions, price, service fee, terms, refund schedule and document checklist.
- Operator proposes departures; admin creates, edits and publishes cohorts.
- Cohort state machine (DRAFT to OPEN, FULL and back) through one transition service with audit.
- Staff and operator sign-in with TOTP MFA; role guards and ownership policies.
- Cohort list with filters and cohort detail page (server-rendered, live seat count).

**Requirements:** O-01, O-02, O-03, A-01, A-02, A-09 (partial), T-03, T-04.

**Demo:** admin onboards a test operator, the operator creates a package and proposes a departure, admin publishes it, and a traveller finds it by month and community and reads the full price and refund terms.

**Exit criteria**

- [ ] Publishing is refused if package, dates, deadlines or an active operator are missing.
- [ ] Operators can only see and edit their own packages and cohorts.
- [ ] Staff and operator accounts cannot sign in without MFA.
- [ ] Cohort detail shows package price, service fee and total before any action button.

**Gate:** pilot cohort details (M0) so the pilot can be modelled as seed data.

### M3. Booking engine (sprint 3, ends week 6)

**Status (5 Dec 2026):** built and tested locally. All four exit criteria pass in automated tests (`test/booking.e2e.spec.ts`): 50 parallel reservations for 3 seats give exactly 3 holds; the sweeper expires holds with Redis unreachable; one active booking per cohort; sign-up to decision end to end. Still to do outside the code: submit the WhatsApp utility templates to Meta (needs the WhatsApp Business account).

**Scope**

- Reserve a seat on an Open cohort with the atomic conditional update (TRD 6.1). Price, fee, refund schedule and terms version copied onto the booking.
- Apply to a community cohort; agent approves, declines or waitlists. Approval only succeeds if a seat is free, otherwise waitlist.
- Hold expiry: delayed BullMQ job plus 5-minute sweeper. FULL flips back to OPEN when a seat frees.
- Hold reminders at 24 hours and 2 hours before expiry (sending can use a stub until M6).
- Traveller reserve and apply flows, booking page, staff application review screen.
- Submit WhatsApp utility templates to Meta for approval (TRD risk 4).

**Requirements:** T-05, T-06, A-03, P-03.

**Demo:** two browsers race for the last seat and one gets "cohort full"; a held seat left unpaid expires and the seat count goes back up.

**Exit criteria**

- [ ] Concurrency test: 50 parallel reservations for the last 3 seats, exactly 3 succeed, `seatsTaken` never exceeds capacity. (AC7)
- [ ] Killing Redis mid-hold still results in expiry via the sweeper. (AC3)
- [ ] A user cannot hold two active bookings in the same cohort.
- [ ] Sign up, find the cohort, reserve or apply and receive a decision works end to end. (AC1)

### M4. Payments (sprint 4, ends week 8)

**Status (5 Dec 2026):** built and tested locally against a fake Paystack server (`test/payments.e2e.spec.ts`) and real S3 on LocalStack. Passing: webhook fixtures (bad signature, duplicate, out of order, payment after expiry), 10-minute payment window, offline payment exact-amount rule, stale check with webhooks off, idempotency keys. **Pending:** split settlement on Paystack test mode with a real subaccount, which needs test keys and the pilot operator's bank details (gate).

**Scope**

- `PaymentProvider` interface and `PaystackProvider`.
- Operator subaccount creation during onboarding; publishing requires a subaccount.
- Terms acceptance, payment initialise with subaccount and flat `transaction_charge` for the service fee.
- Webhook endpoint: signature check, verify call, idempotent queued processing. (The production IP allow-list is an AWS WAF rule, set up in M7.)
- `Idempotency-Key` handling on payment and offline payment endpoints, stored in the `IdempotencyKey` table.
- Stale payment check every 15 minutes for payments still INITIATED, plus verify from the callback page.
- Payment-after-expiry handling (re-claim seat or auto-refund and alert).
- Receipt numbering, PDF generation, S3 storage and email.
- Admin offline payment with proof upload.
- Payment page, callback status page, receipt view, offline payment form.

**Requirements:** T-07, P-01, P-02, P-04, P-05, A-08 (recording part).

**Demo:** a traveller pays with a Paystack test card; the booking turns PAID, the receipt arrives, and the Paystack dashboard shows the package price in the operator subaccount and only the service fee in Hajjly's account.

**Exit criteria**

- [ ] Split settlement verified on Paystack test mode with real subaccount setup. (AC2)
- [ ] Webhook fixtures pass: bad signature, duplicate, out of order, payment after expiry.
- [ ] Payment cannot be started with less than 10 minutes left on the hold.
- [ ] With webhooks switched off, a successful test payment still turns the booking PAID within 15 minutes through the stale payment check.
- [ ] Sending the same payment request twice with one `Idempotency-Key` creates one Payment. A different body with the same key is rejected.
- [ ] Offline payment only moves a booking to PAID when the amount equals the total.

**Gate:** pilot operator subaccount route confirmed (M0). Fee bearer decided.

### M5. Documents and tracking (sprint 5, ends week 10)

**Status (15 Dec 2026):** built and tested locally (`test/fulfilment.e2e.spec.ts`, 11 tests). All five exit criteria pass in tests. The pipeline was also run once against the real API and worker with S3 on LocalStack: browser-style POST and multipart upload with CORS, resume after a dropped part, worker scan through the outbox, EXIF removed. The ClamAV client was checked against a real ClamAV 1.4 (Debian image): EICAR detected, including 7 MB into a ZIP. **Pending:** the demo on a throttled connection in a real browser (the upload screens have not been clicked through yet), and staging.

**Scope**

- Checklist per package; presigned uploads (multipart with retry above 5 MB); completion check with SHA-256.
- Malware scan and EXIF stripping in the worker.
- Short-lived view URLs, audit on every view; operators see documents only for PAID bookings in their cohorts.
- Staff document review (Approved or Needs fixing with reason) and the application queue.
- Stage tracker with agent and operator stage permissions; `StageEvent` history.
- Operator portal: bookings per cohort, stage updates, booking rejection, manifest download.
- Cohort group invite link shown to PAID travellers only.
- Retention job (deletes documents 90 days after return, skipping open refunds or support threads).

**Requirements:** T-08, T-09, T-10, A-04, A-05, O-04, O-05, O-06.

**Demo:** a paid traveller uploads all documents on a throttled connection, an agent rejects one, the traveller fixes it, the agent sends the booking to the operator, and the operator downloads the manifest and marks the visa approved.

**Exit criteria**

- [ ] Upload resumes after a dropped connection. (AC4)
- [ ] Agent queue shows stage, missing documents and next action for every traveller. (AC5)
- [ ] Operator can view bookings, download the manifest and update stages for their cohort only. (AC6)
- [ ] `SENT_TO_OPERATOR` is refused while any required document is not approved.
- [ ] IDOR tests on documents pass for every role.

### M6. MVP feature complete (sprint 6, ends week 12)

**Status (15 Dec 2026):** built and tested locally. Test suites: `refunds.e2e.spec.ts` (9), `notifications.e2e.spec.ts` (7), `reconciliation.e2e.spec.ts` (2), `support.e2e.spec.ts` (1), plus refund calculator and template unit tests. Every exit criterion passes in tests against a fake Paystack server:

- AC8: a refund tracked to COMPLETED, and a FAILED refund alerting admin.
- AC9: every P0 trigger, produced by the real flows.
- A template edit is used for the next message.
- Re-running reconciliation does not duplicate, and an altered amount shows as AMOUNT_MISMATCH.
- A redelivered event sends nothing new.

The notification pipeline was also run against the real API and worker (SMS and WhatsApp logged, email in MailHog, in-app).

**Pending:**

- Paystack test mode: refunds, refund webhooks and the listing endpoints. Field names were written from the documentation and are flagged in the code.
- Termii delivery report format.
- Meta template approval and WhatsApp Cloud API credentials.
- The four-eyes threshold (gate). The default 0 makes a second admin approve every refund.
- The refund recovery clause in the operator agreement (gate).

**Scope**

- Refund calculator from the booking's schedule snapshot, four-eyes approval above threshold, Paystack refund call and webhook status.
- Cohort cancellation job: 100% refunds for PAID bookings, cancel HELD bookings. Confirm and cancel at payment deadline.
- Nightly reconciliation of transactions, refunds and settlements into `ReconciliationRun` and `ReconciliationItem`; staff view to resolve items with a note.
- Notification pipeline fed from the outbox: dispatcher that skips events it has already handled, per-channel workers, retries, SMS-to-email fallback for essentials, delivery webhooks.
- All P0 notification triggers wired. Template editor with preview and whitelisted variables. In-app notices and channel preferences.
- Support threads for travellers; staff inbox with assignment and status.

**Requirements:** T-11, A-06, A-07, A-08, A-10, P-06, P-07, all P0 notification triggers.

**Demo:** admin cancels the test cohort; every paid traveller gets a refund that completes in Paystack test mode and is told by SMS, email and WhatsApp; the next morning reconciliation shows every payment and refund matched.

**Exit criteria**

- [ ] A refund can be initiated and tracked to COMPLETED, and a FAILED refund alerts admin. (AC8)
- [ ] Every P0 trigger in PRD Section 9 sends on its channels, verified by test. (AC9)
- [ ] Admin edits a template and the next message uses it without a deploy.
- [ ] Re-running reconciliation for the same night does not create duplicate runs, and a deliberately altered payment amount shows as AMOUNT_MISMATCH.
- [ ] Publishing the same outbox event twice sends one message.
- [ ] Feature freeze: no new MVP scope after this point.

**Gate:** four-eyes threshold set. Operator agreement covering refund recovery in draft.

### M7. Launch readiness (sprint 7, ends week 14)

**Status (17 Dec 2026):** local engineering deliverables built and validated:

- **Terraform (`waf.tf`, `cdn.tf`, `monitoring.tf`)**: AWS WAFv2 on the ALB (Paystack webhook IP allow-list enforced in production, auth & general rate limits, AWS managed rules), CloudFront CDN with OAC for public cohort images, optional Route 53 alias, and CloudWatch alarms + SNS topic covering every TRD Section 15 alert. Validated with `terraform validate` on both `staging` and `production`.
- **Production deploy workflow**: `.github/workflows/deploy-production.yml` for tagged `v*` releases with manual approval via the `production` GitHub environment.
- **Worker observability**: `OpsMonitorService` checks outbox lag (>2m), BullMQ queue backlog (>50), overdue reconciliation items (>48h), and per-channel notification failure rates (>5%), plus `WEBHOOK_FAILURE` logging in `MoneyWorker` and optional `SENTRY_DSN` config. Verified in `test/observability.e2e.spec.ts`.
- **AC10 & web hardening**: `scripts/ui-audit.mjs` (`pnpm check:ui`, wired into CI) audits all web routes and components alongside `check:schema`; `apps/web/vercel.json` pins serverless functions to `dub1`; CSP updated for S3 presigned uploads, CloudFront, and Paystack checkout; skip-to-content link and nav landmark added.
- **Load test suite**: `load-tests/browse-and-reserve.js` (k6: 200 concurrent browsers + 20 reservations/sec for 2 minutes, p95 < 1.5s, zero 5xx).

**Pending (requires AWS accounts / staging / external vendor):**

- Apply Terraform to staging and separate production AWS accounts; verify staging-to-production credential isolation.
- Run k6 load test and Playwright/axe-core browser E2E suite against live staging.
- Book and complete external penetration test; test backup restore; fire each CloudWatch alert in staging; verify cross-subdomain Safari/Android Chrome cookies and WAF webhook IP block.

**Scope**

- Load test (200 concurrent browsers, 20 reservations per second for 2 minutes) and concurrency re-run on staging.
- External penetration test on document access, booking IDOR and webhook spoofing; fix findings.
- Monitoring and alerts from TRD Section 15; uptime checks; Sentry releases.
- Production Terraform in the chosen region, in a separate AWS account with SSO and SSM-only access; backups with a tested restore.
- AWS WAF on the API: managed rules, rate rules and the Paystack IP-set rule on the webhook path.
- Domains: web on `hajjly.com`, API on `api.hajjly.com`, cookies scoped to `.hajjly.com`. Vercel function region pinned next to the API region.
- Performance pass (under 3 seconds on 4G, 170 KB JS budget) and accessibility pass (axe-core).
- One automated end-to-end test per MVP acceptance criterion.

**Exit criteria**

- [ ] Schema and UI audit confirms no screen, field or table for savings, wallet or stored balance. (AC10)
- [ ] Security review of document storage and access control passed; no open high or critical findings. (AC11)
- [ ] Restore from backup tested and recorded.
- [ ] All AC1 to AC11 end-to-end tests green on staging.
- [ ] Every alert in TRD Section 15 fired at least once in a test, including outbox lag and stale payments.
- [ ] A webhook request from a non-Paystack IP is blocked by WAF in production.
- [ ] Sign-in works across `hajjly.com` and `api.hajjly.com` in Safari and Chrome on Android with third-party cookies blocked.
- [ ] Staging credentials cannot reach any production resource.

### M8. Pilot launch (sprint 8, ends week 16)

**Scope**

- Pilot operator onboarded in production with live subaccount; pilot package and cohort published.
- Live Paystack keys, production sender IDs, approved WhatsApp templates, email domain with SPF, DKIM and DMARC.
- User acceptance testing with the product owner, one or two agents and the operator; fix findings.
- Runbooks for hold expiry, payment after expiry, failed refunds and document deletion.

**Exit criteria (MVP accepted)**

- [ ] Product owner signs off AC1 to AC11 in production with a real low-value transaction refunded afterwards.
- [ ] Licensing confirmed and operator agreement signed.
- [ ] Shariah review of fee and refund terms completed, or its outcome logged as a launch risk the product owner accepts.
- [ ] Pilot cohort open for bookings.

### M9. Pilot close-out (from launch to 90 days after the pilot returns)

**Checkpoints**

1. **Payment deadline:** cohort CONFIRMED (or cancelled and refunded) automatically and correctly.
2. **14 days before departure:** complete document set for 95% or more of travellers.
3. **Departure and return:** status jobs move the cohort to DEPARTED and COMPLETED.
4. **Return + 90 days:** retention job deletes documents and logs each deletion.

**Exit:** pilot report against PRD Section 13 targets (fill rate 80%+, hold-to-paid 60%+, support first response under 4 working hours, recommend 80%+, payment-to-visa baseline), plus a decision on Phase 2 scope.

### M10. Phase 2 (planned after M9)

P1 scope, to be split into its own milestones once the pilot report is in:

- Self-service cancellation with refund quote (T-12); pre-departure pack (T-13); feedback (T-14).
- Operator updates (O-07) and settlement view (O-08).
- Reports (A-11); waitlists and moving travellers between cohorts (A-12).
- Agent and admin alerts (new support, unassigned application, cohort below minimum near deadline).
- Staged booking payments (P-08), only if the product owner approves it.
- Flutterwave provider; native apps; Hajj cohorts; Arabic, Hausa and Yoruba.

### M11. Phase 3

P2 scope: referrals (T-15), alumni community and events (T-16), direct operator and Nusuk integrations, more communities and diaspora markets.

---

## 4. P0 coverage check

Every P0 requirement is owned by one milestone.

| Milestone | Requirements                                               |
| --------- | ---------------------------------------------------------- |
| M1        | T-01, T-02, A-01 (audit)                                   |
| M2        | T-03, T-04, O-01, O-02, O-03, A-01 (staff MFA), A-02, A-09 |
| M3        | T-05, T-06, A-03, P-03                                     |
| M4        | T-07, P-01, P-02, P-04, P-05                               |
| M5        | T-08, T-09, T-10, O-04, O-05, O-06, A-04, A-05             |
| M6        | T-11, A-06, A-07, A-08, A-10, P-06, P-07, P0 notifications |
| M7        | Non-functional requirements (PRD Section 10)               |

## 5. Schedule risk

The TRD plan has no buffer: every sprint is full and sprint 8 carries both UAT and launch. Two things could push M8:

- **The pilot operator's Paystack subaccount.** If it is not confirmed by week 2, M4 is at risk and the payment design changes.
- **External dependencies in M7 and M8** (pen test booking, WhatsApp template approval, licensing). Book the pen test by week 8 and submit WhatsApp templates in sprint 3.

## 6. International Standards Strengthening Roadmap (S1–S6)

Added 17 December 2026 after completing the Email+Password/Google SSO auth refactor, multi-page public site, and 4 role portals (Traveller, Operator, Agent, Super Admin):

| # | Track | Status | Key Deliverables |
|---|---|---|---|
| **S1** | Architecture & Contracts | Complete | Zero-downtime migration lint (`pnpm check:migrations`), expired token/idempotency housekeeping job, deterministic OpenAPI 3.1.0 spec (`docs/openapi.json` + `pnpm check:openapi`), outbox/BullMQ DLQ inspection & replay CLI (`pnpm --filter @hajjly/api outbox:dlq`), and TRD v1.8 / Architecture v1.1 / README doc sync (all done) |
| **S2** | Security & Compliance (ASVS L2 + NDPA) | Mostly complete (local) | Local Google JWKS RS256 verification, 5-attempt login lockout, change password, active sessions list & revoke-all, NDPA `GET /me/export` DSAR download, automatic staff/operator invite set-password emails, static route-policy guardrails (`route-policy.spec.ts`), live 5-role RBAC matrix & cross-tenant IDOR E2E suite (`rbac-idor.e2e.spec.ts`) (done); external pen test (pending staging) |
| **S3** | Engineering & Resilience               | Mostly complete (local) | Styled Next.js `error.tsx` & `not-found.tsx` boundaries, `x-request-id` propagation across transactional outbox & BullMQ worker consumer, provider `CircuitBreaker` wired into Paystack & Termii (`circuit-breaker.spec.ts`), PII-scrubbed Sentry envelope reporting across API/worker/web (`error-reporter.spec.ts`) (done); staging `EXPLAIN ANALYZE` DB index audit (next)                     |
| **S4** | QA, Browser E2E & Accessibility        | In progress             | Playwright desktop + mobile E2E suite (`apps/web/e2e/`) with `@axe-core/playwright` WCAG 2.1 AA CI gate covering all public pages, `/auth`, and all 4 role portals (`web-e2e` job in `ci.yml`) (done); k6 staging load & chaos drills (pending staging)                                                                                                                                           |
| **S5** | UI/UX Unification & i18n               | Mostly complete         | Unified `@hajjly/ui` primitives (`Card`, `Button`, `Field`, `Notice`), shared console `PageHeader`/`Table`/`StatusBadge`, all `/staff/*` & `/operator/*` detail views, and traveller detail views (`/bookings/[id]`, `/documents`, `/pay`, `/support`, `/notifications`) to the emerald design system (done); i18n locale scaffolding (next)                                                      |
| **S6** | Cloud Operations, SRE & Go-Live        | In progress             | 6 production incident runbooks written in `docs/runbooks/` covering all TRD Section 15 alarms, ClamAV, failed refunds, secret rotation, and RDS PITR (done); Staging & Production AWS Terraform apply, live provider verification, PITR restore drill, CloudWatch alarm fire-drill, Pilot UAT (next)                                                                                              |

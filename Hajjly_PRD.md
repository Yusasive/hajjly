# Hajjly: Product Requirements Document

**Version:** 1.1
**Date:** 4 December 2026
**Owner:** Yusuf Abdullahi Temidayo
**Status:** Draft for product owner review
**Related:** Hajjly Technical Requirements Document (Hajjly_TRD.md)

---

## 1. Product overview

Hajjly is a digital Hajj and Umrah agent. It helps people, especially young professionals, book and complete Umrah (and later Hajj) through licensed operators, travelling in curated groups of peers called **cohorts**.

**What Hajjly is:** a booking and application service. Users choose a cohort, book a seat, pay for that booking, submit documents, and are supported until they return home.

**What Hajjly is not:** a savings app, a wallet or a payment app. Hajjly does not hold user money as a balance, does not offer savings plans, and does not pay returns on anything. Every payment made through the product is a booking payment for one specific seat, settled to the licensed operator through a licensed payment provider.

This document defines what the tech team should build for the first release. Phase labels (MVP, Phase 2, Phase 3) mark what is in and out of the first build.

### 1.1 Problem

- Booking Umrah in Nigeria is mostly offline: WhatsApp chats, bank transfers to individuals, paper documents and little visibility into visa progress.
- Pricing and refund terms are often unclear until after payment.
- First-time pilgrims, especially young professionals, want to travel with people like them but have no easy way to find a group.
- Operators manage bookings in spreadsheets and chase documents one by one.

### 1.2 Solution

One product where a traveller can find a cohort of peers, see the full price and terms up front, pay safely against a specific seat, upload documents, and follow their application from submission to departure. Operators and Hajjly staff manage the same bookings from their own dashboards.

### 1.3 Positioning statement

> For young Nigerian professionals who want to perform Umrah with people like them, Hajjly is a digital Umrah agent that puts you in a curated cohort, shows you the full price and terms before you pay, and tracks your application to the day you fly. Unlike informal agents, every payment is tied to a confirmed seat and every step is visible.

---

## 2. Goals and non-goals

### 2.1 Goals

1. Let a user find a cohort departure, book a seat and finish the Umrah application entirely in the product.
2. Group travellers by community (for example Tech, Doctors, Students) and show how many slots remain.
3. Give partner operators a simple way to publish departures and manage bookings.
4. Give Hajjly agents one place to track every traveller's application status and support requests.
5. Build trust through clear pricing, clear terms and visible application progress.

### 2.2 Non-goals (all phases, unless the product owner decides otherwise)

- No savings accounts, savings goals or saved balances.
- No wallet, stored value, top-ups or peer-to-peer transfers.
- No interest, profit or return of any kind on user money.
- No lending, interest or "pay later" offered by Hajjly. Instalments (P-08) are staged payments for one booked seat, finished before travel; Hajjly lends nothing.
- No late-payment penalties that benefit Hajjly.
- No direct visa platform integration in the MVP.

---

## 3. Users and roles

| Role | Who they are | What they do in the product |
|---|---|---|
| Traveller | A person booking Umrah, typically a young professional aged 22 to 40 | Browses cohorts, books a seat, pays for the booking, submits documents, tracks progress, joins the cohort group |
| Partner operator | A licensed Hajj and Umrah operator working with Hajjly | Publishes departures and packages, confirms bookings, receives traveller details, updates visa and trip stages |
| Hajjly agent | Hajjly staff handling travellers | Reviews applications and documents, chases missing items, answers support requests, manages cohort communication |
| Hajjly admin | Hajjly management and operations | Creates cohorts, onboards operators, handles refunds and exceptions, reconciles payments, views reports, manages staff roles |

Each role signs in separately and sees only what its role needs. Travellers never see other travellers' documents or payment details. Operators only see bookings for their own cohorts.

### 3.1 Personas

**Aisha, 28, product designer, Lagos.** Has saved for her first Umrah. Wants to go with other professionals, hates surprises in pricing, and will not send money to a personal account.

**Ibrahim, 34, doctor, Abuja.** Busy schedule. Wants someone else to handle documents and visa follow-up, and wants clear updates by WhatsApp.

**Al-Huda Travels, licensed operator.** Runs four to six Umrah departures a year. Wants more bookings without more admin work, and wants traveller documents in one clean format.

---

## 4. Core concept: cohort departures

A cohort is a fixed group travelling together on one departure. Every booking is for a seat in a specific cohort.

A cohort has:

- A departure month and exact dates, supplied by the partner operator
- A community tag (for example Tech, Students, Doctors) or **Open**
- A package from one operator: accommodation, flights, ground transport, services, price
- A capacity, a minimum size and a live count of seats taken
- An application deadline and a payment deadline
- A status

### 4.1 Cohort statuses

| Status | Meaning |
|---|---|
| Draft | Being set up by admin. Not visible to travellers. |
| Open | Visible and accepting reservations or applications. |
| Full | All seats are reserved or paid. Waitlist only (Phase 2). |
| Confirmed | Minimum size reached by the deadline. The trip will run. |
| Departed | Travellers have left. |
| Completed | Travellers have returned. Feedback opens. |
| Cancelled | The trip will not run. Refunds or transfers are triggered. |

### 4.2 Cohort rules

- Slots remaining are always visible to travellers.
- A community cohort may require a short application so the group stays relevant. An agent approves, declines or waitlists.
- A cohort is **Confirmed** only when it reaches its minimum size of paid seats by the payment deadline. If it does not, every paid traveller is offered a move to another cohort or a full refund.
- A seat counts as taken while it is held (reserved and inside its payment window) or paid. Expired and cancelled bookings free the seat immediately.

---

## 5. Traveller journey

1. **Sign up.** The user creates an account with phone or email and completes a short profile (name, profession, city, interests).
2. **Browse cohorts.** They filter by month, community and price, and see slots remaining.
3. **View cohort detail.** They see the package, operator, dates, inclusions, total price, terms and refund policy.
4. **Reserve or apply.** For Open cohorts they reserve a seat straight away. For community cohorts they submit a short application that an agent reviews.
5. **Accept terms and pay.** Once the seat is held or approved, they accept the price and terms and pay the booking amount through the licensed payment provider before the seat hold expires.
6. **Submit documents.** They upload required documents from a checklist and see each item marked Received, Needs fixing or Approved.
7. **Track application.** They see their stage: Submitted, Under review, Sent to operator, Visa processing, Visa approved, Ready to travel.
8. **Pre-departure.** They receive the briefing, itinerary and group channel invite.
9. **Travel and after.** They travel with the cohort, can contact support, and later leave feedback and stay in the community.

### 5.1 Booking states (traveller view)

| State | What the traveller sees |
|---|---|
| Pending approval | Your application is being reviewed. |
| Held | Your seat is held. Pay by [time] to keep it. |
| Paid | Seat confirmed. Upload your documents. |
| Expired | Your hold ran out and the seat was released. |
| Cancelled | Booking cancelled. Refund status shown if any. |
| Transferred | Moved to another cohort. |

---

## 6. Functional requirements

Priority: **P0** = needed for MVP, **P1** = needed soon after, **P2** = later.

### 6.1 Traveller

| ID | Requirement | Priority |
|---|---|---|
| T-01 | Sign up and sign in with phone number or email, with one-time code verification | P0 |
| T-02 | Profile with name, profession, city, interests and community tags | P0 |
| T-03 | Cohort list with filters for month, community, price and slots remaining | P0 |
| T-04 | Cohort detail page showing package, operator, dates, inclusions, total price, terms and refund policy | P0 |
| T-05 | Reserve a seat in an Open cohort, creating a time-limited hold | P0 |
| T-06 | Apply to a community cohort with a short form, and see the decision | P0 |
| T-07 | Accept terms and pay the booking amount, with a receipt (see Section 7) | P0 |
| T-08 | Document checklist with upload, per-item status and rejection reasons | P0 |
| T-09 | Application tracker showing the current stage and what the user must do next | P0 |
| T-10 | Cohort group channel access through an invite link to a messaging group | P0 |
| T-11 | Support: send a message to a Hajjly agent and see replies | P0 |
| T-12 | Cancel a booking and see the refund amount that applies under the stated terms. Built: the traveller sees the exact figure, then cancels the seat themselves | P1 |
| T-13 | Pre-departure pack: itinerary, briefing, packing checklist, emergency contacts. Built: Home changes with each stage, travel pack that opens without internet, Umrah guide with a round counter, a page for each day of the trip. An admin fills in each cohort's details | P1 |
| T-14 | Post-trip feedback and rating. Built: four scores, a comment and permission to share it | P1 |
| T-17 | Account safety: optional two-step sign-in with recovery codes, sign out one device at a time, and a log of account activity | P1 |
| T-18 | Built: when a trip is cancelled or a visa is refused, the traveller chooses to move, take a refund or (visa only) try again | P1 |
| T-19 | Built: a payment link so family can pay one instalment without an account | P1 |
| T-20 | Built: ask for seats for family and look after them; support and room requests; hello board and opt-in WhatsApp groups | P1 |
| T-21 | Built: language for menus and main headings (Hausa, Yoruba, Igbo drafts, to be checked by native speakers), text size, less data, listen | P1 |
| T-22 | Built: a waiting list for full trips. A seat that comes free is held for whoever has waited longest | P1 |
| T-23 | Built: urgent help during the trip, which works without internet and sends when the phone is back online | P1 |
| T-24 | Built: complaints, answered within 5 working days, with one second look by an admin | P1 |
| T-25 | Built: change the sign-in email; see the exact terms accepted, change choices, download data and ask to close the account | P1 |
| T-26 | Built: a page for a payment that failed, and for uploads that stopped, with what to do next | P1 |
| T-15 | Invite a friend to a cohort with a referral link | P2 |
| T-16 | Alumni community and event listings | P2 |

### 6.2 Partner operator

| ID | Requirement | Priority |
|---|---|---|
| O-01 | Operator sign-in with role-based access and multi-factor sign-in | P0 |
| O-02 | Create and edit packages: inclusions, price, currency, terms, refund policy | P0 |
| O-03 | Propose departures with dates, capacity, minimum size and deadlines (admin publishes) | P0 |
| O-04 | View bookings per cohort with traveller details and document status | P0 |
| O-05 | Confirm or reject a booking and update visa and travel stages | P0 |
| O-06 | Download a cohort manifest (traveller details and approved documents) | P0 |
| O-07 | Post updates to a cohort (itinerary changes, notices) | P1 |
| O-08 | View settlements for bookings paid through the platform | P1 |

### 6.3 Hajjly agent and admin

| ID | Requirement | Priority |
|---|---|---|
| A-01 | Staff sign-in with roles (agent, admin), multi-factor sign-in and an audit log of every action | P0 |
| A-02 | Create, edit and publish cohorts and assign an operator | P0 |
| A-03 | Review applications to community cohorts: approve, decline or waitlist | P0 |
| A-04 | Application queue showing each traveller's stage, missing documents and next action | P0 |
| A-05 | Review uploaded documents and mark them Approved or Needs fixing with a reason | P0 |
| A-06 | Support inbox: view and reply to traveller requests, with status and assignee | P0 |
| A-07 | Cancel a cohort or booking and trigger the refund process | P0 |
| A-08 | Record and reconcile payments against bookings | P0 |
| A-09 | Onboard operators: licence details, settlement account, status | P0 |
| A-10 | Edit notification templates without a code release | P0 |
| A-11 | Reports: bookings per cohort, fill rate, payments received, application stages | P1 |
| A-13 | Built: show notices to travellers, and pause all payments. Nobody loses a seat in a pause, and dates move by its length | P1 |
| A-14 | Built: urgent help and complaints lists for staff; operators see urgent help for their own trips | P1 |
| A-12 | Waitlist management and moving a traveller between cohorts | P1 |

---

## 7. Payment requirements

Hajjly takes payment for a booking, not savings. The product must make this impossible to confuse.

### 7.1 Hard rules

1. A payment can only be made against a specific booking for a specific seat in a specific cohort. There is no free-floating balance.
2. No wallet, no top-up, no stored value, no savings goal and no "save toward Umrah" feature anywhere in the product.
3. No interest, profit or reward is paid on any amount.
4. Funds settle to the partner operator's account through the payment provider's split settlement. Hajjly's operating account only receives Hajjly's service fee. It is never used to park traveller funds.
5. The total price, what it includes and the refund terms are shown and accepted before any payment is requested.
6. Hajjly does not charge late-payment fees. An unpaid seat is simply released.

### 7.2 Requirements

| ID | Requirement | Priority |
|---|---|---|
| P-01 | Pay the booking amount through an integrated licensed payment provider (card, bank transfer, USSD) | P0 |
| P-02 | Every payment is linked to one booking and generates a receipt and a record | P0 |
| P-03 | Seat hold with a payment window. Reminders before expiry. Automatic release of the seat when the window ends unpaid | P0 |
| P-04 | Split settlement: operator share to the operator's subaccount, Hajjly service fee to Hajjly, per transaction | P0 |
| P-05 | Admin can record an offline payment (for example a bank transfer to the operator) against a booking, with proof attached | P0 |
| P-06 | Refund workflow: admin initiates, amount follows the cohort's refund terms, status visible to the traveller | P0 |
| P-07 | Reconciliation view matching provider records, operator settlements and bookings | P0 |
| P-08 | Staged booking payments (deposit to confirm the seat, balance before the deadline), each tied to the booking | Approved 26 December 2026. At once, 2 to 10 instalments or own dates, finished by the batch's final payment date. No interest; the payment provider's charge is passed on at cost and is not refunded. Reminders go out 7, 3 and 1 day before each date. A traveller can ask staff for more time once per payment, before its date |

### 7.3 Fee model (proposed, to confirm)

- Hajjly earns a **service fee** per booking, shown as its own line on the price breakdown (for example "Hajjly service fee"). This is a fee for an agency service (ujrah), not a share of the trip price.
- The traveller sees one total, broken down into package price and service fee, before paying.
- The fee is taken at settlement through the split. No separate invoicing to the operator.

### 7.4 Refund terms (proposed defaults, to confirm)

| Situation | Refund |
|---|---|
| Cohort cancelled or fails minimum size | The traveller chooses: 100% of everything paid except transaction charges, or free transfer to another cohort. No answer in 7 days: refunded automatically |
| Traveller cancels more than 60 days before departure | Package price less operator's stated non-refundable costs. Service fee refunded. |
| Traveller cancels 30 to 60 days before departure | Per operator's stated terms. Service fee not refunded. |
| Traveller cancels less than 30 days before departure | Per operator's stated terms, which may be 0% |
| Visa refused | Package price less costs already incurred by the operator, as shown in the terms. If they move instead, the visa cost already spent comes off what moves with them |

Each package carries its own refund schedule. The product shows the schedule in plain language before payment.

---

## 8. Document requirements

### 8.1 Standard Umrah checklist (MVP)

| Document | Notes |
|---|---|
| International passport (data page) | Valid at least 6 months beyond return date |
| Passport photograph | White background, recent |
| Yellow fever vaccination card | |
| Meningitis (ACYW) vaccination certificate | Required for Saudi entry |
| National Identification Number (NIN) | |
| Next of kin details | Form, not upload |
| Mahram or guardian documents | Only where the operator or visa rules require it |

The checklist is configurable per package so operators and admin can add or remove items.

### 8.2 Document statuses

Received, Under review, Approved, Needs fixing (with a reason).

### 8.3 Retention (proposed, to confirm with legal counsel)

Passport scans and identity documents are deleted 90 days after the cohort's return date, unless the traveller has an open refund, dispute or support case. Deletion is logged.

---

## 9. Notifications

Messages go out by email, SMS and WhatsApp, with in-app notices as well. Users can set channel preferences, except for essential notices (verification, payment, seat release, cohort cancellation).

| Trigger | Recipient | Priority |
|---|---|---|
| Account verification code | Traveller | P0 |
| Seat held or application received | Traveller | P0 |
| Application approved, declined or waitlisted | Traveller | P0 |
| Payment due soon, payment received, seat released | Traveller | P0 |
| Document received, approved or needs fixing | Traveller | P0 |
| Application stage changed | Traveller | P0 |
| Cohort confirmed, cancelled or traveller moved | Traveller | P0 |
| New booking, document uploaded, payment received | Operator | P0 |
| New support request, unassigned application, cohort below minimum near deadline | Agent and admin | P1 |
| Waiting list joined, seat offered, list closed; payments working again; complaint received or answered; urgent help taken | Traveller | P1 |
| Urgent help asked for | Operator, agent and admin | P0 |
| Complaint made, account closing asked for | Agent and admin | P1 |
| Pre-departure reminders (briefing, packing, meeting point) | Traveller | P1 |

All templates are editable by admin without a code release.

---

## 10. Non-functional requirements

| Area | Requirement |
|---|---|
| Platform | Mobile-first responsive web app for MVP. Works well on mid-range Android phones and slow connections. Native apps are Phase 2. |
| Performance | Main pages load in under 3 seconds on a typical Nigerian 4G connection. Document upload shows progress and resumes after a drop. |
| Availability | 99.5% uptime target during MVP. Scheduled maintenance outside peak booking windows. |
| Security | Encryption in transit and at rest. Role-based access control. Multi-factor sign-in for staff and operators. Least-privilege access to documents. |
| Sensitive data | Passport scans and ID documents are stored encrypted, accessible only to the traveller, assigned agents and the booked operator, and deleted under the retention rule. |
| Privacy and compliance | Comply with the Nigeria Data Protection Act 2023. Show a privacy notice and collect consent before storing documents. |
| Auditability | Every staff, operator and admin action on bookings, payments, documents and refunds is logged and cannot be edited. |
| Payments safety | No card data is stored by Hajjly. Card handling stays with the payment provider. |
| Accessibility | Plain language, readable type sizes, good contrast. English at launch. Arabic, Hausa and Yoruba are Phase 2. |
| Backups | Daily backups with a tested restore process. |
| Analytics | Track funnel events (cohort viewed, seat held, payment completed, documents complete) with consent. |

---

## 11. Integrations

| Integration | Purpose | Priority |
|---|---|---|
| Licensed payment provider (Paystack primary, Flutterwave fallback) | Collect booking payments, split settlement, receipts, refunds | P0 |
| Email service | Transactional and notification email | P0 |
| SMS and WhatsApp provider | Verification codes, reminders, status updates | P0 |
| Secure file storage | Encrypted storage for uploaded documents | P0 |
| Messaging group links | Invite travellers to a cohort WhatsApp group | P0 |
| Analytics | Funnel and usage tracking | P1 |
| Operator systems or official visa platforms (Nusuk) | Application hand-off. Manual at first. | P2 |

Each integration sits behind an internal interface so a provider can be replaced.

---

## 12. Release plan

### 12.1 MVP

Covers every P0 requirement and supports **one pilot cohort end to end**.

**MVP is accepted when:**

1. A new user can sign up, find the pilot cohort, reserve or apply for a seat and receive a decision.
2. A traveller can accept terms, pay the booking amount and receive a receipt, with the payment linked to their booking and split to the operator.
3. An unpaid hold expires automatically and the seat count goes back up.
4. A traveller can upload every required document, see each item's status and fix rejected items.
5. An agent can see every traveller's stage and missing items in one queue and move them through the stages.
6. An operator can view bookings, download the manifest and update stages for their cohort.
7. The seat count is always correct as bookings are held, paid, expired and cancelled, including under simultaneous bookings for the last seat.
8. A refund can be initiated and tracked to completion.
9. Notifications fire for every P0 trigger.
10. No screen, field or database table exists for savings, wallet or stored balance.
11. A security review of document storage and access control has passed.

### 12.2 Phase 2

P1 items: self-service cancellation, staged payments (if approved), reports, waitlists, pre-departure pack, feedback, operator updates and settlement view. Native apps. Hajj cohorts. More languages.

### 12.3 Phase 3

P2 items: referrals, alumni community, direct operator and visa platform integrations, additional communities and diaspora markets.

---

## 13. Success metrics (pilot)

| Metric | Target for pilot |
|---|---|
| Fill rate (paid seats against capacity) | 80% or more |
| Held seats that convert to paid | 60% or more |
| Travellers with a complete document set 14 days before departure | 95% or more |
| Average time from payment to visa approved | Tracked, baseline set in pilot |
| Support first response time | Under 4 working hours |
| Share of travellers who would recommend Hajjly | 80% or more |

---

## 14. Assumptions made in this version

These fill gaps in v1.0 so the tech team can start. Each one needs a yes or a change from the product owner.

1. Payment provider is Paystack with subaccounts for split settlement. Flutterwave is the fallback.
2. Hajjly earns a visible per-booking service fee, taken through the split.
3. Seat hold window is 48 hours for Open cohorts and 72 hours after approval for community cohorts.
4. The cohort group channel is a WhatsApp group invite link, not in-app chat.
5. Document retention is 90 days after return.
6. Operators propose departures, admin publishes them.
7. Refund schedule defaults in Section 7.4.

## 15. Open questions for the product owner

1. ~~Are staged booking payments wanted?~~ Decided 26 December 2026: yes (P-08). The operator's share settles after each instalment. A missed payment moves the traveller, and what they have paid, to the next batch; they pay or are refunded the price difference. If no batch suits, the normal refund terms apply.
   Still open since the December 2026 designs: whether the payment company can hold payments until a seat is paid in full, and whether travellers under 18 can be booked by a parent or guardian. Neither is built.
2. Which licensed operator will run the pilot, and can they open a Paystack subaccount?
3. Do the proposed refund defaults work for the pilot operator?
4. What is the pilot cohort's minimum size, capacity and payment deadline?
5. What licensing or registration does Hajjly need to operate as an agent (for example with NAHCON or the relevant state board), and who confirms it?
6. Will a Shariah advisor review the service fee, refund terms and staged payments before launch?
7. What is the pilot month and first community?

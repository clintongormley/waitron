# Backlog — what to work on next, and why

This file answers **"what should I work on?"** It is state, not history: the open work, grouped by
area under _Open work, by area_, the order to take it in, and one row per sub-project of what is
built. Finished work is not listed here: the git log, the PR threads, and the committed
specs/plans in `docs/superpowers/` hold it — do not paste receipts back in here. A long entry keeps
its first lines here and its whole text in its area's detail file under `docs/backlog/`.

> **The goal is a standalone working primary on prem** (2026-09-12). The on-prem mirror and the
> cloud primary stay on the list, but they come afterwards. What a review seat caught and how
> something was proven stay in the PR thread.

**Companion documents, not duplicated here:**

- **[Cloud documentation ownership](cloud-ownership.md)** and the
  **[Waitron Cloud backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md)**
  own cloud services and infrastructure. This backlog retains the node application's
  integration work and shared technical prerequisites.
- **[ui-review.md](ui-review.md)** — the live tracker for the UI/UX walkthrough: which areas
  are examined, which remain, and the corrections logged against each.
- **[compliance/action-plan.md](compliance/action-plan.md)** — the legal/administrative track
  (certificates, company formation, the declaración responsable).
- **[compliance/asesor-questions.md](compliance/asesor-questions.md)** and
  **[compliance/asesor-laboral-questions.md](compliance/asesor-laboral-questions.md)** — the fiscal
  and labour advisor question lists (see _The advisor gap_, at the end).
- **[superpowers/specs/2026-07-18-pos-architecture-design.md](superpowers/specs/2026-07-18-pos-architecture-design.md)
  §2** — the twenty numbered sub-projects (the strategy; changes rarely).

---

## How the order is decided

- **The north star (revised 2026-09-12): a standalone on-prem primary a real operator can install
  and run.** A blank box to selling, printing, paying and closing, with its backups leaving the box
  and the things that go wrong visible on a screen. **Afterwards, in this order:** the on-prem mirror
  it can fail over to, then a cloud primary. Waitron Cloud product planning and service work are
  tracked in its [own backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md).
  Every node decision must keep the application usable in the cloud (the rules below).
- **Soundness, not the calendar** (2026-08-02). Waitron will be finished before the deli must trade,
  so 1-Jan-2027 ranks nothing above anything. Order by dependency, correctness, and de-risking the
  most-reused or most-uncertain foundations first.
- **A PR that changes invoices, the Veri\*Factu record chain, invoice series or AEAT filing waits
  for the owner to land it; everything else lands itself** (owner, 2026-10-21).
- **Docs land direct to `main`** (2026-08-02): the `main protection` ruleset grants Repository-admin a
  bypass, so a docs-only change is branched, `commit -s`, fast-forwarded and pushed — no PR, no CI
  wait. Feature and code changes still go through a PR.
- **Residency:** the Spanish rollout retains Spain as its hosting target (owner, 2026-09-05).
  Country placement for the wider Cloud product is now discussed in
  [Waitron Cloud](https://github.com/waitron-io/waitron-cloud/blob/main/docs/product-and-platform.md).

**The shape we build for:**

- **One venue and one taxpayer per operational node group** (2026-09-09). One active primary, one or
  more warm mirrors, human promotion. Restaurant/bar and deli can be departments within the same
  venue and share preparation. A taxpayer with independent venues has separate node groups; shared
  cloud management sits above them.
- **A mirror is on prem or in the cloud and is reached the same way** — URL + credentials over the
  same replication link. A cloud mirror is reached over WireGuard, so two containers on one machine
  joined by WireGuard IS the cloud test.
- **Product images live in the venue database (`venue.db`) and are served from it** (2026-09-08).
  Replication, backup, restore and a cloud move are then one mechanism. Original and replacement
  source URLs hash immutable bytes. A stable photo reference resolves its current small rendition
  through a recipe URL containing source, framing and version; changing the picture or framing
  produces a new recipe. The rendition cache can be rebuilt from the database.
- **Backups leave the primary.** Destinations, in build order now that the mirror comes afterwards
  (2026-09-12): an S3-compatible bucket, Google
  Drive, then the mirror once it exists. All three hang off the existing `StorageBackend` seat.

**Cloud-compatibility rules** — a change that breaks one is a design question, never a default:

1. Peers are reached by URL + credentials only. No LAN discovery, no shared-subnet assumption.
2. Adopt, promote, rejoin and backup are ONE code path wherever the node sits.
3. Every two-node test runs twice: over the plain LAN and over a WireGuard fixture. The one built in
   #275 (`two-node-wireguard.ts`) was deleted with PostgreSQL in #489; none exists today.
4. Everything a node keeps on disk, `venue.db` included, is in a named volume, and every secret can
   come from the environment as well as a file.
5. The print agent is its own process on the venue's LAN, dialling OUT to the primary by URL. It is
   the one piece that must stay on prem when the primary is in the cloud.

---

## What to work on next

Ordered by the owner's backlog review of 6 November 2026, on dependency, correctness and what removes
the most risk, never on dates. Each bundle is one pull request. The review's working files are in
`~/waitron-campaign-shared/backlog-review-2026-11-06/`.

**1. The owner's sessions, which need no building.**

- Get the tax adviser's details on the owner's answers of 18 November on the
  [19 November sheet](compliance/2026-11-19-adviser-meeting.md) (owner, 2026-11-18: the answers
  there are the owner's own, and the adviser will come back with more). Still open even in the
  owner's answers: drinks served without food (question 4), tips (7), a wrong time on the right
  day (8), the declaration's items d) and f) (9), and a copy's header and logo and which records
  are kept ten years (10). Question 11's labour, privacy and selling-by-weight questions still
  need advisers of their own.
- [One session at the real box: printers, paper, tax QR, the drawer](backlog/printers.md#bundle-one-session-at-the-real-box-printers-paper-tax-qr-the-drawer)
- [One session with real phones and password managers](backlog/dashboard.md#bundle-one-session-with-real-phones-and-password-managers)

**2. Go-live fixes that can start today.** They add no tables and no lane holds them. Till bundles
run one after another, because they share `apps/till/src/till-app.ts`.

- [A950. Automatic upgrades with rollback](backlog/box.md#automatic-upgrades-with-rollback-until-a-clean-running-restart). The [unsigned spare-box rehearsal](superpowers/plans/2026-12-06-f-a950-unsigned-spare-rehearsal.md#7-december-2026-checked-upgrade-and-restore-result) projected both the checked upgrade and Restore within the default overnight window. Follow the [signed overnight rehearsal plan](superpowers/plans/2026-12-07-f-a950-overnight-activation.md) once the first two numbered releases are available.

**3. Close A1308.** Prepare the [A1306 history rewrite](backlog/ci.md#a1306-rewrite-git-history-to-drop-the-development-artifacts)
and run [the till's physical power-cut test before go-live](backlog/architecture.md#a1308-rationalise-the-tables-background-jobs-environment-variables-and-files).

**4. Released by the hold, once A760 lands.** Build order (A446's pre-bill is not scheduled, owner
2026-11-17):
the handover bundles.

- [Finish the clock work: a check at every start and every change](backlog/box.md#bundle-finish-the-clock-work-a-check-at-every-start-and-every-change)
- [Remaining setup and failover gaps](backlog/replication-cloud.md#bundle-remaining-setup-and-failover-gaps)
- [Everything needing a third box or a Cloud peer](backlog/replication-cloud.md#bundle-everything-needing-a-third-box-or-a-cloud-peer)
- [Get ready for A1308's history rewrite (A1306 and CI's concurrency groups)](backlog/ci.md#bundle-get-ready-for-a1308s-history-rewrite-a1306-and-cis-concurrency-groups)

**5. Important work.** The bundles marked important under each area, taken by theme so that a lane
stays in one area.

**6. After the first venue.** The remaining bundles, which are nice to have. Take
them only when a lane has nothing better.

**Features the owner ranked on 2026-10-16 that are still open:** A803 bills and tables, and A664 archiving or deleting old data.

**Remote access unblocks the customer-facing features, so it comes first among them (owner,
2026-10-22).** Online booking (A1013), the table's QR code (A508), online ordering for collection
(A509) and delivery (A1012) all reach the box through the venue's Cloud instance. They come soon
after go-live, not at it. This repository's part is **A951**, the box's lasting tunnel and
public-certificate client. **A1175**, an Android app for venues run from Waitron Cloud, joins this
group (owner, 2026-10-28).

---

## Open work, by area

Every open entry is here, under its area. The areas replaced the old Tracks A, B and C,
_Afterwards_ and _Detail_ (A430,
[plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-08-a430-backlog-open-work-only.md)); each area's italic
"Formerly …" line names the old sections it absorbed, so an old pointer such as "A4" still finds
its place. A long entry keeps its first lines here and its whole text in the area's detail file
under `docs/backlog/`. Small related fixes are one **bundle** line here, with each fix's text under
that bundle's heading in the area's file: take a bundle as one pull request.

### Fiscal records, invoices and the asesor

- **A2011: every receipt or invoice Waitron issues is printed or emailed** (fiscal; the owner lands
  it). Not yet true on every path. One gap: a receipt's correction, cancellation receipt or credit filed for a till that may not
  print receipts, or has no receipt printer, is neither printed nor emailed, unless a background pass emails it
  (`apps/server/src/invoice-correction-api.test.ts`, "prints nothing on a till that cannot print
  receipts"). The end-of-day close, and an unpaid departure or a Close without paying recorded on a
  device that cannot print, list their bill as not delivered instead of printing it on the department's
  receipt printer, a setting that does not exist yet (`apps/server/src/receipt-undelivered.ts`). Part 3g
  adds it, and a receipt's replacement must then try it before the issuing till's current printer
  (`replacementPrinter`, `apps/server/src/replacement-delivery.ts`).
  Neither printed nor listed on a device that cannot print: a bill closed as a deferred payment
  (`apps/server/src/deferred-close.ts`) and a payment on account's own receipt
  (`apps/server/src/bill-advances.ts`). Nor is the receipt of a booking payment recorded on the
  dashboard, unless staff email it from the booking (`apps/server/src/booking-advance.ts`). Nor is a paid or
  0.00 bill's receipt listed when its print gave up and it is more than a day old, or when its
  printer was deleted (`apps/server/src/owed-receipts.ts`); nor is a receipt's correction
  or cancellation receipt listed or printed again when its print gave up, while a
  receipt's credit is printed again for a day but never listed. The dashboard's corrective remedy (`corrective-invoice`) is
  switched off and delivers nothing; switching it on must also deliver what it files.
  Once a correction that replaces a receipt is filed, on a reopened bill or after money given back,
  the job that prints owed receipts still prints the replaced receipt for a day if it was never queued
  (`owedSales`, `apps/server/src/owed-receipts.ts`).
  Before the till can reopen a closed bill in place (A1950): once a correction that replaces a listed
  receipt is filed, copies print the correction, so the receipt's alert never clears. A reopened bill
  that closes by itself prints its correction even on a till whose profile may not print receipts
  (`apps/server/src/bill-reopen-close.ts`).
  Trace every issuing path and close each gap. Left open by A2011 parts 1, 2, 3a, 3f and 3l.
- **A1950: cancelling a discounted dish on a bill reopened in place files its money at the wrong VAT
  rates** (fiscal; the owner lands it). The total filed is right. Burger 16.50 at 10% and wine 22.00
  at 21%, 0.50 off the burger, then the burger cancelled after a reopening: -6.57 is filed at 10% and
  -9.43 at 21%, where -16.00 at 10% is right. `deleteDishes`
  (`apps/server/src/working-order-removal.ts`) keeps the dish at price 0 with its menu price, so
  `shareFreeItems` (`packages/menu/src/pricing.ts`) shares the bill's money over it as if it were
  given free. To fix before the till offers Reopen (part 3-i-a of the
  [one refund window plan](superpowers/plans/2026-12-08-one-refund-window.md)).

- **A cash refund whose answer was lost says nothing once the till's Refund window is reopened.** The
  box pays out the cash, the till never hears, and staff close the window before Check again. If the
  refund has ended by then, reopening it shows the ordinary choices, with less left to refund and no
  "Give the customer" line, so the customer may not get the cash. The till still holds the saved press
  (`apps/till/src/state/invoice-correction.ts`); Check again in the same window already says it
  (`give-back-under-way.ts`, `#refresh`). Left open by A2011 part 1.

- **Make `packages/provisioning`'s tests regime-agnostic** (fiscal; the owner lands it): point the
  ones that do not test a fiscal regime at `fiscal-none` rather than `fiscal-verifactu`. Left open
  by #3461, which removed the Verifactu backend's unused `resolveClient` and `skipRetryMs`.

- **Retire the historical allocation formats from `fiscal-verifactu`.** Historical code still
  reads signed paper, Cloud receipts and emergency names, and three Cloud settings whose only
  guide was deleted. Removing it changes activation, so it is its own fiscal change for the owner
  to land. Left open by A1189.
  [Detail](backlog/fiscal.md#retire-the-historical-allocation-formats-from-fiscal-verifactu)

- **Invoice context qualification:** Exercise full-invoice print delivery and PDF downloads with
  distinct serving-node and data-node contexts, including practice marking. The A1156 review's
  print-delivery override survived the reprint-only controls; existing delivery/PDF suites remain.

- **A1089: repair persistent AEAT certificate-check failures in the app.** Read-only
  diagnosis distinguishes saved facts, current material and observed query results, with
  sign-in, Stop and explicit copy at the action. It does not repair network/configuration
  problems or a persistent external refusal. Design the applicable repair choices without
  treating an HTTP status, another check or a completed query as proof of the cause.
  Keep the installed certificate until a replacement passes its checks.
  [Remaining workflow](backlog/self-service-refusals.md#certificate).

- **A1089: reconciliation alerts need an evidence/decision route.** A module-owned startup/daily
  caller (W41s-10a, #2449) runs scoped to node, taxpayer and environment, separately from payment
  reconciliation. [Audit and remaining work](backlog/self-service-refusals.md#fiscal-reconcile).

- **A1089: fiscal environment refusals need safe configuration or recovery guidance.** Separate a wrong host environment from missing immutable metadata. Never relabel records, promote test data or reset invoice numbering.
  [Audit](backlog/self-service-refusals.md#fiscal-environment).

- **A1089: a fiscal reply-line mismatch needs accurate retry and evidence choices.** Describe only the drain behavior actually exercised, then offer evidence inspection and a decision path for persistent malformed replies, with any required sign-in there.
  [Audit](backlog/self-service-refusals.md#fiscal-reply).

- **A1089: fiscal filing-case alerts need a real decision route.** The evidence page exists: **Reporting → Fiscal filing** (W41s-9 slice 1, 2026-11-10), which the bell's filing alerts open.
  [Audit](backlog/self-service-refusals.md#fiscal-cases).

- **A1089: fiscal integrity and validation alerts need evidence-preserving next steps.** Replace support-only guidance without editing records or treating every warning as a proven Waitron bug. A substantial missing recovery workflow requires an owner decision.
  [Audit](backlog/self-service-refusals.md#fiscal-integrity).

_Formerly A1 (with A1a–A1e, A231, A231d, A275 and W41s), and the old Track C's fiscal items; part of A9._ Detail: [backlog/fiscal.md](backlog/fiscal.md).

- **A940. Waitron's declaración responsable — design approved 2026-10-22; slice 1 landed 2026-10-23 (#2000).**
  The real-fork test (the plan's 8g Step 5) is still to do. Still needed from outside, for the next version's declaration: the asesor's answer to Q53, now question 9 of the [19 November adviser sheet](compliance/2026-11-19-adviser-meeting.md); the owner's answers of 18 November leave items d) and f) to be confirmed.
  [Detail](backlog/fiscal.md#a940-waitrons-declaración-responsable--design-approved-2026-10-22-slice-1-landed-2026-10-23-2000).

- **A1571. What AEAT's answers to real certificates change** (left open by A888's session, 2026-11-25; important, size M, fiscal). A slow box may not open a sound certificate file in time.
  [Detail](backlog/fiscal.md#a1571-what-aeats-answers-to-real-certificates-change)

- **Structured B2B invoices before the applicable 2027 or 2028 date.** Establish the issuer's threshold and recipient scope, then build structured exchange and required reporting. Current paper/email qualification stays separate.
  [Detail](backlog/fiscal.md#structured-b2b-invoices-before-the-applicable-2027-or-2028-date).

- **A446. Build the pre-bill: each printed pre-bill is stored as printed and linked to the invoice that follows — NOT SCHEDULED: it stays on the backlog for the foreseeable future (owner, 2026-11-17).** A table's ticket is issued when staff print the bill instead (decision D1).
  [Detail](backlog/fiscal.md#a446-build-the-pre-bill-each-printed-pre-bill-is-stored-as-printed-and-linked-to-the-invoice-that-follows).

- **A447. A part payment whose payer wants a receipt is an advance.** Fiscal: the owner lands it.
  [Detail](backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance).

- **A448. Whether a customer's email address alone satisfies TRLGDCU art. 63.3 for an emailed full invoice.**
  [Detail](backlog/fiscal.md#decisions-and-deliberate-limits) _2026-10-12: the product no longer asks for consent at all — A231q's tasks C1a and C1b
  removed it on the owner's 2026-10-09 answer. Until 2026-10-12 this entry asked
  that the consent request say how the invoice will arrive and how consent is withdrawn._

- **The till's email step does not tell the customer how the ticket arrives** (left open by ADVISER-NO-NONE, which
  removed the till's None). Question 3 of the [19 November sheet](compliance/2026-11-19-adviser-meeting.md) tells the
  adviser the till says "We'll email your ticket to this address. You can ask for a paper copy at any time."; the till's
  strings (`apps/till/src/i18n/strings.ts`) hold no such sentence, and the adviser's answer on consent to email rests on it.

- **Loose ends left by A230 (`@waitron/verifactu` 0.2.1, #1099).**
  An unusable `TiempoEsperaEnvio` is not recorded anywhere (the raw value is dropped).
  [Detail](backlog/fiscal.md#loose-ends-left-by-a230-waitronverifactu-021-1099)

- **Owner decision 2026-09-24: a void counts on the day it is made, not the day of the sale**
  [Detail](backlog/fiscal.md#owner-decision-2026-09-24-a-void-counts-on-the-day-it-is-made-not-the-day-of-the-sale)

- **One authorised edit of a protected test, plus its neighbours** (bundle of 4, size S, needs the owner). [Detail](backlog/fiscal.md#bundle-one-authorised-edit-of-a-protected-test-plus-its-neighbours)

- **Adviser confirmation: supplier invoice numbers by issue year.**
  [Detail](backlog/fiscal.md#adviser-confirmation-supplier-invoice-numbers-by-issue-year).

- **Reporting — the fiscal remainder (parked)** — left open by the modelo 303 work (#76, #91, #98, #1106).
  [Detail](backlog/fiscal.md#reporting--the-fiscal-remainder-parked)

- **A231/A948. Full invoices at the till** — table bill payments, per-bill unpaid departures and, since #2725, Counter bills paid through the shared Pay window issue F1. A payment that carries the Counter basket still refuses it; since A1972 a Counter bill closed as a deferred payment issues its F1.
  **Open, for the owner:** a Counter bill closed at €0.00 without its basket issues a saved F1, although A555's note says zero-total counter bills refuse it.
  [Issuance and remaining limits](backlog/fiscal.md#a231-full-invoices-at-the-till)

- **W41s. Fiscal prevention and offline recovery.** Qualify live AEAT
  reconciliation, production TLS and a till payment through a booted restored server.
  [Detail](backlog/fiscal.md#w41s-fiscal-prevention-and-offline-recovery--design-and-revised-plan-approved-2026-10-04).

- **An incident record the venue can show the tax office: hardware faults, a break-in, lost data.** Owner, 2026-11-18 (question 10 of the
  [19 November sheet](compliance/2026-11-19-adviser-meeting.md)): record every incident rather than rebuild lost invoices from
  AEAT's records; the adviser is still to confirm the details. Not designed.
  [Detail](backlog/fiscal.md#an-incident-record-the-venue-can-show-the-tax-office-hardware-faults-a-break-in-lost-data)

- **Receipts issued a day after the meal ended that still carry only the issue date** (fiscal; the
  owner lands it): cancelling a dish on a bill paid the day before, and other paths issuing a
  receipt on a later day, file no sale date; the date each should carry is decided, and building
  it is what is left.
  [Detail](backlog/fiscal.md#receipts-issued-a-day-after-the-meal-ended-that-still-carry-only-the-issue-date)

- **Allocated standby adoption still needs the primary's venue copy and fresh establishment
  authority.** Complete the copy and authenticated establishment path before presenting a successful fiscal
  join. The pending file alone supplies no live authority.
  [detail](backlog/fiscal.md#w41s-4-adoption-boundary-checkpoint-2026-10-14).

- **Settle the hold and the brake once** (bundle of 2, 2 important, size S, needs an answer from AEAT's developer channel). [Detail](backlog/fiscal.md#bundle-settle-the-hold-and-the-brake-once)

- **The reconcile sweep may raise a second "accepted with errors" warning.**
  [Detail](backlog/fiscal.md#the-reconcile-sweep-may-raise-a-second-accepted-with-errors-warning).

- **Loose ends left by C126 (cancelling an order whose invoice was issued credits it, #1030).**
  [Detail](backlog/fiscal.md#c126-cancelling-an-order-whose-invoice-was-issued-credits-it-owner-2026-10-02-option-b-decided-without-the-asesor--landed-as-1030)

- **Task 6 (#818) and C50 (#847): the ticket of a bill collected after a correction still shows the original invoice total.** **PARKED (owner,
  2026-09-29)** until the product can issue a corrective invoice. Left
  open by the table actions plan.
  [Detail](backlog/till.md#tables-parties-and-bills--the-tills-table-actions)

- **A receipt printer can lose its reply after printing.**
  **Next action:** decide how an uncertain physical delivery should be recovered; request deduplication alone does not establish one physical print.
  [Detail](backlog/fiscal.md#uncertain-receipt-delivery)

- **Takeaway set menus and drinks without food: waiting for the adviser.** He is asked to confirm
  dividing a takeaway set menu's price between its dishes, and to say which rule makes drinks
  served without food 21%; until then every drink served on the premises stays at the one dine-in
  rate, and a takeaway set menu's price is divided as built.
  [Detail](backlog/fiscal.md#takeaway-set-menus-and-drinks-without-food-waiting-for-the-adviser)

- **Offer 2%, 5% and 7.5% taken away once modelo 303 can report them.** Spain's pick list for a
  takeaway rate stops at 0, 4, 10 and 21% because the modelo 303 download has no box for the
  others. [Detail](backlog/fiscal.md#offer-2-5-and-75-taken-away-once-modelo-303-can-report-them)

- **Correcting a paid invoice: earlier refunds and cancelled dishes (left open by A802 slice 5b,
  #3108).**
  An earlier ordinary refund does not count towards a correction. A refund of cancelled dishes on a
  receipt does not yet file its corrective in the same step (a full invoice's goes on its R1, CORRECT-FULL-INVOICE PR 2b) (A758
  §3.8, owner Q43 e). A share given back from a dish in one of two divided set menus prints spread
  over both on a corrected receipt (A1642 PR 3; watcher, 2026-12-05 04:21).
  [Detail](backlog/fiscal.md#correcting-a-paid-invoice-what-a802-left-open)

- **Probe a replacement R5 "S" for a refused receipt, with the real day as its date of operation and after the refused original's date has passed, on AEAT's test service (go-live; watcher, 2026-11-14 18:22).** It needs a `live-aeat` mode in the `verifactu` repo, which needs the owner's approval, by
  A985's precedent. Left open by Q37-FIX. [Detail](backlog/fiscal.md#probe-a-replacement-r5-s-for-a-refused-receipt-with-the-real-day-as-its-date-of-operation-and-after-the-refused-originals-date-has-passed-on-aeats-test-service-go-live-watcher-2026-11-14-1822)

- **"No tax (0%)" is an open fiscal question, and it must be answered before the first live filing.**
  The advisor is asked only to confirm (review item [R3](compliance/asesor-questions.md#the-shortened-list-2026-10-09)).
  **Non-blocking while pre-production; blocking before going live.**
  [Detail](backlog/fiscal.md#no-tax-0-is-an-open-fiscal-question-and-it-must-be-answered-before-the-first-live-filing)

- **Rename the `hour-*` names to minute names** — left by A947 slice 4a.
  Before go-live it needs no compatibility code: until then any installation may be reset (CLAUDE.md §3).
  [Detail](backlog/fiscal.md#rename-the-hour--names-to-minute-names).

- **Should `packages/fiscal-verifactu` have a mutation floor?**
  [Detail](backlog/fiscal.md#should-packagesfiscal-verifactu-have-a-mutation-floor).

### The setup wizard, onboarding and the demo venue

- **Staff-owned Android phones.** The owner still has to decide whether staff may use their own Android phones. The Pixel Tablet trust check passed. iOS remains untested. [Phone checks](backlog/setup.md#androidios-on-device-install-and-trust-rows)
- **Qualify year-sized Cloud backups and revisit incremental copies with venue measurements.**
  Pair the box and Cloud release candidates on a year-sized backup and near-cap publication.
  [Detail](backlog/setup.md#qualify-year-sized-cloud-backups-and-revisit-incremental-copies-with-venue-measurements).

- **A1186. The setup tour offers Waitron Cloud's level-2 trial (owner, 2026-10-29).**
  **Build remains open**; Cloud's qualified trial journey is prerequisite G1 in the plan.
  Stays in the backlog, in no lane, until Cloud's sign-up and trial pages and a real box-to-Cloud connection exist (owner, 2026-11-09).
  [Detail](backlog/setup.md#a1186-the-setup-tour-offers-waitron-clouds-level-2-trial-owner-2026-10-29).

- **A1089: setup and backup recovery must distinguish waiting from missing capability.** Separate absent callbacks/services and incompatible or refused retained artifacts from temporary work; offer a supported source, image or recovery choice and any required sign-in there.
  [Audit](backlog/self-service-refusals.md#setup-readiness).

- **A1089: setup state refusals need a usable resume or recovery route.** Read A1042's S7l change first. A1159 and A1161 list what still refuses.
  [Audit](backlog/self-service-refusals.md#setup-state).

- **A1159: some setup databases the box cannot read still refuse Start again.** Unreadable,
  oversized and rollback-journal cases, a damaged node database, and missing databases with
  uncertain setup evidence still refuse.
  [Audit](backlog/self-service-refusals.md#a1159-some-setup-databases-the-box-cannot-read-still-refuse-start-again).

- **A1161: with the database present, a public record or documents file still dead-ends Start
  again**, damaged or intact, and since A1206 so does the summary. Left
  open by A1099; the owner asked for a safe self-service way out of damaged evidence (2026-10-25); intact files are not answered.
  [Audit](backlog/self-service-refusals.md#a1161-with-the-database-present-a-public-record-or-documents-file-still-dead-ends-start-again).

_Formerly A2 and B1._ Detail: [backlog/setup.md](backlog/setup.md).

- **Loose ends left by A496 (moving to a new tax ID).**
  [Detail](backlog/setup.md#loose-ends-left-by-a496-moving-to-a-new-tax-id)

- **`restoreFromArtifact` has no production caller.** Only tests call it since A1131bc slice 4;
  decide whether they should place archives through `runStagedRestore`, then delete it.
  [Detail](backlog/setup.md#restorefromartifact-has-no-production-caller)
- **A start on a full ext4 disk is not tried.** The spare file's room is measured on HFS+ and
  Linux tmpfs; the box's ext4 is measured only for what it allocates. Left open by A1127.
  [Detail](backlog/setup.md#a-start-on-a-full-ext4-disk-is-not-tried)

- **Starter courses for Italy.** When its country pack is built, add the four courses and settle
  their firing defaults. [Detail](backlog/setup.md#starter-courses-for-italy)

- **A guided tutorial for Demo and Preparation (A250, owner 2026-10-03)** — OPEN, partly designed,
  not to be built yet (owner: "we just mustn't forget it"); needs a spec before queueing.
  [Detail](backlog/setup.md#a-guided-tutorial-for-demo-and-preparation-a250-owner-2026-10-03)

### Menus and the menu


- **Loose ends left by A322 (#1372, an included menu can show its sections directly).** Folder photos
  and shortcut placement remain open.
  [Detail](backlog/menu.md#an-included-menu-can-show-its-sections-directly-a322-1372-left-open)

- **A very long number is cut off in an extras list form.** [Detail](backlog/menu.md#what-1151-left-open-2026-10-03)

- **A1523. A cover charge, and dearer seats on the terrace (owner, 2026-11-14).** Not supported
  today. A cover charge applies only to orders eaten in (A1522's setting). The only way to charge
  more on the terrace today is to make it a department of its own with its own menu. Not designed.

- **A1517. Accepted allergen changes before go-live (owner, 2026-11-11): go-live.** The owner accepted
  the recommendations.
  The [cleared new-selection plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1517-2-allergen-choices.md) leaves option-list labels unfiltered because they carry no allergen data.
  [Proposal](superpowers/specs/2026-11-11-a1517-allergen-proposal.md) · [Detail](backlog/menu.md#a1517-allergen-points-to-revisit-before-go-live)

- **The customer menu, online and printed (owner, 2026-11-24).** Delivery 6 still needs Cloud's live test gateway pairing and messaging preview qualification.
  Production sharing needs the D112-S paired check of automatic certificate renewal and the public gateway and DNS check. [Detail](backlog/menu.md#the-customer-menu-online-and-printed-owner-2026-11-24)

- **Smaller things #379 surfaced and did not take.** Separating product and modifier rules.
  [Detail](backlog/menu.md#smaller-things-379-surfaced-and-did-not-take)

- **Translation report excludes image names (C122, #1006).** The media module's
  `contentTranslations` seat supplies only a kind and an id. Showing a name or editor link needs
  a separate seat design that respects module boundaries; no change is queued.

- **The media library still reads every matching image for search and name sorting, inside the venue
  write lock** — further optimisation waits for a material measured sale delay; the watcher
  chose no split after the 2,000-image Mac probe (2026-11-16).
  [Detail](backlog/menu.md#the-media-library-still-reads-every-matching-image-for-search-and-name-sorting-inside-the-venue-write-lock)


- **Translate all: review followups** (bundle of 1, size M). [Detail](backlog/menu.md#bundle-translate-all-followups)

- **Translate all: shared collect-page test vectors.** Nothing compares the fake Cloud's paging
  (`apps/server/test/translation-cloud-fixture.ts`) with Cloud's own; vectors Cloud generates and
  both sides check would catch drift in CI. A contract change for Cloud's side.
  [Detail](backlog/menu.md#translate-all-shared-collect-page-test-vectors)

- **Product folders, menus that include menus, and prep station routing: partly built (design
  approved 2026-09-30).**
  [Detail](backlog/menu.md#product-folders-menus-that-include-menus-and-prep-station-routing-partly-built-design-approved-2026-09-30)

- **Sales classification and the menus plan — what they left open.** `Product.categoryId` and
  `primaryCategoryId` always hold the same value.
  Include demo and readiness sales when finishing classification.
  [Detail](backlog/menu.md#sales-classification-and-the-menus-plan--what-they-left-open)

- **Category authoring serialises across the whole database, and nobody has measured what that
  costs.**
  [Detail](backlog/menu.md#category-authoring-serialises-across-the-whole-database-and-nobody-has-measured-what-that-costs)

- **Extras list forms** (remaining deliberate limits). [Detail](backlog/menu.md#bundle-extras-list-forms)

- **Each unit literal** (bundle of 1, size S). [Detail](backlog/menu.md#bundle-each-unit-literal)

- **The combined end-to-end journey has not been walked**
  [Detail](backlog/menu.md#the-combined-end-to-end-journey-has-not-been-walked)

- **The picker collapses on `focusout` alone** (`#finishEditing`). If the editor is reported
  snapping shut mid-selection, make the collapse depend on `relatedTarget`.


### Service periods, opening hours and departments

- **A1512. Send the venue's opening hours to Google (owner, 2026-11-11; was SP19).** The hours and
  closures kept in Waitron update the venue's Google listings, so Google Maps never shows a closed
  venue as open. Each listing follows the whole venue or one department; a closed season marks it
  "Temporarily closed". Waitron Cloud does everything that faces Google; a level 2 feature, not
  needed for go-live. Waits for Google to approve Waitron's Google project (owner's application).
  [Design](superpowers/specs/2026-11-29-google-listing-hours-design.md)

- **Try the Calendar's long press on real Android and iOS phones (A720).**
  [Detail](backlog/service-periods.md#loose-ends-left-by-a720)


- **`isLocalDate` reads years 0 to 99 as 1900 to 1999**
  [Detail](backlog/service-periods.md#islocaldate-reads-years-0-to-99-as-1900-to-1999)

- **Split an order's recorded service mode into two facts (owner, 2026-10-09) — future work.**
  [Detail](backlog/service-periods.md#split-an-orders-recorded-service-mode-into-two-facts)

- **Smaller notes from the Hours reviews** — left open by the reviews of A261 step 5 (Hours, #1298):
  repeated-midnight clock choices still need checking.
  [Detail](backlog/service-periods.md#smaller-notes-from-the-hours-reviews)

### The kitchen and preparation

_Formerly the kitchen entries in the opening part of the old Track A (before A1), and kitchen entries elsewhere; part of A9._ Detail: [backlog/kitchen.md](backlog/kitchen.md).

- **A2008. Kitchen boards that read from across the kitchen (owner, 2026-12-11).** Visible forward
  buttons and whole-card Undo, held cards showing the
  table's allergies, station chips, larger Overview rows (§3.8),
  a per-device text size, and the
  dashboard's Pass switch reworded. The Station order changes notice still needs the shared notice
  style. Approved drawings.
  [Spec](superpowers/specs/2026-12-11-a2008-kitchen-boards-design.md)

- **Held paper followups** (1 entry, size M). [Detail](backlog/kitchen.md#bundle-held-paper-followups)

- **Loose ends left by service Task 5 (#750): printer policy, dish units, group records,
  and screen refresh.**
  [Detail](backlog/kitchen.md#task-5-750-kitchen-pass-and-table-screen-by-group-printing-problems)

- **KDS corrections deferred from #191** — owner, 2026-09-01.
  [Detail](backlog/kitchen.md#kds-corrections-deferred-from-191)

- **Mark a new dish as urgent** — owner, 2026-09-27.
  [Detail](backlog/kitchen.md#mark-a-new-dish-as-urgent)

- **Changing sent lines and the kitchen screen (Task 7c, #710, and the kitchen fixes after it).** —
  left open by the menus plan.
  [Detail](backlog/kitchen.md#changing-sent-lines-and-the-kitchen-screen-task-7c-710-and-the-kitchen-fixes-after-it)

### The till, devices and table service

- **A1974. One alert per table, in its own zone, naming its bill (owner, 2026-12-09).** Left: a free
  table that needs moving is counted as free. The order screen's alerts are A1984's.
  [Detail](backlog/till.md#a1974-one-alert-per-table-in-its-own-zone-naming-its-bill).

- **A Counter order sent to a table becomes that table's bill (owner, 2026-12-10).** Built after
  A1974 PR 3; it changes how bills move.
  [Detail](backlog/till.md#a-counter-order-sent-to-a-table-becomes-that-tables-bill).

- **A2081. Check the remaining amount screens against Required.** Cash tendered, guest tips, refunds,
  give-back, discounts, custom and changed dishes, modifiers and weights still use their own rules.

- **A2084. Order first, place it later, and one bar on every till screen (owner, 2026-12-16).** Any
  till can take an order before choosing where it goes; Send then asks for a table, an open bill or a
  name. One bar (Floor for the maps, Menu, Bills for the list of open bills, More) on every screen,
  All zones as a short home page with parked orders, and leaving an order parks it. Builds on the
  entry above. Drawn and decided.
  [Spec](superpowers/specs/2026-12-16-a2084-order-first-and-till-bar-design.md) and
  [implementation plan](superpowers/plans/2026-12-16-a2084-order-first.md).

- **A2086. A dish's amount after its name, and who sent it (owner, 2026-12-16).** From Square's
  bill, which reads "VICHY CATALAN × 2". (1) Every till screen writes a dish's amount after its name
  on the same line: `Croqueta × 2`, `Pulpo 0,5 kg`, a single counted dish by its name alone as today.
  A long name wraps and the amount stays after its last word, never on a line of its own (owner: "on
  the same line as the dish, not on the next line"); the reason is that "quantities like "0.355 kg"
  can cause a wide left column otherwise". Receipts and the printed bill do the same ("on receipts we
  keep the quantity inline after the name"); invoices keep their quantity column ("for invoices we
  can keep the quantity column"), A4 pages and the full invoice's table on paper and on screen; the
  kitchen cards keep the amount first in its own column ("yes": cooks read the count first). Kitchen
  paper keeps the amount first like the kitchen cards, and Dashboard screens follow the till (owner,
  asked afterwards: "y and y"). Today's rule is DESIGN.md "Quantities and weights" (`formatQuantityName`, `quantityLead`);
  lane P rewrites it from the PR's `Design rule change:` line. (2) A sent dish's sheet names who sent
  it in its grey line, "€19.50 · Sent 21:16 · David" (owner: "would also be useful"; the order list
  stays as it is: "agreed"). The words exist: `sentByText` in `apps/till/src/widgets/sent-dish-sheet.ts`
  writes "Sent {time} by {name}" in the older sent-dish sheets' caption. Drawn as frame 5 of
  `~/waitron-campaign-shared/mockups/2026-12-16-guests/` (only that line; the guest chips there are
  not part of this).

- **A1975. Calmer phone till screens (owner, 2026-12-09).** Less text, smaller type, more space,
  and no table-shortcut band. Drawn and approved; the plan is in the detail.
  [Detail](backlog/till.md#a1975-calmer-phone-till-screens).

- **A2037. One look for each kind of error (owner, 2026-12-13).** Where there is a row of buttons
  (every form, window, sheet, sign-in step, box page and the till's order screen), a refusal is the
  red line above the buttons, restyled bold with the warning sign. The floating red box is only for places
  with no buttons (lists, an item gone, the floor map, the boards). Replaces A1976's box on the order
  screen and in windows. Parts 1 (the shared red line: forms, the till's windows, the table's and the
  Counter's order screens and the box pages' forms) and 2 (a wrong PIN) of the spec's suggested parts are done; parts 3 to 5
  remain. Spec and full inventory:
  `docs/superpowers/specs/2026-12-13-a2037-one-look-per-error-design.md`.

- **A1976. Refusals the person notices (owner, 2026-12-09).** Redirected by A2037 (13 Dec): the
  order screen and windows go back to the restyled red line; the floating box stays for the floor
  map, the boards, the Counter's list and the Dashboard's pop-up refusals.
  [Detail](backlog/till.md#a1976-refusals-the-person-notices).

- **A1984. A quieter order screen, phone and till alike (owner, 2026-12-09).** The till picker for moving
  unsent dishes to another table, order alerts and one check at Send.
  The Floor unsent dish count is its own slice. Drawings approved; spec
  `docs/superpowers/specs/2026-12-09-phone-order-screen-quieter-design.md`.
  [Detail](backlog/till.md#a1984-a-quieter-order-screen-on-the-phone).

- **A1988. The Counter on the new order column (owner, 2026-12-09).** Finish the Counter’s
  footer and bill menu.
  [Approved design](superpowers/specs/2026-12-09-counter-on-the-new-order-column-design.md) and
  [implementation detail](backlog/till.md#a1988-the-counter-on-the-new-order-column).

- **A2043. The Counter and the zones on a phone: one way in and out (owner, 2026-12-13).**
  Let staff correct a collection name in the Counter bill menu in A1988-2 PR 6.
  [Detail](backlog/till.md#a2043-the-counter-and-the-zones-on-a-phone).

- **Till and handheld redesign, passes 1 and 2: the floor, the order, the menu and payment
  (TILL-REDESIGN-1).**
  On the floor, turning tables, the undo notice and the tinted layout banner remain open.
  Moving a delivery and its bill across zones remains open, as does starting the move from the bill.
  Bring the venue's Other card machines picker to ordinary Counter payments.
  The older Pay window remains for overpaid table bills, payment confirmation and locked retries,
  a payment in another dialog, unprinted parked Counter bills (A1988-2) and a reader timeout
  or a second card on a wide Counter till. The phone still offers Take the next in the old window.
  [Spec](superpowers/specs/2026-11-26-till-handheld-redesign-design.md) · [Detail](backlog/till.md#till-and-handheld-redesign-passes-1-and-2-the-floor-the-order-the-menu-and-payment-till-redesign-1)

- **A2023. A manager records a card payment's outcome on the till (owner, 2026-12-12).** Where Check
  again cannot settle a card payment, a manager signs in on the till in Find a bill and records it;
  the till's "ask a manager to finalise the payment in the dashboard" then links to that step.
  Drawings go to the owner first.

- **Overpaid open bills (OVERPAID-BILLS, lane F).** A cash refund of a card payment needs Give cash refunds. The till asks a
  holder's PIN only when the person lacks it. The till offers the cash choice for a card in both
  refund windows, including an open correction.
  Owner, 2 December 2026: rebuild the rest on the simpler design. A bill or Counter order may be
  overpaid. Ask Refund or Keep as tip when cancelling, at Handed over, or the next day from Find a
  bill after the day close closes the bill. Finish still needs automatic corrections for payments
  with their own receipts. Find a bill
  keeps one results list with an Overpaid filter (owner, 7 December 2026).
  Remove the last-dish and below-advance refusals. PR 4c
  (#4998) is set aside. The party bills read measures a bill's `overpaid` against its total, even
  on a printed bill a correction has changed since: the till's bill heading and switcher then show
  the wrong "Overpaid" figure, and the cancel prompt's "paid €X" (`paidOn`) leaves the overpayment
  out (A1938 review). The party's total on the floor (table card, table menu, the "bills changed"
  notice) adds up each bill's `outstanding`, which a correction does not change, so a printed bill
  credited after printing counts at its old amount there
  (`apps/server/src/working-order-table-state.ts`, and the till's own sum in `state/till-table-reads.ts`).
  It also leaves out what a refund left owing on a settled or reopened bill, which the party bills
  read does count.
  [Design](superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md);
  [earlier design](superpowers/specs/2026-11-24-overpaid-open-bills-design.md).

- **Small files in the till, after the device screens redesign (SPLIT-TILL-APP-REST, lane F).** Owner, 24
  November 2026: "i can wait until the review, but i don't want this task to be forgotten. after the
  redesign we should reach a happy state with small files, so anything left that is big should be
  refactored". The Floor map, today’s layout edits and the Table Order draft templates have their
  own files. Split a table and Move dishes each keep their selection, live re-reads and
  confirmation code beside their panel templates. The Sent dish actions and Change dish window share a file. The dish
  options picker’s selection calculations and Tender Pay’s weighing, card and Hold flows have their
  own files. Defer payment, Counter Place and Hold, invoice details and receipt language each have
  their own file. Tables reads and the open table’s draft now have separate files. The Table Order’s
  Not served and Fire confirmations share a file, and Take over draft has its own.
  New order’s draft dishes, routing warnings, Send and Undo share a file. A separate file
  handles draft changes, selection, dragging and Move to.
  Table Order’s action window holds the draft and draws the table and bill action steps.
  Table Order’s payment amounts and Pay entry share a file. Its naming and guest-count windows
  have their own file. The Sent list has its own file. Bill documents include the bill menu
  and Finish refusal. The top bar handles the table menu, bill switcher, selection count and
  next round. Bill switching and handheld table shortcuts share a file.
  The Reprint action sits with the kitchen notice. The set-menu display and first-read timer
  have moved out of the screen.
  The Menu pane has its own file. The kitchen note and round controls sit with the draft panels.
  Counter and Table Order share the dish browser binding. Table Order keeps pane changes with
  menu scrolling and measures the bottom bar in the file that draws it.
  Table Order keeps dish lookups and labels together in one file.
  The Floor now fits within 1,000 lines. Its table dialogs, refusal sentences and zone calculation
  each have their own file.
  Device Settings now handles live zone changes, zone choices waiting on an open order, and the zone Retry buttons.
  Department transfers now keep the queue, local copies and list refreshes together.
  Held and Waiting orders share one loader. Table and Counter dining changes share a separate file.
  One reader refreshes the open table’s lines, groups and bills. Allergy refresh and draft Send
  recovery still fetch groups and current orders directly. The app still chooses the bill to show.
  Find a bill keeps receipt opening, Give back and the return to search together.
  Bill payment results now have their own file. The app still reads the settled receipt and shows Paid.
  Bill refund approval, retries and acknowledgment now sit beside the refund window.
  Whole table payments and opening Pay from Find a bill share a file. The app still draws Pay.
  The [box connection](superpowers/plans/2026-12-16-f-split-till-65.md) handles live updates, switching boxes and Reload.
  Pay’s amount checks, previews and refusals share a file. The app still sends and retries payments.
  Size each subsequent move to open within three hours. [Detail](backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

- **Check the till above a tablet's own keyboard again (left open by A1563, typing on the till
  with a keyboard, #3986).** On 21 November the owner's Oppo phone passed, and so did the Pixel
  tablet in portrait. Safari is untested: there is no Apple device. [Detail](backlog/till.md#check-the-till-above-a-tablets-own-keyboard-again-left-open-by-a1563-typing-on-the-till-with-a-keyboard-3986)

- **A1569. Dish information and sold-out wording on the till.** Nothing on an available dish's tile
  shows that holding it opens the window. Staff see **Sold out** on the till and **Unavailable** on
  the dashboard. On hold until the device screens are reviewed (owner, 2026-11-24).
  [Detail](backlog/till.md#a1569-dish-information-and-sold-out-wording-on-the-till)

- **The till's top bar: loose ends (A395, #1435; A425).** Its scrolling strip is kept by the watcher 2026-11-24, not asked. [Detail](backlog/till.md#the-tills-top-bar-is-one-row-at-every-width-a395-1435-left-open)


- **A803. Bills and tables: one portion per order line, one bill switcher, one picker (owner,
  2026-10-18).** Owner-approved design; A773-1 has landed. Slice 4c, Split a table through the same
  picker, has landed. Remaining: pre-bills through A446, not scheduled for
  the foreseeable future (owner, 2026-11-17).
  [Detail](backlog/till.md#a803-bills-and-tables-one-portion-per-order-line-one-bill-switcher-one-picker)


- **A1261. A full invoice for a bill already paid, from the table's ⋮ (left open by A803 slice 3,
  Owner question 2, #2360).** Since TILL-REDESIGN-FISCAL PR 6 (2026-11-30), **Make it a full
  invoice** on a past receipt in Find a bill issues one; the ⋮ for a paid bill can open the same flow.
  [Detail](backlog/till.md#a1261-a-full-invoice-for-a-bill-already-paid-from-the-tables-)

- **A937. Measure the owner's real floor plan once it is drawn (left open by A757 slice 5).** Slice
  5's size check ran on Santet's invented grid, where Terrace's tables show names but no cue; re-run
  it on the owner's floor. [Detail](backlog/till.md#a937-measure-the-owners-real-floor-plan-once-it-is-drawn)

- **A1033. A full invoice's later copies change their guests line when a bill moves to the counter
  (left open by A758-7).** A simplified receipt keeps the count stored at payment.
  [Detail](backlog/till.md#a1033-a-full-invoices-later-copies-change-their-guests-line-when-a-bill-moves-to-the-counter-left-open-by-a758-7)

- **An element inside a shadow root attached after a drag starts keeps its own cursor rule during
  that drag** — left open by A642.
  [Detail](backlog/till.md#an-element-inside-a-shadow-root-attached-after-a-drag-starts-keeps-its-own-cursor-rule-during-that-drag)

_Formerly A4; part of A9._ Detail: [backlog/till.md](backlog/till.md).

- **Loose ends left by the comments sweep (#613–#623).** Found while pruning comments.
  - The table screen's redundant exit configuration was not audited (#616).
    [Detail](backlog/till.md#the-table-screens-redundant-exit-configuration-was-not-audited)

- **Cash handed back for a voided cash sale is recorded nowhere** — OPEN (found 2026-09-24 by #605).
  A void writes no payment or refund row, so if staff give a customer cash back, the void's day
  shows a drawer shortfall at cash-up. **Owner decision 2026-09-25:** keep it here and decide it
  when the till's void screen is designed.
  [Detail](backlog/till.md#cash-handed-back-for-a-voided-cash-sale-is-recorded-nowhere)

- **For the owner's redesign of the table screens and review of the device screens** (remaining work). Holds A893, A856, A859, A550 till booking warnings, A672,
  A470.
  [Detail](backlog/till.md#bundle-for-the-owners-redesign-of-the-table-screens-and-review-of-the-device-screens)

- **A474 — today's floor changes on the till: follow-ups (2026-10-11).** Decide whether
  Back to saved place needs its own refusal when the last reset's plan no longer has the table. Left
  open by A429 slice 4 (#1526).
  [Detail](backlog/till.md#a474--todays-floor-changes-on-the-till-follow-ups)


- **Other till surfaces have not been checked against the forms rule.** The payment and weighing
  steps, the dish options picker and supervisor approval hold their buttons before any
  press. The Refund sheet marks its approver picker as required. Whether a number pad or a choice
  picker counts as a form is open. Left open by C47.
  [Detail](backlog/till.md#other-till-surfaces-have-not-been-checked-against-the-forms-rule)

- **Guest-facing QR, online ordering, delivery, online booking** (bundle of 4, size L, waits for another entry). Holds A508, A509, A1012, A1013. [Detail](backlog/till.md#bundle-guest-facing-qr-online-ordering-delivery-online-booking)

- **A1513. Take orders from the delivery apps: Glovo, Uber Eats, Just Eat (owner, 2026-11-11).**
  After go-live, not at it. Today staff would type each app order into the till by hand. Needs a
  design, including whether to connect each app or one service that gathers them all, and sending
  them the menu (owner, 2026-11-24). Not started. A delivery-app order is always taken away.

- **A1514. Share bookings with TheFork and Reserve with Google (owner, 2026-11-11).** Later: Waitron's
  own booking system, including online booking (A1013), works first. Without it, a venue taking
  bookings in both places can double-book a table. Not started.

- **One measuring pass over the till at 390 and 1024** (1 entry remains for the owner's floor-map redesign). [Detail](backlog/till.md#bundle-one-measuring-pass-over-the-till-at-390-and-1024)

- **Loose ends left by service Task 5 (#750, kitchen, pass and table screen by group).**
  - Each new group Ready command moves the party's revision, so a waiter's open table screen meets
    `party.out_of_date` after it and reads again.

- **Loose ends left by service Task 11 (#916, cancellations, comps and discounts; B11a–B11g).**
  The adjustment history records who approved, but not whether the bill's comp limit or the refund rule,
  rather than the reason, is why.
  [Detail](backlog/till.md#task-11-916-cancellations-comps-and-discounts-b11ab11g)

- **Loose ends left by service Task 16 (#981, counter handover).**
  Till-profile defaults.
  [Detail](backlog/till.md#task-16-981-counter-handover-with-b25-b26-b29-b30)

- **Loose ends left by service Task 17 (#991, a bill left unpaid).**
  A dish the kitchen is not making blocks the departure; the table screen reads a credited
  presented bill at its full amount; a presented bill keeps its old label when it is invoiced.
  [Detail](backlog/till.md#task-17-991-a-bill-left-unpaid)


- **Loose ends left by the table actions plan (Task 8, #869; C77/C86; C84).**
  [Detail](backlog/till.md#tables-parties-and-bills--the-tills-table-actions)

- **Later: optional seat/guest item assignment (owner, 2026-09-20).** Include shared items when this
  is designed. For now, orders remain at table/tab level and staff select items manually when
  splitting bills; seat assignment is not a prerequisite for the service workflow.
  Looked at again 2026-12-16 from Square, which lets a dish be the table's or Guest 1, 2… only in
  the dish's own sheet. The owner wants it for delivering to the right person, allergies by guest
  number with an optional name ("holding "comensal 2" opens it and allows you to edit the name and
  allergies"), and paying by guest; a strip of guests on the order screen was drawn
  (`~/waitron-campaign-shared/mockups/2026-12-16-guests/`) and set aside as "too invasive": it
  competes with the bill selector, and the menu cannot know the guests before the order has a place.
  Square's way, in the dish's sheet only, is the starting point. Owner: "i wonder if we shouldn't get
  the rest right before we embark on this change", so it waits for A2084 and the table-screen work.

- **Later: staff-to-table assignments (owner, 2026-09-20).** Design assigning responsibility for
  tables to staff, including handover and how assignments appear on the floor dashboard. The current
  workflow discussion assumes no assignments; they are not a prerequisite for the dashboard.

- **The three displays walked end to end** — [ui-review.md](ui-review.md)'s areas, at the real box,
  as part of walking the box with the printers; with the owner present, after 2 November (owner,
  2026-10-17).

- **Qualify printer identity at enrolment.** The device enrolment design's separate printer track remains. [Detail](backlog/till.md#bundle-printer-identity-at-enrolment)

- **Loose ends left by W97 (#1311).**
  - A disabled device's profile approvals come back when a join enables it again (unchecked
    whether that is wanted).
  - The profile editor also reads people, so it needs `person.manage` beside
    `venue.configure`; no role holds only the latter today.
    [Detail](backlog/till.md#the-profile-editor-reads-people-and-the-venues-departments-and-zones)


- **Uploaded font files for themes (owner, 2026-10-20, A841 Q7 B) — after A841.** A theme's Typeface
  may also be a font file the venue uploads, so every screen draws the bar's own face.
  [Detail](backlog/till.md#uploaded-font-files-for-themes-owner-2026-10-20-a841-q7-b--after-a841)

- **Reads that need one consistent view wait in the write queue (Task 7, #719; A1950).** — the
  menu poll and a table's bills read wait their turn in the write queue until the store offers a
  consistent read.
  [Detail](backlog/till.md#reads-that-need-one-consistent-view-wait-in-the-write-queue-task-7-719-a1950)

- **The till's home page (Task 9, #729).** — left open by the menus plan. Every menu read from an
  enrolled device also reads the device and the till's setup.
  [Detail](backlog/till.md#the-tills-home-page-task-9-729)

### Printers, the print agent and receipts


_Formerly A3, A8 and B6; part of A9._ Detail: [backlog/printers.md](backlog/printers.md).

- **A print agent somewhere other than the box** (bundle of 3, size L, waits for another entry). Holds A1203, A1204, A1175. [Detail](backlog/printers.md#bundle-a-print-agent-somewhere-other-than-the-box)

- **One session at the real box: printers, paper, tax QR, the drawer** (size S, needs the real hardware). Holds the remaining A739, A773 and A552 checks. [Detail](backlog/printers.md#bundle-one-session-at-the-real-box-printers-paper-tax-qr-the-drawer)

- **Measure one-job print pulls on the box.** Physical throughput, authentication and large retained queues remain unmeasured. [Detail](backlog/printers.md#measure-one-job-print-pulls-on-the-box)



- **The virtual PDF printer.** Print-payload retention is handled by daily housekeeping; virtual PDF output remains.
  [Detail](backlog/printers.md#the-virtual-pdf-printer)

- **A4 layouts and full invoice delivery status.** Decide which roll printouts also need A4. Show the billed invoice’s delivery status when opened from a refund or correction.
  [Detail](backlog/printers.md#a4-layouts-and-full-invoice-delivery-status)

- **A4 receipt copies.** When adding A4 receipt printing, have the copy-audit writer require a
  receipt-page job. Test that it accepts a receipt page and refuses an A4 invoice page.

### Payments and card readers


_Formerly A6, and the old Track C's payments items; part of A9._ Detail: [backlog/payments.md](backlog/payments.md).
See [device equipment defaults](backlog/till.md#device-equipment-defaults-w100-1332-owner-kept-every-default-2026-10-07) for how a default reader reaches a till.

- **Test a card reader from the Prepare Dashboard (A2002, #5908).** Add the Card readers action
  for the SumUp charge and refund after the owner approves its drawings. The
  [SumUp plan](superpowers/plans/2026-12-12-i-a2002-prepare-reader-check.md) records the server
  operation. Stripe is a separate cut.

- **Card reader paired step's ticks.** On the paired step of pairing a card reader, decide whether
  the shared ticks gain an option for frame r12's 20 px boxes and rows without dividing lines (left
  open by A1806 and by A1854, #5407; [A1854 spec](superpowers/specs/2026-12-04-a1854-card-readers-design.md)).

- **A742 — the guest types what they pay, and a tip (owner, 2026-10-15; on the backlog, NOT to be
  queued yet).** A flow where staff hand the device to the customer, who enters how much they want
  to pay of the bill and optionally adds a tip, then hands it back or pays on the reader. Builds on
  the staff's shared An amount screen in Pay from a table or Counter order and the bill payments
  design's tips. The guest amount flow still needs a design. TILL-REDESIGN-1 lets guests choose a
  suggested card tip or enter a total that includes their tip. This works on the whole bill, on
  each share of Split equally and on the dishes a guest pays for on Items, where a tip agreed on
  the whole bill is shared out.


- **Stripe adapter upkeep** (bundle of 6, size S). [Detail](backlog/payments.md#bundle-stripe-adapter-upkeep)

- **The SumUp Solo experiments.** Physical decline behavior, the statement/fee check and remaining
  connection probes are open. No further paid request unattended.
  [Detail](backlog/payments.md#the-sumup-solo-experiments)

- **The deli's outage card machine.** Buy the standalone machine and
  replace estimated prices with real quotes.
  [Detail](backlog/payments.md#the-delis-outage-card-machine)

- **What #329 left open:** adding or adopting a reader does not shut out a provider disconnect at the
  same moment (an accepted race).

- **The SumUp reconciler** — other-provider and cash-only qualification.
  [Detail](backlog/payments.md#the-sumup-reconciler)

- **A SumUp API drift-detection suite** on a Virtual Solo in a sandbox merchant account — would have
  caught the #312 refund-unit bug. Needs a sandbox account and a CI secret.

- **Tap to pay restore** (bundle of 1, size M, needs the owner). [Detail](backlog/payments.md#bundle-tap-to-pay-restore)

- **A793 — tips: who a tip belongs to, how it is shared out, and what payroll gets** — NOT
  APPROVED: the owner (2026-10-18, on Q38): "Leave this for now. Back to the backlog. It needs a
  bigger brainstorm." Next: that brainstorm with the owner, before any build or further question.
  [Detail](backlog/payments.md#a793--tips-who-a-tip-belongs-to-how-it-is-shared-out-and-what-payroll-gets)

### Users, sign-in and the dashboard shell

- **A2010. One account section on every device, so staff never need the dashboard (owner,
  2026-12-11).** Add You to the kitchen screen's ☰ for anyone with a PIN. Retire the token column and the
  issuer's no-code branch.
  [Spec](superpowers/specs/2026-12-11-a2010-account-section-design.md)

- **A1089: account-access recovery needs an authenticated decision when no offered sign-in works.**
  The passkey refusal offers retry, password entry and an emailed password reset. These do not
  reactivate a disabled account or replace unavailable email delivery. Design a recovery choice
  that offers any required administrator sign-in at the refusal, preserves account privacy and
  explains its effect before changing access.
  [Correction](backlog/self-service-refusals.md#sign-in).

- **A1437. Dashboard sign-in and SMS through Cloud — email/browser checks, enrolment and SMS.**
  Google proof and the later sign-in steps remain in the
  [design](superpowers/specs/2026-11-09-a1437-dashboard-sign-in-rules-design.md). [Detail](backlog/dashboard.md#a1437-dashboard-sign-in-and-sms-through-cloud--emailbrowser-checks-enrolment-and-sms)

- **A1844. Every item the dashboard opens is a real link** (owner, 2026-12-04, "i agree"). Ctrl-,
  Cmd- or middle-click, or the right-click link menu, opens the item in a new tab: the list with
  that item's window open. Each table row becomes one link; item windows without an address get
  one, and Back closes them. In Modules, card provider rows and Configure open from a link.
  In Translations, the language row links to All names and its missing count links to Missing names.
  In Appearance, saved themes open in the Look card from their row or Edit link.
  Menus, Set menus, Extras, Options, Orders, Card readers, Devices,
  Device profiles, Printers, Departments and zones, Periods, Products, placed set menus in Menu
  Structure, and Units have row links. Open in Menus and Set menus and Edit on product and variant rows are links too. Edit links also open devices, device profiles and card readers.
  A unit’s Edit and Products windows each have an address. Card readers links directly to Card
  providers. Edit and the swatch link to the editor for a saved section in Menu Structure.
  Edit links to the placement editor for a saved included menu. Structure's Edit product and photo
  links open the editor over the same menu. Saved variant rows and Edit link to the small form from
  Products and Menu Structure. Open links to the full variant editor. You can open attached Extra
  and Option lists in their own library editor in a new tab. Saved option rows and Edit open the
  saved option over its list. Courses rows link to Rename, and Customer-facing names has its own
  address. Saved cancel and discount reasons, Staff roles, Users and Access roles open from their
  rows or Edit links. In the Adjustment report, person and Guests links open their entries with
  the chosen business dates. Saved Prep stations and Print agents open from their rows or Edit links.
  Receipt and A4 printer editors open from Edit in the row menu or printer details. Calibrate
  printer links to step one. Extras and Options link to their editors from the row menu and Used by.
  In Purchases, the phone row and both Edit links open the received invoice over its list.
  In Bookings, the phone row and both Edit links open the reservation over its selected day.
  Payment numbers open the document over Invoices on its issue date for staff with Invoices access.
  Device profiles, Devices, Extras, Options, Orders, Card readers, Printers, Units, Periods, Users,
  Access roles, Prep stations and Print agents support dragging their row links to another browser tab. Other tables and
  item mentions are still open. A saved invoice address opens its preview over the dated Invoices
  list. If the invoice cannot be found, the list stays open with a dismissible notice. Invoice
  numbers in Order details and invoice rows in customer search open the preview for their issue
  day. Filing case rows, the shared › chevron and invoice links in the conflict notice open the
  case over Fiscal filing. Other rows that only open a record, including Invoices, show the same
  chevron. The single-case summary and individual incidents for listed open cases in Alerts
  and its bell open the case over Fiscal filing. Box status also links its one-case summary and
  refusal reasons that point to one listed open case. The alert pop-up links an eligible refusal
  or a single-case summary to its open case.
  Finished days rows and the worker and date picker link to the worker’s day over To approve.
  The Hours picker and worked-days list link to the inline day on Hours.
  Details on Hours and Edit on To approve open correction requests from their cards.
  Edit inside the inline Hours day opens its editor in another tab.
  Printer names in the wide Print queue link to printer details over the queue.
  [spec](superpowers/specs/2026-12-04-items-open-as-links-design.md).

- **A venue without Cloud gets no dashboard email codes, texts or Google sign-in (left by A1437).**
  The owner, 2026-11-09: require a Cloud login for now; supporting a venue without one "shouldn't be
  forgotten". Low priority.

Detail: [backlog/dashboard.md](backlog/dashboard.md).

- **A1912. Shared refusal lines.** Move the remaining local lines in Dashboard, Till, Setup and
  other staff surfaces onto shared feedback. In Dashboard, the remaining work includes
  feature-package forms, painters, and list and page actions. Decide placement for the Devices and
  Device profiles page errors. The menu-preview Publish refusal belongs with the Menus page header
  actions. Review the Backups page alert and reload notice, the receipt preview error, Menu patch's failed read,
  and Add to menus' failed read and structured placement result at their own surfaces. Check Split
  joined’s field styles after
  [A1976 PR 2b](superpowers/plans/2026-12-09-a1976-refusal-box.md#pr-2b-paid-the-sheets-and-the-windows-with-their-own-red-line),
  which covers Split joined’s request refusal and Department transfers’ Withdraw refusal. A1976 PR 2c covers app-level refusals. Its PR 3 covers the boards and Counter list.
  A2037's first part restyled the shared line these move onto.

- **Form implementation leftovers:** eventual summary retirement. [Detail](backlog/dashboard.md#bundle-form-implementation-leftovers)


- **Wt dialog lifecycle** (covered-dialog reinsertion and the department and zone wrappers). [Detail](backlog/dashboard.md#bundle-wt-dialog-lifecycle)

- **One session with real phones and password managers** (mostly run 2026-11-25; left: an iPhone, a security key, an account with no password, and what the Oppo session did not reach; size S, needs the real hardware). [Detail](backlog/dashboard.md#bundle-one-session-with-real-phones-and-password-managers)

- **What C38 left as it was (a generated display name is the first given name and first surname,
  #827, owner decision 2026-09-28).**
  [Detail](backlog/dashboard.md#what-c38-left-as-it-was-a-generated-display-name-is-the-first-given-name-and-first-surname-827-owner-decision-2026-09-28)

- **Every login failure is one answer (C95, #930, owner decision 2026-09-30)** — remaining form focus and reset timing.
  [Detail](backlog/dashboard.md#every-login-failure-is-one-answer-c95-930-owner-decision-2026-09-30)

- **Shared database-backed table paging.** Products stays on its current read until its own plan.
  [Detail](backlog/dashboard.md#shared-database-backed-table-paging-search-and-sorting).
  [Print Queue measurement and decision](backlog/dashboard.md#print-queue-keeps-its-current-read).

### Interface languages

_Formerly entries spread across the old sections, C125 among them; part of A9._ Detail: [backlog/languages.md](backlog/languages.md).

- **A1879. Refusals say what failed.** The fiscal audit covers filing, conflict recovery, clock and
  initial setup, including the producer guidance for `sif.producer_unset`, `software_producer.invalid`
  and `sif.producer_invalid`. In Setup’s restore screens, say when the master key is wrong even if
  the backup names no key (A1897 follow-up).
  [Plan](superpowers/plans/2026-12-05-a1879-refusal-copy.md)

- **Native speaker review** (bundle of 3, size S, needs a third party). [Detail](backlog/languages.md#bundle-native-speaker-review)

- **Regional languages** (bundle of 3, size L, needs the owner). C125, the staff screens in every
  official language, is off hold (owner, 2026-11-08). The shared waiting, retry and connection-failure
  labels, the box’s startup waiting, public handover and restore clock pages, Dashboard Returned
  invoices, and Find a bill’s cancellation and refund labels are staged for Catalan and Valencian.
  The till’s My schedule and Department transfers wording is also staged in both languages.
  Dashboard has staged Wi-Fi, checked shutdown, automatic upgrade, sign-in confirmation,
  password recovery and full-disk refusal wording.
  Check the shared restore clock window in both previews before enabling them.
  The till’s Galician catalogue, refusals and in-app help are staged. Complete the C125 release
  checks before offering Galician, including a reload with Galician saved as the staff language.
  [Detail](backlog/languages.md#bundle-regional-languages)


### Alerts, logging and diagnostics

_Formerly A5, and the logging part of A9._ Detail: [backlog/alerts.md](backlog/alerts.md).

- **A982. Logging Slice 2 — one-touch bug report.** Dashboard, setup and till browser-only preview/download
  are implemented by the [download-first plan](superpowers/plans/2026-11-08-a982-client-only-report-first.md).
  Setup API route names and stored capture with manager read/download remain;
  stored capture needs its own plan. Cloud forwarding and automatic crash/freeze reporting are separate.
  [Detail](backlog/alerts.md#logging-diagnostics--one-touch-bug-report-a9-slice-1-landed-192).

### Working time and staff

_Formerly A10; part of A9._ Detail: [backlog/workforce.md](backlog/workforce.md).

- **Fix my hours cannot record an arrival before the work date for an after-midnight rota
  shift (A2054).** If your shift starts at 00:30 and you arrived at 23:50 the evening
  before, the shift's card refuses that earlier time.

- **Wages / labour cost (SP16).** Gated on the labour advisor; not fiscal.
  [Detail](backlog/workforce.md#wages--labour-cost-sp16).

- **Inspector remote access to working-time records.**
  [Detail](backlog/workforce.md#inspector-access-to-working-time-records).

- **Have the labour advisor check working-time exports before go-live.**
  [Detail](backlog/workforce.md#advisor-review-of-the-working-time-export).

- **Payroll export waits for the gestoría's import format.**
  [Detail](backlog/workforce.md#payroll-export-and-unused-scheduling-tables).

- **Pay-period cadence changes need a rule after closure.**
  [Detail](backlog/workforce.md#pay-period-changes-after-closure).

- **A586. Each person's contract terms, from ready-made rule sets that warn and never refuse
  (owner, 2026-10-22).** Waitron does not follow or enforce each country's or region's law.
  After A585. Includes [overtime when a contract changes during the month](backlog/workforce.md#overtime-when-a-contract-changes).
  [Detail](backlog/workforce.md#a586-each-persons-contract-terms).

- **A587. Availability and personal preferences** (owner, 2026-10-22). After A586.
  [Detail](backlog/workforce.md#a587-availability-and-personal-preferences)

- **A588. A solver drafts the rota, as a paid Waitron Cloud feature (owner, 2026-10-22)**. After A587.
  [Detail](backlog/workforce.md#a588-a-solver-drafts-the-rota-as-a-paid-waitron-cloud-feature-owner-2026-10-22).

### Purchasing, recipes, stock and reports

- **Top sellers still counts 3 when one of 3 dishes sold on one line is cancelled; the right answer is
  2.** The money is right. A line's dishes come off the count only once all its money is back, for a
  dish on the receipt and, since A1950, for one a reopening added. Pinned as the known fault by "KNOWN
  FAULT: still counts 3 when one of 3 added in one row is cancelled" in
  `packages/reporting/src/top-sellers.test.ts`. A dish on a receipt is also still counted as sold
  when part of its money is given back, the receipt is then replaced, and the rest is given back on
  the replacement; no test pins that one.

- **Qualify the accountant workbook with a real accountant's import trial** before claiming
  support for a named accounting program. The period workbook is available from
  **Sales & takings**; [recorded-data limits](superpowers/specs/2026-11-11-a1511-accountant-export-proposal.md)
  remain, including editable purchases and no automatic accounting sync.

- **One design for supplier invoices and credit notes** (bundle of 2, 2 important, size M, needs the owner). Holds A1326. [Detail](backlog/back-office.md#bundle-one-design-for-supplier-invoices-and-credit-notes)

### The box: backups, upgrades and recovery

The owner accepts the [quiet-box backup read limits](backlog/box.md#quiet-box-backup-read-limits) to reduce bucket requests.

- **A1612. Redesign the restore page's review step ("Recovery allocation") so a person can understand it** (owner, 2026-11-26: "that screen is terrible, very hard to understand"). Designed with the owner (2026-12-13); being built in seven pull requests. [Detail](backlog/box.md#a1612-redesign-the-restore-pages-review-step-recovery-allocation-so-a-person-can-understand-it)
- **A1323. One master key for the venue (owner, 2026-11-04).**
  Build it beside A1187 and A1188, which change the same restore steps. It changes the fiscal authority check, so the owner lands it.
  The physical-box release checks include chip enrolment after startup. The installer slot stays pending a separate decision.
  [Detail](backlog/box.md#a1323-one-master-key-for-the-venue)


- **A1089: authenticated server-certificate recovery is missing from the public connection page.**
  [Detail](backlog/box.md#authenticated-server-certificate-recovery)

- **A1089: diagnose and correct conflicting backup keys in the app.**
  Add authenticated inspection and correction with a safe Stop. Keep both key records when
  the effective key cannot be confirmed. Qualify which key opens an existing backup separately
  from accepting a later submission.
  [Correction](backlog/self-service-refusals.md#backup-key)

- **A1089: a repeated restored-box first-start failure needs a specific remedy.** Keep the existing restart attempt and identify a persistent completion refusal before suggesting another action.
  [Audit](backlog/self-service-refusals.md#restore-start).

- **A1089: exhausted cleanup still needs a supported disk-recovery workflow.** Box status explains the backup-retention choice, its lack of immediate space recovery and leaving without changes. Provide an authenticated recovery choice when no reclaimable files remain and a new backup cannot fit; preserve database files, keys and saved backups.
  [Audit](backlog/self-service-refusals.md#backup-preparation).

- **A1089: a failed sealed-state refresh for an unrecognised cause needs a correction beyond a restart.** The alert names the cause (A1089 B2); missing own files now says it is a fault, and the owner's answer of 2026-11-11 plans no route for it. Do not promise current recovery keys before success.
  [Audit](backlog/self-service-refusals.md#backup-state).

- **A1089: bucket-copy host-configuration failures need guided diagnosis.** The refusal identifies the configuration failure. Backups offers Change backup location, Test, Save and turn on, and Cancel. A failure outside those fields still needs authenticated diagnosis and an applicable correction; preserve recovery keys and existing copies.
  [Remaining workflow](backlog/self-service-refusals.md#backup-stream).

- **A1089: a disputed bucket copy needs an ownership decision.** Establish which box is authorised to resume the copy before it writes again. Saving bucket settings and restarting the box can start a new copy attempt over a changed marker.
  [Audit](backlog/self-service-refusals.md#backup-stream).

- **A1089: unusable archive settings still have no repair beyond choosing them again.**
  Explaining or reconciling key numbers, restoring an old credentials key and rewriting the record
  remain open; left open by A1089's settings-evidence panel (#2244).
  [Detail](backlog/self-service-refusals.md#backup-settings)

- **Public TLS repair refuses linked layouts.** Healthy linked `tls/` folders still serve HTTPS,
  but a damaged linked folder or managed file cannot be repaired through the public guide. The
  public page offers retry, Check again and Stop; repairing a damaged linked layout remains open.
  [Detail](backlog/box.md#public-tls-repair-refuses-linked-layouts)


- **The Amazon S3 delete and archive rehearsal's open edges (A538-9).** Left open by #1668, in
  `apps/server/src/testing/` (`aws-request-recorder.ts`, `s3-delete-scenario.ts`,
  `s3-archive-scenario.ts`) and the runbook `docs/developers/aws-backup-rehearsal.md`.
  [Detail](backlog/box.md#the-amazon-s3-delete-and-archive-rehearsals-open-edges-a538-9)

- **Backup and restore carry-forwards (B2):** future non-database modules and physical power-loss qualification remain.
  [Detail](backlog/box.md#backup--restore--carry-forwards-b2)

- **Guide replacement address settings after a cold restore.** Replace manual configuration of
  the public management address and passkey domain with a recovery step that checks they
  match the replacement's address.
  [Detail](backlog/box.md#guide-replacement-address-settings-after-a-cold-restore)

- **A1483. Run natively on ARM before go-live.** The owner asked for ARM support on 10 November, then deferred it until go-live is near because ARM builds are slow.
  The published image and B3 installer currently support amd64 only.
  [Detail](backlog/box.md#a1483-native-arm-image-and-installer-before-go-live)

- **B3. The bootable USB installer** — Box status scans, joins and confirms forgetting saved Wi-Fi; release gates remain; design approved with changes; [six-slice plan](superpowers/plans/2026-10-26-b3-usb-installer.md).
  Signed boot/Secure Boot, other-stick and missing-container checks, failure/recovery screens, key sheets,
  update resealing and physical-device qualification remain release gates. [Detail](backlog/box.md#b3-the-bootable-usb-installer)

- **The box image carries the WireGuard link.** [Detail](backlog/box.md#box-image-constraints-b3)

- **Kiosk options, none built:** Chromium in the box image, every box (the owner's decision in B3's
  answers, 2026-10-21), and, later, Fully Kiosk resale for dedicated tablets.
  [Detail](backlog/box.md#box-image-constraints-b3)

- **The box the customer buys probably doubles as a till, so the image ships a screen and a browser** — owner, 2026-09-29; decided in B3's answers (2026-10-21): every box carries Chromium under `cage`, no desktop; its screen opens the dashboard after setup and can become a till like any other device ([B3 design §9](superpowers/specs/2026-10-21-b3-usb-installer-design.md)). [Detail](backlog/box.md#the-box-the-customer-buys-probably-doubles-as-a-till-so-the-image-ships-a-screen-and-a-browser)

- **a local maintenance account on each box** — belongs with B3; a discussion record, not an approved spec. Its remote-support half is tracked in Cloud and not approved. [Detail](backlog/box.md#a-local-maintenance-account-on-each-box)

- **A799. Real historical upgrade testing: folded into [A950's new plan](superpowers/plans/2026-11-09-a950-shorter-upgrades.md) (owner, 2026-11-09).** Its trial of the new release's database changes on a copy of the live data is A950's step 4, now; testing against real older releases is kept from go-live onwards. No separate A799 delivery. [Earlier detail](backlog/box.md#2026-10-23-a799-build-authority-and-history-selection).
- **A1016. Keep every box current and backed up, with no effort from the owner (owner,
  2026-10-22).** "Another super important part of the story especially for on prem is automated
  backups. We need to make it incredibly easy for users to upgrade, hopefully even automatically,
  and to give them good reasons not to fall too far behind, so that we don't end up supporting ancient buggy versions." Builds on the automatic upgrades entry below and on the off-box copy that the setup tour offers but never requires. [Detail](backlog/box.md#a1016-keep-every-box-current-and-backed-up)

- **A1049. The updater honours a version Waitron Cloud marks held (2026-10-24).**
  Belongs with A1016.
  [Detail](backlog/box.md#a1049-the-updater-honours-a-version-waitron-cloud-marks-held-2026-10-24)

- **A1050. A "can this venue trade?" check for a hosted server (2026-10-24).** Cloud's outside
  monitor calls it every minute (design section 5). It must exercise the server, not only its
  front door, and must not write fiscal records. Defined jointly with Waitron Cloud.

- **Automatic upgrades with rollback until a clean, running restart (A950).** A signed numbered release-to-release
  upgrade on a physical box, the first signed publication and live offer, automatic timer activation
  and paired upgrades are still open.
  [Detail](backlog/box.md#automatic-upgrades-with-rollback-until-a-clean-running-restart)

- **Finish the clock work: a check at every start and every change** (1 entry, size L, waits for another entry). Holds A798. [Detail](backlog/box.md#bundle-finish-the-clock-work-a-check-at-every-start-and-every-change)

- **Remaining bucket-copy limits** (an outage on a physical box at a venue's rate of sales; bundle of 1, size S, needs a physical box). [Detail](backlog/box.md#bundle-remaining-bucket-copy-limits)

- **Qualify clock confirmation through remote access** (bundle of 1, size M). [Detail](backlog/box.md#bundle-qualify-clock-confirmation-through-remote-access)

- **A1407. A full invoice AEAT refused for a future date is put right by a replacement R4, built 2026-11-15 and switched on 2026-12-01.** Whether the R4 "S" and R5 "S" replacements are the right documents is question 17 of the [19 November sheet](compliance/2026-11-19-adviser-meeting.md), added 2026-12-01. [Detail](backlog/fiscal.md#a1407-a-full-invoice-aeat-refused-for-a-future-date-is-put-right-by-a-replacement-r4-built-2026-11-15-and-switched-on-2026-12-01)

- **Resetting a box without a terminal** — open for the recovery page and boxes that joined another box. [Detail](backlog/box.md#resetting-a-box-without-a-terminal)

- **A venue preparing to go live sends real email through SMTP (A987) — BUILD.**
  Left: qualify invitations, resets and email-change codes against the live test Cloud
  (BOX-EMAIL-RELAY), including an invitation after approving from System → Email. The paid Cloud
  plan and the remaining free notice work are also open.
  [Detail](backlog/box.md#a-venue-preparing-to-go-live-sends-real-email-through-smtp-owner-2026-10-03--open)

- **A1679. Qualify paid venue email with the matching Cloud release and finish the remaining alerts.**
  [Detail](backlog/box.md#paid-venue-email-qualification-and-delivery-follow-up-a1679)

- **A venue on Microsoft 365 uses its own mail server (owner, 2026-11-23).**
  From the end of December 2026 Microsoft switches off password sign-in for sending mail by
  default, so a saved password stops working; support "Sign in with Microsoft" for the venue's
  mail server, but not immediately (owner: "microsoft 365 we should support but not
  immediately"). Until then, a Microsoft 365 venue can choose "Waitron sends as your domain"
  (Cloud's venue-email design).

- **A box in first setup still sends a test email through a mail server whose login the caller
  holds (A987 review, 2026-10-22) — OPEN.**
  [Detail](backlog/box.md#a-box-in-first-setup-still-sends-a-test-email-through-a-mail-server-whose-login-the-caller-holds-a987-review-2026-10-22--open)

### Replication, failover and the cloud

- **A1438. Code Waitron and Cloud share, published like ui-core (owner, 2026-11-08).** Remaining: the sign-in
  rules (with A1437 and Cloud's D608), then the message list and texts (with Cloud's D610 and the
  email relay). [Detail](backlog/replication-cloud.md#a1438-code-waitron-and-cloud-share-published-like-ui-core-owner-2026-11-08)

- **A2003. Public Demo pilot and going live (owner, 2026-12-11).** Verify public Demo signup on a
  released on-prem box after following its trust guide, before opening signup in Cloud.
  Live import keeps the same taxpayer’s printed menu paths offline. Connect still needs to switch
  the Cloud venue, republish the menus and restore online addresses, Remote access and daily Cloud
  backups where enabled. Verify the printed link and restore a backup with Lane G.
  [Go-live plan](superpowers/plans/2026-12-16-i-a2003-preparation-go-live.md)
  covers switching the imported venue. Copying its setup to open a second venue remains separate.

- **Everything needing a third box or a Cloud peer** (bundle of 8, 1 important, size L, waits for another entry). Holds A1205, A1275, A1276. [Detail](backlog/replication-cloud.md#bundle-everything-needing-a-third-box-or-a-cloud-peer)

_Formerly _Afterwards_ and _Cloud connection integration_._ Detail: [backlog/replication-cloud.md](backlog/replication-cloud.md).

Not in any track until the standalone primary is done.

- **ADDRESS-PROOF. Qualify address suggestions on the test box.** Try setup, the dashboard’s venue and registered addresses, and the till against the test Cloud in both languages, with suggestions available, off, over the cap and unreachable. [Finish plan](superpowers/plans/2026-11-24-address-lookup-finish.md#pieces)

- **A1018: physical-box qualification remains the owner's.** The local two-box test covers a
  controlled handover and a reset/rejoin emergency takeover with Veri*Factu. Cloud emergency start
  stays with A1188; Cloud-to-box handover stays with A1505.
  A1505 has a [dependency record](superpowers/plans/2026-11-17-a1505-cloud-to-box.md); its build plan waits for P6/D634 and the joint hosted formats.
  [Local receipts and remaining qualification](backlog/replication-cloud.md#a1018-agree-and-build-the-hosted-writer-stop-proof-contract)

- **A947 owns the spare's authenticated switch screen** (watcher, 2026-11-08); the spare's
  dashboard is retired. [Decision](backlog/replication-cloud.md#decisions-and-deliberate-limits).

- **A stepdown that reaches a waiting box after it has decided to go on still restarts it, with
  nothing stopped first.** The box sells under its full start until the restart, which can overlap
  the box taking over. Refusing it instead was tried and dropped: the new main box sends its chart
  once per start (`postChartToSource`), so a refused box could go on selling. Closing it means handing a late
  stepdown to the full start's own handling once that is mounted (`apps/server/src/boot.ts`).
  Left open by WAITING-START-ENDS.


- **A venue with no module that can prepare a promotion cannot hand over.** A venue without
  Veri\*Factu is refused `handover.venue_not_supported` before anything is recorded, because no
  plan yet builds its path, including whose invoice series the new main box takes. A947 3b's table
  expects Slice 5 to reach these venues. Left open by A1018 Slice 5 (Ruling P9).

- **A1342: remaining returned-record facts and qualification.** Payment-clash acceptance is an
  internal API without a screen. Sale lines, reprints and real-box qualification remain open, and two
  boxes' corrections of one receipt can still be refused or misnamed when the earlier box's arrives last.
  [Detail](backlog/replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset)

- **A1660 piece 5: cancelling an old receipt after an emergency switch.** Not built: filing a
  correction to zero against a receipt the old box printed for a bill the spare invoiced again.
  Until then, once the old box returns its receipt, such a bill shows on Handover intervals'
  **Bills from before a switch or restore** as **Received, no payment** beside this box's own
  invoice. Before that, its old box's invoice reads **None**. [Design](superpowers/specs/2026-11-30-a1660-bills-after-emergency-switch-design.md)

- **A third box's chart can leave another box serving-secondary and filing.** The remaining
  third-box cases from A1342 need their own approved scope; the owner accepted the two-box bucket
  stop as clearing A947 3b-6 on 2026-11-09. [Detail](backlog/replication-cloud.md#a-box-the-chart-no-longer-names-main-keeps-filing-its-earlier-records)

- **The preparation budget still limits later operations.** A1724’s two test spares filled with
  prepared revisions had room for two more wait-and-select attempts after promotion.
  [Detail](backlog/replication-cloud.md#the-preparation-budget-still-limits-later-operations)


- **Two safe handover states stay open for good.** A box handed a fencing chart between the role and
  its record, then killed, stays restricted at `filing_assumed`; one handed it between the venue save
  and the role, then killed, stays a mirror holding an activation row and its own SIF. Neither sold
  or filed in the runs, and no route clears them. Left open by A1018 Slice 5.


- **A1185: a venue not yet connected sees no prices.** Left open by A1185.
  [Detail](backlog/replication-cloud.md#a1185-a-venue-not-yet-connected-sees-no-prices)

- **A1418. A box records how it stopped, and a replaced box stays stopped (owner, 2026-11-07).** The
  [remaining slices](superpowers/plans/2026-11-26-h-a1418-box-stop-intent.md) cover more
  shutdown choices and checking for replacement through Cloud. Other evidence that a box was replaced
  still needs a decision. [Detail](backlog/replication-cloud.md#a1418-a-box-records-how-it-stopped-and-a-replaced-box-stays-stopped-owner-2026-11-07)

- **A1425. Every restore takes its own identity (owner, 2026-11-07).** A restored box still
  keeps the old box's identity. Check for replacements beyond the original disk and give
  each restored box a new identity. The local archive plan waits on Cloud and A1188.
  [Detail](backlog/replication-cloud.md#a1425-every-restore-takes-its-own-identity-owner-2026-11-07)

- **A1188. Someone at the venue can start the venue in the cloud when the box has died (owner,
  2026-10-29).** Part of A1018 and Cloud's P6. The hosted start still waits for Cloud's launcher, part 4's declaration and activation, and year-sized timing qualification.
  [Detail](backlog/replication-cloud.md#a1188-someone-at-the-venue-can-start-the-venue-in-the-cloud-when-the-box-has-died-owner-2026-10-29)

- **Remaining setup and failover gaps** (bundle of 4, size M). Membership trust still needs a
  decision when an optional peer refuses and the returning box cannot read verified proof of removal.
  [Detail](backlog/replication-cloud.md#bundle-remaining-setup-and-failover-gaps)

**The on-prem mirror.** Two local boxes with failover are built and checked on real boxes; this
section records what remains.

- **A1567. Before the first two-box venue goes live: rehearse the parts the 18, 20 and 23 November
  runs did not show** (watcher, 2026-11-23; the design makes the rehearsal a condition of going live
  on two boxes). On real boxes: a plug pulled mid-sale, the old box rejoining as the spare by
  itself, a switch back, a switch with the internet unplugged, and every box's and till's clock read
  at the start and the end. On till hardware: two-part `.local` names, the name cache after the main
  box dies, a passkey at each way in, and the same-site cookie. Needs the owner at the boxes.
  [Design §11](superpowers/specs/2026-10-21-a947-two-box-failover-design.md#11-build-order-slices-35-as-pull-requests)

- **A1273: the shared key ring has no rotation path to the spare.** A spare gets the main box's
  ring only when it joins. Since 3b-5b, `waitron-credentials rotate` refuses while a pair link
  exists (decision D7); the bucket-copy risk in the detail stays open.
  [Detail](backlog/replication-cloud.md#a1273-the-shared-key-ring-has-no-rotation-path-to-the-spare)

- **A1296: code-quality follow-ups from A947 slice 3a's finish review.** Parallel venue and node
  handle types, staged node-copy opening and the remaining transaction stages.
  [Detail](backlog/replication-cloud.md#a1296-code-quality-follow-ups-from-a947-slice-3as-finish-review)

- **A1282: browser trust after a connection repair replaces the certificate authority.** The browser
  check refused Servers, alerts and disk-stop reads with `ERR_CERT_AUTHORITY_INVALID`.
  [Detail](backlog/replication-cloud.md#a1282-browser-trust-after-a-connection-repair-replaces-the-certificate-authority)

- **A1552. The Servers page is complicated and hard to read (owner, 2026-11-18; needs the owner
  before anything is built).** The owner's point from the two-box test of 18 November, as that
  session recorded it. A redesign needs the owner to say what the page should show. Seen at that
  test: the spare's delay moving between 1 and 32 seconds, which is how that figure is built.

The membership, promotion and rejoin arc remains in the tree. What remains, largest first:

- **Status, alarms and the operator surface for replication.** An operator needs to see whether the
  standby is keeping up, and to be alarmed when it is not.

- **Fiscal-certificate distribution** — rebuild on the asynchronous adopt. Open design question:
  how the dormant certificate is protected when the seal must happen after the initial copy.
  [Detail](backlog/replication-cloud.md#fiscal-certificate-distribution)

- **Node-role collapse** — derive ONE `NodeRole` at boot from the membership document and pick one
  rule: every role change is a restart, or the worker-lifecycle manager — not both.

- **The mirror as a backup destination.**

**Cloud integration and SQLite work.**

- **Loose ends left by the Cloud connection integration.** Customer remote setup UI and production
  deployment remain open. Repeat the Test Cloud emergency takeover with Cloud paired after the
  spare joins (D685).
  [Detail](backlog/replication-cloud.md#loose-ends-left-by-the-cloud-connection-integration)


- **A951-S provider trials.** Public staff-name changes and certificate renewal still need joint
  qualification. Translate all returned one editable menu suggestion on the test box;
  the live Google address trial remains open. Keep the approved consent and request limits.
  Idle gateway recovery still needs testing through Cloud’s staff and public HTTPS routes.
  [Detail](backlog/replication-cloud.md#a951-the-boxs-lasting-tunnel-and-public-certificate-client)

- **Waitron retains:** first-contact trust bootstrap; and the cloud-standby end-to-end proof. Do not restart the cloud-standby work until the boundary contract is settled.
  [Detail](backlog/replication-cloud.md#waitron-retains)

- **Loose ends left by the SQLite failover-loop prototype gate.** Provider qualification,
  promotion generations and the Cloud recovery contract remain open.
  [Detail](backlog/replication-cloud.md#loose-ends-left-by-the-sqlite-failover-loop-prototype-gate)

### CI, tests and developer tooling


- **CI incidents to watch.** The table groups retained CI sightings with their evidence and what to retain on recurrence, including the pauses during pnpm archive downloads and the first-hour PDF assertion in fiscal shard 2. [Detail](backlog/ci.md#ci-incidents-to-watch)

- **Finish qualifying CI's server routing and action setup** (bundle of 2, size M). A1424/A1440 still need an image guest, remaining-workflow evidence and the full-day queue measurement. The bundle remains open. [Detail](backlog/ci.md#bundle-qualify-cis-server-routing-and-action-setup)

- **Get ready for A1308's history rewrite (A1306 and CI's concurrency groups)** (bundle of 2, 1 important, size M, waits for another entry). Holds A1306. [Detail](backlog/ci.md#bundle-get-ready-for-a1308s-history-rewrite-a1306-and-cis-concurrency-groups)

- **A1251. Finish qualifying and reviewing historical PRs that skipped the Claude run-it review.**
  Exclude documentation-only changes, verified test-data/name renames and changes already reviewed.
  Review each remaining squash against its parent and check findings against current main before
  opening a repair.
  [Detail](backlog/ci.md#a1251-finish-qualifying-and-reviewing-historical-prs-that-skipped-the-claude-run-it-review).


For package distribution and the four-minute target, use the
[CI job layout](developers/ci-and-gates.md#ci-job-layout-and-scheduling) and the
[duration-table refresh instructions](developers/ci-and-gates.md#package-duration-tables).
[A2079](backlog/ci.md#ci-incidents-to-watch) still needs a passing Till coverage merge. All nine
groups passed, but statement coverage was 97.97%, below the required 98%. Check the next
full run with the new Back and Cancel tests for allergies and Close without paying.
Check the next two scheduled UI runs for another canvas stall.
The [A1740 plan](superpowers/plans/2026-12-01-a1740-typecheck-split.md#one-pull-request) records
the main-run timing check for the two typecheck jobs.
For Shared, see the [mutation shard layout](developers/ci-and-gates.md#shared-mutation-shards).
For db, Shared, ui-core and ui mutation packing, use their
[cost-table refresh instructions](developers/ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).
A2061 owns the UI mutation score gap. Run [49721403576](https://github.com/clintongormley/waitron/actions/runs/49721403576)
lacked job 41’s report. Check the split jobs’ times and the 90% floor in a full UI run on main.


For browser storage checks, inspect the operation's own entry and every write, comparing complete
values rather than PIN substrings inside random IDs. See the
[testing guide](developers/testing-guide.md#check-stored-secrets-as-values-and-inspect-every-write).
The cited refund test checks `setItem` calls and its own final entry; direct property assignments
under another key fall outside that check.

- **Whether the checkout stalls were a GitHub-side incident remains unverified (A935).**
  A1178 adds checkout-stage traces and stored-pack measurements in CI and licence jobs;
  a hosted recurrence reached `fetch_refs` with an unfinished `index-pack`, without distinguishing
  transfer from indexing.
  [Detail](backlog/ci.md#whether-the-2026-10-20-checkout-stalls-were-a-github-side-incident-was-not-checked-a935).

For database fixtures filtered by business day, make the boundary explicit and exercise the
changeover. See the [testing guide](developers/testing-guide.md#a-recent-timestamp-can-belong-to-the-previous-business-day).

- **Vitest settings: remaining measurements** (bundle of 2, size M). Worker pins need a loaded runner, and the setup optimizer control was inconclusive. [Detail](backlog/ci.md#bundle-vitest-settings-remaining-measurements)

- **A1398. Test-file inventory only on a same-count mismatch; more Till groups once Waitron Cloud admits them** (2 entries). [Detail](backlog/ci.md#bundle-a1398-pack-the-other-packages-test-shards-by-measured-time)

- **A668-5. Remaining captured root-test failures.** [Detail](backlog/ci.md#a668-5-normal-push-recurrence-2026-10-16).

- **Test-helper debt:** `provisionTestVenue(db, overrides)` for `apps/server`'s sixty-odd suites and a
  shared `useFiscalMirrorPair()` for the two-clone fiscal suites.

- **What the stream pause test's last-restore fix (A387, #1398) left open:** a local Linux run
  keeps the machine's own loopback and can still meet the stall (how often was not measured), and a
  box's restore over a real network was not measured.

- **Unused peers, versitygw binds, fiscal callers and gaps between saved-origin binds still need port ownership (A80/#740, A907, A1152).**
  [Remaining caller audit](backlog/ci.md#what-the-landing-port-fix-a80-pr-740-left-open).
- **Give the failover bench an endpoint that stays refused for its lifetime**, preserving its bounded actual-ECONNREFUSED probe and SDK/Litestream consumers.
  [Detail](backlog/ci.md#give-the-failover-bench-an-endpoint-that-stays-refused).

- **drizzle-kit 0.31.11 left out `ON DELETE` when it generated an `ALTER TABLE … ADD … REFERENCES` on this engine, while its snapshot kept it.**
  [Detail](backlog/ci.md#drizzle-kit-03111-left-out-on-delete-when-it-generated-an-alter-table--add--references-on-this-engine-while-its-snapshot-kept-it).

### Dependency upgrades

_Formerly parts of B9 and Track C._ Open work:
[backlog/dependencies.md](backlog/dependencies.md).

- **A Vitest 5 retry still needs mutation qualification after the Stryker 10.1.1 update.**
  [Detail](backlog/dependencies.md#a-vitest-5-retry-has-to-re-measure-mutation--nothing-about-stryker-10-settles-it)

- **Collapse the two TypeScript entries back into one, once typescript-eslint supports version 7.**
  [Detail](backlog/dependencies.md#collapse-the-two-typescript-entries-back-into-one-once-typescript-eslint-supports-version-7)

- **What package manifests declare: floors and the root engines line** (bundle of 1, size S). [Detail](backlog/dependencies.md#bundle-what-package-manifests-declare-floors-and-the-root-engines-line)

- **The default browser floor rose, and no BROWSER floor is stated anywhere in the repo.**
  [Detail](backlog/dependencies.md#the-default-browser-floor-rose-and-no-browser-floor-is-stated-anywhere-in-the-repo)

### Modules, data and code health

_Formerly B8, parts of B9, and the old Track C's correctness items; part of A9._ Detail: [backlog/architecture.md](backlog/architecture.md).

The spec assigns the [monthly shared UI sweep](superpowers/specs/2026-12-02-one-of-each-ui-design.md#a1795--keeping-it-one-of-each) to the watcher.

- **A1799. One of each, round 2: loading, couldn't load, nothing here** (owner, 2026-12-02). Grey
  shapes while loading on every app (the till's first read, timer and notice), a pale red notice box
  with Try again for a failed load, a grey sentence centred in the list's frame for nothing here.
  Shared tables and the Menus and Set menus lists show the loading shapes. Servers and the alerts
  popup offer Try again after a failed list read.
  Catalogue editors and previews use shared first-read shapes. Products, Units, Extras and Options
  put the only Add action for an empty list in its heading. Shared loading shapes also appear in
  the shell, Modules, Cloud services, Backups, Box status, upgrade settings, Diagnostics, Devices
  and equipment profile selection. Printers keeps its single Add printer in the heading.
  Sales and its drawer close history, card-reader discovery, other card machines, Purchases,
  My Schedule, Hours and My hours use the shared first-read shapes. Sales, Overview and Hours
  show the shared sentence for confirmed empty reports. Staff keeps the only Add action in its heading.
  Venue settings, department receipt settings, Appearance, Departments and zones, the
  special-day painter and Bookings use the shared loading shapes. Bookings shows the shared empty
  sentence after the selected day has loaded. The Image library, Adjustment report, Rota, Staffing
  month and painters, Hours approvals and Fiscal filing use the shared loading shapes. The Image
  library picker and filtered results, the Rota without active areas, Hours approvals and filing
  case history use the shared empty sentence. The catalogue's Courses, Modifiers' Used by, Units,
  Copy dishes, Add products, Translations, menu preview, Online settings and Move folder windows use
  the shared shapes, sentence and panel. So do the windows that print or reprint a receipt or
  invoice, the SumUp comparison, Check card payments, Approvals, Planned vs actual and Email. Convert the remaining first reads and empty lists by area.
  Card readers, the Venue tab, Translations, the Menus editor, Box status, the Backups page, Devices, Printers, Handover intervals, Check card payments, Approvals, Email and the till's Department transfers each use one retry for reads
  that lose the box connection together. Check card payments does not while
  its SumUp comparison is open, which shows a second panel; A1799's last part gives that page one
  "Can't reach the box." panel. Until then Email can also show others, from its settings
  card and an opened message. Printers can show a second panel from the window of numbers when
  adding a print agent, or from the print preview. Shared delete previews, My hours and its day, and Till
  Clock in, Kitchen startup, device zones, the cash-float read and Department transfers use the same panel. So do the
  menu preview, the set menu editor, the list of menus to copy dishes from, Access roles, the
  Floor plan editor and Box status. So do the setting lookup window, Diagnostics' log, Cloud
  services' status, and the Backups page's status, backup location settings, recovery pack and What
  the box recorded window; their empty lists use the shared sentence. The Devices list and its
  pairing window's numbers, the Device profiles list, and Handover intervals with its returned
  invoices and copied bills use the same panel; a device profile's printer list uses the shared
  loading shapes and empty sentence. The print job preview and the Demo printer use the panel, shapes
  and empty sentence; the window of numbers when adding a print agent uses the panel and shapes; the
  printer window and the list of print agents asking to pair use the shapes and empty sentence. The
  Printers page's lists, its windows and its A4 test page's progress use the panel.
  Devices' other reads and a device profile's printers still show a failed read as a red line and
  need the shared failed-load panel, and the sign-in's session check keeps its own Read again.
  After a successful **Try again**, the shared panel moves keyboard focus to the same panel's Try
  again drawn again, or else the window's heading, the till's top bar title or the screen's heading,
  wherever Try again's handler returns the read. Retries that only send an event still drop focus to
  the page body: shared delete previews, Hours, attendance questions, attendance corrections, Hours
  approvals, the menu preview, the till's Hours, Clock in, device zones and the lock screen's kitchen
  read, and the reasons list when refunding a bill. So do Menus' publish-status table and the till
  account's clock, whose Try again does not hand back the read.
  Till Floor, Close drawer and Floor plans use the shared states. The shared table, till Basket,
  Counter and menu search use the common empty state. The alerts bell, Device home search, held
  orders and their Move to table picker, station queues and the station chooser, table and bill
  targets, spare and taken-off tables, readers, portions and joining also use that sentence.
  Pass keeps its own empty line after its out-of-date notice. The empty line has no live status role.
  [spec](superpowers/specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799),
  [plan](superpowers/plans/2026-12-02-a1799-load-empty-error.md).
- **A1308 closeout.** The 174 tables comprise 144 of the 145 planned tables, 24 later feature
  tables and six retained by recorded decisions. A1325 retired the planned `daily_closes` table.
  The audit found no missed removals. A1323 and A586 own the two conditional removals.
  The remaining checks cover a physical power cut and staff download timings on a physical box
  and with cold storage. The A1306 history rewrite needs its own window.
  [Detail](backlog/architecture.md#a1308-rationalise-the-tables-background-jobs-environment-variables-and-files)

- **`drawer_opens`: decide the remaining UPDATE/DELETE restriction (A805 follow-up).**
  [Table restrictions after the grants audit](backlog/architecture.md#remaining-table-restrictions-after-the-grants-record-audit)

- **Cloud's shared UI release still needs dependency updates and portal qualification.**
  Cloud's D579 owns dependency updates, the seven-day lag check and portal/image
  qualification under the [approved simple release plan](https://github.com/waitron-io/waitron-cloud/blob/main/docs/superpowers/plans/2026-11-06-simple-private-ui-release.md). [Detail](backlog/architecture.md#clouds-shared-ui-release-still-needs-dependency-updates-and-portal-qualification)

- **Loose ends left by the tenant-column removal (#378, 2026-09-16).** Index and key names that
  still read `tenant`.
  [Detail](backlog/architecture.md#loose-ends-left-by-the-tenant-column-removal-378-2026-09-16)

- **Go-live day steps.**
  [Detail](backlog/architecture.md#go-live-day-steps).


- **Regional demo screen qualification.** Inspect the seeded till, kitchen and dashboard in both
  screen languages, themes and phone/desktop widths when the stack is available. The regional cuts'
  local Mailpit start refused the absent Docker socket. [Detail](backlog/architecture.md#a913s-fix-items-general-code-english-only)

- **Qualify the split-table new-bill no-sale check.** Find a control that reaches the existing
  no-sale assertions with an unwanted sale or record. Existing probes have not established that
  they can fail; no product defect has been demonstrated.
  [Detail](backlog/architecture.md#a974-review-assertion-gaps).

- **A976. Finish the server's English test-venue defaults.**
  The detail also lists private staff, dish and record names still to check. Low priority.
  [Detail](backlog/architecture.md#a976-finish-the-servers-english-test-venue-defaults).


- **Country-pack follow-ons:** the authenticated address relay and its first provider adapter; phone
  normalisation in bookings; a supplier country/identifier scheme before validating purchasing tax
  IDs; the pack's module preset; the refused foral, Canary, Ceuta and Melilla jurisdictions; a
  territory picker in the setup wizard (it offers `ES-common` only).


- **Loose ends left by A483 (#1544).** Unselected fiscal protection, changed-trigger repair and
  the recursive-trigger check remain open.
  [Detail](backlog/architecture.md#loose-ends-left-by-a483-1544).

- **Guard asynchronous work sharing one transaction.** Await helpers in turn; the adapter warns
  that overlapping asynchronous nested transactions can release savepoints out of order
  (`packages/store/src/node-sqlite-adapter.ts`). The enforcement gap remains open. [Detail](backlog/architecture.md#guard-asynchronous-work-sharing-one-transaction)

- **SP-4 — the module UI surface on the TILL** (card-registry inversion, self-sourcing cards); the
  dashboard half is done. Migrate the remaining core dashboard screens onto the module UI seat.

### Data protection and legal compliance

_Formerly entries spread across the old sections._


- **A1405. Erasing a person's data blocks it first, inside the database (owner, 2026-11-06).** The AEPD says erasure means blocking, then destroying (Informe 0148/2019; LOPDGDD art. 32). It adds a table, so it waits for the A1308 table hold to lift. [Detail](backlog/data-protection.md#a1405-erasing-a-persons-data-blocks-it-first-inside-the-database-owner-2026-11-06)


- **A1077. The core table `order_group_hold_stations` has no retention row** (added by A756 PR 6;
  `docs/superpowers/specs/2026-10-16-a664-retention-table-inventory.md`, its 2026-10-23 line); its
  retention policy is the owner's to choose.

- **A664 — archive or delete a venue's old data once it no longer has to be kept.** Revised
  proposal adopted for specialist review (owner, 2026-10-17); relevant adviser agreement,
  build and verification remain open.
  Stays in the backlog until the advisers answer; question 48 is the owner's to send (owner, 2026-11-09).
  [Detail and audit](backlog/data-protection.md#a664--archive-or-delete-a-venues-old-data-once-it-no-longer-has-to-be-kept)


- **Third party licence notices** (bundle of 2, 2 important, size S, needs the adviser). [Detail](backlog/data-protection.md#bundle-third-party-licence-notices)

- **A980 — data protection, Waitron's side.** Design revision 2 (2026-10-24) records the owner's
  ten answers. The staff download still needs the remaining fiscal and module actions. S9 and S11
  wait for the specialists.
  [Detail](backlog/data-protection.md#a980--data-protection-waitrons-side)

### Later and parked

_Formerly the "Later and parked" paragraph under What's built._

**Later and parked** (no owner decision pending; reopen when work reaches them).

- **A1507. Google sign-in, built in, through one Waitron-owned Google setup.** Not a go-live
  requirement (owner, 2026-11-11). [Detail](backlog/later.md#a1507-google-sign-in-built-in-through-one-waitron-owned-google-setup)
- **Waitron files with its own certificate for cloud-failover customers.** Parked (owner,
  2026-11-28): every box files with its customer's representative certificate for now. Later, a
  paying cloud-failover customer's box would hand its records to a Waitron Cloud filing service
  that sends them under Waitron's own certificate, so a cloud box can look them up after a failure.
  [Detail](backlog/later.md#waitron-files-with-its-own-certificate-for-cloud-failover-customers)
[Detail](backlog/later.md#later-and-parked)

---

## Coordination between sessions

Each piece of work runs in its own worktree so sessions do not edit the same files. Rules, each
already paid for:

- **Concurrency follows measured headroom, never a count** (CLAUDE.md §2). Before a heavy run check
  free memory and the heaviest processes, then scale to what is free.
- **Whoever lands second rebases — only on a GitHub conflict or a failed landing check.** A PR that
  is merely `BEHIND`, or whose code overlap passes the four landing checks, lands as is with
  `gh pr merge --squash --admin` (CLAUDE.md §6). Module-owned
  migrations are regenerated on rebase per CLAUDE.md §3's recipe.
- **Shared files:** `apps/server/src/boot.ts`, `CLAUDE.md`, `packages/db`'s core schema and
  migrations, the dashboard printers screen, and this file (each session edits its own entries).
- **Instruction housekeeping keeps rules in `CLAUDE.md` and receipts in the developer topic files.**
  Follow §7. See the [pointer limits](developers/writing-claims.md#root-instruction-receipts-retained-on-2026-10-14)
  and the [CI](developers/ci-and-gates.md#root-receipts-moved-on-2026-11-24),
  [UI](developers/conventions-ui.md#root-receipts-moved-on-2026-11-24) and
  [data](developers/conventions-data.md#root-receipts-moved-on-2026-11-24) excerpts from 24 November.
  There is no size gate.
- **Comments are cut on touch, and pruned deliberately one package per pull request** (CLAUDE.md
  §1). [Decision](backlog/architecture.md#comment-pruning)
- **Update this file as entries finish**, in the same PR (_How to keep this file honest_).

**Run path (local; no hardware, cloud, or AEAT cert):** `wa-wt demo <worktree-name>` → default till
<http://localhost:5190/app/>, dashboard <http://localhost:5191/>, setup <http://localhost:5192/setup/>, server
:8080 (the owner's stack; Claude's stacks get the ports `wa-wt ls` shows). The till enrols itself
on first load in dev mode. Till PIN **5555**; dashboard **owner@demo.waitron.local / dashPass123**.
`dev:setup` seeds three menus (~44 products with images), a floor plan (5 zones / ~16 tables),
staff on PIN 5555, and ~28 days of back-dated preproduction sales — seeded in English by default,
Spanish via `WAITRON_SEED_LOCALE=es-ES`, except the customer-facing languages, which are the Madrid
venue's: Spanish by default with English beside it. `wa-wt onboarding <worktree-name>` for a fresh
shipping-style wizard; `wa-wt reset demo|onboarding [worktree-name]` wipes and rebuilds the owner's
shared venue (Claude: from the main checkout only); `wa-wt reset own demo|onboarding <worktree-name>`
rebuilds Claude's own copy.

---

## Standing decisions

- **A box in setup mode may be trusted by mistake while it answers the venue's name; accepted, with a warning where it offers its certificate (owner, 2026-11-21, A947).** [Decision and limits](backlog/replication-cloud.md#decisions-and-deliberate-limits).

- **Main pushes keep quick checks; package tests run on PRs and full runs (owner, 2026-11-08, A1452).** [Exceptions and merge-risk decision](backlog/ci.md#decisions-and-deliberate-limits).

- **Keep the pre-push hook quick, with typechecking retained (owner, 2026-11-08, A1449).** The hook checks changed files for English (owner, 2026-11-24). [Decision and limits](backlog/ci.md#decisions-and-deliberate-limits). [Hook scope](developers/ci-and-gates.md#the-pre-push-hook).

- **Older PR heads may lack a newer workflow's browser smoke script (watcher, 2026-11-08, A1402).** Skip only an absent script with a notice; current source guards require it and existing script failures stay fatal. [Decision and limits](backlog/ci.md#decisions-and-deliberate-limits).

- **Investigate CI failures before retrying (owner, 2026-10-31, A1243).**
  [Decision and limits](backlog/ci.md#decisions-and-deliberate-limits).

- **Dashboard live reads follow the document lifecycle (A1229, 2026-10-30).**
  [Decision and limits](backlog/dashboard.md#decisions-and-deliberate-limits).


- **Joining tables suggests their combined seats, still editable (A747, owner, 2026-10-16).**
  Implemented for the till's joining and split windows and the dashboard's Add joined table.
  [Decision and limits](backlog/till.md#joined-table-seat-suggestions-owner-2026-10-16-a747).


From the 2026-09-05 whole-project design review and since. They supersede older spec text where they
conflict.

- **Box image identity (A490, owner 2026-10-11):** the script reports the commit and build time
  of each running Waitron image. [Decision](backlog/box.md#decisions-and-deliberate-limits).

- **One tenant per database everywhere, the cloud included, and the schema carries no tenant
  column** (2026-09-14; #378). A tenant is one taxpayer (`country` + `tax_id`), held as the single
  row of `tenants` with its `id` pinned to 1. Nothing filters a query
  by a tenant; a query that wants "this tenant's rows" reads the table. Guard:
  `scripts/no-tenant-column.test.ts` (text-matching, and blind to test files). The cloud is a
  dedicated instance per tenant, hosted in Spain — a server process and a SQLite file streamed to
  object storage. Density comes from many isolated instances per host. The only multi-tenant pieces are a small control plane and the preproduction
  trial demo. Since A1308 vb1 (2026-11-14) the table is `taxpayer`.
- **Warm standby plus human promotion; active-active is shelved.** Nothing was deleted for it: branch
  **`shelved/active-active`** (= `main` at `c65d3cbe`, 2026-09-05) is the snapshot to return to.
- **Modules are core to the product** (opt-in domains, third-party modules later); fiscal is swappable
  by jurisdiction (Veri\*Factu / TicketBAI / none). New domains land as modules, and no new core table
  without a stated reason (CLAUDE.md §3).
- **Rerouting lives in the till web app** for every device kind; the device credential stays an
  httpOnly cookie. A native agent is built for hardware only, printing first.
- **No relay.** Remote access is the cloud instance forwarding the box's name down the box↔instance
  WireGuard link without terminating TLS. Litestream streams the venue database to the owner's
  bucket, not over this link; a promoted node following that stream is future work — see
  _Replication, failover and the cloud_.
- **Handheld kiosk mode is optional, never required** (owner, 2026-09-08) — the baseline is an
  installed home-screen web app plus the till's staff PIN. **The venue OWNS the handhelds** (owner,
  2026-09-18): a member of staff's broken phone is the venue's liability, so lockdown and a
  certificate install are available. Buy a cheap Android with an autofocus camera, plus a spare; NFC
  is optional and Android-only. Decisions and receipts:
  [2026-09-18-handheld-and-till-hardware-decisions.md](superpowers/specs/2026-09-18-handheld-and-till-hardware-decisions.md).
- **Comments carry invariants, not history, and deliberate pruning sweeps are wanted** (owner,
  2026-09-23; CLAUDE.md §1). [Decision](backlog/architecture.md#comment-pruning)
- **The coverage bar is negotiable only where the rest of a package's gap could be closed solely by
  tests that assert nothing useful** (owner, 2026-09-23): "we never want to add junk tests just to
  meet a coverage bar. the tests added must actually test something useful."
- **Every package and the root project hold the high coverage bar, `98/98/98/95`** (owner,
  2026-09-23) — see [ci-and-gates.md](developers/ci-and-gates.md#coverage-thresholds-one-bar-for-every-package).

---

## What's built (state per sub-project)

Architecture §2's twenty sub-projects, plus the cross-cutting infra. "Remaining" is the unstarted or
partial scope; the detail for a live thread is in its area.

| #   | Sub-project                  | State                                                                                                                                                                                                                                                                                                                                                                                                                             | Remaining                                                                                                                                                                     |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Design system                | `@waitron/ui` token layer + primitives (`--wt-*`); conditional Popover fallback for setup, dashboard and till; brand assets (#284); the till web-app manifest and its icons; the dashboard shell restyle — collapsible nav, account menu, profile modal (#333)                                                                                                                                                                                                                                | sorting `wt-combobox` options (_Users, sign-in and the dashboard shell_)                                                                                                      |
| 2   | Sales spine                  | Immutable hash-chained sales, per-node series, menu, the one-taxpayer model                                                                                                                                                                                                                                                                                                                                                  | —                                                                                                                                                                             |
| 3   | Fiscal layer                 | Verifactu lib + `FiscalBackend`; settlement, R5 rectificativas, invoice-first; fiscal is a module (`fiscal-verifactu`, `fiscal-none`)                                                                                                                                                                                                                                                                                             | what AEAT's answers to real certificates change (A1571); cert distribution to a promoted node                                   |
| 4   | Payment layer                | `PaymentProvider` + Stripe Terminal, manual card, integrated Stripe, Mode-3 webhook, SumUp Cloud API (#309); dashboard provider/reader configuration and adoption (#323, #329)                                                                                                                                                                                                                                                    | webhook `recordSale` hand-off; reconcile remediation UI; Tap-to-Pay on the handheld (_Payments and card readers_)                                                             |
| 5   | Identity                     | persons/sessions, PIN (+ wrong-PIN back-off: per device at sign-in and for override PINs), `authorize()`, roles/permissions, passkeys, email-first dashboard login, emailed invitations and password resets, encrypted TOTP and recovery codes, user admin (#298, #328); a one-time passkey offer on first password sign-in (#347); identity state replicates to a standby                                                        | security-change emails; mid-shift-suspension enforce; discount gate; till-refund enforce                                                                |
| 6   | Venue                        | provision-a-sellable-venue (`waitron-provision venue`); departments, zones and menus (#297)                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                             |
| 7   | Counter POS                  | walk-up cash, park/retrieve, manual + integrated card, prepare & collect, receipt configuration, receipt/drawer printing, cash-drawer authorization — operable end to end                                                                                                                                                                                                                                                        | —                                                                                                                                                                             |
| 8   | Reporting                    | drawer counts and withdrawals, live daily sales, VAT summary, modelo 303 output+input VAT + DR303 file and its download route and its dashboard screen, purchase-invoice UI; dashboard sales screen (with a category sales report, at time of sale or current, printable) + business-overview home                                                                                                                                                 | fiscal filing remainder parked (_Reporting — the fiscal remainder_)                                                                                                           |
| 9   | Deployment                   | the box as two containers with `waitron.sh` install/reset (#285, #314); guided node onboarding (#296); boot diagnosability (#310); CA-trust onboarding + per-OS certificate walkthrough (#330); till reroute S1–S6; promotion endpoint (#272)                                                                                                                                                                                     | USB installer (B3: physical qualification remains); cloud standby live link + the Waitron Cloud boundary                                                                                                      |
| 10  | Tabs / table service         | TS-1 tables+tabs, TS-2 statuses, TS-3 move/join/merge, TS-4 transfer, till action-flow wiring, TS-5 split-bill (#324)                                                                                                                                                                                                                                                                                                             | core COMPLETE; owner-added extensions parked                                                                                                                                  |
| 11  | Floor plan                   | FP-1 live floor + FP-2 spatial canvas/editor                                                                                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                                             |
| 12  | KDS / devices                | KDS-1 stations/routing/tickets, KDS-2 courses/fire, KDS-3 expo, KDS-4 kitchen printing, order-timing alerts; device identity + profiles (#199, #231, #269)                                                                                                                                                                                                                                                                        | routing audit view; a device-scoped collect route                                                                                                       |
| 13  | Tips                         | venue-set suggested rates and one-tap choices on guest card payments, under Venue settings → Venue → Payments; kept off the invoice; a cash tip stays outside Waitron, in the tip jar; sharing and payroll: A793's first design not approved, needs a brainstorm                                                                                                                                                                             | sharing, the Tips page and the pay-period statement (A793); payroll export (integrate-not-build)                                                                              |
| 14  | Bookings                     | Bookings-1, now the `@waitron/bookings` module (#270, #273)                                                                                                                                                                                                                                                                                                                                                                       | public/online/QR, availability, reminders, CRM, recurring, calendar grid, deposits                                                                                            |
| 15  | Online ordering              | —                                                                                                                                                                                                                                                                                                                                                                                                                                 | not started (later phase)                                                                                                                                                     |
| 16  | Workforce                    | _registro de jornada_ library (chain per node since #268), till clocking and breaks, D2 scheduling, roster authoring + approvals, staff request path + portal; own/manager Hours and PDF and Excel working-time exports | inspector remote access; advisor export checks; wage-computation engine (convenio-gated); D3 payroll export (integrate-not-build)                                         |
| 17 | Accounting export | XLSX period download from Sales & takings: issued invoices, recorded purchases, manual-card payment details, refunds without a corrective and deferred payments | Real accountant import trial before claiming support for a named accounting program |
| 18  | Menu/allergens       | EU-14 allergens, declared directly on the product since #345, product images, venue↔menu membership, extras and options lists end to end (the legacy option groups are gone — Task 13 dropped their tables), per-option and dish-line quantity, dietary classification, order-line customisation; departments and menus (#297) | menu schedule (publishing landed, #677); customer menu, online and printed       |
| 19  | Opening hours & channel sync | —                                                                                                                                                                                                                                                                                                                                                                                                                                 | not started (Google Business Profile / Maps)                                                                                                                                  |
| 20  | Procurement & inventory      | received purchase invoices (`@waitron/purchasing`, feeds modelo 303)                                                                                                                                                                                                                                                                                                                                                              | suppliers/POs/goods-in/stock/3-way reconcile/reorder (parked); AI forecast deferred                                                                                           |

**Cross-cutting infra:** a joined local spare follows into scratch, and an emergency switch first brings its copy up to date (slice 4b) ·
membership, promotion and rejoin (#197–#272; what is left is under
_Replication, membership & failover — residuals_) · backup and restore (BR-1..BR-4 plus the wizard
and guided Cloud snapshot restore for test venues) · the bucket stream and cold restore (SQLite
slice 2) · SIF topology (`#33`, `node_id` re-key) · the module system (#212–#262; country packs #292)
· the printing subsystem (`@waitron/printing` plus the db-free `@waitron/print-agent`, #282–#335)
· the layout designer and device profiles (#194–#234, #246, #269) · CI and test infra
(scoped CI, pre-push hook, shared-container tests, job-sharding, root scope) · localisation
(per-user `persons.locale`, live language switch, venue-default derivation) · logging and
diagnostics (Slice 1, #192).

---

## The advisor gap — not a build track

**A tax adviser answered [the shortened list](compliance/asesor-questions.md#the-shortened-list-2026-10-09)**
(S1–S16 and the review list R1–R6; S17, on selling by weight, is legal metrology rather than tax)
on 15 November 2026: [what the answers change](compliance/2026-11-15-adviser-answers.md). The
follow-up questions became the [19 November sheet](compliance/2026-11-19-adviser-meeting.md); the answers
written there on 18 November are the owner's own, and the adviser will come back with more details. The Status column below predates both.
Cloud archive and hosting questions, including the historical cloud-storage document's §8a,
are now tracked in the [Cloud backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md).
Keep core fiscal questions here and coordinate shared assumptions with that review.
Q16 (operating from abroad) remains outside the Spanish rollout's question set under its
Spain-hosting assumption; wider country policy belongs to Cloud.

| Q                                                                                                     | Assumption in the tree                                                                                                                                                                                     | Status                                                                                                                     |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Q13 (tips outside VAT base)                                                                           | tip lives on `tenders.tip_amount`, never handed to the fiscal backend                                                                                                                                      | **Closed** on primary source                                                                                               |
| Q15 (short payment = descuento)                                                                       | a _descuento_ agreed at/before issuance is outside the base (LIVA 78.Tres.2º)                                                                                                                              | **Closed** on primary source; S5 asks whether a shortfall accepted after the meal is still a discount |
| Q5(a) (one series per till)                                                                           | a series belongs to the server-SIF; two concurrent SIFs need **disjoint** series                                                                                                                           | S16 (restore) and R5; Q5(a)'s two-server case is shelved |
| Q5(c)/(d) (tickets and full invoices in one series)                                                   | A231's branch requires `full` for F1                                                                                                                                                                       | (c) **answered** (art. 7.1.a); R5 may stay in the ticket series (V2884-16); S14 asks F1+F3 and R5+R1–R4 |
| **Q14 (precuenta → amendment log)**                                                                   | a printed pre-bill may oblige an amendment log                                                                                                                                                             | Narrowed: a printed pre-bill must be kept linked to the invoice (A446); S2 asks whether a precuenta counts |
| Q21 (pre-bill, or the invoice when a table asks for the bill)                                         | the table screen prints no pre-bill; when one is built, printing it never fires held food and never marks a line sent (menus plan D10)                                                                     | S1 |
| Foreign recipients (`IDOtro`, `Destinatarios` XSD)                                                    | explicit document type and issuer identify foreign recipients                                                                                                                                                                   | answered from AEAT's technical rules; R4 |
| Q27–Q29 (paying a bill in parts, a table that leaves without paying, how a comp or discount shows)    | parts: server built (#721), the till does not use it yet; comps and discounts built (#916); leaving without paying built on the owner's decision (B17)                                                     | S3, S6 (A447); S10 **answered** (adviser 1.10) |
| Q31 (correct an issued ticket by differences or by substitution)                                      | `recordCorrection` files a receipt's or full invoice's correction by substitution (`"S"`) when it stays above zero, by differences (`"I"`) to zero, after a correction by differences, after a correction of the invoice a replacement replaced, when a restated rate would be below zero, leave VAT on no base or no VAT where the base carries a cent (owner's choice, 11 Dec; the record check accepts both), or have VAT 10.00 or more from base × rate (the check refuses more than 10.00), when the restated total reaches 100,000,000.00, or when its lines would take a line past its price or put back more than was taken (2026-11-28 design, D1–D3; A1642 PR 3; full invoices, as an R1 on `full_corrective` naming the stored customer, A1642 PR 4); the whole-order cancel credit and A802's part corrections call it                                                                                                              | **Answered**: the business's choice (art. 15.5; AEAT FAQ) |
| Q32 (how a cancelled order's already-issued simplified invoice is undone)                             | **Close without paying** cancels the receipt of a bill nothing was served on, never paid and naming no customer; any other cancel with nothing served credits it in full with an R5 (C126), whatever AEAT has answered (A1619); one with anything served is refused, and **Close without paying** refuses a receipt AEAT refused that nothing replaced, or one filed under another installation that AEAT has not finally answered | S7 |
| Q42 (a bill paid later by transfer: invoice now, or a proforma and the invoice on payment; F1 and F2) | the till's server closes such a bill as a deferred payment, invoice issued at the meal (`POST /api/working-orders/:id/close-deferred`, A275); the open bill's, the presented bill's and the Counter's Pay windows send it (A275 Task 7), and so does Find a bill's collection window for a bill waiting for payment or whose guests left without paying (full invoice plan PR 9b; A1972). The bill payment route accepts cash and card | Option 2 not lawful for a consumer; deposits S8, unpaid debts S6 |

**The laboral advisor** (a _graduado social / gestoría_) has its own list in
[asesor-laboral-questions.md](compliance/asesor-laboral-questions.md). Nothing there blocks the build;
two items want confirming before go-live (the digital-registro RD's status; the provincial convenio
and figures), plus whether the venue's exported working-time record may show per-node chains. The
gestoría's payroll import layout is the one build dependency (it fixes the D3 export format). How card tips are booked (Q49) is question 7 of the [19 November sheet](compliance/2026-11-19-adviser-meeting.md), where the owner's answer of 18 November is "to be confirmed"; the employer-paid tip payroll questions (L6) remain open.

**Data protection (RGPD) is a third track, never scoped end-to-end.** Scope it before engaging a
DPO: a data map (what personal data, where, how long); the controller-versus-processor split and
whether a DPA is needed; the venue-facing duties (privacy notice, lawful basis, access/erasure/
portability, breach notification, retention) and which Waitron must _build_ versus the venue must
_operate_. Blocks nothing today; the retention/erasure/export mechanics become build work once
scoped. A664’s [proposed retention map](superpowers/specs/2026-10-16-a664-data-retention-design.md)
awaits owner and relevant specialist approval under its own gates; the broader privacy programme
remains open. **Scoped 2026-10-22 by A980:** the [data-protection design](superpowers/specs/2026-10-22-a980-data-protection-design.md)
holds the data map, the controller and processor split and the builds-versus-venue list. Its
revision 2 (2026-10-24) records the owner's answers to O1 to O10, and the
[build plan](superpowers/plans/2026-10-24-a980-data-protection-build.md) orders the slices; S4 (sign-in
details deleted at deactivation), S2a1 (the server route for a person's own data download),
S2a2 (its README, the Profile page's Download button and the Users guide section), S1a (the
dashboard setting for the privacy notice page and privacy email), S1a2 (the configuration export
carries the privacy contact, and a production box can be set up from an export again), S1b (the
staff emails, the sign-in page, Account settings and both downloads read the saved privacy page, and
the environment setting is gone) and S1b2 (the invoice email carries the invoice customers' privacy
notice) are built.
The privacy-specialist questions from Q54 on are open. When the new GDPR article 30(5) takes effect,
the guide's record-of-processing paragraph changes
([entry](backlog/data-protection.md#a980--data-protection-waitrons-side)). The Cloud half is lane D's D101.

---

## Reference

**Adding a database test to a new package.** Give the suite `useVenueDb` and the migration sets it
needs; it makes its own temporary venue directory. A worker limit remains a per-package choice.
For the older payments observations and one/six-worker recheck, run
`git show edeb8346656cd0690a0155147d4ac358723d278e` (#558).
The other worker pins still need measurement under the reported workspace load.
`packages/db` keeps `maxWorkers: 4`, which CI's
`test-heavy` shards inherit because they pass no worker count of their own. Either way a new package
that copies one of those configs must hold `98/98/98/95` (CLAUDE.md §2) — anything else and
`scripts/coverage-thresholds.test.ts` fails it in `root-guards`.

**Specs still in the tree** (checked against the code 2026-09-27). A spec whose work is built is
deleted once nothing points at it; one stays while a developer doc or code comment points at it, or
while it holds decisions still open.

| Spec                                                                                                                                                                                              | State                                                                                                                                                                      | Open work lives in                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [POS architecture](superpowers/specs/2026-07-18-pos-architecture-design.md)                                                                                                                       | the strategy; §2's sub-projects                                                                                                                                            | _What's built_                                                            |
| [Workforce and time record](superpowers/specs/2026-07-22-workforce-and-time-record-design.md)                                                                                                     | clocking, corrections, Hours and working-time exports built; inspector access, advisor checks and payroll remain                                                                                                                                               | _Working time and staff_: inspector access, advisor checks, payroll and wages                 |
| [Deli hardware](superpowers/specs/2026-07-30-deli-hardware-design.md)                                                                                                                             | partly built; the outage path changed 2026-09-11                                                                                                                           | _Payments and card readers_                                               |
| [Star CloudPRNT](superpowers/specs/2026-08-17-printing-cloud-poll-transport-design.md) and [Epson Server Direct Print](superpowers/specs/2026-08-17-printing-epson-server-direct-print-design.md) | not started beyond the `cloud_poll` columns; low priority                                                                                                                  | _Printers, the print agent and receipts_                                  |
| [Failover printing](superpowers/specs/2026-08-26-failover-printing-design.md)                                                                                                                     | partly built (the job lease, network printers any agent may claim, unprinted kitchen tickets shown on the till, #750)                                                      | _Printers, the print agent and receipts_, _Replication, failover and the cloud_ |
| [Every device enrolled, fail closed](superpowers/specs/2026-08-30-device-auth-enrolment-fail-closed-design.md)                                                                                    | partly built; deferred                                                                                                                                                     | The till, devices and table service                                       |
| [Native app capabilities](superpowers/specs/2026-08-30-native-app-capabilities.md)                                                                                                                | reference; nothing committed                                                                                                                                               | the go-native decision                                                    |
| [Logging and diagnostics](superpowers/specs/2026-08-31-logging-diagnostics-foundation-design.md)                                                                                                  | Slice 1 built (#192)                                                                                                                                                       | _Alerts, logging and diagnostics_                                         |
| [Fiscal certificate distribution](superpowers/specs/2026-09-07-fiscal-cert-distribution-design.md) and its plan                                                                                   | reverted (#281); describes a removed mechanism                                                                                                                             | _Replication, failover and the cloud_                                     |
| [Handheld app store and kiosk](superpowers/specs/2026-09-08-handheld-app-store-and-kiosk-findings.md)                                                                                             | reference; its own-phones decision reversed 2026-09-18                                                                                                                     | —                                                                         |
| [Box maintenance and remote support](superpowers/specs/2026-09-11-box-maintenance-and-remote-support.md)                                                                                          | discussion record; not started                                                                                                                                             | _The box: backups, upgrades and recovery_                                 |
| [SQLite + Litestream topologies](superpowers/specs/2026-09-16-sqlite-litestream-topology-design.md)                                                                                               | slices 1–2 and A947 local joining/takeover built and run on two real boxes; Cloud work remains                                                                                                                                   | _Replication, failover and the cloud_                                     |
| [Handheld and till hardware decisions](superpowers/specs/2026-09-18-handheld-and-till-hardware-decisions.md)                                                                                      | decisions; the reader dropdown exists                                                                                                                                      | _Payments and card readers_ (Slice 2)                                     |
| [Menus, sections and home layouts](superpowers/specs/2026-09-20-menus-categories-and-home-layouts-design.md)                                                                                      | built (#729 last); owner decisions still open; its home layouts superseded by W93's [Device Home Page design](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/specs/2026-10-05-w93-device-home-page-design.md) | _Menus and the menu_ (_Sales classification and the menus plan — what they left open_) |
| [Service, ordering and billing](superpowers/specs/2026-09-20-service-ordering-and-billing-design.md) and its plan                                                                                 | all 18 tasks landed (Task 17 last, #991); what they left open is under The till, devices and table service                                                                 | The till, devices and table service                                       |
| [Bill payments](superpowers/specs/2026-09-26-bill-payments-design.md)                                                                                                                             | server built (#721); the till side built by lane B item B15 (#956)                                                                                                         | The till, devices and table service                                       |

**Dev stack from a worktree.** `wa-wt demo|onboarding <worktree-name>` starts the owner's one stack on
the usual ports, or one of Claude's seven beside it. `wa-wt ls` shows their ports;
`wa-wt reset demo|onboarding <worktree-name>` rebuilds the owner's shared venue (Claude: from the
main checkout only) and `wa-wt reset own demo|onboarding <worktree-name>` rebuilds Claude's own copy.
The rule is in CLAUDE.md §6; detail in
[ui-review.md](ui-review.md) → _Running the stack from a worktree_.

## How to keep this file honest

Update it in the change that makes it stale (CLAUDE.md §6, _Docs_). In particular:

- **A change that finishes an entry deletes it** — never mark it landed, done, built or merged.
  A point it leaves open that passes the next rule gets a short entry in the same area, titled from
  the point's own words and naming the finished entry's id and PR once ("left open by A231d part 1,
  #1399"). Take the finished piece out of _What to work on next_ and the _What's built_ "Remaining" column
  too, and do not add a receipt paragraph. **This is state, not history; the git log is the
  history.**
- **A loose end found in review is fixed in that pull request, not filed (owner, 2026-11-06).** If
  that really cannot be done, it joins an existing bundle in its area. It gets an entry of its own
  only if a person would notice it, it could cost money or a filing, or it breaks a written rule.
  Everything else stays in the pull request thread. Cost: the list grew by about 25 entries a day,
  about half of them from reviews, and most of those were low value.
- **Related small fixes live in a bundle.** The index gives the bundle one line; each fix's text sits
  under the bundle's `##` heading in the area's file. A change that finishes a fix deletes its text
  there and corrects the count, and the last one deletes the heading and the index line.
- **A decision a comment or doc cites moves to its area's `## Decisions and deliberate limits`
  instead of being deleted, and entries there are never deleted for being finished.**
- **A new entry goes under its area in _Open work, by area_.** One that runs past four lines keeps
  its title, its status and one to three of its own sentences here, with a `[Detail]` link; its
  whole text goes under a `##` heading of the same title in the area's file under
  `docs/backlog/`.
- The moment it goes stale most reliably is a **merge**: `/land-branch` carries a step to update this
  file. A merge deletes the branch the in-flight rows named, so refresh them then.
- When a question is closed on primary source, say so and stop calling it blocked.
- Delete finished items. If an entry is growing proof-of-work (test counts, grep receipts, "proven by
  deletion", what a review seat caught), that belongs in the PR thread, not here.

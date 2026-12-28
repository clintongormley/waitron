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

- [A950. Automatic upgrades with rollback](backlog/box.md#automatic-upgrades-with-rollback-until-a-clean-running-restart). The [unsigned spare-box rehearsal](superpowers/plans/2026-12-06-f-a950-unsigned-spare-rehearsal.md#7-december-2026-checked-upgrade-and-restore-result) projected both the checked upgrade and Restore within the default overnight window. The [signed overnight rehearsal](superpowers/plans/2026-12-07-f-a950-overnight-activation.md) follows the first two releases.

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

- **Reopening a bill with goodwill after a VAT change.**
  [Detail](backlog/fiscal.md#reopening-a-bill-after-a-vat-change)

- **A setup page left open can take the invoice code another box of the company just took** (fiscal,
  left open by A2371): in the minute after that box is set up, restored, promoted, switched or given a
  new producer's installation, over two with clocks wrong. The tax agency then refuses one restaurant's invoices. Only the guide warns.
  Asked of the owner, 2026-12-25: may new restaurants' codes get their own first letter? It would not cover two setups.
- **A2369. A change by staff never closes a bill; a button does** (fiscal, the owner lands each). Left:
  a new customer on a reopened bill, which still closes the bill and files at once; and the button for
  a reopened Counter order, once a till can reopen one.
  At the Counter, an order list asked for before a save and arriving after it can briefly show the older amount
  on Pay, or the closing buttons, on a part-paid order (small).
  [Plan](superpowers/plans/2026-12-24-n-a2369-close-button.md)
- **A2361. Finish table still greys out dishes that staff can take off together** (fiscal,
  the owner lands it). The box prices the whole choice, but the till still shows amounts per dish.
  With 75% off a €14 menu, taking off either Soup or Hake alone leaves money owing, so the till
  blocks both. Together they would give €3.50 back. Let staff choose in either order and see one
  amount per bill. When taking everything off leaves money owing, let them keep a held dish charged.
  Reopen then Cancel still needs a check on printed unpaid bills. In the review, cancelling Soup
  and Sirloin left €22 unpaid on the printed €14 bill, against €7 on the paid one.
  Cover the €22, €6.75 and €14 bills and the guide example in the
  [till plan](superpowers/plans/2026-12-26-f-a2361-finish-table.md#till-pr--owner-lands).

- **A2011: every receipt or invoice Waitron issues is printed or emailed** (fiscal, the owner lands
  it). In **Find a bill**, you can choose a full invoice for a sent Counter order before taking payment on a till that can take orders and payments. **A2298** remains open for parked, unsent Counter orders on phones. For those orders, an issued receipt or a till without order rights, make the receipt a full invoice after payment. Keep the delivery choice in the table menu until **Print the bill** offers it. Check the remaining final payments and delayed card answers. Left open by A2011
  parts 1, 2, 3a, 3b, 3f, 3l and 3m. Check delivery after **Back** during a card payment at a table,
  and after **Check again** at the Counter with and without **Back**.
  Cover a late receipt request that fails again on the next sign-in.
  [Detail](backlog/fiscal.md#a2011-every-receipt-or-invoice-waitron-issues-is-printed-or-emailed)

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

- **A1571. What AEAT's answers to real certificates change** (left open by A888's session, 2026-11-25; important, size M, fiscal). Windows exports and some AEAT replies remain untested.
  [Detail](backlog/fiscal.md#a1571-what-aeats-answers-to-real-certificates-change)

- **Structured B2B invoices before the applicable 2027 or 2028 date.** Establish the issuer's threshold and recipient scope, then build structured exchange and required reporting. Current paper/email qualification stays separate.
  [Detail](backlog/fiscal.md#structured-b2b-invoices-before-the-applicable-2027-or-2028-date).

- **A446. Build the pre-bill: each printed pre-bill is stored as printed and linked to the invoice that follows — NOT SCHEDULED: it stays on the backlog for the foreseeable future (owner, 2026-11-17).** A table's ticket is issued when staff print the bill instead (decision D1).
  [Detail](backlog/fiscal.md#a446-build-the-pre-bill-each-printed-pre-bill-is-stored-as-printed-and-linked-to-the-invoice-that-follows).

- **A447. A part payment whose payer wants a receipt is an advance.** Fiscal: the owner lands it.
  [Detail](backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance).

- **A2178. Take a booking's deposit or advance payment on Waitron's card reader, then offer Refund to card on No-show, Cancel and Refund** (owner, 2026-12-20: "Build now, card later"). Fiscal: the owner lands it.
  A booking payment recorded outside Waitron says **Other** on the receipt and emailed document, as in Find a bill.

- **A448. Whether a customer's email address alone satisfies TRLGDCU art. 63.3 for an emailed full invoice.**
  [Detail](backlog/fiscal.md#decisions-and-deliberate-limits) _2026-10-12: the product no longer asks for consent at all — A231q's tasks C1a and C1b
  removed it on the owner's 2026-10-09 answer. Until 2026-10-12 this entry asked
  that the consent request say how the invoice will arrive and how consent is withdrawn._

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
  **Open, for the owner:** a Counter bill closed at €0.00 without its basket issues a saved F1, and so does the day close for one with a dish sent to the kitchen that an advance covers or that holds only a tip, although A555's note says zero-total counter bills refuse it.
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

- **A dish cancelled after an overpaid bill closed shares its money with the overpayment (left open
  by A2118, #6488).** Run on main (4bcc632ce0): a €30 bill closed at €20.50 with a €10 dish then
  cancelled ends €0.50 owing once the dish's €10 goes back by any route, and Dishes on the
  cancelled line can give another €10 (`refuseBeyondPlainRoom`, `tender-refund-reservation.ts`).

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

- **A1089: setup and backup recovery must distinguish waiting from missing capability.** Distinguish unavailable Cloud recovery and incompatible or refused retained artifacts from temporary work; offer a supported source, image or recovery choice and any required sign-in there.
  [Audit](backlog/self-service-refusals.md#setup-readiness).

- **A1089: setup state refusals need a usable resume or recovery route.** Read A1042's S7l change first. A1159 lists the database refusals.
  [Audit](backlog/self-service-refusals.md#setup-state).

- **A1159: some setup databases the box cannot read still refuse Start again.** Persistently unreadable,
  oversized and rollback-journal cases, a damaged node database, and missing databases with
  uncertain setup evidence still refuse.
  [Audit](backlog/self-service-refusals.md#a1159-some-setup-databases-the-box-cannot-read-still-refuse-start-again).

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

- **A1517. Accepted allergen changes before go-live (owner, 2026-11-11): go-live.** The owner accepted
  the recommendations.
  The [cleared new-selection plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1517-2-allergen-choices.md) leaves option-list labels unfiltered because they carry no allergen data.
  [Proposal](superpowers/specs/2026-11-11-a1517-allergen-proposal.md) · [Detail](backlog/menu.md#a1517-allergen-points-to-revisit-before-go-live)

- **The customer menu, online and printed (owner, 2026-11-24).** Delivery 6 still needs Cloud's live test gateway pairing and messaging preview qualification.
  Production sharing needs the D112-S paired check of automatic certificate renewal and the public gateway and DNS check. [Detail](backlog/menu.md#the-customer-menu-online-and-printed-owner-2026-11-24)

- **The media library still reads every matching image for search and name sorting, inside the venue
  write lock** — further optimisation waits for a material measured sale delay; the watcher
  chose no split after the 2,000-image Mac probe (2026-11-16).
  [Detail](backlog/menu.md#the-media-library-still-reads-every-matching-image-for-search-and-name-sorting-inside-the-venue-write-lock)

- **Product folders, menus that include menus, and prep station routing: partly built (design
  approved 2026-09-30).**
  [Detail](backlog/menu.md#product-folders-menus-that-include-menus-and-prep-station-routing-partly-built-design-approved-2026-09-30)

- **Sales classification and the menus plan — what they left open.**
  Include the fiscal readiness test sale when finishing classification.
  [Detail](backlog/menu.md#sales-classification-and-the-menus-plan--what-they-left-open)

- **Category authoring serialises across the whole database, and nobody has measured what that
  costs.**
  [Detail](backlog/menu.md#category-authoring-serialises-across-the-whole-database-and-nobody-has-measured-what-that-costs)

- **Extras list forms** (remaining deliberate limits). [Detail](backlog/menu.md#bundle-extras-list-forms)

- **The combined end-to-end journey has not been walked**
  [Detail](backlog/menu.md#the-combined-end-to-end-journey-has-not-been-walked)

- **The picker collapses on `focusout` alone** (`#finishEditing`). If the editor is reported
  snapping shut mid-selection, make the collapse depend on `relatedTarget`.


### Service periods, opening hours and departments

- **A2523. Manage each department on one page.** Give each zone its own Table or Counter
  service. Put zones, service settings and online ordering on the department’s tabs.
  Let guests choose which department to collect from and keep that choice through payment.
  [Plan](superpowers/plans/2026-12-27-d-a2523-department-page.md)

- **A1512. Send the venue's opening hours to Google (owner, 2026-11-11; was SP19).** The hours and
  closures kept in Waitron update the venue's Google listings, so Google Maps never shows a closed
  venue as open. Each listing follows the whole venue or one department; a closed season marks it
  "Temporarily closed". Waitron Cloud does everything that faces Google; a level 2 feature, not
  needed for go-live. Waits for Google to approve Waitron's Google project (owner's application).
  Do not send a starter week nobody has changed: since A2301 it is 10:00–24:00 every day.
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

- **Held paper followups** (1 entry, size M). [Detail](backlog/kitchen.md#bundle-held-paper-followups)

- **KDS corrections deferred from #191** — owner, 2026-09-01.
  [Detail](backlog/kitchen.md#kds-corrections-deferred-from-191)

### The till, devices and table service

- **A Counter order sent to a table becomes that table's bill (owner, 2026-12-10).** Paid
  orders with food still to serve remain.
  [Detail](backlog/till.md#a-counter-order-sent-to-a-table-becomes-that-tables-bill).

- **A2084. Order first, place it later, and one bar on every till screen (owner, 2026-12-16).** Any
  till can take an order before choosing where it goes; Send then asks for a table, an open bill or a
  name. One bar (Tables for the maps, Menu, Bills for the list of open bills, More) on every screen,
  and leaving an order parks it. All zones now shows zone rows and existing parked counter
  orders. All zones and Counter list the latest parks first with the staff name and elapsed time.
  Counter baskets now park on leaving for the floor or signing out. You can see the order number
  in the Parked list. At a counter you can pay now
  or send the order unpaid. The counter setting picks the main button. New devices start on **Menu** even without a counter. Choose **Tables** under **This device** to change where you start.
  With several counters and no saved counter, Send and Pay return you to a blank order
  in the starting zone or the first selected zone. Tap **Tables** for
  **All zones** or **Bills** for open bills by room. **Menu** starts an unplaced order even
  with only seating or with two counters and no saved choice.
  Opening a menu category shows its dishes together with
  shortcuts to nested sections. **Kitchen** on **All zones** opens collection lists and kitchen screens.
  **More** now holds Help and the selected room’s layout. Choose zones is under **More** → **This device**.
  On an order started without a place,
  Send offers a free table or, where available, a collection name. At a free pay-later table, unchanged dishes
  that can all go now send straight away. A held course or a changed price calls for a second
  Send. At a pay-first table, Seat keeps Pay and send and shows the same warnings.
  Sending an order started without a place to a pay-later table follows **Starts on**,
  even without a default counter. **Menu** opens a blank order and **Tables** shows the room.
  After the last payment on a table, a till set to **Menu** offers **New sale** on Paid.
  The back arrow still returns to the table. The watcher’s 26 December 09:22 decision differs
  from §5.8 of the design. You tap **New sale** to open Menu, and a till set to **Tables**
  returns to the table instead of the room page.
  With one counter, Menu keeps the room’s dishes and **A name** shows the counter.
  With several counters, an order started in a room asks which counter will handle
  collection. A changed counter price also needs a second Send. A table or counter can take
  a dish from another menu when one offer matches the product and variant and the published
  allergens agree. On an order, use Tables and Menu in the bar.
  You can return to Tables while the order loads. Pay and bottom dialogs cover the bar.
  The phone menu and More stop above it.
  **An open bill** adds dishes to a table bill or a named order already
  sent for collection. Earlier unsent dishes stay on the table bill. A named order’s
  changed price needs a second Send before the dishes move.
  A dish picked from a set menu moves with the order when the table, bill or counter has it in that set.
  You can add a custom item only on the [Counter](superpowers/specs/2026-11-21-counter-custom-item-design.md).
  A pay-first table with earlier unsent dishes still
  refuses the addition, as does a named order with an allergy answer when the parked
  order carries an allergy. Late counter rounds still need a way to confirm after
  the dish’s menu period ends.
  Held named counter orders are not yet a Send destination. Whether to send their own dishes too
  remains open (Lane H, `receipts/a2110/7/held-named-probe.log`).
  [Spec](superpowers/specs/2026-12-16-a2084-order-first-and-till-bar-design.md) and
  [implementation plan](superpowers/plans/2026-12-16-a2084-order-first.md).

- **A1975. Calmer phone till screens (owner, 2026-12-09).** Simplify the order screens. See the remaining layout and wording checks in the
  [plan and detail](backlog/till.md#a1975-calmer-phone-till-screens).

- **A2037. One look for each kind of error (owner, 2026-12-13).** [Till plan](superpowers/plans/2026-12-17-a2037-till-errors.md). [Print agent setup](superpowers/plans/2026-12-20-a2126-print-refusals.md). Part 4 still needs a placement for a refused download of a month's invoices or a backup file. Show refusals
  above the buttons and reserve the floating red box for places with no buttons.
  [Detail](backlog/till.md#a2037-one-look-for-each-kind-of-error-owner-2026-12-13)

- **Till and handheld redesign, passes 1 and 2: the floor, the order, the menu and payment
  (TILL-REDESIGN-1).**
  On the floor, turning tables, the undo notice and the tinted layout banner remain open.
  Moving a delivery and its bill across zones remains open, as does starting the move from the bill.
  [A2092](superpowers/specs/2026-12-16-a2092-card-no-answer.md) checks a lost reader reply
  for a matching whole bill, selected dishes or a part payment. If the box confirms it never
  received the request and blocks a late charge, Pay offers all available ways to pay again.
  Direct Counter and the older payment window keep a missing payment unconfirmed.
  You can check a pending card on Pay and collect the rest of the bill. At the Counter, you can also check
  the waiting card and take the rest directly on a printed bill by reader, cash or manual card.
  The box can record a choice to count the card as paid or take another payment after the
  reader gives up. You can finish a table when received payments and cards counted as paid
  cover a placed bill. When counting a card covers a bill without a receipt, the box issues
  the receipt with the choice. The dashboard flags failed delivery and receipts waiting
  on a switched-off printer. Table Pay and Counter show **Count as paid**
  beside **Check again** when the box offers the choice. When the card holds the whole
  balance, you can choose a replacement on table Pay or Counter. The box checks the
  device’s zones before reporting a late decline or overpayment. When a counted card covers the balance,
  Pay shows **Paid** without a tick and keeps **Check again**. Open a fully held bill in
  **Find a bill** for the same choices. Pay warns you before you replace
  an unanswered card. After a cash replacement, **Check again** on **Paid** checks
  the original card. On table Pay, at the Counter and in **Find a bill**, the receipt shows the last
  check when available and updates when the reader answers. Reopening a bill shows the declined payment and,
  when different, the amount still owed.
  In **Find a bill**, you can choose **Split equally** or **An amount** on an unpaid bill.
  After the first equal share, choose **Next: Guest 2** to take the next share.
  If you leave **Check again** with **Back**, a late confirmation can still trigger a
  [receipt request](superpowers/plans/2026-12-22-a2229-guest-two.md).
  [A2229](superpowers/plans/2026-12-21-a2229-one-pay.md) still needs payment by item.
  Check the earlier card warning for a decline that leaves the balance unchanged
  or a part payment already counted when the bill was reopened. Check the balance
  when you reopen Pay before the reader answers. Check which amount the list names if the
  bill has both an unanswered send and a reader warning. Check how a decline reports a
  change of balance after Back. Reopening the bill drops the unanswered card warning without
  naming the declined card; check whether it should name it.
  Selected dishes and guest shares remain in slice 4.
  Wide Counter weighing stays inline until there is a drawing for the
  [weighing sheet](superpowers/specs/2026-12-09-counter-on-the-new-order-column-design.md#45-other-pieces-on-the-order-screen).
  Bring the venue's Other card machines picker to ordinary Counter payments.
  The older Pay window remains for overpaid table bills, payment confirmation and locked retries,
  a payment in another dialog, unprinted parked Counter bills (except the amount keypad) and a reader timeout
  or a second card on a wide Counter till. The phone still offers Take the next in the old window.
  [Spec](superpowers/specs/2026-11-26-till-handheld-redesign-design.md) · [Detail](backlog/till.md#till-and-handheld-redesign-passes-1-and-2-the-floor-the-order-the-menu-and-payment-till-redesign-1)

- **Overpaid open bills (OVERPAID-BILLS, lane F).** Rebuild the rest on the simpler design (owner, 2
  December 2026). The server still needs to connect refunds to advance corrections and deliver both
  receipts. A card should be able to take back the whole tip up to the amount still paid on
  that card.
  Remove the last-dish and below-advance refusals.
  After A2468, recheck Keep as tip and day close when staff chose Not paid and removed a dish after a switch (A2497).
  When staff choose Not paid and the card is on the old box's receipt, the bill's payment list still lets staff refund that card, in cash, to the card or outside Waitron. Decide whether to refuse that (A2497).
  Keep the [Cash from choice](superpowers/plans/2026-12-26-f-a2448-cash-from.md) on unassigned tills when changing refunds (owner, 26 December 2026).
  Prevent a second refund after an emergency switch when the old box returns sales alone (A2468, lane I).
  [Detail](backlog/till.md#overpaid-open-bills-overpaid-bills-lane-f)

- **Small files in the till, after the device screens redesign (SPLIT-TILL-APP-REST, lane D).**
  Counter tender and reader retries live in `till-counter-tender.ts`. Bill payment confirmation,
  Stop and the result share `bill-payment-results.ts`. Table Order and Counter now
  open Pay through `bill-payment-checks.ts`. Find a bill keeps selection, the collection window
  and the receipt in `found-bill-opening.ts`. Language choices and content language refreshes
  share `till-languages.ts`. The Bill Pay dialog uses `bill-pay-charge.ts` for price checks, Cash,
  Other card machine, the second card question, waiting for the reader and confirmation.
  `bill-pay-entry.ts` draws both forms and the guest panel. `till-pay-views.ts` draws Pay and
  the settlement document. `till-screen-bodies.ts` draws the tabs and drill-ins.
  `till-startup.ts` handles startup, sign-in and profile refresh.
  The Till app, Table Order screen and Bill pay dialog still exceed 1,000 lines.
  Size each subsequent move to open within three hours. [Detail](backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

- **Check the till above a tablet's own keyboard again (left open by A1563, typing on the till
  with a keyboard, #3986).** On 21 November the owner's Oppo phone passed, and so did the Pixel
  tablet in portrait. Safari is untested: there is no Apple device. [Detail](backlog/till.md#check-the-till-above-a-tablets-own-keyboard-again-left-open-by-a1563-typing-on-the-till-with-a-keyboard-3986)

- **A1569. Dish information and sold-out wording on the till.** Nothing on an available dish's tile
  shows that holding it opens the window. On hold until the device screens are reviewed (owner, 2026-11-24).
  [Detail](backlog/till.md#a1569-dish-information-and-sold-out-wording-on-the-till)

- **A803. Bills and tables: one portion per order line, one bill switcher, one picker (owner,
  2026-10-18).** Owner-approved design; A773-1 has landed. Slice 4c, Split a table through the same
  picker, has landed. Remaining: pre-bills through A446, not scheduled for
  the foreseeable future (owner, 2026-11-17).
  [Detail](backlog/till.md#a803-bills-and-tables-one-portion-per-order-line-one-bill-switcher-one-picker)


- **A937. Measure the owner's real floor plan once it is drawn (left open by A757 slice 5).** Slice
  5's size check ran on Santet's invented grid, where Terrace's tables show names but no cue; re-run
  it on the owner's floor. [Detail](backlog/till.md#a937-measure-the-owners-real-floor-plan-once-it-is-drawn)

_Formerly A4; part of A9._ Detail: [backlog/till.md](backlog/till.md).

- **Cash handed back for a voided cash sale is recorded nowhere** — OPEN (found 2026-09-24 by #605).
  A void writes no payment or refund row, so if staff give a customer cash back, the void's day
  shows a drawer shortfall at cash-up. **Owner decision 2026-09-25:** keep it here and decide it
  when the till's void screen is designed.
  [Detail](backlog/till.md#cash-handed-back-for-a-voided-cash-sale-is-recorded-nowhere)

- **For the owner's redesign of the table screens and review of the device screens** (remaining work). Holds A893, A856, A859, A672,
  A470. Review round table captions and the still Forgotten ring with the floor pictures.
  [Detail](backlog/till.md#bundle-for-the-owners-redesign-of-the-table-screens-and-review-of-the-device-screens)

- **Guest-facing QR, online ordering, delivery, online booking** (bundle of 4, size L). Holds A508, A509, A1012, A1013. Table codes and collection have an approved [design](superpowers/specs/2026-12-22-online-ordering-design.md) (owner, 2026-12-22); delivery and booking wait for their own. The SumUp client can open, look up and cancel a checkout. The box can issue a receipt and queue its email for a customer order with a recorded card capture. A period can store a separate online menu. Counter staff can see scheduled collections under Later and start one early. Otherwise the box sends paid orders to the kitchen at preparation time. Counter staff can pause new collection orders for 15, 30 or 60 minutes or until they resume them. Guests at tables can still order from their phones. Orders already placed can still be paid for. Before handover, staff can cancel a paid collection and request a full refund to the original card. In server tests, a guest can cancel a paid collection before preparation starts or falls due and request a full refund to the original card. After an earlier refund made in Waitron, staff or the guest can still cancel it and the rest goes back. The counter shows a warning if the box cannot queue a bag slip. The box can start a SumUp checkout for an order, recover the result and request cancellation. The box can refund a verified late SumUp charge without changing a replacement payment. The box checks collection payment requests and can recover a payment after restart. The box holds the collection time for ten minutes across payment retries and keeps the order open while payment is unresolved. The box can save a guest’s collection order once, however often it is sent, hold its place, and give it a signed key for finding it again. On the test host, guests can choose a collection time on their phone, check the basket, place the order and reopen it in their menu language. Public ordering stays off. On the test menu, guests can choose **Change order** on an eligible paid collection before preparation starts or falls due. Confirming cancels the order, requests a full refund and puts the dishes back in the basket. Guests pay for the new order in full (#7625). On the test menu, guests can edit choices before sending a dish, see their dishes, payments and refunds, and return to an earlier collection order (#7570). The order names its dishes in the guest’s language, or by the saved name where the menu holds none. In server tests, Pay and Stop check that key and the box can verify the payment with SumUp on return. On the test host, guests can pay for collection, resume an interrupted checkout and see when the kitchen starts preparing the order and when it is ready. The [guest basket plan](superpowers/plans/2026-12-22-i-a2275-guest-order.md) covers one-tap dishes, variants, options, extras and set menus in the test menu. Guests can choose options and extras separately for each portion in a set. Guests see the same allergy warning on set menus as on individual dishes (#7601). The test table link opens the area’s current menu. In server tests, a scan can list the group’s bills and follow a bill moved to another table. The box can link a scan to the group seated there or, for a free table, the next group seated there. In Dashboard tests, staff can save table ordering settings by area, print QR labels and replace codes. Venues cannot open the dialog yet. On test orders, staff see Online for dishes the guest ordered and the waiter’s name for dishes a waiter added. The box holds the first phone order for an unseated group and orders that exceed either table limit in ten minutes (#7248). On the till, staff can review the dishes and total, then accept or decline. Accepting the first order seats the group. On the test menu, guests can see when an order is waiting, change it before acceptance and see whether the waiter accepted or declined it (#7279). If a newly recorded allergy matches a dish, guests see the warning before sending again, even when the price also changes. Guests can switch language on a dish and see sold-out dishes and choices. On the test menu, guests can change or cancel a dish, or send a waiting one to the kitchen now, before preparation starts if the station allows it (#7186). At tables that pay later, guests can press **+** on an editable dish in **Our order** to send extra portions while leaving the rest of the basket unsent (#7586). On the test menu, guests see the bill and total either way. They see **Pay** when the restaurant allows phone payments, SumUp is available and the box can email receipts. Otherwise they see **Ask for the bill** (#7255). They can pay all of the bill, an amount of it or the dishes they choose (#7155, #7213), or split it equally (A2277). The till cannot yet open a split that guests started on a phone. When a room stops taking phone orders, guests who already have a bill selected can still see it, pay if available and call the waiter (#7250). In the test Dashboard, staff can enable phone orders in areas that require payment before sending to the kitchen. If phone payment is unavailable, the codes in those areas open only the menu (#7635). In browser tests, guests see which dishes were removed and the revised total before they pay (#7583). In the lunch-to-dinner browser test, a dish whose lunch offer ended stays in the returned table basket at the new price when one dinner offer matches the product, portion and choices. Guests see which dishes were left out (#7604). In tests, staff can take over a waiting phone order and collect payment on its own bill (#7444). In server tests, an approved order can stay on the payment page past ten minutes. A waiting order follows the group when tables join. Splitting off the scanned table clears its waiting notice (#7466). In tests, when dishes sell out during phone payment, the box holds the amount to return. Staff use **Find a bill → Overpaid → Refund** (#7538). Table orders still need their own A1751 run on a quiet machine. In server tests, the box adds dishes to an existing table bill once, even if the phone loses the reply and sends the order again. At day close, the box can issue a receipt for an unpaid guest bill without naming a staff member. On the test menu, guests can start a separate bill when they send their order (#7141). When a waiter accepts an order, the test menu selects the bill that received it on the phone that sent it (#7351). If a scan shows no bills, the guest must answer the allergy question again. Earlier warnings stay with the table. Numbered guest names appear in the language of the till, kitchen screen or kitchen ticket (#7149). [Detail](backlog/till.md#bundle-guest-facing-qr-online-ordering-delivery-online-booking)

- **A2358. Collection emails through Cloud.** Once lane E’s Cloud update carries the venue’s words, send them for both emails and lift the local delivery restriction on **System → Email → Guest emails**. [Cloud follow-up](superpowers/plans/2026-12-24-h-a2358-guest-email-words.md#box-follow-up--send-the-same-text-through-cloud)

- **A1513. Take orders from the delivery apps: Glovo, Uber Eats, Just Eat (owner, 2026-11-11).**
  After go-live, not at it. Today staff would type each app order into the till by hand. Needs a
  design, including whether to connect each app or one service that gathers them all, and sending
  them the menu (owner, 2026-11-24). Not started. A delivery-app order is always taken away.

- **A1514. Share bookings with TheFork and Reserve with Google (owner, 2026-11-11).** Later: Waitron's
  own booking system, including online booking (A1013), works first. Without it, a venue taking
  bookings in both places can double-book a table. Not started.

- **Loose ends left by service Task 11 (#916, cancellations, comps and discounts; B11a–B11g).**
  Cancelling a waiting dish on a paid bill moved to the counter remains part of unified refunds.
  [Detail](backlog/till.md#task-11-916-cancellations-comps-and-discounts-b11ab11g)

- **Table actions** (Tasks 7 and 9). Decisions on moving bills and grouping dishes.
  [Detail](backlog/till.md#tables-parties-and-bills--the-tills-table-actions)

- **Later: optional seat/guest item assignment (owner, 2026-09-20).** Include shared items when this
  is designed. Start with the dish’s sheet only. This waits for A2084 and the table-screen work.
  [Detail](backlog/till.md#later-optional-seatguest-item-assignment-owner-2026-09-20)

- **Later: staff-to-table assignments (owner, 2026-09-20).** Design assigning responsibility for
  tables to staff, including handover and how assignments appear on the floor dashboard. The current
  workflow discussion assumes no assignments; they are not a prerequisite for the dashboard.

- **Live kitchen screens (A2489).** Before the first restaurant opens, compare sale times on a real box with 20 tills and 6 kitchen screens, with and without live kitchen updates.

- **The three displays walked end to end** — [ui-review.md](ui-review.md)'s areas, at the real box,
  as part of walking the box with the printers; with the owner present, after 2 November (owner,
  2026-10-17).

- **Qualify printer identity at enrolment.** The device enrolment design's separate printer track remains. [Detail](backlog/till.md#bundle-printer-identity-at-enrolment)

- **Loose ends left by W97 (#1311).**
  - A disabled device's profile approvals come back when a join enables it again (unchecked
    whether that is wanted).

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

- **A4 layouts.** Decide which roll printouts also need A4.
  [Detail](backlog/printers.md#a4-layouts)

- **A4 receipt copies.** When adding A4 receipt printing, have the copy-audit writer require a
  receipt-page job. Test that it accepts a receipt page and refuses an A4 invoice page.

### Payments and card readers


_Formerly A6, and the old Track C's payments items; part of A9._ Detail: [backlog/payments.md](backlog/payments.md).
See [device equipment defaults](backlog/till.md#device-equipment-defaults-w100-1332-owner-kept-every-default-2026-10-07) for how a default reader reaches a till.

- **Test a Stripe reader from the Prepare Dashboard (A2002).** The
  [reader test](superpowers/plans/2026-12-26-j-a2002-prepare-reader-test.md) covers SumUp only.

- **Separate terminal ([A2349](superpowers/plans/2026-12-24-c-a2349-refund-two-tills.md#limits)).** If the receipt can no longer take a refund already paid on the terminal, the box refuses it and leaves it unrecorded. This happened on the second €20 against €34 and the second refund of the same €4 dish.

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

### Users, sign-in and the dashboard shell

- **A1089: account-access recovery needs an authenticated decision when no offered sign-in works.**
  The passkey refusal offers retry, password entry and an emailed password reset. These do not
  reactivate a disabled account or replace unavailable email delivery. Design a recovery choice
  that offers any required administrator sign-in at the refusal, preserves account privacy and
  explains its effect before changing access.
  [Correction](backlog/self-service-refusals.md#sign-in).

- **A1437. Dashboard sign-in and SMS through Cloud — email/browser checks, enrolment and SMS.**
  Google proof and the later sign-in steps remain in the
  [design](superpowers/specs/2026-11-09-a1437-dashboard-sign-in-rules-design.md). [Detail](backlog/dashboard.md#a1437-dashboard-sign-in-and-sms-through-cloud--emailbrowser-checks-enrolment-and-sms)

- **A venue without Cloud gets no dashboard email codes, texts or Google sign-in (left by A1437).**
  The owner, 2026-11-09: require a Cloud login for now; supporting a venue without one "shouldn't be
  forgotten". Low priority.

Detail: [backlog/dashboard.md](backlog/dashboard.md).

- **Form implementation leftovers:** Eventual summary retirement. [Detail](backlog/dashboard.md#bundle-form-implementation-leftovers)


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

- **Native speaker review** (bundle of 3, size S, needs a third party). [Detail](backlog/languages.md#bundle-native-speaker-review)

- **Regional languages (C125).** Staff can choose Catalan, Valencian and Galician in Setup, Dashboard
  and the till. Help follows the selected language. Check [remaining wording and delivery](backlog/languages.md#bundle-regional-languages)
  with speakers, on a box and on 58 and 80 mm paper. D784 still needs Cloud to use the shared email templates and the box to send the chosen language.
  The offline custody tool has its own language choice. Demo names and hours workbook fields
  still need separate checks.
  Galician groups thousands with a space in amounts, the Orders, Staff and Handover intervals page ranges,
  Adjustments, filing counts and alerts that group their numbers.
  Repeat the [release checks](backlog/languages.md) including the saved preference,
  [emergency switch and till refusals](superpowers/plans/2026-12-22-g-a2259-languages.md).
  Check Galician grouping on real printers with an amount of at least 1 000 €.
  Keep Spanish suggested in Galicia. Basque sign-in and Tables remain in preview.
  [Detail](backlog/languages.md#bundle-regional-languages)


### Alerts, logging and diagnostics

_Formerly A5, and the logging part of A9._ Detail: [backlog/alerts.md](backlog/alerts.md).

- **A982. Problem reports.** Combine Cloud descriptions and local reports in one list after
  the drawing is agreed. Automatic crash and freeze reports and forwarding to GitHub through
  Waitron Cloud remain open. For automatic error codes, see [A2478](backlog/alerts.md#decisions-and-deliberate-limits). [Decisions](backlog/alerts.md#logging-diagnostics--one-touch-bug-report-a9-slice-1-landed-192).

### Working time and staff

_Formerly A10; part of A9._ Detail: [backlog/workforce.md](backlog/workforce.md).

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

- **Qualify the accountant workbook with a real accountant's import trial** before claiming
  support for a named accounting program. The period workbook is available from
  **Sales & takings**; [recorded-data limits](superpowers/specs/2026-11-11-a1511-accountant-export-proposal.md)
  remain, including editable purchases and no automatic accounting sync.

- **One design for supplier invoices and credit notes** (bundle of 2, 2 important, size M, needs the owner). Holds A1326. [Detail](backlog/back-office.md#bundle-one-design-for-supplier-invoices-and-credit-notes)

### The box: backups, upgrades and recovery

The owner accepts the [quiet-box backup read limits](backlog/box.md#quiet-box-backup-read-limits) to reduce bucket requests.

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

- **A1089: bucket-copy host-configuration failures need guided diagnosis.** The refusal identifies the configuration failure. Backups offers Change location, Test, Save and turn on, and Cancel. A failure outside those fields still needs authenticated diagnosis and an applicable correction; preserve recovery keys and existing copies.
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

- **B3. The bootable USB installer** — Tests with simulated commands check that the installer verifies the boot stick, its payload, the security chip and Secure Boot before partitioning a blank disk. Real disk selection remains open. Pack the read-only disk inspection command beside its caller. Connect the [local progress screen](superpowers/plans/2026-12-27-a2486-installer-screen.md) to the installer loop. Connect the [reinstall rules](superpowers/plans/2026-12-27-a2488-reinstall-rules.md) to the installer loop and screens. The [memory installer](superpowers/plans/2026-12-27-k-b3-memory.md) starts network discovery. Connect the phone page and disk writer to Wi-Fi (A2480). Box status scans, joins and confirms forgetting saved Wi-Fi; connect the verified download to the running installer, writes and publication; release gates remain; design approved with changes; [six-slice plan](superpowers/plans/2026-10-26-b3-usb-installer.md).
  Secure Boot on physical machines, other-stick and missing-container checks, network recovery, physical checks of the [local master key prompt](superpowers/plans/2026-12-26-f-a2471-local-recovery.md), key sheets,
  update resealing and physical-device qualification remain release gates. [Detail](backlog/box.md#b3-the-bootable-usb-installer)

- **The box image carries the WireGuard link.** [Detail](backlog/box.md#box-image-constraints-b3)

- **Kiosk options to package:** Chromium in the box image, every box (the owner's decision in B3's
  answers, 2026-10-21), and, later, Fully Kiosk resale for dedicated tablets.
  [Detail](backlog/box.md#box-image-constraints-b3)

- **The box the customer buys probably doubles as a till, so the image ships a screen and a browser** — owner, 2026-09-29; B3 calls for Chromium under labwc on every box. The screen service still needs packaging and the choice of Dashboard or till ([B3 design §9](superpowers/specs/2026-10-21-b3-usb-installer-design.md)). [Detail](backlog/box.md#the-box-the-customer-buys-probably-doubles-as-a-till-so-the-image-ships-a-screen-and-a-browser)

- **a local maintenance account on each box** — belongs with B3; a discussion record, not an approved spec. Its remote-support half is tracked in Cloud and not approved. [Detail](backlog/box.md#a-local-maintenance-account-on-each-box)

- **A1016. Keep every box current and backed up, with no effort from the owner (owner,
  2026-10-22).** "Another super important part of the story especially for on prem is automated
  backups. We need to make it incredibly easy for users to upgrade, hopefully even automatically,
  and to give them good reasons not to fall too far behind, so that we don't end up supporting ancient buggy versions." Builds on the automatic upgrades entry below and on the off-box copy that the setup tour offers but never requires. [Detail](backlog/box.md#a1016-keep-every-box-current-and-backed-up)

- **A2412. Security fixes for the box's own system (owner, 2026-12-25).** The box's own
  Debian. Belongs with A1016.
  [Detail](backlog/box.md#a2412-security-fixes-for-the-boxs-own-system)

- **A2511. A box without a security chip (owner, 2026-12-27).** Its disk is not locked, once a person
  has accepted that. Open: connecting the installer's page that asks, and the rehearsal.
  [Detail](backlog/box.md#a2511-a-box-without-a-security-chip)

- **A1050. A "can this venue trade?" check for a hosted server (2026-10-24).** Cloud's outside
  monitor calls it every minute (design section 5). It must exercise the server, not only its
  front door, and must not write fiscal records. Defined jointly with Waitron Cloud.

- **Automatic upgrades with rollback until a clean, running restart (A950).** A signed numbered release-to-release
  upgrade on a physical box, the first signed publication and live offer, and paired upgrades are still
  open. A799’s historical upgrade testing is part of
  [A950](superpowers/plans/2026-11-09-a950-shorter-upgrades.md) (owner, 2026-11-09).
  [Earlier detail](backlog/box.md#2026-10-23-a799-build-authority-and-history-selection).
  [Detail](backlog/box.md#automatic-upgrades-with-rollback-until-a-clean-running-restart)

- **Finish the clock work: a check at every start and every change** (1 entry, size L, waits for another entry). Holds A798. [Detail](backlog/box.md#bundle-finish-the-clock-work-a-check-at-every-start-and-every-change)

- **Try the search by guest, phone and email on the spare box before the first restaurant (A2374)** (size S, needs a physical box). After five years of trade its list may take 420 MB. [Figures](backlog/box.md#b3-the-bootable-usb-installer)

- **Remaining bucket-copy limits** (an outage on a physical box at a venue's rate of sales; bundle of 1, size S, needs a physical box). [Detail](backlog/box.md#bundle-remaining-bucket-copy-limits)

- **Qualify clock confirmation through remote access** (bundle of 1, size M). [Detail](backlog/box.md#bundle-qualify-clock-confirmation-through-remote-access)

- **A1407. A full invoice AEAT refused for a future date is put right by a replacement R4, built 2026-11-15 and switched on 2026-12-01.** Whether the R4 "S" and R5 "S" replacements are the right documents is question 17 of the [19 November sheet](compliance/2026-11-19-adviser-meeting.md), added 2026-12-01. [Detail](backlog/fiscal.md#a1407-a-full-invoice-aeat-refused-for-a-future-date-is-put-right-by-a-replacement-r4-built-2026-11-15-and-switched-on-2026-12-01)

- **A bill's own replacement that AEAT refuses again for a future date has no fix.** It needs the box's clock wrong twice and a change to a database rule. [Detail](backlog/fiscal.md#a-bills-own-replacement-that-aeat-refuses-again-for-a-future-date-has-no-fix)

- **Resetting a box without a terminal** — open for boxes that joined another box and for production USB erase. [Detail](backlog/box.md#resetting-a-box-without-a-terminal)

- **A venue preparing to go live sends real email through SMTP (A987) — BUILD.**
  Left: qualify invitations, resets and email-change codes against the live test Cloud
  (BOX-EMAIL-RELAY).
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

- **A2003. Public Demo pilot (owner, 2026-12-11).** Verify public Demo signup on a
  released on-prem box after following its trust guide, before opening signup in Cloud.
  Keep deployment closed. The
  [local switch rehearsal](developers/cloud-connection.md#local-prepare-to-live-check)
  used synthetic release stamps. The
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

- **A1342: remaining returned-record facts and qualification.**
  When staff or a guest try a card refund and SumUp already shows the whole payment returned, before
  the refund is sent or after SumUp refuses it, Waitron refunds nothing more and from then on
  refuses cash for that payment; before that it still pays cash. Still open: who corrects the sale
  if the old box never returns (the owner's choice); a payment SumUp shows partly returned; a bill
  paid over on several cards, where the amount left does not go down when SumUp returned one of
  them, so cash from another card can give back too much; a table left open when the payment on
  account that holds the money was the one returned; the Dashboard, which refuses that cash without
  saying why; and Find a bill, which still says the money is left to refund. Fix Find a bill before
  opening online ordering to restaurants (words in the
  [plan](superpowers/plans/2026-12-25-a1342-refund-already-returned.md#what-stays-open)).
  A trial that counted the old box's refund on the new box (24 December 2026, not landed;
  `~/waitron-campaign-j/receipts/a1342-readback/report2`) made both boxes file a correction for the
  one refund, and the old box could then not return its records, because the database allows a SumUp
  refund reference once per payment (`refunds_provider_event_key`). A power cut while SumUp's list is
  read after its refusal still leaves that refund pending; an ordinary stop saves the refusal first.
  Correction lines, correction reprints and real-box qualification remain open. Two boxes' corrections of one receipt
  both arrive now (A2409), and Alerts says so, as it does when both sold one
  bill ([limits](backlog/fiscal.md#decisions-and-deliberate-limits)).
  Question 15 on the [19 November sheet](compliance/2026-11-19-adviser-meeting.md) asks what
  is still owed and which invoice to correct when both boxes issued one.
  In the emergency switch test both boxes took €37 and the old box was returning €12.
  All 26 invoices arrived. The alert keeps the amounts, but staff still have to settle the
  difference. In Lane L’s repeat run the third box received all 26 invoices but the return
  stayed unfinished when the second box died before the first returned its records. A sale can still exceed the byte limit even with its payments packed together.
  A document the old box
  made before the new box's copy but printed after it stays waiting to print in that copy (run,
  26 December 2026), so the new box can print a second original.
  Until #7475 (A2497) lands, a bill part-paid before an emergency switch cannot be paid on the new box
  once the old box's receipt for it is back: 10.00 before the switch, 20.00 on the old box, then 20.00
  here fails with a server error, because the 10.00 already stands on the old receipt
  (`tenders.bill_payment_id`; run, 27 December 2026).
  In server tests the new box can refund €5 against a full invoice or replacement issued only on
  the old box. Oversized returns can still omit the dishes. Bill payments and tip history stay
  behind. After an emergency switch, the Alerts page lists missing payments and refunds.
  In server tests, reopening an unchanged €37 bill after a €5 refund on the old box shows
  €32 paid and nothing due. Check the printed full invoice and the missing €9.50 overpayment
  when correction lines return (A2473).
  Top sellers and category sales can overstate sales after a refund on the old box (A2463).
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


- **Storing returned invoice records compares every invoice without a pause, on a box that is
  selling** (left open by A2558, 2026-12-28). It runs once for each returned batch that adds records
  (`packages/fiscal-verifactu/src/handover-return.ts`), so a very long history could reach the
  120-second limit after which the watchdog ends the process.

- **Two safe handover states stay open for good.** A box handed a fencing chart between the role and
  its record, then killed, stays restricted at `filing_assumed`; one handed it between the venue save
  and the role, then killed, stays a mirror holding an activation row and its own SIF. Neither sold
  or filed in the runs, and no route clears them. Left open by A1018 Slice 5.


- **A1185: a venue not yet connected sees no prices.** Left open by A1185.
  [Detail](backlog/replication-cloud.md#a1185-a-venue-not-yet-connected-sees-no-prices)

- **A1418. A box records how it stopped, and a replaced box stays stopped (owner, 2026-11-07).** The
  [remaining slices](superpowers/plans/2026-11-26-h-a1418-box-stop-intent.md) cover more
  shutdown choices. Other evidence that a box was replaced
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
  handle types and the remaining transaction stages.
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
  Test idle gateway recovery through Cloud’s staff and public HTTPS routes, including a change of gateway address.
  [Detail](backlog/replication-cloud.md#a951-the-boxs-lasting-tunnel-and-public-certificate-client)

- **Waitron retains:** first-contact trust bootstrap; and the cloud-standby end-to-end proof. Do not restart the cloud-standby work until the boundary contract is settled.
  [Detail](backlog/replication-cloud.md#waitron-retains)

- **Loose ends left by the SQLite failover-loop prototype gate.** Provider qualification,
  promotion generations and the Cloud recovery contract remain open.
  [Detail](backlog/replication-cloud.md#loose-ends-left-by-the-sqlite-failover-loop-prototype-gate)

### CI, tests and developer tooling


- **CI incidents to watch.** Use the table to check earlier failures and see what to capture if they recur. Before you retry, save the log and anything listed under “Retain next time”. [Detail](backlog/ci.md#ci-incidents-to-watch)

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
The [A1740 plan](superpowers/plans/2026-12-01-a1740-typecheck-split.md#one-pull-request) records
the main-run timing check for the two typecheck jobs.
For Shared, see the [mutation shard layout](developers/ci-and-gates.md#shared-mutation-shards).
For db, Shared, ui-core and ui mutation packing, use their
[cost-table refresh instructions](developers/ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).
For the nightly start and when to undo the change, see [nightly mutation](developers/ci-and-gates.md#mutation-testing-runs-nightly-at-0023-utc).
If the UI mutation score falls below 90%, count the missed changes by file in the run's shard reports and start with the files that have most ([#6971](https://github.com/clintongormley/waitron/pull/6971) names two smaller ones).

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

- **A1398. Test-file inventory only on a same-count mismatch; Till groups 10–12 on Waitron Cloud once it admits them** (2 entries). [Detail](backlog/ci.md#bundle-a1398-pack-the-other-packages-test-shards-by-measured-time)

- **A668-5. Remaining captured root-test failures.** [Detail](backlog/ci.md#a668-5-normal-push-recurrence-2026-10-16).

- **Test-helper debt:** `provisionTestVenue(db, overrides)` for `apps/server`'s sixty-odd suites and a
  shared `useFiscalMirrorPair()` for the two-clone fiscal suites.

- **What the stream pause test's last-restore fix (A387, #1398) left open:** a local Linux run
  keeps the machine's own loopback and can still meet the stall (how often was not measured), and a
  box's restore over a real network was not measured.

- **Reserve ports for versitygw, fiscal callers and restarts that reuse a saved origin (A80/#740, A907, A1152).**
  [Remaining caller audit](backlog/ci.md#what-the-landing-port-fix-a80-pr-740-left-open).
- **Give the failover bench an endpoint that stays refused for its lifetime**, preserving its bounded actual-ECONNREFUSED probe and SDK/Litestream consumers.
  [Detail](backlog/ci.md#give-the-failover-bench-an-endpoint-that-stays-refused).

- **drizzle-kit 0.31.11 left out `ON DELETE` when it generated an `ALTER TABLE … ADD … REFERENCES` on this engine, while its snapshot kept it.**
  [Detail](backlog/ci.md#drizzle-kit-03111-left-out-on-delete-when-it-generated-an-alter-table--add--references-on-this-engine-while-its-snapshot-kept-it).

### Dependency upgrades

_Formerly parts of B9 and Track C._ Open work:
[backlog/dependencies.md](backlog/dependencies.md).

- **Clear Dependabot's stored ignore from #766 after #6625 lands.**
  [Detail](backlog/dependencies.md#dependabots-stored-ignore-from-766)

- **Collapse the two TypeScript entries back into one, once typescript-eslint supports version 7.**
  [Detail](backlog/dependencies.md#collapse-the-two-typescript-entries-back-into-one-once-typescript-eslint-supports-version-7)

- **The default browser floor rose, and no BROWSER floor is stated anywhere in the repo.**
  [Detail](backlog/dependencies.md#the-default-browser-floor-rose-and-no-browser-floor-is-stated-anywhere-in-the-repo)

### Modules, data and code health

_Formerly B8, parts of B9, and the old Track C's correctness items; part of A9._ Detail: [backlog/architecture.md](backlog/architecture.md).

The spec assigns the [monthly shared UI sweep](superpowers/specs/2026-12-02-one-of-each-ui-design.md#a1795--keeping-it-one-of-each) to the watcher.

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
  Review remaining server samples, including dish selectors, shared station names, filing samples and private record bindings. Low priority.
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

- **A2330 — a restaurant's Cloud backups stop at two sizes it never chose.** Cloud takes at most
  512 MiB compressed (about 6 months at 250 bills a day). The box now allows 5 GiB encrypted
  and 20 GiB before compression. Cloud emails Waitron at 256 MB, where an operator account is set (waitron-cloud #1729).
  [Detail](backlog/data-protection.md#a2330--a-restaurants-cloud-backups-stop-at-two-sizes-it-never-chose)


- **Send the lawyer's page for the Waitron Cloud pilot (the owner's own task; "i'll deal with the lawyer later", 2026-12-22).**
  Santet is the first venue. Before its customers can order through Cloud, a lawyer has to settle the data agreement and the terms of
  service, and answer 13 questions. The page is written and not sent; no lawyer is chosen. It is for one who works on data
  protection and online services in Spain. Files, on the owner's Mac only:
  `~/waitron-campaign-c/receipts/d748/` (`consulta-abogado.es.docx` to send, `lawyer-questions.en.docx` to read, `adjuntos/` to
  attach). Holds back A508 and A509 going live, not building them.

- **Third party licence notices** (bundle of 2, 2 important, size S, needs the adviser). [Detail](backlog/data-protection.md#bundle-third-party-licence-notices)

- **A980 — data protection, Waitron's side.** Design revision 2 (2026-10-24) records the owner's
  ten answers. The staff download still needs reader choices and remaining fiscal and module actions.
  S9 and S11 wait for the specialists.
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

- **Till panel headings (A1975, watcher, 17 December 2026).** [Decision](backlog/till.md#decisions-and-deliberate-limits).

- **A box in setup mode may be trusted by mistake while it answers the venue's name; accepted, with a warning where it offers its certificate (owner, 2026-11-21, A947).** [Decision and limits](backlog/replication-cloud.md#decisions-and-deliberate-limits).

- **Main pushes keep quick checks; package tests run on PRs and full runs (owner, 2026-11-08, A1452).** [Exceptions and merge-risk decision](backlog/ci.md#decisions-and-deliberate-limits).

- **Keep the pre-push hook quick, with typechecking retained (owner, 2026-11-08, A1449).** The hook checks changed files for English (owner, 2026-11-24). [Decision and limits](backlog/ci.md#decisions-and-deliberate-limits). [Hook scope](developers/ci-and-gates.md#the-pre-push-hook). [Mac compiler slots](developers/ci-and-gates.md#typecheck-memory-targets). [English check coverage (A2200)](developers/ci-and-gates.md#coverage-thresholds-one-bar-for-every-package).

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
| 13  | Tips | Suggested tips on guest card payments. Refund shows the remaining tip and any overpayment on separate lines. Cash tips stay in the jar. [Department hours and monthly shares](backlog/payments.md#a793--tips-who-a-tip-belongs-to-how-it-is-shared-out-and-what-payroll-gets) (A793). | — |
| 14  | Bookings                     | Bookings-1, now the `@waitron/bookings` module (#270, #273)                                                                                                                                                                                                                                                                                                                                                                       | public/online/QR, availability, reminders, CRM, recurring, calendar grid, deposits                                                                                            |
| 15  | Online ordering              | —                                                                                                                                                                                                                                                                                                                                                                                                                                 | not started (later phase)                                                                                                                                                     |
| 16  | Workforce                    | _registro de jornada_ library (chain per node since #268), till clocking and breaks, D2 scheduling, roster authoring + approvals, staff request path + portal; own/manager Hours and PDF and Excel working-time exports | inspector remote access; advisor export checks; wage-computation engine (convenio-gated); D3 payroll export (integrate-not-build)                                         |
| 17 | Accounting export | XLSX period download from Sales & takings: issued invoices, recorded purchases, manual-card payment details, refunds without a corrective and deferred payments | Real accountant import trial before claiming support for a named accounting program |
| 18  | Menu/allergens       | EU-14 allergens, declared directly on the product since #345, product images, venue↔menu membership, extras and options lists with optional defaults, per-option and dish-line quantity, dietary classification, order-line customisation; departments and menus (#297) | menu schedule (publishing landed, #677); customer menu, online and printed       |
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

| Spec | State | Open work lives in |
| --- | --- | --- |
| [POS architecture](superpowers/specs/2026-07-18-pos-architecture-design.md) | the strategy; §2's sub-projects | _What's built_ |
| [Workforce and time record](superpowers/specs/2026-07-22-workforce-and-time-record-design.md) | clocking, corrections, Hours and working-time exports built; inspector access, advisor checks and payroll remain | _Working time and staff_: inspector access, advisor checks, payroll and wages |
| [Deli hardware](superpowers/specs/2026-07-30-deli-hardware-design.md) | partly built; the outage path changed 2026-09-11 | _Payments and card readers_ |
| [Star CloudPRNT](superpowers/specs/2026-08-17-printing-cloud-poll-transport-design.md) and [Epson Server Direct Print](superpowers/specs/2026-08-17-printing-epson-server-direct-print-design.md) | not started beyond the `cloud_poll` columns; low priority | _Printers, the print agent and receipts_ |
| [Failover printing](superpowers/specs/2026-08-26-failover-printing-design.md) | partly built (the job lease, network printers any agent may claim, unprinted kitchen tickets shown on the till, #750, automatic retries after a kitchen printer disconnects, including across day close for open bills, A2541) | _Printers, the print agent and receipts_, _Replication, failover and the cloud_ |
| [Every device enrolled, fail closed](superpowers/specs/2026-08-30-device-auth-enrolment-fail-closed-design.md) | partly built; deferred | The till, devices and table service |
| [Native app capabilities](superpowers/specs/2026-08-30-native-app-capabilities.md) | reference; nothing committed | the go-native decision |
| [Logging and diagnostics](superpowers/specs/2026-08-31-logging-diagnostics-foundation-design.md) | Slice 1 built (#192) | _Alerts, logging and diagnostics_ |
| [Fiscal certificate distribution](superpowers/specs/2026-09-07-fiscal-cert-distribution-design.md) and its plan | reverted (#281); describes a removed mechanism | _Replication, failover and the cloud_ |
| [Handheld app store and kiosk](superpowers/specs/2026-09-08-handheld-app-store-and-kiosk-findings.md) | reference; its own-phones decision reversed 2026-09-18 | — |
| [Box maintenance and remote support](superpowers/specs/2026-09-11-box-maintenance-and-remote-support.md) | discussion record; not started | _The box: backups, upgrades and recovery_ |
| [SQLite + Litestream topologies](superpowers/specs/2026-09-16-sqlite-litestream-topology-design.md) | slices 1–2 and A947 local joining/takeover built and run on two real boxes; Cloud work remains | _Replication, failover and the cloud_ |
| [Handheld and till hardware decisions](superpowers/specs/2026-09-18-handheld-and-till-hardware-decisions.md) | decisions; the reader dropdown exists | _Payments and card readers_ (Slice 2) |
| [Menus, sections and home layouts](superpowers/specs/2026-09-20-menus-categories-and-home-layouts-design.md) | built (#729 last); owner decisions still open; its home layouts superseded by W93's [Device Home Page design](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/specs/2026-10-05-w93-device-home-page-design.md) | _Menus and the menu_ (_Sales classification and the menus plan — what they left open_) |
| [Service, ordering and billing](superpowers/specs/2026-09-20-service-ordering-and-billing-design.md) and its plan | all 18 tasks landed (Task 17 last, #991); what they left open is under The till, devices and table service | The till, devices and table service |
| [Bill payments](superpowers/specs/2026-09-26-bill-payments-design.md) | server built (#721); the till side built by lane B item B15 (#956) | The till, devices and table service |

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

# A2360 · A waiter checks the first phone order and unusually large orders

## Reuse search

- `git show feat/k-a2276-self-seat:apps/server/src/guest-send.ts` (2df32c0588:262–313). Keep `runTableSubmission` retries. Decide after `quoteTableOrder`, before seating or opening a bill. Share placement through `placeGuestGroups`.
- `git grep sat_down feat/i-a2276-guest-call` led to `till-table-routes.ts`. Extend the room job and answer to work before seating. Use `state/live-gate.ts` and the transfer alert’s non-dismissible dialog (`widgets/department-transfers.ts:66`). A transfer needs an existing bill.
- `press-buzz.ts` vibrates on presses. Propose one 15 ms buzz per new alert where enabled, no sound. `offline-worker.ts` has no screen-off alert. That needs notification permission, push subscriptions, a sender and a worker to display alerts. Exclude push.

## Current design

- [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes), s1–2, s4–6, d2 (owner, 22 Dec). A2360 (owner, 24 Dec, 10:03–10:04) replaces immediate sending and Sat down → OK.
- `DESIGN.md` Floor jobs list, a1–a7 (owner, 9–12 Dec), f4 (10 Dec). One row per table wins over s5. Get the new window drawing approved first. Land both PRs before A2276 8b enables codes.

## Pieces used

- Till job in `screens/floor-job-list.ts`, focus and staff dish rows in `widgets/{track-dialog,product-name,dish-format,option-snapshot}.ts`. Totals use `packages/shared/src/money-format.ts`.
- `packages/ui/src/components/wt-*.ts` supplies dialog, form-actions and button for decisions and errors, notice and foot-button-bar for the saved basket, modal, number-stepper and price-input for Table codes.

## PR 1 · Hold the order on the box

- [ ] Update §6 and add a dated correction to §12 points 1–2. Tell lane B to update Cloud’s `docs/waitron-integration-contract.md` v1. In `customer-menu-public.test.ts` prove retries return the original answer and only the submitting visit can check or withdraw by submission ID.
- [ ] In `guest-approval.ts` use one state table for pending baskets, verified visit details without passes, outcomes and sent totals. Register limits as in `collection-settings.ts`. Regenerate core, disclose reset and run migration guards.
- [ ] In `guest-send.test.ts` add this order to the table’s previous ten minutes across all phones and bills. Count portions including set dishes and quoted cents once at send. Test equality passes, one extra dish or cent waits, concurrent sends and the ten-minute cutoff.
- [ ] In `guest-approval.test.ts` hold an unseated table’s first **On their own** order. Staff seating or acceptance lets ordinary orders through until Finish. Keep **Once seated** closed while free. Assert no seating, bill change, kitchen work, print job, stock change or charge while waiting, refused or withdrawn. Keep pay-before-send areas disabled until their checkout waits for approval and verified payment before sending.
- [ ] Race Accept against Accept, Refuse and withdrawal. Only the first answer counts. In one transaction recheck waiting status, visit, seating, bill, payment and quote, seat if needed and send once. Return `table.seated` to a competing first phone. Refuse changed or expired orders. Drop Sat down in `guest-seat.ts`, retain allergy jobs. Test list and answer permissions in `till-api.profile-{actions,zones}.test.ts`.

Land-check:
product: 400-650
tests: 410-740
files:
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- apps/server/src/guest-*.ts
- apps/server/src/customer-menu-public*.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-api.*.ts
- apps/server/src/boot.ts
- packages/db/src/schema/parties.ts
- packages/db/src/classification.ts
- packages/db/drizzle/*
- packages/venue-service/src/classification.ts
- packages/venue-service/src/table-approval-settings.ts
- packages/venue-service/src/index.ts
- packages/composition/src/modules.ts
- scripts/migration-baseline-epoch.json

## PR 2 · Answer from any screen

- [ ] In `till-app.ts` open the oldest job over current work on every device where both device and waiter can take that room’s orders. Show reason, room, table, guests, dishes, total, **Refuse** and **Accept**. In `till-app-floor-job-list.test.ts` verify no dismissal or second OK, live removal everywhere and reconnect. Require a fresh press per job. Interrupt typing and a payment press in Chromium. Preserve text, focus and payment state.
- [ ] In `guest-table-send.test.ts` and `customer-menu-app.test.ts` reload **Waiting for a waiter** without resending. Keep the job until answered or **Take back**. Show **Sent** only on placement, **Refused** on refusal. Keep unsent baskets.
- [ ] Extend `table-codes-dialog.ts` with two venue limits, provisionally 40 dishes and €400.00 for ten minutes. On 24 Dec, no demo sale (406) crossed either. Of 4,008 completed positive Santet Square orders before tips, four exceeded 40 items and none exceeded €400 (maxima 77 and €325.20). Whole bills only, no timing inference. Counts and method in Lane K receipts/a2360/figures.md. Test positive whole dishes, cents, save and reopen in `table-codes-dialog.unsaved.test.ts` and `routes.test.ts`. Translate screens and guides. Check EN/ES/GL at 390 and 1024 in both themes before lane P’s read.

Land-check:
product: 430-740
tests: 300-570
files:
- apps/till/src/till-app*.ts
- apps/till/src/api/*-api.ts
- apps/till/src/api/live-connection.ts
- apps/till/src/state/floor-jobs.ts
- apps/till/src/screens/floor-job-list.ts
- apps/till/src/widgets/guest-approval*.ts
- apps/till/src/i18n/strings*.ts
- apps/customer-menu/src/guest-*.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/customer-menu-*.ts
- packages/shared/src/i18n/guest-menu*.ts
- packages/venue-service/src/routes*.ts
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/table-codes*.ts
- packages/venue-service/src/dashboard/strings*.ts
- apps/server/src/guide/*/table-service.md

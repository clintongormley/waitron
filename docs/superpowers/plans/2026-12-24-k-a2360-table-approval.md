# A2360 · A waiter checks the first phone order and unusually large orders

## Reuse search

- `git show feat/k-a2276-self-seat:apps/server/src/guest-send.ts` (2df32c0588:262–313). Keep `runTableSubmission` retries. Decide after `quoteTableOrder`, before seating or opening a bill. Share placement through `placeGuestGroups`.
- `git grep sat_down feat/i-a2276-guest-call` led to `till-table-routes.ts`. Extend the room job and answer to work before seating. Use `state/live-gate.ts` and the sender’s non-dismissible local-copy dialog (`widgets/department-transfers.ts:66`). Only reuse its layout. The incoming alert in guest-approval.ts is new and specific to phone orders. Leave transfers alone.
- Use a separate repeating sound and longer vibration until answered, independent of the 15 ms button preference in `press-buzz.ts`. Keep the window visible even if sound is blocked until the first touch. Staff can lower the device volume. If nobody is serving, keep the job for the next eligible waiter and let the guest take it back.

## Current design

- [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes), s1–2, s4–6, d2 (owner, 22 Dec). A2360 (owner, 24 Dec, recorded in K questions at 10:03 and in the queue around 10:04) replaces immediate sending and Sat down → OK.
- `DESIGN.md` Floor jobs list, a1–a7 (owner, 9–12 Dec), f4 (10 Dec). One row per table wins over s5. Build the box first after A2276 PRs 3 and 6a–b (the named branches above). Before 8b enables codes, land both PRs and B’s matching Cloud contract and forwarding. Exercise status and withdrawal through Cloud.
- Before building the till window, get approval from Lane P and the owner for `first-order.png`, `large-order.png` and `guest.png` in Lane K’s `receipts/a2360/drawing-3/`. Show the till’s dialog, buttons and colours over a half-written note at 390 px wide. Include the reason for checking the large order in the second picture. Lane P owns the `DESIGN.md` entry.

**Open question for the owner with the drawings.** Should a locked phone ring? These PRs cover open tills and immediate alerts on unlock or sign-in.

- The waiter would need Waitron installed, an internet connection and permission to show notifications.
- Waitron would need to register the phone for push notifications, send them and display them through `offline-worker.ts`.

## Pieces used

- Till job in `screens/floor-job-list.ts`, focus and staff dish rows in `widgets/{track-dialog,product-name,dish-format,option-snapshot}.ts`. Use `widgets/row-text.ts` for quantities and prices, `kitchenNoteLine` for notes and `billTotalPair` for the total. Totals use `packages/shared/src/money-format.ts`.
- `packages/ui/src/components/wt-*.ts` supplies dialog, form-actions and button for decisions and errors, notice and foot-button-bar for the saved basket, modal, number-stepper and price-input for Table codes.

## PR 1 · Hold the order on the box

Expect **1,100 lines** (525 product and 575 test), excluding generated files. If it grows, first leave out duplicate races through the public routes. Keep all races in `guest-approval.test.ts` and check retries and visit permissions at the public routes.

- [ ] Update §6 and add a dated correction to §12 points 1–2. Agree a waiting orders reply, visit-scoped status and withdrawal with B in Cloud’s `docs/waitron-integration-contract.md` v1. In `customer-menu-public.test.ts` prove retries return the original answer and only the submitting visit can check or withdraw by submission ID.
- [ ] In `guest-approval.ts` use one state table for pending baskets, verified visit details without passes, the guest’s allergy answer, outcomes and original sent totals. Lines can change quantities and lose their group (working-order-line-edits.ts:376, working-order-transfer.ts:715). Return the allergy answer and what each dish contains to the waiter. Register limits as in `collection-settings.ts`. Regenerate core, disclose reset and run migration guards. Report generated lines separately from the estimates.
- [ ] In `guest-send.test.ts` add this order to the table’s previous ten minutes across all phones and bills, including joined tables. Count quoted cents and dishes once at send. Include drinks and each set dish, exclude extras and set headers, count each weighed portion once. **Accept** keeps the rolling total. Test concurrent sends and the ten-minute cutoff. At the defaults, exactly 40 dishes and €400.00 pass the size check. One extra dish or cent makes the order wait.
- [ ] In `guest-approval.test.ts` hold an unseated table’s first **On their own** order. Staff seating or acceptance lets ordinary orders through until Finish. Keep **Once seated** closed while free. Assert no seating, bill change, kitchen work, print job, stock change or charge while waiting, refused or withdrawn. Keep pay-before-send areas disabled until their checkout waits for approval and verified payment before sending.
- [ ] Allow one waiting order per table. Keep another phone’s basket unsent. After **Accept** or **Take back**, check any fresh send against the usual rules. After **Decline**, block new orders from every phone at that table until a waiter seats it or presses **Allow again**. Test both ways to reopen ordering and that time alone never reopens it. Otherwise a copied code could keep interrupting service.
- [ ] Race Accept against Accept, Refuse and withdrawal. Only the first answer counts. In one transaction recheck waiting status, visit, seating, bill, payment and quote, seat if needed and send once. No automatic acceptance or timeout. If the visit ends, table changes party, area closes or quote fails, close as refused with the reason on both screens. A fresh send checks seating again. Drop Sat down in `guest-seat.ts`, retain allergy jobs. Test list, answer and **Allow again** permissions in `till-api.profile-{actions,zones}.test.ts`.

Land-check:
product: 525-525
tests: 575-575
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

Expect **1,100 lines** (635 product and 465 test). If it grows, ask the watcher to move the dashboard limit controls and their tests to a separate change before 8b. Keep both limits active on the box from PR 1.

- [ ] In `till-app.ts` show the oldest waiting order over current work with the repeating sound and vibration on every open, signed-in till where both device and waiter can take that room’s orders. If an order is waiting at unlock or sign-in, show it and buzz immediately. Show the table and room, guest count, reasons, allergy and matching dishes, **This order** total, **Decline** and **Accept**. Let the window grow to the dialog limit. When dishes overflow, show part of the next row on opening at each phone height. Only dishes scroll. Show both reasons when applicable. Use **First online order** and **48 items in this order** or **39 items sent in 10 minutes, 8 more now** (likewise for amounts). Keep the window open until the order leaves the queue. After Decline, offer **Allow online orders** on the table.
- [ ] In `till-app-floor-job-list.test.ts` verify the alert on arrival, unlock and sign-in, no dismissal or second OK, live removal everywhere and reconnect. Ignore presses already underway and those begun within `MOVED_PRESS_GUARD_MS` (800 ms, `packages/ui/src/busy-press.ts`) of opening or replacing the order. Interrupt typing and a payment press in Chromium. Preserve text, focus and payment state.
- [ ] In `guest-table-send.test.ts` and `customer-menu-app.test.ts` reload the waiting order without resending. Use ordinary text for waiting and outline **Take back**. After a decline, give the table card a pale outline and show the shared red warning line below it on both tabs. Keep one divider above **This order**. Show **Sent** only on placement. Keep unsent baskets. Check the guest’s messages below.

  | When | What the guest reads |
  | --- | --- |
  | Waiting | Waiting for a waiter to accept your order |
  | Refused by a waiter | Order declined: phone ordering is closed for this table. |
  | After a successful **Take back** | Order taken back |

- [ ] Extend `table-codes-dialog.ts` with two venue limits. The defaults are 40 dishes or €400.00 over a rolling ten minutes. On 24 Dec, no demo sale (406) crossed either. Of 4,008 completed positive Santet Square orders before tips, four exceeded 40 items and none exceeded €400 (maxima 77 and €325.20). These figures cover whole bills only and say nothing about timing. Counts and method in Lane K receipts/a2360/figures.md. Test positive whole item counts, cents, save and reopen in `table-codes-dialog.unsaved.test.ts` and `routes.test.ts`. Translate screens and guides. Check EN/ES/GL at 390 and 1024 in both themes before lane P’s read.

Land-check:
product: 635-635
tests: 465-465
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

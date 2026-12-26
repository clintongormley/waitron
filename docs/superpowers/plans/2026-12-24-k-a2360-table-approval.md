# A2360 · A waiter checks the first phone order and unusually large orders

## Reuse search

- `git show feat/k-a2276-self-seat:apps/server/src/guest-send.ts` (2df32c0588:262–313). Keep `runTableSubmission` retries. Decide after `quoteTableOrder`, before seating or opening a bill. Share placement through `placeGuestGroups`.
- Extend the room job from `feat/i-a2276-guest-call` in `till-table-routes.ts` before seating. Reuse `state/live-gate.ts`, `till-notice-strip` and the PIN screen’s device notices (`screens/till-device-equipment.ts:163`). Keep order details behind the signed-in room check (`till-table-routes.ts:574–577`).

## Current design

- [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes), s1–2, s4–6, d2 (owner, 22 Dec). A2360 (owner, 24 Dec, recorded in K questions at 10:03 and in the queue around 10:04) replaces immediate sending and Sat down → OK.
- `DESIGN.md` Floor jobs list, a1–a7 (owner, 9–12 Dec), f4 (10 Dec). One row per table wins over s5. Build the box first after A2276 PRs 3 and 6a–b. Before 8b enables codes, land all three PRs and B’s matching Cloud contract and forwarding. Exercise status and withdrawal through Cloud.
- The owner asked for a top bar on one assigned device (24 Dec 13:48, `desk/done/20261224-1338-k-a2360-waiter-accepts.md`). The watcher’s 14:04 and 14:05 decisions supersede P’s read 4 on red warnings and PIN. P owns the cross-room exception in `DESIGN.md`.
- Lane P passed drawing 5 at 14:24. The owner approved the bar and 90 seconds at 14:29 on 24 Dec (“Yes, with the 90 seconds (Recommended)”, desk/done/20261224-1425-k-a2360-alert-bar.md). The watcher cleared the revised split at 14:31.

## Pieces used

- Reuse the till notice strip (DESIGN.md, 12 Oct), its warning icon, count and secondary button in `widgets/notice-strip.ts`. Check the assigned and neighbouring devices together in `device-equipment-api.test.ts`. Only the assigned device gets the table label before sign-in. No dishes or guest details leave the box on that read.

- Till job in `screens/floor-job-list.ts`, focus and staff dish rows in `widgets/{track-dialog,product-name,dish-format,option-snapshot}.ts`. Use `widgets/row-text.ts` for quantities and prices, `kitchenNoteLine` for notes and `billTotalPair` for the total. Totals use `packages/shared/src/money-format.ts`.
- Use `wt-dialog`, form-actions and button for decisions and errors, notice and foot-button-bar for the saved basket.

## PR 1 · Hold the order on the box

The watcher cleared up to 900 product and 950 test lines, excluding generated files (26 Dec, 02:03).

**Review decisions, 26 Dec (watcher 02:03, 02:09 and 02:20).** Accept uses the only open bill if staff have since seated the guests. With several, the guest chooses. A payment or refund in progress leaves the order waiting. Show recorded allergies too. Share waits and declines across joined tables. Leaving a table closes the wait and lifts the block, including at Finish and when leaving a group. Keep a table while an order waits. Transfer the limits, leaving orders and devices behind.

- [ ] Save arrival time, all reasons and prior counts, quoted prices, options and extras for Review. Test simultaneous limits and a first order. Close ended visits before listing jobs or blocking a new send. Test expiry and party closure without an answer.
- [ ] K stores, reads and saves one optional enrolled device per room. Clear it on device deletion and treat a device outside the room’s scope as missing. Check both cases and access rights.

- [ ] Update §6 and add a dated correction to §12 points 1–2. Agree a waiting orders reply, visit-scoped status and withdrawal with B in Cloud’s `docs/waitron-integration-contract.md` v1. In `customer-menu-public.test.ts` prove retries return the original answer and only the submitting visit can check or withdraw by submission ID.
- [ ] In `guest-approval.ts` use one state table for pending baskets, verified visit details without passes, the guest’s allergy answer, outcomes and original sent totals. Lines can change quantities and lose their group (working-order-line-edits.ts:376, working-order-transfer.ts:715). Return the allergy answer and what each dish contains to the waiter. Register limits as in `collection-settings.ts`. Regenerate core, disclose reset and run migration guards. Report generated lines separately from the estimates.
- [ ] In `guest-send.test.ts` add this order to the table’s previous ten minutes across all phones and bills, including joined tables. Count quoted cents and dishes once at send. Include drinks and each set dish, exclude extras and set headers, count each weighed portion once. **Accept** keeps the rolling total. Test concurrent sends and the ten-minute cutoff. At the defaults, exactly 40 dishes and €400.00 pass the size check. One extra dish or cent makes the order wait.
- [ ] In `guest-approval.test.ts` hold an unseated table’s first **On their own** order. Staff seating or acceptance lets ordinary orders through until Finish. Keep **Once seated** closed while free. Assert no seating, bill change, kitchen work, print job, stock change or charge while waiting, refused or withdrawn. Keep pay-before-send areas disabled until their checkout waits for approval and verified payment before sending.
- [ ] Allow one waiting order per table. Keep another phone’s basket unsent. After **Accept** or **Change order**, check any fresh send against the usual rules. After **Decline**, block new orders from every phone at that table until a waiter seats it or presses **Allow online orders**. Test both ways to reopen ordering and that time alone never reopens it. Otherwise a copied code could keep interrupting service.
- [ ] Race Accept against Accept, Refuse and withdrawal. Only the first answer counts. In one transaction recheck waiting status, visit, seating, bill, payment and quote, seat if needed and send once. No automatic acceptance or timeout. If the visit ends, table changes party, area closes or quote fails, close as refused with the reason on both screens. A fresh send checks seating again. Drop Sat down in `guest-seat.ts`, retain allergy jobs. Test list, answer and **Allow online orders** permissions in `till-api.profile-{actions,zones}.test.ts`.

Report generated lines separately.

Land-check:
product: 600-900
tests: 600-980
files:
- docs/superpowers/plans/2026-12-24-k-a2360-table-approval.md
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- apps/server/src/guest-*.ts
- apps/server/src/customer-menu-public*.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/management-api-errors.ts
- apps/server/src/management-api.floor-plan-sets.test.ts
- apps/server/src/management-floor-routes.ts
- apps/server/src/online-payment.test.ts
- apps/server/src/parties.ts
- apps/server/src/device-delete*.ts
- apps/server/src/*zone*.ts
- packages/db/src/schema/*zone*.ts
- apps/server/src/till-api-deps.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-api.*.ts
- apps/server/src/boot.ts
- packages/db/src/schema/parties.ts
- packages/db/src/classification.ts
- packages/db/src/index.ts
- packages/db/drizzle/*
- packages/venue-service/src/operations.ts
- packages/venue-service/src/operations-table-ordering.ts
- packages/venue-service/src/operations-service-zones.ts
- packages/venue-service/src/routes.ts
- packages/venue-service/src/routes.test.ts
- packages/venue-service/src/classification.ts
- packages/venue-service/src/table-approval-settings.ts
- packages/venue-service/src/index.ts
- packages/composition/src/modules.ts
- scripts/migration-baseline-epoch.json
- scripts/transferred-fields.ts
- packages/db/src/configuration-transfer.ts
- packages/venue-service/src/errors.ts
- apps/server/src/configuration-transfer.test.ts
- apps/server/src/floor-delete.ts
- apps/server/src/party-close.ts
- apps/server/src/table-actions.ts
- apps/server/src/table-removal.ts
- apps/server/src/table-removal.test.ts

## PR 2a · Review from the assigned till or the table’s row

With several open bills after seating, explain to the waiter that the order was not sent because the guest has not chosen a bill. With one open bill, Accept uses it directly (watcher 26 Dec 02:20).

The watcher cleared up to 1,100 product lines and 1,000 test lines on 26 Dec at 03:23 for the review corrections. Leave any remaining polish for a separate change.

Lane A designs the A2373 window. K supplies assignment storage and the two limits in PR 1.

Of 406 demo sales none exceeded either limit. Of 4,008 Santet bills four exceeded 40 items and none exceeded €400. These are whole-bill line quantities, without the ten-minute cut or a check for equivalent counting of sets and extras (K’s `receipts/a2360/figures.md`).

The watcher settled Decline and the rolling count at 10:34 on 24 Dec. Even a small follow-up can wait after a large accepted order. An unanswered first order has no automatic timeout.

After 90 seconds alert every open till serving the room, even without an assigned device. Only the assigned till alerts before sign-in. Test both sides of 90 seconds across reconnects.

- [ ] In `notice-strip.ts` show the oldest waiting order across rooms on the assigned device, amber triangle, “Terrace · Table 12 · Order waiting” and **Review**. Keep the box strip and its own count above a separate order line in the same component, so red warnings and Review stay visible together. Further orders under **+N** each have **Review**. Wrap long names. Keep an existing window in front. Check that closing the menu sheet reveals any waiting order. Elsewhere show only the table’s amber job “Order waiting · 2 min” with **Review**. Replace Sat down, with no second strip on the order.
- [ ] In `guest-order-alert.ts` handle blocked sound and unavailable vibration. A search for `AudioContext|new Audio` in till source found no player. The 15 ms press buzz in `press-buzz.ts` serves taps. Test a freshly loaded PIN screen before any touch, then after a press. Assume silence until interaction where playback is blocked. Use device volume to quiet the beep.
- [ ] Test a beep and longer buzz on arrival and every 20 seconds independent of button vibration. Before sign-in show only “Table 12 is waiting” («Mesa 12 está esperando»). Remember Review through name and PIN entry. Recheck permissions before opening. Sign-in alone opens nothing. Pass live updates to the PIN poll, include guest_table_orders in equipment updates and keep 15 seconds as backup. Refresh on wake and reconnect. No push to sleeping phones.
- [ ] Test typing and payment presses in Chromium. Keep red warnings first, then oldest order, then other orders before amber and blue notices under +N. While typing a PIN freeze the bar but keep sound. Check keys at 390 px. Wait for fingers to lift before movement and use holdPressesWhileBusy with FOOT_PRESS_GUARD_MS for 400 ms on moved controls.
- [ ] Only **Review** opens `wt-dialog`. Ignore presses underway or begun in its first 800 ms (`MOVED_PRESS_GUARD_MS`). Before answering, Escape or a press outside closes it. While waiting for the reply, Escape or Close hides Review without cancelling the request. Use the table request deadline (watcher, 26 Dec 04:04). Keep the bar until answered or taken back, then clear that order everywhere. Show the next in the bar without opening it.
- [ ] Keep the table, room, guest count, all reasons, red allergies and matching dishes, **This order** total, **Decline** and **Accept**. Show **First online order** and **48 items in this order** or **39 items sent in 10 minutes, 8 more now** (likewise for money). At full dialog height only dishes scroll, with the next row partly visible. Show the shared button spinner during Accept. Put failures above the buttons while Review is open. If it has closed, show the table name and refusal in the floating red box (watcher, 26 Dec 04:21). After Decline offer **Allow online orders** on the table.
- [ ] Translate screens and guides. Check EN/ES/GL at 390 and 1120 in both themes before P’s read.

Land-check:
product: 500-1170
tests: 400-1100
files:
- packages/ui/src/busy-press.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/till/src/state/staff-notices.ts
- apps/till/src/state/equipment-poll.ts
- apps/till/src/guest-order-alert*.ts
- apps/till/src/guest-order-alert.mp3
- apps/till/src/guest-orders.ts
- apps/till/src/state/counter-error.ts
- apps/till/src/widgets/counter-error-message.ts
- apps/server/src/device-api*.ts
- docs/superpowers/plans/2026-12-24-k-a2360-table-approval.md
- apps/server/src/device-equipment-api.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/guest-approval*.ts
- apps/server/src/till-table-routes.ts
- apps/till/src/till-app*.ts
- apps/till/src/api/*-api.ts
- apps/till/src/api/live-connection.ts
- apps/till/src/i18n/codes.ts
- apps/till/src/state/table-refusals.ts
- apps/till/src/widgets/party-allergy-steps.ts
- apps/till/src/state/floor-jobs.ts
- apps/till/src/screens/floor-job-list.ts
- apps/till/src/screens/till-floor-screen.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/screens/till-device-equipment*.ts
- apps/till/src/screens/till-lock-screen*.ts
- apps/till/src/widgets/notice-strip*.ts
- apps/till/src/widgets/guest-approval*.ts
- apps/till/src/i18n/strings*.ts
- apps/till/src/i18n/strings/order*.ts
- apps/till/src/i18n/t.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/boot.ts
- apps/server/src/table-signals.ts
- packages/shared/src/table-signals.ts
- apps/till/src/screens/table-party-menu.ts
- apps/till/src/screens/till-floor-table-dialogs.ts
- apps/till/src/widgets/floor-table-menu.ts
- apps/till/src/widgets/table-details-sheet.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/state/till-table-bill-navigation.ts
- apps/till/src/widgets/floor-bar-styles.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/state/floor-look.test.ts
- apps/till/src/state/table-precedence.test.ts
- apps/till/src/widgets/floor-key.test.ts
- apps/till/src/state/floor-look.ts
- apps/till/src/state/floor-key.ts
- apps/till/src/widgets/floor-key.ts
- apps/till/src/state/table-precedence.ts
- apps/till/src/state/warning-replies.ts
- apps/till/src/widgets/signal-chips.ts
- apps/till/src/widgets/table-status.ts
- apps/till/src/state/table-signals.ts

## PR 2b · Waiting orders on the guest’s phone

The watcher cleared up to 620 product and 650 test lines on 26 Dec at 06:05. This needs PR 1 and the Cloud contract, independently of A2373.

- [ ] In `guest-table.test.ts` check that a decline closes ordering across joined tables until staff allow orders again (watcher, 26 Dec 02:03). Use the same tables as Send. Keep the existing refusal on Send.
- [ ] In `customer-menu-app.test.ts`, check a language change during a status read, a decline followed by reopening, an answer during payment and a refusal after ordering closes. Keep the same page, payment amount, filter, search and tab when the waiter answers. Keep a decline until the guest next acts. If ordering closed, show both the closure and “Order not sent.” (watcher, 26 Dec 06:05).
- [ ] Keep the menu and bill available while the order waits. Show quantities after the dish as in A2394. **Change order** returns the dishes to the basket (owner, 25 Dec 11:20). Keep the basket across a menu change and let the guest choose a bill when staff have opened several.
- [ ] In `guest-table-send.test.ts` and `customer-menu-app.test.ts` reload the waiting order without resending. Use ordinary text for waiting and outline **Change order**. After a decline, give the table card a pale outline and show the shared red warning line below it on both tabs. Keep one divider above **This order**. Show **Sent** only on placement. Keep unsent baskets. Check the guest’s messages below.

  | When | What the guest reads |
  | --- | --- |
  | Sent | Sent |
  | Code replaced while waiting | Order not sent. With no bill, keep “This visit has ended.” (watcher, 26 Dec 04:33) |
  | Failed recheck | Show the reason returned by the box. Show a closed table only for a staff decline. |
  | Waiting | Waiting for a waiter to accept your order |
  | Refused by a waiter | Order declined: phone ordering is closed for this table. |
  | After a successful **Change order** | Order not sent. |

- [ ] Translate the guest screen. The staff guides go with 2a and the settings guides with A2373 8b. Check EN/ES/GL at 390 and 1120 in both themes before P’s read.

Land-check:
product: 210-620
tests: 180-650
files:
- docs/superpowers/plans/2026-12-24-a-a2373-table-codes-page.md
- docs/superpowers/plans/2026-12-24-k-a2360-table-approval.md
- apps/server/src/guest-send.ts
- apps/server/src/guest-table.ts
- apps/server/src/guest-table.test.ts
- apps/customer-menu/src/guest-*.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/customer-menu-*.ts
- packages/shared/src/i18n/guest-menu*.ts

# A2360 · A waiter checks the first phone order and unusually large orders

## Reuse search

- `git show feat/k-a2276-self-seat:apps/server/src/guest-send.ts` (2df32c0588:262–313). Keep `runTableSubmission` retries. Decide after `quoteTableOrder`, before seating or opening a bill. Share placement through `placeGuestGroups`.
- Extend the room job from `feat/i-a2276-guest-call` in `till-table-routes.ts` before seating. Reuse `state/live-gate.ts`, `till-notice-strip` and the PIN screen’s device notices (`screens/till-device-equipment.ts:163`). Keep order details behind the signed-in room check (`till-table-routes.ts:574–577`).

## Current design

- [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes), s1–2, s4–6, d2 (owner, 22 Dec). A2360 (owner, 24 Dec, recorded in K questions at 10:03 and in the queue around 10:04) replaces immediate sending and Sat down → OK.
- `DESIGN.md` Floor jobs list, a1–a7 (owner, 9–12 Dec), f4 (10 Dec). One row per table wins over s5. Build the box first after A2276 PRs 3 and 6a–b. Before 8b enables codes, land both PRs and B’s matching Cloud contract and forwarding. Exercise status and withdrawal through Cloud.
- The owner asked for a top bar on one assigned device (24 Dec 13:48, `desk/done/20261224-1338-k-a2360-waiter-accepts.md`). The watcher’s 14:04 and 14:05 decisions supersede P’s read 4 on red warnings and PIN. P owns the cross-room exception in `DESIGN.md`.
- Before building PR 2, get P’s review and the owner’s approval. Show the bar above a Counter sale at 1120 px and unsent table dishes at 390 px. Use Dining room and whole quantities. Give P a third view in Spanish at 390 with two orders. Show the owner the first two with `drawing-3/first-order.png` and ask separately about 90 seconds. Keep `large-order.png` and `guest.png`.

## Pieces used

- Reuse the till notice strip (DESIGN.md, 12 Oct), its warning icon, count and secondary button in `widgets/notice-strip.ts`. Check the assigned and neighbouring devices together in `device-equipment-api.test.ts`. Only the assigned device gets the table label before sign-in. No dishes or guest details leave the box on that read.

- Till job in `screens/floor-job-list.ts`, focus and staff dish rows in `widgets/{track-dialog,product-name,dish-format,option-snapshot}.ts`. Use `widgets/row-text.ts` for quantities and prices, `kitchenNoteLine` for notes and `billTotalPair` for the total. Totals use `packages/shared/src/money-format.ts`.
- Use `wt-dialog`, form-actions and button for decisions and errors, notice and foot-button-bar for the saved basket.

## PR 1 · Hold the order on the box

Expect **1,100 lines** (525 product and 575 test), excluding generated files. If it grows, first leave out duplicate races through the public routes. Keep all races in `guest-approval.test.ts` and check retries and visit permissions at the public routes.

- [ ] Update §6 and add a dated correction to §12 points 1–2. Agree a waiting orders reply, visit-scoped status and withdrawal with B in Cloud’s `docs/waitron-integration-contract.md` v1. In `customer-menu-public.test.ts` prove retries return the original answer and only the submitting visit can check or withdraw by submission ID.
- [ ] In `guest-approval.ts` use one state table for pending baskets, verified visit details without passes, the guest’s allergy answer, outcomes and original sent totals. Lines can change quantities and lose their group (working-order-line-edits.ts:376, working-order-transfer.ts:715). Return the allergy answer and what each dish contains to the waiter. Register limits as in `collection-settings.ts`. Regenerate core, disclose reset and run migration guards. Report generated lines separately from the estimates.
- [ ] In `guest-send.test.ts` add this order to the table’s previous ten minutes across all phones and bills, including joined tables. Count quoted cents and dishes once at send. Include drinks and each set dish, exclude extras and set headers, count each weighed portion once. **Accept** keeps the rolling total. Test concurrent sends and the ten-minute cutoff. At the defaults, exactly 40 dishes and €400.00 pass the size check. One extra dish or cent makes the order wait.
- [ ] In `guest-approval.test.ts` hold an unseated table’s first **On their own** order. Staff seating or acceptance lets ordinary orders through until Finish. Keep **Once seated** closed while free. Assert no seating, bill change, kitchen work, print job, stock change or charge while waiting, refused or withdrawn. Keep pay-before-send areas disabled until their checkout waits for approval and verified payment before sending.
- [ ] Allow one waiting order per table. Keep another phone’s basket unsent. After **Accept** or **Take back**, check any fresh send against the usual rules. After **Decline**, block new orders from every phone at that table until a waiter seats it or presses **Allow online orders**. Test both ways to reopen ordering and that time alone never reopens it. Otherwise a copied code could keep interrupting service.
- [ ] Race Accept against Accept, Refuse and withdrawal. Only the first answer counts. In one transaction recheck waiting status, visit, seating, bill, payment and quote, seat if needed and send once. No automatic acceptance or timeout. If the visit ends, table changes party, area closes or quote fails, close as refused with the reason on both screens. A fresh send checks seating again. Drop Sat down in `guest-seat.ts`, retain allergy jobs. Test list, answer and **Allow online orders** permissions in `till-api.profile-{actions,zones}.test.ts`.

At `500d9f3ef3` against `ec0acfbf40`, `git diff --numstat` gives **488 of 525 product** and **484 of 575 test** lines added, plus 106 generated lines (Drizzle and baseline epoch). At `18644070c6` the two documents add 135 lines and remove four.

Land-check:
product: 525-525
tests: 575-575
files:
- docs/superpowers/plans/2026-12-24-k-a2360-table-approval.md
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- apps/server/src/guest-*.ts
- apps/server/src/customer-menu-public*.ts
- apps/server/src/online-payment.test.ts
- apps/server/src/parties.ts
- apps/server/src/till-api-deps.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-api.*.ts
- apps/server/src/boot.ts
- packages/db/src/schema/parties.ts
- packages/db/src/classification.ts
- packages/db/src/index.ts
- packages/db/drizzle/*
- packages/venue-service/src/classification.ts
- packages/venue-service/src/table-approval-settings.ts
- packages/venue-service/src/index.ts
- packages/composition/src/modules.ts
- scripts/migration-baseline-epoch.json

## PR 2 · Review from the assigned till or the table’s row

Estimate **1,250 lines** (700 product and 550 test) for the alerts, PIN, order window and guest pages.

**For lane A · A2373.** A owns the Table QR codes window, device choice per room and both venue limits. PR 1’s `table-approval-settings.ts` accepts only positive whole `dishes` and `cents` (40 and 40000 by default). PR 2 depends on A2373 supplying the enrolled device ID per room. A counter or a waiter’s phone set up as a till can serve.

Of 406 demo sales none exceeded either limit. Of 4,008 Santet bills four exceeded 40 items and none exceeded €400. These are whole-bill line quantities, without the ten-minute cut or a check for equivalent counting of sets and extras (K’s `receipts/a2360/figures.md`).

The watcher settled Decline and the rolling count at 10:34 on 24 Dec. Even a small follow-up can wait after a large accepted order. An unanswered first order has no automatic timeout.

**Pending owner decision.** If the order still waits 90 seconds after the box receives it, also alert every signed-in till serving that room, including when the assignment is missing. Only the assigned till alerts before sign-in. Without fallback, an unavailable or missing device leaves just the table rows. This covers an assigned device that is off, asleep, signed out or busy. If agreed, check both sides of 90 seconds across reconnects. Never time out the order.

- [ ] In `notice-strip.ts` show the oldest waiting order across rooms on the assigned device, amber triangle, “Terrace · Table 12 · Order waiting” and **Review**. Keep the box strip and its own count above a separate order line in the same component, so red warnings and Review stay visible together. Further orders under **+N** each have **Review**. Wrap long names. Keep an existing window in front. Check that closing the menu sheet reveals any waiting order. Elsewhere show only the table’s amber job “Order waiting · 2 min” with **Review**. Replace Sat down, with no second strip on the order.
- [ ] In `guest-order-alert.ts` handle blocked sound and unavailable vibration. A search for `AudioContext|new Audio` in till source found no player. The 15 ms press buzz in `press-buzz.ts` serves taps. Test a freshly loaded PIN screen before any touch, then after a press. Assume silence until interaction where playback is blocked. Use device volume to quiet the beep.
- [ ] In `till-app.notices.test.ts` check a short beep and longer buzz on arrival and every 20 seconds while waiting, independent of button vibration. Keep the bar if either is unavailable. On the assigned PIN screen send only “Table 12 is waiting”, keep the alerts and require PIN on **Review**. Check permissions before loading details. Refresh on wake and reconnect. Use the existing 15-second PIN poll (equipment-poll.ts:7), so alerts can arrive late. No push to a sleeping phone.
- [ ] In `till-app-floor-job-list.test.ts` check typing and a payment press in Chromium. Defer movement caused by the order line alone until all fingers lift, then ignore presses on moved controls for 400 ms. Preserve text, focus and payment state.
- [ ] Only **Review** opens `wt-dialog`. Ignore presses underway or begun in its first 800 ms (`MOVED_PRESS_GUARD_MS`). Escape or a press outside closes it without answering. Keep the bar until answered or taken back, then clear that order everywhere. Show the next in the bar without opening it.
- [ ] Keep the table, room, guest count, all reasons, red allergies and matching dishes, **This order** total, **Decline** and **Accept**. Show **First online order** and **48 items in this order** or **39 items sent in 10 minutes, 8 more now** (likewise for money). At full dialog height only dishes scroll, with the next row partly visible. Put failures above the buttons. After Decline offer **Allow online orders** on the table.
- [ ] In `guest-table-send.test.ts` and `customer-menu-app.test.ts` reload the waiting order without resending. Use ordinary text for waiting and outline **Take back**. After a decline, give the table card a pale outline and show the shared red warning line below it on both tabs. Keep one divider above **This order**. Show **Sent** only on placement. Keep unsent baskets. Check the guest’s messages below.

  | When | What the guest reads |
  | --- | --- |
  | Sent | Sent |
  | Failed recheck | Show the reason returned by the box. Show a closed table only for a staff decline. |
  | Waiting | Waiting for a waiter to accept your order |
  | Refused by a waiter | Order declined: phone ordering is closed for this table. |
  | After a successful **Take back** | Order taken back |

- [ ] Translate screens and guides. Check EN/ES/GL at 390 and 1120 in both themes before P’s read.

Land-check:
product: 700-700
tests: 550-550
files:
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/till/src/state/staff-notices.ts
- apps/till/src/guest-order-alert*.ts
- apps/server/src/device-api*.ts
- apps/server/src/device-equipment-api.test.ts
- apps/server/src/guest-approval*.ts
- apps/server/src/till-table-routes.ts
- apps/till/src/till-app*.ts
- apps/till/src/api/*-api.ts
- apps/till/src/api/live-connection.ts
- apps/till/src/state/floor-jobs.ts
- apps/till/src/screens/floor-job-list.ts
- apps/till/src/screens/till-device-equipment*.ts
- apps/till/src/screens/till-lock-screen*.ts
- apps/till/src/widgets/notice-strip*.ts
- apps/till/src/widgets/guest-approval*.ts
- apps/till/src/i18n/strings*.ts
- apps/customer-menu/src/guest-*.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/customer-menu-*.ts
- packages/shared/src/i18n/guest-menu*.ts
- apps/server/src/guide/*/table-service.md

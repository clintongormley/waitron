# A2419 · Refund a card deposit in cash on the till

## Reuse search

- `rg -n 'cashInstead|cashNow|no_drawer' apps/till/src apps/server/src` found two routes. Extend the till choices only. Keep the receipt’s €49.50 first, then offer Cash for the €22 deposit. `apps/server/src/give-back-advances.test.ts` checks that the deposit waits and combined Cash stops at the receipt. Lane L ran both deposit routes (`~/waitron-campaign-l/receipts/a2396/redesign-evidence.md:129`).
- Checked `apps/dashboard/src/widgets/order-money.ts` and `docs/developers/shared-pieces.md`. The Dashboard splits bill payments. Reuse the receipt window’s preview and saved requests instead.

## Current design

- `DESIGN.md:3263` Refunds, `4-refund` and `2026-12-08-one-refund-window-design.md` §4, owner approved 8 Dec 2026. A2256 revision 2 `cash`, `card`, `only` supersede the method picker. Owner chose Cash first and card limits on 22 Dec. The watcher specified greyed Cash without a drawer on 23 Dec.

## Pieces used

- `give-back-form.ts` panel, heading and actions, `give-back-result.ts` footer, `supervisor-override-dialog.ts` PIN. Keep `packages/ui/src/bill-money/way-lines.ts` choices and limits, `packages/shared/src/money-format.ts` money and `refund-payout.ts` wording.

## Till only · `~/waitron-campaign-f/queue.md` A2419

- [ ] **Red first.** In `give-back-dialog.test.ts`, “Cash uses the remaining deposit card” checks preview and send after €49.50 is exhausted. In `give-back-under-way.test.ts`, “Cash finishes the €71.50 refund” checks Cash selected alongside Card. Assert the request pays €22, only €5.50 for a €55 correction, and only €16.50 after €5.50 already went to Card (€49.50 + €5.50 + €16.50 = €71.50). Explicitly choose Card in the existing €5.50 test and retain its deposit address and amount checks.
- [ ] **Red in both files.** “Explains limited Cash without disabling it” requests €40 paid €15 cash and €25 card. Expect Cash enabled for €15, Card for €25 and “This device has no cash drawer assigned.” once beneath Cash. Check absence with a drawer.
- [ ] **Green.** In `give-back-draft.ts`, extend `offeredWays` and `refundRequest` for dishes and amounts. With no Cash destination or plain cash deposit, use the first eligible deposit card (`cashInstead.available`) as `way` with `cashInstead: true` for preview and send (`give-back.ts:738`). In `give-back-under-way.ts` and `give-back-cash-now.ts`, send one eligible deposit’s `tenderId` **without** `cashInstead` through `#giveCash` (`invoice-correction-cash.ts:77–100`). Cap by both `left` and `appliedRemaining`. Respect payment order, take-cash, pending, returned, drawer, PIN and retry checks.
- [ ] Carry the card’s `cashInstead.reason` through to `give-back-form.ts`. For limited usable Cash use `wayLines`’s `afterCash` with `cashPayoutRefusal` for `drawer.no_printer` (resumed flag `cashInsteadBlocked`). A row’s `reason` disables it. Keep that for unavailable Cash.
- [ ] Run `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 give-back-dialog.test.ts give-back-under-way.test.ts` before edits to product code and after. Expect missing Cash and missing explanation, then both suites green. Headless only, one run at a time, no Docker. Check phone wrapping in both themes including Galician. Rebase if C (A2395) or L (A2396) lands first. Leave booking and SumUp work to them. Stop and ask before any box or receipt change. Get lane P’s pass before requesting landing.

Land-check:
product: 30-60
tests: 70-150
files:
- docs/superpowers/plans/2026-12-26-f-a2419-deposit-cash.md
- apps/till/src/widgets/give-back-draft.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/give-back-cash-now.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-under-way.test.ts

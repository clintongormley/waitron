# A2419 · Refund a card deposit in cash on the till

## Reuse search

- `rg -n 'cashInstead|cashNow|no_drawer' apps/till/src apps/server/src` found two routes. Extend the till choices only. Keep the receipt’s €49.50 first, then offer Cash for the €22 deposit. `apps/server/src/give-back-advances.test.ts` checks that the deposit waits and combined Cash stops at the receipt. Lane L ran both deposit routes (`~/waitron-campaign-l/receipts/a2396/redesign-evidence.md:129`).
- Checked `apps/dashboard/src/widgets/order-money.ts` and `docs/developers/shared-pieces.md`. The Dashboard splits bill payments. Reuse the receipt window’s preview and saved requests instead.

## Current design

- `DESIGN.md:3263` Refunds, `4-refund` and `2026-12-08-one-refund-window-design.md` §4, owner approved 8 Dec 2026. A2256 revision 2 `cash`, `card`, `only` supersede the method picker. Follow the Cash-first rule in DESIGN.md:3272–3301. The watcher specified greyed Cash without a drawer on 23 Dec.

## Pieces used

- `give-back-form.ts` panel, heading and actions, `give-back-result.ts` footer, `supervisor-override-dialog.ts` PIN. Keep `packages/ui/src/bill-money/way-lines.ts` choices and limits, `packages/shared/src/money-format.ts` money and `refund-payout.ts` wording.

## Till only · `~/waitron-campaign-f/queue.md` A2419

- [ ] In `apps/server/src/give-back-advances.test.ts`, reuse the table fixture to verify both requests below against the box after €49.50 goes back. Check the resumed €22 payout and separate new refund on the deposit. Stop on refusal. The first Cash press stays at €49.50 because combined cash covers only this receipt (`invoice-correction-cash.ts:83–90`).
- [ ] **Red first.** In `give-back-dialog.test.ts`, “Cash uses the remaining deposit card” checks preview and send after €49.50 is exhausted. In `give-back-under-way.test.ts`, “Cash finishes the €71.50 refund” checks the first €49.50 cash press leaves €22 under way with Cash selected alongside Card. Assert the request pays €22, only €5.50 for a €55 correction, and only €16.50 after €5.50 already went to Card (€49.50 + €5.50 + €16.50 = €71.50). Explicitly choose Card in the existing €5.50 test and retain its deposit address and amount checks.
- [ ] **Red in both files.** “Explains limited Cash without disabling it” requests €40 paid €15 cash and €25 card. Expect Cash enabled for €15, Card for €25 and “This device has no cash drawer assigned.” once beneath Cash. Check absence with a drawer. For a deposit alone without a drawer check grey Cash, the sentence and usable Card. Exclude a pending deposit from Cash.
- [ ] **Green.** In `give-back-draft.ts`, extend `offeredWays` and `refundRequest` for dishes and amounts. Keep the choice id `cash`. Share the deposit lookup between those functions. With no Cash destination or plain cash deposit, only the request uses the first eligible deposit card (`cashInstead.available`) as `way` with `cashInstead: true` for preview and send (`give-back.ts:738`). Have `give-back-cash-now.ts` identify the next eligible deposit for `give-back-under-way.ts`. Send its `tenderId` **without** `cashInstead` through `#giveCash` (`invoice-correction-cash.ts:77–100`). Cap by both `left` and `appliedRemaining`. Treat a tender ID as cash for card money for the PIN prompt even on saved retries. Respect payment order, capability, pending, returned and drawer checks.
- [ ] Keep the card’s `cashInstead.reason` in `offeredWays` for `give-back-form.ts`. When a remaining card is blocked by the drawer, regardless of the amount typed, explain usable Cash with the existing `data-way-reason` style and `wayLines`’s `afterCash` with `cashPayoutRefusal` for `drawer.no_printer` (resumed flag `cashInsteadBlocked`). A row’s `reason` disables it. Keep that for unavailable Cash.
- [ ] Run `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 give-back-dialog.test.ts give-back-under-way.test.ts` before edits to product code and after. Expect missing Cash and missing explanation, then both suites green. Headless only, one run at a time, no Docker. Check phone and desktop in both themes in English, Spanish and Galician. Rebase if C (A2395) or L (A2396) lands first. Leave booking and SumUp work to them. Stop and ask before any box or receipt change. Get lane P’s pass before requesting landing.

Land-check:
product: 30-60
tests: 70-150
files:
- apps/server/src/give-back-advances.test.ts
- docs/superpowers/plans/2026-12-26-f-a2419-deposit-cash.md
- apps/till/src/widgets/give-back-draft.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/give-back-cash-now.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-under-way.test.ts

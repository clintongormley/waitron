# A2361 · Keep the Special discount when cancelling several dishes on a printed, unpaid bill

## Reuse search

On `c8ca92fde9`, searched `apps/server/src` for `mixedMenus|Reopen then Cancel|removePortions|regroupSetMenus` and `cancellationShares|menuRegroup|pricedByFinishPreview|holdReceiptDiscountsAgain`, and `apps/till/src` for `cancelItems|cancelItem\(`.

- Extend `regroupTogether` in `working-order-removal.ts:508`. Reuse `cancellationShares`, its per-dish adjustment amounts and the existing final regroup.
- Keep Reopen’s `holdReceiptDiscountsAgain` and `set-menu-regroup.ts` unchanged. Reuse `reopenedDaily`, `mixedMenus` and `cancelItemsRequest` from the paid case in `finish-party-discounts.test.ts:1239`.
- Keep the till’s two existing routes (`screens/item-cancellation.ts:455–456`). Only the table sends several dishes together.

## What went wrong

The headless Chromium check of the till’s Cancel sheet and client against the server’s test venue on 29 December found €22 outstanding on the printed €14 bill, alone and beside an untouched €2 bill. The paid table stayed open at €7, with €7 overpaid. Receipts in `~/waitron-campaign-f/receipts/a2361/dec29-c8ca92.log` and `dec29-reverse.log`.

**Table.** `cancel-items.ts` processes the selection in bill order. `paidMenuRows` requires `statusBefore === "settled"`, excluding printed unpaid bills (`placed`). Removing Soup therefore regroups immediately. The remaining Soup joins Sirloin in the Daily, leaving Sea bass alone. Deleting the Special row clears its discount’s target (`packages/db/src/schema/adjustments/bill-discounts.ts:86–89`). Removing Sirloin forms a fresh €20 Special. One action should leave the original Special at €20 less €15, plus €2 Water, **€7 outstanding**, whichever dish was ticked first.

**Counter.** Two presses save two edits. Soup first leaves €7 Daily, €19 Sea bass and €2 Water, then €22. Sirloin first leaves €13, then €7. The first sequence genuinely breaks the Special. Its discount stays on the bill and takes nothing off, as `guide/en/table-service.md` §Set menus says. Leave both sequences alone.

**Current design** — No new drawing or words. Keep the existing Cancel answers (owner 27 Dec, `DESIGN.md:1932`) and open bill rule (`DESIGN.md:1785`).

**Pieces used** — Keep `apps/till/src/widgets/cancel-sheet.ts`, `screens/item-cancellation.ts` and the existing balance read. No layout or format changes.

## Scope and checks first

- [ ] **“Reopen then Cancel keeps the Special on a printed unpaid bill”** in `apps/server/src/finish-party-discounts.test.ts`. Use `reopenedDaily` with `null` payment and `mixedMenus`. Select Daily Soup and Sirloin in both orders. Watch `readBillBalance` return €22 instead of €7. Assert the original Special retains its €15 discount, the Daily discount has no target, the bill stays open and no correction is filed. Retain the paid case and check its €7 overpayment.
- [ ] In `apps/server/src/working-order-removal.ts`, read the previous status alongside menu membership for the active reopening. In `cancellationShares` only, let `regroupTogether` include both `placed` and `settled` when several selected lines include a menu dish. Keep Finish preview (`finish-party-pricing.ts:63`) and `preservesPaidMenus` restricted to `settled`. Preserve ordinary open bills, single removals, adjustment records and final advance checks.
- [ ] From `apps/server`, run `pnpm exec vitest run src/finish-party-discounts.test.ts src/cancel-items-set-menus.test.ts src/reopened-set-menu-cancel.test.ts --maxWorkers=2`. Repeat the headless till check in both orders, with one and two bills. Check the untouched bill remains €2 throughout. Remove A2361 from `docs/backlog.md` once verified.

No new discount, automatic closing, Counter batching, grouping algorithm, screen or guide changes. Keep `DESIGN.md:1785,1932` intact. One fiscal PR, owner lands.

```
Land-check:
product: 5-15
tests: 25-65
files:
- apps/server/src/working-order-removal.ts
- apps/server/src/finish-party-discounts.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-29-f-a2361-printed-unpaid.md
```

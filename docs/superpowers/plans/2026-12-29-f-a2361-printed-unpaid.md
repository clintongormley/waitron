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

The [26 December plan](2026-12-26-f-a2361-finish-table.md) excluded printed unpaid bills. This check revisits that limit. The owner asked for simple rules (26 Dec 22:33). The [discount spec §6.6](../specs/2026-11-27-discounts-as-bill-lines-design.md) says selected dishes “come off together” at Finish (watcher, 25 Dec). Applying that to one Cancel avoids losing a discount during an intermediate edit nobody made. The watcher cleared this for printed and never-printed tables on 29 December at 14:42, updated at 15:08. The owner makes the landing decision.

- [ ] In `apps/server/src/finish-party-discounts.test.ts`, “Reopen then Cancel keeps the Special on a printed unpaid bill”. Use `reopenedDaily` with null payment and `mixedMenus`. Try each Soup with Sirloin, one request reversed. Watch €22 fail against €7. Check the original Special retains €15 off, Daily loses its target, the bill stays open and nothing files. For Daily Soup check the existing €1 Soup and €18 Sirloin cancellation records. Remove the lapsed €12 discount, print the correction and verify one restatement from €14 to €7. Retain the paid case.
- [ ] In `apps/server/src/working-order-removal.ts`, keep the paid check in `regroupTogether`. Otherwise regroup once if the bill holds a set-menu discount. Finish selects settled bills (`finish-party-service.ts:433`). Keep single removals and final advance checks.
- [ ] From `apps/server`, run `pnpm exec vitest run src/finish-party-discounts.test.ts src/cancel-items-set-menus.test.ts src/reopened-set-menu-cancel.test.ts --maxWorkers=2`. Repeat the browser cases and verify the second €2 bill stays unchanged.

**29 December, 14:49.** Use `testing/daily-bill.ts` to leave a bill unprinted and check €14 to €7. In `cancel-items-set-menus.test.ts`, check the three started Soups with a discounted Daily (€6 for one and €6 for the pair). Preserve the existing separate records without a discount. Check a single removal and an undiscounted pair against main.

**29 December, 15:08.** The watcher cleared checking the whole bill with `readPendingDiscounts`. A dish in an undiscounted Daily can break the neighbouring Special during the first removal. With only the Special discounted, check that cancelling either Soup with Sirloin takes €26 to €7, printed or never printed.

No new discount, automatic closing, Counter batching, grouping algorithm, screen or guide changes. Keep `DESIGN.md:1785,1932` intact. One fiscal PR, owner lands.

```
Land-check:
product: 5-20
tests: 45-130
files:
- docs/superpowers/plans/2026-12-26-f-a2361-finish-table.md
- docs/superpowers/specs/2026-11-27-discounts-as-bill-lines-design.md
- apps/server/src/working-order-removal.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/cancel-items-set-menus.test.ts
- apps/server/src/testing/daily-bill.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-29-f-a2361-printed-unpaid.md
```

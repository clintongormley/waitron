# A2593 · Where to collect an order

## Reuse search

Searched #7738 at `3ac0992c9a` for `collectFrom`, `collectionDepartments`, `readOrderHeaders`, `kitchenCard`, `queueCollectionNumber` and `orderSummary`.

- **29** · Share the rule in `collection-view.ts` lines 137–156. Show the name if `collectionDepartments` in `packages/venue-service/src/collection-management.ts` lists another collection department. A paid Deli order still needs its name if Deli stops taking orders while the restaurant continues. A restaurant order then needs no name.
- **28** · `customer-menu-public.ts` → `customer-menu-public-view.ts` → `collectionOrderView` already supplies the department and priced dishes while payment waits. `main.ts` draws saved dish names from `guest-basket.ts` through `collection-checkout.ts`. Keep those for unanswered sends.

## Current design

Owner approvals in `DESIGN.md` Current drawings and Patterns, December 2026

- Kitchen boards k1, k3 and k6, A2008 §§3.4 and 3.9, 11 December. A2515 first line, **The kitchen ticket (paper)**, 27 December.
- Online ordering §5 bag c3/4 and §§4, 5, 7 and 12 payment b1/1, c1/4 and c2/3, 22 December and as built 24 December. A2523 round 7 picture 19, **Online collection**, 27 December, supersedes the single-counter assumption.

## Pieces used

- `apps/till/src/widgets/` · `station-queue.ts` and `pass-board.ts` give `kitchen-card.ts` the place beside Counter. `apps/server/src/kitchen-ticket.ts` prints it before the order. `order-number-slip.ts` wraps centred names.
- `apps/customer-menu/src/` · Reuse “Collect from” and `collection-details` in `collection-received.ts`, `orderDishes` in `guest-table.ts`, `dishText` in `customer-menu-dish.ts` and `packages/shared/src/money-format.ts`.
- Keep the time and total in `main.ts`, the fields, refusal and buttons from `packages/ui-core/src/components/` (`wt-input.ts`, `wt-form-actions.ts`, `wt-button.ts`) and `packages/ui/src/components/wt-foot-button-bar.ts`.

## Tests first

Run files singly in their app with `pnpm exec vitest run --maxWorkers=2 src/<file>`. Watch each test fail on the missing facts, then fix and rerun.

- [ ] **Two counters share one kitchen** in `collection-view.test.ts`. Call `settings` before `addDeli` from `testing/collection-lunch.ts`, pass each department ID to `order`, pay and release. Match Station, Pass, ticket and correction by number. Keep “Deli” after rename or switch-off before release, distinct from “Deli counter”. Check unchanged single-counter and walk-in headings. Extend the bag release case in `bill-payments-loop.test.ts` through reprint and check long names on both widths in `order-number-slip.test.ts`.
- [ ] In new `collection-counter-names.ts`, read scheduled orders together by ID. Prefer the first matching line’s saved department name, then its current name. Apply the guest rule above to Station’s `label`, Pass’s board `billName`, ticket `tableLabel` and an optional bag department under To collect. Keep stored bill names and plain number slips intact.
- [ ] **A declined card keeps the order** in `customer-menu-app.test.ts`. Give `waitingOrder` dishes and a total. Check Collect from Deli, × 1 and × 2 with distinct prices, choices and one total on retry, payment already in progress and a linked return without saved checkout. Keep each case’s controls. Omit the place with one counter.
- [ ] Move `orderSummary` into `collection-received.ts` to keep `main.ts` within 1,000 lines. For a decline with a waiting order, use its total and only `orderDishes` inside `collection-details`. Keep the separate amount-change summary unchanged so it never pairs a revised balance with earlier prices. Leave payment-only links without an order alone.

Update both guides in five languages. Leave payment handling and fiscal code alone. Rebase only A2593 after #7738 lands. Flag the bag line in the PR’s `Design rule change` for lane P. Lane P checks fresh pictures for 28, 29a and 29b before the landing request.

<details><summary>One PR · Added lines and files</summary>

Land-check:
product: 65-150
tests: 100-260
files:
- apps/server/src/collection-counter-names.ts
- apps/server/src/collection-view.ts
- apps/server/src/working-order-station-queue.ts
- apps/server/src/working-order-pass.ts
- apps/server/src/kitchen-ticket-items.ts
- apps/server/src/collection-release.ts
- apps/server/src/order-number-slip.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/collection-received.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/order-number-slip.test.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/server/src/guide/*/kitchen-service.md
- apps/server/src/guide/*/printers.md
- docs/superpowers/plans/2026-12-29-g-a2593-collection-counter.md

</details>

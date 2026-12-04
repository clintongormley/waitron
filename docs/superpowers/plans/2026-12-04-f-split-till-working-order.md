# Move the till’s order-line helpers and course placement

PR 14 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives developers one file for
basket line definitions and helpers and puts draft course movement beside the existing layout
helpers. `WorkingOrderStore` continues to own the basket, its edit locks, and notifications. Staff
keep the same line edits, reloads and course moves. The owner’s 24 November request is quoted in
`docs/backlog.md`, and Lane F’s queue records the owner’s 1 December “go”.

At `1fe51d2184`, `apps/till/src/state/working-order.ts` is 1,234 lines with a 1,234-line cap. The
line definitions and helpers account for about 225 lines, and course placement adds about 35.
Expect about +300/−265 production lines, a store of roughly 990 lines, and no test or support edits.
Allow up to one hour to open the PR. These two moves retire one cap. Draft syncing is a separate cut.

Claude reviewed the plan. The watcher cleared the revised plan on 4 December 2026 at 08:10
for a one-hour build under the owner’s 1 December go-ahead for the till split.

- [ ] Move `SelectedExtra`, `NotOfferedExtra`, `LineSelection`, `OrderLine` and the functions from
  `newLine` through `replaceLineSelection` to `apps/till/src/state/working-order-lines.ts`.
  Move the bodies as written. Export `newLine`, `copyLine`, `mergeTarget`, `reloadedLine`,
  `withVariantOf` and `replaceLineSelection` for the store and re-export the four original types
  and `extrasKeptForWithdrawnChoice` on `working-order.ts`. Keep the old consumer imports working.
  Carry the reason for the deep `@waitron/menu` import beside that import in the new module.
- [ ] In `apps/till/src/state/draft-layout.ts`, add `moveDraftCourse(lines: readonly OrderLine[],
  layout: readonly LayoutGroup[], key: string, next: number): number | undefined`. Replace
  `this.#lines` with `lines` in the two `gapAnchor` calls, the existing place lookup and the
  place assignment. Keep the edit refusal and the one `#changedLines()` call on success in `moveSlot`.
  Document that the helper updates the given line objects’ places. Preserve `undefined` for
  invalid moves. Compare the original anchors and release flags line by line. In the PR record the
  text comparison for the held-anchor crossing and the `join` and `invalidTarget` refusals.
- [ ] Check type-only imports on return paths into the store. Run `pnpm exec vitest run
  src/state/working-order.test.ts
  src/state/working-order.line-details.test.ts src/state/draft-layout.test.ts
  src/state/draft-lines.test.ts src/widgets/modifier-picker.test.ts
  src/widgets/basket.line-details.test.ts src/screens/till-table-order-screen.new-order.test.ts
  src/screens/till-table-order-screen.drag.a11y.test.ts --reporter=default` from `apps/till` before
  and after. The store suites cover line identity, omitted picks, withdrawn extras, course slots
  and change notifications. The basket exercises the runtime re-export. The screen suites cover
  crossing Fire now without a held anchor, keyboard course moves and grip focus.
- [ ] Run `pnpm --filter @waitron/till typecheck` and changed-file Prettier. Remove the store’s entry
  in `scripts/product-file-size-limits.json` and confirm the staged tree passes `pnpm exec vitest run
  scripts/product-file-size.test.ts --reporter=default`. If the formatted store still exceeds
  1,000 lines, report the count to the watcher before opening the PR. Link the extraction plan from
  `docs/backlog.md`. Take the move through `finish-branch` and land when the current head is green.

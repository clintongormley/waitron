# Move the till’s order-line helpers and course placement

PR 14 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives developers one file for
basket line definitions and helpers and puts draft course movement beside the existing layout
helpers. `WorkingOrderStore` continues to own the basket, its edit locks, and notifications. Staff
keep the same line edits, reloads and course moves. The owner’s 24 November request is quoted in
`docs/backlog.md`, and Lane F’s queue records the owner’s 1 December “go”.

At `1fe51d2184`, `apps/till/src/state/working-order.ts` is 1,234 lines with a 1,234-line cap. The
line definitions and helpers account for about 225 lines, and course placement adds about 35.
Expect about +285/−265 production lines and zero test or support edits. Allow up to one hour to
open the PR. This cut retires a cap with two neighboring moves and a small set of existing tests.

- [ ] Move `SelectedExtra`, `NotOfferedExtra`, `LineSelection`, `OrderLine` and the functions from
  `newLine` through `replaceLineSelection` to `apps/till/src/state/working-order-lines.ts`.
  Move the bodies as written. Export `newLine`, `copyLine`, `mergeTarget`, `reloadedLine`,
  `withVariantOf` and `replaceLineSelection` for the store and re-export the four original types
  and `extrasKeptForWithdrawnChoice` on `working-order.ts`. Keep the old consumer imports working.
- [ ] In `apps/till/src/state/draft-layout.ts`, add `moveDraftCourse(lines: readonly OrderLine[],
  layout: readonly LayoutGroup[], key: string, next: number): number | undefined` from the placement
  body of `moveSlot`. Keep the edit refusal and the one `#changedLines()` call on success in the
  store. Keep `undefined` for invalid moves and keep the original mutations of the existing line
  objects, including the anchors and release flags when crossing Fire now.
- [ ] Compare the moved bodies with the base and check type-only imports on the return paths into
  the store. Run `pnpm exec vitest run src/state/working-order.test.ts
  src/state/working-order.line-details.test.ts src/state/draft-layout.test.ts
  src/state/draft-lines.test.ts src/widgets/modifier-picker.test.ts
  src/screens/till-table-order-screen.drag.a11y.test.ts --reporter=default` from `apps/till` before
  and after. The store suites own same-line identity, omitted picks, withdrawn extras and course
  placement. The screen test owns the keyboard course move and grip focus.
- [ ] Run `pnpm --filter @waitron/till typecheck` and changed-file Prettier. Remove the store’s entry
  in `scripts/product-file-size-limits.json` and confirm the staged tree passes `pnpm exec vitest run
  scripts/product-file-size.test.ts --reporter=default`. If the formatted store still exceeds
  1,000 lines, report the count to the watcher before opening the PR. Link the extraction plan from
  `docs/backlog.md`. Take the move through `finish-branch` and land when the current head is green.

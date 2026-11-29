# First-order course placement (A1650 1b)

On a table's first order, Mains on its own goes straight to the kitchen. With Drinks or Starters,
Mains set to Hold waits even though the earlier course goes straight away. Course rank decides
regardless of tap order. Dishes with no known course and courses set to Fire now go straight away.
The waiter can still move dishes between groups or choose Fire now.

The [design](../specs/2026-11-28-a1650-table-warnings-design.md), decision 15 and §6, defines this
slice. On 28 November at 21:32 the watcher clarified that the earlier course can fire immediately.
At 22:03 the watcher relayed the owner's decision to count Drinks and let the waiter choose Fire now.
The later-order rules and explicit send actions carry on as before. Warnings and service steps have
separate slices. Reuse the saved group slots and the existing Send action, with the current API and schema.

- [ ] Run failing tests first. \`draft-place.test.ts\` owns the rank and placement rule, including
  Mains alone, Drinks and Mains in either order, Mains and Desserts, unknown and equal ranks. Keep
  ranked-slot and later-order checks. \`working-order.test.ts\` uses a fake placer to check that each
  named edit rechecks once and cleanup and reload never recheck. \`till-app-drafts.test.ts\` owns
  actual Send groups, reopening a manually placed draft, the failed read and the carry paths.
- [ ] In \`draft-place.ts\`, compare the rank rule across the whole draft before and after each edit.
  Reuse \`placeFor\` and its ranked slots. Move an existing line only when its default timing
  changes and its old group still matches the old default. When a manual choice comes to match
  the default, the saved slot can describe either choice and automatic placement can apply again.
- [ ] In \`working-order.ts\` recheck once on first-order edits through \`addMerging\`, \`setLineDetails\`,
  \`setLineCourse\`, \`removeLine\` and \`appendLines\`. Later orders keep the one-line placer. The till
  withholds the draft until the groups have been read, and a failed current-orders read keeps
  later-order placement. Use the shared helper from \`#placeFirstOrder\` and \`#carryCandidate\`,
  counting the destination's lines. Judge the carried lines against their source draft's default:
  Mains alone there becomes held when it joins a draft with Starters. Keep the existing file cap.
- [ ] Correct §6 and update `docs/backlog.md`. Update Products and Table service in English and
  Spanish to explain the Drinks example and the Fire now choice. Run all changed test files,
  the existing `working-order.line-details.test.ts` and `draft-sync.test.ts` placement checks,
  the affected table-opening tests, `guide-content.test.ts` and `scripts/guide-links.test.ts`.

Estimate 80–140 product lines, 90–150 test lines and up to 30 documentation lines. The watcher
clears the plan before the first failing test is written.

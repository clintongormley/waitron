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

- [ ] Write and run the failing tests first. `apps/till/src/state/draft-place.test.ts` owns the
  first-order rule: Mains alone fires, Drinks and Mains hold Mains in either tap order, Mains and
  Desserts hold only Desserts, and an unknown course or equal rank creates no wait. Keep the tests
  for ranked slots and later orders. In `till-app-drafts.test.ts`, assert the actual Send groups,
  remove the only earlier dish, and reopen a draft where Mains was manually moved to Fire now
  while an earlier course is still present. Keep the existing manual and later-order checks.
- [ ] In `apps/till/src/state/draft-place.ts`, compare the rank rule across the whole draft before
  and after each edit. Reuse `placeFor` and its ranked slots. Move an existing line only when its
  default timing changes and its old group still matches the old default. Keep visible manual
  departures from that default. A manual choice that later matches the default becomes eligible
  for automatic placement again because the saved slot then describes either choice.
- [ ] In `working-order.ts` apply the rule in `addMerging`, `setLineDetails`, `setLineCourse`,
  `removeLine` and `appendLines`, once per edit. Leave submission cleanup and server reloads out.
  In `apps/till/src/till-app.ts`, use the same rule in the draft placer and both carry paths
  (`#placeFirstOrder`, `#carryCandidate`), counting lines already in the destination. Check the
  current-order read gate on the normal table-open path. Use its existing readiness checks.
- [ ] Correct §6 and update `docs/backlog.md`. Update Products and Table service in English and
  Spanish to explain the Drinks example and the Fire now choice. Run all changed test files,
  the existing `working-order.line-details.test.ts` and `draft-sync.test.ts` placement checks,
  the affected table-opening tests, `guide-content.test.ts` and `scripts/guide-links.test.ts`.

Estimate 80–140 product lines, 90–150 test lines and up to 30 documentation lines. The watcher
clears the plan before the first failing test is written.

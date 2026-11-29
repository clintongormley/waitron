# First-order course placement (A1650 1b)

On the first order for a table, Mains on its own goes straight to the kitchen. With Drinks or
Starters, Mains set to Hold waits even though the earlier course goes straight away. Rank decides
regardless of tap order. Dishes with no known course and courses set to Fire now go straight away.
The waiter can still move a dish to Fire now or arrange the groups manually.

The [design](../specs/2026-11-28-a1650-table-warnings-design.md), decision 15 and §6, defines
this slice. The watcher corrected §6 on 28 November at 21:32: use earlier course rank. At 22:03
the watcher relayed the owner's decision that Drinks count and “the waiter can just choose fire
now”. The later-order rule, explicit send actions, warnings and removal of steps are outside this cut.

- [ ] In `apps/till/src/till-app-drafts.test.ts`, pin the actual Send groups for Mains alone,
  Drinks plus Mains added in both orders, and Mains plus Desserts with no earlier course. Remove
  the only earlier dish and check the main moves back to Fire now. Check that an explicit move to
  Fire now survives reopening the draft and editing it. Keep the existing later-order and manual
  arrangement checks. Use the existing placement fixture and assert the first-order failures first.
- [ ] Reuse `placeFor` and the existing `Place` groups in `apps/till/src/state/draft-place.ts`,
  `draft-sync.ts`, `working-order.ts` and `apps/till/src/till-app.ts`. For a first draft, find the
  earliest known course in all its lines. Re-evaluate automatic places after a course changes or
  a line is added or removed, in the same store change. Reuse the ranked held slots and keep
  explicit line and group moves fixed. Use the same rule for lines carried into a newly seated
  table. Keep the saved draft, layout and existing Send action reading those same places.
- [ ] Persist one optional `automaticPlacement` flag on the existing draft line so a restored
  Mains in Fire now can tell the default from the waiter's choice. The till creates it for an
  automatic first-order placement and clears it on a manual move. Preserve it through
  `apps/till/src/{api/drafts-api,state/draft-lines,state/draft-sync}.ts`, the shared draft merge
  key (`packages/shared/src/draft-merge.ts`), `apps/server/src/order-drafts.ts` and
  `packages/db/src/schema/order-drafts.ts`. Keep the submitted groups contract intact. Test the
  flag's round trip in `order-drafts.db.test.ts` and merge behavior in `draft-merge.test.ts`.
- [ ] Update both language versions of Products and Table service. Include the Drinks example
  and the Fire now choice. Correct §6 and update `docs/backlog.md`. Run the changed till, shared
  and server test files, `guide-content.test.ts` and `scripts/guide-links.test.ts`. Rebuild the
  core starting migration, run the five schema checks in CLAUDE.md §3, and put the venue reset
  first in the PR. No incremental migration. The standing review covers schema and the draft contract.

Estimate: 150–220 product lines, 110–180 test lines, up to 30 documentation lines and roughly 20
generated lines. Review the plan before starting the failing tests.

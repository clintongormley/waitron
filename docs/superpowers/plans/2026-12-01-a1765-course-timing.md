# Table course timing and controls

The watcher cleared this plan with a split on 1 December at 15:16. The first PR covers the move
out of `till-app.ts`, served-course placement and insertion ahead of an existing held course.
The second adds **Fire now, any time** and its effect on reminders. A1759 gets its own plan.
The existing after-group destination has no predecessor when Desserts is the only held group.
The first PR stores an optional before-group destination for that insertion.

## A1765. Wait for earlier courses to be served

After this PR, a second round of sharing plates and mains sends the sharing plates and holds the
mains. Mains alone sends when earlier food is served. A manager can choose **Fire now, any time**
for drinks, so an unserved drink holds up neither food nor a reminder. Follow the [course timing
design](../specs/2026-12-01-course-timing-served-design.md).

- **Timing:** Add `fireAnyTime` alongside `heldUntilFired` and keep `fireNowZoneIds`. Validate the
  two flags together so a course cannot be both held and any-time. Update
  `packages/db/src/schema/kitchen-courses.ts`, `packages/db/src/configuration-transfer.ts` and the
  Madrid baseline test's adapter, then rebuild the core baseline. Carry the new flag through Server's
  `kitchen.ts`, `management-courses-routes.ts`, `till-setup.ts`, `order-drafts.ts` and
  `order-group-reads.ts`, and through the Till and Dashboard course types. Reuse the Dashboard's
  picker in `widgets/course-list.ts` and translate its label and help in each Dashboard language.
  Creating a course through Courses without a timing uses any-time. The schema, configuration
  import and starter packs default the flag to false. Set it for Drinks in
  `packages/country-es/src/spain.ts` and carry it through `packages/country/src/country.ts` and
  `packages/venue-service/src/provisioning.ts`. The demo reads the seeded courses in `seed-courses.ts`.
- **Placement:** First extract the context, draft callback, carried-line placement and invalid-group
  recovery calculation from `till-app.ts` with no behaviour change. Aim to free at least 40 lines
  below its current size. Use one rule in
  `state/draft-place.ts` for rounds, set menus, recovery and course edits. Read the party's Current
  orders, including ungrouped dishes, and compare exact ordered, cancelled and served quantities.
  Only lower-ranked, non-any-time courses count. Treat a just-seated party as empty. For other
  parties with an unread order, keep saved places and hold new Hold dishes until a waiter acts.
  Join the first matching held group in firing order. To insert a new held course ahead of a later
  one, carry a before/after choice with the current anchor in `schema/order-drafts.ts`, the draft
  wire and `order-group-submission.ts`. Reuse the position shift in `order-group-records.ts`.
  Skip any-time and no-course dishes in both reminder reads in `order-group-reads.ts`.
- **Decision for the watcher:** Adding Mains alone then a starter pits once-only placement against
  tap-order independence. Recommend reusing the before/after callback in `state/working-order.ts`
  for every draft. When an edit adds an earlier course, move a sends-now dish to Hold only if it
  was still at its previous default timing. Compare timing because slot numbers and join ids can
  change. Removals and refreshes leave other dishes where they are. If a waiter moves Mains to
  sends now, removes the last starter and adds it back, the default briefly matches their choice
  and Mains can go back to Hold. Covering that case needs a saved manual flag. Recommend keeping
  the existing distinction for A1765.
- **Tests first:** In `draft-place.test.ts`, check both tap orders, served and partly served mains,
  wholly cancelled dishes, drinks with mains and an unread order. Use
  `till-table-order-screen.new-order.test.ts` for the later-round Send and manual move after reload.
  Use `order-group-submission.test.ts` for inserting Mains ahead of held Desserts. Use `current-orders.test.ts`
  for the warning when drinks are unserved, `till-api.courses.test.ts` and
  `configuration-transfer.floor-kitchen.test.ts` for saved timing, `course-list.test.ts` for the
  picker and `demo-seed/seed.test.ts` for the actual demo default. Run the core schema guards,
  update EN/ES products and table-service guides and the table-order backlog paragraph, and
  capture the requested pictures for Lane P and the owner. Estimate 500–650 added product lines
  (including the move), 280–400 test lines, plus the generated baseline.

## A1759. Change the order and timing of new courses

- After A1765 lands, restore heading grips and use `WorkingOrderStore.moveSlot` with the existing
  draft drag in `screens/draft-drag.ts`. The keyboard action moves the same slot and keeps focus
  on its heading. Make the timing pill from `state/fire-group-name.ts` a button for new groups.
  A dish dropped in a group takes its timing. Use one numbered slot per new group, including the
  initial sends-now basket. Keep an explicit release choice when a waiter switches or moves a
  group. That choice survives edits and reloads. A dish added to an existing matching group uses
  that group's chosen timing. `draft-layout.ts` sends all immediate groups
  in one submission and uses the same slot and anchor order for displayed and submitted held
  groups. Sent groups keep their existing Fire action and position.
- Begin with `till-table-order-screen.grip-drag.test.ts`, its drag accessibility suite and `draft-layout.test.ts`
  for whole-group drag and keyboard movement, pill switching and multiple immediate groups beside
  two held groups. Add a round-trip case to `order-drafts.db.test.ts` for saved slot timing.
  Update `schema/order-drafts.ts`, the draft wire and Madrid adapter, and rebuild the core baseline.
  Update EN/ES table-service guides and backlog. Capture 390 px and wide in both themes and record
  the drag for Lane P and the owner. Estimate 300–400 added product lines and 140–200 test lines.

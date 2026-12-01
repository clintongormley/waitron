# Table course timing and controls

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
  Creating a course without a timing uses any-time. Set this flag only for Drinks in
  `packages/country-es/src/spain.ts` and carry it through `packages/country/src/country.ts` and
  `packages/venue-service/src/provisioning.ts`. The demo reads the seeded courses in `seed-courses.ts`.
- **Placement:** Move the draft placement wiring out of `till-app.ts` mechanically first. Use one
  rule in `state/draft-place.ts` for rounds, set menus, draft recovery and course edits. Reuse the
  party's Current orders, including ungrouped dishes, and compare exact quantities ordered,
  cancelled and served. Only lower-ranked, non-any-time courses count. Keep the existing first
  matching held group and slot order. Use the same any-time exclusion in both reminder reads in
  `order-group-reads.ts`, keeping their existing countdown and snooze rules.
- **Decision for the watcher:** Adding Mains alone then a starter pits once-only placement against
  tap-order independence. Recommend reusing the before/after callback in `state/working-order.ts`
  for every draft. Only a draft edit that changes its courses can move a line still at its previous
  default place. A refresh never moves lines. For a waiter move, compare the saved place with the
  previous default using `samePlace`. This preserves moves across reloads while they differ from
  the default. If a waiter moves Mains to sends now, removes the last starter and adds it back,
  the default briefly matches their choice and Mains can go back to Hold. Covering that case needs
  a saved manual flag. Recommend keeping the existing distinction for A1765.
- **Tests first:** In `draft-place.test.ts`, check both tap orders, served and partly served mains,
  wholly cancelled dishes, and drinks with mains. Use `till-table-order-screen.new-order.test.ts`
  for the later-round Send and the manual move after reopening its draft. Use `current-orders.test.ts`
  for the warning when drinks are unserved, `till-api.courses.test.ts` and
  `configuration-transfer.floor-kitchen.test.ts` for saved timing, `course-list.test.ts` for the
  picker and `demo-seed/seed.test.ts` for the actual demo default. Run the core schema guards,
  update EN/ES products and table-service guides and the table-order backlog paragraph, and
  capture the requested pictures for Lane P and the owner. Estimate 400–500 added product lines
  (including the move), 240–340 test lines, plus the generated baseline.

## A1759. Change the order and timing of new courses

- After A1765 lands, restore heading grips and use `WorkingOrderStore.moveSlot` with the existing
  draft drag in `screens/draft-drag.ts`. The keyboard action moves the same slot and keeps focus
  on its heading. Make the timing pill from `state/fire-group-name.ts` a button for new groups.
  A dish dropped in a group takes its timing. Use one numbered slot per new group, including the
  initial sends-now basket. Keep an explicit release choice when a waiter switches or moves a
  group. That choice survives edits and reloads. New dishes use A1765's default. A default-held
  dish does not join a group switched to sends now. `draft-layout.ts` sends all immediate groups
  in one submission and uses the same slot and anchor order for displayed and submitted held
  groups. Sent groups keep their existing Fire action and position.
- Begin with `till-table-order-screen.grip-drag.test.ts`, its drag accessibility suite and `draft-layout.test.ts`
  for whole-group drag and keyboard movement, pill switching and multiple immediate groups beside
  two held groups. Add a round-trip case to `order-drafts.db.test.ts` for saved slot timing.
  Update `schema/order-drafts.ts`, the draft wire and Madrid adapter, and rebuild the core baseline.
  Update EN/ES table-service guides and backlog. Capture 390 px and wide in both themes and record
  the drag for Lane P and the owner. Estimate 300–400 added product lines and 140–200 test lines.

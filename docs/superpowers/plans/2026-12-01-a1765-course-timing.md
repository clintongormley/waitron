# Table course timing and controls

## A1765. Wait for earlier courses to be served

After this PR, a second round of sharing plates and mains sends the sharing plates and holds the
mains. Mains alone sends when earlier food is served. A manager can choose **Fire now, any time**
for drinks, so an unserved drink holds up neither food nor a reminder. Follow the [course timing
design](../specs/2026-12-01-course-timing-served-design.md).

- **Timing:** Replace `heldUntilFired` and the derived `fireNowZoneIds` with shared `CourseTiming`
  values `any_time`, `fire_now` and `hold`. Update `packages/db/src/schema/kitchen-courses.ts` and
  `configuration-transfer.ts`, then rebuild the core baseline. Carry timing through Server's
  `kitchen.ts`, `management-courses-routes.ts`, `till-setup.ts`, `order-drafts.ts` and
  `order-group-reads.ts`, and through the Till and Dashboard course types. Reuse the Dashboard's
  course timing picker in `widgets/course-list.ts`. New courses default to `any_time`. Set Spanish
  Drinks to `any_time` at provisioning and keep the other Spanish and UK starter timings explicit.
  The demo reuses those course rows through `apps/server/scripts/demo-seed/seed-courses.ts`.
- **Placement:** Move the draft placement wiring out of `till-app.ts` mechanically first. Use one
  rule in `state/draft-place.ts` for rounds, set menus, draft recovery and course edits. Reuse the
  party's Current orders, including ungrouped dishes, and compare the exact quantities ordered,
  cancelled and served. Only lower-ranked, non-any-time courses count. Keep the existing first
  matching held group and slot order. Use the same any-time exclusion in both reminder reads in
  `order-group-reads.ts`, keeping their existing countdown and snooze rules.
- **Decision for the watcher:** The design calls for a line to be placed once and for tap order to
  make no difference. Adding Mains alone then adding a starter cannot satisfy both. Reuse the
  draft's existing before/after placement callback to adjust automatic defaults when draft edits
  change which earlier dishes are present. Send freezes placement. A waiter move stays fixed,
  even after another edit or draft reload. Save that distinction alongside the existing line
  placement in `order_draft_lines` (`packages/db/src/schema/order-drafts.ts`, Server `order-drafts.ts`,
  Till `api/drafts-api.ts` and `state/working-order.ts`).
- **Tests first:** In `draft-place.test.ts`, check both tap orders, served and partly served mains,
  wholly cancelled dishes, and drinks with mains. Use `till-table-order-screen.new-order.test.ts`
  for the later-round Send and the manual move after reopening its draft. Use `current-orders.test.ts`
  for the warning when drinks are unserved, `till-api.courses.test.ts` and
  `configuration-transfer.floor-kitchen.test.ts` for saved timing, `course-list.test.ts` for the
  picker and `demo-seed/seed.test.ts` for the actual demo default. Run the core schema guards,
  update EN/ES products and table-service guides and the table-order backlog paragraph, and
  capture the requested pictures for Lane P and the owner. Estimate 400–500 added product lines
  (including the move), 220–320 test lines, plus the generated baseline.

## A1759. Change the order and timing of new courses

- After A1765 lands, restore heading grips and use `WorkingOrderStore.moveSlot` with the existing
  draft drag in `screens/draft-drag.ts`. The keyboard action moves the same slot and keeps focus
  on its heading. Make the timing pill from `state/fire-group-name.ts` a button for new groups.
  A dish dropped in a group takes its timing. Keep a distinct numbered slot and a saved release
  choice for each new group, including those switched to sends now. Use the current slot-zero
  path for the initial sends-now basket. Give that basket a numbered slot if it takes part in a
  move or timing change. `state/draft-layout.ts` sends all immediate groups in one submission and
  submits held slots in screen order. Sent groups keep their existing Fire action and position.
- Begin with `till-table-order-screen.grip-drag.test.ts`, its drag accessibility suite and `draft-layout.test.ts`
  for whole-group drag and keyboard movement, pill switching and multiple immediate groups beside
  two held groups. Add a round-trip case to `order-drafts.db.test.ts` for saved slot timing. Update
  EN/ES table-service guides and backlog. Capture 390 px and wide in both themes and record the
  drag for Lane P and the owner. Estimate 220–320 added product lines and 120–180 test lines.

# A1984 · PR 5a · Which bill and course are late

## Reuse search

`rg -n 'floorWaitBand|readKitchenLines|readCurrentOrders|classifyBand|sentSections' apps packages`
and [A1974’s order read](2026-12-11-a1974-one-alert-per-table.md#the-order-screen-a1984-2-if-it-comes-to-a1974)
led to these reads under `apps/server/src/` and `apps/till/src/`.

- **Pass** (`working-order-pass.ts`, till `state/pass-view.ts`) times items from the queue after release. Leave it alone. Floor keeps the original request time for dishes controlled by the pass.
- **Floor** (`table-signals.ts`, `working-order-table-state.ts`) selects the oldest wait in the most urgent band from a table query. Reuse that selection and the separate batch read behind Floor’s long-wait signal. That read already handles pass times and remaining quantities. Repeating those rules in Order’s ticket join would create another copy.
- **Order** (`order-group-reads.ts`, till `state/sent-panel.ts` and `state/sent-sections.ts`) keeps bill and course IDs on each dish. One heading can span courses. Keep the rows and `retainedCourses` for names. Adding timing only at the route leaves `party-allergy.ts`’s internal read unchanged.

## One separately reviewed box change

For [A1984 §§2, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md) and [PR 5](2026-12-11-k-a1984-quieter-order.md),
`GET /api/parties/:id/current-orders` will identify every late course, including on another bill.
Add optional `courseLateness`, omitted when empty. Each entry carries `workingOrderId`, `groupId`,
`courseId`, `band` (`overdue` or `forgotten`) and `waitingSince` (when that wait began).
Return one entry per bill, group and course in any order. Keep null for no group or no course. Omit alerts for closed parties.
This is a snapshot. Leave refresh, headings, bill switching, Checked, Snooze and pop-up removal
to the screen PR. No new route, writes, settings or changes to Floor, Counter or pass replies.

## Build and check

Run each named file in its app with `pnpm exec vitest run --reporter=default src/<file>`.
Line numbers below refer to base 6cc3834f29. See the missing result fail first, then rerun after each change and check the test count.

- [ ] **Bill and course.** In `current-orders.test.ts`, extend the paid and split bill case and add “keeps repeated courses and mixed groups separate”. Compare entries without assuming order. Walk both `groups[].rows` and `ungrouped`. Keep partly served dishes with work left. In `table-signals.ts`, add `readCourseLateness(tx, orders, nowMs)`. Call `readKitchenLines` once for the distinct bills shown. Match `dishId` to the parent row’s `lineId` so extras follow their dish. Ignore unmatched lines, including groups shown only on another party. After cancellation, skip each dish or extra whose ticket quantity (falling back to the order line quantity) is at or below its served quantity. This is the same filter as Floor’s long_wait signal (table-signals.ts:87,316 and kitchen-ticket-state.ts:22). The table row’s own query checks served_at without comparing quantities (working-order-table-state.ts:239).
- [ ] **Timing.** In `table-signals.pass-wait.test.ts`, extend the release and extra cases. Leave line exclusions to the existing signal tests. Compare the worst course’s band and start with the Floor row while waiting and after release. Keep the existing Floor assertions. Extend “names the dish’s course when a newer Forgotten extra outranks it”. Verify oldest wins ties within one course. Move the selection loop from `working-order-table-state.ts` into `table-signals.ts` for both reads with no change to what Floor answers (table-signals.pass-wait.test.ts:193,213). Keep `floorWaitBand` and `BAND_RANK`. Omit fresh and warm courses. Run `kitchen-timing-consumers.test.ts` too.
- [ ] **Box reply.** In `till-api.groups.test.ts`, add “crosses into Forgotten without another send and drops the warning on closure”. Use vi.setSystemTime alone across the Forgotten limit. Check exact IDs, the change from Late and unchanged start time. Leave the minute boundaries to timing.test.ts. Check a closed party has no alert. In `order-group-reads.ts`, split out `readCurrentOrdersWithState` returning orders and the party state already read. Keep `readCurrentOrders` returning just orders. In `till-group-routes.ts`, use the state inside the existing lock after session and zone checks. For open parties call the helper with one `Date.now()` like Floor. Declare `CourseLateness` in `table-signals.ts`, which already imports the order reader. Keep the state off the wire.
- [ ] **Till contract only.** Extend `api/client.test.ts`’s `readCurrentOrders` case to check the typed reply. Mirror the field in `api/kitchen-api.ts` on `CurrentOrders`. Keep `state/till-table-reads.ts`, `screens/table-draft-send.ts` and `till-app.ts` reading the same rows and revision.
- [ ] In [docs/backlog/till.md](../../backlog/till.md#a1984-a-quieter-order-screen-on-the-phone), remove only the box prerequisite. Keep the remaining PR 5 work and the owner’s words.

Estimate **2½ hours** to build and check, **75–100 production lines** and **85–115 test lines**.

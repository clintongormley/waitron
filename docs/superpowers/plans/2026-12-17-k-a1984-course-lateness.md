# A1984 · PR 5a · Which bill and course are late

## Reuse search

`rg -n 'floorWaitBand|readKitchenLines|readCurrentOrders|classifyBand|sentSections' apps packages`
and [A1974’s order read](2026-12-11-a1974-one-alert-per-table.md#the-order-screen-a1984-2-if-it-comes-to-a1974)
led to these reads under `apps/server/src/` and `apps/till/src/`.

- **Pass** (`working-order-pass.ts`, till `state/pass-view.ts`) times items from the queue after release. Leave it alone. Floor keeps the original request time for dishes controlled by the pass.
- **Floor** (`table-signals.ts`, `working-order-table-state.ts`) reports one wait per table. Reuse its batch read and its choice of the oldest wait in the most urgent band.
- **Order** (`order-group-reads.ts`, till `state/sent-panel.ts` and `state/sent-sections.ts`) keeps bill and course IDs on each dish. One heading can span courses. Keep the rows and `retainedCourses` for names. Adding timing only at the route leaves `party-allergy.ts`’s internal read unchanged.

## One separately reviewed box change

For [A1984 §§2, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md) and [PR 5](2026-12-11-k-a1984-quieter-order.md),
`GET /api/parties/:id/current-orders` will identify every late course, including on another bill.
Add optional `courseLateness`, omitted when empty. Each entry carries `workingOrderId`, `groupId`,
`courseId`, `band` (`overdue` or `forgotten`) and `waitingSince` (when that wait began).
Return one entry per bill, group and course. Keep null for no group or no course.
This is a snapshot. Leave refresh, headings, bill switching, Checked, Snooze and pop-up removal
to the screen PR. No new route, writes, settings or changes to Floor, Counter or pass replies.

## Build and check

Run each named file in its app with `pnpm exec vitest run --reporter=default src/<file>`.
See the missing result fail first, then rerun after each change and check the test count.

- [ ] **Bill and course.** In `current-orders.test.ts`, extend the paid and split bill case and add “keeps repeated courses and mixed groups separate”. Check ungrouped and partly served dishes too. In `table-signals.ts`, add `readCourseLateness(tx, orders, nowMs)`. Call `readKitchenLines` once for the distinct bills shown. Match `dishId` to the parent row’s `lineId` so extras follow their dish. Ignore unmatched lines.
- [ ] **Timing.** In `table-signals.pass-wait.test.ts`, check course waits through release and an ordinary station move. Add “a newer Forgotten extra outranks an older Late dish”. Verify oldest wins ties and held-only, served, fully cancelled and made-here items contribute nothing. Move the selection loop from `working-order-table-state.ts` into `table-signals.ts` for both reads. Keep `floorWaitBand` and `BAND_RANK`. Omit fresh and warm courses. Run `kitchen-timing-consumers.test.ts` too.
- [ ] **Box reply.** In `till-api.groups.test.ts`, add “current orders crosses Late and Forgotten without another send”. Use `venue.appAt` just before and at the station’s first warning and Forgotten limits. Check absence, then exact IDs, band and unchanged start time. In `till-group-routes.ts`, call the helper with `readCurrentOrders`’ result and one `deps.clock.now().instant.getTime()` inside the existing lock after session and zone checks.
- [ ] **Till contract only.** Extend `api/client.test.ts`’s `readCurrentOrders` case to check the typed reply. Mirror the field in `api/kitchen-api.ts` on `CurrentOrders`. Keep `state/till-table-reads.ts`, `screens/table-draft-send.ts` and `till-app.ts` reading the same rows and revision.
- [ ] In [docs/backlog/till.md](../../backlog/till.md#a1984-a-quieter-order-screen-on-the-phone), remove only the box prerequisite. Keep the remaining PR 5 work and the owner’s words.

Estimate **2½ hours** to build and check, **75–100 production lines** and **110–150 test lines**.

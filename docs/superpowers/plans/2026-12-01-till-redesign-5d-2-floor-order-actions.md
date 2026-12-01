# Till redesign 5d.2 · Use order actions from Floor

Hold an occupied table on Map or List and release. Below its summary, jobs and **Open the order**,
choose **Allergies**, **Guests**, **Name the party**, **Bill requested** or **Move to another table**.
Keep the existing Floor Join and Split choices, then put **Finish table** last as a separate,
full-width outlined button. Use v1 for the sheet and i2 for Finish. Back from an editor returns to
Order. [Design §§6, 9.5, 14.1 and 14.4](../specs/2026-11-26-till-handheld-redesign-design.md),
[5d plan](2026-11-30-till-redesign-5d-floor-table-menu.md).

- **Share the rows.** Extract the common controls from `apps/till/src/screens/table-party-menu.ts`
  for `widgets/table-details-sheet.ts`. Show them only for an open party with **Open the order**
  and `take-orders` (`canChangeToday`). Show the saved guest count and party name. Dismissal
  restores focus to the held table. Kitchen note stays on Order. Floor Join and Split keep their
  layout handlers, while Order’s act on the party. Layout, seating, bill actions, server APIs and
  database changes are outside this slice.
- **Open the Order action.** Send the choice and displayed party ID through `FloorMenuPrimary` in
  `widgets/floor-table-menu.ts` and the seated `open-table` path in `screens/till-floor-screen.ts`,
  keeping its draft choice and file cap. Add the choice to `state/floor-job-actions.ts` and handle
  it beside Fire and Pay in both `till-app.ts` action switches. Check the latest table, open party,
  allowed zone, `take-orders`, operator and server before opening and on the same visit after Order
  renders and sets up its allergy reader. In `screens/till-table-order-screen.ts`, set the table name
  as the focus target and use `#leavingActions` with the existing editors, Move picker and Finish
  handler. Recheck the visit after any discard prompt. Keep existing busy checks and refusals.
- **Bill requested.** Send the chosen on or off value through the existing command and refresh.
  Return to Floor after acknowledgment if the same Order visit is current. Show a refusal on Order
  and use the saved switch state on reopening. Order’s own switch keeps its navigation. This is
  the watcher’s 23:14 decision on 30 November.

**Differences for clearance.** v1 names an allergen. Floor’s `hasAllergy` carries only a flag.
Use the marker on Floor and keep named details on Order, as the 5d plan says. §6 specifies screens
with Back. Keep Finish’s direct close and resolution screen when needed (`#onFinishTable`).

**Verify.** Watch each new test fail for the expected reason, then pass. In
`till-floor-screen.details.test.ts`, check row order, saved switch and read-only access. In
`till-app-floor-job-list.test.ts`, open Guests without payment permission, check Back focus, drop
stale choices during opening, and check Bill requested success, refusal and late answers. Rerun
`till-table-order-screen.table-menu.test.ts`, `till-app-allergy.editor-recovery.test.ts` and
`till-app-parties.test.ts`. Compare v1 and i2 at 390 px. Capture phone and till in both orientations,
themes and languages for Lane P, then get owner picture clearance and green CI before landing.
Update `{#floor-view}` in `apps/server/src/guide/{en,es}/table-service.md`. Run `guide-content.test.ts`
and `scripts/guide-links.test.ts`. Update `docs/developers/design-system.md` and add a dated design
note. Remove the 5d.2 remainder from `docs/backlog.md`.

**Estimate above 5d.1.** Product +160–220/−45–80 lines, tests +120–175 lines. Allow three hours to PR.
The driver gets Claude’s read, then posts **PLAN FOR APPROVAL** for watcher clearance. Stack a
separate product branch while #4815 is open. After its squash lands, move only 5d.2 onto main.
If #4815 lands first, branch from main with 5d.1 already in it.

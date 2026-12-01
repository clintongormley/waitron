# Till redesign 5d.2 · Use order actions from Floor

Hold an occupied table on Map or List and release. Below its summary, jobs and **Open the order**,
choose **Allergies**, **Guests**, **Name the party**, **Bill requested** or **Move to another table**.
Keep the existing Floor Join and Split choices and put **Finish table** last as a separate,
full-width outlined button. Use v1 for the sheet and i2 for Finish.
[Design §§6, 9.5, 14.1 and 14.4](../specs/2026-11-26-till-handheld-redesign-design.md),
[5d plan](2026-11-30-till-redesign-5d-floor-table-menu.md).

- **Share the rows.** Extract the common controls from `apps/till/src/screens/table-party-menu.ts`
  for `widgets/table-details-sheet.ts`. Offer them for an open party with **Open the order** and
  `take-orders` (`canChangeToday`). Use the saved guest count, name and `billRequestOf` state.
  Read allergy details when the sheet opens and share Order’s `allergySummary`. Show the Floor
  warning flag while it reads or if it fails.
  Close through Floor’s existing dismissal and focus return so the hidden trigger never takes focus.
  Move `#detailsSheet`’s existing markup into `widgets/floor-table-menu.ts` to keep
  `screens/till-floor-screen.ts` within its cap. Keep seating, layout, Kitchen note, bill actions,
  server APIs and database changes outside this slice.
- **Open the Order action.** Add a choice and party ID to `state/floor-job-actions.ts` and send
  them through the seated `open-table` path, keeping its draft choice. In `till-app.ts`, make
  `#allowsFloorAction` and `#runFloorOrderAction` handle each kind explicitly. Reuse the checks
  for the table, open party, allowed zone, `take-orders`, operator, server and visit before opening
  and after Order renders. Wait for Order to set up its allergy reader before opening Allergies.
  Give `screens/till-table-order-screen.ts` a busy-checked entry using `#leavingActions`, the table
  name focus target and the existing editors, Move picker and Finish handler. Back and successful
  edits lead to Order, Move follows the party’s destination, and Finish goes back to Floor after
  closing. Keep Finish’s existing resolution when a direct close is refused.
- **Bill requested.** Send directly from Floor with the displayed party id and revision. Share
  Order’s `#partyRequest` and `#resend`, refresh Floor after the answer, and show refusals on Floor
  as for Collected. The switch reflects the saved state. Watcher decision, 1 December at 02:05.
- **File limits.** The 5d.1 base leaves 58 lines in `till-app.ts`. Put the Floor-specific bill action
  state with Collected in `state/floor-job-actions.ts` and share the existing request from the app.
  The driver kept the existing payment check in place during review fixes. The app stayed within its cap.

Back from the editors leads to Order and its table name. Keep Floor’s
existing Join and Split, which act on the live layout. A party at two unjoined tables can still
reach party Split through **Open the order**. Finish uses its current direct close or resolution.

**Verify.** Run each new case red and green. In `till-floor-screen.details.test.ts`, check row order,
saved switch and read-only access. In `till-app-floor-job-list.test.ts`, start Allergies, Guests,
Name and Move from Floor and check each reaches its existing editor or picker. Guests must work
without payment permission. Check Back focus, a stale open, and that Bill requested stays on Floor with the saved state, reports a
refusal there and reports an out-of-date party there. Cover a direct Finish and the unserved-dish resolution from Floor using the existing
fixtures in `till-app-parties.test.ts` and `till-app-parties-closing.test.ts`. Rerun the existing
Order menu and allergy-editor checks. Update both `{#floor-view}` guides, `docs/developers/design-system.md`
and the 5d.2 backlog line. Run the changed suites, `guide-content.test.ts`, `scripts/guide-links.test.ts`
and `scripts/product-file-size.test.ts`. Compare v1 and i2 at 390 px. Capture phone and till in both
orientations, themes and languages for Lane P, then obtain owner picture clearance and green CI.

**Estimate above 5d.1.** Product +190–260/−65–105, including the moved template. Tests +150–205,
above 5d.1’s +368 and the original combined +190–270 estimate. Guides and docs 15–30 changed lines.
Allow three hours to PR. Stack on #4815 while it is open and move only 5d.2 onto main after the squash.
If #4815 lands first, branch from main with 5d.1 already in it.

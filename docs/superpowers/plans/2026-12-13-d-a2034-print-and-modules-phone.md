# A2034 cut (a) · Print agents, Print queue and Modules on a phone

Read one row per agent, print job, module or provider without sideways scrolling on a phone. Keep
its actions within reach. This cut covers those three lists and the corresponding guide sections.
Reports, pickers, the Printers tab and later A2034 cuts are outside its scope.

## Current design

- [List rows](../../../DESIGN.md#list-rows) and [Current drawings](../../../DESIGN.md#current-drawings)
  record the owner’s 7 December “Yes, every list (Recommended)” on the phone comparisons with Devices m7.
- The 1 December `2026-12-01-printers` frames `p4` and `p5` govern the wide lists, with later wording
  in the [Printers spec](../specs/2026-12-01-printers-page-design.md#1-decisions) decisions 13–19.
  Modules follows its existing wide table and the Configure-only chevron rule in List rows.

## Pieces used

- Use `wt-data-table` and `phoneRowLabelled` and `phoneRowJoined` from
  `packages/ui/src/components/wt-data-table-phone-row.ts`. The table supplies the 48 rem switch,
  search, filters, chooser, hidden headings, and load, empty and refusal displays.
- Keep the existing status dot, Main lozenge, `printerTime` and `wt-relative-time`, `row-activate.ts`
  links and chevrons, `wt-button`, `dashboard-row-actions` and `wt-row-actions`.

## Build

- **Print queue** — In `apps/dashboard/src/screens/printers-screen.ts` attach `phoneRow` to
  `jobs-table` and drop the queue-only 440 px wrap observer. Share rendering in `printer-queue-view.ts`.
  Use `printJobLabel` and the existing status and dot. Below, keep the translated failure or wait
  detail, printer control (or saved name), and recorded queued and delivered times. Omit the separate
  Attempts column and keep failed-send tries in its existing sentence. Render the same move button
  below the phone details when `canManage` and the shared job eligibility test both allow it, even
  without a preview menu. Keep the pinned View/Reprint menu, bulk move, paging and preview navigation.
- **Print agents** — In `print-agents-view.ts` show the name. Below,
  use the existing Runs on, Printers it reaches, Bluetooth and Last heard from labels and values.
  Keep Main with This box in Runs on, transport suffixes and the exact-time check-in control. The
  title has no trailing status. Skip empty printer and Bluetooth values. Keep Add, Edit and Delete.
- **Modules** — In `modules-screen.ts` show name and Enabled/Disabled, with pending restart and
  provider configuration or loading below. Use the existing Configure link and chevron or menu.
  Ordinary modules retain their existing menu without a row link. Preserve provider actions and
  filters, including Disconnect on connected providers with no configuration panel.
- In `printer-list-presentation.ts`, remove the obsolete queue wrapping and narrow agent column
  rules. Scope the job status and agent detail width caps there and in the two view files to the
  wide tables. Keep the narrow banner rules. Let long details wrap within the shared phone row.
- In `apps/server/src/guide/{en,es}/printers.md` under `#print-queue`, say dates are below the job name
  on phones. Keep the preview scrolling instruction. The A1920 parent plan tracks rollout.

## Verify and hand off

- Start at 390 px and watch the new row assertions fail before editing. In `printers-screen.test.ts`
  keep four locales for both lists. Preserve one-line queue dates, failed details at least 160 px
  wide and no resize-loop errors. Open Move and the pinned View/Reprint menu without scrolling. A
  viewer without manage rights gets no Move button. Check the agent’s Main tag fits on one line.
  In `modules-screen.test.ts` replace the Spanish restart line-count check with visibility and fit.
  Check provider state vs configuration, Configure and no-panel Disconnect.
- At 1280 px retain the wide heading, cell and action assertions. Check 390 and 1280 in light and
  dark through `printers-screen.a11y.test.ts` and a sibling `modules-screen.a11y.test.ts`. At 1440
  preserve the queue action check and assert `phone-rows` is absent. Run the changed browser files,
  Dashboard typecheck, `guide-content.test.ts` and `guide-links.test.ts`.
  Estimate 105–150 product lines added and 25–45 removed, plus 120–170 test lines added and 25–45 removed.
- Capture before and after at 390 and 1440 in English and Spanish, in both themes, with each menu
  open at 390. P1 no sideways scroll. P2 text starts 34 px from the viewport’s left edge as on Users
  and Periods. P3 all applicable ⋮ in view. P4 wide pictures match main. Rebase when Lane N’s Alerts
  PR #5898 lands because it changes the shared phone-row code. Repeat the width and picture checks.
  Send pictures to Lane P, then the owner for landing clearance.
- Design rule change: Add Print agents, Print queue and Modules to the List rows rollout. Keep `p4`
  and `p5` as the wide references. Lane P owns the rulebook edit.

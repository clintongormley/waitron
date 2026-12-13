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
  Attempts column, keeping failed-send tries in its existing sentence. Reuse the wide move button
  and its eligibility below the phone details, including on jobs without a preview menu. Keep the
  pinned View/Reprint menu, bulk move, paging and preview navigation.
- **Print agents** — In `print-agents-view.ts` show the name with Main where applicable. Below,
  reuse location, reachable printers with transport suffixes, Bluetooth state and reason, and the
  exact-time check-in control. Skip empty printer and Bluetooth values. Keep Add, Edit links and Delete.
- **Modules** — In `modules-screen.ts` show name and Enabled/Disabled, with pending restart and
  provider configuration or loading below. Use the existing Configure link and chevron or menu.
  Ordinary modules retain their existing menu without a row link. Preserve provider actions and
  filters, including Disconnect on connected providers with no configuration panel.
- Update `apps/server/src/guide/{en,es}/printers.md` under `#print-queue` and `#print-agents`, and
  `{en,es}/modules.md` under `#set-up`. Replace the queue’s phone table scrolling instruction and
  retain the preview’s separate scrolling instruction. The A1920 parent plan tracks the rollout.

## Verify and hand off

- Start at 390 px and watch the new row assertions fail before editing. In `printers-screen.test.ts`
  retain the four locales, check the queue’s failure and dates, open its move button and menu without
  scrolling, and check agent location, Bluetooth, exact time and menu. In `modules-screen.test.ts`
  check Spanish restart text, provider state vs configuration, Configure and no-panel Disconnect.
- At 1280 px retain the wide heading, cell and action assertions. Check 390 and 1280 in light and
  dark through `printers-screen.a11y.test.ts` and a sibling `modules-screen.a11y.test.ts`. Run the
  changed browser files, Dashboard typecheck, `guide-content.test.ts` and `guide-links.test.ts`.
  Estimate 105–150 product lines added and 25–45 removed, plus 120–170 test lines added and 25–45 removed.
- Capture before and after at 390 and 1440 in English and Spanish, in both themes, with each menu
  open at 390. P1 no sideways scroll. P2 align content with Users and Periods at 34 px. P3 all
  applicable ⋮ in view. P4 wide pictures match main. Rebase when #5898 lands and repeat the width
  and picture checks against that base. Send pictures to Lane P, then the owner for landing clearance.
- Design rule change: Add Print agents, Print queue and Modules to the List rows rollout. Keep `p4`
  and `p5` as the wide references. Lane P owns the rulebook edit.

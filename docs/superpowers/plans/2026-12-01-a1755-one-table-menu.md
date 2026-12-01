# A1755 · One table menu from the order screen

Staff can press the table name or its status pin to reach the same bottom-rising menu. At the top
are the party, guests, amount due, bill count, seating time, chips and warning from the Floor.
The pin keeps its 44 px icon-only treatment in the wide order bar. The Floor keeps its **Open the
order** row, and each surface keeps its existing actions. Source: Lane H queue A1755, owner’s
1 December design session `waitron-42`, and [the till design, §6 and §9.5](../specs/2026-11-26-till-handheld-redesign-design.md).

1. Start with a failing Chromium check in `apps/till/src/screens/till-table-order-screen.table-menu.test.ts`.
   At 390 px and in a wide order column, open by name, dismiss, then open by pin. Assert that the
   same popover opens from both controls, shows the populated Floor summary and warning in the
   header, preserves the order actions, and returns focus to the control used on dismissal. Use
   a named party with a nonzero amount, multiple bills, a seating time and a current warning.
   Keep the existing wide pin size and order action assertions. Refresh the chip and accessibility
   checks in `till-table-order-screen.parties.test.ts` and `till-table-order-screen.a11y.test.ts` to
   use the live menu. Check the Floor’s own **Open the order** in `till-floor-screen.details.test.ts`.
2. Keep the order’s existing `wt-row-actions` in `screens/table-party-menu.ts` as its sole menu.
   Have `widgets/table-status.ts` open that instance via `screens/till-table-order-screen.ts`,
   retaining the status swatch, accessible label and toast. The shared `widgets/floor-table-menu.ts`
   header and the details markup/styles from `widgets/table-details-sheet.ts` supply the summary,
   chips and warning on both surfaces. Use the same current table row that supplies the order’s
   heading, with the existing draft menu available while there is no Floor row. Keep the order
   layout’s existing placement and action handlers, including the guard for leaving an unsaved
   action. The Floor continues to own its seating, clearing, layout and Snooze actions.
3. Once the pin opens the shared menu, remove the `wt-dialog` path and `floorMenu` switch from
   `widgets/table-details-sheet.ts` after tracing every caller. `floorDetailsSheet` in
   `widgets/floor-table-menu.ts` continues to mount that component on the Floor. Move existing
   Floor details, action and accessibility assertions to its bottom-sheet path where they still
   describe product behaviour. Update `apps/server/src/guide/{en,es}/table-service.md` and the two
   pin references in `docs/developers/design-system.md`. Other order controls belong to A1767.
4. Run the changed Till test files, the guide checks, and Lane H’s unchanged golden fiscal and
   published-menu gates. Capture the Floor and both order triggers at 390 px and wide in light and
   dark for Lane P, then the owner. Keep picture files out of Git. Allow about 220 production lines
   added or moved, with obsolete dialog lines removed, and about 180 changed test lines. Use one
   Claude run-it review and the normal finish and landing checks.

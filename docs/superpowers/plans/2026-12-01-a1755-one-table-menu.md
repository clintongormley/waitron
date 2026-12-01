# A1755 · One table menu from the order screen

Staff can press the table name or its status pin to reach one bottom-rising menu. At the top are
its Floor summary (party, guests, amount due, bill count and seating time), chips and warning.
The wide pin stays a 44 px icon-only button and the phone pin keeps its words. **Open the order**
stays on the Floor. Source: Lane H queue A1755, the owner’s 1 December design session `waitron-42`,
and [the till design, §6 and §9.5](../specs/2026-11-26-till-handheld-redesign-design.md).

1. Start with a failing Chromium check in `apps/till/src/screens/till-table-order-screen.table-menu.test.ts`.
   At 390 px and in a wide order column, open by name, dismiss, then open by pin. Check that the
   same popover shows the Floor header and real order actions from both buttons. Use a named party
   with a nonzero amount, two bills, a seating time and a current warning. Escape from the menu
   returns focus to its opener. Keep the existing wide pin size and order action assertions.
2. In `screens/table-party-menu.ts`, keep the current `wt-row-actions`, placement and action handlers.
   Give it a `sheet-label` and `floorTableHeader` for a table row of the party on screen. Use the row
   that supplies the order’s name, also for joined tables and the swatch. Keep the current menu
   heading on a draft or without a matching row. Share the details markup and styles from
   `widgets/table-details-sheet.ts`. The order warning stays read-only and the Bill requested switch
   shows the request state. The Floor keeps its existing Snooze permission and actions.
3. In `widgets/table-status.ts`, keep the swatch, accessible label and toast. Send the pin’s open
   request to `screens/till-table-order-screen.ts`, which calls `show()` on the existing order menu.
   On dismissal, return focus through the pin’s public `focus()` when that pin opened the menu and
   focus is returning to the name trigger. Keep the existing focus path after choosing a menu action
   and the guard for leaving an unsaved action. Leave the shared `wt-row-actions` API as it is.
4. Delete the `wt-dialog` path and `floorMenu` switch after the pin is rewired. `floorDetailsSheet`
   in `widgets/floor-table-menu.ts` is the remaining production caller. Keep the Floor’s Mark cleared
   action and the existing shared exports. Check consumers before removing old dialog strings from
   `i18n/strings.ts`. Move live assertions in both `widgets/table-details-sheet{,.actions,.a11y}.test.ts`
   and `widgets/table-status{,.a11y}.test.ts` to the surviving surfaces, dropping cases for the removed
   footer and duplicate detail lines. Update order `parties.test.ts` to check the bill request switch
   and order `a11y.test.ts` to exercise the shared sheet. Run `till-floor-screen.details.test.ts`.
5. Update `apps/server/src/guide/{en,es}/table-service.md` and the pin references in
   `docs/developers/design-system.md`. Run changed Till tests, guide checks and Lane H’s unchanged
   golden fiscal and published-menu gates. Capture the old order menus, the new one and the Floor
   at 390 px and wide in light and dark for Lane P, then the owner. Keep pictures out of Git.

One pull request and one Claude run-it review. Estimate about 220 production lines added or moved,
150 removed, and 350 changed test lines, mostly moving live assertions from the dialog. A1767 owns
other order controls.

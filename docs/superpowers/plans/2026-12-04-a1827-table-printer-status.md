# A1827 · Hide the available receipt-printer line on wide Table orders

Hide the available line as on Counter in #5155. Keep it when status is unknown, no printer is
configured or the printer is unavailable. The owner said “Land, also hide on Table” after seeing
the Counter pictures, recorded at `~/waitron-campaign-i/questions.md:526–527` (watcher, A1827,
4 December 2026 at 13:41).
Get Claude review and watcher clearance before building. [Counter plan](2026-12-04-a1827-counter-order-actions.md)

1. **Write the failing assertions first.** In `apps/till/src/screens/till-counter-cleanup.layout.test.ts`,
   expect no `[data-receipt-status]` for an available printer on both screens. Keep the service,
   zone, exception and narrow assertions. In `apps/till/src/till-app-menu-refresh.test.ts`, expect
   the line to disappear after the equipment poll on both routes. Keep the initial unavailable
   text and the check for one more equipment read. Before editing product code, run from the
   worktree root. Each run must report one failing Table case at the changed assertion. The layout
   still finds the element and the poll still reads “Receipt printer available: Front printer”.
   Fix browser launch, import, mount or test discovery failures before proceeding.

   ```sh
   pnpm --filter @waitron/till exec vitest run src/screens/till-counter-cleanup.layout.test.ts -t 'A738 table status shows the service text and updates equipment'
   pnpm --filter @waitron/till exec vitest run src/till-app-menu-refresh.test.ts -t 'A738 table receipt status follows the existing equipment poll'
   ```

2. **Hide the line in one place.** Run `git grep -n -F 'service.printer_available'` across the tree
   and confirm `receiptStatus` is the only code that reads the key. In
   `apps/till/src/widgets/service-period.ts`, return Lit `nothing` (no element) early from
   `receiptStatus` when the printer is available. Reuse the three existing messages. Delete both
   definitions of the unused key in `apps/till/src/i18n/strings.ts`. In
   `apps/till/src/screens/till-counter-screen.ts`, remove the duplicate availability check and
   keep the no-service guard. Preserve wide Table's explicit `receiptEquipment` (including `null`)
   and device-role fallback for `undefined`. Keep the equipment read and poll. The plan covers
   the order header's display only.

3. **Keep the layout checks and update the guidance.** Set the printer fixture in
   `apps/till/src/screens/till-table-order-screen.menu-sheet.test.ts` to unavailable. Keep its
   800 px wrapped and 1280 px single-row assertions. In
   `apps/till/src/screens/till-table-order-screen.action-panel-layout.test.ts`, start the cover
   case with a short unavailable printer name and then switch to the long unavailable name. Keep
   the assertions that the cover and menu box move together when the warning wraps. In both
   `apps/server/src/guide/{en,es}/table-service.md` equipment sections, tell staff to choose a
   printer in **Equipment** if none is set, and to check the named printer or choose another if
   it is unavailable. Update the existing “Counter orders use the table ticket's dish rows and
   action bar” status in `docs/backlog.md`. In `docs/developers/design-system.md`, update the
   Table status wording under “Counter basket and payment space” and in the narrow menu header
   paragraph.

4. **Verify and show the result.** Confirm passing test counts below. The full Till suite runs in
   PR CI. Record the changed expectations and fixtures in the PR. Capture matching 1280 px Table
   before and after pictures with an available printer in English and Spanish, light and dark.
   Check that the warning still appears on wide Table. At 390 px, check that the Table menu shows
   the closed-zone line when the zone is closed. Send the pictures through the watcher for owner
   review.

   ```sh
   pnpm --filter @waitron/till exec vitest run src/screens/till-counter-cleanup.layout.test.ts src/till-app-menu-refresh.test.ts \
     src/screens/till-table-order-screen.menu-sheet.test.ts src/screens/till-table-order-screen.action-panel-layout.test.ts
   pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts
   pnpm exec vitest run scripts/guide-links.test.ts
   ```

Estimate about 3 product lines added and 4 removed, 4 test lines added and 8 removed, and 10 lines
of guide, design and backlog edits.

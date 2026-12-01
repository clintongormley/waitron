# A1771-1 shared till menu sheets

Staff see 52 px action rows in rounded groups and can open a roughly 420 px panel near the
opening button on a wide till. At 390 px the menu still rises from the bottom. This slice
implements [menu design decisions 4–5](../specs/2026-12-01-till-floor-menu-two-layers-design.md);
the floor's new menu routes, table action band and map changes are later slices.

1. In `packages/ui/src/components/wt-row-actions.test.ts`, first show that the current wide
   sheet misses the trigger and the 420 px target. Pin the narrow sheet's edges and bar offset,
   a bottom trigger's panel above it, a top trigger's panel below when there is too little room
   above, and a long list that scrolls under its fixed heading. In `wt-menu-row.test.ts` pin
   grouped surfaces, 52 px rows, 16 px normal labels and muted values using computed styles.
2. Keep the existing popover, scrim, slots and keyboard handling in `wt-row-actions.ts`.
   Above 480 px, put its inner panel above the opener when it fits, using the roomiest side if
   needed. Clamp it within the existing visible pane insets and cap the rows to the available
   height. Use the existing placement path before first paint and on resize. Floor details
   opened from code can supply their existing opener through `floor-table-menu.ts`,
   `table-details-sheet.ts` and `till-floor-screen.ts`; centre the panel in its pane when
   there is no visible opener. Keep the bottom bar tappable and the phone grab handle.
3. In `wt-row-actions.ts`, `wt-menu-row.ts` and `packages/ui-core/src/tokens/structure.css`,
   give the menu sheet a themed ground, muted uppercase headings with space above, and
   rounded surface groups. Use each caller's existing row containers, with a marker on action
   groups where needed. Keep the rows' existing controls and roles. Use the row's label and
   value styling for second lines where already present. Keep the Equipment camera and fields
   together as one panel body. In the till, adapt the menu markup and sizing overrides in
   `floor-bar.ts`, `till-shell.ts`, `sent-row-open.ts`, `device-sheet.ts`,
   `bill-note-menu.ts`, `table-details-sheet.ts`, `table-bill-controls.ts`,
   `find-bill-sheets.ts` and `table-party-menu.ts` where the shared rules need a group boundary.
4. Run both shared test files, the row-actions axe, forced-colours and nested-choice files,
   and the till's existing floor zone, table details, sent rows, table menu, Equipment and
   Find a bill checks. Update their changed geometry assertions first, keeping the dismissal,
   focus, action and clipping assertions. Picture every menu variant, including Floor More and
   Zones, dish More, Equipment, bill Note, floor table details, order party and bill menus,
   and Find a bill chips and strips. Compare at 390 and wide, light and dark, next to the named
   references where available. Send pictures to Lane P and the watcher for owner approval.
5. Update `docs/developers/design-system.md` and the English and Spanish `table-service.md`
   guidance where this changes where staff see the menus. Allow about 170 added product lines
   and 170 added test lines, plus the small guide edits. Use one Claude run-it review.

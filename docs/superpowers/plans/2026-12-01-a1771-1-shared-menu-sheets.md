# A1771-1 shared till menu sheets

Staff see rounded groups of action rows and get a roughly 420 px panel near the opening button
on a wide till. At 390 px the menu rises from the bottom. This slice implements
[menu design decisions 4–5](../specs/2026-12-01-till-floor-menu-two-layers-design.md).
The two-layer routes, the floor bar at 800 px and above, and the map changes follow separately.

1. In `packages/ui/src/components/wt-row-actions.test.ts`, reproduce the current wide sheet's
   placement and width. Check a bottom trigger, a top trigger, a long list that grows after opening,
   and a hidden trigger. Keep the 390 px edge, offset and scroll assertions. Assert the new group
   surface and heading spacing against the theme tokens. Run the affected till geometry tests red
   for the new anchor rules and the floor labels and zone rows that currently override the defaults.
2. Keep the popover, scrim and keyboard handling in `wt-row-actions.ts`. After the sheet opens and
   on reposition, read the 480 px `--wt-menu-sheet-panel-breakpoint` token, set its wide-panel
   attribute and use the 420 px `--wt-menu-sheet-panel-width` token. Put both tokens in
   `packages/ui-core/src/tokens/structure.css`. Only the menu variant switches. Prefer above
   the button when it fits, then use the side with more room. Fix the edge adjoining the button
   and cap the scrolling body so late content cannot move that edge. Use the existing start/end
   alignment and clamp within the popover's computed padding. Use a centred panel in the existing
   pane when the trigger is hidden. Keep the phone's bar offset and handle. The wide panel hides
   the handle and uses its own rounded edge and shadow, including above the floor bar.
3. Give the sheet a themed ground, muted uppercase headings with space above, and one shared
   `data-sheet-group` treatment for rounded surface groups. Use the existing `wt-menu-row`
   tokens for 52 px rows, 16 px regular labels and muted values, restoring their defaults where
   the floor and bill sheets override them. Use existing wrappers or one wrapper around single
   actions in `floor-bar.ts`, `till-shell.ts`, `sent-row-open.ts`, `bill-note-menu.ts`,
   `table-details-sheet.ts`, `table-bill-controls.ts`, `table-party-menu.ts`,
   `find-bill-sheets.ts` and `till-find-bill-screen.ts`. Keep role menus in their existing
   slots, section headings and rich Equipment controls. Limit `floor-table-menu.ts` and
   `device-sheet.ts` edits to borders and sizing that conflict with the shared treatment.
4. Run `wt-row-actions.test.ts`, its axe, forced-colours and combobox suites, and
   `wt-menu-row.test.ts`. Run the till's existing floor zone, table details, sent rows,
   table menu, Equipment and Find a bill checks. Preserve dismissal, focus and action assertions.
   Picture Floor More and Zones at 390 and 700 px, and the dish, floor table details, bill Note,
   order party and bill, Equipment, and Find a bill chips and strips at 390 and 1280 px.
   Use both themes and the named reference frames. Send the pictures to Lane P and the watcher.
5. Update `docs/developers/design-system.md` for the shared layout and group marker. The English
   and Spanish guide route changes follow the menu routes in the later slice. Allow about
   170 added product lines and 170 added test lines, plus the design-system edits.
   Run one Claude run-it review. The owner's picture approval is required before landing.

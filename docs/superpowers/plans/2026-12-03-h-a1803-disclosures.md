# A1803 expand-and-collapse sections

[One of each, round 5](../specs/2026-12-02-one-of-each-ui-design.md#round-5--expandcollapse-sections-a1803)
records the owner's choice of a thin chevron at the far end. Staff can open sections from the whole
heading row, with the chevron pointing down when closed and up when open. Keep the existing wording,
content and initial open states. The watcher cleared two pull requests on 3 December at 03:51.

## PR 1. Shared sections, their screens and the guard

Aim for 275 production lines and 135 focused test lines added or changed, plus the guides and catalogue.

- In `wt-disclosure.ts`, reuse the button, open state, collapsed summary and body animation. Put
  `chevron-down` in the trailing column and tint the whole actionable header on hover and keyboard
  focus. Keep separate help and disclosure targets at phone width. Use a noninteractive heading slot
  with `heading` text as fallback for till names, quantities and prices. Put `data-keep-open` on the
  component's own header button so a menu action in the body can still close the menu. In
  `wt-disclosure.test.ts`, first fail the old short-title geometry and test both clicks inside
  `wt-row-actions`. Keep the stability, error, reduced-motion and help assertions and run
  `wt-disclosure.a11y.test.ts` in both themes. Fix the chevron overrides in `station-editor-styles.ts`,
  `period-dialog.ts` and `menu-preview.ts`. Check `menu-online-save.ts`, `special-day-details.ts`
  and the filing screen's shared headers in the visual pass.
- Convert Dashboard's `printers-screen.ts`, `drawer-close-history.ts`, `venue-details-panel.ts`,
  `profile-screen.ts` and SumUp comparison in `payments-screen.ts`. Remove `backup-audit.ts`'s own
  `<h2>` and mount the audit on opening. Remove it after collapse if still closed. In Setup, convert
  `handover-screen.ts` and `certificate-export-help.ts`. In Till, convert `floor-job-list.ts`,
  `set-menu-bill-view.ts` and Testing. Move Testing's markup into `till-testing-menu.ts` so
  `till-shell.ts` stays within 1,750 lines. Keep set-menu row size, initial open groups, prices and
  discount actions. First update the affected browser cases, including SumUp's mount and unmount in
  `payments-screen.test.ts` and Testing's focus in the `till-shell` cases. Keep Add dates, Show code,
  kitchen columns and the excluded order previews and notice strip. Till Settings is now its own page
  and the approved picture of it is out of date.
- Add `scripts/shared-disclosures.test.ts` for literal `<details>` in production TypeScript outside
  the two server pages. Show it fail on the old callers before the move. Document its literal limit
  and the customer menu's separate language dropdown. Update `design-system.md`, `shared-pieces.md`
  and both guide languages for affected flows. Run the changed suites and guide and token guards.

## PR 2. Table arrows, routing grid and the box pages

Aim for 75 production lines and 55 focused test lines added or changed. Keep the sidebar's existing
chevron. Use the same icon for both leading tree arrows in `wt-data-table.ts` and the category
expander in `routing-grid.ts`. Preserve alignment and the current right-then-down turn, a plan choice.
First update the geometry and toggle cases in `wt-data-table*.test.ts`, `menu-structure-table.test.ts`,
`product-list.test.ts` and `routing-grid.test.ts`. Keep native details in `connection-bootstrap-page.ts`
and `trust-page.ts` so their HTML works before the browser trusts the box. Share the inlined summary
style, with focus, hover and a trailing chevron with no transition under reduced motion. Check initial
device state and keyboard reopening in the existing box-page suites. Move the catalogue's long-form
preview in `packages/ui/demo/main.ts` and remove A1803 from `docs/backlog.md` in PR 2.

For both PRs, compare open and closed sections, Testing, Products and menu trees, routing categories
and the box pages, as applicable, at phone and desktop widths in both themes beside the approved
`option-disclosure-A.png`. Call out the tree arrow direction in the pictures. Lane P reviews first.

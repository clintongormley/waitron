# A1803 expand-and-collapse sections

[One of each, round 5](../specs/2026-12-02-one-of-each-ui-design.md#round-5--expandcollapse-sections-a1803)
records the owner's choice of a thin chevron at the far end. In one pull request, staff can open
sections from the whole heading row, with the chevron pointing down when closed and up when open.
Keep the existing wording, content and initial open states. Aim for 350 production lines and 190
focused test lines added or changed, plus the guides and catalogue.

1. In `wt-disclosure.ts`, reuse the button, open state, collapsed summary and body animation. Put
   `chevron-down` in the trailing column and tint the whole actionable header on hover and keyboard
   focus. Keep separate help and disclosure targets at phone width. Use a noninteractive heading slot
   with the current `heading` text as fallback for till names, quantities and prices. First make the
   geometry cases in `wt-disclosure.test.ts` fail with the old short-title placement. Keep the
   stability, error, reduced-motion and help assertions and run `wt-disclosure.a11y.test.ts` in both
   themes. Fix the chevron overrides in `station-editor-styles.ts`, `period-dialog.ts` and
   `menu-preview.ts`. Check the existing overrides in `menu-online-save.ts` and
   `special-day-details.ts` and the filing screen's shared headers in the visual pass.
2. Convert Dashboard's `printers-screen.ts`, `drawer-close-history.ts`, `venue-details-panel.ts`,
   `profile-screen.ts` and SumUp comparison in `payments-screen.ts`. Use the disclosure's title for
   SumUp, and keep `backup-audit.ts` lazy mounted and removed after collapse if still closed. In
   Setup, convert `handover-screen.ts` and `certificate-export-help.ts`. In Till, convert
   `floor-job-list.ts`, `set-menu-bill-view.ts` and Testing in `till-shell.ts`. Keep the set-menu row
   size, initial open groups, prices and discount actions. Use border tokens for list dividers. Mark only the disclosure header as
   `data-keep-open` so Testing keeps its focus and the station action can still close the menu.
   First update the affected browser cases, including SumUp's mount and unmount in
   `payments-screen.test.ts` and Testing in `till-shell.powered-by.test.ts` and
   `till-shell.counter-cleanup.test.ts`. Keep More's static Settings group, Add dates, Show code,
   kitchen columns, and the spec's excluded inline order previews and notice strip.
3. Keep the sidebar's existing chevron. Use the same icon for both leading tree arrows in
   `wt-data-table.ts` and the category expander in `routing-grid.ts`. Keep their current right-then-down
   directions and alignment. Update the geometry and toggle assertions in `wt-data-table*.test.ts`,
   `menu-structure-table.test.ts`, `product-list.test.ts` and `routing-grid.test.ts`.
4. Keep native details in `connection-bootstrap-page.ts` and `trust-page.ts`, which serve their own
   HTML before the browser trusts the box. Share the inlined summary style, with focus, hover and a
   trailing chevron with no transition under reduced motion. Keep the native keyboard behavior. Use
   `connection-bootstrap-page.test.ts` and `trust-page.browser.test.ts` for initial device state and
   keyboard reopening. Move the catalogue's long-form preview in `packages/ui/demo/main.ts` too.
5. Add `scripts/shared-disclosures.test.ts` for literal `<details>` in production TypeScript outside
   the two server pages. Show it fail on the old callers before the move. Document its literal limit
   and the customer menu's separate language dropdown. Update `design-system.md`, `shared-pieces.md`
   and both guide languages for affected flows. Remove A1803 from `docs/backlog.md` when complete.
   Run the changed suites and guide and token guards. Compare each changed section open and closed
   with `option-disclosure-A.png` at phone and desktop widths in both themes, including the box pages.

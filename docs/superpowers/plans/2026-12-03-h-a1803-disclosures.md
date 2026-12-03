# A1803 expand-and-collapse sections

[One of each, round 5](../specs/2026-12-02-one-of-each-ui-design.md#round-5--expandcollapse-sections-a1803)
records the owner's choice of a thin chevron at the far end. In one pull request, staff can open
sections from the whole heading row, with the chevron pointing down when closed and up when open.
Keep the existing wording, content and initial open states. Aim for 250 production lines and 140
focused test lines added or changed, plus the guides and catalogue.

1. In `packages/ui/src/components/wt-disclosure.ts`, reuse the button, open state, collapsed summary
   and body animation. Place `chevron-down` in the trailing grid column and tint the whole actionable
   header on hover and keyboard focus. Keep a separate help target and enough room for both at phone
   width. Add a heading slot with the current `heading` text as its fallback for the till's names,
   quantities and prices. In `wt-disclosure.test.ts`, first update the geometry assertions to fail
   with the old short-title placement. Keep the stability, error, reduced-motion and help assertions
   and run `wt-disclosure.a11y.test.ts` in both themes.
2. In Dashboard, convert `printers-screen.ts`, `drawer-close-history.ts`, `venue-details-panel.ts`,
   `profile-screen.ts` and the SumUp comparison in `payments-screen.ts`. In Setup, convert
   `handover-screen.ts` and `certificate-export-help.ts`. In Till, convert `floor-job-list.ts`,
   `set-menu-bill-view.ts` and Testing in `till-shell.ts`. Keep the set-menu discount and row actions
   where they are, with the same initial open groups. Keep SumUp's lazy mounting and unmounting on
   close. Convert Add dates in `special-day-details.ts` and keep its lazy calendar and existing
   lock/edit logic in `special-day-painter.ts`. Handle its `wt-toggle` only at its own disclosure so
   it cannot close the outer one. Update the existing affected browser suites first. Give SumUp's
   mount/unmount and the nested calendar their own assertions in their existing suites.
3. Keep the dashboard sidebar's existing chevron. In `wt-data-table.ts`, use that drawing for the
   tree expander the Products table uses, keeping its leading position and current open and closed
   directions. Update the existing `wt-data-table.test.ts`, `wt-data-table.head-and-cells.test.ts`
   and `product-list.test.ts` arrow assertions without dropping their toggle checks. The current
   `floor-bar.ts` has no inline disclosure, More's Settings is a fixed group or a separate page or
   sheet step, and `held-orders.ts` opens the order's own preview. Keep those controls as they are.
4. Keep native details in `connection-bootstrap-page.ts` and `trust-page.ts`, which serve their own
   HTML before the browser trusts the box. Share the small inlined style for full-width summary,
   focus and hover, marker suppression and the right-end chevron, including the reduced-motion rule.
   Use `connection-bootstrap-page.test.ts` and `trust-page.browser.test.ts` for initial device state
   and keyboard reopening. Move the catalogue's long-form preview in `packages/ui/demo/main.ts` to
   the shared piece too.
5. Add `scripts/shared-disclosures.test.ts` with the existing source guard pattern. Refuse literal
   `<details>` in production TypeScript outside the shared component and the two server pages.
   Show it fail on the old callers and pass after the move. Document its file and literal limits.
   Update `design-system.md`, `shared-pieces.md`, the English and Spanish guides for affected flows
   and remove A1803 from `docs/backlog.md` when all callers are done. Run the changed suites and
   guide and token guards. Compare each changed section open and closed with `option-disclosure-A.png`
   at phone and desktop widths in both themes, and open the two box pages in a browser.

# A1670 Floor plans grid, slice 1

Managers can compare a department’s floor plan sets zone by zone, open layouts and periods from the same page, and do the same on a phone. Build [the design’s first slice](../specs/2026-11-29-floor-plans-design.md#6-how-to-build-it) in Lane H on main after #4697 and #4670.

## Screen

In `packages/venue-service/src/dashboard/floor-plans-screen.ts`, replace the customisable tree with one comparison per department, preserving department, set and zone order. Use native tables with scoped headers and named, keyboard-scrollable overflow boxes. Follow `apps/dashboard/src/screens/menu-list-layout.ts`’s small `@container` probe pattern locally so Lit mounts one layout at a time. Below 600 px of page content, render set-first cards in reading and tab order. Share the set header, chips, layout links and action templates. Disconnect the observer with the screen. Apply the design’s token colours, outlined Default badge and full-cell targets.

Reuse `usedBy`, `layoutPath` with its back address, and `periodPath` and `periodsPath` from `opening-hours-paths.ts`. Name links with the department, zone, set and count, and menus with the department and set. Use the Departments and zones route for the muted box’s link. Keep existing route permissions.

A department with no active table-service zones shows the muted box, even if it has a stored set. A department with zones and no sets still offers Add set. A zone with zero tables keeps its layout link. Put Add set with `menu-add` on eligible headings and give the existing dialog only the selected live department, which preselects it. Slice 2 owns the remaining form, Make default confirmation and Delete wording. Keep existing handlers, requests and draft protection for this slice.

Reuse `watchFloorPlanSets` and `rereadFloorPlanSets`. Show `wt-placeholder` while the initial read is pending and an error `wt-notice` with Try now on failure. A refresh failure keeps the loaded grid and recovery clears only the read notice. Localize through `strings.ts`. Add the lead and help-mode tooltip. Link through `help-guide.ts` to `apps/server/src/guide/{en,es}/table-service.md#floor-plan-sets`. Describe the shipped workflow there. Remove A859’s badge point and update its tally in `docs/backlog/till.md`.

## Focused checks

In `floor-plans-screen.test.ts`, observe new cases fail before implementation, then pass. Cover “compares sets by zone” with scoped headers, counts, spare text and exact layout and period addresses, “adds only for eligible departments” with all three department states and the selected department’s request, “shows loading and retries a failed read” with recovery, and “keeps viewer links without write controls”. Test “tabs through cards by set without page overflow” at 390 px and switch a container on a wide viewport. In `floor-plans-fixture.ts`, keep the first-set fixture and add a no-zone department with a saved set. Replace tree-specific assertions and retain action, translation, refusal and live-refresh behavior.

Run `floor-plans-screen.a11y.test.ts` for both themes and loaded, loading, failed and no-zone states. Run `floor-plan-set-dialog.unsaved.test.ts`, `periods-list.editing.test.ts`, `apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts` and the queue’s unchanged fiscal and published-till checks. Compare live screens to f1–f3 and f6 at 1440 and 390 in English and Spanish and both themes. Include f4 as the slice 2 comparison. Keep pictures local for Lane P, then the owner. Require normal push checks and current-head CI before landing.

Estimate 250–350 product lines added and 190–250 removed. Estimate 130–200 test lines added and 85–125 removed.

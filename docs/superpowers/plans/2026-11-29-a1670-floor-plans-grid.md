# A1670 Floor plans grid, slice 1

Managers can compare sets by zone and open layouts and periods on desktop and phone. Build [the design’s first slice](../specs/2026-11-29-floor-plans-design.md#6-how-to-build-it) in Lane H after #4697 and #4670.

In `packages/venue-service/src/dashboard/floor-plans-screen.ts`, replace the customisable tree with a native table per department, scoped headers and a named, keyboard-scrollable overflow box. Keep model order. Follow `apps/dashboard/src/screens/menu-list-layout.ts`’s local `@container` probe pattern so Lit mounts one layout. Below 600 px of content render set-first cards in tab order. Observe while attached. If focus is replaced, focus its department heading. Share header, chip, link and action templates. Use token colours, the neutral Default badge and full-cell links.

Keep `layoutPath` and its back address. Use `periodPath` for uniform `usedBy` chips and `periodsPath` for the lead. Use a single localized lead with a Periods link placeholder. Name links with department, zone, set and count, and menus with department and set. Link the muted box to `/venue-operations/department/{id}` route. **For watcher clearance**, viewers keep the Periods list link and see counts, chips and the muted box as plain content where the destination needs edit access.

No table-service zone shows the muted box even with a saved set. Zones without sets show “No sets yet”. Zero tables keeps “No tables yet” and the manager’s layout link. Preserve the no-departments message. Place Add set with `menu-add` on eligible headings. Pass only the selected live department to the existing dialog for preselection. Keep draft protection, requests and action errors. Slice 2 owns the remaining form, Make default confirmation and Delete wording.

Reuse `watchFloorPlanSets` and `rereadFloorPlanSets`. Show placeholders while the initial read is pending. On failure replace them with a persistent `wt-notice` with `duration=0`, error styling and a secondary Try now. Keep the notice through retry and preserve loaded data. Recovery clears only the read error. **For watcher clearance**, propose “Floor plans could not be loaded.” / “No se pudieron cargar los planos de sala.” plus Try now. The connected watch waits for invalidation or reconnect, so the copy makes no timed-retry promise. Apply these clarifications to the spec after clearance.

Add copy in `strings.ts` and the help-mode tooltip using `help-guide.ts`. Give `apps/server/src/guide/{en,es}/table-service.md` the shared `floor-plan-sets` anchor and describe the shipped actions. Remove A859’s badge point and update its tally in `docs/backlog/till.md`.

## Focused checks

Observe new `floor-plans-screen.test.ts` cases fail, then pass. Compare scoped headers, counts, long names and exact layout, period and guide links. Cover viewer access, all department states, first-set requests, pending load and retry using connected `LiveData`, including recovery. Check set-order tabbing and page width at 390 px, a narrow container on a wide viewport, and local overflow with four sets on desktop. Use a distinct no-zone department with a saved set in the screen test and keep the shared fixture’s first-set case. Preserve request, refusal, locale and live-refresh assertions.

In `floor-plans-screen.a11y.test.ts` keep existing states and add loading, no-zone and phone cards in both themes. Run set-dialog tests, `periods-list.editing.test.ts`, `apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts`, `scripts/english-only.test.ts` and the queue’s unchanged fiscal and published-till checks. Capture f1–f3 and f6 comparisons at 1440 and 390 in English and Spanish and both themes. Show f4 as the current baseline for slice 2’s confirmation. Send local pictures through the Lane P finish review, then the owner. Require the normal push checks and current-head CI.

Estimate product +290–390 / −190–250 lines, tests and fixtures +175–240 / −85–130 lines, and guides, backlog and spec +25–45 / −5–15 lines.

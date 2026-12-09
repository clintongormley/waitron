# A1949 · Three Dashboard pick-one bars

**Finish line.** Managers use the shared pick-one bar to choose which category names Sales shows, when an adjustment reason needs approval, and whether a Special day repeats. One Dashboard PR. Pay and Adjust a dish are the Till cut. Finish table moved to A1952. Device profile’s kitchen choice already uses the bar on main (#5525, #5615).

**Current design**

- Use `2026-12-02-tabs-and-switches/option-pickone-A.png` and the one-of-each spec, Round 10 (approved 2 Dec). DESIGN.md’s Choosing one rule records the owner’s 8 Dec 14:37 decision to use this bar for short fixed choices and leave unusable options out.
- Sales follows `2026-12-02-report-tables/option-report-A.png` and the one-of-each spec, Rounds 11–12 (2 Dec), for its report layout. The category selector’s surrounding layout follows main. Ask the watcher to confirm whether Lane P needs a separate category-selector drawing before the build.
- Adjustment reasons follows cancellations-and-comps `c4` and `c5` and `2026-11-29-cancellations-and-discounts-design.md` §3 (29 Nov). The 8 Dec rule supersedes the older radios. Special day follows calendar-colour `s1`–`s4` and `2026-11-29-calendar-redesign-design.md` §4.13 (29 Nov), including the folded details on phones.

**Pieces used**

- All three named fields use `packages/ui/src/components/wt-segmented-control.ts` and its `wt-change` event. Use its hint for Approval and its field error for repeat refusals, retaining the existing refusal announcement.
- Sales keeps the report table in `apps/dashboard/src/widgets/category-sales-table.ts` and leaves the extras checkbox alone. Adjustment reasons keeps `wt-price-input`, `wt-help-tooltip` and its form actions. Special day keeps `wt-disclosure`, `wt-input` and its existing date list and calendar in `special-day-details.ts`.

**Build and checks**

1. In `apps/dashboard/src/screens/dashboard-sales-screen.categories.test.ts`, select Current through the shared bar. Observe the missing bar fail before editing `dashboard-sales-screen.ts`. Use manual activation because selection reads a report. Route the commit through the existing handler. Keep the date, extras flag and request/heading assertions. Check that an arrow alone keeps the existing report and Enter commits the new mode.
2. In `packages/adjustments/src/dashboard/reasons-screen{,.a11y,.unsaved}.test.ts`, move the existing approval interactions to the bar. Keep Always for a new reason, the linked hint, conditional limit fields, saved values and dirty-state checks. Watch the bar check fail, then update `reasons-screen.ts` using the existing draft edit and busy state. Keep its file within the recorded cap.
3. In `packages/venue-service/src/dashboard/special-day-painter{,.save,.paint}.test.ts`, use No/Yes on the bar with existing save and refusal assertions. Observe the old renderer fail, then replace the custom radio styles in `special-day-details.ts`. Bind the bar to the draft with `live()` so a refused Yes leaves No selected and saving uses the last accepted value. Keep the conflict message, leap-day note and editor lock.
4. Run each edited Chromium suite and the packages’ typechecks. Capture each screen at 390 and desktop widths in English and Spanish, both themes, and measure label fit at 390 in every Dashboard locale. Take any labels that do not fit to the watcher before changing wording. Lane P reviews the pictures before the owner sees them. Update the backlog for the landed slice and check the linked guides against the visible wording.

Estimate 55–95 added product lines, 60–115 added test lines, and no new test support. Three hours to open the PR.

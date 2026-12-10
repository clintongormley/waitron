# A1949 · Pick-one bar for Sales categories

**Finish line.** On Sales, managers group sales by the categories recorded at the time of sale or by the current categories from the shared pick-one bar. Pressing an arrow moves focus. Enter or Space commits the focused choice and reloads the category report.

**Current design**

- Sales follows `2026-12-02-report-tables/option-report-A.png` and the one-of-each spec, Rounds 11–12 (approved 2 Dec). The category selector’s layout follows main. Lane P has no approved frame showing that selector. The watcher confirmed on 10 Dec at 00:42 that this cut uses the approved bar without a separate category selector drawing. Lane P reviews the before and after pictures.
- The bar follows `2026-12-02-tabs-and-switches/option-pickone-A.png` and the one-of-each spec, Round 10 (approved 2 Dec). DESIGN.md’s Choosing one rule records the owner’s 8 Dec 14:37 decision.

**Pieces used**

- `packages/ui/src/components/wt-segmented-control.ts` supplies the label, choice state and keyboard behavior. `apps/dashboard/src/widgets/category-sales-table.ts` supplies the report rows. The existing extras checkbox and printer picker stay in the report.

**Build and checks**

1. In `apps/dashboard/src/screens/dashboard-sales-screen.categories.test.ts`, select Current through the shared bar. Keep the existing request arguments, heading, date and extras assertions. Observe the missing bar fail. Add a keyboard case that moves to Current with an arrow while the request count stays at one, then presses Enter and checks the new request and heading.
2. In `apps/dashboard/src/screens/dashboard-sales-screen.ts`, render the two existing modes and translations with `wt-segmented-control`. Use its manual activation for the report request, as prescribed by the design-system guidance. Send its `wt-change` through the existing handler. This moves the report reload from the arrow press to the commit action. Keep the current mode when dates and extras change.
3. Run the category, Sales and Sales accessibility Chromium test files, and `pnpm --filter @waitron/dashboard typecheck`. Take before/after pictures at 390 and desktop widths in English and Spanish, both themes. Check label fit at 390 in every Dashboard locale. Take any labels that do not fit to the watcher before changing wording. Lane P reviews the pictures before the owner sees them. Check the Sales guide copy against the visible wording and the backlog for a matching open entry.

**Other queued choices.** The watcher ruled on 10 Dec at 00:42 that Approval uses the bar with each choice’s hint and fields underneath. Special day’s Every year uses a switch in its own cut and keeps the visible, announced refusal. Till Pay and Adjust a dish have their own cut. Finish table moved to A1952. Device profile’s kitchen choice landed in #5525 and #5615.

Estimate 15–25 product lines added and 16–28 removed, 20–40 test lines added and 3–10 removed. Three hours to open the PR.

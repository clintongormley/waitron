# Move the Floor screen and Till shell’s inline styles

PR 12 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives each component’s local styles
their own file. This is a move only. Keep the CSS rules, cascade order, interpolations, titles, markup,
behavior and component ownership as they are.

At `c55ca6a02f`, `wc -l` counts 2,732 lines in Floor against its 2,750 cap (18 spare), and 1,737 in
Shell against 1,750 (13 spare). The templates span 270 and 253 lines, including their delimiters.
Estimate about +535/−530 product lines with imports, +0/−0 test or test-support lines, and one hour
from build start to an open PR. Claude reviews the plan before the watcher clears the build.

- [ ] Move `apps/till/src/screens/till-floor-screen.ts` lines 315–584 to
  `apps/till/src/screens/till-floor-screen-styles.ts`. Export one Lit `CSSResult`,
  `tillFloorScreenStyles`, and import it in the final `static styles` slot after `helpAnchorStyles`.
  Preserve `${unsafeCSS(PHONE_WIDTH)}` and keep the screen’s `PHONE_WIDTH` import for its media query controller.
- [ ] Move `apps/till/src/widgets/till-shell.ts` lines 219–471 to `apps/till/src/widgets/till-shell-styles.ts`.
  Export one Lit `CSSResult`, `tillShellStyles`, and import it between `floorClockStyles` and
  `counterHeaderStyles`. Keep `${actionDividerStyles}` and `${visuallyHiddenStyles}`. Remove imports
  used only by the moved templates from both originals.
- [ ] Normalize the base and moved template bodies with the same formatter or by removing their
  common indentation. Compare them, including interpolations, and compare the full `static styles`
  arrays after substituting the two new names for the inline entries.
- [ ] Before and after the move, run the existing Chromium tests from `apps/till` with
  `pnpm exec vitest run src/screens/till-floor-screen.a11y.test.ts src/widgets/till-shell.{handheld-bar,keyboard}.test.ts src/widgets/till-shell.test.ts --reporter=default`.
  These cover Floor map/list accessibility, Shell handheld layout, keyboard focus and desktop behavior.
  Inspect rendered Floor Map and List and the Shell bar and More menu at 390 and 1280 px in light
  and dark, in English and Spanish. Keep the tests as written.
- [ ] Run `pnpm --filter @waitron/till typecheck` and changed-file Prettier. Lower both caps in
  `scripts/product-file-size-limits.json` by each original file’s formatted net line reduction from
  the feature base, keeping its spare lines. Stage the new modules before running
  `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default` at the root. Link this
  plan from the SPLIT-TILL-APP-REST entry in `docs/backlog.md` in the product PR. Run `finish-branch`,
  then `land-branch` after required CI passes on the current head.

The wide overview can land independently. It extracts about 56 Floor lines into
`floor-table-card-styles.ts`, interpolates `floorTableCardStyles` at that spot and adds
`floorOverviewStyles` after `floorMapStyles`. Its Shell markup edits are outside the CSS.
[#5122](https://github.com/clintongormley/waitron/pull/5122)

If #5122 lands first, move only the remaining inline template, taking its card-style import with it
and keeping the overview import and slot. If this split lands first, reconcile the Floor imports,
styles array and moved template from both patches when #5122 lands. Keep its markup edits and compare
the combined Floor CSS and styles order with the overview patch’s version before the split.

The status badge PR removes `.badge.forgotten` from the Floor template. Carry that removal into
the moved stylesheet if it lands during this slice, and keep cap entries for other files as on main.
[#5034](https://github.com/clintongormley/waitron/pull/5034)

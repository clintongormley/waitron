# Move the Floor screen and Till shell’s inline styles

PR 12 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives each component’s local styles
its own file. Move the CSS as written, with the same rule order and theme and width settings.
The screen markup, wording and actions stay in their components.

Claude reviewed the plan. The watcher cleared it without changes on 4 December 2026 at 04:54,
with one review of the built move. The clearance is recorded in Lane F’s questions.

At `c55ca6a02f`, Floor has 2,732 lines against its 2,750 cap, and Shell has 1,737 against 1,750.
The inline templates run 270 and 253 lines, including their delimiters. Expect about +540/−540
product lines, zero test or support lines and one hour from build start to an open PR.

- [ ] Move the last `static styles` entry in `apps/till/src/screens/till-floor-screen.ts`, after
  `helpAnchorStyles`, to `apps/till/src/screens/till-floor-screen-styles.ts`. Export it as
  `tillFloorScreenStyles` and import it into the same slot. Preserve `${unsafeCSS(PHONE_WIDTH)}`
  and keep the screen’s `PHONE_WIDTH` import for its media query controller.
- [ ] Move the inline `css` entry in `apps/till/src/widgets/till-shell.ts` to
  `apps/till/src/widgets/till-shell-styles.ts`. Export `tillShellStyles` and import it between
  `floorClockStyles` and `counterHeaderStyles`. Preserve `${actionDividerStyles}` and
  `${visuallyHiddenStyles}`. Remove the imports used only by the templates from the originals.
- [ ] Compare the base and moved template bodies after removing common indentation. Compare both
  full `static styles` arrays with the imported names in place of the moved entries.
- [ ] Before and after the move, run these existing Chromium files from `apps/till`.
  `pnpm exec vitest run src/screens/till-floor-screen.{a11y,precedence,help,today}.test.ts src/widgets/till-shell.{handheld-bar,keyboard,counter-logo,device-zones.look}.test.ts src/widgets/till-shell.test.ts --reporter=default`.
  The Floor checks cover card edges, phone help spacing and labels. The Shell checks cover tab focus,
  popup sizing, logo position and phone and wide layout. Inspect Floor Map and List and the Shell
  More menu at 390 and 1280 px in both themes. Use English at phone width in light and wide in dark,
  and Spanish for the other two views. The device-zone tests also exercise both languages at each width.
- [ ] Run `pnpm --filter @waitron/till typecheck` and changed-file Prettier. Lower the two source caps
  in `scripts/product-file-size-limits.json` by each file’s formatted net reduction from its base.
  Stage both new modules and run `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default`
  at the root. Link this plan in `docs/backlog.md` with the extraction. Run `finish-branch` and land
  after required CI passes on the current head.

The wide overview replaces 56 lines of the Floor template with `${floorTableCardStyles}` and adds
`floorOverviewStyles` after `floorMapStyles`. If it lands first, move the resulting inline template
with its card-style import and keep the overview slot. If this split lands first, apply the card
extraction inside `till-floor-screen-styles.ts` on the overview rebase and put the card-style import
there. Keep the overview’s Shell edits. Whichever lands second remeasures both files and updates any
cap changes for that PR against its new base. [Wide overview #5122](https://github.com/clintongormley/waitron/pull/5122)

If the status badge PR lands first, move the Floor stylesheet with its `.badge.forgotten` deletion.
If this split lands first, tell the watcher where Lane C’s deletion now belongs. Keep other cap rows
as on main. [Status badge #5034](https://github.com/clintongormley/waitron/pull/5034)

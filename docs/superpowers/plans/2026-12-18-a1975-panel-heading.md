# A1975 · One heading size for till panels

## Reuse search

`rg 'data-danger-title|dangerPanelStyles|titleSize' apps/till/src packages/ui/src`
found one size for the title and icon alignment in `packages/ui/src/danger-panel.ts`.
Both the shared first read and `components/wt-banner.ts` use it. Extend that size
and remove the three till overrides. The Dashboard keeps the existing 15 px default.

- **Current design** — DESIGN.md, Can't reach the box (till §7.17 and §9.11,
  frame cf phone 4, owner 27 Nov 2026), Couldn't load (one panel, owner 7 Dec),
  A1975 PR 6 (t1, owner 9 Dec). The watcher requested 16 px across the till
  on 17 Dec at 22:25 after Lane P's third read of #6381.
- **Pieces used** — keep the panel, icon, words and retry button in
  `danger-panel.ts`, `components/wt-banner.ts` and `first-read-notice.ts` in
  `packages/ui/src`. Keep the till's own strip and Counter markup.

## One change

Staff see a 16 px heading whichever till screen reports a failed read or lost
connection. Keep the actions and floating refusal text unchanged. Keep the
panel wording except for the two messages the watcher specified on 18 December
2026 at 01:33 in lane G’s questions.md. In every language, use the equivalent
of “The receipt printers could not be loaded.” and “The order lists could not
be refreshed.”

- [ ] In `apps/till/src/till-app.phone-notices.layout.test.ts`, measure the page
  connection banner inside the app. Expect 16 px and see 15 before the fix.
- [ ] Let the shared title size read `--wt-danger-title-size` with its current
  calculation as fallback. Set it on the till host in `till-app-layout-styles.ts`
  using the existing 16 px WINDOW_BUTTON_FONT_SIZE calculation from window-button-size.ts. Remove the local sizes in
  `till-app-styles.ts`, `widgets/first-read-notice.ts` and `widgets/main-server-strip.ts`.
- [ ] Run the layout test and both widgets' matching tests with Vitest in the till.
  Share the exported host declaration with standalone fixtures to keep their 16 px checks.
  Run UI's `danger-panel.test.ts` and `components/wt-banner.test.ts` for the default.
- [ ] Update `docs/developers/shared-pieces.md`, `design-system.md` and
  `docs/backlog.md`. Check both floor failures, both lock panels (including the stop screen), connection
  page and strip, Counter refresh, Give money back receipt failure, clock-in, account visit, device settings and the receipt-printer notice at 390 and
  1024, English and Spanish, both themes. Post READY FOR LANE P. Wait for Lane P to pass these pictures and for green CI before merging. The PR’s Design rule change line gives Lane P the 16 px till heading and unchanged Dashboard default for DESIGN.md.

Estimate 20 production lines changed and 25 test lines. One pull request.

## Watcher changes, 18 December 2026 at 00:58

This replaces the standalone fixture sentence in the third step. Remove the two standalone size checks.
Check 16 px in the app on Counter refresh and the connection banner. Beside the shared
15 px default test, check a custom size on the title and icon.

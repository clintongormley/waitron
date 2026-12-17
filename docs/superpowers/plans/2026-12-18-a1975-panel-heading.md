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
connection. Keep the words, actions, floating refusals and full-screen stop as drawn.

- [ ] In `apps/till/src/till-app.phone-notices.layout.test.ts`, measure the page
  connection banner inside the app. Expect 16 px and see 15 before the fix.
- [ ] Let the shared title size read `--wt-danger-title-size` with its current
  calculation as fallback. Set it on the till host in `till-app-layout-styles.ts`
  using the existing 16 px control size. Remove the local sizes in
  `till-app-styles.ts`, `widgets/first-read-notice.ts` and `widgets/main-server-strip.ts`.
- [ ] Run the layout test and both widgets' matching tests with Vitest in the till.
  Give standalone fixtures the real till host styles so their 16 px checks remain.
  Run UI's `danger-panel.test.ts` and `components/wt-banner.test.ts` for the default.
- [ ] Update `docs/developers/shared-pieces.md`, `design-system.md` and
  `docs/backlog.md`. Check the floor's two failures, both lock panels, connection
  page and strip, Counter refresh and Give money back receipt failure at 390 and
  1024, English and Spanish, both themes. Send the pictures to Lane P before landing.

Estimate 20 production lines changed and 25 test lines. One pull request.

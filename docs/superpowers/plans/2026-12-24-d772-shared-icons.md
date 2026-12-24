# D772 · Share six icons with Cloud

## Reuse search

- `rg -n 'account-person|hamburger|download|warning' apps/dashboard/src/icons.ts` found the four
  Dashboard drawings at lines 24, 22, 29 and 47. Keep `account-person` distinct from `person`.
- `rg -n 'menu-retry|chevron-right' packages/{ui,ui-core}/src/components/wt-icon.ts` found both
  in `ui` at lines 103 and 172. Use `menu-retry` for refresh and `chevron-right` for the right arrow.
  Keep the distinct menu-download, menu-report and menu-account paths unchanged.

## Current design

The owner chose Cloud’s round four drawing on 24 Dec at 15:55 (D772 question 1513, “Yes, without usage figures (Recommended)”). At 17:48 the watcher asked for
these six marks for the restaurant page in one Waitron pull request. Keep the Dashboard shell
as drawn (`DESIGN.md` → Current drawings → Dashboard, `shots/nav-a1606-1-…` to `-10-…`,
approved 26 Nov). No visible change.

## Pieces used

`packages/ui-core/src/components/wt-icon.ts` already looks up each name in a map and draws
its 16 × 16 SVG path. Core’s `src/index.ts:8` re-exports it. Both export maps in `package.json`
include `./components/wt-icon`. The `ui` module re-exports the same component and Dashboard
registers its own icons in `src/main.ts:31`. No new exports, aliases or registration calls.

## One Waitron pull request

- [ ] In core’s `wt-icon.test.ts`, add “draws the original %s path without app registration”.
  Mount each name with core alone and compare the rendered path’s `d` with its exact value
  from the files above. Run one file at a time. Use `pnpm --filter @waitron/ui-core exec vitest run --maxWorkers=2 src/components/wt-icon.test.ts`
  and watch all six fail on missing paths.
- [ ] Move the six strings unchanged into core’s map. Remove the four
  entries from `DASHBOARD_ICONS`, `menu-retry` from `MENU_ICONS` and `chevron-right` from
  `ui`’s second registration. Remove the identical hamburger from the till. List all built-in
  names under `wt-icon` in both developer guides below.
  Keep the Google Material Symbols Apache-2.0 credit beside account-person and menu-retry
  in a `/*!` comment. Run `pnpm --filter @waitron/ui-core build` and check for the credit
  in the emitted JavaScript with `rg "Material Symbols" packages/ui-core/dist -g "*.js"`.
- [ ] In `ui`’s `wt-icon.test.ts`, keep “lists every menu icon” checking the remaining local keys.
  Move `menu-retry` from ICONS to “registers the shared %s icon” alongside `chevron-right`.
  In Dashboard’s `icons.test.ts`, check “the four shared icons still draw after Dashboard
  registration” by reading each rendered path after `registerIcons(DASHBOARD_ICONS)`.
- [ ] Rerun the core command, then repeat with `@waitron/ui` and with `@waitron/dashboard`
  using `src/icons.test.ts` for Dashboard. Run `src/dropdown-icons.test.ts` in `@waitron/till`. Check pass counts. After landing, record the
  published `@waitron-io/ui-core` version for Cloud. Leave the dependency update and page to Cloud.

Expect about 20 added product lines and 40 test lines.

```
Land-check:
product: 12-28
tests: 25-55
files:
- docs/superpowers/plans/2026-12-24-d772-shared-icons.md
- apps/dashboard/src/icons.ts
- apps/till/src/till-app-icons.ts
- apps/dashboard/src/icons.test.ts
- packages/ui/src/components/wt-icon.ts
- packages/ui/src/components/wt-icon.test.ts
- packages/ui-core/src/components/wt-icon.ts
- packages/ui-core/src/components/wt-icon.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

# A1849 shared parent link

Managers can return from Menus, Set menus and Device profiles editors through the same kind of link. The watcher queued this cut on 8 Dec 2026 at 17:10. One PR covers the three parent links. Other subpages, wide tables, form controls and till picker ordering are separate work.

## Current design

- **Device profiles, owner 4 Dec 2026.** The `caps`, `equip` and `kitchen` frames show a plain underlined link above the title. `add` shows the chooser. A1849 §7 F28 removes the chevron and F31 sets a 44 px tap target. [Current drawings](../../../DESIGN.md#current-drawings) · [A1849 §7](../specs/2026-12-04-a1849-device-profiles-redesign-design.md#7-smaller-fixes-on-this-page-f24-f27-f28-f31)
- **Menu editor, owner 24 Nov 2026.** `menu-editor-mock-{6,7,9}.png` shows **Menus › Casa Delgado** at list-heading height. Decision 1 applies that row to Set menus by the spec writer’s call. The older A335 two-line heading gives way here. [Menu editor decision 1](../specs/2026-11-24-menu-editor-redesign-design.md#1-the-heading) · [Sub-page heading rule](../../../DESIGN.md#sub-page-heading)
- The watcher cleared this plan on 10 Dec at 20:59 after Claude’s plan review. Keep the existing menu typography and `›` beside the title, outside the link’s navigation landmark. Keep the Device profiles link above the title. Use the same 44 px minimum link height for all three.

## Pieces used

- Reuse the Device profiles anchor, named navigation landmark and tap-target styles from `screens/device-profiles-screen.ts`, the two menu editors’ `screens/menu-editor-heading.ts`, and `leftToBrowser` in `navigation.ts`. The menu heading keeps its title, status and actions. `rg -ni 'parent.?link|breadcrumb|sub.?page.?heading|menu.?path|titleRowStyles'` across the UI catalogues and Dashboard and UI sources found no shared dashboard parent link. `menu-path.ts` draws the till’s path through sections and `title-row.ts` arranges a title and an action.

## Build and verify

- [ ] In `menus-screen.heading.test.ts` and `set-menus-screen.test.ts`, check the named navigation has only the link label, with `›` still visible beside it and hidden from assistive technology. See the assertion fail while `›` sits inside the landmark. Check the existing text sizes and the shared tap size. Preserve destination, underlining, heading height and alignment checks. Cover the profile Add chooser and editor in `device-profiles-screen.test.ts`.
- [ ] Extract `parentLink` and scoped `parentLinkStyles` to `widgets/parent-link.ts` for `#profileBreadcrumb()` and `menuEditorHeading()`. Reuse `--wt-color-primary-text` and `--wt-tap-min`. Keep the Menus-only font rule on the link and its separator. Keep the test hooks, localized landmark names and destinations. `captureAppLinks` handles ordinary clicks through the dashboard guard. Keep existing callbacks as fallbacks where the shell is absent, using `leftToBrowser` for native modified and middle clicks.
- [ ] In `dashboard-app.unsaved-changes.test.ts`, use the existing Menus fixture and the rendered parent link to prove Keep retains a dirty draft and Discard returns to `/menus`. Rerun the named files with `pnpm --filter @waitron/dashboard exec vitest run`. Include `menus-screen.heading.a11y.test.ts`, `device-profiles-screen.a11y.test.ts`, the Device profiles and Set menus draft-return cases, and the Menus `data-test="back"` case.
- [ ] Review before/after pictures of the three editors and profile Add at 390 and 1440 px, in English and Spanish and both themes. Check focus, tap size, long titles and Menus with publishing actions. Index the pictures in the PR and stop for the watcher if the appearance differs. Document the helper in `shared-pieces.md` and `design-system.md`. Remove this cut’s sentence from `docs/backlog.md`.

Estimate 35–55 added product lines and 25–45 added test lines, plus the catalogue and backlog edits.

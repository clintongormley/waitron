# A1844 · Lane H · Open Rename for a saved Floor plans set

## Reuse search

From `packages/venue-service/src/dashboard/` (local files below).

- `rg -n 'actions\(|rename-set|watchFloorPlanSets|commitSubmitted' floor-plans-screen.ts`
  — **Extend** the grid and phone rows’ shared menu (435, 479, 588). Reuse the live list.
  Leave the zone editor at `/floor-plan` alone.
- `rg -n 'itemEditLink|DialogEntryHistory|UrlStateController|blocksNavigation' periods-list.ts prep-stations-screen.ts index.ts`
  — **Reuse** the local URL configuration and Prep stations’ pending Save promise.
- `rg 'ItemAddress|#rename' apps/dashboard/src/screens` — follow Menus Rename. Move
  `item-address.ts` and its test to `packages/ui/src` beside DialogEntryHistory.
  Update Menus, Staff and Access roles imports. Use a local path configuration in the test.
  Skip `navigation.ts`. `apps/dashboard/src/dashboard-app.ts:2754–2761` preserves module addresses.

## Current design

[Current drawings](../../../DESIGN.md#current-drawings) · The owner approved [Floor plans §3](../specs/2026-11-29-floor-plans-design.md)
on 29 Nov 2026 (f1–f6, menu f2) and [A1844 §2](../specs/2026-12-04-items-open-as-links-design.md)
in words on 4 Dec. The 7 and 11 Dec [phone rows](../../../DESIGN.md#list-rows) replace f3.
The [rollout](2026-12-04-d-a1844-dashboard-item-links.md) does not list Floor plans. Apply the general
edit rule only to ⋮ → Rename… on saved sets. Keep zones expanding in place.
Copy and Add set create sets and stay buttons. Keep the look, Make default and Delete.

## Pieces used by file

- `floor-plans-screen.ts` keeps `PhoneRowLayout`, `wt-data-table` and `wt-row-actions`.
  Use `packages/ui/src/{item-edit-link,url-state,dialog-entry-history,list-refusal-actions}.ts` unchanged.
- `floor-plan-set-dialog.ts` keeps the name field, `draftScopeFor`, `beforeClose` and `commitSubmitted()`.

## Build and tests by layer

Watch each new check fail first, then rerun the whole file.

1. **Menu** · In `floor-plans-screen.test.ts` include anchors in `menuItems`. Keep order and
   PATCH/POST assertions. At both widths check one `rename-set` link per set. At `floor-plans-screen.ts:588`
   use `itemEditLink`, `menu-rename`, `floor_plans.rename` and `encodePathSegment` for
   `/floor-plans/rename/<setId>`. Click or Enter opens Rename in place after one guarded push.
   Check one push. Shared link tests own modified clicks, drag and long press.
2. **Address** · Use `new ItemAddress(url, "floor-plans", "rename")`. After the list loads,
   open the addressed set across departments. Preserve edits on refresh. Clear the Rename
   address if another window is open. For an invalid link, return to the list keeping query and
   fragment and show one dismissible floating refusal below the headings. Reuse #6372’s
   ListRefusalActions and leave its Make default errors beside the action. Both refusals share one actionError so each replaces the other. Test this, direct opening
   and each refusal. Use these strings in `strings.ts` with Galician equivalents.
   - Deleted, reuse `floor_plans.set_gone` — “This set no longer exists.” / “Este conjunto ya no existe.”
   - No table-service zones — “This department has no table-service zones.” / “Este departamento no tiene zonas con servicio en mesa.”
   - Viewer — “You don't have permission to rename this set.” / “No tienes permiso para cambiar el nombre de este conjunto.”
3. **Navigation** · Wire the pending Rename save through `index.ts` with a screen ref.
   Test forwarding in `index.test.ts`. Close through ItemAddress after Cancel or successful
   Save once the draft unregisters. Let shared history tests cover Back versus replacement.
   In `apps/dashboard/src/dashboard-app.unsaved-changes.test.ts` mirror Menus’ two cases
   for Back during Save and Keep, Discard and Forward with a changed name.
   Document ItemAddress in shared-pieces.md and design-system.md.

## Focused checks and screenshots

Run `pnpm --filter @waitron/<package> exec vitest run <files>` for the suites above,
`floor-plans-screen.a11y.test.ts`, `floor-plan-set-dialog.unsaved.test.ts`, and UI’s
`src/{item-edit-link,dialog-entry-history,components/wt-row-actions}.test.ts`.
Keep Lane H’s fiscal gates `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`
and Task 7 gates `apps/server/src/till-api.sell-published.test.ts` (Review Focus 1 and 2)
and `apps/till/src/till-app-menu-refresh.test.ts` green unchanged. Run
`pnpm exec vitest run scripts/product-file-size.test.ts` (screen now 913 lines, keep under 1,000).

Update `apps/server/src/guide/{en,es}/table-service.md#floor-plan-sets` and [A1844](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).
Try Ctrl/Cmd-click, middle-click, right-click → Open in new tab and Copy link. Show the unchanged
source tab, Rename over the list and the refusal in PR screenshots at 390 and 1024 px, English
and Spanish, light and dark. Keep images out of Git.

**Estimate** · One PR. Move 33 product lines and the test, change three imports, add about 60 screen lines and 12 wiring and translation lines. Tests +125–155/−6. Docs +10.

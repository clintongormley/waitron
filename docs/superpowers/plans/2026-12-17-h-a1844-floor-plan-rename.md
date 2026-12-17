# A1844 · Lane H · Open Rename for a saved Floor plans set

## Reuse search

From `packages/venue-service/src/dashboard/` (local files below).

- `rg -n 'actions\(|rename-set|watchFloorPlanSets|commitSubmitted' floor-plans-screen.ts`
  — **Extend** the grid and phone rows’ shared menu (435, 479, 588). Reuse the live list.
  Leave the zone editor at `/floor-plan` alone.
- `rg -n 'itemEditLink|DialogEntryHistory|UrlStateController|blocksNavigation' periods-list.ts prep-stations-screen.ts index.ts`
  — **Follow** Periods for local addresses and Prep stations for Save.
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
   Spy on `pushState`. Check native modified clicks, drag and long press on Rename.
2. **Address** · Put `UrlStateController`, history and lookup in `floor-plans-address.ts`. On paste
   or Forward search all departments by set id after loading. If another dialog is open, wait
   until it closes. Then recheck the current id and open the saved name over Floor plans without pushing. Test delayed
   reads, Retry, refresh preserving edits and Back before data arrives. For a missing set, a department without zones
   or a person without edit access, replace the address with `/floor-plans`, keeping query and fragment.
   Test one dismissible [floating refusal](../../../DESIGN.md#refusal-line) below the headings.
   Use `ListRefusalActions` with the existing department `section` selector. Showing it clears
   `actionError` and vice versa. Keep the existing Make default error style. Reuse `floor_plans.set_gone`
   for deletion. Add unavailable and permission messages in English and Spanish in `strings.ts`.
3. **Guard** · Follow Prep stations in `index.ts:127–129` with `createRef` and `ref`. Return the pending
   save promise from `blocksNavigation` only during Rename, otherwise false. Extend the Floor plans
   case in `index.test.ts:300`.
   In `apps/dashboard/src/dashboard-app.unsaved-changes.test.ts` verify Back → Keep retains edits
   and address, Discard closes once, Forward restores the saved name and Save blocks Back.
   A refusal keeps edits. After Cancel, accepted Escape or committed Save, call
   `DialogEntryHistory.close` once after the draft unregisters. Check Back for a pushed entry,
   replacement for a pasted link and focus on ⋮. Browser Back itself closes only Rename.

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

**Estimate** · Product +80–100/−10 lines (at most 80 net in the screen). Tests +145–185/−6 lines. Docs +6 lines.

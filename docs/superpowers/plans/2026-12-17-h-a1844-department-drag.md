# A1844 · Drag a department link to another tab

## Reuse search

`rg -n 'rowLinkDraggable|tableRowActivator|preventTouchContextMenu|text/uri-list' apps packages`
found a table-wide mouse setting. Only zones have a grip (`departments-list.ts:413–425,614`).
Under `apps/dashboard/src/`, leave `rowLinkDraggable=false` in
`screens/{menus-screen,set-menus-screen}.ts` and `widgets/{product-list,set-menu-dishes,menu-structure-table}.ts`.
Reuse the drag check from `screens/orders-screen.test.ts:822–833`.

## Current design

Drag a department’s main link to another tab. Keep the zone grip and the browser’s link menu
outside it ([5 Dec plan](2026-12-05-d-a1844-department-zone-row-links.md), line 19).
Follow the [4 Dec 2026 spec §§2, 6](../specs/2026-12-04-items-open-as-links-design.md).
The watcher confirmed the spec as the source on 16 Dec at 03:43 and wrote on 17 Dec at
14:49 in Lane H questions.md, “Department row dragging stays open under A1844, as you wrote.”
Keep the [29 Nov wide layout §3](../specs/2026-11-29-departments-and-zones-design.md)
and [7 Dec phone rows](../../../DESIGN.md#list-rows) with the grey department band and zone
grip before the name ([#5837, 12 Dec](../../../DESIGN.md#current-drawings)).

## Pieces used by file

- Extend `rowLinkDraggable` in `packages/ui/src/components/wt-data-table.ts` to accept a
  boolean or a function of the row returning a boolean. At 3,499/3,500 lines
  (`wc -l`, `scripts/product-file-size-limits.json:48`), pass the table and row in place
  of the last three arguments to `tableRowActivator` in both calls. Resolve the setting
  for the main link in that helper in `packages/ui/src/row-activate.ts`. Preserve the
  pinned link beside ⋮, focus, touch menus and standalone links.
- After #6351 lands, change `packages/venue-service/src/dashboard/departments-list.ts`
  to enable native drag only for departments. Keep zone reordering, Edit and routes.
- Document the per-row option in `docs/developers/{shared-pieces,design-system}.md`.
  Add Departments to the tables whose links you can drag to another tab and remove the
  department drag follow-up from [A1844](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).
  No guide or layout changes.

## Test first

After review and watcher clearance, watch each check fail, change that layer and
rerun to green with `pnpm --filter @waitron/<package> exec vitest run src/<file>`.

1. **“Drag follows the row setting”** in `packages/ui/src/components/wt-data-table.head-and-cells.test.ts`.
   In flat and tree lists check the primary links on two rows with opposite settings.
   Initially the false row still drags. Retain the boolean and pinned focus cases.
   Rerun `packages/ui/src/row-activate.test.ts`.
2. **“Drag a department without opening it”** in `packages/venue-service/src/dashboard/departments-list.test.ts`.
   In the existing row test (lines 776–777), expect d2 to be draggable and keep z1 false.
   At one width, drag d2’s link onto itself with
   `userEvent.dragAndDrop` from (8,12) to (32,12). Initially no URL arrives.
   Expect `dragstart`’s `text/uri-list` to equal the origin plus `/venue-operations/department/d2`
   and zero opens. Check that moving 2 px opens d2 once. In Chromium 160 on macOS,
   both d2 and a plain link clicked at 2 px and started dragging at 3 px
   (Lane H `receipts/a1844-department-drag/{trace2,native.log}`, watcher clearance
   17 Dec at 16:48). Keep the ordinary click’s exact opener. Rerun `departments-zones-drag.test.ts`
   for grip moves and #6351’s 3 and 10 px zone clicks.

Run `pnpm exec vitest run scripts/product-file-size.test.ts`. Include one screenshot of the list
in the PR. The layout stays the same, so the watcher waived Lane P review on 17 Dec at 16:04.

**Estimate** · 10–18 production lines and 30–45 test lines added.

# A1844 · Open a course in another tab while editing a product

## Reuse search

At `466a419d46` (#6434), `rg -n '\.rowClick=|\.rowHref=|rowActivate\(' apps/dashboard/src packages -g '*.ts' -g '!*.test.ts'`
found a gap in the [rollout](2026-12-04-d-a1844-dashboard-item-links.md).
The 31 `.rowClick=` and 31 `.rowHref=` bindings match by file. The gap is in a plain table.
Dashboard paths below start in `apps/dashboard/src/`.

- `rg -n 'dashboard-course-list|courseMenuLink|courseAddress' apps/dashboard/src` found
  `widgets/product-editor-dialog.ts:579` supplies only the API. Without an address controller,
  `widgets/course-list.ts:614–625,699–710` draws buttons for both the row and **Rename**.
  The [Courses plan](2026-12-07-h-a1844-course-links.md) deferred the embedded list.
- Reuse `screens/courses-address.ts` unchanged. As with [attached lists](2026-12-07-h-a1844-attached-modifier-links.md),
  a plain click edits in place. A new tab opens **Courses** with that name ready to edit.
  Keep inline Rename in the same history entry (`screens/courses-address.ts:38–41`).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Courses `list`, `open`, `phone`
  and [A1650 §§4, 5.1](../specs/2026-11-28-a1650-table-warnings-design.md) (owner, 28 Nov 2026).
  No separate drawing is listed for the embedded window. Keep its shorter list as on main.
- [A1844 §§2, 4.1, 4.4, 5–6](../specs/2026-12-04-items-open-as-links-design.md)
  (owner, 4 Dec 2026, in words). Keep the row, menu, focus ring and formats unchanged.

## Pieces used

- `widgets/{course-list,product-editor-dialog}.ts` keep the table and window. Keep
  `widgets/{first-list-read,dashboard-read-notice}.ts` for loading and failed reads.
- In `packages/ui/src/` reuse `{row-activate,item-edit-link,reorder-table}.ts` for links and grips,
  `{empty-read-message,list-refusal-actions}.ts` for messages and
  `components/wt-{modal,row-actions,input,help-tooltip,button,form-actions,delete-dialog}.ts`.

## One pull request

1. **Red** · In `screens/products-screen.test.ts` add “Rename stays over the unsaved product”.
   Use `openCourses(courseApi(), "k1")`. Expect k2’s named row link and a ⋮ Rename link to
   `/courses/course/k2`, both non-draggable. Use `userEvent.dragAndDrop` as in
   `screens/courses-screen.test.ts:125` with 3 px movement. Expect one focused **Main dishes**
   field and no move. Escape, then reopen from ⋮. Check the URL and **Unsaved croquettes**
   stay unchanged and k1 stays selected. Replace line 3313’s no-links check with both saved
   destinations. Count both `a[href]` and `wt-button` at 3287–3289, keeping Rename before Delete and the slow Done checks.
2. In `widgets/course-list.test.ts` count buttons and links together. Expect one focusable
   Rename link in the name cell and `rename-c2` in the menu. Retain grip moves, Enter,
   focus return and read-only coverage.
   Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/products-screen.test.ts src/widgets/course-list.test.ts`.
   See the new assertions fail on missing anchors before editing production code.
3. **Green** · In `widgets/course-list.ts` use `rowActivate` with `courseAddress("course", id)`
   and `courseMenuLink("course", id, …)` for every editable saved course. Share one callback
   choosing `address.rename` on Courses and `#open` locally. Keep `draggable: false` as on
   standalone Courses. Only the grip starts a move (`packages/ui/src/reorder-table.ts:285–297`),
   so keep the phone link menu. Keep the existing refusal for a read-only destination
   (`widgets/course-list.ts:227–233`, A1844 §4.3). Saving requires `venue.configure`
   (`apps/server/src/management-courses-routes.ts:124`, `management-request-fields.ts:41`).
   Leave Add, Delete, Done, customer names, permissions, Modules, Appearance and Translations alone.
4. Rerun to green with `src/screens/courses-screen.test.ts` for copied Rename and refusals,
   `src/screens/products-screen.a11y.test.ts` and `src/widgets/course-list.a11y.test.ts`.
   Update `apps/server/src/guide/{en,es}/products.md#course` and [A1844](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).

**PR pictures** · Show **Edit courses…** beside the new tab in the PR.
Check English and Spanish, light and dark, at 390 and 1024 px. Keep pictures out of Git.
Try Ctrl/Cmd-click, middle-click, right-click → Copy link and phone hold. Check the draft stays open.

**Estimate** · Product +10–15/−18–25 lines. Tests +45–65/−12–20. Guides and backlog +4–8.

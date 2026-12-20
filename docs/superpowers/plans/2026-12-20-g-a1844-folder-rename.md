# A1844 · Lane G · Link to Rename in the Products tree

## Reuse search

[Rollout](2026-12-04-d-a1844-dashboard-item-links.md) · From `apps/dashboard/src/` at `d1f0cd9d15`.

- `rg -n 'rename-folder|#saveName|#revealNameBox' widgets/product-{list,browser}.ts`
  found the button (1407) and listener (1103). Extend both. Keep focus, selection and save.
- `rg -n 'rename\(|#history.accept|productAddress' screens/{courses-address,products-screen}.ts navigation.ts`
  found [Courses’ inline Rename](2026-12-18-g-a1844-embedded-course-links.md). Follow its history rule
  and Products’ category suffix. Keep window history in `screens/products-editor-history.ts`.
  Use [ItemAddress](../../developers/shared-pieces.md) for the id and matching clear (watcher, 20 Dec 03:39).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · `shots/products-mock-b2-tree.png` and
  [Products §§1–2, 7](../specs/2026-11-24-products-list-redesign-design.md), owner, 24 Nov 2026.
  Phones follow `products-today-vs-rows.png` (right half, 7 Dec) and [Tree counts](../../../DESIGN.md#list-rows) (8 Dec, built 10 Dec).
- [A1844 §§2, 4.3–4.4, 6](../specs/2026-12-04-items-open-as-links-design.md), owner, 4 Dec 2026, in words. Keep the look and formats.

## Pieces used by file

Keep `packages/ui/src/components/wt-{data-table,data-table-phone-row,row-actions,input,button}.ts`
for rows, counts, ⋮, names and actions, `widgets/category-color-form.ts` for colour and
`packages/ui/src/{item-edit-link,url-state,list-refusal-actions}.ts` for links, addresses and notices.

## Smallest outcome and edits

The rollout does not list folders. Rename edits a saved item under §4.4, like Courses.
Open **Products → Tree → ⋮ → Rename** in place or in a new tab with the name selected.
The colour square opens a separate chooser and stays for a later slice. Keep row toggles,
dragging, other actions and product and variant editors unchanged.

1. Add `rename-folder` before `category` in `navigation.ts`. Use `encodePathSegment` for
   `/products/rename-folder/<id>[/category/<context>]`. Use `itemEditLink` with the same icon,
   label and test id in `widgets/product-list.ts` (1,717/1,750 lines). Keep native drag and
   long press. Tree drag skips ⋮ (357–363).
2. In `screens/products-screen.ts` read Rename before the early return from history handling.
   Product and New take precedence. Pass the id and callback to `widgets/product-browser.ts`.
   Follow `courses-address.ts:39` for an inline field. Replace via `#url.write`, preserving
   category, query and fragment. D2.1 gives windows a Back step. Here Back follows the
   previous address and removing the field must not save. Clear Rename when choosing
   Products in the side menu (`dashboard-app.ts`, alongside Menus).
3. Keep the existing Products access check and Retry. Rename has no separate permission.
   After a successful load clear a missing target and show `#showError("category.not_found")`.
   Extend the category switch in `product-browser.ts:254` to reveal Tree once without
   changing the saved view. Keep typing through refresh and refusal.
4. Keep Enter and blur saves and the draft identity check (937). Clear only the matching
   Rename on success, Escape, blank submission, Add category or switching to List.
   Extract just request construction into `widgets/category-form.ts` to fit 1,241/1,250 lines.

## Focused tests and size

Run `pnpm --filter @waitron/dashboard exec vitest run src/<file>` red first, then each full file.
Name each layer’s responsibility at the top of its test file. Leave Ctrl-, Cmd- and middle-click to `itemEditLink` tests.

- `navigation.test.ts` — round-trip distinct encoded ids.
- `widgets/product-list.test.ts` — exact link and menu order, ⋮ closes, keep the 3 px click check.
- `screens/products-screen.test.ts` — nested selection from List, missing item and retry,
  Back with edits makes no updateCategory call, Forward reopens, no push.
- `widgets/product-browser.test.ts` — a late save preserves the next Rename address.
- `dashboard-app.unsaved-changes.test.ts` — choosing Products clears Rename.

Run `pnpm exec vitest run scripts/product-file-size.test.ts`. Update `apps/server/src/guide/{en,es}/products.md#category`
and A1844 in `docs/backlog{,/dashboard}.md`. Try Ctrl/Cmd-click, middle-click, right-click and Copy link.
Show Rename and the deleted-folder notice at 390 and 1440 px in one language and theme. Keep pictures out of Git.

**Estimate** · Production +60–85/−15–25 lines. Tests +95–135 lines. Docs +6–10 lines outside this plan.

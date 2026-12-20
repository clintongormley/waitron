# A1844 · Lane G · Link to Rename in the Products tree

## Reuse search

[Rollout](2026-12-04-d-a1844-dashboard-item-links.md) · From `apps/dashboard/src/` at `d1f0cd9d15`.

- `rg -n 'rename-folder|#saveName|#revealNameBox' widgets/product-{list,browser}.ts`
  found the button (1407) and listener (1103). Extend both. Keep focus, selection and save.
- `rg -n 'rename\(|#history.accept|productAddress' screens/{courses-address,products-screen}.ts navigation.ts`
  found [Courses’ inline Rename](2026-12-18-g-a1844-embedded-course-links.md). Follow its history rule
  and Products’ category suffix. Skip `screens/products-editor-history.ts` and
  [ItemAddress](../../developers/shared-pieces.md), which handle windows.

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

Only **Products → Tree → saved category → ⋮ → Rename** changes. Open the same inline field
here or in a new tab. Keep row toggles, dragging, other actions and product and variant editors unchanged.

1. In `navigation.ts` add `rename-folder` before `category` under `dashboardPath.children.products`.
   Use `encodePathSegment` for `/products/rename-folder/<id>[/category/<context>]`.
   In `widgets/product-list.ts` use `itemEditLink` with the existing icon, label and test id.
   Keep native drag and long press. Tree drag skips ⋮ (357–363).
2. In `screens/products-screen.ts` read Rename before `#history.accept` can return early.
   Product and New take precedence. Pass the id and callback to `widgets/product-browser.ts`.
   Click or Enter replaces the address via `#url.write`, preserving category, query and fragment.
   Back follows the previous address without saving on field removal.
3. On paste or Forward wait for Products and categories. Keep the address through Retry.
   If the category is missing, show `#showError("category.not_found")`. If access is denied,
   keep the permission message. In either case remove only Rename from the address.
4. In the browser widget open Tree even from List. Reveal the nested field once. Keep edits
   through refresh and refusal. Enter or blur saves once. Clear only the matching Rename on
   success, Escape, blank submission, Add category or switching to List. Check draft identity
   on late replies. Move the save request to `widgets/category-form.ts` to fit the 1,250-line
   limit (`wc -l widgets/product-browser.ts` gives 1,241).

## Focused tests and size

Run `pnpm --filter @waitron/dashboard exec vitest run src/<file>`. Watch each new check fail first, then rerun the file.

- `navigation.test.ts` — “Rename preserves a different encoded category”.
- `widgets/product-list.test.ts` — “Rename links once and closes ⋮”. Check the exact address, menu order and existing 3 px click on a draggable row.
- `screens/products-screen.test.ts` — “Copied Rename selects a nested name”, “Back and Forward without a push”, “Missing, denied and retryable reads”.
- `widgets/product-browser.test.ts` — “A late save leaves the next name open”. Keep colour, blur, Escape and refusal checks.

Run `pnpm exec vitest run scripts/product-file-size.test.ts`. Update `apps/server/src/guide/{en,es}/products.md#category`
and A1844 in `docs/backlog{,/dashboard}.md`. Try Ctrl/Cmd-click, middle-click, right-click and Copy link.
Show both tabs in PR screenshots at 390 and 1440 px. Keep pictures out of Git.

**Estimate** · Production +60–85/−15–25 lines. Tests +95–135 lines.

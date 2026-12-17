# A1844 · Open a product from Used by in Extras and Options

## Reuse search

`rg -n 'list-usage|productAddress|wt-edit-product|rowLinkColumn' apps/dashboard/src packages/ui/src`
found both pages sharing `screens/modifiers-screen.ts:716–745`. Rows carry the product id
and staff name. Follow `screens/units-screen.ts:603–611,639,897–899` under `apps/dashboard/src/`.

Extend `navigation.ts` beside `productAddress` with one shared `wt-edit-product` sender.
Use it in `screens/units-screen.ts`, `widgets/menu-publish-warnings.ts`,
`widgets/content-translations-dialog.ts` and Used by. Leave `widgets/menu-structure-table.ts`
alone because its message also carries a path and sometimes an image field.

## Current design

Keep the compact [Used by window, §3.5](../specs/2026-11-28-extras-and-options-pages.md)
and [current drawings](../../../DESIGN.md#current-drawings) for Extras and Options (28 Nov 2026)
and Products (24 Nov). The owner agreed to [A1844 §2](../specs/2026-12-04-items-open-as-links-design.md)
in words on 4 Dec. Limit this [rollout](2026-12-04-d-a1844-dashboard-item-links.md) to product names inside Used by.
Follow [List rows](../../../DESIGN.md#list-rows) for whole-row clicks (3 Dec), phone rows
(7 Dec and #5859), the › (11 Dec) and row height (12 Dec). Product names here are plain text today.
The queue extends the link rule to them. An ordinary click would open Products for the
first time from this window. The watcher cleared this reading of D2.6 on 17 Dec at 04:19.

## Pieces used by file

- `dashboard-app.ts` passes `#canOpenScreen("products")` as `canEditProducts` (default false).
  Extras and Options require `menu.manage`. Products uses `venue.view` (`access-rule.ts`).
- In `screens/modifiers-screen.ts#renderUsage`, keep `packages/ui/src/components/wt-data-table.ts`.
  Keep the table on phones too. Without Products access keep plain names. With access, add the link and ›.
  Set `rowHref` from `navigation.ts`’s `productAddress(entry.id)` and `rowClickLabel` to the translated
  Edit and name. Append `rowLinkColumn(t("action.edit"))` from `packages/ui/src/row-activate.ts`.
  Have `rowClick` send one bubbling, composed `wt-edit-product` with `{ productId }` as Units does.
  The existing `dashboard-app.ts#onEditProduct` rechecks access and navigates. Leave it unchanged.

## One pull request

After Claude’s review and watcher clearance, watch the new link tests fail, then pass with
`pnpm --filter @waitron/dashboard exec vitest run src/screens/modifiers-screen.test.ts src/dashboard-app.test.ts`.

1. `screens/modifiers-screen.test.ts` · **“Each Used by product has one keyboard stop”**.
   On both pages check the name and › share `/products/product/p%2F1` for `p/1`. Enter sends
   one edit. Keep search, sort, empty, retry and Edit list checks.
   In `screens/modifiers-screen.a11y.test.ts` enable access and await the link in **“accessible %s detail modal”**.
2. `dashboard-app.test.ts` · **“Back returns to Used by”**. From each count, click a product.
   Expect one `pushState` to Products with its editor open. Back restores the same
   `/extras/list/e1/view/used-by` or `/options/list/o1/view/used-by` window. Back again closes it.
   Mention in the PR that Close after Back replaces the restored address with the library address
   because the new screen did not create that history entry (`DialogEntryHistory.close`).
   **“Menu access alone keeps product names plain”** checks both pages retain searchable names
   without a link, button, › or editor request. Keep both Name-only column assertions for this case.
3. Apply the same Products access check to Units if small (about 30 lines including its test
   in `screens/units-screen.test.ts`). Otherwise add it to the A1844 backlog entry.
4. Rerun the accessibility suite, copied and stale addresses in `screens/products-screen.test.ts`,
   guarded navigation in `dashboard-app.unsaved-changes.test.ts`, `scripts/product-file-size.test.ts` and
   [Lane H’s unchanged fiscal and menu checks](2026-12-17-h-a1844-used-by.md#one-pull-request). Update
   `apps/server/src/guide/{en,es}/modifiers.md#used-by` and [A1844](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).

**Lane P and PR screenshots.** For both pages at 390 and 1024 px, English and Spanish,
light and dark, show Used by still open and the editor over Products in the new tab.
Close there leaves Products. Show the plain click and Back too. Try Ctrl/Cmd-click, middle-click, right-click, Copy link,
native drag and long press. Keep pictures out of Git.

**Estimate.** About +80/−55 code and +110/−0 test lines, plus the optional Units fix. At 982/1,000 lines (`wc -l`),
move only the table and name column to `screens/modifier-usage-table.ts` (about
35 lines moved). Leave counts, Delete previews, editors, permissions, APIs, shared controls
and other mentions unchanged.

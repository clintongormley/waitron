# A2739 part 1 · Correct allergens and diets from Edit product

## Reuse search

`rg -l 'waitingDeclarationMenus|correctLiveDeclarations|liveDeclarations|wt-banner' apps packages docs/developers`
found Save’s comparison to extend, its question and kitchen update to keep.
Reuse Products’ strip layout. Its count includes unrelated edits.

- **Current design** — [§1](../specs/2026-12-31-a2739-simpler-live-menu-design.md#1-allergens-and-diets-leave-the-patch-window) and [frames 01–03 and question 04](../../design/dashboard-menus.md#current-drawings), both approved 31 Dec 2026. Match `mockups/2026-12-31-old-allergens-line/design.md`.
- **Pieces used** — `packages/ui-core/src/components/wt-{modal,banner,button,dialog,form-actions}.ts` for editor, warning, actions, question and errors. Reuse `i18n/list.ts`, `packages/ui/src/tick-list.ts` and `widgets/menu-publication-row.ts` for names, ticks and times.

## One pull request

A2735’s `git diff 3455b52771 b4d1504eb5` from its merge base changes separate section requests.
No build dependency. Recheck `menu-api.menu-patch.test.ts:128` for G’s replacement setup on rebase.

Watch each test fail then pass, one suite at a time (`--maxWorkers=2`).

- [ ] **“Save and Update now reach every copy”** in server `menu-api.test.ts` and `declaration-correction.test.ts`.
  Check dishes, variants, extras and set-menu copies, every live menu, ticked schedules only and open-order kitchen slips.
  Share Save’s `declarationMenus` and local times with GET in `menu-products-routes.ts`.
  Extend `waitingDeclarationMenus` in `declaration-correction.ts`. On opening, tick a scheduled version only if its values match all live copies on that menu (`liveDeclarations`). Save compares with the previous product values.
- [ ] **“Disabled action stays visible”** in `wt-banner.test.ts`. Add `action-disabled` for unsaved allergen or diet edits.
  **“Update now keeps my edits”** in `products-screen.test.ts` and `menus-screen.product-editor.unsaved.test.ts`.
  Keep menus outside the draft in `product-editor-dialog.ts`. Call new `product-declarations.ts` from `product-editor.ts` (1,998/2,000 lines).
  Show only for live differences, including variants. Name one or two menus, count three or more. Hide on new products and variant windows.
  Reopen `live-declarations-dialog.ts`. Not now and failures keep the strip. Success clears it.
  Use §1’s shorter failures only from the strip. Both paths show “Nothing else on them changes.” only under live menu names.
- [ ] **After both paths pass**, “Patch cannot change declarations” in `menu-patch-dialog.test.ts` and `menu-api.menu-patch.test.ts`.
  Return `LiveMenu`. Remove declaration controls, scheduled review, `reviewed`, `queued`, `menu_patch.declarations_changed` and unused helpers.
  In `menu-publication.ts` allow declaration writes only from `correctMenuDeclarations`. Keep Reload, `baseVersionId` and renumbering with scheduled dates and content unchanged.
- [ ] Update help, Preview (publish or update from product), all translations, guides, banner docs and A1151.
  Report box and window decision counts before/after. Full review. Lane P checks both themes at 390/1280 including Galician before push.
  `Design rule change:` amber Edit product strip under Page banner and notices.

```
Land-check:
product: 180-370
tests: 280-580
files:
- packages/menu/src/declaration-correction*.ts
- packages/menu/src/menu-patch*.ts
- packages/menu/src/menu-publication.ts
- packages/menu/src/published-declarations.test.ts
- packages/menu/src/errors.ts
- packages/menu/src/index.ts
- apps/server/src/menu-products-routes.ts
- apps/server/src/menu-publishing-routes.ts
- apps/server/src/menu-api-errors.ts
- apps/server/src/menu-api.test.ts
- apps/server/src/menu-api.menu-patch.test.ts
- apps/server/src/declaration-correction.test.ts
- packages/ui-core/src/components/wt-banner*.ts
- apps/dashboard/src/api/catalog-api.ts
- apps/dashboard/src/api/client.ts
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/api/menu-api.ts
- apps/dashboard/src/widgets/product-editor.ts
- apps/dashboard/src/widgets/product-editor-dialog.ts
- apps/dashboard/src/widgets/product-declarations.ts
- apps/dashboard/src/widgets/live-declarations-dialog*.ts
- apps/dashboard/src/widgets/menu-patch*.ts
- apps/dashboard/src/widgets/menu-preview.test.ts
- apps/dashboard/src/screens/products-screen.ts
- apps/dashboard/src/screens/products-screen.test.ts
- apps/dashboard/src/screens/menus-screen.product-editor.unsaved.test.ts
- apps/dashboard/src/dashboard-app.unsaved-changes.test.ts
- apps/dashboard/src/i18n/codes*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/menu-editor*.ts
- apps/dashboard/src/i18n/strings/menu-publishing*.ts
- apps/dashboard/src/i18n/strings/menu-structure*.ts
- apps/server/src/guide/*/products.md
- apps/server/src/guide/*/modifiers.md
- apps/server/src/guide/*/kitchen-service.md
- apps/server/src/guide/*/table-service.md
- docs/developers/products.md
- docs/developers/product-categories.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md
- docs/backlog/menu.md
- docs/superpowers/plans/2026-12-31-a2739-product-allergens.md
```

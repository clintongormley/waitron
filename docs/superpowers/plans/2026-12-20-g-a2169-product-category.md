# A2169 · Keep one product category field

## Reuse search

At `3ced5f5b3f`, repository-wide `git grep -n primaryCategoryId` and `git grep -c primaryCategoryId` found 45 product lines and 288 test or fixture lines. `packages/menu/src/operations.ts:310` adds a copy after spreading the row’s `categoryId`. Keep the original, `nullableId`, `readCategory` and the parent lookup. No separate field list surfaced.

## Finish line

Lane G, F2, one PR. Products and editor requests and replies use only `categoryId`. Variants submit null and display their parent’s category. No visible, database, classification or fiscal change. F2 explicitly includes the editor request rename. Skip compatibility code and tell users to reload open Dashboard tabs before editing products after the update.

**2026-12-20, 20:09 update.** The watcher cleared a refusal for `primaryCategoryId` even when the editor also sends `categoryId`. An older tab can send both. Accepting that request could discard the person’s choice. The parser and its refusal test also retain the old name, as does the developer guide.

## Steps

1. **Watch steps 1–2 fail before editing product code.** Add “Product has one category key” in `packages/shared/src/menu-document/product-types.test.ts`. Use `expectTypeOf` to assert the literal `"primaryCategoryId"` does not extend `keyof Product` and `Product["categoryId"]` equals `string | null`. Require `pnpm --filter @waitron/shared typecheck` to fail on the first assertion. Vitest alone skips type checking.
2. In `packages/menu/src/product-editor-input.test.ts` send only `categoryId` in the fixture and “takes any category as the main one, lower-cased”. Expect a lower-case ID and explicit null. Watch the parser reject the missing old key. In `apps/server/src/menu-api.test.ts` extend “creates one and lists it back” to check the ID and fail explicitly on the extra key in POST and GET results.
3. In Shared’s `product-types.ts` drop the duplicate and stale comment text. Rename the field in `ListedVariant.effective`, `ProductEditorInput` and `InheritedValues`. Update Menu’s `operations.ts` including variants, the `setMainReportingCategory` result in `categories.ts`, `product-editor.ts` reads and writes and `product-editor-input.ts` validation. Keep the existing checks that reject a missing or malformed category ID or a non-null category on a variant with `product.invalid` naming `categoryId`.
4. In Dashboard’s `src/widgets` update `category-form.ts` and `product-{browser,category-delete,editor,editor-dialog,editor-missing-choice,list,list-category}.ts`. Map draft and server errors to `primary`. In `product-editor.test.ts` check that `productEditorField` maps `categoryId` to `primary` and returns null for the retired name. Show `category.not_found` there only for a matching submitted ID. Update `testing/menu-product-fixture.ts`, matching tests, server bodies and test SQL aliases. Collapse duplicate keys while preserving overrides and assertions.
5. Correct `docs/developers/products.md` and `docs/developers/product-categories.md`. Delete only the duplicate-field sentence from each backlog file. Keep the till refusal, fiscal readiness sale and other open work.

## Focused checks

Run `pnpm --filter @waitron/<package> exec vitest run <files>` on every changed suite, including Menu’s `categories`, `product-editor` and `variant-fallback`, Server’s editor round trip and Dashboard’s `products-screen`, `product-editor`, `product-browser` and `product-list`. Verify counts and run `typecheck` for shared, menu, server and dashboard. Repeat the grep. Only this plan and absence checks should remain. Update any fixed cross-package lists in this PR. Use two run-it reviewers, Lane P only for visible changes, then request landing.

Land-check:
product: 35-55
tests: 230-310
files:
- packages/shared/src/menu-document/product-types*.ts
- packages/menu/src/operations.ts
- packages/menu/src/categories*.ts
- packages/menu/src/product-editor*.ts
- packages/menu/src/active-available.test.ts
- packages/menu/src/product-names.db.test.ts
- packages/menu/src/variant*.test.ts
- apps/server/src/menu-api.test.ts
- apps/dashboard/src/api/client.test.ts
- apps/dashboard/src/dashboard-app*.test.ts
- apps/dashboard/src/screens/menus-screen*.test.ts
- apps/dashboard/src/screens/modifiers-screen.test.ts
- apps/dashboard/src/screens/products-screen*.test.ts
- apps/dashboard/src/testing/menu-product-fixture.ts
- apps/dashboard/src/widgets/category-form.ts
- apps/dashboard/src/widgets/product-*.ts
- apps/dashboard/src/widgets/extra-list-form*.test.ts
- apps/dashboard/src/widgets/menu-structure-table.test.ts
- docs/developers/product-categories.md
- docs/developers/products.md
- docs/backlog.md
- docs/backlog/menu.md
- docs/superpowers/plans/2026-12-20-g-a2169-product-category.md

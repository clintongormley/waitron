# A2788 part 6 — Read and check once

## Reuse search

- `rg -n 'setProductVariants|writeProductVariants|listProductVariants' packages/menu/src` found a final variant read whose answer the editor discards. Keep that read for `setProductVariants` alone.
- `rg -n 'applyRouting|screenRouting|setProductCourse|extraOfferUsageForUnitChange|readRequiredProductRows' apps/server/src packages/menu/src` found the second editor read after course assignment and the discarded editor read on unit change. Reuse the course writer and the existing product existence check with scope `"any"`.

## Measurements first

[Design §6](../specs/2027-01-01-a2788-simpler-product-saving-design.md#6-read-and-check-once). Build last. The watcher asked for this plan on 1 January at 20:37 in lane F’s `questions.md`, point 4. Repeat both supplied 2 January measurements after the preceding parts land, before editing. Record the landed commit and grouped SQL.

| Measurement | SELECTs | All statements |
|---|---:|---:|
| Menu alone, 0 variants | 12 | 17 |
| Menu alone, 3 variants | 13 | 22 |
| Menu alone, 10 variants | 13 | 29 |
| Editor PUT, assign or repeat course | 27 | 34 |
| Editor PUT, omit course | 20 | 26 |
| Editor PUT, clear course | 26 | 33 |

The menu figures come from `c1c78062fa` and combined tree `932138716d`. The PUT figures come from `7001de7eef` and include the save. Keep the two measurements separate.

## Scope and checks

The watcher narrowed §6 on 2 January at 03:47 and 04:15 in lane F’s `questions.md`. Build last, once #8299 and #8347 are on main and part 4 is in place. Remove only three reads whose results are discarded. Keep all request checks, the existing writes and their order. Product code must stay the same size or shrink overall.

- [ ] **Variants.** In `product-editor.test.ts`, use `countingReadsOf` from `packages/menu/test/fixtures.ts` on an unchanged three-variant save without a unit or category. Measure the helper’s count on the landed base and first see it fail a limit one lower (the SQL log shows nine product reads). Check the complete draft. In `variants.ts`, move the final list read to `setProductVariants`. Keep the writer’s current-variant read and the editor’s final draft.
- [ ] **Course.** Extend “saves the kitchen course on the editor PUT and reads it back” in `menu-api.test.ts` to cover repeat, omission and clearing alongside rename. In `menu-api.ts` and `menu-products-routes.ts`, pass the existing course writer into `saveProductEditor` in `product-editor.ts`. For create and update, apply a supplied course after settling names and before the final editor read. Keep request validation in place and preserve declaration comparisons and rollback in the transaction. Update “One save, one transaction” in `products.md`.
- [ ] **Unit change.** In `menu-api.test.ts`, first show that a dated rate with an invalid venue time zone prevents the usage answer. Replace the discarded editor read in `menu-products-routes.ts` with `readRequiredProductRows` in `extra-usage.ts`, using scope `"any"`. Require usage without a date lookup. Keep hidden and missing products at `404 product.not_found`, variant access and inherited usage.
- [ ] **Verify.** Run `pnpm --filter @waitron/menu exec vitest run --maxWorkers=2 src/product-editor.test.ts src/variants.db.test.ts src/extra-usage.test.ts` and `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/menu-api.test.ts`. Check the passing counts and the cases for swapping variant names, rollback on an absent course and inherited extras.

In a disposable checkout repeat `probe-product.test.ts` with part 4’s `editor-fields.ts` and no attached lists, then the separate `route.patch` measurement. Against the same inputs on the landed base, target one fewer SELECT and one fewer statement for each menu save and the PUT omitting a course. For assignment, repeat and clearing, target five fewer of each, including four for the repeated editor read. Require identical drafts and matching PUT and GET course values. Measure extra usage separately before and after, requiring fewer reads and statements for the same valid answer. Publish counts in the pull request. Keep probes out of the branch.

Estimate about 25 product lines added and at least as many removed, plus 35 test lines added.

```text
Land-check:
product: 10-40
tests: 15-55
files:
- packages/menu/src/product-editor.ts
- packages/menu/src/variants.ts
- packages/menu/src/extra-usage.ts
- apps/server/src/menu-api.ts
- apps/server/src/menu-products-routes.ts
- packages/menu/src/product-editor.test.ts
- apps/server/src/menu-api.test.ts
- docs/backlog.md
- docs/developers/products.md
- docs/superpowers/plans/2027-01-02-a2788-product-reads.md
```

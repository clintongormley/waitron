# A2788 part 6 — Read and check once

## Reuse search

- `rg -n 'readUpdatedName|patchProduct|resolveUnitAction|assertFamilyNamesFree' packages/menu/src` found the existing product read, unit lookup and family name check. Extend the first read with `customerName` and reuse its result. The name check already accepts stored variants.
- `rg -n 'setProductVariants|writeProductVariants|listProductVariants' packages/menu/src` found a final variant read whose answer the editor discards. Keep that read for `setProductVariants` alone.
- `rg -n 'applyRouting|screenRouting|setProductCourse|extraOfferUsageForUnitChange|readRequiredProductRows' apps/server/src packages/menu/src` found the second editor read after course assignment and the discarded editor read on unit change. Reuse the course writer and the existing product existence check with scope `"any"`.

## Measurements first

[Design §6](../specs/2027-01-01-a2788-simpler-product-saving-design.md#6-read-and-check-once). Build last. Repeat both supplied 2 January measurements after the preceding parts land, before editing. Record the landed commit and grouped SQL.

| Measurement | SELECTs | All statements |
|---|---:|---:|
| Menu alone, 0 variants | 12 | 17 |
| Menu alone, 3 variants | 13 | 22 |
| Menu alone, 10 variants | 13 | 29 |
| Editor PUT, assign or repeat course | 27 | 34 |
| Editor PUT, omit course | 20 | 26 |
| Editor PUT, clear course | 26 | 33 |

The menu figures come from `c1c78062fa` and combined tree `932138716d`. The PUT figures come from `7001de7eef` and include the save. Keep the two measurements separate.

## Implementation and checks

- [ ] **Product and variants.** In `product-editor.test.ts`, use `countingReadsOf` from `packages/menu/test/fixtures.ts` to fail “reduces product-table reads on an unchanged three-variant save”. Set a lower bound on savings from the measured redundant reads and watch it fail first. Check the complete returned draft. Pass the stored row and ordered variants through the editor’s internal writers. Use the resolved unit in the same product write as category and colour. Preserve variant clearing, translation merging, refusal order and `assertNotOfferedAsExtra` in `patchProduct`. Keep the standalone writers and their checks.
- [ ] **Course.** Extend “saves the kitchen course on the editor PUT and reads it back” with repeat, omission and clearing. Keep the rename assertion. Pass the server’s course writer into the save, alongside the existing day callback. For a supplied course, run it before the single final editor read on create and update. Keep the existing active-product condition. Keep `screenRouting`, `setProductCourse`, declaration comparisons and the transaction. Update “One save, one transaction” in `products.md`.
- [ ] **Unit change.** Replace the discarded editor read on `extra-usage` with the narrow product check inside `extra-usage.ts`. Keep hidden and missing products at `404 product.not_found`, variant access and inherited usage. Check the dated-rate case with an invalid venue time zone first. The usage answer needs no date, so expect usage even when reading the editor would fail with `venue.time_zone_invalid` (logic map `box[12]`). Keep all checks on incoming requests.
- [ ] **Verify.** Run `product-editor.test.ts`, `product-names.db.test.ts`, `variants.db.test.ts`, `operations.test.ts`, `units.db.test.ts`, `extra-usage.test.ts` and `menu-api.test.ts` with `--maxWorkers=2`. Require passing counts, including “lets two variants swap names”, “changes the product's unit on update”, “rolls the whole product back when the save names an absent course” and “includes an inherited variant's extras list in its parent's unit-change usage”.

Repeat `probe-product.test.ts` using part 4’s `editor-fields.ts` and no attached lists. Reapply `route.patch` only in a disposable checkout. Require **fewer SELECTs and fewer total statements for every row** against its fresh baseline, identical drafts and matching PUT and GET course values. Measure `extra-usage` separately before and after. Publish all counts in the pull request. Keep the probes out of the branch.

Estimate about 90 changed product lines and 60 test lines.

```text
Land-check:
product: 45-150
tests: 25-110
files:
- packages/menu/src/product-editor.ts
- packages/menu/src/product-names.ts
- packages/menu/src/operations.ts
- packages/menu/src/variants.ts
- packages/menu/src/extra-usage.ts
- apps/server/src/menu-api.ts
- apps/server/src/menu-products-routes.ts
- packages/menu/src/product-editor.test.ts
- apps/server/src/menu-api.test.ts
- docs/developers/products.md
- docs/superpowers/plans/2027-01-02-a2788-product-reads.md
```

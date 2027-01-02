# A2788 part 6 — Read and check once

## Reuse search

- `rg -n 'readUpdatedName|patchProduct|resolveUnitAction|assertFamilyNamesFree' packages/menu/src` found the existing product read, unit lookup and family name check. Extend the first read with `customerName` and reuse its result. Keep the variant writer’s own read so it sees the current rows.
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

## Implementation and checks

- [ ] **Product and variants.** In `product-editor.test.ts`, use `countingReadsOf` from `packages/menu/test/fixtures.ts` to fail “reduces product-table reads on an unchanged three-variant save”. Expect at most five product reads with no unit or category (nine in the recorded SQL) and the complete draft. Reuse the stored product row for the patch and parent check on update only. Keep the parent check on create, translation merging and `assertNotOfferedAsExtra`.
- [ ] **One write.** Store the resolved unit, category and colour together. In `operations.test.ts` pin `updateProduct` refusing a unit on a variant or missing product with `product.not_found`. Check the existing row when setting a unit. Allow a variant to clear it and keep inherited fields blank. Preserve the standalone checks and tested refusal order. With multiple invalid editor fields, category can now fail before unit or takeaway VAT.
- [ ] **Course.** Extend “saves the kitchen course on the editor PUT and reads it back” with repeat, omission and clearing. Keep the rename assertion. Pass the server’s course writer into the save, alongside the existing day callback. For a supplied course, run it after settling reviewed names, immediately before the single final read on create and update. #8299 already refuses inactive saves at `6d13abe570:packages/menu/src/product-editor.ts:213`. Keep `screenRouting`, `setProductCourse`, declaration comparisons and the transaction. Update “One save, one transaction” in `products.md`.
- [ ] **Unit change.** Replace the discarded editor read on `extra-usage` with the narrow product check inside `extra-usage.ts`. Keep hidden and missing products at `404 product.not_found`, variant access and inherited usage. Check the dated-rate case with an invalid venue time zone first. The usage answer needs no date, so expect usage even when reading the editor would fail with `venue.time_zone_invalid` (logic map `box[12]`). Keep all checks on incoming requests.
- [ ] **Verify.** Run `product-editor.test.ts`, `product-names.db.test.ts`, `variants.db.test.ts`, `operations.test.ts`, `units.db.test.ts`, `extra-usage.test.ts` and `menu-api.test.ts` with `--maxWorkers=2`. Require passing counts, including “lets two variants swap names”, “changes the product's unit on update”, “rolls the whole product back when the save names an absent course” and “includes an inherited variant's extras list in its parent's unit-change usage”.

Repeat `probe-product.test.ts` using part 4’s `editor-fields.ts` and no attached lists. Reapply `route.patch` only in a disposable checkout. Also measure a product with both unit and category. Target four fewer reads and six fewer statements per menu save or omitted course, eight and ten fewer when sending a course. Confirm against fresh baselines. Require fewer of both on each input, identical drafts and matching PUT and GET course values. Measure `extra-usage` separately before and after. Publish all counts in the pull request. Keep the probes out of the branch.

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
- packages/menu/src/operations.test.ts
- docs/backlog.md
- docs/developers/products.md
- docs/superpowers/plans/2027-01-02-a2788-product-reads.md
```

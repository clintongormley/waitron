# A1655 slice 1 · Photo dimensions and library filters

This slice gives the Image library API each photo's dimensions, usage count and filtered pages.
The [design](../specs/2026-11-28-image-library-design.md) §5.1–5.2 defines
the contract. The screen, customer-menu crops, upload changes and shared controls have their own
slices. Rebuilding core resets venues and reseeding restores demo photos with their dimensions.

## Save and return photo dimensions

- Use the original upload's upright dimensions in design §4.3 and §5.2, as the watcher corrected at
  22:14 CET. Read `width` and `height` from sharp's `metadata().autoOrient` in `prepare.ts`. Save on upload
  in `images.ts` and on replacement in `image-edits.ts`. Name or framing edits retain them. Duplicate uploads
  return the reused row. Add both to `ImageRecord`, `image-page-query.ts` and dashboard `LibraryImage`
  so list, detail, upload and edit return the same dimensions.
- Add required whole-pixel columns with positive-integer CHECKs and the DB column vocabulary in
  `packages/db/src/schema/media/images.ts`. Rebuild core with
  `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Use the existing row
  transfer in `packages/media/src/configuration-transfer.ts`, advance the version in
  `packages/provisioning/src/configuration-transfer.ts`, update the active format pins in provisioning
  and server fixtures, and test the previous version refusal in `apps/server/src/configuration-import.test.ts`.
  Check dimensions in the existing media import and backup checks. The demo seed uses the same upload path.
- Start with `prepare.test.ts` asserting 2400 × 3200 for the existing rotated 3200 × 2400 upload,
  alongside its check of the 1200 × 1600 encoded WebP. In `routes-edit.test.ts`,
  replace a photo with a different size and read it back after a metadata-only edit. Add dimensions to the existing
  server transfer round trip and exercise invalid dimensions in the media import and backup
  suites. In `image-table.test.ts` check an invalid size is refused. Supply sizes in direct inserts
  and wire fixtures. Preserve the frozen Madrid capture
  and extend its comparison for the new columns with sizes from the seed assets.

## Filter before paging

- Give `ListImagesOptions` and dashboard `ImageQuery` optional `show` with `all`, `unused` and
  `low_resolution`. Pass through `routes.ts`. Default omission to `all` and refuse an unknown value
  in the existing `image.invalid_query` path. In `images.ts` reuse the six source reads in `countUsages`, each once,
  to tally references for the full library. Avoid an IN list that grows with library size.
  Keep SQL paging for the unfiltered date list, using just filenames to count its unused photos.
  For the other lists apply search and Show before slicing the existing stable sort.
- Return `total` after search and Show, and `unusedTotal` after search before Show, both typed in
  dashboard `client.ts`. Put `isLowResolution({ width, height })` in `packages/media/src/image-quality.ts`
  for the API and later screen.
  It returns true when the shorter side is under 800 px.
- In `images.test.ts`, put unused photos beyond the first unfiltered date page. Combine search,
  Show and offset so `unusedTotal` differs from the filtered total and the library-wide count.
  Check a low-resolution photo and a wide upload above the threshold whose WebP falls below it.
  Test 799 and 800 in both orientations in `image-quality.test.ts`. Verify the default list executes
  its SQL limit and offset. Use existing
  suites to check that products, sections, include folders, live or queued menus, receipt logos
  and theme logos keep a photo out of Not used. Count a photo used in both theme slots once.
  `routes.test.ts` checks valid and invalid Show and the added JSON fields.
  `dashboard/client.test.ts` checks Show on the wire.

Run each changed test file, the four root migration guards and unchanged fiscal `inmutabilidad`.
Add the two positive-size CHECK names to the schema inventory as cleared at 21:07 CET.
Update A1655's backlog entry to record this slice. Estimate 150 production and 250–350 test and
fixture lines, plus the generated core migration. Migration and wire changes get two Claude reviews.

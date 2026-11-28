# A1655 slice 1 · Photo dimensions and library filters

This slice gives the Image library API each photo's current source dimensions, usage count and
filtered pages. The [approved design](../specs/2026-11-28-image-library-design.md) §5.1–5.2 defines
the contract. The screen, customer-menu crops, upload changes and shared controls have their own
slices. Rebuilding core resets venues and reseeding restores demo photos with their dimensions.

## Save and return photo dimensions

- Extend `PreparedImage` in `packages/media/src/prepare.ts` with `width` and `height` from sharp's
  existing `metadata().autoOrient` result, before resizing. Save them on upload in `images.ts`
  and on replacement in `image-edits.ts`. Name or framing edits retain them. Duplicate uploads
  return the reused row. Add both to `ImageRecord`, `image-page-query.ts` and dashboard `LibraryImage`
  so list, detail, upload and edit return the same dimensions.
- Add required positive whole-pixel columns with the DB column vocabulary in
  `packages/db/src/schema/media/images.ts`. Rebuild core with
  `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Use the existing row
  transfer in `packages/media/src/configuration-transfer.ts`, advance the version in
  `packages/provisioning/src/configuration-transfer.ts` and check dimensions in the existing media
  import and backup checks. The demo seed already calls `prepareImage` and `uploadImage`.
- Start with `prepare.test.ts` asserting 2400 × 3200 for the existing rotated 3200 × 2400 input
  alongside its stored 1200 × 1600 assertion. In `routes-edit.test.ts`, replace a photo with a
  different size and read it back after a metadata-only edit. Add dimensions to the existing
  server transfer round trip and exercise invalid dimensions in the media import and backup
  suites. Supply sizes in direct inserts and wire fixtures. Preserve the frozen Madrid capture
  and extend its comparison for the new columns with sizes from the seed assets.

## Filter before paging

- Give `ListImagesOptions` and dashboard `ImageQuery` optional `show` with `all`, `unused` and
  `low_resolution`. Default omission to `all` and refuse an unknown value in the existing
  `image.invalid_query` path. In `images.ts` reuse the six source reads in `countUsages`, each once,
  to tally references for the full library. Avoid an IN list that grows with library size.
  Keep SQL paging for the unfiltered date list, using just filenames to count its unused photos.
  For the other lists apply search and Show before slicing the existing stable sort.
- Return `total` after search and Show, and `unusedTotal` after search before Show. Put
  `isLowResolution({ width, height })` in a browser-safe media module for the API and later screen.
  It returns true when the shorter side is under 800 px.
- In `images.test.ts`, put unused photos beyond the first unfiltered date page and exercise
  search, Show and offset together. Cover 799 and 800 in both orientations and retain existing
  date ordering and usage tests. `routes.test.ts` checks Show reaches the list and an invalid value
  returns 400. `dashboard/client.test.ts` checks Show on the wire.

Run each named and changed test file, the four root migration guards and unchanged fiscal
`inmutabilidad`. Keep the existing guard assertions and add only the new CHECK names to their
inventory if the watcher clears that edit. Update A1655's backlog entry to record the server slice
when it lands. Estimate about 150 production lines and 200 test and fixture lines changed, plus
the generated core migration. Migration and wire changes get two Claude run-it reviews.

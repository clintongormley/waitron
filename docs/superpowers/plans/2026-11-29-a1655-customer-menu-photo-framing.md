# A1655 slice 2 · Customer menu photo framing implementation plan

**Goal.** In Small and Large, guests see the saved framing in a square menu-list photo and a 4:3 dish-page photo. The dashboard preview shows the same result.
**Approach.** Reuse the existing Sharp crop, recipe URLs, published snapshot, and shared Lit page. The two screens choose a photo by where it appears.
**Source.** [Image library design](../specs/2026-11-28-image-library-design.md) §§2.9, 4.7 and 8. Lane E `queue.md` records the owner’s 28 November design approval as relayed by `waitron-58`.
**Scope.** Slice 4 owns the two live previews in the framing editor. Preserve the schema, existing `square`, `till` and `display` URLs and responses, receipt logos, and 480×360 till images. Use existing styles and dependencies.

## 1. Add the framed dish-page recipe

- [ ] In `packages/media/src/renditions.test.ts`, extend the dimension and off-centre pixel cases for `detail`. Assert a 1200×900 WebP for a large source and a 300×225 crop with the bottom marker for the existing zoomed portrait. In `packages/media/src/presentation-routes.test.ts`, pin the new URL on the initial and replaced image and include it in the existing immutable response and ETag checks.
- [ ] In `packages/media/src/renditions.ts`, add `detail` to `RenditionShape`. In `renderRendition` reuse the `till` 4:3 crop with a 1200×900 target and `withoutEnlargement`. In `packages/media/src/presentation.ts`, accept `detail` in `parseRendition` and return `images[reference].detail` from `/media/presentations` via `readPresentations`, using `/media/renditions/v1/<source>/detail/<x>-<y>-<zoom>.webp`.
- [ ] Run before and after the change. Expect the missing `detail` field or wrong crop on red, then all cases to pass. `pnpm --filter @waitron/media exec vitest run src/renditions.test.ts src/presentation-routes.test.ts`

## 2. Wire published photos and the dashboard preview

- [ ] In `apps/server/src/customer-menu-public.test.ts`, replace the old Large/display case with exact nested-dish URL assertions for Small and Large. Compare `list` to `/_customer-menu/photos/v1/<source>/square/<frame>.webp` and `detail` to the corresponding `detail` URL, catching `display` in either field. Both serve WebP. Retain the refusal for unlisted recipes and the shared dish/logo case. Check Photos Off withdraws both dish recipes and still serves the selected logo’s `display`.
- [ ] In `apps/customer-menu/src/customer-menu-snapshot.ts`, change `photoUrls` to `Record<string, { list: string; detail: string }>` and keep `logoUrl?: string`. In `apps/server/src/customer-menu-public-view.ts`, admit `square` and `detail` for each currently published dish via `admitPhoto`, keep the dish map empty with Photos Off, and admit `display` for the selected logo, even when its reference is also a dish.
- [ ] In `apps/customer-menu/src/customer-menu-app.test.ts`, mount a snapshot with distinct list, detail and logo URLs for one reference. Assert the list and logo `src`, then open the dish and assert its detail `src`. Update the fixture in `apps/server/test/customer-menu-bundle-smoke.mjs` to the new map and retain its delayed list-photo check.
- [ ] In `apps/customer-menu/src/customer-menu-page.ts`, give `photoSource(image, use)` the cases `"list" | "detail" | "logo"`, passing the first two from `#photo` while preserving its Photos Off and reference checks. In `apps/customer-menu/src/main.ts`, read `photoUrls[reference]?.[use]` for dishes and `logoUrl` for the logo.
- [ ] In `apps/dashboard/src/screens/menus-screen.customer-preview.test.ts`, extend the current crop/replacement case with distinct addresses for all three uses. Inspect the list and open the dish for Small and Large, and check the logo uses `display`. Keep the existing draft size, Off and theme assertions.
- [ ] In `apps/dashboard/src/widgets/menu-online-preview.ts`, map `list → square`, `detail → detail`, `logo → display` through `liveMediaImage`. Add the required `detail` key to the shape and existing URL validator in `packages/ui/src/live-media-image.ts`.
- [ ] Update complete replies in `packages/ui/src/test-helpers.ts` (`useMediaPresentations` and `mediaTestRendition`), `apps/dashboard/src/widgets/test-helpers.ts` (`serveLogos`), `packages/ui/src/live-media-image.test.ts`, `packages/media/src/dashboard/client.test.ts`, `apps/dashboard/src/widgets/menu-structure-table.test.ts`, `apps/dashboard/src/widgets/theme-logo-print.test.ts`, and `apps/till/src/main.media-server.test.ts`.
- [ ] Run the affected cases before wiring and rerun these files after. Expect old `display` or missing detail URLs on red, then passing suites with test counts.
  - `pnpm --filter @waitron/server exec vitest run src/customer-menu-public.test.ts`
  - `pnpm --filter @waitron/customer-menu exec vitest run src/customer-menu-app.test.ts`
  - `pnpm --filter @waitron/dashboard exec vitest run src/screens/menus-screen.customer-preview.test.ts src/widgets/menu-structure-table.test.ts src/widgets/theme-logo-print.test.ts src/widgets/theme-preview`
  - `pnpm --filter @waitron/ui exec vitest run src/live-media-image.test.ts`
  - `pnpm --filter @waitron/media exec vitest run src/dashboard/client.test.ts`
  - `pnpm --filter @waitron/till exec vitest run src/main.media-server.test.ts`

## 3. Draw the whole crop and qualify the result

- [ ] In `apps/customer-menu/src/customer-menu-page.test.ts`, measure both sizes at 390px and 1440px. Assert 1:1 list boxes and 4:3 detail boxes within the column. With a large source, height should be the lesser of three quarters of the available width and the 160px/320px Small/Large cap. Keep the wide standalone natural-size and corner checks with a small 4:3 fixture.
- [ ] In `apps/customer-menu/src/customer-menu-page-styles.ts`, keep the list’s size rules and remove the wide 4:3 override from `.dish img`. Reserve 1:1 and 4:3 space with `aspect-ratio` and fit the whole crop with `object-fit: contain`. Cap detail width at `min(100%, calc(var(--detail-photo-cap) * 4 / 3))` with the existing 160px/320px limits and automatic height. Keep the wide standalone image’s intrinsic width up to that cap, existing alignment, token styling and Back button placement.
- [ ] Run before and after. Expect the wide Large list or capped detail ratio to fail first, then all cases to pass. `pnpm --filter @waitron/customer-menu exec vitest run src/customer-menu-page.test.ts`
- [ ] Check the built snapshot in Chromium. `pnpm --filter @waitron/customer-menu build && pnpm --filter @waitron/server exec node test/customer-menu-bundle-smoke.mjs`
- [ ] In `docs/backlog.md`, update A1655’s status to record slice 2 and leave the dashboard editor work open. Update `apps/server/src/guide/en/content-and-images.md` and `apps/server/src/guide/es/content-and-images.md` at `{#framing}` to tell staff to save framing and check the square list and 4:3 dish page in either size. Record the shared photo behavior in `docs/developers/design-system.md` under Customer menu.
- [ ] Check guide rendering and links. `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`
- [ ] Compare the built guest menu and dashboard preview at 1440px and 390px in light and dark. Use one zoomed, off-centre photo whose subject or edge marker a centre crop would lose. Inspect list, dish page and Back in Small and Large, and verify Photos Off with a logo. Put the comparisons in the PR, then follow the queue’s Lane P Impeccable review and owner visual OK before landing.

**Estimated changed lines.** About 85 product code, 135 tests and fixtures, and 12 guide and backlog lines.

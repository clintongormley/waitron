# A1655 slice 2 · Customer menu photo framing implementation plan

**Goal.** In Small and Large, guests see the saved framing in a square menu-list photo and a 4:3 dish-page photo. The dashboard preview shows the same result.
**Approach.** Reuse the existing Sharp crop, recipe URLs, published snapshot, and shared Lit page. The two screens choose a photo by where it appears.
**Source.** [Image library design](../specs/2026-11-28-image-library-design.md) §§2.9, 4.7 and 8. Lane E `queue.md` records the owner’s 28 November design approval as relayed by `waitron-58`.
**Scope.** Slice 4 owns the two live previews in the framing editor. Reuse the `till` rendition now that [till tiles have no photos](../../backlog/menu.md#a652--frame-a-photo-for-its-thumbnails). `square` and `display` stay at v1, including the receipt logo.

## 1. Add the framed dish-page recipe

- [ ] In `packages/media/src/renditions.test.ts`, assert that `till` produces a 1200×900 WebP from a 1600×1000 source and keep the zoomed portrait's 300×225 bottom-marker check. In `packages/media/src/presentation-routes.test.ts`, pin the v2 `till` URL on the initial and replaced image, keep the response and ETag checks, and verify the retired v1 `till` URL gives 404.
- [ ] In `packages/media/src/renditions.ts`, raise the `till` target to 1200×900 with the same crop and no enlargement. In `packages/media/src/presentation.ts`, assign v2 to `till` and v1 to `square` and `display` in both `renditionUrl` and `parseRendition`. The larger image has its own immutable URL. Keep the presentation keys.
- [ ] Run before and after the change. Expect the old size or recipe version on red, then all cases to pass. `pnpm --filter @waitron/media exec vitest run src/renditions.test.ts src/presentation-routes.test.ts`

## 2. Wire published photos and the dashboard preview

- [ ] In `apps/server/src/customer-menu-public.test.ts`, replace the old Large/display case with exact nested-dish URL assertions for Small and Large. Compare `list` to `/_customer-menu/photos/v1/<source>/square/<frame>.webp` and `detail` to `/_customer-menu/photos/v2/<source>/till/<frame>.webp`. Both serve WebP. Update the existing exact-recipe map and shared dish/logo assertions to the two-key map. Keep the unlisted recipe refusal and check Photos Off withdraws both dish recipes while serving the selected logo through `display`.
- [ ] In `apps/server/src/till-api.sell-published.test.ts`, point the staff photo request at the current recipe URL. Keep the payment, fiscal-record and timing assertions.
- [ ] In `apps/customer-menu/src/customer-menu-snapshot.ts`, change `photoUrls` to `Record<string, { list: string; detail: string }>` and keep `logoUrl?: string`. In `apps/server/src/customer-menu-public-view.ts`, admit `square` and `till` for each currently published dish via `admitPhoto`, keep the dish map empty with Photos Off, and admit `display` for the selected logo even when its reference is also a dish.
- [ ] In `apps/customer-menu/src/customer-menu-app.test.ts`, mount a snapshot with distinct list, detail and logo URLs for one reference. Assert the list and logo `src`, then open the dish and assert its detail `src`. Update the fixture in `apps/server/test/customer-menu-bundle-smoke.mjs` to the new map and retain its delayed list-photo check.
- [ ] In `apps/customer-menu/src/customer-menu-page.ts`, give `photoSource(image, use)` the cases `"list" | "detail" | "logo"`, passing the first two from `#photo` while preserving its Photos Off and reference checks. In `apps/customer-menu/src/main.ts`, read `photoUrls[reference]?.[use]` for dishes and `logoUrl` for the logo.
- [ ] In `apps/dashboard/src/screens/menus-screen.customer-preview.test.ts`, extend the current crop/replacement case with distinct addresses for all three uses. Inspect the list and open the dish for Small and Large, and check the logo uses `display`. Keep the existing draft size, Off and theme assertions.
- [ ] In `apps/dashboard/src/widgets/menu-online-preview.ts`, map `list → square`, `detail → till`, `logo → display` through `liveMediaImage`.
- [ ] Run the affected cases before wiring and rerun these files after. Expect old `display` or missing detail URLs on red, then passing suites with test counts.
  - `pnpm --filter @waitron/server exec vitest run src/customer-menu-public.test.ts src/till-api.sell-published.test.ts`
  - `pnpm --filter @waitron/customer-menu exec vitest run src/customer-menu-app.test.ts`
  - `pnpm --filter @waitron/dashboard exec vitest run src/screens/menus-screen.customer-preview.test.ts`

## 3. Draw the whole crop and qualify the result

- [ ] In `apps/customer-menu/src/customer-menu-page.test.ts`, measure both sizes at 390px and 1440px. Assert 1:1 list boxes and 4:3 detail boxes within the column. Pin the desktop Large square at up to 240px and the phone Small detail at up to 160px tall, with Back visible. Keep the wide standalone natural-size and corner checks with a small 4:3 fixture.
- [ ] In `apps/customer-menu/src/customer-menu-page-styles.ts`, reserve 1:1 and 4:3 space with `aspect-ratio` and show the whole crop. At wide widths, cap Large list squares at 240px to match 480px image pixels on a 2× display. Keep the Small list size. Keep the Small/Large detail height caps at 160px/320px and cap the width by the same 4:3 ratio. At phone width, expect Large to fill the available width and Small to sit at the start of the menu column as a roughly 213×160 picture, with rounded corners and Back over it. Keep the wide standalone image's intrinsic size within those bounds. Confirm these two visible choices with the watcher before build.
- [ ] Run before and after. Expect the wide Large list or capped detail ratio to fail first, then all cases to pass. `pnpm --filter @waitron/customer-menu exec vitest run src/customer-menu-page.test.ts`
- [ ] Check the built snapshot in Chromium. `pnpm --filter @waitron/customer-menu build && pnpm --filter @waitron/server exec node test/customer-menu-bundle-smoke.mjs`
- [ ] In `docs/backlog.md`, update A1655’s status to record slice 2 and leave the dashboard editor work open. Update `apps/server/src/guide/en/content-and-images.md` and `apps/server/src/guide/es/content-and-images.md` at `{#framing}` to tell staff to save framing and check the square list and 4:3 dish page in either size. Record the shared photo behavior in `docs/developers/design-system.md` under **Frame or replace a library photo**.
- [ ] Check guide rendering and links. `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`
- [ ] Compare the built guest menu and dashboard preview at 1440px and 390px in light and dark. Use one zoomed, off-centre photo whose subject or edge marker a centre crop would lose. Inspect list, dish page and Back in Small and Large, and verify Photos Off with a logo. Put the comparisons in the PR, then follow the queue’s Lane P Impeccable review and owner visual OK before landing.

**Estimated changed lines.** About 75 product code, 110 tests and fixtures, and 12 guide and backlog lines.

# Give desktop Large-photo dish names room (A1655 follow-up)

On a computer, guests can read the full dish name across its menu column. The name,
any description and the price appear in that order under the Large photo. The dashboard's
Computer preview shows the same layout. The watcher asked for the name's full width and
the price under or after it on 29 November at 10:06 CET, when relaying the owner's approval
of #4640's photo sizes.

- [ ] In `apps/customer-menu/src/customer-menu-page.test.ts`, use the existing long-name,
  price-range case at 1440 px. Measure the name box against its whole caption and check that
  the price starts below the description, at the name's left edge. Keep the photo size,
  caption alignment beside a dish without a photo, keyboard target and phone assertions.
  Run `pnpm --filter @waitron/customer-menu exec vitest run src/customer-menu-page.test.ts`
  and see the desktop Large assertions fail on the existing layout.
- [ ] In `apps/customer-menu/src/customer-menu-page-styles.ts`, share the wide container's
  Small-photo caption flow with Large. Remove Large's first-line price and photo-edge
  overrides. Use the existing caption markup and spacing tokens. Keep the grid and its
  photo and caption alignment, the phone layout, the None setting, dish pages, set menus
  and printing as they are.
- [ ] Run the same customer-menu file and `pnpm --filter @waitron/dashboard exec vitest run
  src/screens/menus-screen.customer-preview.test.ts`. In the preview suite, replace the
  side-by-side and photo-edge assertions for Large in the Computer preview with caption
  order and price alignment below the text. Keep its existing checks for the narrow
  preview's fit, the long price with a unit, short price, phone preview and set-menu price.
- [ ] Update the price placement paragraph in `docs/developers/design-system.md` and add a
  short preview check for long names and their prices under `#framing` in both
  `apps/server/src/guide/en/content-and-images.md` and its Spanish twin. Update the A1655
  backlog entry to reflect this slice's completion and the dashboard work still open.
  Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Compare
  the public list and dashboard preview at 1440 and 390 px in both themes, using the
  existing #4640 pictures for the earlier layout. Put the
  new pictures in the PR and follow the queue's visual review before landing.

Estimate 10–20 changed lines of styles, 20–45 changed lines of tests, and 6–12 lines of prose
besides this plan. The 240 px Large list cap and the saved crops are already on main from #4640.

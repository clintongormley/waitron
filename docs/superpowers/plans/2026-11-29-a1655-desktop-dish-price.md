# Give desktop Large-photo dish names room (A1655 follow-up)

On a computer, guests can read the full dish name across its menu column. The name, any
notes and the price appear in that order. The dashboard's Computer preview shows the same
layout. The watcher requested “give the name the full width and put the price under or
after it in a follow-up small PR” on 29 November at 10:06 CET, when relaying the owner's
approval of #4640's photo sizes. The 240 px Large photo cap and saved crops are on main.

- [ ] In `apps/customer-menu/src/customer-menu-page.test.ts`, extend the existing 1440 px
  photo-size case to measure the name box against its whole caption. Check order and left
  alignment for both sizes. On Large, check that the allergen choice note comes before
  the price, as it already does on phones and in Small. Keep the photo sizes, caption
  alignment beside a dish without a photo, and phone and detail assertions. Run
  `pnpm --filter @waitron/customer-menu exec vitest run src/customer-menu-page.test.ts`.
  The existing Large layout must fail the new name-width and price placement checks.
- [ ] In `apps/customer-menu/src/customer-menu-page-styles.ts`, let Large use the wide
  container's Small-photo caption flow and remove Large's three price and name overrides.
  That gives all Large dishes the same caption order, including sections with no photos.
  Keep the photo grid, alignment across columns, phone layout, None, dish pages, set
  menus and printing as they are.
- [ ] Rerun the customer-menu file. In `apps/dashboard/src/screens/menus-screen.customer-preview.test.ts`,
  update the Computer grid, narrow preview fit and short-price/long-range cases. Check
  price below the caption text and aligned to its start. Keep the checks for viewport
  fit, the long ranged price with a unit, price typography, phone and set-menu layout.
  Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/menus-screen.customer-preview.test.ts`.
  Record each changed assertion in the PR against the 10:06 request.
- [ ] Update the desktop price paragraph in `docs/developers/design-system.md`. In the
  English and Spanish `apps/server/src/guide/*/content-and-images.md` framing section,
  use the existing preview instruction to tell staff where to check long names and
  prices when choosing Large. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`.
  Clear the desktop follow-up from the queue when it lands. Remove its backlog entry if
  #4675 has added it by then. If this lands first, #4675 drops its planned addition.
- [ ] Compare the public list and Computer preview at 1440 and 390 px in light and dark,
  with English and Spanish text. Include a long name, a price range and a photo-free dish.
  Put the pictures in the PR and follow the queue's visual review before landing.

Estimate 10–20 changed lines of styles, 40–70 of tests and 6–12 of prose besides this plan.

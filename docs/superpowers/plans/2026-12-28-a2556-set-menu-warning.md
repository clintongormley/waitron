# A2556 · Show the dish allergy warning on every set menu

Lane P found the warning missing. The watcher asked for this safety fix first, in its own
small pull request (Lane G `questions.md`, 28 December 2026, 01:21) — “do it first, as
its own small pull request now, reusing the dish page's warning unchanged”.

## Reuse search

- **Current design** follows DESIGN.md lines 4755–4758, ordering frames b1 1, c1 3–4,
  s1 2 and s2 2 and online ordering spec §4, approved 22 December 2026. The warning
  placement comes from the watcher’s request above. No new drawing for this fix.
- **Pieces used** found by searching for `askAboutAllergens` and `allergen-notice`.
  Reuse the dish paragraph in customer-menu-page.ts, the divider in customer-menu-page-styles.ts
  and translations in packages/shared/src/i18n/guest-menu.ts. Keep the existing choices and
  order bar. The filtered note alone misses guests browsing without filters.

## One change

- [ ] In `apps/customer-menu/src/customer-menu-page.test.ts`, add “shows the dish allergy
  warning once on an unfiltered set menu, even without declared allergens”. Open **Two courses**
  through `openMenu(published().menu)`. Repeat with empty allergen declarations on every choice.
  Expect one visible `.detail .allergen-notice` below the choices and any **Allergens** list,
  with the exact `guestMenuWords("en", "en").text.askAboutAllergens` and a top divider.
  Keep the **House bread** and filtered set-menu assertions.
- [ ] Run the first command below. Expect zero notices instead of one. In
  `apps/customer-menu/src/customer-menu-page.ts`, the set-menu return at line 208 skips
  the dish paragraph at lines 243–245.
- [ ] Move that paragraph unchanged just after `detailContent(...)` and before `#reportLink`
  in the branch shared by dishes and set menus. Keep its classes, language and translated
  text. Leave the basket, filter-only `askAboutSetMenu` note and individual choice warnings alone.
- [ ] Check the last course with two groups of options, no declared allergens and an order bar.
  If the new paragraph removes the divider between groups, first show that in guest-set-menu.test.ts,
  then limit the adjacent notice selector to direct children (`> li:last-child`).
- [ ] In each Products guide’s preview steps, add “Check that the allergy warning appears
  below the choices on both dishes and set menus.” Read all five translations.
  Run these commands one at a time and confirm all report passing tests.

```sh
pnpm --filter @waitron/customer-menu exec vitest run --maxWorkers=2 src/customer-menu-page.test.ts src/guest-set-menu.test.ts
pnpm --filter @waitron/customer-menu exec vitest run --maxWorkers=2 src/customer-menu-app.test.ts -t "report link"
pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/guide-content.test.ts
```

- [ ] For Lane P, check set menus in English and Spanish at 390 and 1180 px, light and dark
  (runner §4). Compare a dish at desktop width and check wrapping in Galician on a phone. At 200% text on the phone, check the whole warning wraps above the order
  bar without clipping. With a filter on, check both messages remain visible.

Leave the allergen key and **View order** price wrapping to DESIGN-A2556. Defer shared
A508/A509 edits until after landing. Estimate 2–10 added product lines (guides counted separately) and 12–40 test lines.

```
Land-check:
product: 2-10
tests: 12-40
files:
- docs/superpowers/plans/2026-12-28-a2556-set-menu-warning.md
- apps/customer-menu/src/customer-menu-page.ts
- apps/customer-menu/src/customer-menu-page.test.ts
- apps/customer-menu/src/customer-menu-page-styles.ts
- apps/customer-menu/src/guest-set-menu.test.ts
- apps/server/src/guide/en/products.md
- apps/server/src/guide/es/products.md
- apps/server/src/guide/ca/products.md
- apps/server/src/guide/ca-ES-valencia/products.md
- apps/server/src/guide/gl/products.md
```

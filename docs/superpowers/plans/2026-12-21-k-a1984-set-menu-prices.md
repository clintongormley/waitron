# A1984 · Set-menu prices and names on Order

## Reuse search

- `rg 'coursePrice|draftFamilyHeader|sentPortionPrices' apps/till/src` at `8edf02df08`. Keep the shared sent prices (`widgets/sent-row-prices.ts:53–88`). Draft headings sum local prices (`widgets/draft-portions.ts:141`), while open rows can use the box’s quote (`widgets/draft-row.ts:206–208`). The reported €29.50/€43.00 mismatch is unconfirmed.
- `rg 'setMenuNameOf|sentMenuDishes|setMenuTag' apps/till/src`. Move dishes reads saved lines only. Extend `tableSetMenuBill` for saved and quoted names and `sentMenuDishes` for Counter. Use the menu copy matched by the dish’s placement. Picking from a folder doesn’t establish membership (`apps/server/src/set-menu-regroup-paths.test.ts:275–302`).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Owner approved Order b1 frames 1–3, b6 frame 13 and Counter c2, c3 frame 5 and c6 frame 11 on 9 December 2026. [A1984 §§8.3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md) replaces “in menu” in 27 November’s sm-ab frame 2 with “in Menu of the day”. Keep its supplement and à la carte prices.

## Pieces used

- Keep the dish, count and arrow in `widgets/{draft-row,draft-portions,sent-row}.ts`. Extend `widgets/set-menu-presentation.ts` with `fill` from `i18n/t.ts` and the existing `formatMoney`. Let long names wrap in the muted price or tag. Keep money on one line.

## One PR · Lane K watcher, 21 December 17:14

- [ ] **“Sirloin × 2 adds up before and after dessert”** in the table set-menus suite. Split two ordinary picks (menu-folder picks cannot fold, `packages/shared/src/draft-merge.ts:35–42`). For draft and sent pairs, compare folded, open and refolded prices against each settled quote. Try €21.50 and +€8.00, expecting €29.50 even with €43.00 list prices. Check Pay against the bill total. Only if the draft heading fails, pass the same per-line amounts through `tableDraftPortionRows` to `draftFamilyHeader` and sum with `sumDecimals`.
- [ ] **“Included dishes name their menu”** in the table, sent-row, fallback and paid suites below. Add dessert so the quote covers a sent dish. Check its new name, draft and opened portions, saved dish sheet and reopened bill. Carry names through `CoursePrice` and its sums and shares. For fully covered zero rows join distinct names with `conjunctionList`. Translate “in {name}” separately so Split keeps its wording. Keep mixed rows numeric.
- [ ] **“Counter names only saved placements”** in Counter set-menus. Follow saved dish IDs through both compact and full basket rows, including ordinary picks. Check a fresh pick stays unlabelled and a supplement stays +€5.00. Leave paid Counter’s named groups, pricing and grouping untouched.
- [ ] Before each edit see the wrong label or amount. Rerun `pnpm --filter @waitron/till exec vitest run set-menus.test sent-row-unfold.test sent-fallback.test` and check passing counts. Update all four guides and shared row notes. Remove only the set-menu point from both backlogs. Show Lane P long names on both orders at 390, 1024 and 1512 px in both themes. Record the wording under `Design rule change:` in the PR.

Land-check:
product: 65-145
tests: 90-190
files:
- apps/till/src/state/table-set-menu-bill.ts
- apps/till/src/state/set-menus.ts
- apps/till/src/screens/till-table-order-draft-dishes.ts
- apps/till/src/screens/table-draft-portions.ts
- apps/till/src/screens/table-order-screen-styles.ts
- apps/till/src/screens/counter-set-menu-prices.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/widgets/basket.ts
- apps/till/src/widgets/basket-dish-row.ts
- apps/till/src/widgets/draft-portions.ts
- apps/till/src/widgets/draft-row.ts
- apps/till/src/widgets/row-text.ts
- apps/till/src/widgets/sent-orders.ts
- apps/till/src/widgets/sent-row-prices.ts
- apps/till/src/widgets/set-menu-presentation.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/i18n/strings/order-gl.ts
- apps/till/src/screens/till-table-order-screen.set-menus.test.ts
- apps/till/src/screens/till-table-order-screen.sent-fallback.test.ts
- apps/till/src/screens/till-counter-screen.set-menus.test.ts
- apps/till/src/widgets/sent-row-unfold.test.ts
- apps/till/src/till-app-paid-set-menus.test.ts
- apps/server/src/guide/*/table-service.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-21-k-a1984-set-menu-prices.md

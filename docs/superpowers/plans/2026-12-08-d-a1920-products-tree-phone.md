# A1920 · Products Tree on a phone

Staff can browse the Products Tree in compact rows, open each branch using its count, and change availability from ⋮. This cut covers the Tree at the shared phone width. Keep the existing List, wide Tree, API and other settings pages.

## Current design

- [Products redesign §2–4](../specs/2026-11-24-products-list-redesign-design.md), approved 24 November, covers Tree rows, availability and finding products. [DESIGN.md](../../../DESIGN.md) records the 7 December approval of shared phone rows and menu availability, and the 8 December 09:47 toolbar decision. Its Money format still applies.
- The owner chose “Build it as drawn (Recommended)” on 8 December at 21:00, recorded in `waitron-campaign-shared/desk/done/20261208-1941-d-a1920-tree-drawing-3.md` and relayed in Lane D `questions.md`. Use `receipts/a1920/tree-drawing/review-3/pictures.md`: one count opener, 12 px steps, prices on one line, media before ⋮, and availability in ⋮. Set aside the 24 November phone Tree and the 8 December midday proposal. Keep the List count link approved on 8 December at 15:01 in #5588.

## Pieces used

- `packages/ui/src/components/wt-data-table-phone-row.ts` supplies the row, details and 44 px count button. `wt-data-table.ts` supplies the width switch, expansion state, tree keyboard handling, row links, Filters, selection and drag controls. `product-list-toolbar.ts` supplies Search and List/Tree.
- `apps/dashboard/src/widgets/product-list.ts` supplies translated counts, price, swatches, category naming and the List’s availability menu action. Reuse `product-list-layout.ts` and `product-list-row-parts.ts` for placement, `product-media.ts` for photo links and `wt-row-actions.ts` for menus. Availability writes and refusals stay with `product-browser.ts`.

## Build and verification

- Start red in `apps/dashboard/src/widgets/product-list.test.ts`. At 390 px, the count button alone opens root, category and product branches, names its row and exposes the correct expanded state. Empty categories show a plain count. The variant menu sends availability for that variant, and the row still links to its editor. Reuse the existing narrow Tree cases for creation, renaming, filtering, selection and drag. Change the selectors and the expectations the drawing changes while keeping those behaviour assertions.
- Use `phoneRow` in both views. Remove the Tree's 440 px row path in `product-list.ts`: `phone`, `data-phone`, `rowSpansUnpinnedColumns`, `PHONE_SELECTION_HIDDEN_COLUMNS` and the phone-only cell and heading branches. Remove their styles in the two layout files. The toolbar's separate width check still has a caller. Phone category rows use `rowActivation: "none"`, which lets the shared count button take over. Wide rows keep the arrows, toggles and switches.
- Reuse the List summary for products and variants. In Tree, use the name for `title` and the single-line price followed by media for `end`. Put category colour in `end`, with counts once in `disclosure` and any unavailable total beside the count. Reuse the inline name field and `#fitNameBox` for draft and renamed categories. Use the existing phone menu for both products and variants: Edit, the availability action and Delete. Keep their row links.
- Pass the existing cell context to `phoneRow(row, context)` through `wt-data-table.ts` and `wt-data-table-phone-row.ts`. The summary needs filtered counts, flat-search paths and the treatment of products shown for a matching variant. Keep one-argument callbacks working and the table under its 3,500-line cap. In Tree phone styles, use 12 px steps with the existing depth cap, count joined variants a step below their parent, and lay media out in flow. Keep the List's spacing. Update the shared phone-row entries in `docs/developers/shared-pieces.md` and `docs/developers/design-system.md`.
- Run the changed browser files and the shared disclosure and expansion cases with two Chromium workers. Check a table around 700 px wide and the wide controls at 1440 px. Compare 390 px before and after in English and Spanish, light and dark, including long prices, wrapped variants, keyboard use, tap size and each menu. Send Lane P the pictures and the PR's `Design rule change:` line. Record this cut in the parent plan and update any backlog text it makes stale.

Estimate 120–180 added production lines with 50–90 removed, and 90–140 added test lines including updates to existing cases. Target one pull request.

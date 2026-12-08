# A1920 · Products Tree on a phone

Staff can browse the Products Tree in compact rows, open each branch using its count, and change availability from ⋮. This cut covers the Tree at the shared phone width. Keep the existing List, wide Tree, API and other settings pages.

## Current design

- [Products redesign §2–4](../specs/2026-11-24-products-list-redesign-design.md), approved 24 November, covers Tree rows, availability and finding products. [DESIGN.md](../../../DESIGN.md) records the 7 December approval of shared phone rows and menu availability, and the 8 December 09:47 toolbar decision. Its Money format still applies.
- The owner chose “Build it as drawn (Recommended)” on 8 December at 21:00, recorded in `waitron-campaign-shared/desk/done/20261208-1941-d-a1920-tree-drawing-3.md` and relayed in Lane D `questions.md`. Use `receipts/a1920/tree-drawing/review-3/pictures.md`: one count opener, 12 px steps, prices on one line, media before ⋮, and availability in ⋮. Set aside the 24 November phone Tree and the 8 December midday proposal. Keep the List count link approved on 8 December at 15:01 in #5588.

## Pieces used

- `packages/ui/src/components/wt-data-table-phone-row.ts` supplies the row, details and 44 px count button. `wt-data-table.ts` supplies the width switch, expansion state, tree keyboard handling, row links, Filters, selection and drag controls. `product-list-toolbar.ts` supplies Search and List/Tree.
- `apps/dashboard/src/widgets/product-list.ts` supplies translated contents and variant counts, prices, colour editing, category naming and the existing availability menu action. Reuse its price cell, `product-list-row-parts.ts` for row styles, `product-media.ts` for photo links, and `wt-row-actions.ts` for menus. Leave availability writes and refusal feedback with `product-browser.ts`. No new renderer or formatter.

## Build and verification

- First add a focused browser case in `apps/dashboard/src/widgets/product-list.test.ts`. At 390 px, root, category and product branches open and close through their count button, with accurate `aria-expanded`. A category name does not open a branch. An empty category has a plain count. An unavailable variant's menu acts on that variant and the row still links to its editor. Run the case and see it fail on the missing phone Tree rows. Update existing narrow Tree assertions where the drawing changes the controls, keeping their assertions about selection, dragging, renaming and filtering.
- Enable the existing `phoneRow` callback in Tree. In `product-list.ts`, build Tree summaries from the existing root, category, product and variant renderers. Keep counts and unavailable details accurate when filtering or searching, including filtered counts and flat-search paths. Keep the inline category editor in its row. Use the actual phone-row state for the category activation policy and for availability in ⋮, so the existing desktop arrow, row activation and switches stay in the wide table. Reuse the product row action for variant availability, with the variant menu matching the drawing.
- Pass the existing cell context to `phoneRow(row, context)` in `wt-data-table.ts` and `wt-data-table-phone-row.ts` so Tree summaries can reuse filtered counts and search paths. Existing one-argument callbacks still work. Keep the shared count button and tree handling. Use the Tree's row depth for the small steps, including joined variants, scope the spacing and media placement to phone Tree, and use the existing width switch rather than adding a second breakpoint. Update the phone-row entries in `docs/developers/shared-pieces.md` and `docs/developers/design-system.md` if the callback gains context.
- Run the changed suites with two Chromium workers, including the shared table disclosure and tree-expansion cases. Before/after at 390 px in English and Spanish, light and dark: open and closed branches, a long price, a wrapped variant and each kind of menu. Check keyboard, the count's tap size, search/filter, and the wide controls at 1440 px. Send Lane P the pictures and the PR's `Design rule change:` line. Update remaining A1920 work in the parent plan and any affected backlog entry when this cut is delivered.

Estimate 120–180 added production lines and 60–95 added test lines, plus the plan and the shared-piece documentation. Target one pull request.

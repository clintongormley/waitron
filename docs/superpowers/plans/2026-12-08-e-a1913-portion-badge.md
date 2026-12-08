# A1913 · Use the shared badge in the till’s portion picker

When staff move dishes or split a table, the labels beside a dish use the same badge as the rest of Waitron. Staff can still read what a held dish is waiting for and which dishes come with a set menu.

## Current design

- Move dishes follows frame `h`, panel 3, and [till redesign §6 and §14.4](../specs/2026-11-26-till-handheld-redesign-design.md), approved 26 Nov. Split follows `2026-12-01-floor-menu/split.html` and [the floor plan fit and swipe spec §8](../specs/2026-12-01-till-floor-plan-fit-swipe-design.md#8-splitting-a-join-owner), approved 1 Dec. Its dish rows use the existing split picker on main where the drawing stops.
- The badge follows `2026-12-02-badges/option-pills-A.png` and [one-of-each Round 4](../specs/2026-12-02-one-of-each-ui-design.md#round-4--status-badges-a1802), approved 2 Dec. Round 4 records the owner's choice, “A: soft tint (Recommended)”. The [current badge rule](../../../DESIGN.md#status-badges) allows wrapping where the screen needs it. Here the set-menu list needs every dish name to stay visible.

## Pieces used

- `packages/ui/src/components/wt-lozenge.ts` draws the badge. Use `wrap` and keep the existing blue tint through `current` for this reuse cut. Round 4 assigns colour by meaning. A held dish describes a state and the set-menu list describes contents. The watcher will settle whether either changes treatment here.
- `apps/till/src/widgets/portion-picker.ts` owns the dish name, quantity, amounts, row layout, checkboxes and existing `wt-stepper` and `wt-button`. `split-picker.ts` and `till-table-order-move-panel.ts` share that picker. The till’s existing `#pickMark` supplies the translated words and dish names. Dish selection, counts, destinations, the quantity stepper’s accessible name and the other A1913 duplicates are outside this cut.

## Build and checks

1. In `apps/till/src/widgets/portion-picker.test.ts`, replace the local-paint assertion with a check for `wt-lozenge[tone="current"]` carrying the existing mark in both row kinds. Assert that `page.getByRole("checkbox", { name: /Caña\s+Held · Mains/ }).element()` finds the marked tick. Keep the empty, whole-bill and badge placement assertions. At 160 px in both row kinds, use a longer set-menu mark and check that its rendered text spans multiple lines without horizontal clipping. Run `pnpm --filter @waitron/till exec vitest run src/widgets/portion-picker.test.ts` and see the shared badge assertion fail.
2. In `scripts/status-badge-styles.test.ts`, let `apps/till/src/widgets/portion-picker.ts` bypass the early name prefilter and count `.mark` in that file's CSS rules. Run `pnpm exec vitest run scripts/status-badge-styles.test.ts` and see it name the old rule. Other files' generic marks keep their current treatment. Record this one-file addition in the existing Status badges guard paragraph in `docs/developers/design-system.md`.
3. Import `@waitron/ui/src/components/wt-lozenge.js` in `portion-picker.ts`. Move the text and `data-pick-mark` to the shared badge in `marked`, delete the local paint and keep the same gap from the dish name. Re-run both checks and restore the old span and style in a disposable copy to prove each catches it. Run the existing portion-picker accessibility, Move dishes and split-table snapshot files.
4. Compare both picker uses in Chromium at 390 px and desktop, English and Spanish, light and dark. Look at row height in Move dishes against frame `h`, a selected row and a long set-menu list. Show the badge beside the approved frame for Lane P.

Estimate 5 production lines added and 10 removed, with up to 30 test and guard lines changed.

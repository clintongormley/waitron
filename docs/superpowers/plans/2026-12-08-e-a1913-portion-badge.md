# A1913 · Use the shared badge in the till’s portion picker

When staff move dishes or split a table, the labels beside a dish use the same badge as the rest of Waitron. Staff can still read what a held dish is waiting for and which dishes come with a set menu.

## Current design

- Move dishes follows frame `h`, panel 3, and [till redesign §6 and §14.4](../specs/2026-11-26-till-handheld-redesign-design.md), approved 26 Nov. Split follows `2026-12-01-floor-menu/split.html` and [the floor plan fit and swipe spec §8](../specs/2026-12-01-till-floor-plan-fit-swipe-design.md#8-splitting-a-join-owner), approved 1 Dec. Its dish rows use the existing split picker on main where the drawing stops.
- The badge follows `2026-12-02-badges/option-pills-A.png` and [one-of-each Round 4](../specs/2026-12-02-one-of-each-ui-design.md#round-4--status-badges-a1802), approved 2 Dec. Round 4 records the owner's choice, “A: soft tint (Recommended)”. Held uses the neutral badge under [Status badges](../../../DESIGN.md#status-badges), as the order's approved `sm-ab` panels 2–3 show (27 Nov).
- Frame `h` and `sm-ab` show details as muted text. The watcher's 8 Dec 03:31 note after Lane P's read replaces the earlier instruction to keep the blue tint and sets this treatment for the two pickers.

## Pieces used

- `packages/ui/src/components/wt-lozenge.ts` draws Held. `apps/till/src/widgets/portion-picker.ts` supplies the existing muted detail line, dish name, quantity, amounts, row layout, checkboxes, `wt-stepper` and `wt-button`. `split-picker.ts` and `till-table-order-move-panel.ts` share that picker.
- The order screen supplies the translated Held words and set-menu contents to each picker. The Split checkbox and the Move dishes count controls include those words in their accessible names. Dish selection, counts, destinations and the other A1913 duplicates stay outside this cut.

## Build and checks

1. Check that both picker rows use a neutral badge for Held and that the checkbox and count controls include its text. Check that the set-menu list is plain detail text in both screens and that Move dishes includes it in the count control's accessible name. Run the existing picker, Move dishes and Split browser suites.
2. Keep the existing one-file extension of `scripts/status-badge-styles.test.ts` that detects the retired `.mark` style. Its deletion control restores the old rule and expects the guard to name it.
3. Compare both picker uses in Chromium at 390 px and desktop, English and Spanish, light and dark. Show the selected Held row and a long set-menu list beside the approved drawings for Lane P.

The 03:31 follow-up touches the shared picker, the order screen and the panels that pass set-menu details through to both views. The normal focused checks and CI apply.

Design rule change: none, follows Status badges.

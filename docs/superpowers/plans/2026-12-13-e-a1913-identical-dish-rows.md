# A1913 identical dish rows on Table and Counter

## Reuse search

- `rg -n 'groupDraftPortions|splitFamily|portionGroups\(' apps/till/src` finds the Table display fold and Counter store fold. Both can use `orderLineMergeKey`, the per-dish price check and the shared `optionAnswersKey` for saved answers. Keep separate prices, courses and station assignments separate. The basket takes the screens' rows. Last added reads one actual line (`rg -n 'lastAdded|lineIndexes' apps/till/src/{screens,widgets}`).
- The same search finds `counter-portion-rows`, `sent-sections`, `guest-bill`, `items-paid`, `portion-selection`, `kitchen-cards` and `pass-board`. Keep their existing `portionGroups` and stored-line or kitchen keys. Confirm the sent fold with the later More sheet cut, which keeps per-dish amounts.

## Current design and pieces used

- Table `b1` 1–3, `b3` 11–12 and `b6` 13, and Counter `c2` 3 and `c6` 11, approved 9 December. Selection `af` 2–3 and `bi`, approved 26 and 27 November. The owner's later answer replaces those frames' mixed fold. [Current drawings](../../../DESIGN.md#current-drawings) · [Table §§2, 4, 7, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md) · [Till redesign §§4, 14.4](../specs/2026-11-26-till-handheld-redesign-design.md#4-the-order-screen) · [Counter §4](../specs/2026-12-09-counter-on-the-new-order-column-design.md#4-the-order-screen-on-a-counter)
- Reuse `draftFamilyHeader`, `row-text.ts`, `draft-row.ts` and `basket-dish-row.ts` for count, name, price, detail, chevron, grip and tick, `kitchenExtraLabel` for extras, and the existing Last added strip. [Quantities and weights](../../../DESIGN.md#quantities-and-weights) · [Shared pieces](../../developers/shared-pieces.md)

## Change to #5910

The owner said “you only fold lines which are identical, including extras and options” (13 December 14:15, `desk/done/20261213-1203-e-a1913-folded-frames.md`, relayed in Lane E's questions). Show `2 Burger` above `2 × Chips, Medium, No salt`, and a separate `1 Burger`. Unfold to edit, drag or select portions where offered. The group tick affects only the matching portions. Keep Table's full and partial selection rules. A dish tied to a guest allergy stands apart with its warning visible. If a separate dish is edited to match later, Table can regroup its display. Counter keeps an already folded group and the edited dish as separate order lines.


The watcher’s 13 December 16:43 note quotes the owner’s later decision, “Use dots on the folded
row too”. At 16:48 the watcher applied the same format to draft rows. The example above now reads
`2 × Chips · Medium · No salt`.

1. Change the mixed cases in `widgets/draft-portions.test.ts`, `screens/till-table-order-screen.split-units.test.ts` and `screens/till-counter-screen.test.ts` first. Table checks words, prices, differing answers, the allergy row, highlight and ticks for the pair or one portion. Counter checks new and parked orders with totals and IDs intact. Pin both screens' behaviour when the third dish is edited to match. In `state/working-order.test.ts`, check what remains grouped after folding a pair out of three or four. Keep the uniform parked and wrap checks. Run those files and watch the new checks fail on mixed grouping before changing production code.
2. Share the draft merge identity, saved answers and unit gross in a key in `state/draft-lines.ts`. Keep Table's exclusions in `widgets/draft-portions.ts` and remove `familyDishKey` and the mixed summary. Table keeps open state by line. In `state/working-order.ts`, `splitFamily` finds still-present matches in the original split. A saved member whose count changed stands apart. Use `#leaveFamilies` before removing folded members, keep the total and ID checks and clear folded members' split membership. In `screens/till-counter-screen.ts`, offer the existing fold per matching set and delete `#foldedPortions`. Rerun those four files, `widgets/basket.test.ts`, `widgets/last-added.test.ts` and `scripts/shared-quantity-names.test.ts`.
3. Update the EN/ES modifiers guides, shared-pieces use and the existing backlog note. Compare a whole group and a pair beside a separate dish, folded, open and selected, with the allergy row and last-added highlight, at 390 and 1280 px in EN/ES and both themes. Send the pictures to Lane P. Record identical-only grouping in the PR's `Design rule change:` line.

Estimate code +55–85/−55–95 lines, tests +75–110/−35–60. The [12 December plan](2026-12-12-e-a1913-draft-extra-quantities.md) still covers the quantity labels.

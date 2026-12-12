# A1912 shared field feedback for Extras, Options and Purchases

Staff see the standard field feedback beside the extra, option or purchase lines that need attention. Keep the existing words, focus and clearing rules, including when a draft can be saved. This is the next cut of the [shared form messages plan](2026-12-10-a1912-shared-form-messages.md), after #5705 and the logo editors in #5801.

## Current design

- Extras and Options use [the 28 November drawings](../../../DESIGN.md#current-drawings), `modifiers-look-price-{desktop,phone}` and `modifiers-look-options-{desktop,phone}`, with [the owner-approved editor spec §3](../specs/2026-11-28-extras-and-options-pages.md#3-how-each-part-looks-and-behaves), approved 28 November. Those drawings supersede the Modifiers critique pictures.
- Purchases uses its existing editor on main under [the 7 December undrawn-screen rule](../../../DESIGN.md#screens-with-no-approved-drawing). Keep the Lines message between its heading and controls with the same spacing. All three follow the [5 and 6 December refusal pattern](../../../DESIGN.md#refusal-line).

## Pieces used

- Keep the existing `wt-modal` and `wt-dialog` editors, the `wt-input`, `wt-combobox`, `wt-price-input` and `wt-number-stepper` fields, option row controls and disclosures. `wt-form-actions` keeps the save refusal above the buttons.
- Import `fieldStyles` from `@waitron/ui-core/field-styles` as `image-upload.ts` does. It supplies both the message and the Extras required marker. Rename the Purchases layout class from `.field` to `.purchase-field` before importing the stylesheet.

## Build and checks

1. **Write failing browser checks first.** In `apps/dashboard/src/widgets/extra-list-form.test.ts`, extend the collection and row error cases to check that a long unbroken word wraps without widening the row. In `option-list-form.test.ts`, extend the token check for the shared small font and top margin on both messages. Keep the tap-target assertions. In `purchase-form.test.ts`, measure both gaps from Lines heading to message to Add line on main at phone width, then assert those gaps and that a long word wraps. Keep the existing footer and draft assertions. Run the new shared-style assertions against main and observe them fail.
2. **Adopt the shared styles.** Change `extra-list-form.ts` for the item and items messages, `option-list-form.ts` for label and labels messages, and `purchase-form.ts` for the Lines message. Reuse the markup and test identifiers. Keep the Purchases message at its current position with a `.lines-feedback` layout class, setting its block margins to `0` and `--wt-space-3` after the shared sheet. Keep the Extras portion warning, the Purchases year notice and the option editor footer. A1915 owns the Modifiers usage read and the read in the Purchases page alert. A1912 list work will separate that alert's state and float the delete refusal when its dialog closes after a list update. Keep both in the backlog. Till still waits for #5709.
3. **Prove the result.** Drop the three editor allowances from `scripts/shared-refusal-lines.test.ts`. In a disposable worktree under `mktemp -d`, restore one removed production selector and expect the guard to name its file and line. Run the clean guard with `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. Run the three focused browser files with `pnpm --filter @waitron/dashboard exec vitest run` and run `pnpm --filter @waitron/ui-core exec vitest run src/field-styles.test.ts`. Inspect all three screens at phone and desktop widths in English and Spanish, in both themes. Send the Options and Purchases before-and-after sets to Lane P. Record `Design rule change: none` and update `docs/backlog.md` with the remaining work.

Estimate 35–60 changed product lines and 35–60 test lines, including the guard entries. No new test support. Three hours to open the PR once the watcher clears the plan.

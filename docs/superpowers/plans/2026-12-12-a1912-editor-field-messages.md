# A1912 shared field feedback for Extras, Options and Purchases

Staff see the standard field feedback beside the extra, option or purchase lines that need attention. Keep the existing words, focus and clearing rules, including when a draft can be saved. This is the next cut of the [shared form messages plan](2026-12-10-a1912-shared-form-messages.md), after #5705 and the logo editors in #5801.

## Current design

- Extras and Options use [the 28 November drawings](../../../DESIGN.md#current-drawings), `modifiers-look-price-{desktop,phone}` and `modifiers-look-options-{desktop,phone}`, with [the owner-approved editor spec §3](../specs/2026-11-28-extras-and-options-pages.md#3-how-each-part-looks-and-behaves), approved 28 November. Those drawings supersede the Modifiers critique pictures.
- Purchases uses its existing editor on main under [the 7 December undrawn-screen rule](../../../DESIGN.md#screens-with-no-approved-drawing). Keep the Lines message between its heading and controls with the same spacing. All three follow the [5 and 6 December refusal pattern](../../../DESIGN.md#refusal-line).

## Pieces used

- Keep the existing `wt-modal` and `wt-dialog` editors, the `wt-input`, `wt-combobox`, `wt-price-input` and `wt-number-stepper` fields, option row controls and disclosures. `wt-form-actions` keeps the save refusal above the buttons.
- Use the existing field message declarations from `packages/ui-core/src/field-styles.ts` in the three editors. Export the existing message styles from that file and embed the same styles in `fieldStyles`. The search for `.field` in both files found that importing the whole sheet into Purchases would also restyle its form layout. Keep the purchase section gap on its layout. Record the shared export in the Fields and forms entries in `docs/developers/shared-pieces.md` and `docs/developers/design-system.md`.

## Build and checks

1. **Write failing browser checks first.** In `apps/dashboard/src/widgets/extra-list-form.test.ts`, extend the existing collection and row error cases to check wrapping with long text and the shared spacing. In `option-list-form.test.ts`, extend the existing token check to cover the shared spacing and wrapping on both the collection and the named row, keeping the tap-target assertions. In `purchase-form.test.ts`, extend the Lines refusal case to check wrapping and its place before the line controls, with the same footer state and draft. Observe the shared-style assertions fail against the local styles. When the error clears, keep the current focus and feedback behavior.
2. **Adopt the shared styles.** Change `extra-list-form.ts` for the item and items messages, `option-list-form.ts` for label and labels messages, and `purchase-form.ts` for the Lines message. Reuse the surrounding markup and test identifiers. Keep the Extras portion warning and Purchases invoice-number year notice as advisories. Options' label editor already uses the shared footer. Leave the modifiers usage read and Purchases' mixed page read and delete refusal for the respective A1915 and A1912 list work. Till still waits for #5709.
3. **Prove the result.** Drop the three editor allowances from `scripts/shared-refusal-lines.test.ts`. In a disposable checkout, restore one removed production selector and expect the guard to name its file and line. Run the clean guard with `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. Run the three focused browser files with `pnpm --filter @waitron/dashboard exec vitest run` and the existing `packages/ui-core/src/field-styles.test.ts` through the UI Core package. Inspect all three screens at phone and desktop widths in English and Spanish, in both themes. Send two before-and-after sets to Lane P, Extras and Purchases. Record `Design rule change: none` and update `docs/backlog.md` with the remaining work.

Estimate 35–60 changed product lines and 30–55 test lines, including the guard entries. No new test support. Three hours to open the PR once the watcher clears the plan.

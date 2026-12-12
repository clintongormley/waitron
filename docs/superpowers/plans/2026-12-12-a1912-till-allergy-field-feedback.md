# A1912 shared field feedback for Till allergies

Staff see the standard field message beside the affected guest’s allergen choices during Send and when editing a party’s allergies. Keep the existing words, focus and clearing behavior. This is the Till field cut of the [A1912 plan](2026-12-10-a1912-shared-form-messages.md). Estimated product diff is 5–12 lines and test diff 15–35 lines. Allow three hours to open the PR once the watcher clears the plan.

## Current design

- A669 [Decisions 3–5 and 9 and Mockups 1–2](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-14-a669-allergy-at-the-table-design.md#decisions-owner-2026-10-14), approved 15 October, cover who and what to record, the Send step and the edit window. Follow main for the field’s layout under [the 7 December rule for screens without a current drawing](../../../DESIGN.md#screens-with-no-approved-drawing).
- The [5 and 6 December field pattern](../../../DESIGN.md#refusal-line) and A1976 drawings’ [plan](2026-12-09-a1976-refusal-box.md#the-split) use field feedback beside the field. The 9 December A1976 drawing notes keep “An error under a field” there. The watcher’s 12 December 11:58 note leaves A1976 PR 2 and PR 3 placements in Lane B. This includes the floating board and Floor refusals, the PIN and Pay steps, and the request messages in other sheets and windows. Keep the existing Find a bill slots and failed reads in A1915. The dish clash is an allergy warning and keeps its current style.

## Pieces used

- `apps/till/src/widgets/party-allergy-dialog.ts` keeps its native labelled checkbox group and its existing `wt-input`, `wt-textarea`, `wt-button`, `wt-dialog`, `wt-full-screen-panel` and `wt-foot-button-bar` from `packages/ui*/src/components/`. The group takes `fieldStyles` from `packages/ui-core/src/field-styles.ts`. The editor’s existing `formMessage` and `wt-form-actions` keep their footer roles. The design calls for the existing shared field style. No new shared piece is needed.

## Build and checks

- [ ] Extend the focused validation case and the guest-specific refusal case in `apps/till/src/widgets/party-allergy-dialog.test.ts`. Read the message through the group’s `aria-describedby`, and check the existing text, the shared small font and `--wt-space-1` top margin. Keep the focus and clearing assertions. Run the file on the original renderer and observe the style assertion fail.
- [ ] Import `fieldStyles` in `party-allergy-dialog.ts` and remove `.error` from its local rule. Keep `[data-clash]` and the field message’s id and markup. Keep the message inside its fieldset. This is a style change in the existing field renderer, so keep its draft and validation code. Update the A1912 line in `docs/backlog.md` for the overlap and remaining surfaces.
- [ ] Remove the converted file’s allowance in `scripts/shared-refusal-lines.test.ts`. Prove the existing guard names the file and line if the old selector returns in a disposable checkout, then run `pnpm exec vitest run scripts/shared-refusal-lines.test.ts` on the clean branch. Run `pnpm --filter @waitron/till exec vitest run src/widgets/party-allergy-dialog.test.ts src/widgets/party-allergy-dialog.a11y.test.ts src/widgets/party-allergy-dialog.unsaved.test.ts` after the fix.
- [ ] Compare and inspect both screen paths before and after at phone and desktop widths, in English and Spanish and light and dark. Send the comparison to Lane P through the watcher and wait for picture clearance before landing. Use `Design rule change: none` for the existing field rule. Check the English and Spanish Table service guides against the retained steps.

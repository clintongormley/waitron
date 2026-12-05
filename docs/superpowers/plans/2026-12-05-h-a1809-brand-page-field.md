# A1809 PR 2 — Brand and page colours

Staff editing a Look or a customer menu style can open the browser’s colour window from a 56 px
square, type a hex code in the filled field, or clear that colour to its named default. Follow
[round 9, option D](../specs/2026-12-02-one-of-each-ui-design.md#round-9--colour-pickers-a1809).
The owner selected “D: square + code, default named (Recommended)” on 2 December, as recorded there.
This slice changes the editors and their guide text. Keep the saved Look summaries, theme and menu
settings formats, named menu chooser, previews, contrast checks, draft warnings and save rules.

1. Start with failing browser assertions. In `apps/dashboard/src/widgets/color-field.test.ts`, cover
   the labelled square opening the native picker by keyboard, a pick and a clear emitting once, a
   blank code naming its default, and clear returning focus to the code field. Check the square
   uses a hatch for a default with no single colour. In `screens/look-card.test.ts`, replace
   swatch-selection actions with square/code actions, keeping the draft, fix and save assertions.
   Show clearing only brand saves `brandColor: null`. In `widgets/theme-advanced.test.ts`, use
   the new clear action in the existing one-event test and assert a cleared hand value shows its
   calculated code as a hint. In `widgets/menu-customer-style-dialog.test.ts`, clear a stored page
   colour with ✕ and check the existing omitted-colour payload and refreshed preview. Keep the
   invalid-code and save-on-Enter cases. Run each changed file with Dashboard Vitest before editing.
2. In `widgets/color-field.ts`, reuse `colourValueField` and `colourValueStyles` for all three
   callers and remove the retired grid and its grid-only tests. Use a button with an accessible
   name to open the existing native colour input within the click, and reuse `wt-input` with the
   clear button in its `end` slot. Keep the semantic code names and field errors. The preset or
   calculated colour fills the square and the localized placeholder explains the default on an
   empty field. Keep a last valid swatch while the typed text is invalid. Add the localized action
   and placeholder text in `apps/dashboard/src/i18n/strings.ts`.
3. Wire `screens/look-card.ts` through `pickBrand` and `typeCode` in `widgets/look-draft.ts`.
   Use `pickBrand(null)` for a clear, including when the typed code is erased. In
   `widgets/theme-advanced.ts`, route clear through the existing `worked-out` action so a pending
   picker update is handled before the reset. Keep the mode labels and status lines. In
   `widgets/menu-customer-style-dialog.ts`, clear one key through the existing `#edit` path. Derive
   the swatches and default hints from each screen’s existing theme or preview values.
4. Extend `scripts/native-form-fields.test.ts` to refuse a literal native colour input outside
   `widgets/color-field.ts`; its template scan cannot see runtime-built markup. Update
   `docs/developers/{design-system,shared-pieces}.md`, the EN and ES Appearance guides and
   `docs/backlog.md`. Rerun the affected Look, Advanced and Menu Style tests, the guard and the
   Lane H fiscal and published-menu gates. Compare open and closed fields with option D at 390 px
   and desktop in both themes and languages, check keyboard opening in Chromium and WebKit, and
   send the comparison to Lane P before the owner’s screen decision.

Expected diff: about 170 product lines added and 350 removed, 150 test lines added and 330 removed,
and short guide updates. One PR covers the field and all its callers.

# A1809 PR 2 — Brand and page colours

Staff editing a Look or a customer menu style can open the browser’s colour window from the square,
type a hex code in the filled field, or clear that colour to its named default. Follow
[round 9, option D](../specs/2026-12-02-one-of-each-ui-design.md#round-9--colour-pickers-a1809).
The owner selected “D: square + code, default named (Recommended)” on 2 December, as recorded there.
Keep the settings formats, named menu chooser, previews, contrast checks and save actions. Erasing
brand or an Advanced value now restores its default, like ✕.

1. In `apps/dashboard/src/widgets/color-field.test.ts`, first prove Enter and Space on the square
   open the picker, a pick and clear each emit once, clear focuses the code, and the empty code’s
   accessible description names its default. In `screens/look-card.test.ts`, prove clearing brand
   saves `brandColor: null`. In `widgets/look-draft.test.ts`, cover erasing a brand code. In
   `widgets/theme-advanced.test.ts`, use ✕ in the one-event test, erase a typed code to return to
   worked out and verify both phone and desktop keep the code, clear and status readable. In
   `widgets/menu-customer-style-dialog.test.ts`, use ✕ in the clear-and-save case and check the
   existing omitted-colour payload and refreshed preview. Run the new assertions before product edits.
2. Reuse `colourValueField` and `colourValueStyles` in `widgets/color-field.ts`. Use a labelled
   56 px button with `showPicker()` and a `click()` fallback on the rendered native colour input,
   outside the tab order. Use the existing `wt-input` label, inline error and `hint` for the muted
   default description, and its `end` slot for ✕. Brand and Menu Style show the box label. In
   Advanced, each mode keeps its heading or phone label, with the compact code box beside the same
   square and the status below. Each reachable default has a colour. Brand and Advanced keep their
   existing last valid swatch during invalid typing. Menu Style keeps its preview’s fallback swatch.
3. In `screens/look-card.ts` and `widgets/look-draft.ts`, use `pickBrand(null)` for ✕ or a code
   erased to blank. In `widgets/theme-advanced.ts`, route ✕ and erased code through `worked-out`,
   which flushes pending picker updates before reset. Remove the duplicate worked-out colour link.
   Show a typed or stored code as the value and the calculated code as the hint when blank. In
   `widgets/menu-customer-style-dialog.ts`, clear a key through `#edit` and use the existing preview’s
   resolved tokens for the default hints. Retire the grid, its strings and `customSquarePixels` in
   `widgets/test-helpers.ts`. Show saved brand hex directly and retire `CATEGORY_PALETTE` and its
   cases and export in `packages/ui/src/category-color{,.test}.ts` and `index.ts`. In Dashboard
   `i18n/strings.ts`, localize the default and action names and revise the invalid brand message.
4. Keep save, warning and unsaved assertions when updating the actions in
   `screens/look-card.{a11y,advanced,repaint,themes,unsaved}.test.ts`. Extend
   `scripts/native-form-fields.test.ts` to flag literal colour inputs outside `color-field.ts`.
   Remove the redundant Menu Style default sentence and its `scripts/inherited-value-wording.test.ts`
   exception. Update `docs/developers/{design-system,shared-pieces}.md`, both Appearance guides and
   `docs/backlog.md`. Rerun changed suites and the unchanged Lane H fiscal and published-menu gates.
   Run `color-field.test.ts` with `WAITRON_DASHBOARD_WEBKIT=1` too. Compare the three editors with
   option D at 390 px and desktop in both themes and languages, and show Lane P before the owner.

Expected diff: about 180 product lines added and 430 removed, 170 test lines added and 380 removed,
plus short guide edits. One PR covers the field and all its callers.

The watcher cleared this plan at 09:02 CET on 5 December inside the owner's option D decision.
Hide ✕ when the code is blank and check that case in `color-field.test.ts`. Match the square
to the box's height, including the compact Advanced box, and check at 390 px. Compare with
`option-colour-D.png`. If headless Chromium cannot capture the native colour window, show the
filled, blank and invalid field states and explain the limit in the pull request.

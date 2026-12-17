# A2097 · Show missing dish choices on the first press

## Reuse search

- `git show 33c5913573` (A2081-2 #6374) and `rg 'FormFeedback|focusFirstInvalid|aria-invalid' apps/till/src packages/ui packages/ui-core` found both screens use `packages/ui/src/form-feedback.ts`. Keep `press`, `attempted` and `focus`. Reset on reopening. Skip `till-amount-entry.ts`’s single-amount shortcut for groups.
- In `apps/till/src/widgets/`, extend the picker shared by `menu-browser.ts`, `tender-pay-weighed-dish.ts` and `basket.ts`. Move the focusable group attributes from `items-pay.ts:253–255` to one helper beside `fieldFeedbackStyles` for all three screens. Document it in shared-pieces.md and design-system.md.
- `rg "modifier.rule_|bill_pay.items_required" apps/till/src` found `choice-rule.ts` gives the range without naming the group. Keep that hint. New `modifier.choose_*` sentences name the group and the missing minimum when read aloud. Give-back reuses `bill_pay.items_required`.

**Scope cleared by the watcher, 17 Dec at 22:15.** On a new steak, the menu supplies the first available cooking point even when the venue named none. Four cases passed with `pnpm --filter @waitron/menu exec vitest run src/option-contract.test.ts src/options.test.ts src/menu-document.test.ts -t "first available label"`. Keep that behaviour until A2099. The blank cooking point on Add remains unavailable.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) and owner approvals in 2026. Keep Menu Add’s [till §5](../specs/2026-11-26-till-handheld-redesign-design.md) layout (26 Nov). For unsent Options, [quieter order §4](../specs/2026-12-09-phone-order-screen-quieter-design.md) `b3` frame 10 (9 Dec) supersedes `till/f` 1. Keep `m2b`, `m2e`, `m3a–f` sheet surfaces (10 Dec) and equal boxes (16 Dec).
- [One refund window §4](../specs/2026-12-08-one-refund-window-design.md) frames `1-closed` through `8-closed-underpaid` (8 Dec) replace `bg` and `bh`. Keep main’s receipt Give-back layout for its undrawn **Which dishes?** step.

## Pieces used

- `dish-options-panel.ts` and `give-back-form.ts` keep `packages/ui/src/components/wt-{dialog,full-screen-panel,top-bar,dish-facts,choice-tile,stepper,input,dish-pick-row,foot-button-bar,button}.ts`. Keep `reason-picker.ts`, `till-amount-entry.ts`, `dish-format.ts` and `packages/shared/src/money-format.ts`.
- Use `fieldFeedbackStyles` and `focusFirstInvalid` in `packages/ui-core/src/{field-styles,interactive}.ts`. Star required groups. After failure, link each invalid group (`tabindex="-1"`, `aria-invalid="true"`) to its red sentence below with `aria-describedby`.

## One change, tested first

Run `pnpm --filter @waitron/till exec vitest run <files>` before each change and again afterwards. First see the check for an enabled button fail. Each button starts usable without errors. A failed press keeps edits, marks every missing answer, focuses the first and greys the button until all pass.

1. **Add checks both groups** in `modifier-picker.test.ts` for first press, red sentences and focus. Test minimum counts in `dish-choice-groups.test.ts` and only panel differences in `modifier-picker.panel.test.ts`. Press Add with two required extras lists below their minima. Keep the default cooking point, clear errors independently and add once after correction.
2. **Done keeps the draft** in `../screens/till-table-order-screen.line-detail.test.ts`. Clear a required extra from a list allowing several, press Done, restore it and save a staged note once. Unchanged valid Done still closes without writing. With a withdrawn answer and alternatives, focus its group on Done and keep the sheet open.
   In `modifier-picker.ts` distinguish missing answers and too few extras in `#satisfied`. Allow a first press in `#renderPanel` only for `#adding` and editable `removeDraft`. Recheck in `#confirm` alongside quantity. Extend `dish-choice-groups.ts` using staff names and `../state/choice-rule.ts` counts. Keep missing sizes, empty option lists, stale extras, allergen decisions, excess counts and busy orders blocking immediately. Keep Save, inline `savable` and sent dishes strict.
3. **Next needs a dish** in `give-back-dialog.test.ts`. Try Next and Enter with amount and reason filled but no tick. Expect “Choose at least one item.” under **Which dishes?**, no preview or advance. Tick, untick and retick before continuing.
   Add dishes to `Field` in `give-back-draft.ts`. In `give-back-dialog.ts` (1,000 lines), move the empty-list checks from `#next` and `#details` to `#errors(true)`. Keep the dialog within 1,000 lines by moving selection validation into `give-back-form.ts`. Pass the error through `give-back-form.ts` to `give-back-lines.ts`. Check Next stays primary before a press when dishes, amount or both are missing and other fields are valid. Preserve `#chosen`, reason, amount and payout checks.

Update only the Add and Done claims in the C47 entry in `docs/backlog/till.md`. Check reopening starts with no errors. Update Add colour and replacement checks in `modifier-picker.{save-state,allergens}.test.ts`. Check failed states in `{dish-options,give-back-dialog}.a11y.test.ts`. Localise `modifier.choose_one` (“{name} — choose one”) and `modifier.choose_minimum` (“{name} — choose at least {n}”) in `../i18n/strings.ts` and `../i18n/strings/order{,-gl}.ts`. Update `apps/server/src/guide/{en,es}/{modifiers,table-service}.md`. Keep venue spelling and case across languages. Estimate production including translations +135/−35 lines, tests +150/−25, guides and backlog +12/−12.

The owner said “Follow the 13 Dec rule” (lane E queue, 17 Dec 10:14). The watcher confirmed the assignment in lane E questions.md at 21:34 on 17 Dec.

> Design rule change: Required (13 Dec) replaces 26 Nov’s grey Add and its Done extension (DESIGN.md lines 1590–92). It also covers Give-back Next. Mark required groups with the shared red star. The red sentence includes the venue’s group name.

Keep English and Spanish initial, failed and corrected pictures at 390 and 1024 px in both themes outside Git. Mark READY FOR LANE P. Lane P updates DESIGN.md. Lane E lands after P passes and CI is green.

# A2097 · Show missing dish choices on the first press

## Reuse search

- `git show 33c5913573` (A2081-2 #6374) and `rg 'FormFeedback|focusFirstInvalid|aria-invalid' apps/till/src packages/ui packages/ui-core` found both screens use `packages/ui/src/form-feedback.ts`. Keep `press`, `attempted` and `focus`. Reset on reopening. Skip `till-amount-entry.ts`’s single-amount shortcut for groups.
- In `apps/till/src/widgets/`, extend the picker shared by `menu-browser.ts`, `tender-pay-weighed-dish.ts` and `basket.ts`. Reuse `items-pay.ts`’s focusable group pattern with Give-back’s dish wording.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) and owner approvals in 2026. Keep Menu Add’s [till §5](../specs/2026-11-26-till-handheld-redesign-design.md) layout (26 Nov). For unsent Options, [quieter order §4](../specs/2026-12-09-phone-order-screen-quieter-design.md) `b3` frame 10 (9 Dec) supersedes `till/f` 1. Keep `m2b`, `m2e`, `m3a–f` sheet surfaces (10 Dec) and equal boxes (16 Dec).
- [One refund window §4](../specs/2026-12-08-one-refund-window-design.md) frames `1-closed` through `8-closed-underpaid` (8 Dec) replace `bg` and `bh`. Keep main’s receipt Give-back layout for its undrawn **Which dishes?** step.

## Pieces used

- `dish-options-panel.ts` and `give-back-form.ts` keep `packages/ui/src/components/wt-{dialog,full-screen-panel,top-bar,dish-facts,choice-tile,stepper,input,dish-pick-row,foot-button-bar,button}.ts`. Keep `reason-picker.ts`, `till-amount-entry.ts`, `dish-format.ts` and `packages/shared/src/money-format.ts`.
- Use `fieldFeedbackStyles` and `focusFirstInvalid` in `packages/ui-core/src/{field-styles,interactive}.ts`. Star required groups. After failure, link each invalid group (`tabindex="-1"`, `aria-invalid="true"`) to its red sentence below with `aria-describedby`.

## One change, tested first

Run `pnpm --filter @waitron/till exec vitest run <files>` before each change and again afterwards. First see the check for an enabled button fail. Each button starts usable without errors. A failed press keeps edits, marks every missing answer, focuses the first and greys the button until all pass.

1. **Add waits for both answers** in `modifier-picker{,.panel}.test.ts`. Press Add on steak without a cooking point or enough sides. Expect “Choose a cooking point”, clear errors independently and add once after correction.
2. **Done keeps the draft** in `../screens/till-table-order-screen.line-detail.test.ts`. Clear a required extra, press Done, restore it and save a staged note once. Unchanged Done still closes without writing.
   In `modifier-picker.ts` distinguish missing answers and too few extras in `#satisfied`. Allow a first press in `#renderPanel` only for `#adding` and editable `removeDraft`. Recheck in `#confirm` alongside quantity. Extend `dish-choice-groups.ts` using staff names and `../state/choice-rule.ts` counts. Preserve defaults, availability, allergen and busy checks, Save and sent dishes.
3. **Next needs a dish** in `give-back-dialog.test.ts`. Try Next and Enter with amount and reason filled but no tick. Expect “Choose at least one dish” under **Which dishes?**, no preview or advance. Tick, untick and retick before continuing.
   Add dishes to `Field` in `give-back-draft.ts`. In `give-back-dialog.ts` (1,000 lines), move the empty-list checks from `#next` and `#details` to `#errors(true)`. Pass the error through `give-back-form.ts` to `give-back-lines.ts`. Preserve `#chosen`, reason, amount and payout checks.

Update only the Add and Done claims in the C47 entry in `docs/backlog/till.md`. Check reopening starts with no errors. Update Add colour and replacement checks in `modifier-picker.{save-state,allergens}.test.ts`. Check failed states in `{dish-options,give-back-dialog}.a11y.test.ts`. Localise in `../i18n/strings.ts` and `../i18n/strings/{order,corrections}{,-gl}.ts`. Update `apps/server/src/guide/{en,es}/{modifiers,table-service}.md`. Estimate production +110/−35 lines, tests +135/−25.

The owner said “Follow the 13 Dec rule” (lane E queue, 17 Dec 10:14). Use this PR line

> Design rule change: Required (13 Dec) replaces 26 Nov’s grey Add and its Done extension (DESIGN.md lines 1590–92). It also covers Give-back Next.

Keep initial, failed and corrected pictures at 390 and 1024 px in both themes outside Git. Mark READY FOR LANE P. Lane P updates DESIGN.md. Lane E lands after P passes and CI is green.

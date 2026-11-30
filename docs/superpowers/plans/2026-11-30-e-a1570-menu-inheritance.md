# A1570 · Quiet inheritance in the dashboard menu screens

Managers can see what a blank field uses and can enter the same amount or wording to fix it.
Reuse `wt-input`, `wt-price-input`, `fallbackAsInherited` and `inheritedValue`. Keep the existing
fallback order, draft values and save requests.
[Inheritance design](../specs/2026-11-24-inherited-values-design.md).

## Remaining screens

Set menus → Variants, Surcharge. Set menus → terms, customer names. Menus → Add or Edit menu
and Edit section, customer names. Patch live menu, customer names, descriptions and prep station
names. Content languages → Edit translations, actual fallback text. The dish-table **Included**
hint and Structure’s usual prices are already muted and upright. A1515-5 (#4514) retired the
set-menu dish course chooser. The set-menu takeaway VAT field is gone. Keep the included-folder
window’s name cues as the design specifies.

## Build and verify

1. In `apps/dashboard/src/widgets/set-menu-dish-choices.ts`, use `inheritedValue` for a blank
   included variant’s surcharge when the dish has an amount. **Included** stays a plain hint
   when the dish has no supplement. Hide the inheritance cue on an excluded variant. Extend
   `set-menu-dish-choices.test.ts` to check the native field’s arrow and description, switch the
   variant off and back on, and save the dish’s amount as an explicit variant amount. Keep existing
   checks for blank surcharges and the dish-table **Included** hint.
2. In `menu-patch-dialog.ts` and `set-menu-terms-form.ts`, enable `fallbackAsInherited`. In
   `section-details-form.ts`, enable it on customer names only, finishing the menu-specific
   work deferred in PR 2 (#4409). Keep the internal name prompt. In the three sibling browser
   tests, check the blank cue, fallback text and edit or save result. Keep the patch’s locked
   language explanation and all of the section test’s fallback-as-you-type assertions. Rename
   the section test to describe the inherited value.
3. In `content-translations-window.ts`, use `inheritedValue` only for real fallback names already
   displayed as placeholders. Use `inTable` where the grid hides the labels. Keep the language
   and unnamed-image prompts, disabled states and draft behavior. In the window and dialog tests,
   preserve the expected native display text, and check that an inherited value has an arrow
   with a visible label, no arrow in the hidden-label column, and an empty submitted field.
4. Add `scripts/inherited-value-wording.test.ts` over app and package `i18n` and `*strings.ts`
   sources, including module, code and alert tables. Read string literals with TypeScript as
   `pinned-actions-column.test.ts` does. Match the design’s phrases case-insensitively, preserving
   parentheses where listed and both Spanish genders of “(default)”. Allow existing exceptions
   by file, key, language and exact text, including the address refusal that quotes the switch.
   Report stale exceptions. Prove the check by adding a banned phrase in both languages in a
   disposable `mktemp -d` copy, then run it with `pnpm exec vitest run` on the restored tree.
5. Run changed dashboard browser tests red then green, dashboard typecheck, guide guards and
   `git diff --check`. Update the English and Spanish Products and Content and images guides,
   preserving their section IDs, and remove A1570 from `docs/backlog.md`. Inspect phone and
   desktop in both themes and languages. Keep light before-and-after pictures in English and
   Spanish in local receipts, showing both label treatments in Edit translations. Post
   `READY FOR LANE P` in `questions.md`. Land after the watcher records the owner’s picture OK there.

Estimate 30–70 product lines, 150–250 test lines including the guard, and 20–35 guide and backlog
lines. Use the existing browser fixtures and keep screenshots outside the commit.

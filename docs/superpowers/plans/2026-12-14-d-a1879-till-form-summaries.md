# A1879 · Till form summaries

_14 December 2026 (A2037 part 1): `foot-refusal.ts` and `foot-refusal.test.ts` are gone; every till window's foot draws the red line._

## Reuse search

- `rg -n 'form\.fix_fields|invalidFieldsMessage|formatInvalidFieldsMessage' apps/till/src packages scripts/staff-catalogues.test.ts`
  finds Till, Workforce correction and the shared A1888 formatter in
  `packages/shared/src/i18n/form-counts.ts`. Add Galician there. Follow Dashboard Kit’s
  `invalidFieldsMessage(count)` pattern in `apps/till/src/i18n/t.ts` so each caller uses the Till’s
  current locale. Use `packages/ui/src/form-feedback.ts` where the form already does.
- `rg -n 'invoiceFormMessage|showsRefusal|footMessageDrawing' apps/till/src packages/ui{,-core}/src`
  finds the invoice footer and its shared recipient fields, and the Till’s floating foot message.
  Reuse each drawing and its existing order of messages.

## Current design and pieces used

- The owner chose “Short: none; long: say what (Recommended)” on 6 December at 09:32, in
  `desk/done/20261206-0636-e-a1888-fix-fields-line.md`. Apply [Forms](../../developers/design-system.md#forms)
  and DESIGN.md’s Inputs / Fields. Use the current layout where there is no drawing. For Pay use
  till redesign §7.1–7.11 (`q`, `r`, `ah`, 26 November and 4 December), the 13 December phone fit
  and the watcher-cleared A2051 layout in DESIGN.md’s Current drawings (#6044, 14 December).
- Keep `fieldFeedbackStyles` in `packages/ui-core/src/field-styles.ts`, `wt-form-actions` and
  `formMessage` in `packages/ui-core/src/components/wt-form-actions.ts`, and `wt-foot-button-bar`
  and `wt-invoice-recipient-fields` in `packages/ui/src/components/`. Use `focusFirstInvalid`
  from `packages/ui-core/src/interactive.ts` when a server refusal marks a field in a short form.

## Build and check

1. **Classify the in-page forms at 390 px.** Check enrol, each of the two schedule forms, Invoice
   details and Change customer. Record whether a field’s error can be out of view of its submit
   button. Check Pay only if its validation form opens as a full page after A2051. Every dialog
   uses short-form feedback. Keep field errors, separate request refusals, recovery links, action
   state and entered values. Long forms add one localized count from the distinct marked controls.
2. **First PR, dialogs plus enrol and schedule.** In `apps/till/src`, update
   `screens/till-{drawer-cash,enrol-screen,schedule-screen}.ts`,
   `widgets/{bill-name,party-name,custom-item,device-zones,profile,equipment,finish-table,station-today,presented-pay}-dialog.ts`,
   `widgets/{department-transfers,tender-pay-hold}.ts`, and the Till branch of
   `packages/workforce/src/hours-ui/attendance-correction-dialog.ts`. Delete the unused summary
   argument in Profile. In the existing dialog suites assert the field’s error and empty footer,
   and focus on newly refused fields in Profile, Equipment and Station today. Keep Device zones’
   request refusal. Adapt the enrol and schedule suites to the measured layouts and check the
   summary clears when the last marked field is corrected. If either is long, use the shared count
   and keep the floating footer from covering field errors. In `widgets/foot-refusal.ts` match a
   bare count against `invalidFieldsMessage(count)` for the current locale and keep the overlap
   assertion in `foot-refusal.test.ts`. Keep a separate request refusal visible.
3. **Second PR, invoice forms, Pay and catalogue cleanup.** Use the recipient fields’ existing
   validation and visibility to give `widgets/invoice-form-layout.ts` the number of marked controls
   on long invoice forms. Count `address` and `streetAddress` together. Count a printer or email
   only when its displayed control is marked. Keep `failed` for Save. Test one control marked by
   both sources and a hidden field in `wt-invoice-recipient-fields.test.ts`. Keep the hidden-field
   request refusal in `customer-change-screen.refusals.test.ts`. Do `widgets/bill-pay-messages.ts`
   last (#6044, `434df71d54`), deleting the unused summary argument there. Keep inline placement
   and retry assertions in `bill-pay-dialog.test.ts`. Retire `form.fix_fields` from Till and Workforce
   after tracing every caller. In the floating footer, remove its old overlap check and comparison
   test if enrol and schedule are short. Update `scripts/staff-catalogues.test.ts` and replace old
   absence checks with checks of the footer and field behavior.
4. **Verify each PR.** Observe the new behavior assertions fail before editing product code. Run
   changed files with `pnpm --filter @waitron/till exec vitest run <files>` and the touched shared,
   UI and Workforce suites. `form-counts.test.ts` owns wording, including Galician zero, one and two
   (“1 campo non é válido.” and “2 campos non son válidos.”). Callers assert counts via
   `invalidFieldsMessage(count)`. Update `docs/backlog.md` for the part that lands and document any
   shared recipient-fields API change in the shared pieces and design system. Show Lane P before and
   after in English and Spanish at 390 px and desktop in light and dark. PR description entry
   `Design rule change: none (applies the 6 December rule)`.

Estimate 45–80 changed production lines and 65–110 test lines for the first PR, and 40–75
production and 75–125 test lines for the second. The split gives each three hours for focused tests
and pictures across the existing forms. Add Galician to the formatter in the PR with its first Till
caller. Folded in the watcher’s 14 December 17:20 clearance. Build after A2010 5a-1. Box pages and
the fiscal and restore work stay in their assigned slices.

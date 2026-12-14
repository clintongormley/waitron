# A1998 · Finish the till’s Galician wording

## Reuse search

- `rg -n 'galician|CODE_TABLES|helpText' apps/till/src/i18n` finds typed topic maps and `t`, `codeMessage` and `helpText`. Extend those owners. `rg -n 'tillDiscounts|tillHardware|tillTableChange|checkWords' scripts/staff-catalogues.test.ts` finds the existing checks to extend.
- `rg -n 'discount_check\.|copied_bill\.|counter_check\.|equipment\.' apps/till/src/{screens,state,widgets}` finds the views and browser fixtures to reuse. The runtime audit on `771141265301069dfc42cd1d7edccc3c085529f3` found 270 missing of 2,921 keys, 70 also missing in Catalan, 64 refusal rows and two help gaps. [Inventory](2026-12-14-e-a1998-schedule-transfers.md#remaining-work-for-watcher-placement)
- The watcher wrote in Lane E’s `questions.md` at 20:48 on 14 Dec, “plan all the remaining untranslated till entries (about 270) as one plan, in at most two PRs.” Each three-hour cut expands the staged `gl-ES` preview. Follow [C125’s sourced-wording process](../specs/2026-11-30-c125-regional-languages.md#producing-and-checking-words).

Claude reviewed the plan. The watcher cleared it at 22:14 on 14 Dec 2026 with the design, wording, test and handoff changes recorded below.

## Current design and pieces used

- Follow Discounts `dt-a`–`dt-e` (29 Nov, discounts spec §6), Cancel and approval frames `c5`, `c5b`, `c7` and `c11` in `mockups/2026-12-08-cancel-items/` (8 Dec, `c5` amended 11 and 12 Dec) with [PIN and approval steps](../../../DESIGN.md#pin-and-approval-steps-till) and Order `b4` (9 Dec, quieter-order spec §4), Counter `c3`/`c6` (9 Dec, Counter spec §5), and collection R1/R2/R6 (7 Dec, A1914 §§4 and 6). Follow Hardware’s 13 Dec rule and the 7 Dec built-screen rule for undrawn screens. The unpaid-departure previews follow the built screen while Close without paying is pending. [Current drawings](../../../DESIGN.md#current-drawings)
- Reuse the step sheet, choice tiles, amount formatting and footer in `widgets/{discount-sheet,discounts-check-dialog,cancel-sheet,approval-step,copied-bill-dialog}.ts`. Keep the equipment, device, profile and late-send widgets, `widgets/first-read-notice.ts`, and `problem-report.ts`’s shared UI controller.

## PR 1 · Discounts, cancel and billing

The Real Academia Galega defines *desconto* as «Acción de descontar», *de balde* as «Gratis», and gives *anular* as a synonym for *cancelar*. The till uses *desconto* for a reduction, *de balde* for free dishes, *cancela* for a dish and *anular* for the original receipt. This matches the staged order and correction wording. [Desconto](https://academia.gal/dicionario/-/termo/desconto), [de balde](https://academia.gal/dicionario/-/termo/balde%2C%20de), [cancelar](https://academia.gal/dicionario/-/termo/cancelar)

- Stage 148 keys with `galicianDiscounts` in `i18n/strings/discounts.ts` and `strings.ts`, plus `pay-gl.ts`, `floor.ts` and `find-bill-gl.ts` for free items, cancellation, unpaid departure and reprints. Fill 28 adjustment, billing, fiscal and print refusal rows in `i18n/codes.ts`. The seven `bill.*` rows in `tillTableChangeCodes` go with PR 2. A course of dishes uses «quenda de pratos» in `group.*`, a work shift uses «quenda» and the Counter round uses «rolda».
- Add Galician cases for `tillDiscounts` and `tillDiscountCodes`. In `i18n/codes.test.ts`, cover the two seating refusals, with both amounts and without, and the unnamed set-menu dish. Check visible wording in `till-app-discounts-check.test.ts` and `widgets/{cancel-below-paid,unpaid-departure-dialog}.test.ts`. Estimate 190–235 product and 35–60 test lines.

The watcher’s 22:50 note adds receipt language names to PR 1. Reuse Spain’s `contentLanguageNames` and the registry’s `languageDisplayName` check for all five choices. The Xunta lists «español ou castelán», «catalán - valenciano», «galego» and «éuscaro». Use Castelán, Catalán, Valenciano, Galego and Éuscaro as the picker labels. [Xunta language codes, p. 46](https://ficheiros-web.xunta.gal/transparencia/normativa-tramitacion/cmatv/CMATV-documento-especificacions-produto.pdf#page=46)

## PR 2 · Equipment, service and staff

- Resolve 122 gaps through `i18n/strings/{pay-gl,floor,order-gl,kitchen,recovery,sign-in}.ts`. Retire `equipment.option_a4` and `action.send_to_prep` and the Hardware selector exclusion after checking callers. Fill 36 refusal rows and `help.more.equipment` and `help.more.profile` in `i18n/help-strings.ts`. Use `t(key, locale)` for the three time-zone refusals and extend their `codes.test.ts` cases.
- Cover Hardware and Tables through the whole-catalogue parity check. Exercise `widgets/{equipment-dialog.nfc.a11y,device-sheet,profile-dialog,late-send-dialog}.test.ts`, `till-app-copied-bill.test.ts` and `till-app.problem-report.test.ts`. Estimate 165–215 product and 50–80 test lines.
- Use existing `topics`/`checkWords` in `scripts/staff-catalogues.test.ts` for full staged Galician parity against English for keys, help and `CODE_TABLES`. Keep the Hours placeholder handling and wrap individual refusals as one-row tables. CI will then require Galician for new till text. Rerun the audit and require zero gaps. Give Lane K the 70 shared gaps and inline fallbacks for Catalan, including the unnamed dish in `set_menu.moves_with_set_menu`. Ask Lane K to add the same whole-catalogue check for Catalan and Valencian when it fills those gaps. The owner’s 30 Nov decision puts Catalan and Valencian first.

## Checks and handoff

- Run `pnpm exec vitest run scripts/staff-catalogues.test.ts` and `pnpm --filter @waitron/till exec vitest run` with the named cases red then green. Check placeholders, markup, plurals and anchors. Capture Lane P previews at 390 and 1440 px, light and dark. For shared wording changes, search dependent packages’ tests for `gl-ES` and run the matching cases (watcher, 14 Dec 22:04). Land after Lane P clearance and green current-head CI.
- Lane E checks Workforce parity, `help-guide.test.ts`, both clock dates in `till-app.box-time.test.ts` at 390 px, and the shared read labels. Use existing Counter cases for «rolda», invoice limits, email-to-print fallback, payments and refunds. Check pairing against Dashboard Devices and list the deferred-close help rename as pending the Dashboard’s Galician page and export action names. [Language backlog](../../backlog/languages.md)
- Run pairing, sign-in, reload and a sale with Galician offered in the release candidate. Check roster and picker eligibility, Find a bill’s staff filter, Hours’ authors and same-name role labels with Lane K’s four actual Galician built-in names. Record each result or wait in the final PR. Update `docs/backlog.md` and `docs/backlog/languages.md`. After PR 2, write `READY: A1998 till complete` with any pending checks and the new Galician parity requirement. Lane K owns cross-surface release checks and enablement. [Rollout checks](2026-12-11-h-a1998-galician-till.md)

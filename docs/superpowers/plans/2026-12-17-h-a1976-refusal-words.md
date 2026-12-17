# Lane H · A1976-LOOK · PR 3 words only

## Reuse search

`rg` for `authorization.not_permitted`, `management_session.required`, `Wrong PIN.` and `grant approval`
across apps, packages and docs, then `codeMessage`, `approverRefusal` and `lateSendApprovalAsked` in
`apps/till/src` (paths below). Both permission refusals share a code (`packages/identity/src/authorize.ts:73–80`).
Searched for `approverId`, `override?.personId` and `asking.refused`. A request sent with an approver’s PIN
uses the approver sentence for `authorization.not_permitted` even after dismissal, unless it has its own words.
Reuse the choice in `overrideErrorText` wherever the same context survives. Keep “Wrong PIN.” and both PIN keys in `i18n/strings.ts`.

## Current design

- [PR 3, lines 54–57](2026-12-09-a1976-refusal-box.md#the-split) · `~/waitron-campaign-shared/mockups/2026-12-09-refusal-look/NOTES.md`.
  Owner chose two permission sentences on 9 Dec 2026 at 21:50 (551–646). Keep r12’s words only.
- [Current drawings](../../../DESIGN.md#current-drawings) · [A2037, The rule and queued work](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule),
  owner 13 Dec 2026. Keep `e1b` for PINs, `e3` for forms and `t-r2/r4/r5-…-line` for orders,
  windows and sheets. These supersede r12’s box over controls.

## Pieces used

- Till approval and order messages use `widgets/{supervisor-override-dialog,pin-dots,counter-error-message,refusal-box}.ts`,
  `formMessage` in `packages/ui-core/src/components/wt-form-actions.ts` and `packages/ui/src/components/wt-foot-button-bar.ts`.
- Dashboard Diagnostics keeps `apps/dashboard/src/widgets/dashboard-read-notice.ts` and `packages/ui/src/first-read-notice.ts`.

## Test first, then change the words

- [ ] Pin all three sentences in till `i18n/codes.test.ts` and Dashboard `i18n/t.test.ts` (replace the old Valencian expectation).
  Use NOTES 615–625, 454–460 and 517–525 respectively for `en`, `es`, `ca-ES`, `ca-ES-valencia`.
  For `gl-ES` reuse “Non tes permiso para facer iso.” from Dashboard and add “Esta persoa non ten permiso para dar a aprobación.” and “Non iniciaches sesión.” (proposed).
- [ ] In `widgets/supervisor-override-dialog.test.ts` check once that a refused manager gets the approver sentence.
  In `till-app-late-send.test.ts` check the reply after Cancel during Send.
  In `till-app-bill-discounts.test.ts` check Remove with and without approval and keep the discount.
  In `till-app-adjustments.test.ts` check a refused adjustment.
- [ ] Where the screen chooses the words after approval closes, check the exact English approver sentence once each.
  Use `till-app-parties-closing.test.ts` for Finish table, `till-app-adjustments.test.ts` for Cancel item,
  `till-app-bill-payments.test.ts` for Refund, `till-app-close-without-paying.test.ts` for Close without paying
  and `widgets/give-back-dialog.test.ts` for a later card part.
  Run `pnpm --filter @waitron/till exec vitest run <named files>` and likewise for `@waitron/dashboard`.
  Watch the old wording fail, then rerun after the edits and check the passing counts.
- [ ] **“You do not have permission to do that.”** Set the till default for `authorization.not_permitted` in `i18n/codes.ts`.
  This covers Remove, Move booking without an approver, late dish changes, allergy Pay and send, transfers and deferred close.
- [ ] **“This person does not have permission to grant approval.”** Add `override.not_permitted` in `i18n/{strings,strings/sign-in}.ts`.
  For this code use it in `overrideErrorText` (including Move booking with a PIN). After dismissal pass that key
  to `setErrorKey` in `screens/till-late-send.ts:87` so the order still names the approver.
  Keep caller messages first, including `discount_check.approver_refused`, and preserve Pay, Hours, Cancel credit and box clock wording.
- [ ] When approval closes, use the same key for the refused approver in `screens/{finish-table,item-cancellation,till-bill-refund,close-without-paying}.ts`
  (the last replaces Left without paying). Carry only the wording choice to `widgets/{bill-refund-dialog,close-without-paying-screen}.ts`.
  In `state/bill-discounts-controller.ts` preserve the approver wording at `asking.refused` (544) and in
  `screens/till-adjustments.ts` after closing approval (622). Keep the existing past-limit message.
  In `widgets/{give-back-dialog,give-back-steps}.ts` use each send’s override only to choose words. Keep retries and card steps unchanged.
  Leave the PIN-only `APPROVER_REFUSALS` set, authentication, server replies and booking payment and station flows alone.
- [ ] **“You are not logged in.”** Change only `management_session.required` in `apps/dashboard/src/i18n/codes.ts`. Keep Dashboard permission text (NOTES 558–567), login heading and session handling.
  Show a Diagnostics refresh failure after a successful read in isolation (`diagnostics-screen.ts:319–326,453`).
  Label the picture as a component check. The login page hides this code (`login-screen.ts:1232`).

**Pictures for lane P** · Capture both refusals, the late reply and Diagnostics locally at 390 and 1024 px, English and Spanish, light and dark. Check wrapping and reachable buttons.
Remove only the words clause from [A1976](../../backlog/till.md#a1976-refusals-the-person-notices). Leave layouts open.

**Estimated added lines** · Product 45 · Tests 95 · Backlog 0 (deletion only).

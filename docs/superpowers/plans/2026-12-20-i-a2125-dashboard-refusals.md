# A2125 · Dashboard refusals and master keys

## Reuse search

At `b4a8cda519`, `rg` in `apps` and `packages` for `ListRefusalActions|floating-dismissible|formMessage|<wt-toast|master_key_shown.print_failed` found three fits. Reuse Modules’ Disconnect handling and sign-in’s action row. Extend the shell’s notice stack. Reserve Retry panels for failed reads.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) and [A2037, The rule and Retired](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule), owner 13 Dec 2026. Use `e3-form-line` (16 px above, 12 px below). Set aside `e2` and the outlined session notice.
- [Refusal line](../../../DESIGN.md#refusal-line) keeps the box without a button row (`r7b/r9/r10/r14/r16`, owner 9 Dec 2026, always floating 10 Dec). Say only what failed (owner 5 Dec). Keep existing formats.

## Pieces used

- Under `packages/ui/src/`, keep `list-refusal-actions.ts` and `components/wt-{data-table,row-actions,banner,icon-button}.ts` for the table, menu, floating box and ✕.
- Use `packages/ui-core/src/components/wt-form-actions.ts` (`formMessage` with `formMessageStyles`) alongside `wt-input.ts` and `wt-button.ts`.

## One PR

Staff see one reason and keep their controls. Estimate 160–210 product lines and 260–370 test and guard lines. Leave authentication, permissions, fiscal work, key handling, camera behaviour and alert delivery unchanged.

Dashboard paths start at `apps/dashboard/src/`. First watch each new assertion fail, then rerun after the change.

1. **Modules** · Route both `payment.provider_in_use` paths through `disconnectError` and `#listRefusal` in `screens/modules-screen.ts:207–231,632–639`. Remove `refusedDisconnectId`, toast and styles. In `screens/modules-screen.disconnect.test.ts` check one floating box below the headings without moving rows, no request when a reader is active, refresh after server refusal, persistence through background reads and clearing on ✕ or next action.
2. **Late save** · In `dashboard-app.ts:606–629,2264–2304` place `wt-banner variant="floating-dismissible"` first in the shell’s floating stack below the page actions at the right, including the floor editor slot, 8 px above any visible toast. Keep it through navigation until ✕, replacement or session end so leaving a page cannot hide a missed save. Set `--wt-floating-refusal-position` to `relative` there. Use translated `closeLabel` and `wt-close`. Use `ListRefusalActions.closeAndFocus` to return focus to the page heading on ✕. Check Floor plan Save, Add printer and Add device at 1280 px in `dashboard-app.test.ts` (watcher 20 Dec, 04:01 and 04:05). Check focus, navigation away and back, wording, dismissal, no shift or alert overlap, session isolation and still-open dialogs in `dashboard-app.venue-settings-unsaved.test.ts` and `screens/menus-screen.test.ts`.
3. **Sign-in** · Expiry and suspension explain why sign-in reopened. Show their unchanged words on the shared red line above the active method’s primary button until the next edit or press (`screens/login-screen.ts:72–76,1180–1181,1230–1240`). Check both alerts, a second expiry after signing back in, remembered methods, generic login failure, silent `management_session.required` and plain reset notices in `screens/login-screen{,.a11y}.test.ts` and `dashboard-app.test.ts`.
4. **Master key** · Use the shared red line in `packages/ui/src/components/wt-master-key-box.ts:150–155` and `wt-qr-scanner.ts:303`. Put Copy and Print failures above the buttons and wrong-code feedback below the video. Balance wrapped lines on Device and Pay (watcher 04:05). Keep test markers on the text. Check one warning, position, retry, continued scanning and camera status in sibling `wt-{master-key-box,qr-scanner,master-key-input}{,.a11y}.test.ts` and `apps/setup/src/screens/done-screen.recovery-pack.test.ts`.
5. **Print** · Drop the Download instruction in `i18n/strings.ts:2046,7472`, `i18n/strings/backup-recovery.ts:24`, `packages/ui/demo/main.ts:995` and the key box accessibility fixture. In `widgets/recovery-pack-dialog.test.ts` check English, Spanish, Catalan, Valencian and Galician, with Download available and Continue still waiting.
6. **Guard** · Extend `scripts/shared-refusal-lines.test.ts:88–89` across apps and packages. Catch literal and bound error toasts, allowing only `alert-toast` in `widgets/alert-toast.ts:94` and `tax-office-toast` in `dashboard-app.ts:2309`. The latter includes a refused Save (:1445–1459). Keep the refused Save under A2037 in `docs/backlog/till.md` pending a placement decision. Remove both retired demo examples at `packages/ui/demo/main.ts:130,133`. Keep till checks and catch both components’ local lines. Restore the Modules toast once to prove failure, then remove it and verify information toasts pass.

Run `pnpm --filter @waitron/<package> exec vitest run <files>` and `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. Include `apps/till/src/widgets/{equipment-scanner,equipment-dialog,device-sheet,pay-equipment}.test.ts` (Device and Pay inherit the scanner line for wrong stickers) and `packages/fiscal-verifactu/src/setup/first-hour-recovery-pack.browser.test.ts` unchanged.

Update `docs/developers/{shared-pieces,design-system}.md` and retire only covered A1976/A2037 work in `docs/backlog.md` and `docs/backlog/till.md`. Give Lane P before/after pictures of Modules, late Menus save, sign-in, Dashboard and Setup key failures and wrong QR (including Device and Pay on the till) at 390 and 1280 px, English and Spanish, light and dark. Use sample keys. Record changed assertions in the PR and include this request for Lane P alone.

> Design rule change: Remove the Products takeaway VAT download exception at DESIGN.md:976. The refusal sits above Download (`apps/dashboard/src/widgets/product-editor.a11y.test.ts:622`). Record the cleared late-save and sign-in placements and dismissal rules and the temporary tax-office exception.

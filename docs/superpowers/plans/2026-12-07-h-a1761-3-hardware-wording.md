# Call the till's equipment Hardware in English and Spanish

Staff see **Hardware** when they open **More → This device** or use the contactless button on Pay.
The menu opens **This device's hardware** in English and **Hardware de este dispositivo** in
Spanish. The label, warnings, scan instructions and table-service guide use the same terminology.

## Current design

- The More menu follows the owner-approved 1 December
  `2026-12-01-floor-menu/floor-menu-two-layers.html` frames `#phone` and `#wide` and
  [two-layer design §1](../specs/2026-12-01-till-floor-menu-two-layers-design.md#1-two-layers-owner).
  The former one-layer `aj` 1 is set aside. Pay follows the till redesign §7 and its 26 November
  approved Pay drawings. The 6 December 23:15 answer “Both” in the watcher's
  `desk/done/20261206-2248-h-equipo-word.md` supplies the later English and Spanish label.
- Reuse the More menu row and its Help badge in `apps/till/src/widgets/till-shell-menus.ts`,
  the shared dialog in `equipment-dialog.ts`, the shared Pay sheet in `device-sheet.ts`, and the
  sticker and QR prompts in those widgets and `equipment-scanner.ts`. Use the existing message
  keys. The current design's patterns call for the same shared pieces at every width.

## Change and check

- [ ] In `apps/till/src/widgets/till-shell.menu-help.test.ts`, check the rendered **Hardware** row
  in English and Spanish. In `device-sheet.test.ts`, check the Pay sheet title and the accessible
  button label with the printer warning. Run both files with
  `pnpm --filter @waitron/till exec vitest run src/widgets/till-shell.menu-help.test.ts src/widgets/device-sheet.test.ts`.
  See the old Equipment and Equipo labels fail the new expectations.
- [ ] Update the English and Spanish values in `apps/till/src/i18n/strings.ts` for the menu, title,
  Pay sheet and its printer warning, and the QR and NFC wording. Update the till's
  `device.equipment_held` message in `i18n/codes.ts`. The English and Spanish help bubble in
  `i18n/help-strings.ts` already names the actual printers, reader and drawer. Check its badge
  still offers that help in the new row. Use specific device names where they read naturally.
  Keep Catalan and Valencian, API keys, Dashboard, hardware behaviour and the separate station
  and payment-refresh cuts outside this change.
- [ ] Update `apps/server/src/guide/{en,es}/table-service.md` and keep its `#equipment` section ID.
  Remove only the wording task from A1761 in `docs/backlog.md`. Rerun the two browser test files,
  the Server guide checks and the queue's fiscal and menu guards. Capture the running till's More
  and hardware controls at 390, 844 × 390 and 1280 in light and dark for Lane P and the owner.
  Pass the wording rule to Lane P with the PR's `Design rule change` line.

Expect about 20 changed product text lines, 20 guide and backlog lines, and 25 browser test lines.

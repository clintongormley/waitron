# A1851 Dashboard paired confirmation

After you pair a device, the Dashboard names it, shows where it prints through its profile, and
lets you open its printer settings, add another device, or finish. This slice is frame m5.
The device's own screens, list and editor redesign, and print-agent wording stay in their later slices.

- **Current design** — `DESIGN.md` → Current drawings → Devices and pairing. Frame
  `mockups/2026-12-04-devices-pairing/m5.png` and the [spec][spec], decision 8 and Part 3 m5,
  listed as approved on 4 December 2026. The owner was shown m5 and answered about m4. The
  spec keeps m5 as drawn. Part 4 governs when the printer sentence applies.
- **Pieces used** — compact `packages/ui/src/components/wt-modal.ts`, the heading icon slot in
  `wt-dialog.ts` with `wt-icon`'s check and the success colour already used in
  `widgets/device-pairing-fields.ts`, and
  `wt-form-actions` and `wt-button` for the two footer actions. Use the existing muted text and
  inline link styles, `navigation.ts`'s `devicesAddress` and the shared `leftToBrowser`.
  Printer names come from resolved device equipment and use
  `conjunctionList` from `packages/shared/src/list.ts` if there is more than one.

- [ ] In `apps/dashboard/src/screens/devices-screen.test.ts`, update the English and Spanish
  compact-confirmation cases with a POS accept result. Assert “Bar 2 is paired”, sign-in and
  the two button variants, keeping the hold and reopening assertions. Extend the refresh case
  to check for a delayed device row, then the named inherited printer and real Edit address.
  Contrast a printing profile without an inherited printer with a non-printing profile
  that still has one configured. Keep the kitchen case without sign-in. Update the existing
  confirmation assertions in `devices-screen.a11y.test.ts` and `device-pair.unsaved.test.ts`
  and exercise the printer link by keyboard. Run these changes first and observe them fail.
- [ ] In `apps/dashboard/src/screens/devices-screen.ts`, keep the accepted id, name and form
  factor in `added`. Put the template and printer summary in `widgets/device-pairing-fields.ts`
  to stay below the screen's cap. Use `isSharedDisplay` on the accept result to omit sign-in
  for kitchens, as A1848 requires. Once the refreshed row and its profile are known, show
  **Change its printers** if the profile has `print-receipt`. Name available, inherited
  receipt, slip and invoice printers once each in a polite status region. Keep the link
  usable when a printing profile has none to name. Use `devicesAddress(this.profileFilterId, id)`.
  A plain click closes confirmation then calls `#editFromList`. Edit returns focus to the page
  heading. Use `action.done` and replace the old prompt in `i18n/strings.ts` (English and
  Spanish) and `i18n/strings/devices.ts` (Catalan and Valencian).
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/devices-screen`
  with `src/screens/device-pair.unsaved.test.ts` and run Dashboard typecheck. Compare at 1280
  px beside m5 in both themes and capture 390 and 1440 px in light and dark in English and
  Spanish. Keep the pictures in lane receipts for Lane P and the owner. List the kitchen
  and printer cases that differ from m5 in the PR. Add the new printer shortcut to the
  existing Demo pairing steps in both `apps/server/src/guide/{en,es}/table-service.md` and
  run the Server guide content check. Advance A1851 in `docs/backlog.md` after verification.
  Run finish-branch and confirm current-head CI before landing with the owner's picture approval.

Estimate +100/−45 product and copy lines, +95/−25 test lines, and +6/−2 guide and backlog lines.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-3--the-dashboards-pairing-dialog-frames-m2m5

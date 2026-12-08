# A1851 Dashboard paired confirmation

After you pair a device, the Dashboard names it, shows where it prints through its profile, and
lets you open its printer settings, add another device, or finish. This slice is frame m5.
The device's own screens, list and editor redesign, and print-agent wording stay in their later slices.

- **Current design** — `DESIGN.md` → Current drawings → Devices and pairing. Frame
  `mockups/2026-12-04-devices-pairing/m5.png` and the [spec][spec], decision 8 and Part 3 m5,
  approved 4 December 2026. Part 4 governs when the printer sentence applies. A1848's kitchen
  profiles do not offer staff sign-in.
- **Pieces used** — compact `packages/ui/src/components/wt-modal.ts`, the heading icon slot in
  `wt-dialog.ts` with `wt-icon`'s check as used by `widgets/equipment-profile-picker.ts`, and
  `wt-form-actions` and `wt-button` for the two footer actions. Use the existing muted text and
  inline link styles, `navigation.ts`'s `devicesAddress` for the link and the current Devices Edit
  path for a plain click. Printer names come from resolved device equipment and use
  `conjunctionList` from `packages/shared/src/list.ts` if there is more than one.

- [ ] In `apps/dashboard/src/screens/devices-screen.test.ts`, update the English and Spanish
  compact-confirmation cases to assert “Bar 2 is paired”, the sign-in sentence and the two
  button variants, keeping the hold and reopening assertions. Extend the existing refreshed
  device case to check that the printer sentence and link appear only once the accepted
  device's row supplies an available inherited printer. Assert the real device address and
  that activating it opens this device's Edit modal, leaving no paired modal behind. Keep
  a kitchen case that omits sign-in and the printer line. Run the new assertions first and
  observe the failures.
- [ ] In `apps/dashboard/src/screens/devices-screen.ts`, keep the accepted id, name and form
  factor from the existing response in `added`. Use the refreshed row for that id and its
  current profile. Name available resolved receipt, slip and invoice printers whose selection
  is the profile default, counting each printer once. A missing row, profile or inherited
  printer leaves the paired message and both actions usable. Open the existing editor after
  closing confirmation and preserve new-tab link gestures. Put the confirmation template in
  `apps/dashboard/src/widgets/device-pairing-fields.ts` to stay below the screen's file cap.
  Replace the old prompt in `i18n/strings.ts` and `i18n/strings/devices.ts` with the m5 strings
  in all Dashboard locales. Use the existing Done label and keep the existing pairing lifecycle.
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/devices-screen`
  and Dashboard typecheck. Compare at 1280 px beside m5, and capture 390 and 1440 px in light
  and dark in English and Spanish for Lane P and the owner. Update the Demo device steps in
  both `apps/server/src/guide/{en,es}/table-service.md` using the existing heading, and advance
  A1851 in `docs/backlog.md`. Finish with Claude run-it and current-head CI.

Estimate +90/−45 product and copy lines, +65/−20 test lines, and +6/−2 guide and backlog lines.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-3--the-dashboards-pairing-dialog-frames-m2m5

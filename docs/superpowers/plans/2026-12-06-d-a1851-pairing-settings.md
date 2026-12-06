# A1851 Dashboard pairing settings

After matching a device's number, you can see that it matched and choose a profile by name and
kind before pressing **Pair**. This delivers frame m4 in the [approved design][spec], decision 8
and Part 3. The paired confirmation with the printer link (m5), the till screens, the Devices
list and editor, the dedicated guide and print-agent wording are later slices.

- [ ] In `apps/dashboard/src/screens/devices-screen.test.ts`, extend “a right number moves to
  settings with the name filled in” to check the green match message's text, the visible profile
  names and kinds, and the absence of an internal description. In the existing Back and
  returning-device cases, check that reopening still offers settings without checking the
  number again, and that only a still-listed, active returning profile starts selected. Check
  that an unselected group and a profile refusal show their message beside the choices. Run the
  changed assertions first and see them fail for the missing match text and profile list.
- [ ] In `apps/dashboard/src/screens/devices-screen.ts`, keep the checked number in the current
  settings step after a successful check. Show a decorative check and “{number} matches.”
  For settings reopened under a claim that already exists, show “Number matches.” when this
  step has no number to display. Move focus to Name after a successful match. Use the existing
  `wt-input`, `wt-modal`, form feedback and draft. Keep Edit's combobox. For Pair, render a
  native radio group under “What will it be used for?” using the labelled radio-row pattern
  in `apps/dashboard/src/widgets/device-profile-kitchen.ts` and the existing group error
  renderer. Each choice shows the profile's name and `device_profiles.kind.*` label. Keep the
  current name and profile payload, unsaved-draft handling, Back and existing refusal mapping.
  Keep the edit form available after a refusal and prevent another submission during a save.
  Use the four Dashboard catalogues in `apps/dashboard/src/i18n/strings.ts` and
  `apps/dashboard/src/i18n/strings/devices.ts`. If the screen would cross its 2,500-line cap,
  put the pairing choices' render function and styles in `widgets/device-pairing-fields.ts`.
- [ ] In `devices-screen.a11y.test.ts`, use real keyboard input to pick a profile and submit
  from Name, and retain the settings checks at phone and desktop widths. Adapt selection
  helpers in that file and `devices-screen.save-state.test.ts` if used by Pair. Run the three
  focused Dashboard files and Dashboard typecheck. Capture 390 and 1440 px in both themes and
  English and Spanish beside m4 for Lane P and the owner's picture decision.
- [ ] Update the existing pairing steps in the English and Spanish `apps/server/src/guide/*/table-service.md`
  and the A1851 entry in `docs/backlog.md` when verified. Run `guide-content.test.ts` and
  `scripts/guide-links.test.ts`. Finish with the Claude run-it review and current-head CI.

Estimate about +100/−30 product and copy lines and +150/−75 test lines, including replacement
of Pair combobox interactions and retention of their behavioral assertions. This slice uses the
existing pairing checks, hold and save request.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-3--the-dashboards-pairing-dialog-frames-m2m5

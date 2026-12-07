# A1851 Dashboard pairing settings

After matching a device's number, you can see that it matched and choose a profile by name and
kind before pressing **Pair**. This delivers frame m4 in the [approved design][spec], decision 8
and Part 3. The paired confirmation with the printer link (m5), the till screens, the Devices
list and editor, the dedicated guide and print-agent wording are later slices.

- [ ] In `apps/dashboard/src/screens/devices-screen.test.ts`, extend “a right number moves to
  settings with the name filled in” to assert the match text and the visible names and kinds.
  “Back after a match” keeps the same number without another check. “A row this login is
  already pairing” opens on its existing claim without a number the tab never checked.
  Keep the returning-profile and refusal cases. Assert that an empty or removed choice shows
  its error beside the choices. Test empty and removed choices in the shared row. On Devices,
  pressing Pair with no choice shows the error, focuses the first radio and sends no save.
  Run the new assertions first and observe the expected failures.
- [ ] In `apps/dashboard/src/screens/devices-screen.ts`, keep the checked number in the existing
  `#matchedAsks` entry beside its `createdAt`. Show a decorative check and “{number} matches.”
  when the current request has that entry. Move focus to Name after a fresh match. Reuse the
  existing `wt-input`, `wt-modal`, form feedback, save request and draft. Keep the Add a device
  underlay out of view in settings, with Back restoring it. Size the settings dialog to its
  content, within the viewport, and keep the footer visible while the body scrolls. Keep Edit's
  combobox and reuse the Name field between Pair and Edit.
  Reuse the returning-device hint in settings. Update the identity fields comment for the
  separate profile controls.
- [ ] Extract the labelled radio-row markup and token styles from `widgets/device-profile-kitchen.ts`
  to `widgets/radio-choice-row.ts` and use them in both places. Keep the kitchen widget's change
  behavior and descriptions. In `widgets/device-pairing-fields.ts`, render a fieldset titled
  “What will it be used for?” with the name and `device_profiles.kind.*` label per choice. Attach
  the group error to the selected radio, or to the first when none is selected. Treat a profile
  absent from the current list as unselected. Pairing uses full-width rounded rows with the
  choice tile’s border and teal selection tokens. Kitchen keeps its plain rows. List the shared renderer in `docs/developers/shared-pieces.md`.
  Add the two strings to the four Dashboard catalogues in `i18n/strings.ts` and `i18n/strings/devices.ts`.
- [ ] In `devices-screen.a11y.test.ts`, use real keyboard input to pick a profile and submit
  from Name. Adapt Pair interactions in that file, `devices-screen.save-state.test.ts` and
  `device-pair.unsaved.test.ts` with their existing assertions, including the reconnect case.
  Run the four named Dashboard screen files, the existing kitchen choice cases in
  `device-profiles-screen.test.ts`, and Dashboard typecheck. Capture 390 and 1440 px in both
  themes and English and Spanish, plus the 1280 px m4 comparison with differences listed,
  for Lane P and the owner.
- [ ] Update the A1851 entry in `docs/backlog.md` when verified. The current Demo guide already
  describes choosing a profile. Its dedicated Devices guide comes in Part 5. Finish with the
  Claude run-it review and current-head CI.

Estimate about +145/−55 product and copy lines and +175/−85 test lines. Most test edits replace
Pair combobox interactions while preserving the original assertions.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-3--the-dashboards-pairing-dialog-frames-m2m5

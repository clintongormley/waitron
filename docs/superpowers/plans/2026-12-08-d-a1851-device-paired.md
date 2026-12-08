# A1851 Part 2 — confirm pairing on the device

After a manager pairs a device, the device shows its name and venue for two seconds before opening
its usual first screen. A till opens sign-in. A kitchen display opens its board.

## Current design and pieces used

- **Current design:** [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) lists
  `mockups/2026-12-04-devices-pairing/d4.png` and [A1851 Part 2, frame d4 (F20)](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-2--the-devices-screens-frames-d1-d3-d4-d5).
  The owner approved the frame and spec on 4 December 2026 (decision 6).
- **Pieces used:** the heading and text use the current `apps/till/src/screens/till-enrol-screen.ts`
  form column and type tokens. Use the `check` from `packages/ui/src/components/wt-icon.ts` with the
  success colour, with an outline ring sized for d4. Use `packages/ui/src/components/wt-spinner.ts`
  with announced status text as on d2. Keep the screen’s existing language, theme and About controls.
  The name follows DESIGN.md’s “Device, box and printer names” rule.

## Build and check

- [ ] In `apps/till/src/screens/till-enrol-screen.test.ts`, extend the approval case to check that
  the confirmation appears before `enrolled`, that it uses the saved device name and venue, and
  that exactly one event with the same id fires after 2,000 ms. Cover a kitchen display and an
  unavailable identity read. Extend the teardown case to cover removal while d4 is visible.
  Run `pnpm --filter @waitron/till exec vitest run src/screens/till-enrol-screen.test.ts` and see
  the confirmation and timing assertions fail on the current screen.
- [ ] Pass the venue name already read by `apps/till/src/till-app.ts` to the enrol screen and
  through `apps/till/src/screens/till-device-chooser.ts` for its embedded screen. On `approved`,
  show d4 and schedule the existing `enrolled` event with `TickingClock.schedule` after 2 seconds.
  Read `getDeviceIdentity` once during the confirmation and use its name and form factor only if
  its id matches the approved request and the screen still shows that confirmation. Cancel the read
  and timer on teardown. Start with the submitted name and neutral “Opening…” text. For a known
  till show “It’s now part of {venue}. Staff can log in.” and “Opening log in…”. On a kitchen
  display say “It’s now part of {venue}.” and “Opening kitchen screen…”. Add English and Spanish
  in `apps/till/src/i18n/strings.ts`. The existing parent handlers still choose where to go.
- [ ] Re-run the enrol suite, `till-enrol-screen.a11y.test.ts` in both themes, and
  `till-device-chooser.test.ts` with its approved-join case asserting navigation after the pause.
  Capture d4 and the destination together at 390 px and 1440 px, in English and Spanish, light
  and dark. Compare them with d4 and get Lane P and owner picture clearance before landing.
  Update the A1851 backlog for d4 when the change works. The Start over controls (d3/d5), devices
  list and editor, guide and print-agent wording stay with the remaining A1851 cuts.

Expect 65–100 added product lines and 50–90 added test lines. Use the existing pairing protocol and
sign-in rules. The pull request records the d4 confirmation as a design rule change.

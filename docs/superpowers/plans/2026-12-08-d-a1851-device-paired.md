# A1851 Part 2 — confirm pairing on the device

After a manager pairs a device, the device shows its saved name and venue for two seconds before
opening its usual first screen. A till opens sign-in. A kitchen display opens its board.

## Current design and pieces used

- **Current design:** [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) lists
  `mockups/2026-12-04-devices-pairing/d4.png` and [A1851 Part 2, frame d4 (F20)](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-2--the-devices-screens-frames-d1-d3-d4-d5).
  The owner approved the frame and spec on 4 December 2026 (decision 6). The d4 picture shows the
  outlined green ring. On 8 December at 16:39, the watcher cleared the kitchen and failed-read
  wording below for the build and the owner's picture review.
- **Pieces used:** keep the existing `apps/till/src/screens/till-enrol-screen.ts` form column, type
  tokens, language, theme and About controls. Move `pairedHeadingTick` and its styles from
  `apps/dashboard/src/widgets/device-pairing-fields.ts` into `packages/ui/src/paired-heading.ts`.
  Use the same `wt-icon` check with a local outline ring for d4 and keep the heading slot for both
  Dashboard users (`device-pairing-fields.ts` and `equipment-profile-picker.ts`). Update the entries
  in `docs/developers/shared-pieces.md` and `design-system.md`. Use `wt-spinner` with announced
  status text as on d2. Use the saved name under DESIGN.md’s device-name format.

## Build and check

- [ ] In `apps/server/src/till-api.bootstrap.test.ts`, extend the cookieless boot response case to
  assert `venueDisplayName` and the distinct existing issuer name. Run the case before adding the
  field. In `apps/server/src/till-setup.ts`, return `venueDisplayName` from the same venue settings
  read that supplies `fiscalTerritory`. Both boot and menu-state derive the revision from this
  setup. Add the field to `TillInfo` in `apps/till/src/api/device-session-api.ts`. The public boot
  read carries the venue’s name for a browser before pairing. The public menu already uses this
  name when it has a published menu. Pass the field from `apps/till/src/till-app.ts` to the enrol
  screen and through `apps/till/src/screens/till-device-chooser.ts` for its embedded screen.
- [ ] Extend the polling and teardown cases in `apps/till/src/screens/till-enrol-screen.test.ts`.
  Check that d4 shows the saved name and venue, that `enrolled` with the same id fires once after
  2,000 ms on d4, and that removing the screen during d4 suppresses it. Cover kitchen and failed
  identity reads. In `till-enrol-screen.unsaved.test.ts`, remove and put back the same screen
  during both the details read and the pause. The prior visit must never send `enrolled` into the
  new visit. Run the cases to see the new assertions fail before writing the screen.
- [ ] On approval, stop polling and read `getDeviceIdentity` once with a 500 ms deadline. Draw d4
  once with the matching id’s saved name and kind (`kindOfFormFactor`). Show “It’s now part of
  {venue}.” in every case. A till adds “Staff can log in.” and opens with “Opening log in…”. A
  kitchen display shows “Opening kitchen screen…”. A failed read or unknown kind uses the
  submitted name and “Opening…”.
  Schedule the existing `enrolled` event from the rendered d4 with its own manual `TickingClock`.
  Abort the identity read on detach and ignore status replies once the waiting step has ended.
  Use English and Spanish in `apps/till/src/i18n/strings.ts`, matching Dashboard’s “Se ha
  emparejado {name}”. The existing parent handlers still choose where to go.
- [ ] Re-run the changed tests. Add a paired case with an identity stub to
  `till-enrol-screen.a11y.test.ts` in both themes. Extend `till-device-chooser.test.ts` to check
  navigation after the pause. Run the Dashboard `devices-screen.test.ts` and
  `equipment-profile-picker.reader.test.ts` for the moved icon. Compare d4 and the destination at
  390 and 1440 px, in both languages and themes. List differences for Lane P and the owner before
  landing. Update the backlog for d4. Start over (d3/d5), the list and editor, the guide and the
  print-agent wording stay with the remaining A1851 cuts.

Expect 90–140 added product lines and 75–110 added test lines. Use the existing pairing protocol
and sign-in rules.

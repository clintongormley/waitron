# A1844 · Open Device profiles and Printers rows as links

Staff can open a saved device profile or printer in a new tab using the browser’s link controls.
Clicking a row normally opens the existing profile editor or printer details. Back returns to the
list. [Owner’s design and answers](../specs/2026-12-04-items-open-as-links-design.md)

- Start with failing Chromium checks in `device-profiles-screen.test.ts` and
  `printers-screen.test.ts`. Each table tests its exact row address and a slight pointer movement
  between press and release on a blank cell. Check that the ordinary click writes one history step
  and that opening the copied address opens the same item. For Printers, exercise receipt and A4
  rows, one named link per row, and focus returning to the row link. Existing shared table tests
  cover the browser’s modified-click handling. Keep the existing guarded Back cases.
- In `apps/dashboard/src/screens/device-profiles-screen.ts` and `device-profiles-address.ts`,
  use `wt-data-table`’s `rowHref` and `rowLinkDraggable=false` with the existing
  `/device-profiles/profile/<id>` address (encode the id). Route both row and menu Edit through
  `DialogEntryHistory` for `profile`, with General as the default. Keep the existing fresh profile
  read and use its address callback to open once. Return focus to the row link or menu trigger when
  the list renders again. Browser Back closes the editor, including during its read. Cancel and
  Save close through the history helper. Keep Add, saved drafts and copied tab addresses working.
  Check real Back from Edit, the change to one push in the existing address test, dirty Back in
  `device-profiles-screen.unsaved.test.ts`, and a missing profile after a successful list read. Use
  the existing localized `device_profile.not_found` message and keep actual read refusals intact.
- In `apps/dashboard/src/screens/printers-screen.ts`, use the same table options with
  `/printers/view/printers/printer/<id>`. Keep the existing details and guarded address writes.
  Make the name plain text, keep its hints and menu actions, and move test click targets to the
  named row link. Keep the existing missing-printer message in the details window. Run the affected
  Printers accessibility, save-state, detail and calibration suites with the address tests, plus
  the Device profiles accessibility and search cases. Print Queue’s printer names and Print agents
  are later A1844 slices. The phone layout belongs to A1882 and the profile settings to A1849.
- Update the relevant sections of `apps/server/src/guide/{en,es}/{staff,printers}.md`,
  `docs/developers/design-system.md` and the A1844 backlog entry. Capture the lists and opened items
  at 1440 and 390 px in English and Spanish, light and dark. Try Cmd/Ctrl-click, middle-click,
  Copy link and a phone hold. Show the captures in the PR and follow Lane D’s picture rule before
  landing. Run `finish-branch` and land after the required reviews and current-head checks.

Expect about 110–160 production and 140–210 test lines added, including selector updates. Keep
the screen files within their 2,750 and 5,750 line caps by using the existing address helper and
removing the duplicate printer name control.

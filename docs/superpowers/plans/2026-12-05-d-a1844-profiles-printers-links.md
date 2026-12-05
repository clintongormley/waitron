# A1844 · Open Device profiles and Printers rows as links

Staff can open a saved device profile or printer in a new tab using the browser’s link controls.
Clicking a row normally opens the existing profile editor or printer details. Back returns to the
list. [Owner’s design and answers](../specs/2026-12-04-items-open-as-links-design.md)

- Start with failing Chromium checks in `device-profiles-screen.test.ts` and
  `printers-screen.test.ts`. Each table tests its exact row address and a slight pointer movement
  between press and release on a blank cell. Check that the ordinary click writes one history step
  and that opening the copied address opens the same item. For Printers, exercise receipt and A4
  rows, one named link per row, and focus returning to the row link. Keep the common table’s
  modified-click and native link behavior. Row-menu Edit keeps its existing control.
- In `apps/dashboard/src/screens/device-profiles-screen.ts` and `device-profiles-address.ts`,
  use `wt-data-table`’s `rowHref` and `rowLinkDraggable=false` with the existing
  `/device-profiles/profile/<id>` address (encode the id). Route both row and menu Edit through
  `DialogEntryHistory`, clearing stale `view` and `editor` words on ordinary Edit. Open once from
  the address and keep the fresh read. A second row click during the read replaces the pending
  target on that same step. Back cancels the pending read or closes Edit. On Cancel, Save or a failed
  read, go Back for an owned step, or remove `profile`, `editor` and `view`
  from a copied address. Restore focus by row id when the list is drawn again. A missing row after
  a successful list read uses `device_profile.not_found`. Other read failures show the actual refusal.
  Test dirty Back and Add’s saved-draft path in `device-profiles-screen.unsaved.test.ts`. In
  `dashboard-app.test.ts`, keep the Your profile overlay cases, and reopen it from the shell after
  Edit pushes a new step from the list. The push drops the old Forward entry.
- In `apps/dashboard/src/screens/printers-screen.ts`, link to `/printers/view/printers/printer/<id>`.
  Use the existing details window. Make the name plain text, drop its link styling and keep the
  hints and menu actions. Track the existing details history step with `DialogEntryHistory` so
  guarded Close returns to the originating tab and Back cannot immediately reopen the printer.
  Clearing a copied address removes `printer`, `editor` and `step` in place. Receipt and A4 rows
  keep the existing shared `printer` address and receipt-first lookup. Keep the draft guard
  before either move. After both printer lists have been read successfully, correct a missing item’s
  address and show `printer.not_found` on the list. A failed list read shows the read refusal.
  Replace the existing missing-printer expectation. In the Close case, seed an earlier app page
  and check that Back after Close goes to that page.
- Run the changed screen suites, their accessibility, search and save-state cases, the printer
  detail and calibration draft suites, `dialog-entry-history.test.ts` for ownership, clearing
  sibling words and replacing a pending target, and
  `dashboard-app.search-profile-settings.test.ts` and `dashboard-app.search-printer-settings.test.ts`.
  Keep the existing setting search paths. Print Queue’s printer names and Print agents are later
  A1844 slices. The phone layout belongs to A1882 and the profile settings to A1849.
- Update the relevant sections of `apps/server/src/guide/{en,es}/{staff,printers}.md`,
  `docs/developers/design-system.md` and the A1844 backlog entry. Capture the Printers list, both
  lists’ missing-item notice and one new-tab open for each screen in English and Spanish, light
  and dark. Try Cmd/Ctrl-click, middle-click,
  Copy link and a phone hold. Show the captures in the PR and follow Lane D’s picture rule before
  landing. Run `finish-branch` and land after the required reviews and current-head checks.

Expect about 150–220 production and 170–250 test lines added, including selector updates. Keep
net growth below 40 lines in each screen file, 35 in `device-profiles-address.ts` and 15 in
`dialog-entry-history.ts`. Keep the 2,750 and 5,750 line caps. Claude reviewed the plan, and the
watcher cleared it with these changes at 16:22 on 5 December 2026 in Lane D’s questions file.

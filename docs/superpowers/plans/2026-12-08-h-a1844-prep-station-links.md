# A1844 · Open saved Prep stations from links

A manager can open a station from its row or Edit menu link, including in another tab. The
existing Stations list opens with the editor over it. Back closes an editor opened from the
list. Closing a pasted link leaves the list open.

## Current design and shared pieces

- **Current design** · DESIGN.md names the Prep stations and Routes frames `f1`–`f10` and
  [Prep stations §3](../specs/2026-11-29-prep-stations-design.md) (owner, 29 Nov). Frames 1–2
  define the station form. The Stations list uses the existing layout. [A1844 §§2, 4–6](../specs/2026-12-04-items-open-as-links-design.md)
  (owner, 4 Dec) adds links, history and the missing-item message.
- **Pieces used** · `station-table.ts` uses `wt-data-table.ts` for rows, column choices and the
  empty state. Use `item-edit-link.ts` in `wt-row-actions.ts`. Keep `wt-tabs.ts` and `wt-button.ts`
  for the tabs and Add, and `station-editor.ts` with its existing `wt-modal.ts` and form fields.
  For a missing station reuse the localized `prep.station_not_found` sentence. The proposed
  placement is `wt-notice.ts` above Stations, following Access roles. Apply any decision Lane P
  records for gone-item notices before building. This slice adds no shared piece or format.

## Build and checks

- [ ] Start with failing Chromium checks. In `prep-stations-screen.test.ts`, check one named row
  link and the Edit link with the same exact address, a plain click opening the editor with one
  history push, and the notice when a successful read finds an unknown or inactive station.
  Keep the existing pasted-address and competing-editor assertions. In `dashboard-app.test.ts`,
  drive the existing Back and unsaved Keep/Discard cases from the row itself. Check Forward
  restores the station, and Cancel or Close after a local open returns to the list and its opener.
  Keep the existing address-navigation test from Printers and the pasted-link Close test.
- [ ] In `station-table.ts` feed `wt-data-table.rowHref` through a `stationHref` callback from
  `prep-stations-screen.ts`. Use `/prep-stations/view/stations/station/<id>` and `encodePathSegment`.
  Keep row activation disabled during the same busy work, and keep native drag and the link menu.
  Make the existing Edit action an `itemEditLink`. Use the same guarded opener for both. Give
  focus back to the row link or the visible menu trigger. Add stays a button without an address.
- [ ] In `prep-stations-screen.ts`, reuse the current `UrlStateController` restore and active
  station lookup. Use `DialogEntryHistory` for entries opened by the row or Edit. On Close, go
  back for a locally opened entry and replace the station word for a pasted or external entry.
  Use the existing editor leave checks for Back and Save. Keep missing or inactive stations on
  the list with the localized sentence after a successful read. Keep read failures and a held
  draft on their existing paths. Pass an opener to `station-editor.ts` and its `wt-modal` as
  needed. Keep the 1,329-line screen inside its 1,500-line cap.
- [ ] Run the changed Prep stations and Dashboard browser files, station table and editor axe
  and unsaved cases, scoped types, lane menu checks and unchanged fiscal checks. Open a row
  and Edit in the running demo, try a real second tab and Back, and capture the screen in
  English and Spanish, light and dark, at phone and desktop widths. Update `docs/backlog.md`.

Expect +75–125/−10–30 product lines and +85–150/−5–30 test lines. Scope is saved Prep stations.
The Routes grid, Printers links, station writes and module permissions keep using their current paths.

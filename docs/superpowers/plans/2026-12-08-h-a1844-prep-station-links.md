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
  Use the screen's existing message line and the localized `prep.station_not_found` sentence,
  “This station could not be found.” The screen already shows that sentence in this line, so
  the slice keeps the current design while Lane P’s notice decision is open.

## Build and checks

- [ ] Start with failing Chromium checks. In `prep-stations-screen.test.ts`, check one named row
  link and the Edit link with the same exact address, a plain click opening the editor with one
  history push, and the message when a successful read finds an unknown or inactive station.
  Keep the competing-editor case and check it shows no missing-station message. Keep the pasted
  link and its Close cases. In `dashboard-app.test.ts`, add an ordinary row-click case with Back,
  Keep/Discard and Forward beside the address navigation cases. Check Cancel after a row open
  returns to its opener, and Save returns to the list with no discard question and the next Back
  goes to the preceding page. Pin Add and its newly saved station as having no history entry.
- [ ] In `station-table.ts` feed `wt-data-table.rowHref` through a `stationHref` callback from
  `prep-stations-screen.ts`. Use `/prep-stations/view/stations/station/<id>` and `encodePathSegment`.
  Keep native link drag and the link menu. Keep the shared table's disabled behavior during a
  running route change. Use `itemEditLink` for Edit. Remember the activating row link or menu
  trigger for focus. Record the history entry with `DialogEntryHistory.push(station.id)`, as Staff roles does.
  Only the accepted address opens the existing editor, using its current active station lookup.
- [ ] Replace the linked editor's unconditional address cleanup in `willUpdate` with the single
  close path shared by Cancel, accepted Back, Save and disappearance on refresh. Use
  `DialogEntryHistory.close` for a locally opened entry and replace the station word for a direct
  or external entry. Follow Staff roles' closing logic so a pending navigation never steps Back
  twice and the closing editor cannot reopen before Back is accepted. Commit a successful draft
  with the existing `saved()` before closing. A competing editor keeps its draft. Use the existing
  message line only when a successful read finds no active station. Keep the 1,329-line screen
  inside its 1,500-line cap. Use `station-editor.ts` and its `wt-modal` for focus return where needed.
- [ ] Run the changed Prep stations and Dashboard browser files, station table and editor axe and
  unsaved cases, scoped types, lane menu checks and unchanged fiscal checks. Open a row and Edit
  in the demo, try a real second tab and Back, and capture the screen in English and Spanish,
  light and dark, at phone and desktop widths. Update `docs/backlog.md`.

Expect +75–125/−10–30 product lines and +125–215/−0–15 test lines. Scope is saved Prep stations.

The watcher cleared one addition on 8 December at 08:18 CET. Use the dashboard’s existing
pending-write hook in `index.ts` for a station editor opened by its address. If Back is pressed
during Save, the dashboard waits for the write. It takes the original step once on success and
asks before leaving the draft on a refusal. The dashboard test covers both replies.

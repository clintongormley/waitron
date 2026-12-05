# A1844 Card readers and Devices row links

Open a saved card reader or device beside its list using the browser’s link controls, or open it in
place and press Back to close Edit. Both lists already have editor addresses. Device profiles and
Printers have separate editor flows and follow in a later batch.
[Owner’s answers](../specs/2026-12-04-items-open-as-links-design.md) ·
[Owner’s review note on #5094](https://github.com/clintongormley/waitron/pull/5094#issuecomment-7407542884) ·
[Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

The watcher cleared this slice on 5 December at 11:17 CET. Share the close step between these two
screens, keep Orders and Extras/Options as they are, and split the history rules from screen tests.

## Build and test

- [ ] In `apps/dashboard/src/screens/payments-screen.search.test.ts` and `devices-screen.test.ts`,
      start with one named row link to `/payments/reader/r1` or `/devices/device/t1`. Give each link the
      small pointer movement used in `orders-screen.test.ts`, check it opens Edit and pushes once, then
      check Back closes it and restores row focus. Check Forward on the card reader. Check that Devices
      still opens a row while the Printers read is failing. Extend the missing-address cases to assert
      the visible notice as well as the corrected list address.
- [ ] In `payments-screen.ts` and `devices-screen.ts`, add `rowHref` using `encodePathSegment` and
      `rowLinkDraggable=false`. Add one `DialogEntryHistory` per screen, keyed by `reader` or `device`.
      Row and menu Edit pass the displayed row and opener into the accepted address change so Edit opens
      even during a failed background read. A refused move leaves the current editor and draft intact.
      Direct entry still waits for the existing reads. Restore focus to the row link or menu trigger,
      and to the heading on direct entry. Keep the opener in the Devices screen for both dialog and
      browser closes. Keep the reader’s busy check and the existing Details, Unpair, label, Delete
      and pairing actions, APIs and permissions.
- [ ] On Cancel, Escape or Save, go Back for an entry this screen pushed and replace just the item
      pair for a direct or search entry. Tear down the draft before navigating, and close after Save
      only if the existing checks say the draft is clean. Check the choice of Back or replacement in
      `dialog-entry-history.test.ts`. Check Keep and Discard on Back in Card readers and dirty Cancel
      in Devices. Wait for `wt-close` where the close handler acts. A failed list read keeps the address. When a successful read finds the item gone, show its existing `reader.not_found` or
      `device.not_found` notice and apply the same Back-or-replace rule after forced draft teardown.
      Keep the live-disappearance, Card readers remount and direct close assertions.

Run the changed Dashboard suites with `pnpm --filter @waitron/dashboard exec vitest run <files>`
and the existing Devices and Card readers accessibility, save and delete cases. Run
`dashboard-app.search-device-settings.test.ts`, `dashboard-app.search-reader-settings.test.ts` and
the relevant `dashboard-app.unsaved-changes.test.ts` cases. Retain their assertions on search entry
and draft handling. Capture both screens at 390 and 1280 px in English and Spanish, light and dark.
Try Cmd/Ctrl-click, middle-click, Copy link and direct entry with the original list still open.

Update `docs/backlog.md`, the row-link section of `docs/developers/design-system.md` and the Devices
and Card readers passages of `apps/server/src/guide/{en,es}/printers.md`. Expect about 160 added
product lines, 185 added test lines and up to 25 guide and backlog lines. Allow about 60 added lines
each in `payments-screen.ts` and `devices-screen.ts`, with the shared close step in
`dialog-entry-history.ts`. The net change in `payments-screen.ts` stays under its 2,750-line cap.

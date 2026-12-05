# A1844 Card readers and Devices row links

Open a saved card reader or device beside its list using the browser’s link controls, or open it in
place and press Back to close Edit. Both lists already have editor addresses. Device profiles and
Printers have separate editor flows and follow in a later batch.
[Owner’s answers](../specs/2026-12-04-items-open-as-links-design.md) ·
[Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

## Build and test

- [ ] In `apps/dashboard/src/screens/payments-screen.search.test.ts` and `devices-screen.test.ts`,
      start with one named row link to `/payments/reader/r1` or `/devices/device/t1`. Give each link the
      small pointer movement used in `orders-screen.test.ts`, check it opens Edit and pushes once, then
      check Back closes it and restores row focus. Check Forward on the card reader. Extend the existing
      missing-address cases to assert the visible notice as well as the corrected list address.
- [ ] In `payments-screen.ts` and `devices-screen.ts`, add `rowHref` using `encodePathSegment` and
      `rowLinkDraggable=false`. Route row activation and the Edit menu action through each screen’s own
      `DialogEntryHistory` instance (`reader` or `device`) and existing `UrlStateController` handler.
      Use the row link or menu trigger as opener and the list heading on direct entry. Keep the card
      reader’s busy check. Let the browser handle modified clicks. Keep Details, Unpair, labels,
      Delete and pairing on their existing paths. Keep existing list reads, permissions and writes.
- [ ] On Cancel, Escape or Save, go Back for an entry this screen pushed and replace just the item
      pair for a direct entry. Use the existing draft coordinator and wait for `wt-close` in close
      tests. Check a dirty Devices row opened in place still offers Keep and Discard on Back. Leave the
      address intact when a list read fails. When a successful read finds the target gone, use the
      existing `reader.not_found` or `device.not_found` notice and replace the item pair. Keep the
      live-disappearance checks and the Card readers remount and close check. Update any existing Edit
      menu or search assertion affected by the new history step and preserve its other checks.

Run the changed Dashboard suites with `pnpm --filter @waitron/dashboard exec vitest run <files>`
and the existing Devices and Card readers accessibility, save, delete and search cases. Capture
both screens at 390 and 1280 px in English and Spanish, light and dark. Try Cmd/Ctrl-click,
middle-click, Copy link and direct entry with the original list still open.

Update `docs/backlog.md`, the row-link section of `docs/developers/design-system.md` and the Devices
and Card readers passages of `apps/server/src/guide/{en,es}/printers.md`. Expect about 140 added
product lines, 150 added test lines and up to 25 guide and backlog lines.

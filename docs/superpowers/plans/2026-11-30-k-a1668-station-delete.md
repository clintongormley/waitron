# A1668 slice 3 — Delete a prep station

Before deleting a station, see where its dishes go and which settings will be cleared. If deletion
is blocked, see why and open the setting that needs changing. Follow [the design](../specs/2026-11-29-prep-stations-design.md),
decision 6, frames 8–9 and §§4e, 4f, 6. The owner chose “Yes, all 12 dialogs (Recommended)” in the
29 November approval record, item 5. The watcher clears this plan after Claude’s read. The 30 November
06:05 note stacks it on #4722 at `2ec3c0837fadb591c38ccfdcab247c2ee5f51f47` until #4722 lands.

- [ ] **Find the new routes.** In `packages/venue-service/src/station-delete-settings.ts`, pass
  the write’s removal set to a sibling of `previewRoutingChange` in `routing-store.ts`. Use one
  before/after comparison across all products and zones. The projected rules drop the station
  from the active set and drop its base cells, their period children and any period lines pointing
  to it. Drop empty period entries. Compare configured routes and periods, with no daily closure
  applied. Group by real destination, zone and period where they differ. Distinguish No preparation from
  no station. Use a category name when
  its active products share the move, otherwise use staff product names. Group variants and
  extras with their parent dish only when they share its outcome. Describe a removed period line
  that routed somewhere else as a separate change. In `station-delete-settings.test.ts`, start
  red on overlapping category, product and zone rules, a surviving override and a period child
  that pointed elsewhere. Compare the preview with configured routing after deletion.
- [ ] **Return it through the existing read.** Assemble a station-specific `StationDeleteImpact` in
  `apps/server/src/station-delete.ts` and type the active client in venue-service’s
  `dashboard/routing-client.ts`. Compute routes only for allowed GET previews with routing rows
  to remove. Keep the write’s in-transaction recheck, response and cleanup. Give each blocked
  device target its assigned profile ID. In `station-delete.test.ts`, check the new fields with
  two devices sharing a profile. Run the existing API and kitchen integration cases. Add the
  preview’s actual read sources to venue-service’s `dashboard/live-queries.ts` and check them in
  `live-queries.test.ts`. Test one refresh through the passive client.
- [ ] **Draw frames 8–9.** In `packages/ui/src/components/wt-delete-dialog.ts`, use the normal
  heading style, allow string or Lit template refusal lines and add optional summary copy for
  a sentence before refusals, further paragraphs and the irreversible line. Test that order and
  the heading in `wt-delete-dialog.test.ts`. Existing summary callers can keep their copy.
  In venue-service’s `dashboard/station-delete-copy.ts` and `strings.ts`, name the station in the
  heading and button. Use “Before you can delete it”, four names per destination plus “and {n} more”,
  one settings sentence and a separate work sentence. Keep the wording for unfinished food.
  Name each blocking device and link to its profile’s Kitchen tab, even when two share a link.
  For each destination, use the same wording as the Routes editor for a named row, a row in a
  zone or the default. In the PR, quote the new sentence for a removed period line that sent
  dishes elsewhere and the two sentences for No preparation and no station.
  Routes and the profile edit both use `venue.configure`. In `prep-stations-screen.ts` and
  `routing-grid.ts`, accept `/prep-stations/view/routing/cell/default` after load. Close Delete
  on accepted navigation and open the cell through its existing edit permission. If that permission
  has gone, show Routes and let its normal guard answer. Keep the dashboard leave guard. Start red in the station copy, dialog and screen tests for truncation,
  links, editor opening and disabled Delete. Run both dialogs’ accessibility tests.
- [ ] **Show the screens.** Update both `kitchen-service.md` guides and remove A1668 from the backlog
  and kitchen detail. Check guides and links. Compare frames 8–9 at 1440 and 390 px in both themes
  and languages. Capture each shared-dialog variant in both themes. Use a refusal for station,
  department, zone, unit, device and card reader. Use the dialog’s actual state for printer,
  printer agent, theme, course, extras, options, reason, photo and staff role. Store captures in
  lane receipts. Finish with two Claude contract reviews and current-head CI. Get Lane P’s read
  and the owner’s built-screen decision before landing.

Estimate 300–440 production lines and 170–250 test lines, plus guides. Reuse the existing schema
and routing precedence.

# A1668 slice 3 — Delete a prep station

Before deleting a station, see where its dishes go and which settings will be cleared. If
deletion is blocked, see why and open the setting that needs changing. Follow
[the design](../specs/2026-11-29-prep-stations-design.md), decision 6, frames 8–9 and §§4e, 4f, 6.
The owner chose “Yes, all 12 dialogs (Recommended)” in the 29 November approval record, item 5.

Sign this plan and get Claude’s read and watcher clearance before writing code. Build on #4722 at
`2ec3c0837fadb591c38ccfdcab247c2ee5f51f47` per the watcher’s 30 November 06:05 note. Replay this
slice onto current main once #4722 lands, then run `pnpm install --frozen-lockfile`.

- [ ] **Work out where dishes go.** In `packages/venue-service/src/station-delete-settings.ts`,
  pass the write’s removal set to a sibling of `previewRoutingChange` in `routing-store.ts`.
  Reuse `compareRoutingChange` on a snapshot with the station, its base cells and all their period
  children removed, plus period lines that point to the station under surviving cells. Group actual
  moves by destination. Use category names when all affected products there share that outcome
  across the named scope, otherwise use staff product names. Name the zone or period for split
  outcomes and distinguish No preparation from no station. In `apps/server/src/station-delete.test.ts`,
  start red on category, product and zone overlaps, a surviving override and a removed period
  child that pointed elsewhere. Compare the preview with routing after deletion.
- [ ] **Return the preview through the existing read.** Assemble a station-specific
  `StationDeleteImpact` in `apps/server/src/station-delete.ts` using
  `packages/shared/src/delete-impact.ts`. Add the route groups and the profile IDs for the existing
  blocked-screen targets. Type the GET in venue-service’s `dashboard/routing-client.ts` and
  Dashboard’s `api/kitchen-api.ts`. Trace the preview’s reads into both `live-queries.ts` lists.
  Check refresh after a name or routing change in `routing-client.test.ts`. Run the existing
  server delete and integration suites for permission, refusal rechecks, cleanup and history.
- [ ] **Show the result.** In `packages/ui/src/components/wt-delete-dialog.ts`, use the normal
  group heading style and let summary copy supply linked refusals and the summary paragraphs.
  In venue-service’s `dashboard/station-delete-copy.ts` and `strings.ts`, show the station name
  in the heading and button, four names per destination plus “and {n} more”, a settings sentence,
  separate work that ends and the irreversible line. Use “Before you can delete it” and give
  guidance for pending food. Link screen names to their assigned profile’s Kitchen tab. In
  `prep-stations-screen.ts` and `routing-grid.ts`, open the top-left editor from the refusal link
  after Routes loads, through its existing edit permission. Start red in the station copy, dialog
  and screen tests for wording, truncation, link destinations, opening the editor and disabled
  Delete. Check computed heading styles in `wt-delete-dialog.test.ts` and run both dialogs’ axe tests.
- [ ] **Show the screens.** Update both `kitchen-service.md` guides at `{#delete-prep-station}` and
  remove A1668 from the backlog and kitchen detail. Run guide links and content checks. Compare
  both station states with frames 8–9 at 1440 and 390 px, in light and dark and both languages.
  Picture every current shared dialog in both themes, including variants behind shared callers.
  Keep pictures in lane receipts. Use finish-branch with two contract reviews and current-head CI.
  Get Lane P’s read and the owner’s built-screen decision before landing.

Estimate 250–350 production lines and 150–220 test lines, plus guides. Use the existing schema,
routing precedence and delete transaction.

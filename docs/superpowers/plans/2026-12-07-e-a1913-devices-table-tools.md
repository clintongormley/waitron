# A1913 · Use the Card readers toolbar rule on Devices

On Devices, show Search, Filters and the column chooser from nine device rows, counted before any search or profile filter. A search or filter that narrows the results keeps the tools available. A profile link keeps its tools and removable filter even with fewer than nine devices. This is the first table the owner named. The later table rollout, Orders filters and the other A1913 changes stay queued.

The proposed first cut follows Card readers when a live update shrinks the source list below nine. The table returns to its default columns and clears the active search and filters unless the address still carries a profile filter. The queue says to keep the tools while a search or filter is active. The watcher needs to settle how that wording applies to a live reduction before any build.

## Current design

- Devices desktop `m1` and phone `m7` in `mockups/2026-12-04-devices-pairing/`, [Devices design, decision 9 and Part 4](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7), approved 4 Dec. The owner fixed nine rows on 7 Dec. See [DESIGN.md, Tables and their filters](../../../DESIGN.md#tables-and-their-filters).

## Pieces used

- `apps/dashboard/src/widgets/table-tools.ts` supplies `showsTableTools`. Follow its existing Card readers use in `payments-screen.ts` and `widgets/reader-list-columns.ts`. `packages/ui/src/components/wt-data-table.ts` supplies Search, Filters, removable tags, column choices, empty feedback and rows. `packages/dashboard-kit/src/table-strings.ts` supplies the current no-match text. Keep the existing headings, row contents and Add button.

## Build and checks

1. In `apps/dashboard/src/screens/devices-screen.test.ts`, verify the toolbar is absent on a short unfiltered list and present on a larger one. Check that the search and filter in the existing bilingual cases can narrow the results without losing their controls. Add a profile-link case with fewer than nine source rows and no active rows matching the scope. Assert the filter can be removed, the `devices-profile` address parameter clears, and the unscoped list returns. Run the new checks red before changing the screen. The exact nine-row boundary already belongs to `apps/dashboard/src/widgets/table-tools.test.ts`.
2. In `apps/dashboard/src/screens/devices-screen.ts`, set `tools` from `showsTableTools(this.devices.length) || this.profileFilterId !== null`. Use it for `searchable`, `viewKey`, the profile filter and the choosable columns. A profile link keeps the temporary filter definition and the same view key across row updates. Use the existing `keep-toolbar-when-empty` only during that profile scope. Keep the device rows and URL clearing path as they are. Add rows to the accessibility fixture in `devices-screen.a11y.test.ts` so the existing filter-panel check still opens it.
3. Widen `scripts/dashboard-table-customisation.test.ts` using its existing literal table scan. A main dashboard table needs a search binding based on `showsTableTools`, or an exact path and table-label entry for a table still awaiting adoption. Recognise the `tools` bindings on Card readers and Devices and keep the existing exceptions for pickers and tables with nothing to choose. Prove the guard by deleting the Devices binding in a disposable checkout, confirming the Devices failure, then running it on the candidate. Describe the guard's source-reading limits.
4. Run the changed Dashboard and root test files. Take before/after pictures of the Devices list at 390 px and desktop, both themes and languages, with a short idle list and a profile filter that can be cleared. This cut changes one screen. Update the Devices toolbar line at A1851 in `docs/backlog.md`, leaving its other work open. PR line `Design rule change: none`.

Estimate 15–30 changed product lines and 75–115 changed test lines, including fixtures, the guard and the list of tables still to move.

# A1913 · Keep Devices table tools available when needed

On Devices, show Search, Filters and the column chooser from nine device rows, counted before any search or profile filter. Keep the tools available while a search or filter is active so a manager can clear it, even when it matches no devices or the list shrinks. Devices is the first table the owner named. The later table rollout, Orders filters and the other A1913 changes stay queued.

## Current design

- Devices desktop `m1` and phone `m7` in `mockups/2026-12-04-devices-pairing/`, [Devices design, decision 9 and Part 4](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7), approved 4 Dec. Use the existing Devices list at both widths. The owner fixed the threshold at nine on 7 Dec. See [DESIGN.md, Tables and their filters](../../../DESIGN.md#tables-and-their-filters).

## Pieces used

- `apps/dashboard/src/widgets/table-tools.ts` supplies `showsTableTools`. `packages/ui/src/components/wt-data-table.ts` supplies the search input, Filters panel, removable tags, column chooser, no-results feedback and row rendering. `packages/dashboard-kit/src/table-strings.ts` supplies the existing no-match text. The page keeps its existing heading, Add button and device row content.

## Build and checks

1. In `packages/ui/src/components/wt-data-table.test.ts`, mount a searchable table with a filter and a choice of columns. Set a new `toolsEnabled` property to false after entering a search or setting a filter. Assert that the actual controls remain available while either is active, including with zero matching rows. Clear the query and assert all three tools disappear. Also exercise a saved filter restored while the property is false. Run the new cases first and observe the failed assertion that the unneeded controls remain visible.
2. In `wt-data-table.ts`, add the optional boolean `toolsEnabled`, defaulting to true. Combine it with the table's existing active search and filter state when drawing its built-in tools. Keep slots, sort, filter state and remembered column preferences independent of the threshold. In particular, keep the controls available when the raw list reaches zero while a filter or search still applies. Reuse the current toolbar, panel, and clearing actions.
3. In `apps/dashboard/src/screens/devices-screen.test.ts`, add the eight/nine boundary and a Devices URL with a profile filter and fewer than nine rows. Assert search, Filters and chooser visibility at the boundary, and that clearing the profile filter restores the unscoped list and removes `devices-profile` from the address. Run the boundary assertion red before wiring it. In `devices-screen.ts`, bind `.toolsEnabled` to `showsTableTools(this.devices.length)`, leaving `viewKey` and the profile filter definition in place. Keep existing search and accessibility assertions by giving the tool-specific cases nine rows in `devices-screen.test.ts` and `devices-screen.a11y.test.ts`.
4. Extend `scripts/dashboard-table-customisation.test.ts` using its existing literal table scan to catch any unguarded main table in `devices-screen.ts`. The waiting-request picker keeps its existing exemption. Prove the guard by removing the binding in a disposable checkout, confirming the Devices failure, then running it on the candidate. Keep the guard scoped to this cut so later cuts can extend it as tables move over.
5. Run the changed UI, Dashboard and root test files. Take before/after pictures of the Devices list at 390 px and desktop, with eight rows idle and nine rows or an active filter. Check both themes and languages. This cut changes one screen. Update the Devices toolbar line at A1851 in `docs/backlog.md`, leaving its other work open. PR line `Design rule change: none`.

Estimate 35–55 changed product lines and 75–115 changed test lines, including fixture additions and the guard.

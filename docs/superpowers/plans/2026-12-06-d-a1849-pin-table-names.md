# A1849 · Keep printer names visible while you scroll

At 390 px, scroll to Invoices and tick the right printer while its full name stays visible. Lane P found the missing names after #5321. The watcher assigned shared first-column pinning at 05:28 on 6 Dec, cleared the Printers-first rollout at 15:18 and cleared the revised plan at 15:20. Claude reviewed the original plan. [Design §3 and checks](../specs/2026-12-04-a1849-device-profiles-redesign-design.md).

Add `pinned: "start"` to `DataTableColumn` for the first data column and set it on Printer name in `apps/dashboard/src/widgets/device-profile-equipment.ts`. Reuse the scroll box and move the pin styles to `packages/ui/src/components/wt-data-table-pinning.ts` to keep `wt-data-table.ts` below its cap. Mirror the end pin with `inset-inline-start`, an opaque background and a divider. Include `th scope="row"` in the dark hover rule. The Printers tab can wrap long names to leave room for the job controls.

The chooser and ordering already hold the first column by position. The `pinned !== "end"` checks still identify the remaining movable columns, and tree spans still include the first column in their count. Printers uses a flat table with individual checkbox controls. With a row-opening action, the first cell hosts the opener and pinning it restricts that target to the cell. The next slice handles row opening and trees. Extend `wt-data-table-focus.ts` to reveal a job control and its focus ring from behind the name, including when fully off-screen, in either writing direction.

## Browser tests first

- `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table.head-and-cells.test.ts --maxWorkers=1` checks that the column heading and row header stay in view when scrolled, the row header follows dark hover, and the column chooser keeps the first column fixed.
- `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table-focus.test.ts --maxWorkers=1` checks that focus reveals a checkbox behind the pinned name in left-to-right and right-to-left layouts.
- `pnpm --filter @waitron/dashboard exec vitest run src/screens/device-profiles-screen.a11y.test.ts --maxWorkers=1` checks the full printer name and a working Invoices checkbox at the far end of the phone scroll, including returning to a covered checkbox with Shift+Tab. At 641 px it checks the space available for job columns.

Estimate about +55 product and +60 test lines. Describe the option in `docs/developers/shared-pieces.md` and update `docs/backlog.md`. List the shared tables observed scrolling sideways at 390 px in the pull request, using a local browser check. A later slice enables the option on those tables and checks their row links, focus, tree headings and totals. Used by, in-use deletion, kitchen profiles after A1848, and shared field styling remain separate work.

Capture Printers before and after at 390 and 1440 px, in English and Spanish, in light and dark. Show the start and Invoices at 390 and the full table at 1440, beside the approved `equip.png` frame. Keep the pictures outside the repo. Send them through Lane P to the watcher. Merge after the watcher quotes the owner’s approval, the finish review is complete and current-head CI is green.

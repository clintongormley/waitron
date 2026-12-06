# A1849 · Keep printer names visible while you scroll

At 390 px, scroll to Invoices and tick the right printer while its full name stays visible. The watcher assigned shared first-column pinning after #5321 in Lane D’s `questions.md` at 05:28 on 6 Dec. [Design §3 and checks](../specs/2026-12-04-a1849-device-profiles-redesign-design.md).

Remaining slices cover Used by and in-use deletion, kitchen profiles after A1848, wording and phone layout, and shared error tab, focus ring and dark switch styling. Lane B owns till picker ordering in A1889.

## Scope for the watcher to settle

Claude's review recommends a shared `pinned: "start"` option on `DataTableColumn`, enabled on Printer in `apps/dashboard/src/widgets/device-profile-equipment.ts`. It reuses the scroll box and sticky column styles. The Dashboard case below proves the first use. Check dark hover, keyboard access to off-screen jobs and wrapping of long names. Estimate about 55 product and 60 test lines, plus the same guide and backlog edits. The rest of the plan describes the watcher's original automatic rollout if that scope stands.

## Automatic rollout

Reuse the scroll box and resize lifecycle in `packages/ui/src/components/wt-data-table.ts` to measure overflow and column widths. Move the end-pin CSS and add the start-pin CSS and measurement in sibling `wt-data-table-pinning.ts` to stay below 3,500 lines. Use logical positioning, opaque backgrounds including dark hover, and the existing separator and stacking. Pin the first visible data heading, including repeats, and mark cells and totals labels through `wt-data-table-report.ts`. Selection cells and tree spans scroll normally. Release the leading pin for tables with grouped headings.

Choose the named row link or button’s host from the visible columns so it stays in the same ordinary cell on resize. A scrolling tree span can host its own link or button. Reuse pinned blank-space activation from `packages/ui/src/row-activate.ts`. Keep end actions held and release the leading pin when the two sides would leave less than one tap target (`--wt-tap-min`) or there is no eligible ordinary cell. In `wt-data-table-focus.ts`, reveal focused controls and their outlines from under either edge. Let keyboard row navigation keep its scroll position and show row focus on the pinned cell.

## Browser tests first

Watch each new assertion fail before coding. Run the same command after the fix and all three suites in full before review.

- `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table.head-and-cells.test.ts --maxWorkers=1 -t 'first column'`

  At a nonzero scroll offset, flat and repeated tree headings, names and report totals stay at the start edge. Selection and tree spans move. Check fit, two-column fallback and focus on the same link through a width change. Open the trailing menu and the leading native link. The row opens once and embedded controls keep their clicks. At the far end, Tab or ArrowDown between row links and check visible focus and steady scroll. Check the pinned background on dark hover.

- `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table-focus.test.ts --maxWorkers=1 -t 'first column'`

  In left-to-right and right-to-left layouts, Tab and Shift+Tab reveal a focused control and its outline from behind or beyond the held edges. A wide control keeps its start visible.

- `pnpm --filter @waitron/dashboard exec vitest run src/screens/device-profiles-screen.a11y.test.ts --maxWorkers=1 -t 'first column'`

  Reuse the equipment fixture and helpers. At the end of the scroll at 390 px, the whole long name fits and clicking Invoices ticks that row’s checkbox. Wrap names locally in `apps/dashboard/src/widgets/device-profile-equipment.ts` if needed.

Estimate +150/−40 product lines and +160/−0 test lines for automatic rollout. Explain sideways scrolling in `apps/server/src/guide/en/staff.md` and `apps/server/src/guide/es/staff.md`. Update `docs/developers/design-system.md`, `docs/developers/shared-pieces.md` and the A1849 entry in `docs/backlog.md`.

## Pictures and clearance

| Before and after                    | Width and theme                 | Views                                                                                                             |
| ----------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Printers tab in English and Spanish | 390 and 1440 px, light and dark | Start and invoice end at 390, full table at 1440. Compare with the spec’s `equip.png` frame.                      |
| Automatic rollout sample            | 390 and 1440 px, light and dark | Devices row menu, Periods repeated headings and Category sales report totals. Label these three views as samples. |

Build after Claude reviews the plan and the watcher clears it. Save pictures outside the repo and send them through Lane P to the watcher for owner review. Merge after the watcher quotes the owner’s approval, `finish-branch` review is complete and current-head CI is green.

# A1849 · Keep printer names visible while you scroll

At 390 px, scroll to Invoices and tick the right printer while its full name stays visible. The watcher assigned shared first-column pinning after #5321 in Lane D’s `questions.md` at 05:28 on 6 Dec. [Design §3 and checks](../specs/2026-12-04-a1849-device-profiles-redesign-design.md).

Remaining slices cover Used by and in-use deletion, kitchen profiles after A1848, wording and phone layout, and shared error tab, focus ring and dark switch styling. Lane B owns till picker ordering in A1889.

## Shared table

Reuse the native table, scroll box, resize observer and render lifecycle in `packages/ui/src/components/wt-data-table.ts`. Check actual overflow and widths, including filter locks. Put sticky styles and measurement in sibling `wt-data-table-pinning.ts` to keep the table under 3,500 lines. Pin the first visible data column at logical inline-start using opaque backgrounds, explicit stacking and the existing separator. Apply it in the shared heading render, including repeats, and in `wt-data-table-report.ts` for cells and totals labels. Fitting tables keep their layout. Selection, other row controls and spanning tree cells scroll normally.

Keep trailing actions held. Release the leading pin if it would leave less than one tap target (`--wt-tap-min`), or no ordinary column to scroll or host the named row link or button. A scrolling tree span can host its own activator. Reuse `packages/ui/src/row-activate.ts` for clicks on blank pinned space and the table’s focus restoration when resizing moves the activator. In `wt-data-table-focus.ts` reveal controls and their focus rings from under either edge, keeping the start visible when a control is wider than the gap.

## Browser tests first

Watch each new assertion fail before coding. Run the same command after the fix and all three suites in full before review.

- `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table.head-and-cells.test.ts --maxWorkers=1 -t 'first column'`

  At a nonzero scroll offset, flat and repeated tree headings, names and report totals stay at the start edge. Selection, controls-only cells and tree spans move. Check fit and two-column fallbacks, plus width-lock release and named focus on resize. Open the trailing menu and click the leading native link. The row opens once with the named link as opener. Embedded controls keep their clicks and the tree toggle expands.

- `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table-focus.test.ts --maxWorkers=1 -t 'first column'`

  In left-to-right and right-to-left layouts, keyboard focus reveals a middle control’s outline from under either edge. A wide control keeps its start visible.

- `pnpm --filter @waitron/dashboard exec vitest run src/screens/device-profiles-screen.a11y.test.ts --maxWorkers=1 -t 'first column'`

  Reuse the equipment fixture and helpers. At the end of the scroll at 390 px, the whole long name fits and clicking Invoices ticks that row’s checkbox. Wrap names locally in `apps/dashboard/src/widgets/device-profile-equipment.ts` if needed.

Estimate +150/−40 product lines and +160/−0 test lines. Explain sideways scrolling in `apps/server/src/guide/en/staff.md` and `apps/server/src/guide/es/staff.md`. Update `docs/developers/design-system.md` and remove the completed backlog sentence from `docs/backlog.md`.

## Pictures and clearance

| Before and after                    | Width and theme                 | Views                                                                                                     |
| ----------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Printers tab in English and Spanish | 390 and 1440 px, light and dark | Start and invoice end at 390, full table at 1440. Compare with the spec’s `equip.png` frame.              |
| Devices, Periods and Category sales | 390 and 1440 px, light and dark | Flat row menu, repeated tree headings and report totals. Show both scroll ends where the table overflows. |

Build after Claude reviews the plan and the watcher clears it. Save pictures outside the repo and send them through Lane P to the watcher for owner review. Merge after the watcher quotes the owner’s approval, `finish-branch` review is complete and current-head CI is green.

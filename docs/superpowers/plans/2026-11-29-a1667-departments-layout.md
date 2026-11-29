# Departments and zones layout implementation plan

[Approved design](../specs/2026-11-29-departments-and-zones-design.md), §4a–d and §4f.

Managers can read setup notes under the department or zone they concern and open the fix from that row.
Departments and zones, Periods, and Floor plans use the same tree spacing. Zone reordering and the
Move to department dialog belong to slice 2. This slice uses the existing readiness data and routes.

## 1. Keep the tree indent and remove the empty arrow space

- [ ] In `packages/ui/src/components/wt-data-table.test.ts`, use `treeTable` to check that rows remain
  visible and indented with `rowCollapsible: () => false`, and that none draws `.tree-spacer`.
  Keep the existing leaf-spacer test for a tree with a disclosure arrow.
- [ ] Run the file with `pnpm --filter @waitron/ui exec vitest run src/components/wt-data-table.test.ts`
  and see the new spacer assertion fail. In `wt-data-table.ts`, check the full row list once in the
  tree render. Omit the spacer when every row rejects collapse, keeping `--tree-depth`.
  Remove both tree-spacing overrides in `packages/venue-service/src/dashboard/floor-plans-screen.ts`.
  Periods already supplies the required predicate. Run the table, floor plans and periods tests.

## 2. Put each note and setting in its row

- [ ] In `packages/venue-service/src/dashboard/departments-list.test.ts`, use the existing fixtures to
  check both zone link destinations, two distinct empty-menu notes on one zone, and both special-day
  destinations with the clash date. Measure the name and both notes with `getBoundingClientRect()`
  at 390 px. Each note starts at the name's leading edge or at the shared note-text inset below it,
  and the boxes follow each other vertically. In `departments-zones-list.test.ts`, assert the dash
  for inherited fields, the label for an explicit equal value, and empty inapplicable payment
  cells. Exercise the existing tax-description action and long translated text in the readiness
  accessibility tests. Run those files under `pnpm --filter @waitron/venue-service exec vitest run`
  and see the new layout, link and copy assertions fail first.
- [ ] In `departments-list.ts`, put the grip beside one name-and-notes column, styled through parts
  and tokens. Use Floor plans' row band and bold department names. Match the spec's warning dot,
  wrapping, translated sentences, and link text. Resolve department notes by department id and menu
  notes by zone id. Use `periodsPath`, `/menus`, and the existing menu structure URL shape with
  `encodePathSegment`. Link the two names in the shared-date sentence through `specialDayPainterPath`
  with its existing day id and date. Keep the current receipt-availability check for the description
  action. Use list-specific strings and `column.help` for Service and Counter payment. Put the muted
  dash where the current policy code returns early for inheritance. Keep its applicability rules for
  other values. Set the existing `menu-add` icon on Add department.
- [ ] In `strings.ts`, make the specified EN/ES punctuation and unused-key removals. Retarget the four
  `hours-view.test.ts` interpolation assertions to the existing `painter.refused_on` message so
  deleting the unused prep strings keeps their coverage. Update the design-system row description,
  both `apps/server/src/guide/{en,es}/table-service.md` guides, and `docs/backlog.md` for slice 2.
  Run the changed test files, existing drag and accessibility cases, and guide-link checks.

## Finish

Budget about 155 product lines added and 85 removed, plus 115 test lines added and 45 removed.
Capture and inspect all three dashboard screens in both languages and themes at 1440 and 390 px.
Check horizontal scrolling on the phone and keep the images in Lane D receipts. Send the PR with
those captures through Lane P and the owner's screenshot review before landing.

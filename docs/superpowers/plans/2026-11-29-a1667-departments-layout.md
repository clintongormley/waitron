# Departments and zones layout implementation plan

[Design](../specs/2026-11-29-departments-and-zones-design.md), §4a–d and §4f. Lane D's A1667
queue entry records the owner saying “looks good” to the mock-up in waitron-55 on 29 November.

Managers can read setup notes under the department or zone they concern and open the fix from that
row. Departments and zones, Periods, and Floor plans use the same tree spacing. Zone reordering and
the Move to department dialog belong to slice 2. This slice uses the existing readiness data and routes.

## 1. Keep the tree indent and remove the empty arrow space

- [ ] In `packages/ui/src/components/wt-data-table.test.ts`, use `treeTable` to assert that an
  always-open tree draws no spacer and keeps its nested rows visible and indented. Keep the
  leaf-spacer assertion for a tree that can collapse. In `packages/venue-service/src/dashboard/`
  `floor-plans-screen.test.ts`, measure department, set and zone names at successive indent steps.
- [ ] Run both files and see the new assertions fail. In `wt-data-table.ts`, add `hide-tree-spacer`,
  off by default. Turn it on in `departments-list.ts`, `periods-list.ts` and `floor-plans-screen.ts`
  alongside their existing always-open predicate. Keep `--tree-depth`. Remove the two Floor plans
  overrides and the zone link's extra margin. Run the table, Floor plans and Periods browser tests.

## 2. Put each note and setting in its row

- [ ] In `departments-list.test.ts`, assert the department periods link, both zone menu destinations,
  two notes for distinct empty menus on a zone, and the two saved special-day destinations. At 390 px,
  measure the name and both note boxes to verify they stack and share a leading edge. In
  `departments-zones-list.test.ts`, check inherited service and counter-payment dashes, an explicit
  choice equal to its department, and blank inapplicable payment cells, including an inherited
  table-service zone. Run the files and see the new layout, link and copy assertions fail first.
- [ ] In `departments-list.ts`, put the grip beside one name-and-notes column. Use parts and tokens
  for the row band, bold department names, warning dot, wrapping and muted dash. Use one translated
  sentence per note. Resolve notes by their department or zone id. The route reads service zones and
  readiness in one transaction, and both select active zones of active departments. Keep the receipt
  availability check for the description action. Use `periodsPath`, `/menus`, and the existing menu
  structure URL shape with `encodePathSegment`. Link the two names in the clash through
  `specialDayPainterPath({ specialDayId })`. Give the list its own heading strings and add help to
  Counter payment. Apply the existing payment applicability check before showing inherited dashes,
  following the written design's blank cells. Give Add department its `menu-add` icon.
- [ ] Remove the inactive-row branch, its style and string, and the unused `venue.readiness` title.
  Add the specified full stops in `strings.ts`. Retarget the four `hours-view.test.ts` interpolation
  assertions to `painter.refused_on` before dropping the two unused prep messages. Update the row
  description in `docs/developers/design-system.md` and the A1667 backlog entry for slice 2. In the
  EN and ES `table-service.md` guides, tell managers with an unpublished pickup menu to use the zone's
  Publish a menu link. Run the changed files, existing drag and accessibility tests, and guide checks.

## Finish

Budget about 155 product lines added and 90 removed, plus 120 test lines added and 50 removed.
Inspect all three screens in EN and ES, in both themes at 1440 and 390 px. Check horizontal scrolling
on the phone. Show Floor plans' new nesting and the blank inapplicable payment cell in the captures.
Keep captures in Lane D receipts and send the PR through Lane P and the owner's screenshot review.

# Reorder zones in Departments and zones

[Design](../specs/2026-11-29-departments-and-zones-design.md#4e-the-handle-reorders-dragging-past-a-departments-end-changes-department), §4e. The A1667 queue records the owner saying “yes” to dragging a zone past the last zone into the next department in waitron-55 on 29 November.

Managers can drag a zone to set its order, do the same from the keyboard, or choose Move to department… to put it at the end of another department. Reuse the table, drag controller, department picker and their save and refusal paths.

## Save the move

- [ ] In `packages/venue-service/src/routes.test.ts`, use the real venue and manager session. Check a reorder with tied ranks, a move before a destination zone, and a move into an empty department. Read back the department and order. Use interleaved departments to pin the relative order of untouched zones. Check a refused counter move leaves the department and ranks intact, the profile refusal comes through, and a view-only session cannot write.
- [ ] Run the new cases and see them fail. In `routes.ts`, extend `PUT /management-api/venue-service/zones/:zoneId` with `beforeZoneId: string | null`. Null puts the zone last in the destination. An omitted key keeps today's Add to department behavior. Refuse a self, inactive, missing or foreign-department anchor as `management.request_invalid` on `beforeZoneId`. All saves use the existing `gated` transaction and answer 204.
- [ ] In `operations.ts`, read active zones by display order, name and id. Reuse `configureZone` for a department change and its counter, profile and routing checks. Move only the chosen zone relative to the destination's zones. In an empty department it has no peers, so keep its place in the venue-wide list. Write changed ranks as consecutive integers in the same transaction. Skip an unchanged placement. Keep zone creation and the order of untouched zones. Run the route and operations files.

## Place it with the handle or menu

- [ ] Add failing cases in `packages/venue-service/src/dashboard/departments-zones-drag.test.ts` for a gap within a department, crossing its boundary, the save body, and the keyboard's position message, focus and Escape. Keep release-click, scrolling, cancellation and refusal checks. In `departments-list.test.ts`, keep the Name sort for departments and pin saved order for their zones. Exercise the picker and its draft in `department-dialogs.test.ts` and `department-dialogs.unsaved.test.ts`.
- [ ] In `departments-zones-drag.ts` and `departments-list.ts`, use the rendered department sequence and `wt-data-table.rowKeepsChildOrder` for zones. Reuse pointer capture, edge scrolling and the lifted row. Mark the zone-row halves with a `--wt-color-primary` drop line. A department heading offers its first gap, including when empty. Space picks up, arrows step through placements without wrapping, Enter drops and Escape clears. Keep the existing Enter pickup and Space drop shortcuts. Keep focus on the grip and announce each position with the spec's polite live message. Refresh through `venue-departments-shell.ts`'s `zone-moved` handler. A refused write restores the prior view with the current error wording.
- [ ] Extend `dashboard/client.ts`'s `configureZone`. Open the existing picker and draft scope in `department-dialogs.ts` from the zone's Move to department… action with `beforeZoneId: null`. Keep the separate Add to department action for unassigned zones. Set “Reorder: {zone}”, “Cambiar orden: {zone}”, the position message and the menu labels in `dashboard/strings.ts` in both languages. Run the changed browser files, `departments-zones-list.test.ts` and `departments-list.a11y.test.ts`.

## Verify and show

- [ ] Check zone order on a till, including which counter comes first within a department. Add the guide sentence to both `apps/server/src/guide/{en,es}/table-service.md` guides, update the Departments and zones paragraph in `docs/developers/design-system.md`, and remove A1667 from `docs/backlog.md`. Capture the three tree screens at 1440 and 390 px in both themes, including the drop line and move dialog. Send them to Lane P and the owner through the watcher.
- [ ] Budget about 330 product lines added and 140 removed, and 220 test lines added and 90 removed. The slice uses the existing module, table and storage schema.

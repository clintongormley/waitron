# A1649 slice 3. Delete, Disable and Used by

Managers on either page can see which products would lose a list, then delete it or switch it
off. Disable keeps the saved list and its product links, so a manager can turn it back on in
the editor. **Used by** stays searchable, opens in a compact window and offers **Edit list**.

The owner's “go” in waitron-34 covers the queued design. [Spec §3.5](../specs/2026-11-28-extras-and-options-pages.md)
describes this slice. The watcher cleared the [original plan](2026-11-28-a1649-extras-and-options-pages.md)
on 28 November at 22:43, including the narrow Disable write. The [pages plan](2026-11-29-a1649-extras-and-options-pages-slice-2.md)
left this work for the final slice. Build against the separate pages once they land. Reuse the
existing permission, dependants read, cascade, editor and publication behavior.

1. **Disable on the existing PATCH.** In `apps/server/src/menu-list-routes.ts`, dispatch exactly
   `{ active: false }` to one new `disable` callback on `ListSurface` inside its existing gate.
   All other bodies follow the existing full update. State the reason at the route. Wire the
   callback in `apps/server/src/menu-api.ts` to `disableExtraList` and `disableOptionList` in
   `packages/menu/src/{extras,options}.ts`. Write only `active` and return the usual list in the
   same transaction with the usual missing-list code. In `apps/server/src/menu-api.test.ts` send
   that PATCH for each kind and check the saved contents and attachments. In the extras case,
   change the held item's product to Each before disabling and check its stored portion. Pin
   that `{ active: true }` and a partial false body with another key still take full validation.

2. **Confirm and act.** In `apps/dashboard/src/screens/modifiers-screen.ts` and its localized copy
   in `i18n/strings.ts`, adapt the existing products preview to `wt-delete-dialog` with names and
   the irreversible sentence. Keep Cancel available during preview and use the shared Retry
   for its failure. Offer Disable for active lists after the preview arrives. Send the narrow
   PATCH through `apps/dashboard/src/api/catalog-api.ts`. Close on success before refreshing.
   Keep an action refusal in the open dialog. In `packages/ui/src/components/wt-delete-dialog.ts`
   keep the existing `submitting` meaning and let the screen name a secondary submission so
   only its button spins. Lock both actions and dismissal while either request runs. Exercise
   that state in `wt-delete-dialog.test.ts`. Keep both kinds' Delete preview and retry assertions
   in `screens/modifiers-screen.test.ts` and add the screen's Disable action and refusal checks.
   Update `scripts/dashboard-table-customisation.test.ts` for the retired Delete table.

3. **Open Used by.** In the same screen change the existing modal size and footer label. Keep its
   search and editor handoff. Extend the existing Used by test and check the shared dialogs with
   `screens/modifiers-screen.a11y.test.ts`. Update the EN and ES `apps/server/src/guide/*/modifiers.md`
   guides and the shared dialog contract in `docs/developers/design-system.md`. Remove the finished
   A1649 entry from `docs/backlog.md`.

Allow about 235 added product lines and 200 added test lines, excluding docs, and three hours to
the PR. Run each new behavior test red first, then the changed suites, guide and table guards
and scoped types. Capture Delete for used and unused lists and Used by in both languages and
themes at phone and desktop widths. Lane P compares the captures before the owner sees them.
Land after the recorded screenshot OK and current-head CI. No schema change or new route.

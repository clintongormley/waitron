# A1654 slice 3 — Wider translation coverage

A manager can count missing image names, courses, set-menu wording and Voids and comps reasons,
edit them alongside other names, and review Translate all suggestions before saving. Follow the
[design](../specs/2026-11-28-languages-and-translations-design.md#47-every-name-customers-see-decision-6)
and frames 6, 7 and 9. A1678 owns regional editing and C125 owns new kitchen wording.

1. **Use the current translation query and batch.** In `content-translation-candidates.ts` add active
   `kitchen_courses` and give the existing set-menu root row the `set_menu` kind. Its root ID and
   section family stay paired. Keep the internal menu gap helper's `menu_section` response. Widen
   `WaitronModule.contentTranslations` in `module.ts` for Media and Adjustments. Each contributes
   its kind, bound SQL for id, display name, names and activity, its write permission, a name-map
   writer and a link to its owning screen. Pass optional requested ids to the contributing query
   and have the menu query fill its own bookkeeping columns. Wire the two through `modules.ts` in
   composition and keep the existing bounded count and paging queries. In `content-translation-cells.ts`,
   `content-translation-targets.ts`, `content-translation-baseline.ts` and `content-translation-writes.ts`,
   use the existing field, batch and stale checks. Write the name maps through their owners, keeping
   the image validator and revision bump and preserving other fields. Use an image's filename to
   identify an unnamed row in the editor. It counts once in each enabled base language with no name.
   Menu and route tests check one set-menu root, all four kinds in one batch, a course disabled after
   reading, and a stale image name backing out the entire batch. Media tests check that a translation
   save invalidates an earlier image edit's revision.
2. **Keep the existing writing permissions.** In `menu-api-deps.ts`, `menu-languages-routes.ts`,
   `content-translations-api.ts` and `content-suggestions-api.ts`, derive the available kinds from
   the session's existing authority. `menu.manage` opens Translations and covers Image and Set menu.
   Courses use `venue.configure` and Reasons use their module's permission. Apply the same kind
   check to the count, editor, by-id reads and suggestion discard, and authorize the whole batch
   inside its transaction. Proposed for watcher clearance: Translate all stays one venue-wide run
   under the existing start permission and Cloud consent. Each editor sees and saves suggestions
   for the kinds it can edit. The job rows and continuation keep their current shape. Route tests
   distinguish a full manager from a menu-only role, including a forged direct ref and mixed batch.
3. **Carry those kinds through Cloud v1.** In `content-suggestion-collect.ts` and
   `content-suggestion-store.ts` reuse the existing fields, job limits, house style and review.
   Cloud [#1488](https://github.com/waitron-io/waitron-cloud/pull/1488) accepts `image`, `course`,
   `set_menu` and `adjustment_reason`. Use a saved enabled name as the source for an image, main
   first. Leave unnamed images for manual entry. Send the set-menu root once and link its sections
   to that ref. Standalone items use their own ref as family. Send `category: null` for the new
   kinds. Use the active contributions for runtime kinds and editor order. Keep the closed kind
   check at the existing database boundary in `packages/db/src/schema/menu/suggestions.ts` and
   rebuild core's starting migration. Name the reset in the PR and run the migration and module
   guards. The job and store tests check the exact request fields and saving a reviewed reply.
4. **Finish the editor.** Use the returned kinds in `content-translations-dialog.ts` and the row
   links in `content-translations-window.ts`. Add English and Spanish labels and add the owning
   change sources to `live-queries.ts`. Browser cases check a new Kind, its screen link and a save
   refreshing the missing count. Update both `content-and-images.md` guides, `products.md`,
   `design-system.md` and the backlog. Compare the page and editor with frames 6, 7 and 9 in light
   and dark, including 390 px, for Lane P and the owner's built-screen decision.

Start each behaviour with a failing focused test. Estimate 450–650 added product lines and
200–300 test lines, plus the generated migration and guide. Allow three working hours to open
one PR. Use two run-it reviews for the package contract, permissions and migration.

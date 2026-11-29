# A1654 slice 3 — Wider translation coverage

A manager can count missing image names, courses, set-menu wording and Voids and comps reasons,
edit them alongside other names, and review Translate all suggestions before saving. Follow the
[design](../specs/2026-11-28-languages-and-translations-design.md#47-every-name-customers-see-decision-6)
and frames 6, 7 and 9. A1678 owns regional editing and C125 owns new kitchen wording.

1. **One set of rows.** Widen `WaitronModule.contentTranslations` in `packages/module/src/module.ts`
   to contribute a kind, bound SQL selecting translation candidates, a transaction writer for the
   name map, and a link to its owning screen. Replace Media's unused gap-only method and connect
   Adjustments through `packages/composition/src/modules.ts`. Use that seat for active Courses
   from `venue-service` and active set-menu roots from `menu`. `content-translation-candidates.ts`
   adds the contributed rows to its existing query, so gaps, filters, paging, exact cell reads and
   suggestion eligibility share the same source. A set-menu root appears once, as Set menu, with
   the existing root ID. Use the same root ref when its sections need Cloud family context. Extend
   `content-translation-targets.ts`, `content-translation-baseline.ts` and `content-translation-writes.ts`
   for those owners and reuse the current batch, stale checks and retries. Existing writers keep
   image revision checks and the other screens' validation and settings. Check this with the
   `content-translations-api.test.ts` fixture: the four rows share the missing count and can save in
   one batch, with a stale cell backing out the whole save and a disabled course excluded.
2. **Use the rights each screen already has.** In `menu-api-deps.ts`, `menu-languages-routes.ts`,
   `content-translations-api.ts` and `content-suggestions-api.ts`, use the same composition for
   counts, cells, saves and suggestions. `menu.manage` opens Translations and covers image and
   set-menu names. Require `venue.configure` for Courses and `adjustment.manage` for Reasons in
   this editor. Filter the available kinds per session before queries, including exact cell reads,
   suggestion lists and discard. Authorize every requested write inside the existing transaction.
   Save the run's allowed kinds on its existing job rows so jobs after the first carry the same
   scope. Background reads use the full catalog when counting alerts or pruning dead rows. Route
   tests for a menu-only role cover counts, direct refs, a mixed batch and suggestion access.
3. **Use Cloud v1 end to end.** In `content-suggestion-collect.ts`, `content-suggestion-jobs.ts`
   and `content-suggestion-store.ts`, keep the existing fields, consent, job limits and reviewed
   save. Cloud [#1488](https://github.com/waitron-io/waitron-cloud/pull/1488) accepts `image`,
   `course`, `set_menu` and `adjustment_reason`. For images use an enabled saved name, main first,
   as source and keep unnamed images available for manual entry. A standalone row uses its own
   ref as family. New kinds send `category: null` and use the existing house-style fields. Keep a
   shared list for the closed Cloud and database vocabulary. Derive available kinds from the active
   contributions. Extend the existing enum and run scope in `packages/db/src/schema/menu/suggestions.ts`
   and rebuild core's starting migration. The PR names the reset. Extend the job and store tests
   with the exact new item fields, one set-menu root, a menu-only continuation and a saved Cloud
   result. Run the migration and module guards named in `CLAUDE.md`.
4. **Finish the existing editor.** Use the server's available kinds for Kind in
   `content-translations-dialog.ts` and the supplied links in `content-translations-window.ts`.
   Add English and Spanish labels and add the owning change sources to `live-queries.ts`. The
   browser cases check a new Kind, its own screen link and a save refreshing the missing count.
   Update the English and Spanish guide, `products.md`, `design-system.md` and the backlog. Compare
   the built page and editor with frames 6, 7 and 9 in light and dark, including 390 px, for Lane P
   and the owner's built-screen decision.

Start each behaviour with a failing focused test. Estimate 600–800 added product lines and
220–330 test lines, plus the generated migration and guide. Allow three working hours to open
one PR. Use two run-it reviews for the package contract, permission changes and migration.

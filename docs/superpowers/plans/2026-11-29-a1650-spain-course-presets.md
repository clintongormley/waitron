# A1650 slice 1a-2 — Courses for new Spanish venues and the demo

A manager opening **Courses** after Spanish setup or demo seeding sees Drinks, Sharing plates,
Starters, Mains, Desserts and Coffee, in that order. Mains and Desserts wait with the existing
ten-minute reminder. The other four fire now. This is decisions 12 and 17 and §7 of the
[approved A1650 design](../specs/2026-11-28-a1650-table-warnings-design.md).

- **Setup.** Add Drinks and Coffee to `packages/country-es/src/spain.ts` as Fire now. Move their
  existing demo names into `packages/venue-service/src/starter-content.ts` so the existing
  provisioning path supplies the staff and regional customer names. Keep the Mains and Desserts
  service-step keys. In venue-service `provisioning.test.ts`, check the exact English and Spanish
  order, positions, hold flags, ten-minute defaults and keys. In
  `packages/provisioning/src/venue-apply.test.ts`, extend the working-language, regional names and
  retry checks to the new list, renaming Mains by its starter key for the retry.
- **Demo.** In `packages/country-es/src/demo/casa-delgado-es.ts`, use the six existing starter-course
  lookups in order, shared by the regional variants. Keep drinks and coffee products on their
  existing courses. Remove the Bread course and let house bread use the existing no-course path.
  The two demo lunches presently require a separate portion of bread. The set-menu rules require
  every offered dish to have an eligible course. Pending the watcher's answer, the proposed
  `packages/country-es/src/demo/menu.ts` change removes that slot and its offer from both demo
  lunches. House bread stays available separately and as an existing extra. The lunches keep their
  prices, surcharges and other choices. The set-menu engine stays outside this slice.
- **Demo checks.** Run the changed assertions against main's data before making edits.
  `packages/country-es/src/demo/data.test.ts` checks the course keys and references in every Spanish
  data set, including the house-bread exception. In
  `apps/server/scripts/demo-seed/seed-courses.test.ts`, check that seeding in English or Spanish
  uses the six provisioned rows and still assigns the correct product course. In
  `seed-set-menus.test.ts`, check the exact revised lunch slots and offers while keeping the
  variant, surcharge and allocation checks. Update the declared course and menu differences in
  `seed.madrid-baseline.test.ts` and run both language cases against the original captures.
- **Guides.** Update the matching lists in `apps/server/src/guide/{en,es}/{products,kitchen-service}.md`
  and the Products guide's advice about first orders including bread. Update A1650 in
  `docs/backlog.md`. First-order placement, the table warnings, service steps and the schema
  are separate slices.

Run the named files using each package's `pnpm --filter <package> exec vitest run <files>` command
before and after the change. Run the server guide-content check with the final wording. Allow
about +35/−55 lines of product and guide changes and +110/−90 lines of tests.

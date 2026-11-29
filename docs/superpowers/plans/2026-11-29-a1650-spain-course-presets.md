# A1650 slice 1a-2 — Courses for new Spanish venues and the demo

A manager opening **Courses** after Spanish setup or demo seeding sees Drinks, Sharing plates,
Starters, Mains, Desserts and Coffee, in that order. Mains and Desserts wait with the existing
ten-minute reminder. The other four fire now. This is decisions 12 and 17 and §7 of the
[approved A1650 design](../specs/2026-11-28-a1650-table-warnings-design.md).

- **Setup.** Add Drinks and Coffee to `packages/country-es/src/spain.ts` as Fire now. Move their
  existing demo names into `packages/venue-service/src/starter-content.ts` so the existing
  provisioning path supplies the staff and regional customer names. Keep the Mains and Desserts
  service-step keys. In venue-service `provisioning.test.ts`, check the exact English and Spanish
  order, positions, hold flags, ten-minute defaults and keys. Keep the retry checks for renamed, deleted and disabled
  courses. In
  `packages/provisioning/src/venue-apply.test.ts`, extend the working-language, regional names and
  retry checks to the new list, renaming Mains by its starter key for the retry.
- **Demo.** Have `packages/country-es/src/demo/casa-delgado-es.ts` name the provisioned courses
  in order for all regional demos. In `packages/country/src/demo.ts` and the server's
  `scripts/demo-seed/seed-courses.ts`, drop the unused Bread key and the extra-course form and
  writer. Keep the lookup by English or Spanish staff name. In the Spanish demo's `menu.ts`,
  make the five other Tapas products' Sharing plates assignments explicit. House bread then
  keeps its Tapas placement and kitchen routing without inheriting a course. Drop its slot and
  offer from the two demo lunches as the watcher directed on 29 November at 00:31 CET. Keep
  its separate offer and the Roast chicken extra, and keep both lunches' prices and other
  choices. The set-menu engine stays outside this slice.
- **Demo checks.** Run the changed assertions before editing product code.
  `packages/country-es/src/demo/data.test.ts` checks course keys and product references across the
  regional data sets, including unassigned house bread. Under `apps/server/scripts/demo-seed/`,
  `seed-courses.test.ts` checks that each provisioned course is found once by staff name in English
  and Spanish and checks which course each sampled product gets, including none for house bread.
  `provisioning.test.ts` owns the order and timing checks. `seed-set-menus.test.ts` checks the
  revised lunch slots and offers, including the retained separate bread offer, variants, surcharges
  and allocation.
  In `seed.madrid-baseline.test.ts`, change the provisioned course rows to six, with explicit
  holds for Mains and Desserts. Remove the demo-only course additions and Bread menu
  declarations, and update the affected menu projections against the original captures in both
  languages. Mention the customer names Drinks and Coffee gain in the PR.
- **Guides.** Update the matching lists in `apps/server/src/guide/{en,es}/{products,kitchen-service}.md`
  and the Products guide's advice about first orders including bread. Update A1650 in
  `docs/backlog.md`. First-order placement, the table warnings, service steps and the schema
  are separate slices.

Run the named files using each package's `pnpm --filter <package> exec vitest run <files>` command
before and after the change. Run the server guide-content check with the final wording. Allow
about +45/−85 lines of product and guide changes and +115/−110 lines of tests.

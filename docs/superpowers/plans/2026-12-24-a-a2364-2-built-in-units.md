# A2364, pull request 2: Waitron's own five units are fixed

Design: [Units that belong together](../specs/2026-12-24-a2364-units-that-belong-design.md), sections 3 (rule 1), 5 (Units page) and 8 (item 2).
**The owner has seen the page** (`units.png`, `units-phone.png`; 24 December 2026, 13:57: "this is good"). The built page still needs lane P's picture read.
"Built-in units" are Kilogram, Gram, Milligram, Litre and Millilitre. "Own units" are those a venue makes. "The code" is `hardware_unit` (`kg`, `g`, `mg`; `l` and `ml` from pull request 1). "Tried" means I ran it on 24 December 2026 in a throwaway copy of `54fa2ed725` holding a prototype of this plan. "Read" means I only read the code.
**It needs pull request 1 first.** Tried without it: Litre and Millilitre have no code, so they stay editable and on the Translations page.
**It changes no database shape.** It relies on pull request 1's venue reset: a venue created between the two would keep any renamed built-in unit. Land both in the same reset window.
**For the watcher to confirm before building:**
1. **One new error code, `unit.built_in`** (409). No existing unit code is true here. It follows `role.built_in`.
2. **"In every language" means Waitron's six** (English, Spanish, Catalan, Valencian, Galician, Basque). A venue can add any language, such as French. There the name falls back to the main language and the short form stays `kg`. The staff name is one stored word, in the language chosen at setup, as today.
3. **An import must put the built-in units back** (about 20 lines). It replaces every unit row today, so without this step an old file brings its edits back.
4. **The "you type grams" sentence goes in the guide with pull request 4, not here.** The watcher asked for it in the Units section, but until pull request 4 the till still takes kilograms.
5. **The Decimal places filter disappears when a venue has no own units.** The design says it ignores built-in units, which leaves it empty in every new venue.
## 1. What it delivers
Nobody can rename, delete, re-measure or translate a built-in unit, on the page or by calling the box directly. The Units page marks them **Built in**, and their row opens the products sold in them. Own units work as today.
**Why it should exist:** later pull requests turn grams into kilograms from the code. Tried on `main`: the seeded Kilogram can be renamed, given 0 decimals or deleted, and the box accepts each. A smaller change, hiding the buttons only, leaves the box, Translations and import open.
## 2. Reuse search
Searched `packages`, `apps`, `docs` with `rg` for `built_in|builtIn`, `listNameWithBadge`, `rowLinkChevron`, `seedKey|seed_key`, `hardwareUnit|hardware_unit`, `STARTER_UNITS|starterUnitsCreated`, `from units|update\(units\)|insert\(units\)|delete\(units\)`, `unit\.(in_use|not_found|name_taken)`, `afterImport`, `readStarterStaffLanguage`, and all of `docs/backlog*` for A2364 (no entry).

| Found | Use |
| --- | --- |
| `listNameWithBadge`, `listNameBadgeStyles` (`apps/dashboard/src/widgets/list-name-badge.ts`), used by Themes and Access roles | As is |
| `builtInLabel()` (`apps/dashboard/src/i18n/domain.ts`): "Built in" in every staff language | As is |
| `rowLinkChevron` (dashboard kit): the › at a row's end | As is |
| `role.built_in`: a refusal for something Waitron owns | Pattern copied |
| `STARTER_UNITS`, `STARTER_UNIT_NAMES`, `starterNames`, `STARTER_CONTENT_LANGUAGES` | As is, now with every language |
| `afterImport` of the menu's configuration transfer | Extended by one call |
| `readStarterStaffLanguage` (`packages/venue-service/src/starter-language.ts`) | Moved to `packages/menu`, which venue-service already uses; the old file re-exports it |

**Current design:** DESIGN.md, List rows and the Units drawing; the approved [Units screen design](../specs/2026-11-28-units-screen-design.md); newest frames `units.png` and `units-phone.png`.
**Pieces used:** `wt-data-table`, `wt-lozenge`, `listNameWithBadge`, `rowLinkChevron`, `phoneRowJoined`, the existing products window. **New shared pieces:** none.
## 3. How a unit is known to be built in
**By the code, not `seed_key`.** The dashboard already receives the code, and later pull requests convert by it. `seed_key` is not sent, and test fixtures also use it for "each". One function, `isBuiltInUnit`, goes in pull request 1's `packages/shared/src/hardware-unit.ts` for box and dashboard.
- **Can an own unit falsely be one?** Not through the box: creating one with `hardwareUnit: "kg"` in the request stores no code (tried). An import file could; the restore step clears it (tried with an own "Libra" carrying `kg`).
- **Can a built-in one fail to be one?** After an import that lacks it or its code; the restore step puts it back (tried with a deleted Milligram).
## 4. Every way to change one, before and after
Direct calls: tried on `main` and on the prototype with the same script, on a Madrid venue.

| Way | Today | Afterwards |
| --- | --- | --- |
| Rename, decimals, measure, translate (`PATCH`) | 200 | 409 `unit.built_in`, row unchanged. An empty change still answers 200 and changes nothing |
| Delete; ask what deleting would do | 204; 200 "nothing stops it" | 409 `unit.built_in` |
| Move its products to another unit | 200 | 200, unchanged |
| Translations page, its counts, suggestions, Translate all | Lists all five as gaps once Catalan is added | Not listed: one condition in `namedRows`, which all of them read (the list is tried, the rest read) |
| A Translations save already open | 200 | 409 `content.translation_unavailable`, an existing message |
| Configuration import | Replaces every unit with the file's | Then the five are rewritten to Waitron's words and codes |
| Configuration export | Carries units as rows | Unchanged |
| Setup | Seeds the five in the setup languages only | Seeds them in all six |
| Demo | Uses the seeded Kilogram, makes its own Portion with `createUnit` (read) | Unchanged |
| Square import | None in the repository, only mentions in docs (read) | Nothing to do |
| Old address `/units/unit/<kilogram>` | Opens Edit unit | Shows the list, with no form and no false "no longer available" (tried) |
| Product editor's Pricing unit window | Can only add units (read) | Unchanged |

**Readers of the stored names (read).** Short form: till, kitchen, receipts, Products list, guest menu. Full name: the Move to list, the product editor's unit list, menu preview changes, order lines. Guests see a full unit name only for units without a code, so never a built-in one. None changes.
**Also unchanged:** a new product still starts as Each (read). An own unit " kilogramo " beside the built-in Kilogramo is refused, `unit.name_taken` (tried). "Kilogram" in a Spanish venue is accepted, as today (tried): the check compares staff names only. It would be an own unit with no code and no conversion.
## 5. The page
- **Row:** badge beside the name; on a phone, first on the line under it. It ends in ›, opens **Products sold in Kilogram**, and links to `/units/view/<id>`. Focus returns to the row on closing. All tried.
- **Decimal places:** empty, left out on a phone, ignored by the filter, sorted last both ways (the sort is read). With only built-in units the Filters button goes and search stays (tried).
- **Words:** design section 5 gives English and Spanish; the Catalan and Galician are mine, for the builder to check.

| | English | Spanish | Catalan (Valencian uses it) | Galician |
| --- | --- | --- | --- | --- |
| `units.help` | Built-in units can't be edited or deleted. Your own units can. | Las unidades integradas no se pueden editar ni eliminar. Las tuyas sí. | Les unitats integrades no es poden editar ni eliminar. Les vostres, sí. | As unidades integradas non se poden editar nin eliminar. As túas si. |
| `unit.built_in` | First sentence only | First sentence only | First sentence only | First sentence only |
| Products window | {count} products / 1 product | {count} productos / 1 producto | {count} productes / 1 producte | {count} produtos / 1 produto |
## 6. The tasks
Command: `pnpm --filter <package> exec vitest run <file> --maxWorkers=2 --reporter=default`, one at a time. See each test fail as described, then change the code.
### Task 1. The box refuses
`packages/shared/src/hardware-unit.ts`: `isBuiltInUnit`. `packages/menu/src/units.ts`: `requireVenueUnit(tx, id)` reads the unit and refuses a built-in one; `deleteUnit` calls it. `updateUnit` puts "has no code" in the update itself, and calls `requireVenueUnit` only when no row came back. (A check before the update adds a read, and fails "reads content languages only for an update…"; tried.) Add the code to `errors.ts`, and its status and the delete question's check to `apps/server/src/units-api.ts`.
- `@waitron/server`, `src/units-api.test.ts`, new "refuses to change or delete a built-in unit", for each of the five: expect 409; fails with 200 and 204. Beside it, an own unit is still edited and deleted, and an unknown id is still 404.
- `@waitron/menu`, `src/units.operations.test.ts`, "returns scale metadata… after the measure switch is off" sets a code, then edits: switch the measure off first, keep every check.
- `@waitron/server`, `src/working-order.test.ts:303`, "keeps an over-precise published extra portion exact…" edits the seeded Kilogram: use an own unit with 3 decimals, **keep every amount and price check**.
### Task 2. Names in every language, and the import
`packages/menu/src/provisioning.ts`: one function builds the five rows; the seed uses it, and so does the new `restoreBuiltInUnits`, which clears every unit's code and then writes the five by `seed_key`. `configuration-transfer.ts` calls it in `afterImport`, before the menus' offers are rebuilt. Move `readStarterStaffLanguage` and its test. Keep the `starterUnitsCreated` setting: an export naming an unknown setting is refused (read).
- `@waitron/menu`, `src/provisioning.test.ts`, "seeds the five units once…": expect all six languages; fails with only the setup ones. Seven neighbours change the same way ("seeds each … with a name in each of", "uses the chosen … staff names").
- `@waitron/server`, `src/configuration-transfer.test.ts`, new: import a file with Kilogram renamed, Milligram missing and "Libra" carrying `kg`. Expect Waitron's Kilogram and Milligram, and Libra with no code; fails with the file's name.
- Same file, "round-trips explicit unit staff identity…" pins a renamed Kilogram surviving. **The design changes it:** "a configuration import does not change them" (section 5). Move its checks to an own unit. "copies declared configuration…" has an own "Source kilogram" with a code: remove the code.
- `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts`, English and Spanish: expect the extra languages there; never edit the captured JSON. Pull request 1 changes this file too.
### Task 3. Translations
One condition in `packages/menu/src/content-translation-candidates.ts`, `namedRows`.
- `@waitron/server`, `src/content-translations-api.test.ts`, new: add Catalan to a venue with an own unit; only the own unit is listed; fails with six. A save naming Kilogram answers `content.translation_unavailable`; fails with 200.
- `@waitron/menu`, `src/content-translation-save.test.ts` (9 cases) and `content-translation-writes.test.ts` (4): the fixture's unit carries `kg`. Remove the code from the fixture; every check stays.
### Task 4. The page
`units-table.ts`, `units-screen.ts` (946 lines in the prototype, limit 1,000), `units-address.ts`, as section 5.
- `@waitron/dashboard`, `src/screens/units-screen.test.ts`, new cases: badge and › with no ⋮ (fails: no badge); the row opens the products window and focus returns (fails: opens Edit unit); the old edit address shows the list (fails: opens the form); no Filters button with only built-in units (fails: button present); the phone row leaves out Decimal places (fails: present). In each, an own unit beside it behaves as today.
- `src/screens/units-screen.a11y.test.ts`: add a built-in row.
### Task 5. Words, guide, documents
- The strings above, in `codes.ts`, `strings.ts`, `strings/catalogue-pages.ts` (delete the Valencian `units.help`, now the same as Catalan) and `strings/catalogue-pages-gl.ts`.
- `src/i18n/t.test.ts`: three cases fail (tried), because the old help named «Productes» and "per a editar". The design's new words change them. Delete "uses Valencian purpose wording in the Units help", and only the `units.help` line of "uses the on-screen action labels in help".
- **Guide, in `en`, `es`, `ca`, `ca-ES-valencia`, `gl`:** the Units section of `products.md`. English: "Waitron provides kilograms, grams, milligrams, litres and millilitres, marked **Built in**. You can't edit or delete them. Click one to see the products sold in it. Click one of your own units to edit it." **Edit**, **Products** and **Delete** in a row menu are then said of own units only; moving products works for both.
- **Also `content-and-images.md` in all five:** it uses **Kilogram** and **kg** as the unit you name. Use **Portion** and **ptn**, and say "each unit you add".
- `docs/developers/shared-pieces.md`, `design-system.md` (Units also uses `listNameWithBadge`) and `products.md` (the translation report covers own units); a dated pointer in the 28 November Units design, whose section 7 left deleting the five unchanged.
- **DESIGN.md is lane P's.** Copy the `Design rule change:` lines for pull request 2 from `~/waitron-campaign/receipts/a2364/impeccable-drawing-2.md` into the pull request. Its line numbers have moved, so go by the words.
### Finish
Root: `scripts/staff-catalogues.test.ts`, `english-only.test.ts`, `product-file-size.test.ts` (tried with the new words: 11,060 pass). Then `/finish-branch`, and lane P's read of the built page, wide and phone.
## 7. What I ran
- **Types** of `menu`, `server` and `dashboard` pass. **Tests:** all of `menu`'s `src`, 19 `server` files, 16 demo-seed files, and the files nearest this change in `provisioning`, `venue-service` and `dashboard`. Every failure is named in section 6; the rest passed.
- **In Chromium:** the row, badge, phone row, focus, old address and Filters button. The pictures match the drawings, except that on a phone the badge sits closer under the name. That is the shared badge; lane P decides.
- **Not run:** anything with pull request 1's `l` and `ml`; the guide changes; the whole `server` suite.
## 8. Risks, and what a reader should try
- **An own unit wrongly refused** is the worst outcome. Edit, translate and delete Portion, on the page and by a direct call.
- **Import an older export** with a renamed Kilogram and products sold in it: the products must still point to it.
- **Add French:** the Translations page lists no built-in unit, and a guest reading French sees `kg` (the fallback is read, not run).
- **Another test may edit a seeded unit.** CI runs the whole `server` suite. Change the fixture to an own unit, never the check.
## 9. Size
The prototype adds 173 lines of product code, 18 of them the moved function. Well under 300, so no split.

Land-check:
product: 140-220
tests: 180-380
files:
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/catalogue-pages*.ts
- apps/dashboard/src/i18n/t.test.ts
- apps/dashboard/src/screens/units-*
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/configuration-transfer.test.ts
- apps/server/src/content-translations-api.test.ts
- apps/server/src/guide/*
- apps/server/src/units-api*.ts
- apps/server/src/working-order.test.ts
- docs/developers/*
- docs/superpowers/*
- packages/menu/src/configuration-transfer.ts
- packages/menu/src/content-translation-*
- packages/menu/src/errors.ts
- packages/menu/src/index.ts
- packages/menu/src/provisioning*.ts
- packages/menu/src/starter-language*.ts
- packages/menu/src/units*.ts
- packages/shared/src/hardware-unit*.ts
- packages/venue-service/src/starter-language*.ts
## 10. Who lands it
**The watcher's landing gate**, after lane P passes the built page. No file above matches `~/waitron-campaign-shared/landing/fiscal-paths.txt`, and no sale, price, invoice or record sent to the tax agency changes. The lane files a landing request and does not merge.

# A2364, pull request 2: Waitron's own five units are fixed

Design: [Units that belong together](../specs/2026-12-24-a2364-units-that-belong-design.md), sections 3 (rule 1), 5 (Units page) and 8 (item 2).
**The owner has seen the page** (`units.png`, `units-phone.png`; 24 December 2026, 13:57: "this is good"). The built page still needs lane P's picture read.
"Built-in units" are Kilogram, Gram, Milligram, Litre and Millilitre. "Own units" are those a venue makes. "The code" is `hardware_unit` (`kg`, `g`, `mg`; `l` and `ml` from pull request 1). "Tried" means I ran it on 24 December 2026 on prototypes in throwaway worktrees of `54fa2ed725` and `bf360fb312`. "Read" means I only read the code.
**It needs pull request 1 first.** Tried without it: Litre and Millilitre have no code, so they stay editable and on the Translations page.
**It changes no database shape.** It relies on pull request 1's venue reset: a venue created before this keeps any renamed built-in unit. Land both in the same reset window.
**Confirmed by the watcher, 24 December 2026, 15:54 and 16:01** (`~/waitron-campaign/questions.md`): all five below. The plan is cleared. It lands only after pull request 1, #7087.
1. **One new error code, `unit.built_in`** (409). No existing unit code is true here.
2. **"In every language" means Waitron's six** (English, Spanish, Catalan, Valencian, Galician, Basque). A venue can add any language, such as French. There the name falls back to the main language and the short form stays `kg`. The staff name stays one word, in the language chosen at setup.
3. **Configuration files made before this are refused**, with the existing `setup.configuration_outdated`. The format number becomes one more than `main` has (71 today; take it from `main` again at the rebase). Nothing converts an old file.
4. **The "you type grams" sentence goes in the guide with pull request 4, not here.** Until then the till still takes kilograms.
5. **The Decimal places filter disappears when a venue has no own units.** Otherwise it is empty in every new venue.
## 1. What it delivers
Nobody can rename, delete, re-measure or translate a built-in unit, on the page or by calling the box directly. The Units page marks them **Built in**, and their row opens the products sold in them. Own units work as today.
**Why it should exist:** later pull requests turn grams into kilograms from the code. Tried on `main`: the seeded Kilogram can be renamed, given 0 decimals or deleted, and the box accepts each. Hiding the buttons only would leave the box and Translations open.
## 2. Reuse search
Searched `packages`, `apps`, `docs` with `rg` for `built_in|builtIn`, `listNameWithBadge`, `rowLinkChevron`, `seedKey|seed_key`, `hardwareUnit|hardware_unit`, `STARTER_UNITS|starterUnitsCreated`, `from units|update\(units\)|insert\(units\)|delete\(units\)`, `unit\.(in_use|not_found|name_taken)`, `CONFIGURATION_FORMAT|configuration_outdated`, and all of `docs/backlog*` for A2364 (no entry).

| Found | Use |
| --- | --- |
| `listNameWithBadge`, `listNameBadgeStyles` (`apps/dashboard/src/widgets/list-name-badge.ts`), used by Themes and Access roles | As is |
| `builtInLabel()` (`apps/dashboard/src/i18n/domain.ts`): "Built in" in every staff language | As is |
| `rowLinkChevron` (dashboard kit): the › at a row's end | As is |
| `STARTER_UNITS`, `STARTER_UNIT_NAMES`, `starterNames`, `STARTER_CONTENT_LANGUAGES` | As is; the seed passes every language |
| `CONFIGURATION_FORMAT` (`packages/provisioning/src/configuration-transfer.ts`) and its refusal | Raised by one |

**Current design:** DESIGN.md, List rows and the Units drawing; the approved [Units screen design](../specs/2026-11-28-units-screen-design.md); newest frames `units.png` and `units-phone.png`.
**Pieces used:** `wt-data-table`, `wt-lozenge`, `listNameWithBadge`, `rowLinkChevron`, `phoneRowJoined`, the existing products window. **New shared pieces:** none.
## 3. How a unit is known to be built in
**By the code, not `seed_key`.** Later pull requests convert by the code, and the dashboard already receives it. `seed_key` is not sent, and test fixtures also use it for "each". One function, `isBuiltInUnit`, goes in pull request 1's `packages/shared/src/hardware-unit.ts` for box and dashboard.
- **Can an own unit carry a code?** No. Only the seed writes one: the three other places that write a unit (create, edit, save a translation) never set it (read), and creating one with `hardwareUnit: "kg"` in the request stores none (tried). An import copies the file's rows as they are, so it brings a code only where the source venue had one. It does not check for a file edited by hand.
- **Can a built-in one lack its code?** Not after pull request 1's reset. A file from before it, whose Litre has no code, is refused.
## 4. Every way to change one, before and after
Direct calls: tried on `main` and on the prototype with the same script, on a Madrid venue.

| Way | Today | Afterwards |
| --- | --- | --- |
| Rename, decimals, measure, translate (`PATCH`) | 200 | 409 `unit.built_in`, row unchanged, also when the new name is taken. An empty change still answers 200; a blank name is still `unit.invalid` |
| Delete; ask what deleting would do | 204; 200 "nothing stops it" | 409 `unit.built_in` |
| Move its products to another unit | 200 | 200, unchanged |
| Translations page, its counts, suggestions, Translate all | Lists all five as gaps once Catalan is added | Not listed: one condition in `namedRows`, which all of them read (the list is tried, the rest read) |
| A Translations save already open | 200 | 409 `content.translation_unavailable`, an existing message |
| Configuration export and import | Copies every unit as it is | The same, so the five arrive as the source had them (tried: a Spanish venue with its own "Kilogram" into an English one). An older file is refused (tried) |
| Restore a backup; join a spare box | Copies the whole database (read) | Unchanged |
| Setup | Seeds the five in the setup languages only | Seeds them in all six |
| Old address `/units/unit/<kilogram>` | Opens Edit unit | Shows the list, with no form and no false "no longer available" (tried) |

**Readers of the stored names (read).** Short form: till, kitchen, receipts, Products list, guest menu. Full name: the Move to list, the product editor's unit list, menu preview changes, order lines. Guests see a full unit name only for units without a code, so never a built-in one. None changes.
**Also unchanged (read):** the demo uses the seeded Kilogram and makes its own Portion; the product editor's Pricing unit window can only add units; a new product starts as Each. The repository has no Square import.
**Duplicate names:** an own unit " kilogramo " beside the built-in Kilogramo is refused, `unit.name_taken` (tried). "Kilogram" in a Spanish venue is accepted, as today (tried): the check compares staff names only. That is an own unit, with no code.
## 5. The page
- **Row:** badge beside the name; on a phone, first on the line under it. It ends in ›, opens **Products sold in Kilogram**, and links to `/units/view/<id>`. Its spoken label is "Products sold in Kilogram", not "Edit Kilogram" (`units.products_heading`). Focus returns to the row on closing. All tried.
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
`packages/shared/src/hardware-unit.ts`: `isBuiltInUnit`. In `packages/menu/src/units.ts`, `requireVenueUnit(tx, id)` reads the unit and refuses a built-in one; `deleteUnit` calls it. `updateUnit` puts "has no code" in the update itself, and calls `requireVenueUnit` only when no row came back. `requireAvailableUnitName` already reads every unit: it reads the code too, and refuses a built-in unit before it looks for a clash. Add the code to `errors.ts`, and its status and the delete question's check to `apps/server/src/units-api.ts`.
- `@waitron/server`, `src/units-api.test.ts`, new "refuses to change or delete a built-in unit", for each of the five: expect 409 `unit.built_in`; fails with 200 and 204. Renaming Kilogram to the own unit's name: fails with `unit.name_taken`. Beside it, an own unit is still edited and deleted, and an unknown id is still 404.
- `@waitron/menu`, `src/units.operations.test.ts`, "returns scale metadata… after the measure switch is off" sets a code, then edits: switch the measure off first, keep every check.
- Same file, "reads content languages only for an update…": still one read for a create and none for a decimals change. It names the columns of that one read, so add `hardwareUnit` there (tried: it fails on the columns, then passes). Keep its counts.
- `@waitron/server`, `src/working-order.test.ts:303`, "keeps an over-precise published extra portion exact…" edits the seeded Kilogram: use an own unit with 3 decimals, **keep every amount and price check**.
### Task 2. Names in every language, and the format number
In `packages/menu/src/provisioning.ts`, the seed passes `STARTER_CONTENT_LANGUAGES` where it passes the setup languages. **Why:** when a venue adds Catalan later, the product editor and the Move to list can say Quilogram, and the Translations page no longer lets anyone fill it in. Tried with the function the product editor uses: a Catalan reader gets "Kilogramo" with the setup languages only, "Quilogram" with all six.
Raise `CONFIGURATION_FORMAT` by one.
- `@waitron/menu`, `src/provisioning.test.ts`, "seeds the five units once…": expect all six languages; fails with only the setup ones. Seven neighbours change the same way ("seeds each … with a name in each of", "uses the chosen … staff names").
- `@waitron/server`, `src/configuration-import.test.ts`, "refuses %s through setup…": add a row, "export with editable built-in units", with the old number. Fails with 200, not 400.
- The number is pinned in `packages/provisioning/test/configuration-bundle.ts`, `packages/provisioning/src/configuration-transfer.privacy-contact.test.ts`, and, in `apps/server/src`, `configuration-import.test.ts`, `configuration-transfer.test.ts` (the bundle, and "A725 transfers station and department choices") and `first-setup-command-start-again.test.ts`. Tried: with these moved, the configuration and first-setup files pass.
- `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts`, English and Spanish: expect the extra languages there; never edit the captured JSON. Pull request 1 changes this file too.
### Task 3. Translations
One condition in `packages/menu/src/content-translation-candidates.ts`, `namedRows`.
- `@waitron/server`, `src/content-translations-api.test.ts`, new: add Catalan to a venue with an own unit; only the own unit is listed; fails with six. A save naming Kilogram answers `content.translation_unavailable`; fails with 200.
- `@waitron/menu`, `src/content-translation-save.test.ts` (9 cases) and `content-translation-writes.test.ts` (4): the fixture's unit carries `kg`. Remove the code from the fixture; every check stays.
### Task 4. The page
`units-table.ts`, `units-screen.ts` (946 lines in the prototype, limit 1,000), `units-address.ts`, as section 5.
- `@waitron/dashboard`, `src/screens/units-screen.test.ts`, new cases: badge, › with no ⋮, and the label "Products sold in Kilogram" (fails: no badge, "Edit Kilogram"); the row opens the products window and focus returns (fails: opens Edit unit); the old edit address shows the list (fails: opens the form); no Filters button with only built-in units (fails: button present); the phone row leaves out Decimal places (fails: present). In each, an own unit beside it behaves as today.
- `src/screens/units-screen.a11y.test.ts`: add a built-in row.
### Task 5. Words, guide, documents
- The strings above, in `codes.ts`, `strings.ts`, `strings/catalogue-pages.ts` (delete the Valencian `units.help`) and `strings/catalogue-pages-gl.ts`.
- `src/i18n/t.test.ts`: three cases fail (tried) on the design's new help text. Delete "uses Valencian purpose wording in the Units help", and only the `units.help` line of "uses the on-screen action labels in help".
- **Guide, in `en`, `es`, `ca`, `ca-ES-valencia`, `gl`:** the Units section of `products.md`. English: "Waitron provides kilograms, grams, milligrams, litres and millilitres, marked **Built in**. You can't edit or delete them. Click one to see the products sold in it. Click one of your own units to edit it." **Edit**, **Products** and **Delete** in a row menu are then said of own units only; moving products works for both.
- **Also `content-and-images.md` in all five:** it uses **Kilogram** and **kg** as the unit you name. Use **Portion** and **ptn**, and say "each unit you add".
- `docs/developers/conventions-data.md`: a dated note on the new format; and where it says a language map gets "the venue's starting content languages" (about line 197), say that the built-in units get all six.
- **`modifiers.md` in `en`, `es` and `gl`** still uses the old name of the **Sold by weight or volume** switch: use today's (found in pull request 1's review).
- `docs/developers/shared-pieces.md`, `design-system.md` (Units also uses `listNameWithBadge`) and `products.md` (the translation report covers own units); a dated pointer in the 28 November Units design, whose section 7 left deleting the five unchanged.
- **DESIGN.md is lane P's.** Copy the `Design rule change:` lines for pull request 2 from `~/waitron-campaign/receipts/a2364/impeccable-drawing-2.md` into the pull request. Go by its words; the line numbers have moved.
### Finish
Root: `scripts/staff-catalogues.test.ts`, `english-only.test.ts`, `product-file-size.test.ts` (tried with the new words: 11,060 pass). Then `/finish-branch`, and lane P's read of the built page, wide and phone.
## 7. What I ran
Everything marked "tried", and the test files nearest each change; each failure is covered in section 6. The page matches the drawings, except that on a phone the shared badge sits closer under the name; lane P decides.
**Not run:** anything with pull request 1's `l` and `ml`; the guide changes; the whole `server` suite.
## 8. Risks, and what a reader should try
- **An own unit wrongly refused** is the worst outcome. Edit, translate and delete Portion, on the page and by a direct call.
- **Import an older file:** refused as outdated, and nothing staged is replaced.
- **Add French:** the Translations page lists no built-in unit, and a guest reading French sees `kg` (the fallback is read, not run).
- **Another test may edit a seeded unit.** Change its fixture to an own unit, never the check.
## 9. Size
About 130 lines of product code, added up from the two prototypes. No split.

Land-check:
product: 100-180
tests: 180-380
files:
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/catalogue-pages*.ts
- apps/dashboard/src/i18n/t.test.ts
- apps/dashboard/src/screens/units-*
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/configuration-import.test.ts
- apps/server/src/configuration-transfer.test.ts
- apps/server/src/content-translations-api.test.ts
- apps/server/src/first-setup-command-start-again.test.ts
- apps/server/src/guide/*/products.md
- apps/server/src/guide/*/content-and-images.md
- apps/server/src/guide/*/modifiers.md
- apps/server/src/units-api*.ts
- apps/server/src/working-order.test.ts
- docs/developers/*
- docs/superpowers/*
- packages/menu/src/content-translation-*
- packages/menu/src/errors.ts
- packages/menu/src/provisioning*.ts
- packages/menu/src/units*.ts
- packages/provisioning/src/configuration-transfer.privacy-contact.test.ts
- packages/provisioning/src/configuration-transfer.ts
- packages/provisioning/test/configuration-bundle.ts
- packages/shared/src/hardware-unit*.ts
- packages/shared/src/index.ts
## 10. Who lands it
**The watcher's landing gate**, after lane P passes the built page. No file above matches `~/waitron-campaign-shared/landing/fiscal-paths.txt`, and no sale, price, invoice or tax record changes.

# A2788: simpler product saving, and four faults

2027-01-01. The owner reviewed **Create or edit a product** on the logic map the same day: **"Do it"** to twelve suggestions, later dropping two of them in chat (below), and **"Keep both"** for a variant's two windows. That choice
carries the thirteenth, closing a variant's page the same way everywhere (part 7).

## What was decided

1. A variant is deleted only when somebody presses Delete on it. **This replaces "left out of the body, is deleted"** (`docs/developers/products.md`), which no owner decision was found for.
2. The box refuses any field it doesn't know, from one list.
3. Requests nothing sends go, and so does the older set of diet answers.
4. Deleted products, menus and photos are no longer written in the activity log. No Dashboard page shows those records, and they were meant for a history page that was never built.
5. A variant keeps both windows: **Edit** inside the product, and **Open**, its own page.

Unchanged: everything about VAT rates; the unique-name rule; a product on a live or scheduled menu can't be deleted; which fields a variant takes from its product.

**Considered and dropped (owner, 2027-01-01): a check that somebody else changed the product.** Save would have been refused, with Reload, as for a shift. The owner answered "Do it" on the page, then in
chat: "do we need it?" and "i'm not sure it is that important", and "y" to dropping it. They were told what it leaves: **the last save wins**, so an older window can put back a colleague's price,
name or allergens without a word (run). Part 1 removes the one loss nobody could undo. Do not add the check back without asking.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/products/` on the owner's Mac: `work/found/box.json`, `editor.json` and `screens.json`, one array each. `box[2]` is the third entry of the first.
Lines are as of 3fc7678f32. The three readers **ran nothing**. The builder opens every place again and says in the pull request what differed.

Where this says "run", it was, in `probe-product.test.ts`, `probe-product-live.test.ts` or `probe-product-photo.test.ts` (copy into `packages/menu/src`), or `probe-open-stuck.test.ts`
(copy into `apps/dashboard/src/widgets`).

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is nothing to fix.
- Never delete the only check on an incoming request.
- User guides change with the behaviour, in every language. So does `docs/developers/products.md`.

## 1. One Delete, and never by omission

### 1a. Keep variants missing from a save

**Reuse search** (1 January, watcher’s 20:37 corrections). Searching for `setProductVariants`, `assertFamilyNamesFree` and `active: false` found the editor already marks a saved variant for deletion. Keep that action and the existing price cleanup. Include unlisted rows in the name check and order them after the submitted rows. Test an older save with menu prices, a name clash and published menus. About 25 product lines and 90 test lines.

Land-check:
product: 5-45
tests: 35-145
files:
- packages/menu/src/variants.ts
- packages/menu/src/product-names.ts
- packages/shared/src/menu-document/product-types.ts
- packages/menu/src/*.test.ts
- apps/server/src/party-allergy.test.ts
- apps/server/src/menu-api.test.ts
- apps/server/src/guide/*/products.md
- docs/developers/products.md
- docs/backlog.md
- docs/superpowers/specs/2027-01-01-a2788-simpler-product-saving-design.md

- **A variant missing from a save stays as it is.** Run: one person adds a variant and prices it on a menu, another saves the product from an older window, and the variant is deleted for good
  with its menu prices. If it is on a live menu, that save is refused `product.on_live_menu` instead. In `writeProductVariants`, `left` and the loop that deletes them go. Count those variants
  in the unique-name check, and keep their order after the listed ones.
### 1b. Use one deletion path and remove deletion records

**Reuse search.** Searching for `deleteProducts`, `deleteProductItems`, `readTree` and the three activity kinds found the selection route, its existing published-menu check and its price, photo and extras cleanup. Use them for a single row and reuse the database deletion for variants marked in the editor. Only Delete takes the existing “any” product scope. Keep the person who cancels a scheduled menu. The staff download reads all activity by person, so existing records remain until pruned.

**Current design.** Products list, tree and Add, 24 November 2026, `shots/products-mock-b2-list.png` and siblings in `docs/design/dashboard-menus.md`, Products list redesign spec of 24 November. No change to layout or words.

**Pieces used.** Keep the row menu in `product-list.ts`, the existing `wt-delete-dialog` and extras warning in `products-screen.ts`, and the selection request in `catalog-api.ts`. Check the request and dialog in the browser, refusal and repeated deletion through the routes, and retained rows, cleanup and absence of new activity in database tests.

Land-check:
product: 10-85
tests: 55-230
files:
- apps/dashboard/src/screens/products-screen*.ts
- apps/server/src/menu-*.ts
- apps/server/src/*test.ts
- apps/server/src/guide/*/products.md
- packages/db/src/activity-kinds.ts
- packages/menu/src/*.ts
- packages/media/src/*.ts
- packages/shared/src/menu-document/product-types.ts
- docs/developers/product-categories.md
- docs/developers/products.md
- docs/backlog.md
- docs/superpowers/specs/2027-01-01-a2788-simpler-product-saving-design.md

The staff personal-data download (`personal-data-staff-actions.ts`) also reads deletion records. Check it when removing them.

- **Deleting a variant in its product's window calls `deleteProducts`**, before the other writes, in place of its own copy (`box[2]`).
- **No more records of deletions.** The activity kinds `product.deleted`, `menu.deleted` and `photo.deleted` go, with the `personId` that `deleteProducts`, `deactivateMenu` and the photo's delete take only for
  them. The error codes `product.deleted` and `menu.deleted` stay: they are refusals, not records. Every other kind stays, `product.takeaway_vat_corrected` included. No reset: entries already written go
  after 30 days.
- **Delete in a row's ⋮ menu uses the selection's Delete** (`screens[0]`). `folders/delete` must accept a variant's id; moving products must still refuse one. Keep the two sentences for a variant.
  Then `saveProductEditor` has no delete branch, and `active: false` for the product itself is refused, not ignored.
- A product a colleague has just deleted: the window closes, as it does for a selection.

In 1a, change tests that delete by leaving a variant out (`product-editor.test.ts:893`, `variants.db.test.ts:186`, `delete.db.test.ts:79`, `:775`, `:797`, `published-declarations.test.ts:178,232`, `party-allergy.test.ts:558` and `variants.db.test.ts:582,796`) to send `active: false` instead.

## 2. Say what was deleted, and don't block Open

**Reuse search.** Searching for `openBlocked`, `saveActionState` and `comparisonValue` found the draft comparison Save uses. Pass its result to the variant table. Searching for `mediaImageExists`, `OWN_WORDS` and `modifiers.` found the photo check in menu publication, the editor's field messages and the list position in the refusal. Keep duplicate lists distinct from missing ones.

**Current design.** Keep Edit product as on main. The drawings in `docs/design/dashboard-menus.md` cover the Products list (24 November 2026) and the old allergens strip (31 December 2026, A2739 §1). Neither specifies these messages. A2788 §2 sets the behaviour. The owner sees the three messages before landing.

**Pieces used.** Keep the photo field and attached lists in `widgets/product-editor.ts`, variant rows in `widgets/variant-table.ts`, field messages from `widgets/product-editor-dialog.ts` and the Save state from `packages/ui/src/leave-controller.ts`. Check the fields on the box and the messages and Open in the browser.

Lane P passed bcc3d92825. On 2 January the variant row moved its width rule to a wrapper around the shared field message. All twelve new variant screenshots matched the earlier files byte for byte (English, Spanish and Galician at 390 and 1280 in both themes).

Land-check:
product: 20-100
tests: 40-160
files:
- apps/dashboard/src/widgets/product-editor*.ts
- apps/dashboard/src/widgets/variant-table*.ts
- apps/dashboard/src/i18n/*
- packages/menu/src/*.ts
- apps/server/src/guide/*/products.md
- docs/developers/products.md
- docs/backlog.md
- docs/superpowers/specs/2027-01-01-a2788-simpler-product-saving-design.md

- **A deleted photo** (run): saving it is a raw database error, so the window says "Request unsuccessful, please try again." each time. Refuse it with the `image` field named, and say that the photo was deleted.
- **A deleted variant** (read only): `product.deleted` on a variant's row reads "The box rejected this value." Add it to `OWN_WORDS`, with words that say variant.
- **A deleted extras or options list** (read only): `modifiers.N.id` shows under Add. Show it on row N, and say that the list was deleted.
- **Open stays blocked while Save is grey** (run): type a letter in Prep station name and delete it. The variants table uses its own comparison; use the draft scope's, which Save uses.

## 3. Deleted variants stay on the box

**Reuse search** (1 January). Searching for `listProductVariants`, `deletedIds`, `savedActiveIds` and `keepPlace` found the writer and the declaration check on Save use the stored rows. Opening the editor checks the returned family. Filter only the editor answer. Use the reorder control's ordinary Escape handling and the draft's row numbers. Check the parent read and save, stale saves, Keep, row focus and drag cancellation.

**Current design** is Edit product on main (4700877da5), with only Add variant when empty as in docs/developers/products.md. **Pieces used** are product-editor.ts, variant-table.ts and the shared reorder-table.ts.

Land-check:
product: 5-35
tests: 25-130
files:
- packages/menu/src/product-editor*.ts
- packages/menu/src/delete.db.test.ts
- packages/menu/src/variants.db.test.ts
- packages/menu/src/product-names.db.test.ts
- packages/menu/src/menu-item-variant-price.test.ts
- packages/shared/src/menu-document/product-types.ts
- packages/ui/src/reorder-table*.ts
- apps/dashboard/src/widgets/product-editor*.ts
- apps/dashboard/src/widgets/variant-table*.ts
- apps/dashboard/src/widgets/delete-extra-lists*.ts
- apps/dashboard/src/i18n/strings*.ts
- apps/dashboard/src/i18n/strings/products*.ts
- apps/server/src/menu-api.test.ts
- docs/developers/products.md
- docs/superpowers/specs/2027-01-01-a2788-simpler-product-saving-design.md

`readProductEditor` answers only variants that aren't deleted. Gone: `deletedIds`, `#shows`, `#visible`, `keepPlace`, the position mapping and "No variants." (`box[9]`, `editor[3]`, `screens[3]`).
A save that names one a colleague deleted is still refused. A variant marked for deletion in this window still shows **Deleted when saved**, with **Keep**.

## 4. One list of fields

**Reuse search.** Searching for `contractInput`, `keys(item`, `keys(label` and `saveProductEditor` found the extras and options checks and the shared save parser. Use the same check there, keeping bare product field names and indexed variant names. The editor removes read-only fields before saving. Use its request shape in tests. No screen change.

Land-check:
product: 10-45
tests: 20-160
files:
- packages/menu/test/editor-fields.ts
- apps/dashboard/src/widgets/product-editor-dialog.test.ts
- packages/menu/src/contract-input.ts
- packages/menu/src/product-editor-input.ts
- packages/menu/src/*.test.ts
- apps/server/src/*test.ts
- docs/backlog.md
- docs/developers/products.md
- docs/superpowers/specs/2027-01-01-a2788-simpler-product-saving-design.md

After part 1, because the row's Delete sends fields that aren't on the list. `contractInput.keys`, which extras and options lists use, for the product and for each variant, in place of the eight
named refusals. Run: `descripton` is dropped and the save succeeds. Keep the check on `parentId`, sent on each edit. Allow `parentId`, `id`, `courseId`, `reviewedNames` and, when changing one, `takeawayVatRateWas`. A variant's refusal names its row.

## 5. Requests and values nothing uses

Keep `pricingUnit` on `createProduct`. When removing the diet column, raise `MENU_DOCUMENT_FORMAT` and `CONFIGURATION_FORMAT`, update `scripts/transferred-fields.ts` and remove the derived `diet` and its fallback in `nutritionDietLabels`. Keep an unreviewed dish distinct from one reviewed with no labels.

- **Requests:** `POST /management-api/products`, `PUT /management-api/products/:id/course`, and reading one category, one extras list or one options list (`box[4]`, `box[5]`, `screens[8]`). Search
  again before deleting each. About 50 tests create products with the first: they use `products/editor`. Gone with it: `dietOverride`, `pricingUnit` as input, and their checks.
- **`dietOverride`, in a pull request of its own.** Once that request is gone nothing writes it. Remove the column, `DietOverride`, `overlayDietProfile`, and its copy in published menus, the till and the
  Products list. The labels (`dietaryDeclarations`) stay and are what every screen must show: prove it for a till line, a kitchen ticket, the allergy check and the guests' menu, with a dish that
  has labels and one that has none. **This is one reset of the test venues.** Share A2774's, A2775's or A2780's if it has not landed.
  **Clarification (watcher, 1 January 2027, 23:50).** Check diet labels on the till line and guest menu. Check that kitchen screens and printed tickets still show allergens and omit diet labels, as in the [kitchen design](../../design/kitchen.md).

## 6. Read and check once

> 2 January 2027. The watcher narrowed the [plan](../plans/2027-01-02-a2788-product-reads.md) to three discarded reads. Keep the separate writes for unit, category and colour and the separate customer name read.

One Save reads the product about ten times and its variants six (`box[3]`, by reading). Run: 22 database statements for a product with three variants in `saveProductEditor` alone, with nothing changed.

- Save the course before the one final read. Write the unit, category and colour in the same update. Read the customer name with the row.
- Keep the checks where the request arrives.
- Keep `setProductVariants`. Write a short plan with measured reads first. Limit this part to fewer reads.
- Changing the unit checks that the product exists without loading all of it (`box[12]`).
- **Not settled:** whether an import can put a product with variants on an extras list. Until it is, keep `assertNotOfferedAsExtra` in `patchProduct`.

Show the number of statements before and after. This is the largest part and nobody waits for it, so it goes last.

## 7. The screens

**Reuse search.** Searching for `openProduct`, `closeProduct` and `writeStep` found DialogEntryHistory in packages/ui. Start a step for each product while keeping the photo field. Searching for `downloadWrongVatRates` found the two callers in product-editor-vat and product-takeaway-vat-actions. Share their button and download. Searching for `productsAddAction`, `canAddProduct` and `#openLinkedEditor` found the Products page already waits for its initial reads and menu settings. Use that same condition for the heading button, the tree and the new product address. Remove both unused explanations in all six translations.

Searching for `listLibraryProducts` and `listProducts` found two names for GET /management-api/products. Use listProducts for Menus and set menus too. Its live reads already include categories and product_modifiers. Check the subscription list, menu refresh and set menu choices.

Searching for `SERVER_FIELDS` and `DRAFT_ERROR_KEYS` found the same field names in product-editor.ts except for active and modifiers. Use the draft map for refusals and clearing them. Keep per-language and variant keys. Details is the only section that checks a list of fields.

Searching for `withoutEditor` and `childNavigationScopes` found the same path and address checks in child-editor-address.ts. Let Menus supply all its forms and keep the variant check first.

Searching for `#refreshChoice`, `changeChoices` and `#readLookups` found the same four lists. Share the reads in product-editor-dialog.ts. Keep Products live with its retry, let Menus read on opening, and let Extras use the dialog directly without reading courses when access is missing.

**Current design.** A2788 §7 (1 January 2027). Keep the existing Edit product window. The Products list (24 November) and allergens strip (31 December) in docs/design/dashboard-menus.md do not change. No new drawing.

**Pieces used.** Keep the Open link in variant-table.ts, the dialog in product-editor-dialog.ts and the report's wt-button, formMessage, divertToPhone and saveFile. Check closing through Menus in the browser and finishing a download after the dialog clears its product.

Searching for `dashboard-variant-form`, `missingChoiceField` and `#rekey` found one host that saves into the draft, one caller that locates missing choices and one caller that ignores the returned rows. Keep name and price checks in the variant window and on the box. Keep each refusal with its row on reorder. The box supplies null for a variant’s category, unit and colour. The watcher cleared the revised limits and removal of the two tests that manually set busy on 2 January at 00:43 CET.

On 2 January at 01:23 CET the watcher cleared Lane P’s correction. In Menus and Products, when saving a variant raises the question about live or scheduled menus, ask it before reopening the product. Reuse the question in `product-editor-dialog.ts` and check both routes in the browser.

On 2 January at 01:45 CET the watcher cleared the limits below, including test support. When a product appears twice, return focus to the row staff opened after they close the variant and product.

Land-check:
product: 35-300
tests: 10-225
files:
- apps/dashboard/src/api/catalog-api.ts
- apps/dashboard/src/api/client.test.ts
- apps/dashboard/src/api/live-queries*.ts
- apps/dashboard/src/dashboard-app*.test.ts
- apps/dashboard/src/testing/menu-product-fixture.ts
- apps/dashboard/src/widgets/set-menu-*.ts
- apps/dashboard/src/screens/*menu*.ts
- apps/dashboard/src/screens/child-editor-address.ts
- apps/dashboard/src/screens/products*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/products*.ts
- apps/dashboard/src/widgets/*product*.ts
- apps/dashboard/src/widgets/variant*.ts
- apps/server/src/guide/*/products.md
- docs/developers/products.md
- docs/superpowers/specs/2027-01-01-a2788-simpler-product-saving-design.md


- **Closing a variant's page goes back to its product in Menus too** (`screens[6]`, read only). Two tests pin the difference.
- **The report of a takeaway VAT correction is saved even if the product is closed first**, with one copy of the download (`screens[12]`, `editor[13]`).
- Add product no longer waits for units or a language, which always exist (`screens[2]`).
- One name for the list of products, one way to load the window's lists, one list of field names (`screens[7]`, `screens[9]`, `editor[6]`), and the small ones marked SAME and HIGH.

Leave the shared controller for every form (`editor[14]`) and the `?field=image` address (`screens[4]`): the owner was not asked about either.

## Who lands it

Nothing here decides or files tax. Parts 1 and 5 get full review: saved data, and allergens and diets on a till. **For the owner before landing:** pictures of the three sentences in part 2.

## Order

1 and 2 in one lane, since they share files. Then 3 and 4. Part 5's requests can go to another lane at any time, and `dietOverride` after them. 7 any time after 2. 6 last.

#8248 changes the translations windows beside these. A2763 owns the rest of `packages/menu`.

Put each merged commit in the watcher's done note. The logic map counts code as simplified from those commits.

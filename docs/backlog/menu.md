# Menus and the menu — detail

The open entries are listed in [the backlog](../backlog.md), under "Menus and the menu". This file holds
their full text.

## The media library still reads every matching image for search and name sorting, inside the venue write lock

**The media library still reads every matching image for search and name sorting, inside the venue
write lock — OPEN (found 2026-09-23, task F1's review wave).** The unsearched date sort counts,
orders and pages in SQL, reading only the page's metadata. Search still scores and pages in
JavaScript, and name sorting still uses `Intl.Collator` for accented names.
The route (`GET /management-api/images`) uses `withTransaction`, the venue's exclusive write lock, so these
remaining scans share the sale write queue.

**Measured limit, 2026-11-16:** a shared Mac running Node 26.13.0, with 2,000 synthetic
multilingual image metadata rows, ran the mounted image route while a real fiscal sale queued
behind its write turn. No image bytes were decoded and no deliberate wait was added. After one
warm-up, five samples per mode gave these times in milliseconds (median / maximum):

| Mode | Sale queue wait | Sale from enqueue to commit |
| --- | ---: | ---: |
| Sale alone | 0.03 / 0.05 | 3.36 / 4.22 |
| Broad relevance search | 6.89 / 9.96 | 10.24 / 13.02 |
| Name sort | 9.02 / 11.81 | 11.66 / 14.95 |

These are Mac measurements, not box timings. The watcher chose no route split for these measured
delays on 2026-11-16. Further optimisation waits for a measured sale delay that warrants it;
the full scans and translation-gap read remain.

## An included menu can show its sections directly (A322, #1372): left open

Left open:

- A home shortcut to a menu that is included in two lists of one menu opens the top-level copy,
  else the copy indexed last.

## Products table scrolling (W80, #1187)

_2026-11-09, A653: the shared dashboard cap replaces Products' opt-in fill chain. The phone-space
slice landed in #2667. With 40 products in Preparation, the final English screenshots at 375×667
and 390×844 show 3/5 whole Products data rows plus the root. Structure shows 1/4 initially and 3/6
after moving the page heading away; selection shows 1/4 plus the root after that move. Native touch
cases record the row and content-column offsets separately. The cap, held headings and isolation
contract are in [design-system.md](../developers/design-system.md)._

## Menu: no two categories with one parent, and no two Active products, share a name (W72 to W72h): left open

The guard W72d added (`scripts/id-columns-are-references.test.ts`) knows an id column only by its
name, so a reference named otherwise is still unseen.

On 2026-10-05 A261-3 also observed "ResizeObserver loop completed with undelivered
notifications" while running `src/widgets/folder-made-at.test.ts` and
`src/widgets/catalogue-browser.test.ts`. Its cause on that path has not been established.

_2026-11-14, A1308 mn1: that browser suite now lives at `src/widgets/product-browser.test.ts`._

A349's Preview, price-table and navigation suites also logged the message.
That comparison does not establish which observer causes it or its effect on the rendered screen.
A487a also saw it in `src/components/wt-tabs` runs. Which test logs it was not looked for.

## Product folders, menus that include menus, and prep station routing: partly built (design approved 2026-09-30)

The
[design](../superpowers/specs/2026-09-30-catalogue-menus-routing-design.md) is built in slices. Slices
1, 2, 3a, 3b ([#1024](https://github.com/clintongormley/waitron/pull/1024)), 3c-1, 3c-2 (PF6,
[#1046](https://github.com/clintongormley/waitron/pull/1046)) and 3c-3 (PF7,
[#1068](https://github.com/clintongormley/waitron/pull/1068)) have landed. **Owner decision
(2026-10-01):** deleting only empty folders
stays immediate, including any routing rules attached to them; a confirmation is shown when the
selected folders contain products or subfolders. **Reversed 2026-10-06 (owner, A279):** a folder
holding only routing rules gets the confirmation, saying how many rules go with it; a folder with
nothing at all is still deleted at once. Each dev venue needs `wa-wt reset demo
<worktree-name>` (Claude's own copy: `wa-wt reset own demo <worktree-name>`) after slices 1 and 2, and after slice 2 the owner's box needs a reset too: library
sections and their placements disappear and per-menu extras are retired. Reload tills running the
older build before using the new published document. Status and remaining work:

- **A future rebuild of `categories` can empty its routing rules.** `routing_cells_category_fk`
  uses `ON DELETE CASCADE`
  (`packages/db/src/schema/venue-service/routing.ts`); follow CLAUDE.md §3's rebuild rule and add
  a populated-upgrade check before another categories rebuild.
- **The Spanish menu preview's selected Preview tab showed clipped at 390 px** after programmatic
  selection, in a render on 2026-10-01; clicking it scrolled it into view. A base-build render was
  not run, so when it began is not established (geometry and screenshot:
  `~/waitron-campaign-e/receipts/finish-render-20261001/render-report.md`). Check restored selection
  visibility before changing the shared tab component.

## Sales classification and the menus plan — what they left open

Both plans are complete (the
[menus design](../superpowers/specs/2026-09-20-menus-categories-and-home-layouts-design.md) (§11 wins
over §10, which wins over §1–§9; "category" in §1–§7 means SECTION) and its plan; the
[classification design](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/specs/2026-09-25-sales-classification-and-category-reports-design.md)
and [plan](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/plans/2026-09-25-sales-classification.md)). Several entries are overtaken by
the 2026-09-30 folders design; what remains:

- **Classification.** `Product.categoryId` and `primaryCategoryId` always hold the same value. A
  line's classification is recorded when it is added (M7v), so `sale_classification.invalid`
  refuses adding a line; whether the till's message for that refusal on the add paths is right is
  not checked. The demo seed
  (`apps/server/scripts/demo-seed/seed-sales.ts`) and `apps/server/src/fiscal-readiness-runner.ts`
  file sales without the issuance pass, so seeded demo lines carry no product id, classification or
  gross, and the Sales screen's category report shows every seeded line under Not recorded.
- **The category sales report (#738).** `wt-button` disables only its inner `<button>`, so a
  scripted click on the host still reaches a click handler; the Sales screen's print handler checks
  for itself, other screens relying on `?disabled` alone have not been checked. The owner's
  decision (menus design §10.6) asks for the category analysis to be printable with the daily
  close, but no daily-close print exists.
- **Photo-holding tables are named by hand in several places in `packages/media`** (the triggers,
  `listImageUsages`, `countUsages`, the live-query dependencies, the `before` lists in
  `module.ts`, the `ImageUsage` unions), and only a comment keeps `countUsages` and
  `listImageUsages` in step; one list those derive from, checked against the triggers, would make
  the next such table one edit.
- **`sections_owner_menu_fk` has no delete rule**, so deleting a menu that owns a section will be
  refused until one is chosen; nothing deletes a menu today. Media's triggers name `sections`, so a
  later rebuild of that table meets the trap `docs/developers/conventions-data.md` records.
- **A product reached through a section offers no extras list** (noted at #659, and already so
  before it, checked at `002b79f69`).
- **The Menus screen (#664).** If someone exactly undoes a move while it is saving, the move's
  answer is shown over their change until the menu is next read.
- **Removing a product's last placement (#670, #680).** The owner decided 2026-09-26 that this
  clears the menu price and variant settings without a warning.
- **Publishing (#677).** The status and preview reads build every menu's frozen copy inside
  `withTransaction`, the venue's write lock. Measured about 21 ms median for 4 menus and 300
  dishes on a dev laptop. The figure for the box is unknown. At phone width the list keeps a
  fixed room for the row menu. The configuration import
  (`apps/server/src/configuration-transfer.ts`, inside provisioning's `beforeCommit`) deletes every
  `menus` row, so a provisioning or demo-seed path that publishes a menu BEFORE the import runs
  fails the import's commit on the append-only `menu_versions` → `menus` key.
  `apps/dashboard/src/widgets/variant-form.test.ts` failed once in a local dashboard coverage run.
  The failed case was not recorded. The Escape case's intermittent failure was fixed (A220f,
  #1075). Whether it was this one is unknown.

## Extras and Options — deliberate limits, and what is left open

[integration contract](../developers/modifiers.md).

- **A stored empty options default is still possible** through configuration transfer, which
  copies rows without re-parsing them (the spec's D8).
- **The two list forms still share about a hundred lines of per-form plumbing**
  (`#primaryLanguage`, `#mapFieldErrors`, `#edit`, `#emit`, `#cancel`, the `willUpdate` reseed
  guard, the Escape-while-busy handler and the footer). **Next action:** decide whether a shared
  base or a controller is the right vehicle before a third list form is written; the row editors
  genuinely differ and should NOT be merged.
- **`optionListDependants` and `listOptionLists`' usage count each select the carrying
  `product_modifiers` rows with their own condition on `option_list_id`.** Whoever writes a refusal
  that uses the same condition shares it then.
- **A list switched on with no pickable label is refused only by the parser.**
  `parseOptionListInput` is the only door today; a path that writes `option_labels.available`
  directly, or flips `option_lists.active` with a plain update, could leave a list nobody can answer.

## What #1151 left open (2026-10-03)

- **A very long number is cut off in the narrower box.** The request check accepts up to
  2147483647, which needs about 82px against the 66px between the buttons (measured by #1151's
  review); three digits need about 26px. Left alone because widening the box would undo the size
  the owner approved. OPEN, unqueued.

## Allergens and dietary preferences are edited in place (A213): what #1079 left open

Settled by [A668](../superpowers/specs/2026-10-14-a668-allergen-info-editor-and-till-design.md) (owner, 2026-10-14); kept so older links resolve.

## Smaller things #379 surfaced and did not take

From **The product editor and menu (#345, #379, #387) — what is left open.**
[Operator guide](../../apps/server/src/guide/en/products.md); [developer guide](../developers/products.md).

- **Smaller things #379 surfaced and did not take.** `modifier-limits.ts` holds a product rule as
  well as modifier rules.

## "May contain" survives in the data with no way to see or set it

Settled by [A668](../superpowers/specs/2026-10-14-a668-allergen-info-editor-and-till-design.md) (owner, 2026-10-14); kept so older links resolve.

## The product editor summarises the same values twice

Settled by [A668](../superpowers/specs/2026-10-14-a668-allergen-info-editor-and-till-design.md) (owner, 2026-10-14); kept so older links resolve.


## Translate all: shared collect-page test vectors

- The fake Cloud's paging
  (`apps/server/test/translation-cloud-fixture.ts`) follows Cloud's
  `packages/translation/src/collect-page.ts`, but nothing in either repository compares them; the
  shared translation vector (`apps/server/test/cloud-translation-vector.json`) covers submit
  signing only. Vectors Cloud generates from fixed items, outcomes and
  a byte budget, checked by both Cloud's `collectPage` and Waitron's fake, would catch drift in CI
  on both sides. One drift they would catch: the fake reads a signed body's job id with a stricter
  key-order check (`jobIdIn`) than Cloud, which sorts the keys (Cloud's
  `packages/translation/src/machine.ts`). A contract change for Cloud's side (plan
  `docs/superpowers/plans/2026-10-19-translate-all-collect-pages.md`, "2b and what can be
  automated").

## Translate all: open points from the review of A689's second PR

- **Translate all: open points from the review of A689's second PR.** (3) A variant whose
  product's staff name is over 500 characters is sent with no product as
  context, because that product is left out of the job (plan Decisions 9 and 10).

## Remaining actions on measured dishes

- **Partial adjustments and payments.** Carry the measured-line fact to the actions that let
  staff comp, cancel or pay part of a line. `TabLine` has no `countsWholePortions`, the flag a sent dish's
  Serve and Undo served counts read from `CurrentOrderRow`, and `adjustments-apply.ts` checks for weighed amounts without recognising whole-number ml.
- **Replacing a measured set-menu dish in a draft.** `DraftStore.addProduct` drops the line to
  replace, and the amount picker also needs that line before it can save the new choice in place.

## Category authoring serialises across the whole database, and nobody has measured what that costs

`withTransaction` admits one write transaction per venue file
(`packages/menu/src/categories.ts`, above `listCategories`). **Next action:** measure it
before anyone widens category authoring to more concurrent editors. Left open by product
categories (#340, [API and integration guide](../developers/product-categories.md)).

## The combined end-to-end journey has not been walked

**The combined end-to-end journey has not been walked**: creating a unit, a category and the
extras and options a product carries from inside a dirty product draft, through the actual routes
against a real database, and taking the result through the till. **Next action:** walk it once
at the real box with the owner present, alongside **The displays and the printers walked at
the real box** (_What to work on next_), after the owner is back on 2 November (owner,
2026-10-17).

## Bundle: Translate all followups

- **Translate all: open points from the review of A689's second PR.**
  [Detail](menu.md#translate-all-open-points-from-the-review-of-a689s-second-pr)

## Bundle: Extras list forms

The remaining storage, input-validation and shared-form limits.

- **Extras and Options — deliberate limits, and what is left open.**
  [integration contract](../developers/modifiers.md).
  [Detail](menu.md#extras-and-options--deliberate-limits-and-what-is-left-open)

## Bundle: Each unit literal

1 entry, size S.

- **`EACH_UNIT` keeps Spanish, Catalan, Galician and Basque words in general code (left open by
  A918 slice 4, #2141)**, a standing breach of the English-only rule. `packages/menu/src/units.ts:26-34` is never written into a venue, but the
  receipt reads its abbreviations to decide whether a line prints a unit
  (`quantityText` in `packages/orders-sales/src/receipt-figures.ts`), so moving its words can change printed text: its
  own pull request waits for the owner.

## A1517. Allergen points to revisit before go-live

The customer menu's allergen work is in its
[design](../superpowers/specs/2026-11-24-customer-menu-design.md).

The [11 November proposal](../superpowers/specs/2026-11-11-a1517-allergen-proposal.md) records the
original checks and their limits. The owner accepted its recommendations at 22:01; the
[recorded decisions](../superpowers/specs/2026-11-11-a1517-allergen-proposal.md#owner-decisions-2026-11-11)
retain the earlier scope and the six follow-ups.

## Decisions and deliberate limits

- **Menu sorting on phones** (watcher, 2026-11-23). The Status heading sorts by status where
  it is visible. The phone layout sorts by Name when Status disappears.
  [Menus screen](../../apps/dashboard/src/screens/menus-screen.ts) applies the fallback in `updated`.

### Filters keeps a fixed breakpoint

For W83 (#1193), the watcher kept the 768 px table-width breakpoint on 21 November 2026.
The side panel and its gap use the shared sizing tokens, while the breakpoint stays fixed.
The [Chromium case](../../packages/ui/src/components/wt-data-table.test.ts#L8260) checks that
Filters opens full screen at 767 px and that the rows beside it retain their wide layout at
768 px. The row assertion catches a sizing change that makes the rows switch to their narrow
layout at 768 px. Smaller changes can still leave enough room for the wide layout.

- **Sales by category is its own report** (owner, 2026-09-25,
  [menus design](../superpowers/specs/2026-09-20-menus-categories-and-home-layouts-design.md)
  §10.6). In Sales, choose a receipt printer to print the category report or a finished drawer
  close. On 22 November 2026, A1325 retired the saved day report and its chain.

- **"Patch live menu" is an emergency tool and stays plain** (owner, 2026-10-27, A1151). It
  corrects only the live version of one menu and puts the patch live at once: no scheduling, no
  correcting a version still waiting for its date (that is fixed the normal way: change the
  products, cancel it and queue it again), and nothing flows back into the products, queued
  versions or other menus. Open orders keep their price and VAT. Unit is not patchable, and
  allergens and diet labels are always read from the live product. Replaced 2026-11-25: they are
  published with the menu
  ([ALLERGENS-PUBLISHED](../superpowers/plans/2026-11-25-allergens-published.md)). Owner,
  2026-11-25, "Ask, menu by menu": an allergen or diet correction may also change scheduled
  versions, which Patch live menu does; the rest of A1151 stands. After a save: that plan's PR 4.

- **WT-TABLE-NARROW, 2026-11-17:** Products' root count uses BODY as its positioning ancestor,
  but long-name probes at 390/600/700 px in English and Spanish kept the page within its viewport.
  At 390 px its right-edge x coordinate was 195 px in English and 250 px in Spanish. The watcher
  cleared leaving its positioning alone. The real dashboard's Filters transition was measured
  at 1099 px (full screen) and 1100 px (side panel), both languages; a 1024 px window's collapsed
  sidebar also left room for the side panel. See [Filters keeps a fixed breakpoint](#filters-keeps-a-fixed-breakpoint)
  for the sizing decision.

- **Folded customer names** (owner, 2026-10-04, W77/#1197): show every language's name, with inherited ones in italic. The Product editor's Descriptors section has a Name row saying “None specified” for a blank language by A211's decision; left as it is (asked of the owner, 2026-10-04). 2026-11-23 (owner): superseded for the product editor, whose closed line now shows only what is set (`docs/superpowers/specs/2026-11-23-product-editor-quieter-design.md`, decision 5).


- **Structure branch changes (watcher, 2026-11-16).** Keep the current-path redraw check: no production code needs a new expansion event, and the controller remains for fitting, focus and paint.

- Two active products of one parent may not share a staff name, checked in code by folding each
  name (`foldName`); no unique index holds it, because the fold is Unicode-aware and this engine's
  `lower()` folds ASCII only (`packages/menu/src/product-names.ts`).


- **Prep stations at phone width (watcher, 2026-11-13 23:51).** Use the existing whole-table wrapping; no per-column heading API. Remaining Spanish horizontal scrolling is accepted. The 390 px read-outs cases in `station-table.test.ts` check that headings wrap, names and read-outs stay within their cells, and Actions stays reachable; they do not pin a width or promise no scrolling for arbitrary names.

- **Published declarations (owner, 2026-11-24,
  [section 8](../superpowers/specs/2026-11-24-customer-menu-design.md#8-allergens-and-diets-are-published)).**
  Tills, kitchen screens, tickets and the allergy check read allergens and diet labels from the
  published menu. Sent till/history declarations follow A1517 decision 6 below. Until 2026-11-25
  they came from the live product (A1150, owner 2026-10-27;
  [design](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/specs/2026-11-15-a1150-live-product-declarations-design.md)).

- **Sent declarations (A1517 decision 6, owner 2026-11-11, “As recommended”).** Sent till dishes and
  Orders history detail use declarations captured at the first send, including each extra's own
  declaration. Held dishes stay live until released. Kitchen screens, paper and guest-clash checks
  retain their live source. This is the sent-order/history exception to A1150; see the
  [recorded owner decision](../superpowers/specs/2026-11-11-a1517-allergen-proposal.md#owner-decisions-2026-11-11).
  2026-11-25: for held dishes and the kitchen, "live" is now the published menu (Published
  declarations, above).

- **Sold-out choices (A1516 and A1622).** The owner moved availability changes to the dashboard on
  2026-11-27. Restoration is manual. A running-down quantity ("only 5 left") stays parked.
  A save naming the effective fallback retains the stored preference, so making that fallback the
  new preference requires separate saves.

- **Allergen choices (A1517, owner 2026-11-11, “As recommended”).** Hide unchecked dishes while
  excluding allergens, then extend filtering to extras/options; print live declarations on every
  kitchen ticket; bring forward the basic guest-menu design, now superseded by the
  [customer menu design](../superpowers/specs/2026-11-24-customer-menu-design.md); label extras before selection; keep
  sent-order/history declarations as sent while kitchen and guest-clash checks stay current.
  Option-list labels carry no allergen declarations and remain unfiltered; new-dish filtering covers
  sizes and extra products, while saved dishes keep their choices. 2026-11-25: "live" and "current"
  declarations are now the published menu's (Published declarations, above).
  [Decision record](../superpowers/specs/2026-11-11-a1517-allergen-proposal.md#owner-decisions-2026-11-11).

- **Menu copies (A1172, owner 2026-10-28).** Copy… asks for an empty, required new name before
  saving the copy, matching floor plan sets. Cancel saves nothing. The browser and server refuse
  a name another menu holds; the source keeps its working state. Create and Rename apply the same
  rule. Case, surrounding whitespace and Unicode composition do not distinguish names; accents
  and interior spacing do. Existing duplicates remain until renamed, and do not block presentation
  edits (owner, 2026-10-28).

- Changing the menu that opens first keeps the previous default sellable as a member.
  Which menus you sell and which opens first are independent choices. The default-change
  case in `packages/menu/src/operations.test.ts` checks both menus and their default flags.

- **Sold-out tiles (A292, #1310, 2026-10-06).** A sold-out painted tile's stripe is
  `--wt-space-1` (4px) with a one-pixel `--wt-color-text` line beside it, so in both themes every
  palette colour's stripe either reaches 3:1 against the tile or is edged by a line that does; the
  dark theme's sold-out tile sits at the page's own level (`--wt-color-surface-sunken`); and the
  labels are centred (products.md, _Colour_). The owner kept the 4 px stripe on 2026-11-23, and
  on 2026-11-24 approved the colour-only tiles (#4259) in both themes; no sold-out tile was shown, and
  the dark theme's contrast was kept by the watcher, not asked.

- **Translate all's joint fault proof is recorded on pinned candidates (D85, 2026-10-20).**
  Cloud [PR #247](https://github.com/waitron-io/waitron-cloud/pull/247), commit
  `99b041744c0c7ea787a42053cc4c847c8e766771`, recorded five passing cases against Waitron
  `a3be14ba4e59bc8104087624171ddabec4978de2`: a lost page reply, restart between pages
  through SIGTERM and SIGKILL separately, a lost release reply and expiry between pages.
  The [pinned Cloud proof script](https://github.com/waitron-io/waitron-cloud/blob/99b041744c0c7ea787a42053cc4c847c8e766771/scripts/test-waitron-translation.mjs)
  drives those cases. This closes the requested
  joint proof for those pins, not qualification of later versions or a deployment.
  Cloud must support `servicesVersion` 2 before a box requesting it connects; see
  [Cloud connection](../developers/cloud-connection.md).

- **Translate all's initial allowance (owner, 2026-10-14).** It is free for connected venues
  for now, with the proposed $5 per venue per month cap and submit allowance of four jobs
  in flight, one per address. Paid subscriber service remains future work.

- **Translate all is always shown (owner, 2026-10-14).** A box not connected to Waitron Cloud
  still shows it, as an advertisement: it explains the service and links to connecting.

- **Products list columns (A655, owner 2026-10-14, 2026-10-16 and 2026-10-20).** Availability stays
  as it is, and the table may stay wider than its box at desktop width. Made at is deleted with its
  filter: where dishes are made is shown on Prep stations → Routes, the red asterisk after a
  category's name stays, and a routing read that fails shows one line above the list. Allergens and
  Dietary info start hidden. The ordering column is headed Standalone (Spanish «Por separado»), and
  the editor field and the filter are "Standalone ordering by" (Spanish «Pedir por separado»). A
  Course column and a Course filter join the list, and "Default course" is "Course". (2026-11-15: a
  read refused because the person may not see routing shows no line.)
  (2026-11-24: the approved [Products list design](../superpowers/specs/2026-11-24-products-list-redesign-design.md) supersedes the initial column choices and replaces Availability with an Available switch.)

- **Optional customer text and unit staff identity (A682, owner, 2026-10-17).** Every customer
  translation is optional, including the default. Units have a required staff name and abbreviation;
  neither is copied into translation maps. Report every missing enabled-language value. Default
  changes do not require complete text. Review all languages, Translate all and Use fix in the
  same editor. [Design and decisions](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-17-a682-translations-design.md),
  [implementation plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-17-a682-translations.md). Existing populated
  venue folders require reset/reseed for the required unit staff columns; the owner approved
  declaring this reset, not executing one or squashing migrations under A760.

### A651 — drop photos to upload them, and tidy the image library and its picker

2026-11-28: partly superseded by A1655 (one Upload photos button; the one-photo window and the
header's Choose photos go). [Design](../superpowers/specs/2026-11-28-image-library-design.md)

Historical design observations and owner decisions, 2026-10-14. The field and tile contract is
now in [the design system](../developers/design-system.md#primitives).

Owner, 2026-10-14, from screenshots of the library, the picker and the upload window. The library is
`packages/media/src/dashboard/image-library.ts`; the picker
(`packages/media/src/dashboard/image-picker.ts`) places that same component inside the window
`apps/dashboard/src/widgets/image-upload.ts` opens, with its `picker` flag set.

1. **Drop several photos on the library page** (boards 2, 3). The whole page accepts the drop and
   says "Drop 3 photos to upload them" while photos are dragged over it. Each photo uploads straight
   away, with no window, its default-language name taken from its file name (`patatas-bravas.jpg`
   becomes "Patatas bravas": extension dropped, dashes and underscores to spaces, first letter
   capital). While they upload, a bar reads "2 of 3 photos uploaded." and each new photo shows a
   New badge; no message says the names came from the file names (owner). The person renames one
   later with Edit. A photo the server reports as already in the library (`created: false`) is
   reused, as one uploaded through the window is today (`image.duplicate_reused`). The page also says "Drop photos anywhere on this
   page to upload them, or choose files", and choose files takes several files too.
2. **The upload window's Photo field becomes a drop area** (board 6): "Drop a photo here, or choose
   a file · JPEG, PNG or WebP, up to 20 MB". Once a photo is chosen it shows the photo, its file
   name and size, and "Choose another". This is a shared field primitive in `packages/ui`, under
   the rule that a screen does not draw its own form field (CLAUDE.md §3), with the tests a new
   `wt-*` primitive needs. Dropping one photo here fills the field and does not upload until Save.
   Its default-language name is filled in from the file name, as on a drop on the page (owner,
   2026-10-14), and can be changed before Save.
3. **The Photo field's required mark is red**, as the Name field's already is (today it is black).
4. **Library page** (board 1): the Upload photo button reads "Upload photos" and is drawn blue
   (`variant="primary"`; today it is drawn like every other button). The "Preview" label over each photo goes; clicking the photo still
   opens it. Edit and Delete leave the tile for a ⋮ menu beside the photo's name.
5. **Picker** (board 4): only the window's "Choose image" title shows; the library's own "Image
   library" heading goes. Each photo keeps the same ⋮ menu (Edit, Delete) and a full-width
   Use image drawn white (owner: not blue, so a page of photos is not a page of blue buttons). The
   big Edit and Delete buttons and the Preview label go. Upload photos stays (owner), so a photo
   can be added and used without leaving the product.
6. **The picker's full-size photo** (board 5) gains Use image, drawn blue, beside Back. Today it
   opens with no way to choose the photo from it.


### A652 — frame a photo for its thumbnails

2026-11-28: the framing previews become In the menu list and On the dish's page, which the
customer menu then follows, under A1655. [Design](../superpowers/specs/2026-11-28-image-library-design.md)

Owner, 2026-10-14: Edit photo opens Adjust framing as a separate window. Drag and Zoom share
one focal point and zoom for the square Lists preview and the 4:3 Till buttons preview. Reset
returns to the centre at 100%; Done returns to the unsaved photo draft. Only the outer Save
persists names, accepted framing and a replacement file. Replacing resets framing while retaining
names, photo identity and every use. The full-photo viewer shows the complete current source.

Implementation, 2026-10-17: original hash filenames remain stable references and still serve
immutable original bytes. Replacement blobs and sparse framing/revision overrides travel in the
venue database and configuration transfer. Published/queued menu documents and their hashes do
not change; their presentation resolves the current photo. Already returned receipt presentations
and queued print payloads retain their earlier picture. A photo save refreshes all currently
matching department receipt rasters in the same transaction, including retained departments.

At implementation the grid used square renditions bounded to 480 pixels and till tiles used
480×360, without enlarging tiny inputs. These are bounded in-memory cached responses generated from
durable source bytes. On 2026-11-24 the owner
[removed photos from till tiles](../superpowers/specs/2026-11-24-device-home-page-design.md#tiles-on-the-till-and-in-the-dashboard).
Adjust framing now shows only the square Lists preview.
Recipe URLs include source, framing and algorithm version. A removed recipe version returns 404;
raw content-hash URLs keep their byte identity. The [implementation plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-17-a652-photo-framing.md)
records the limits, collision policy, measured large-input byte reduction and tiny-seed counterexample.
The old “about 4 MB per page” estimate was not a measurement. Current upload dedup preserves the
matched photo's names/framing; an occupied retired-original alias is refused when no current source
matches, rather than silently returning a different picture.

The visible-page resolver remembers up to 256 recent presentations across remounts and refreshes them in the background. Newly arriving thumbnails do not cancel a lookup already serving mounted rows. Public rendition requests have their own bounded queue; photo saves prepare the display crop outside that queue and outside the write transaction.

### A647 — tidy the product editor

Owner, 2026-10-14, decided over a run of screenshots and mock-ups. Boards: 1 the thumbnail, 2 the sections,
3 the Variants section and the unit link, 4 the whole editor as it opens (the target), 5 the
Selling options (A chosen; B, two loose lines under the name, rejected). Where a board and this
text differ, this text wins. The editor is `apps/dashboard/src/widgets/product-editor.ts`.

1. **The thumbnail is the one control for image and colour.** The Colour heading, the
   "Use category colour" chip, the swatches and Custom leave the form. The square beside the name
   shows the image, or the colour when there is no image, carries a small pencil badge, and opens
   one panel holding Choose image, then Use category colour, the swatches and Custom. A colour
   picked there shows in the square at once, before saving (today the square shows the saved value
   only). Keyboard focus returns to the square when the panel closes.
2. **Every section has one style.** Title in bold, its arrow beside it as now, a light line under
   the title running the full width; a closed section's summary sits close under the line at normal
   line spacing (today Descriptors' two summary lines touch). The gap between sections is the same
   everywhere: today the gap after Kitchen is larger than the others and Pricing's label sits
   directly under Nutritional info with no gap.
3. **Pricing, Variants and Modifiers become sections like the others** (today PRICING and
   MODIFIERS are grey all-capitals labels that never close, and Pricing becomes a section only once
   a variant exists). Variants is its own section after Pricing. With no variants, the open Variants
   section shows only Add variant under its title; closed, its summary reads "None". Pricing's
   closed summary keeps today's "Base price: €11.00 each · VAT: Reduced (10%)" form.
4. **A Selling section, placed first,** holds the Available switch and, below it, "Ordered on its
   own by" with a three-way toggle: Anyone / Staff only / Nobody (today "Public / Staff only / Not
   sold separately", `product.ordering_*` in `apps/dashboard/src/i18n/strings.ts`), with the
   chosen choice's existing explanation underneath (`product.ordering_*_hint`). Closed, its summary
   reads "Available · Ordered on its own by: Anyone", with "Unavailable" in the warning colour
   (`--wt-color-warning`) when the switch is off. The new names apply wherever the old ones are
   shown, including the products list's ordering filter and its tests; the Spanish strings change
   with them and need the owner's wording. On a variant's page, which has no ordering choice, the
   section holds only the switch.
5. **Which sections start open:** Kitchen and Pricing; Modifiers when the product has any; for a
   product with variants, Variants open and Pricing closed. Selling, Descriptors and Nutritional
   info start closed.
6. **The variants table's unit choice becomes a link** in the Price column title,
   "Price · Each ▾", in place of the bordered button; it opens the same unit dialog. The base
   price field's own unit button stays as it is.

7. **Added 2026-10-15 (owner): the Pricing unit dialog's units read in the dashboard's language,
   sorted.** Today they read in the venue's first content language (`locales[0]`,
   `apps/dashboard/src/widgets/product-editor.ts`), which is Catalan for a Catalan venue even with
   the dashboard in English, while "Each" comes from the dashboard's own strings
   (`editor.unit_each`); and after Each they come in ID order
   (`packages/menu/src/units.ts`). Show each unit's name in the dashboard's language (falling
   back as other content does when a unit has none), Each first, the rest alphabetical. Read, not
   run, 2026-10-15.

**The three-way toggle is a new shared primitive** (`packages/ui`; nothing like it exists — only
`wt-switch` and `wt-combobox`), so it needs the two tests a new `wt-*` primitive needs (CLAUDE.md
§3): a token-painting test and an axe test for each state in both themes. It is a single-choice
group: one button per choice, the chosen one filled `primary`.

Related open entries on the same screen: [the editor summarises the same values
twice](#the-product-editor-summarises-the-same-values-twice) (Nutritional info's summary), and
the Descriptors fold at 390px in `docs/backlog.md`. Every change here is to an editor that saves,
so its draft scope and `*.unsaved.test.ts` must keep passing with sections closed.


2026-10-15: implemented by the [A647 plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-15-a647-product-editor.md).
The numbered decision above records the approved design and describes the earlier editor where
it says “today”. The owner supplied Spanish wording the same day: Venta; Pedir por separado;
Cualquiera / Solo el personal / Nadie.

2026-11-23 (owner): points 2, 3 and 5, point 4's Selling section, and point 6's last sentence (the
base price field's unit button), superseded by
`docs/superpowers/specs/2026-11-23-product-editor-quieter-design.md`; point 1, point 4's three-way
ordering toggle with its choice names and hints (now Details' Ordering group), point 6's
variants-table link and point 7 still stand. That spec's decision 11 (three cards
on a grey dialog, with the price, Variants and Modifiers always open) also supersedes A219's
Pricing fold (2026-10-02, #1065).

**Table toolbars and closure (A462, owner 2026-10-10).** Customise follows search and stays last
at every width. Header and row checkboxes share their leading alignment. Products and Structure
start with their root open, have no Expand all button, and open only the chosen branch's own level.
Closing a branch closes its descendants, including hidden paths. Preview keeps Expand all.
Structure uses one Select mode for checkboxes and drag handles. Search openings and their parents
survive clearing unless deliberately closed; after clearing, a closed current Structure path
returns editing to its nearest open parent. Products remembers deliberate closures across reloads.
(2026-11-25: the [Products list design](../superpowers/specs/2026-11-24-products-list-redesign-design.md) supersedes this for filtering in Products: categories open temporarily to show matches. Category toggles while filtering apply to that view.)
[Implementation plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-10-a462-table-toolbars.md).

**Product search (A461, owner 2026-10-10).** Products and Menu Structure show flat own matches
with inline paths. Each new query starts branches collapsed. Opening one shows its contents
and keeps matching descendants as flat results too; openings and their parents persist after
clearing. Products shows its one category placement; Menu Structure shows every member path.
Repeated views of one list/member share one tick, while distinct memberships remain separate.
Table-sort ties remain the A454 rule, confirmed by the owner. Search and filters retain eligible
ticks; Select all changes visible ticks only. Dragging carries visible ticks on both dashboards
and keeps hidden ticks; Move/Remove take the full selection. Removed or no-longer-owned rows
are trimmed. The till mixes products and displayed sections by closeness with traversal-order
ties, disables diet-empty sections, and opens a section without changing the basket.
[Implementation plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-10-a461-product-search.md).

- **Courses and stations use permanent Delete (A435 step 5, owner, 2026-10-10).**
  Neither kind offers Disable, Enable or a Status filter/column. You may reuse a deleted name
  with a new id. Deleting a course clears product defaults, including deleted products;
  recorded draft and order choices keep the original course. Courses and stations left as
  history are excluded from configuration exports. Products and variants now follow the same export
  rule when deleted (owner, 2026-11-24).

**Products: the tree's Name column lines up, and the Main category column goes — DONE (W84, #1199, owner
2026-10-04).** Seven existing test assertions that pinned the column changed, for the owner to
review (listed in the PR). A product whose category the dashboard's category list does not hold
lists under All products with no "missing" marker; the database refuses a stored product naming a
category that does not exist (`packages/db/src/schema/menus.ts:51`, a foreign key; not tried),
so this is expected only while the dashboard's category list is behind.

**Products: the Move dialog's destination categories (W82, #1210).** Two sibling categories with the same name are left as they are (owner: "leave it"): they still show as two identical entries, in the tree and in a search.

**Products: a category's Made at (W86, #1203).** The "some items made elsewhere" note does not look at whether the categories involved hold any products, so it can claim items that do not exist yet; the owner chose to keep these words (2026-10-05). (2026-10-20, A655: the Made at column and this note were deleted.)

**Products: the Availability column replaces Status (A463, owner, 2026-10-10).** The 24 November
permanent Delete design retired A463's Show archived switch and View action. Availability is blank for an
available product or variant and reads Unavailable when sold out. The owner chose this column
over badges beside the name. The Allergens filter
offers the column's three states (Pending / None / Declared) rather than one "nutritional info" filter,
so a product never checked stays apart from one checked and allergen-free. A668-3 (2026-10-16) renames the displayed Pending label to Not reviewed and applies each variant's effective state to its cell and filter; inherited badges are italic. Dietary info's "Has" means a
Vegan, Vegetarian, Halal or Kosher override (owner); the list also counts a
ticked dietary declaration. Made at offers only the stations the column names for some product, not
every kitchen station, and matches the station the column shows, including a switched-off station a
product has no replacement for; the backlog entry marked that matching "assumed, not asked".
**2026-10-10 update:** A435 step 5 removes deleted stations from current routing settings and
choices. The switched-off-station example above records A463's earlier decision; Task 9's
integrated Made at check follows the surviving rule after deletion. (2026-10-20, A655: the Made at
column and filter were deleted.)
(2026-11-24: the approved [Products list design](../superpowers/specs/2026-11-24-products-list-redesign-design.md) supersedes the Availability column and the italic style for inherited allergens.)

- **Task 13 (#903, standalone ordering).** A product's `ordering` is Public, Staff only or Not
  sold separately. Till staff can order a Public or Staff only dish. The Customer menu preview
  lists Public dishes.

From "Extras and Options — deliberate limits, and what is left open"
([integration contract](../developers/modifiers.md)):

- **An options list is always required.** It asks for exactly one pick, with the default
  preselected; an unanswered ACTIVE list refuses the order with `options.label_required`. An
  optional options list is a possible future change, not built.
- **A variant offers its parent's lists and cannot override them**; a per-variant attachment row
  is a possible later addition.
- **A menu offer carries all its product's extras and options lists; there is no per-menu extras
  editing (owner, 2026-10-01; #993).** The per-menu tables were dropped, and
  `packages/db/src/schema/menu/migrations.test.ts`'s "has no per-menu extras tables" checks they
  stay gone.
- **Extras only on a dish sold by the unit (owner, 2026-10-15; A663 Part 2d).** A dish whose unit
  has a scale or allows decimal places takes no extras, so 1 l of sangría cannot carry one; to sell
  it with extras, sell it in a unit with no scale, no decimals and the measure switch off (a jug).
  Owner, 2026-10-19 (A821): a unit can be marked a measure ("Mide una cantidad (ml, g…) — sin
  extras"), and a dish in a measure takes no extras either. On a newly set-up venue the seeded ml,
  l, g, kg and mg start with it on; a new unit starts with it off. The switch is frozen into the
  published menu with the dish's unit, so a change reaches the till and the server at the next
  publish.

From A344 (#1375, the original clash filter):

- The 2e menu editor uses the Structure price filter. A clash link sets Clashes for its destination
  and the previous price choice returns on leaving. A filter you choose yourself is remembered
  across menus. A live re-read keeps the current choice.

From A294 (#1300, the Products and Structure trees show drag grips only in a mode):

- The Structure tree's section rows were deliberately not top-aligned: section names do not wrap
  there, and `apps/dashboard/src/widgets/menu-structure-table.test.ts` deliberately centres the
  included-menu name and note.

From the product editor tidy-up (A209 to A219, owner 2026-10-02):

- A209 (#1090) — No migration clears the categories variants already store, and none will be written (owner
  decision, 2026-10-03: no data-migration code before go-live, CLAUDE.md §3, and the dev venue is
  reset before then). The effective category (`effectiveProductColumns.categoryId`) and the
  editor's read ignore a stored one, and the next save of the variant's own page, or that
  category's deletion, clears it.
- A216 (#1057) — **Decided (owner, 2026-10-02):** "Each" with no unit, "per <unit>" with one.
- A217 (#1065) — The wording is "inactive", to match the rest of the dashboard (owner).
- A219 (#1065) — **Decided (owner, 2026-10-02):** the price comes before VAT, everywhere.
  2026-11-23 (owner): superseded for the product editor by
  `docs/superpowers/specs/2026-11-23-product-editor-quieter-design.md`.

From A332 (#1430, "All products" holds a venue default colour):

- (3) the All products swatch sits one tree level left of the categories' swatches, by the table's
  indent rule. Owner ruling 2026-10-08 (A415): keep each square at its own row's indent, never one
  column, and every level has one.

From A204's W99 (#1358, queued menu publication), left open after W99:

- **Left as it is (owner 2026-10-07): a narrow window, and menus are not fiscal records.** A due
  version is served as live before anything records it (publication plan Decision 5), so if
  the box's clock is stepped backwards past its time before the activation duty records it, reads
  serve the previous version again until the clock catches up. A Codex review reproduced it against
  the real migrations. Closing it means reads recording what they serve, or a never-decreasing
  clock in the process.

From A222 (#1101, a variant always has its product's unit):

- No migration clears the unit rows variants already store: the owner chose this on 2026-10-03,
  as for A209's categories (no data-migration code before go-live, CLAUDE.md §3). The product, menu and unit
  reads ignore such a row, and the next save of the variant's own page, or its unit's deletion,
  removes it.

From variants as products (#511–#556):

- **A menu offer created with no price field at all is refused** (`management.request_invalid`);
  only an explicit `null` means "blank, charge the product's own price" — **decided 2026-09-23 by
  the owner:** _"we don't want to confuse 0.00 with `""`"_.

From units and the old `pricing_unit` (#342, #375, #382):

- **Only kilograms, grams and milligrams can ever come from a scale** — a fixed list enforced by a
  database check, separate from the editable name. A unit you invent, and the volume units, are
  typed, never weighed. Intended, not an oversight.

From A335 (#1457, the menu editor's heading):

- **When the venue needs a reset, the menu editor shows the "reset the venue" sentence inside the
  brackets beside the menu's name**, where the live version normally sits, in muted text. A review
  suggested a line of its own; kept in the brackets by decision. (A335, #1457.) The 2026-11-24
  menu editor redesign moved those words into the new heading without brackets.

From the owner's answers to A774's keep/drop list (owner, 2026-10-17):

- **Spanish stays enabled everywhere** (owner, 2026-10-17, Spanish A closure): in a Spanish
  venue, keep Spanish enabled whatever the province, including an unknown province. Entered
  customer text remains optional and missing text is reported. Whether receipts outside Catalonia
  stay free to choose was not answered and stays open.
- **Clearing the Extras editor's Minimum choices box saves 0, and that is right** (owner,
  2026-10-17): an empty box means no minimum, so a cleared minimum is not refused.
- **A product literally named `Gin (Double)` and `Gin`'s `Double` variant may show the same label**
  (owner, 2026-10-17): no naming rule is added; distinct saved names are the answer. (A357, #1381.)
- **The Pricing fold does not name an empty base price or VAT** (owner, 2026-10-17): a new product
  already starts with the venue's default VAT, and a variant's empty VAT shows its parent's as its
  hint.
- **Accepted as built: Save turns active only for a refusal an option's window holds when it opens**
  (owner, 2026-10-17). One handed to it while it is already open leaves Save as it was, and it
  stays active for the whole time that window is open, even once the refused field is edited back.
  (A410, #1434.)

- **Past sales of a variant that had a category of its own now show under its product's
  category** — left open by A209 (#1090): in the category sales report's "Current categories"
  mode (`current`, `packages/reporting/src/category-sales.ts`), which classifies each line by the
  menu as it is today; "Categories at time of sale" still reads what each line recorded.

### A1515. Set menus

_2026-11-24: Menus, set menus, products and variants use permanent Delete. [Owner’s design](../superpowers/specs/2026-11-24-delete-menus-and-products-design.md)._

_Customer menu work continues under its [own design](../superpowers/specs/2026-11-24-customer-menu-design.md). Print and uploaded fonts have their own deliveries._

_2026-11-24: The owner reworked set menus in [set menus worked out by the bill](../superpowers/specs/2026-11-24-set-menus-automatic-grouping-design.md). The waiter only adds dishes. The bill groups them at the cheapest price it finds on every change, and each dish keeps its own course. Paying for items moves them to a bill of their own. The remaining work connects the shared calculation to the server and till, updates the dashboard and checks the whole flow._

_2026-11-25: Piece 3, the server ([plan](../superpowers/plans/2026-11-24-a1515-3-set-menus-server.md)). Each dish's bill line stores its à la carte price, also when it is tapped in a set-menu folder, and ordering a dish records on the bill every set menu on sale that lists it; a moved dish brings those records, so that set menu stays usable after its period. Whenever a bill's dishes change (a send, an edit, a cancel, a move, a merge, a table split or Pay for items), the server works out and saves its cheapest set menus, leaving a comped or discounted set menu, a bill discounted as a whole, and anything cancelled with its charge kept as it was. When the search stops before proving the cheapest, the till says so in the set-menu summary and under the Counter's total. A set menu moved to a bill that records another version of it brings its own, and the bill keeps both (owner, 2026-11-24). The waiter only adds dishes: set-menu counts, the "No place for this dish" question, and removing a set menu or moving dishes between set menus by hand are gone. A takeaway bill is grouped like any other, and the Counter offers its set-menu folders (VAT-RATES piece B1 landed first, watcher 2026-11-24). The server prices the items chosen in Pay for items as their own bill groups them, and takes a set-menu dish chosen without its set menu unless a comp or discount other than its set menu's own took something off it while it stayed in its set menu, its cancel kept its charge, or its service was stopped; the till does not yet offer every such dish. PR 2 (2a, 2b and 2c) is done. PR 3a is done: a dish comped or discounted on its own leaves its set menu and is charged à la carte less what was taken off (the comp records its à la carte price, owner, 2026-11-25), the rest is worked out again, the dish moves and is paid for alone with its comp or discount, and the till's comp window says what the bill goes to; an extra given away leaves its dish in its set menu. What is left is in the 26 November note below._

_2026-11-27: The owner replaced rule C (the note below): a discount is held on the bill, on the whole bill, a dish, an extra or a set menu, as a percentage or an amount, can be removed until the invoice is made, and is applied to the lines only then; a discount that no longer holds is put to the waiter just before the invoice ([design](../superpowers/specs/2026-11-27-discounts-as-bill-lines-design.md), approved by the owner on 27 November; [build plan A1621](../superpowers/plans/2026-11-27-a1621-discounts-as-bill-lines.md)). PRs 1, 2a and 2b are done: the arithmetic; a table holding discounts on an open bill with the server's read of it; and writing them into the bill's lines at every invoice, with what the bill owes taking them off and a payment refused before money moves when one no longer holds. PR 3 is done: every total the server works out for an open bill's lists takes its held discounts off, and the party bills, the held order the till reopens and the dashboard's order detail list each one. PR 4a is done: moving dishes (Pay for items' move included), a table split, a merge and a declined card's put-back carry a bill's held discounts (a new bill made from one bill's dishes copies a percentage and splits an amount; an existing bill, or a new one from several bills, takes the moved dishes' share as amounts on them; a set menu's own discount goes with its dishes when all of them move, onto the set menu they form there, else with no row). PR 4b is done: Pay for items' preview shows what the chosen dishes come to after the discounts their own bill would hold, as the payment charges it, and refuses where the payment would refuse a discount that no longer holds, money paid ahead that what stays would not cover, or money paid ahead whose invoice is still being corrected, or a card payment or card refund still in progress on the bill, checking them as a card reader's payment does when the card goes on a reader (2026-11-29, A1621-F: the preview no longer works this out a second way; it runs the payment's own move and undoes it). PR 5 is done: a held-order or counter save that changes a dish's variant keeps its held percentage, Free or share of a whole-bill discount on the new line and asks keep, edit or remove for the whole of its own amount off when the save changes its price (a variant at another price, or its extras; a single-dish edit asks too), an extra whose count changes keeps its held discount, and units added to a dish holding a discount go on a line of their own. PR 6a is done: the till's table screen, its Pay panel, the comp window and a counter order brought back unedited show and charge the box's total instead of adding its lines up. PR 6b is done: the till draws a bill's held discounts (each whole-bill or set-menu one at the bill's foot with a one-tap Remove, a dish's under that dish) and, when the box refuses Pay, Print the bill, unpaid departure, the deferred close, Move dishes, a cancel, a comp, a sent dish's change, Send or a save because a discount no longer applies, opens a "Check the discount" sheet offering Remove it or Give a different discount (in 7a also a table split, a draft's discard, moving a whole bill and Keep as tip); the part-paid cancel offers to remove the discount. PR 7a is done: a discount on the whole bill given in the comp window is held on the bill, shown at its foot and written into the lines only at the invoice, so a percentage also takes its share off dishes added later and an amount stays whole when a dish is cancelled, and a bill discounted as a whole keeps working out its set menus; Remove takes it off with one tap until the bill is paid or printed, asking for an approver's PIN when that, or giving a different discount in its place, would take another discount past its reason's limit or the bill's; and a Counter order placed before payment is reopened at its payment to write the discount in, so its discount stays removable until the guest pays. PR 6c is done: the till draws a dish's or an extra's own held discount under it by its value, below Served on a sent dish, and a set menu's under its set menu in the Bill view; the Discount window says what a set menu's new discount replaces; and when a save or a counter payment changes the price of a dish holding an amount off, the till asks Keep, Change amount or Remove and sends the answer. PR 7b is done: a set menu's comp or discount given in the comp window is held under the set menu and written into the lines only at the invoice, without locking the set menu; a second one replaces the first; if the set menu breaks up its discount stays on the bill taking nothing, is not moved onto another diner's dishes, and Pay or Print asks to remove it or give a different one; moving or paying for the whole set menu takes it along. PR 7c is done: a dish's percentage or amount off given in the comp window is held under the dish and written into the lines only at the invoice; a percentage also covers extras added to the dish later; Remove takes it off until the bill is paid or printed; a dish with a discount of its own leaves its set menu and rejoins it when that discount is removed; a till row of several portions holds one discount per portion, removed together; and the comp window's figures count the bill's other held discounts. PR 7d is done: Free on a dish given in the comp window is held under the dish and written into the lines only at the invoice, covering the dish's extras, ones added later included; an extra's Free or discount is held under the extra and goes when the extra goes, leaving its dish in its set menu; Remove takes either off until the bill is paid or printed; a free dish leaves its set menu and rejoins it when Free is removed; changing a free dish's variant or extras keeps it free; and a Free that brings the bill to zero still issues the invoice at once. A follow-up to 7d is done: a dish's or an extra's held Free or discount counts in the adjustments report under the stage its dish was at when it was given, not at the invoice (owner, 2 December, "When given"); the share of a whole-bill discount that moved dishes carry, and a set menu's discount, still take the stage at the invoice. PR 8 is done: a printed bill reopened to split puts its dishes on the new bill at their list prices and holds the printed bill's comps and discounts on it again, removable until the new invoice, and the adjustments report counts each such discount once. PR 9 is still to do. When someone without the right to change discounts, or whose Remove or Change amount would take discounts past a limit, answers the changed-dish question, the till offers Ask for approval, and the save, payment or dish change goes through once an approver enters their PIN. What staff can see now: Pay for items names the chosen items without a price until the box has checked the payment; while a card payment or a card refund on the bill is in progress, or a refund of money paid ahead is under way and the money already paid would pay off exactly what stays, Pay for items refuses and says why before anything is charged (the payment already refused these); when only the card reader's payment would be refused, Charge is greyed out, the message says to take cash, and Cash stays available. 3c is dropped; the design's section 11 says which parts of 3a, 3b1 and 3b2 stay._

_2026-12-01: [Overpaid open bills PR 1](../superpowers/plans/2026-12-01-overpaid-open-bills-pr1.md)
replaces the part-paid cancel refusal and C's "refund first" rule for open-bill edits. An advance
still has to be covered. The till's obsolete cancel prompt is removed in Overpaid Bills PR 4._

_2026-11-26: Every discount is an amount, on the whole bill, one dish or one set menu; a percentage is worked out as an amount when it is given (owner, rule C). A discount goes with its dish or set menu when that is cancelled or moved, and comes off with a notice offering to give it again when the dish's price changes or its set menu breaks up. PR 4 is no longer needed ([plan](../superpowers/plans/2026-11-24-a1515-3-set-menus-server.md), D45–D59). PR 3b (3b1 and 3b2) is done: a dish's own comp or discount now comes off (its share only) when its extras or variant change, and a set menu's when one of its dishes changes variant or it breaks up, and each open bill answers a notice of what came off and where to give it again (a set menu's notice names no place and stays until the bill closes). Left: a whole-bill discount as the set menus change (3c), and piece 4 (A1515-4), whose till draws the notice and counts a discounted set menu as going with its last chosen dish (D51)._

A1515-4 builds on [Items Paid](../superpowers/plans/2026-12-03-h-o10c-items-paid.md). Staff can
check the box’s price for selected dishes before payment and see which dishes were paid for and
what remains after confirmation at a table or on a sent Counter order.
[Plan](../superpowers/plans/2026-11-27-a1515-4-till-set-menus.md).

The old set-lunch build has been removed. The owner replaced it on 17 November 2026 with
[set menus](../superpowers/specs/2026-11-17-set-menus-design.md): ordinary dishes were ordered,
the waiter added set menus by type, and each dish was placed in a set menu on the bill that listed
it and stayed there (revised 18 November 2026). _Replaced on 24 November: the bill works out its set menus (above)._ A set-menu draft has storage for its terms,
lines and dish choices. Service periods and the venue default take ordinary menus.
A full menu's structure can hold a set-menu reference and keeps its ordinary offers separate.
Set-menu drafts can store dish and variant surcharges, leave variants out, copy dishes and
add a line for each new course. A set menu has no VAT of its own. Draft writes still enforce
portion-only units and the surcharge limit.
Publishing or scheduling a full menu freezes each set menu it holds and refuses drafts with
problems. Published copies protect their dishes and photos. Preview reports set-menu placements
and edits. Its existing allergen review and extras-portion warnings include set-menu offers.
The live correction dialog starts from the full menu's own dishes and modifiers. Wording and
modifier corrections also reach matching dishes and modifiers in the copies. A dish offered only
by a set menu can be corrected through the API. Extras usage and routing include set-menu dishes.
The till's zone offers now include published set-menu copies. They identify the newest copy on sale,
and the server can read a bill's recorded copy after its full menu is republished.
Shared ordering code calculates where a dish fits, what it costs there and which moves make room.
Bill storage holds set menus, their recorded copies and dish places.
The server reads the recorded copies and dish places.
Kitchen tickets, station queues and service reads show the dishes from a set menu. The menu
itself adds no kitchen work and does not count as a dish. A table can still order
from its recorded copy after the menu period ends. The server can move a menu with its dishes
between bills. Splitting a draft keeps the dish's menu offer. The till API returns the bill's saved
copies after a full menu is republished. The till restores saved set-menu dishes from the bill's
copy, follows sold-out changes and explains refusals in English and Spanish. At a seated table
the till orders from the bill's folders and moves a set menu with its dishes.

_2026-11-28: [D22](../superpowers/plans/2026-11-28-a1515-4-d22-draft-reservations.md) removed the
draft reservation fields from requests and replies._

The dashboard's management API can now create and edit drafts and place them in full menus.
Full-menu Preview and publication status refresh when set-menu settings change.
The dashboard can open an existing set-menu draft, edit its name, price and inclusion
lines, and show what to fix before publishing. A full menu’s Preview links to its set menus with changes or publication problems.
Managers can add and copy dishes in a set-menu draft, give a dish a course for that set menu, and
edit variant choices. The Dishes Save bar stages dish surcharges across courses. The editor
shows the inclusion lines added or removed by a dish change. The dashboard piece lets managers create a set menu, place it in a full menu
and publish its current version to the tills. The products guide covers setup in both languages.
Piece 4 ([plan](../superpowers/plans/2026-11-18-a1515-set-menu-bill.md)) lets a set-menu bill
eaten here take payments like any bill: whole, by items or in part, with comps and discounts on set
menus. A set-menu dish reduced inside its set menu moves to another bill only with its set menu
(`set_menu.move_adjusted`); since A1515-3 PR 3a a dish comped or discounted on its own is à la carte and moves alone. The ticket and the full invoice list set menus and supplements, not the
dishes a set menu covers; the till's pay-by-items list leaves those out too, and category sales
show set menus as a group of their own. The table-service guide covers this in both languages.
A takeaway set-menu bill takes money like any bill: its price is divided between its dishes when
their takeaway rates differ, and when it is divided, its ticket names the covered dishes with their VAT letter and no
amount, and its full invoice lists them with their parts ([developer guide](../developers/products.md#what-a-sold-line-freezes)).
Selecting copy-only dishes in the live correction dialog remains open. Release set menus to venues only once all five pieces are in. This rollout has no feature switch (watcher, 2026-11-19).
_2026-11-18: adviser question
[T17](../compliance/2026-11-06-adviser-questions.md#the-questions-that-need-judgement) has the owner's answer
(owner, 2026-11-18, question 4 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md);
the adviser is still to confirm the details): a set menu
takes the VAT rate of its main item, so food with a drink takes the food's rate, eaten in or
taken away, and its price is not split between its items' rates; items ordered separately to take
away keep their own rates. Covered dishes may be left off the ticket, and a full invoice lists
the menu and its supplements the same way (owner, 2026-11-18). Owner's decision, 2026-11-18: a set menu carries its own two VAT rates, eaten in
and taken away, set by the manager like any product's (normally the food's, 10%); any dish may be
included and takes the menu's rate, and set menus are allowed on takeaway orders. (2026-11-25: replaced by the owner's 21 November VAT design
([2026-11-21-vat-rates-design.md](../superpowers/specs/2026-11-21-vat-rates-design.md)): a set menu
has no VAT of its own, and its two VAT fields are gone.) The spec's
refusal of set menus on takeaway and delivery orders, and the plans' refusal of a dish at another
rate, go. 2026-11-24: the owner chose instead to divide a takeaway set menu's price between its
dishes by their à la carte prices, each part at its dish's rate; question 4 of the 19 November sheet
asks the adviser to confirm it._

# A1809 PR 1b — Named menu colours

“PR 1b moves menu categories, sections and product tiles to palette names across storage, exports and every reader.”
After a venue reset, staff can choose a named colour, see who uses it and see it follow the theme.
[Round 9](../specs/2026-12-02-one-of-each-ui-design.md#round-9--colour-pickers-a1809) records the owner’s
“A1 - what does it look like on a phone”, “No custom colours (Recommended)” and “D: square + code, default named (Recommended)”.
The spec author called for inheritance and category colour on Save. The 3 Dec 07:53 watcher note cleared 1a (#5059) and the split. This plan needs its own clearance. PR 2 covers brand and page fields.

**Storage and transfer.** Use `enumType`/`enumCheck` with `CALENDAR_COLOURS` in `packages/db/src/schema/{menus,menu/sections}.ts` for nullable category, product, section and folder colours. Keep folder flag and variant checks.
Add a palette-name check in `packages/shared/src/calendar-colours.ts`. Use `CalendarColour` in `menu-document/` inheritance, section, product and published types. Keep `isStoredColor` hex-only.
Wire `packages/menu/src/{categories,operations,product-editor-input,sections,include-folder,settings}.ts` through the name check. Keep omission distinct from null on partial writes.
Trace server `menu-{categories,products,sections}-routes.ts` and `menu-api.ts` (default), and Dashboard `api/{catalog,menu}-api.ts` through those writers.
Check imports in menu `configuration-transfer.ts`, `include-folder.ts` and `settings.ts`, including `folder_color_fixed` and `settings.menu.defaultColor`. Keep field-specific refusals. Reword `errors.ts` to say “a named palette colour or no colour”.
Bump provisioning `configuration-transfer.ts` (69) and the menu document format (7). Reuse outdated/reset errors. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`.

**Editors.** Reuse `wt-colour-chooser`, `calendarColourChoices` and `CALENDAR_COLOUR_TOKENS` in `@waitron/ui`.
Add first-row No colour and the muted arrow for a followed choice. Reuse 1a’s phone scroll and fade inside the dialog. Give Dashboard `i18n/strings.ts` all 16 EN/ES names from `hours.colour.*`.
In Dashboard `widgets/`, wire `category-color-form.ts`, `category-create-form.ts` and `product-browser.ts`. Categories follow the nearest coloured parent, then the venue default. The All products default offers No colour.
Row and default Save send only colour. The name box keeps its draft until its own save. List other categories’ own colours from the browser and editor category lists.
In `product-editor.ts`, follow category then venue default. Variants have no chooser. Feed `product-editor-dialog.ts` other explicit-colour categories and active top-level products from `products-screen.ts` and `menu-structure-product-editor.ts`.
Keep `name="product-color"`. `product-appearance.ts`’s `focusColor()` must focus the chooser trigger for a refused colour.
In `screens/menus-screen.ts` and `widgets/{section-details,include-folder}-form.ts`, offer No colour for sections and roots. Cycle named starting swatches at the top level and start nested sections at none.
Use the loaded structure (also the root editor’s existing fetch) to list other owned sections once each and, for folders, other visible placements with fixed colours. Keep “Use the menu’s colour”, fixed none and fixed name distinct at each placement.

**Readers.** Freeze resolved names in menu `menu-document.ts`. Till `api/menu-api.ts` passes them through. Shared `device-home.ts` (`tileFill`) and UI `menu-tile-styles.ts` supply the token pair for Till/handheld `menu-tiles.ts` and Dashboard `device-home-preview.ts`.
Use the same map for the Dashboard thumbnail, `swatch-styles.ts`, `product-list*.ts` and `product-media.ts` frames in Structure/Preview (`menu-structure-table.ts`, `menu-document-tree.ts`, styled by `menu-tree-presentation.ts`).
Till section tiles stay plain. Shared `guest-menu.ts`’s `publicGuestMenu()` omits dish and section colours. Retire menu uses of the `color-field.ts` grid and `paleSwatch`. Look card’s brand still uses `CATEGORY_PALETTE`.

**Demo.** Write names in menu `provisioning.ts` and `packages/country-es/src/demo/{menu,casa-delgado-ca,casa-delgado-gl,casa-delgado-valencia}.ts`.
Default `#abcced` → sky. Madrid `f2b6c6/f5da83/b5d6a7/ffa987/b9c5ef/d9b6e6/f1bcb3` → pink/yellow/green/orange/blue/purple/red.
`9fd5cb/dfc395/add7ef/d2c0ad/c7df92/c6cbed` → teal/amber/sky/brown/lime/indigo. Regional sections → magenta/teal/brown in file order.
Keep Madrid JSON and digests frozen. Adapt expected rows/documents before hashing in `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts`. Adjust `testing/madrid-{added-rows,documents}.test.ts` examples as needed. No runtime conversion.

**First failing checks.** `packages/db/src/schema/menu/migrations.test.ts` proves named/null storage and hex refusal. Use a valid name in the existing missing-folder-flag test so it still isolates the flag.
Menu `configuration-transfer.test.ts` owns field refusals (hex, unknown, variant and missing folder flag), `settings.test.ts` the default. Server `configuration-transfer.test.ts` proves a round trip and `configuration-import.test.ts` the old-bundle refusal.
Menu `menu-publication.test.ts` owns inheritance and the old colour until republish. Shared `device-home.test.ts` owns neutral fallback. Till `menu-tiles.test.ts` and Dashboard `device-home-preview.test.ts` check paint and plain sections.
Start UI with `product-browser.test.ts` (peers, zero writes before Save, one colour-only write after), `include-folder-form.test.ts` (three states) and `section-details-form.test.ts` (none). `product-editor.test.ts` checks thumbnail and error focus. Keep chooser keyboard/axe and 390 px checks.

**Finish.** Observe each first failure, then its pass. Run focused changed suites and Madrid. Run root `scripts/{schema-constraints,append-only-triggers,behavioural-triggers,starting-migrations,menu-engine-neutral,style-token-names,primary-coloured-text,native-form-fields}.test.ts`.
Run Lane H’s untouched fiscal `write-path.e2e` and `inmutabilidad`, server `till-api.sell-published` (Review Focus 1/2) and Till `till-app-menu-refresh`. A fiscal fixture change stops the slice.
Update EN/ES Products guides and `docs/developers/{products,product-categories,design-system}.md`. Say “venue reset” first in the PR and explain older backups/exports.
Compare each editor closed/open in EN/ES and both themes, desktop and 390 px, beside A1 frames. Send pictures to Lane P, then the owner.
After Claude plan review and watcher clearance, require two Claude run-it reviews, normal pre-push and green current-head CI. Round 9’s native picker restriction comes with PR 2’s shared brand/page field.

**Watcher decision.** Estimate 450–620 production and 400–600 test/support lines changed, excluding generated core SQL, snapshot, journal and epoch. With the fixture and reader updates, one PR is roughly 3½–4½ hours.
Recommend 1b-i (sections, roots, folder overrides, 1–1½ hours) then 1b-ii (categories, venue default, product tiles, 2–3 hours). Each ships writers, formats and readers together, with its own reset and one format per field. Clear two resets or allow one longer cutover.

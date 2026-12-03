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
Check imported colours in menu `configuration-transfer.ts`, `include-folder.ts` and `settings.ts`, including the folder flag and venue default. Keep `setup.request_invalid` with the field for a bad current bundle. Setup already shows `shell.configuration.could_not_open` for it and `shell.configuration.outdated` for old bundles. Update the stale menu error comment, with no new screen copy.
Bump provisioning `configuration-transfer.ts` (69) for old exports. Bump menu document format (7) as in #4430 so `menu-publication.ts` and `backup-verification.ts` keep recognising a document with old colour values as unsupported. Recheck both version numbers on the landing base. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`.

**Editors.** Reuse `wt-colour-chooser`, `calendarColourChoices` and `CALENDAR_COLOUR_TOKENS` in `@waitron/ui`.
Add No colour and the muted arrow for a followed choice. Keep 1a’s phone scroll and fade. Move the existing matching 16 EN/ES names from Staffing and Venue Service into one `@waitron/dashboard-kit` name table, using `resolveNameTable` for all three callers.
In Dashboard `widgets/`, wire `category-color-form.ts`, `category-create-form.ts` and `product-browser.ts`. Categories follow the nearest coloured parent, then the venue default. The All products default offers No colour.
Row and default Save send only colour. The name box keeps its draft until its own save. List other categories’ own colours from the browser and editor category lists.
In `product-editor.ts`, follow category then venue default. Variants have no chooser. Feed `product-editor-dialog.ts` other explicit-colour categories and active top-level products from `products-screen.ts` and `menu-structure-product-editor.ts`.
Keep `name="product-color"`. `product-appearance.ts`’s `focusColor()` must focus the chooser trigger for a refused colour.
In `screens/menus-screen.ts` and `widgets/{section-details,include-folder}-form.ts`, offer No colour first for sections and roots. Use `firstUnusedCalendarColour` over owned top-level sections for new top-level sections. Nested sections start with no colour.
Use the loaded structure (also the root editor’s existing fetch) to list other owned sections once each and, for folders, other visible placements with fixed colours. For each folder, offer “Use the menu’s colour” with its cue, then “No colour”, then palette names. Save the three states distinctly.

**Readers.** Freeze resolved names in menu `menu-document.ts`. Till `api/menu-api.ts` passes them through. Shared `device-home.ts` (`tileFill`) and UI `menu-tile-styles.ts` supply the token pair for Till/handheld `menu-tiles.ts` and Dashboard `device-home-preview.ts`.
Use the same map for `product-appearance.ts`’s thumbnail, `classification-fields.ts`’s chip, `swatch-styles.ts`, `product-list*.ts` and `product-media.ts` in Structure and Preview. Audit `isStoredColor`, `isHexColor` and raw CSS colour interpolation in every menu painter. After 1b-ii, hex checks serve only hex values and menu painters resolve names through tokens.
Till section tiles stay plain. Shared `guest-menu.ts`’s `publicGuestMenu()` omits dish and section colours. Retire menu uses of the `color-field.ts` grid and `paleSwatch`. Look card’s brand still uses `CATEGORY_PALETTE`.

**Demo.** Write names in menu `provisioning.ts` and `packages/country-es/src/demo/{menu,casa-delgado-ca,casa-delgado-gl,casa-delgado-valencia}.ts`.
Venue settings `default_color` / `defaultColor` `#abcced` → cyan to keep the default distinct from Soft drinks’ sky. Madrid `f2b6c6/f5da83/b5d6a7/ffa987/b9c5ef/d9b6e6/f1bcb3` → pink/yellow/green/orange/blue/purple/red.
`9fd5cb/dfc395/add7ef/d2c0ad/c7df92/c6cbed` → teal/amber/sky/brown/lime/indigo. Regional sections → magenta/teal/brown in file order.
Keep Madrid JSON and digests frozen. In `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts`, fold old values forward by field for the setting, category, product, section and fixed-folder rows before checking documents and hashes. Update `data-set.test.ts`, `seed-menus.test.ts` and `testing/madrid-{added-rows,documents}.test.ts`. Keep the conversion in the test fixture adapter.

**First failing checks.** `packages/db/src/schema/menu/migrations.test.ts` proves named/null storage and hex refusal. Use a valid name for the missing-folder-flag test and update the constraint lists there and in `scripts/schema-constraints.test.ts`.
Menu `configuration-transfer.test.ts` owns field refusals (hex, unknown, variant and missing folder flag), `settings.test.ts` the default. Server `configuration-transfer.test.ts` proves a round trip and `configuration-import.test.ts` the old-bundle refusal.
Menu `menu-publication.test.ts` owns inheritance and the old colour until republish. Shared `device-home.test.ts` owns neutral fallback. Till `menu-tiles.test.ts` and Dashboard `device-home-preview.test.ts` check paint and plain sections. Update `menu-tile-styles.test.ts` and the retired `paleSwatch` tests. Keep Till `menu-browser.test.ts` proving 4.5:1 for labels and 3:1 for sold-out stripes for all 16 names in both themes.
Start UI with `product-browser.test.ts` (peers, zero writes before Save, one colour-only write after), `include-folder-form.test.ts` (three states) and `section-details-form.test.ts` (none). `product-editor.test.ts` checks thumbnail, error focus and the chooser opening from Appearance at 390 px. Keep shared chooser keyboard/axe checks.

**Finish.** Observe each first failure, then its pass. Run focused changed suites and Madrid. Run root `scripts/{schema-constraints,append-only-triggers,behavioural-triggers,starting-migrations,menu-engine-neutral,style-token-names,primary-coloured-text,native-form-fields}.test.ts`.
Run Lane H’s untouched fiscal `write-path.e2e` and `inmutabilidad`, server `till-api.sell-published` (Review Focus 1/2) and Till `till-app-menu-refresh`. A fiscal fixture change stops the slice.
Update EN/ES Products guides and `docs/developers/{products,product-categories,design-system}.md`. Say “venue reset” first in the PR and explain older backups/exports.
Compare each editor closed/open in EN/ES and both themes, desktop and 390 px, beside A1 frames. Send pictures to Lane P, then the owner.
After Claude plan review and watcher clearance, require two Claude run-it reviews, normal pre-push and green current-head CI. Round 9’s native picker restriction comes with PR 2’s shared brand/page field.

**Watcher decision.** Recommend 1b-i (sections, roots and folder overrides with the shared chooser additions), then 1b-ii (categories, default and product tiles). Each changes its values from write to paint together, with one reset and new formats per PR. Estimate 450–620 production and 500–750 test/support lines across both, excluding generated SQL, snapshot, journal and epoch. A source scan found 75 candidate test files containing hex values. Allow about 1–1½ hours for the first PR and 3 hours or more for the second. Clear two resets and extra time for the second PR, or approve one longer cutover.

# C125-4a Set menus in Catalan and Valencian

Staff using the staged Dashboard can find and open a set menu and read its terms, dishes, inclusions, and refusals in Catalan or Valencian. This is one group 3 PR under the [staff rollout plan](2026-12-01-c125-4a-regional-staff.md) and [regional languages spec, stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan). The Products dialogs, translated guide content and public language choices are later cuts.

## Current design

- **List.** [Current drawings](../../../DESIGN.md#current-drawings) names `shots/menus-list-tabs-desktop.png` and `-phone.png` and the [Set menus list spec](../specs/2026-11-24-menus-list-tabs-design.md#the-set-menus-page), approved 24 November 2026. Read the Set menus tab as a page. The earlier combined list is superseded.
- **Editor and dialogs.** Use the existing editor under the owner's [7 December rule for undrawn screens](../../../DESIGN.md#screens-with-no-approved-drawing). [Setting up a set menu](../specs/2026-11-24-set-menus-automatic-grouping-design.md#1-setting-up-a-set-menu-dashboard), approved 24 November, supersedes the older course-override wording. Use the existing pieces under the [shared drawings](../../../DESIGN.md#shared-pieces-on-every-screen), approved 29 November for fields and 2 December for pickers, money, counts, tabs and delete. The till Set menus frames depict ordering.

## Pieces used

- **Heading, tabs, help and actions.** `menu-editor-heading.ts`, `wt-tabs.ts`, `wt-help-tooltip.ts`, the existing `guideHref("products.set-menus")`, `wt-button.ts` and `wt-row-actions.ts`.
- **Table, prices and pickers.** `wt-data-table.ts` and its empty and search states, `formatMoney` from `packages/shared/src/money-format.ts`, `wt-combobox.ts` and `section-add-products.ts`.
- **Forms and dialogs.** `form-fields.ts`, `wt-price-input.ts`, `wt-number-stepper.ts`, `wt-switch.ts`, `wt-form-actions.ts`, `wt-modal.ts` and `wt-delete-dialog.ts` via `menu-delete-dialog.ts`. A1915 owns the move from the current loading and retry markup to the shared panel. This cut supplies the wording.

## Build and check

- [ ] Run new cases before changing code. In `screens/set-menus-screen.test.ts`, open a set menu in both staged locales and check its headings, a notice with a fixture name, and a set-menu-specific refusal or accessible trail. In `widgets/set-menu-dishes.test.ts`, open the column chooser. In `widgets/set-menu-lines-form.test.ts`, use at least eight available courses to reach the picker's search. Extend `i18n/codes.test.ts` for field and named publication refusals. Expect failures on the old words.
- [ ] Compose typed Catalan and sparse Valencian maps in `i18n/strings/set-menus.ts` and `strings.ts`. Use *carta* for a full menu and *menú tancat* for a set menu. Keep venue names and guide targets. Keep staged shared keys under their existing owners. Wire the existing set-menu load words in `set-menus-screen.ts`, the `table.*` chooser words in `set-menu-dishes.ts` and the shared search labels in `set-menu-lines-form.ts` and `set-menu-copy-dishes.ts`. Give the terms form, shared copy and delete dialogs and shared heading the appropriate set-menu words for duplicate or missing names, the delete count and the trail. Keep the existing controls and checks.
- [ ] Add both regional languages to the Set menus code and `SET_MENU_FIELDS` words in `i18n/codes.ts`. Reuse the staged singular and plural Menu Preview messages for the named publish refusal on a full menu. Extend `scripts/staff-catalogues.test.ts` for this topic and its field and code words. Keep the prior topic's keys there and compare placeholders and nonblank text.
- [ ] Run the named cases and existing `set-menus-screen*`, `menus-screen.set-menu`, `set-menu-*`, `menu-copy-dialog`, `menu-delete-dialog` and `codes` suites in Dashboard Vitest, including their accessibility cases. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts scripts/english-only.test.ts`. Existing English and Spanish checks keep the same behavior and cover any deliberate Set menus wording change.
- [ ] Read pictures of the list and editor with representative dishes, inclusions and a dialog in both staged locales at 390 and desktop widths in both themes. Send them to Lane P and record the owner's picture decision before landing. Update the remaining work in `docs/backlog/languages.md`.

Estimate 160–240 code and copy lines, plus 70–125 test lines. Start the build after the watcher clears this cut. The rollout's release check controls when either language appears in the shared chooser.

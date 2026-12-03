# A1806 search boxes and pick-several lists

[Round 7 and the owner’s recorded choices](../specs/2026-12-02-one-of-each-ui-design.md#round-7--search-boxes-and-pick-several-lists-a1806) set the finish line. Staff and guests search with the same outlined field. Staff can read what they picked before reopening a list, and product-style pickers share a tick list. Each change below can land on its own within the lane’s three-hour budget.

The watcher cleared this plan on 2 December at 16:14, within the owner’s choices in Round 7.

## 1a. One search field in tables, the till menu and its preview

- Use the existing `wt-input variant="outlined" type="search"` in `packages/ui-core/src/components/wt-input.ts`. Move the existing magnifier drawing into the core icon registry and keep its existing aliases. Reuse the outlined styles and use the hint as the accessible name. Let callers provide localised Clear search wording. Show one ✕, suppress the browser’s duplicate, and return focus to the input after clicking it. Escape clears once and stops there only when it clears text outside input-method composition.
- Move `menu-browser.ts`, `device-home-preview.ts` and `wt-data-table.ts` onto the field. Retire `packages/ui/src/menu-search.ts` and its export. Remove the table’s duplicate styles from `wt-data-table-filter-styles.ts`. Keep the table’s query and paging behaviour, check whether any local table caller relies on its native `input`, and consume the nested field’s `wt-change` inside the table.
- First run red browser assertions in `wt-input.test.ts` for typed-to-clear, focus, one change, and empty or composing Escape. Update the table tests to fill the native control inside `wt-input` while keeping the existing filtering and focus assertions. In `wt-data-table.server-paging.test.ts`, verify one query per clear and no forwarded field event. Add the field to `packages/ui/demo/main.ts`. Estimate 165 production and 180 test lines changed.

## 1b. Move the other search fields and add the guard

- Migrate the spec’s named screens and the extra hits in `content-translations-dialog.ts`, `units-screen.ts` and `packages/media/src/dashboard/image-library.ts`. Check Setup and the remaining `wt-input` hints for standalone searches. Move the Add products search here so the later tick list can reuse it. Keep the open combobox’s internal search line as specified.
- Keep Orders’ debounce and Enter flush, nav Enter (remove the nav’s own Escape handler), the image library’s saved query, accent folding, and Routes’ highlights and match count. Use the round 2 shared no-match look once A1799 lands and keep search available to recover. Verify behaviour in the changed screen tests, including `routing-grid.test.ts`, `image-library.test.ts`, `till-find-bill-screen.test.ts` and `customer-menu-page.test.ts`.
- Add the A1795 guard under `scripts/`, following `native-form-fields.test.ts`’s product-source scope. Refuse literal `type="search"` outside the outlined `wt-input` and flag literal search-named `wt-input` fields that bypass it. Prove refusal with a disposable copy and document the literal scan’s limits, including computed markup. Estimate 240 production and 160 test lines changed.

## 2. Read picked names in the closed field

- In `wt-combobox.ts`, use ordered options’ `valueLabel` or `label`, the effective language’s list separator without a final conjunction, and the largest whole-name prefix that fits with a muted `+N`. Include selected disabled options. Exclude the empty sentinel from the joined names and preserve its existing empty display. Reuse the resize pattern in `wt-segmented-control.ts` and keep width reservation independent of selection. Expose all picked names through the trigger’s accessible name. Keep the open list and its existing keyboard interaction.
- Retire `countLabel` and use a boolean table-filter `multiple`. Trace the table consumers in Alerts, Payments, Printers, Units, Staff roles and Products, and the direct fields in the Dashboard, Staffing, Venue service, Till and guest menu. Printer pickup shows its two choices by name. Routing and station fields use their option names. Round 10’s allergen and diet controls stay in place and their multi-select fields get the same closed display. Update the UI demo and remove strings used only by the retired summaries.
- Remove the duplicate access-role boxes in `person-edit.ts`. Keep existing locked or unknown roles visible as disabled picked options, with the current fallback label and save restrictions. In `person-edit.access-roles.test.ts`, remove a changeable role through the field and verify the submitted selection still holds the locked one.
- Start with a narrow, reversed-order selection in `wt-combobox.test.ts`, then widen it and clear it. Check the full accessible name in `wt-combobox.a11y.test.ts` and the dialog’s effective language in `customer-menu-page.test.ts`. Run changed consumer tests. Estimate 390 production and 210 test lines changed.

## 3a. Share the Add products tick list

- Move the plain checkbox list from `section-add-products.ts` into `@waitron/ui`. Pass rows, selected ids and localised wording into the list. Reuse the search, Select all listed, and the selected count. Select all affects eligible visible rows, leaving hidden or disabled picks alone. The count includes all picks. Keep the caller’s category beside search, its selection order, draft, submit and retry state, and the Add products footer behaviour.
- Test hidden and disabled picks, Select all listed, and the total count in the shared list. Keep only the offered order, category, footer, submission and retry checks in `section-add-products.test.ts` and `.window.test.ts`. Add the shared list to the UI demo and add token and light/dark axe checks if it becomes a `wt-*` element. Estimate 255 production and 100 test lines changed.

## 3b. Use the tick list in the remaining flat pickers

- Move `equipment-profile-picker.ts` and the flat Approved profiles fieldset in `devices-screen.ts` onto it without adding search, bulk selection or a count to those surfaces. Keep availability explanations and field errors with their rows or fieldset. Set-menu dish choice already uses Add products for picking. Its later variant step, Add to menus’ nested placement tree, the two scheduled-version confirmations and Till Device zones’ joint checkbox and radio grid keep their distinct controls.
- Check `menu-patch-review.ts` and `live-declarations-dialog.ts` against the same list. Move each one or record which different behaviour requires keeping its controls. Check the pickers’ disabled rows and draft behaviour in their own screen tests. Estimate 215 production and 80 test lines changed.

## 4. Remove the unused picker

- Delete `allergen-picker.ts`, its dedicated tests, its cases in `allergen-choices.test.ts` and the obsolete duration and English allowlist entries. Keep the active picker’s choice labels and the product editor’s fixture inputs. Remove picker-only exports and copy after checking callers. Run the surviving product-editor and allergen-choice tests. Estimate 260 production and 510 test lines removed.

Update `docs/developers/design-system.md` with each control and remove A1806 from `docs/backlog.md` with the last change. Compare pictures for each changed screen against the approved option, empty and typed or closed and open, in light and dark, including phone widths. Send them to Lane P and wait for the owner’s approval relayed by the watcher. Each code PR goes through the normal branch review and exact-head CI.

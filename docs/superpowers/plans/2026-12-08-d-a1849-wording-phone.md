# A1849 Part 6 Device profiles wording and phone fit

On a phone, managers can reach every Device profiles editor tab and return to the list. The till’s opening choice uses plain wording, and the guide names the four Add choices.

## Current design

- **4 December 2026.** The owner approved `caps.png`, `kitchen.png`, `add.png`, `equip.png` and `list.png` in DESIGN.md. Build the wording, field width and breadcrumb in [spec §§6–7](../specs/2026-12-04-a1849-device-profiles-redesign-design.md#6-wording-f11-f12-f15-f21-f25). `phone.png` was described for the list. Keep the editor’s existing one-row tabs at phone width. If reachability needs a new layout, take a drawing to the owner first.
- **8 December 2026.** The [approved #5525 revision](2026-12-08-d-a1849-kitchen-pick-one.md) supersedes the radio rows and indented settings in `caps.png` and `kitchen.png`.

## Pieces used

- Reuse `packages/ui/src/components/wt-tabs.ts` for page tabs, `wt-help-tooltip.ts` for linked help, `wt-combobox.ts` for Opens on, `wt-segmented-control.ts` and `wt-switch.ts` for the board and its settings, and `wt-data-table.ts` for Printers. Use `packages/ui-core/src/components/{wt-input,wt-form-actions}.ts` and the form width and touch target tokens in `packages/ui-core/src/tokens/structure.css`. Keep the editor’s existing parent link and switch groups. Resolve the help target through `apps/dashboard/src/help-guide.ts`.

## Build and check

1. In `device-profiles-screen.ts`, label the empty Opens on choice **Default screen / Pantalla predeterminada**, subject to review. `till-app.ts` skips the override for null. Its home can be Tables or Counter because `state/device-zones.ts` uses the selected service zones. Name both screens in the guide. Keep the empty value, named choices and saved-unavailable hint. In `widgets/device-profile-{where,who}.ts`, remove duplicate headings and label the group **Job roles / Puestos**. Use `i18n/strings.ts` and `i18n/strings/devices.ts` for all four locales. #5525 already distinguishes the kitchen action wording. In `apps/server/src/guide/{en,es}/staff.md`, name the four shipped Add choices under `#device-profiles`.
2. In `device-profiles-screen.ts`, place one existing `wt-help-tooltip` in a positioned wrapper at the start of each of the two relevant panels. Use Help mode and link to `staff#device-profiles`. Apply the form width token to the editor’s fields, keeping the narrower Opens on cap and the room for Printers. At 390 px check that touch and keyboard reach all tabs and the selected label clears the fade. Use shorter localized labels only where needed for that fit, with the existing scroll strip. Remove the breadcrumb chevron and use `--wt-tap-min` on its link.
3. Run each changed-behavior test before its fix and rerun after. In `device-profiles-screen.test.ts`, extend “can clear a starting screen from its own field” to assert the displayed choice and keep the null save check. In `device-profiles-screen.a11y.test.ts`, verify linked help in both panels, 390 px tab access and the parent link’s 44 px target. Run the existing unsaved and settings search tests, `guide-content.test.ts` and `scripts/guide-links.test.ts`.

Compare the changed views at 390 and 1440 px in English and Spanish, light and dark. Send the pictures through Lane P for the owner’s decision and give the PR a `Design rule change:` line. Estimate 45–75 production lines and 45–75 test lines. Part 7 owns the shared styles. The wider table pinning and flag retirement have their own scope.

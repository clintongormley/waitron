# A1849 Part 6 Device profiles wording and phone fit

Managers can read which screens a till can open, get help on both editor tabs that set up a kitchen board, and tap the parent link easily. The guide names all four Add choices.

## Current design

- **4 December 2026.** The owner approved `caps.png`, `kitchen.png`, `add.png`, `equip.png` and `list.png` in DESIGN.md. Build the wording, field width and breadcrumb in [spec §§6–7](../specs/2026-12-04-a1849-device-profiles-redesign-design.md#6-wording-f11-f12-f15-f21-f25). `phone.png` was described for the list.
- **8 December 2026.** The [#5525 revision](2026-12-08-d-a1849-kitchen-pick-one.md) supersedes the frames’ radio rows and indented settings. The owner chose “Land once checks pass (Recommended)” at 15:04 for head `f0a43933bf`, recorded by the watcher in Lane D’s `questions.md`.
- **Phone tabs (F27).** Tabs reachable without a hidden fade are outside this cut. The watcher’s 8 December 16:32 clearance directs a separate owner decision. Capture the existing tabs from the start of the strip at 390 px in English and Spanish, light theme, and send those two pictures to the watcher.

## Pieces used

- `packages/ui/src/components/wt-tabs.ts` draws the tabs and their Help-mode badges. `rg -n 'help\?|guide-href' packages/ui/src/components/{wt-tabs,wt-help-tooltip}.ts` shows that help links are supported by the tooltip and need to be passed through by the tab badge. `wt-combobox.ts` supplies Opens on. Reuse the editor’s parent link and switch groups, and the width and touch target tokens from `packages/ui-core/src/tokens/structure.css`.

## Build and check

1. In `device-profiles-screen.ts`, label the empty Opens on choice **Tables or Counter / Mesas o Mostrador**, matching the till’s screen names. Its home depends on the device’s zones (`apps/till/src/state/device-zones.ts`). Remove the old first-tab comment and keep the empty value, named choices and saved-unavailable hint. Remove the repeated headings in `widgets/device-profile-{where,who}.ts`, keeping their string keys for tabs and search. Delete the unused `.section-title` style. Label the group **Job roles / Puestos**. Update `i18n/strings.ts` and `i18n/strings/devices.ts` in all four locales. In `apps/server/src/guide/{en,es}/staff.md`, name the four shipped Add choices and link the Opens on explanation to `table-service#device-zones`.
2. Add optional `guideHref` and `guideLabel` to `TabItem.help` and pass them to `wt-help-tooltip`. Give What it can do and Kitchen screen localized help text and accessible names. Use `help.guide_link` and a `staff.device-profiles` entry in `apps/dashboard/src/help-guide.ts`. Update the shared pieces list and design system entries for `wt-tabs`.
3. Set `--wt-field-max-width` from `--wt-form-max-width` on the editor tab sections. The footer sits outside them. Keep the 420 px cap on Opens on. Drop the breadcrumb’s chevron and its `arrow` argument. Give the same link `--wt-tap-min` in Add and Edit.
4. Observe each changed-behavior test fail before the fix. In `device-profiles-screen.test.ts`, extend “can clear a starting screen from its own field” to assert the displayed choice and null save. In `device-profiles-screen.a11y.test.ts`, check the two linked help entries and the field cap and 44 px parent link. In `wt-tabs.help.test.ts`, check that the guide link opens without selecting the tab. Run the existing unsaved and settings search tests, `guide-content.test.ts` and `scripts/guide-links.test.ts`.

Compare the changed views at 390 and 1440 px in English and Spanish, light and dark. Send the pictures through Lane P for the owner’s decision. The PR’s `Design rule change:` line names the Device profiles parent link, without a chevron and with a 44 px target. Estimate 55–85 production lines and 45–75 test lines. Part 7 owns the shared styles. Wider table pinning and flag retirement have their own scope.

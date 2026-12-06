# A1849 Device profiles Printers tab

Staff can assign printers to jobs and manage the defaults in one table. This slice covers §3 of [the approved design](../specs/2026-12-04-a1849-device-profiles-redesign-design.md) and its `equip.png` frame.

## Owner decisions on 6 December

At 09:12 the owner chose “Automatic default (Recommended)” and “Drop the arrows (Recommended)”.
The first usable assignment sets the default. Removing the default passes it to the first available
assignment by name. At 09:14 the owner said, “For the printer order, in the table sort alphabetically
by default (or by column name when chosen).” The dashboard uses the shared table’s sort controls.
The watcher’s 09:45 note assigns the till picker order to A1889. These decisions supersede the
initial sort and default rules below. The screen test checks the save payload and keyboard sorting.
The watcher’s 11:01 note treats a missing default on older profiles as valid saved data. When staff
change a job with no default, automatic selection requires a complete read and one usable printer.

## Decisions before building

- Drop Move up and Move down and keep the saved order. The till offers alternatives in that order (`device-equipment.test.ts`, “offers the listed printers in list order”; `equipment-dialog.ts`, `#row`). The separate saved default decides which printer the till uses. Put the evidence in the PR.
- Show Default or Make default beside ticks when the job has at least two ticked printers. Unticking a default clears it. The watcher’s 6 December 00:54 clearance leaves the single-tick default decision and Clear with the owner. Show only the tick for a sole assignment and keep the saved default fields as supplied.

## Build and check

- In `apps/dashboard/src/widgets/device-profile-equipment.ts` use one `wt-data-table` with Printer, Receipts, Payment slips, Cash drawer and Invoices. Use the existing native labelled checkbox pattern in `equipment-profile-picker.ts` and token colours. Draw receipt printers then A4 printers in the order each read supplies them. A switched-off printer stays visible while the draft assigns it to a job. Its ticked cells can be cleared, and its unticked cells stay disabled. The watcher’s 6 December 05:28 note removes Make default for switched-off printers and keeps a saved Default mark where the column shows defaults. A4 rows have only an Invoice control. Note in the PR that the approved frame shows Office A4 ticked for Receipts. A receipt printer without a drawer cannot gain a Cash drawer tick, and a saved drawer assignment can be unticked. A drawerless printer offers no Make default for the drawer job. Keep the existing unavailable and no-drawer wording beside the relevant control. The table has no sorting, view memory or opening action. It uses its own horizontal scroll area at 390 px if the columns need room.
- In `apps/dashboard/src/screens/device-profiles-screen.ts` reuse the printer reads and labels, each job's `#printerOrder` and the existing draft and save paths. Pass each job's visible order to `toggleEquipment`, so untick and retick restore its position even when a printer is absent from the read. Keep defaults and list order separate. Replace the removed default pickers' focus targets. Show a default or drawer refusal under the table with the job's name. Focus the first ticked control for the job or the drawerless printer for a drawer refusal. Fall back to the programmatically focusable error. Keep the default field names in setting search so they still open this tab.
- Keep existing reader assignment controls. Change `profileReadersShown` / `#readersShown` to draw the group once both reads have succeeded, including an empty reply. Keep the existing default field check for readers that can be chosen. Use the successful-empty reader state to show the frame's empty message, with a real `/payments` link when the existing `canOpen` check allows Card readers. Use the Dashboard navigation path for ordinary clicks so a dirty profile still prompts. Failed or refused reads retain their existing handling. Update `dashboard-app.ts` only for navigation and permission wiring, `i18n/strings.ts` and `i18n/strings/devices.ts` for copy, the English and Spanish `apps/server/src/guide/*/staff.md` printer paragraph, and the A1849 line in `docs/backlog.md`.
- Start with a failing Chromium check in `device-profiles-screen.test.ts` for one row per printer with role-appropriate ticks. Assert the exact saved membership and defaults, including changing the default without changing membership and clearing the default by unticking its printer. Preserve the existing read, unavailable printer and refusal checks. Update `device-profiles-screen.{unsaved,save-state,a11y,search}.test.ts` where selectors or behavior change. Use the Dashboard profile fixture for the permitted empty readers link and dirty navigation case. Run those files and the two existing database cases above. Compare a populated tab and empty readers at 1440 and 390 px in light and dark, in English and Spanish.

Estimate added / removed lines: equipment widget 120 / 105, screen 50 / 75, shell 1 / 0, strings 35 / 6, guides and backlog 8 / 6. Tests and their existing support: screen 80 / 170, save state 20 / 30, unsaved 25 / 25, accessibility and search 25 / 25 and shell 25 / 0. Keep the screen below its 2,750-line cap. First-column pinning, the list redesign, kitchen profiles and shared component changes have later slices. The current server and API carry the same assignments and defaults.

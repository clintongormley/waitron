# A1913 · Keep dashboard table tools at every list size

Staff can search, filter and change the columns wherever a dashboard table offers those controls, including when a loaded list has zero rows. The table keeps the saved view and open filters as rows arrive or leave. Devices from a profile keeps a removable tag on an empty list. The Actions heading and row menus keep their ⋮ icon.

The owner replaced the nine-row decision on 7 Dec 2026 at 18:07 CET with “keep the search bar and filter buttons no matter what the table size” in `~/waitron-campaign-e/questions.md`. Claude reviewed the original plan. The watcher’s 18:07 note keeps the Actions heading and the 18:20 note confirms the empty-table rule and the Devices phone chooser. The 17:11 note clears the styles for the removable tag and the narrow toolbar.

## Current design

- Use Devices desktop m1 and phone m7 and [A1851 Part 4](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7), approved 4 Dec, with F23’s dash for the missing battery. Use Card readers r1 and the [Card readers design](../specs/2026-12-04-a1854-card-readers-design.md), approved 4 Dec. The later owner decision governs both toolbars. Devices keeps its scrollable table and chooser at phone width until A1920’s phone rows arrive.
- Use the 2 Dec option-filters-A tag design and the 24 Nov Menus phone list layout where Filters and Search are the only controls. Set menus keeps the columns and Search described in its [list design](../specs/2026-11-24-menus-list-tabs-design.md), approved 24 Nov. The Actions heading follows the [Menu editor design](../specs/2026-11-24-menu-editor-redesign-design.md), approved 24 Nov.

## Pieces used

- `packages/ui/src/components/wt-data-table.ts` draws the existing Search, Filters, removable tags, column chooser, empty state and Actions heading. `wt-data-table-filter-styles.ts` puts body-size text in tags and fits Filters, Search and the chooser on one line at phone width, as shown in the 7 Dec Products phone-rows frame and directed by the watcher at 18:39.
- The Devices screen uses the existing profile-link filter and Battery cell. Card readers uses `reader-list-columns.ts` and `PhoneRows` as before to fit the phone summary. Set menus, Print agents and Access roles use their existing table settings.

## Build and checks

1. Delete the row threshold and optional empty-toolbar flag. Draw the shared toolbar on loaded empty tables. Preserve loading and read-error layouts. Check Search, Filters, the column chooser and the open Filters panel through an empty result in the shared table.
2. Check saved columns on a short phone list in Devices, the removable linked profile, and the saved view and focused row as Card readers shrinks. Keep the shared Actions heading assertions.
3. Compare Devices at 390 and 1280 px in both languages and themes. Include Card readers with its Other card machines section loaded, and Set menus with zero rows. Give the pictures to Lane P and include the owner’s decision in the PR’s `Design rule change:` line.

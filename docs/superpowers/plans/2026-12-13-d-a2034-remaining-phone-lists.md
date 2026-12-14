# A2034 cut (b) · Five dashboard lists on a phone

## Reuse search

- `git grep -n -E 'phoneRow|phoneRowLabelled|rowLinkColumn' -- apps/dashboard/src packages/ui/src` finds Users’ summary, labelled details and real links. Reuse them as in the [A1920 plan](2026-12-07-d-a1920-phone-list-rows.md) and [cut (a)](2026-12-13-d-a2034-print-and-modules-phone.md).
- `rg -n 'matchMedia|bandOf|MediaQueryController|withRepeatedOffset' apps/dashboard/src` finds Translations’ 600 px window switch, Themes’ 480/400 px card bands, the shared media query controller and Scheduled versions’ time helper. Replace both screen switches with the table-width rule. Use the existing time helper across both widths. The table measures its own width, so it needs no window listener.

## Current design

- [List rows](../../../DESIGN.md#list-rows) and [Current drawings](../../../DESIGN.md#current-drawings) apply Devices `m7` (4 Dec) and the right halves of `2026-12-07-phone-rows` (owner, 7 Dec 13:54, “Yes, every list (Recommended)”). A2000 (12 Dec) gives Translations its all-names chevron and separate missing link.
- Units `units-list` and `units-list-menu` (28 Nov, [§4.1](../specs/2026-11-28-units-screen-design.md#41-the-list)), Translations `6` (28 Nov, [§4.4](../specs/2026-11-28-languages-and-translations-design.md#44-products-and-menus--translations-frames-6-9)) and Appearance `f1` (29 Nov, [§4f](../specs/2026-11-29-appearance-design.md#4f-themes-card-themes-cardts)) anchor the wide lists. The shared phone pattern supersedes only their older list layouts in Units §4.1, Translations `9` and Appearance `f10`.
- Keep main’s wide Servers and Scheduled versions tables. [Menu editor Preview §6](../specs/2026-11-24-menu-editor-redesign-design.md#6-preview) (24 Nov, `menu-editor-mock-6`, `-7`, `-9`) keeps versions below the preview.

## Pieces used

Use [the table](../../../packages/ui/src/components/wt-data-table.ts) and [its phone summary](../../../packages/ui/src/components/wt-data-table-phone-row.ts) for width, detail labels and separators, toolbar and pinned controls. Keep the existing links and chevrons (`row-activate.ts`), buttons (`wt-row-actions`, `wt-button`), tags and help (`wt-lozenge`, `wt-help-tooltip`), copy status (`box-status-rows.ts`), read and refusal states (`first-list-read.ts`, `dashboard-read-notice.ts`, `list-refusal-actions.ts`) and formatters.

## Build and verify

Start red at 390 px in each screen or widget’s sibling `.test.ts` and `content-languages-screen.layout.test.ts`. Assert the shared row, these mappings and the distinct actions. Keep 1280 px table assertions and run sibling accessibility suites at both widths in both themes. Paths start at `apps/dashboard/src/`.

- `screens/units-screen.ts` — Staff name, with abbreviation, Decimal places and `unitDecimalExample`, Weight or volume and Products count below using existing labels. Preserve search, filters and Edit/Products/Delete. Update the outer list’s scroll expectation and keep both existing action-hit checks.
- `screens/content-languages-screen.ts` — Language name above. Put Main/Required with its tooltip and completeness or inheritance in the wrapping details. Keep `data-own-click` on the missing-count link below and the pinned all-names chevron. Check both destinations and a long required-area label at 390 in Spanish and Catalan. Assert displayed headings and fit instead of the old phone column count and chip display.
- `screens/themes-card.ts` — Name, In use at the end, Built in and Hard to read below. Keep permissions and actions. Replace the old card bands with `phoneRow`. Check a long name with both statuses in Spanish and Catalan. Keep wide column and tag checks, and use the shared width boundary in the resize test.
- `screens/servers-screen.ts` — Address link or fallback, standing at the end, This box and return/reset/copy details below. Keep the replaced note and guide link, attention state, copy detail lines and failed-read action suppression. At 300 px with larger text, keep the long address and menu hit check and assert fit with the standing label.
- `widgets/menu-publications.ts` — Version number and the existing venue-local time with repeated-minute offset below. Keep queued-only ordering, ⋮ Change time and Cancel, and read feedback. Add the phone case for a repeated time and menu reachability.

Extract local presentation where the file caps require it. Estimate +230–340 and −100–160 product lines, +120–175 and about −65–90 test lines. Update the phone tags wording in en/es `appearance.md#themes` and check the other guides.

**Watcher clearance (13 Dec, 23:19).** Use 48 rem of table width on all five lists, including narrow tablet layouts, and show that transition at 800 and 1024 px. Cut (c) covers the Units Products reassignment list, with its tick-boxes. Split presentation out of Units, Servers and Scheduled versions to stay within their existing file caps. Reports, grids and pickers stay as they are.

Refresh against #5898 once landed. Capture before/after in en/es, light/dark, 390/1440, with phone menus open or chevrons visible. Check P1–P4 for fit, the 34 px text inset, controls in view and matching wide pictures. Send to Lane P before READY.

**Watcher clearance (14 Dec, 01:21).** The Servers role may wrap to give its address room. Use the existing neutral badge for This box at both widths. Reuse the wide Themes colour dots on the phone row. Retake the pictures for Lane P.

**Design rule change:** Add these five lists to List rows under the existing 48 rem table-width rule. Servers uses the shared grey This box badge at every width, as Themes does for Built in. On a phone, the box address is bold and the role sits at the end, wrapping when it needs more room. This box and copy details go under the address. Translations puts the Main language and Required in … badges under the name before the missing count. Themes shows its three colours before the detail badges and puts In use at the end.

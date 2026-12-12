# A2001 keyboard focus rings

A tap or mouse click activates a control without leaving a focus ring. Tab and keyboard navigation show where focus is. Apply this across the till, dashboard and setup after the shared Discount sheet fix in [#5745](https://github.com/clintongormley/waitron/pull/5745) lands. The owner's 11 Dec 12:16 words were “dropping the focus ring here should apply everywhere” (Lane E `questions.md`, 12:16; scope in `queue.md`, A2001).

**Current design**

- Till sent-dish and Discount sheets use phones 2–5 in `2026-12-01-sent-dish-sheets`, approved 1 Dec, and the matching [sent-dish sheet spec](../specs/2026-12-01-till-sent-dish-sheets-design.md). The 8 Dec Choosing one decision and the owner's 11 Dec focus decision apply to the Discount bar. Dashboard profile controls use frames `caps`, `equip`, `list`, `kitchen` and the [device profiles spec](../specs/2026-12-04-a1849-device-profiles-redesign-design.md), approved 4 Dec. Phone rows follow the approved 7 Dec shared rows in [Current drawings](../../../DESIGN.md#current-drawings). Setup pages without an entry use the main checkout's layout, as the owner decided on 7 Dec.
- Follow [DESIGN.md](../../../DESIGN.md) Inputs / Fields and the Choosing one, List rows and Pop-ups patterns. Keep the editing line, error, selected and pressed states and the existing ring colour and spacing. Scope the visual change to when the ring appears.

**Pieces used**

- Reuse `packages/ui-core/src/base-styles.ts` and `field-styles.ts` for rings and fields, `wt-button` from `ui-core`, and `wt-segmented-control`, `wt-switch`, `wt-menu-row` and `wt-data-table` from `packages/ui/src/components`. Use `wt-step-sheet.ts`'s focus-transfer handling from #5745 as the example for any other shared transfer that reproduces the problem.

**Build and verify**

1. On the landed base, audit focus outlines, ring-shaped shadows and focus transfers in `packages/{ui,ui-core}/src`, `apps/{till,dashboard,setup}/src`, `packages/*/src/dashboard` and `packages/workforce/src/hours-ui`. A tap opening or advancing a sheet leaves its new focus without a ring. Enter or Space doing the same shows the ring. Check both with the existing browser fixtures and repeat by hand in WebKit. Include a multi-select combobox: a click can leave its list open, while arrow keys must still mark the active option.
2. Start with a failing pointer-ring check in `wt-data-table.filters-sorting.test.ts` and `wt-input.test.ts`. Remove the table search's outer `:focus-within` ring from `wt-data-table-filter-styles.ts` and use the outlined field's own focus border. On invalid fields, `:focus-visible` alone can match a clicked text input. Use one shared way in `ui-core` to suppress the outer ring after pointer down and clear that suppression on key down or blur. Verify the danger line after a click and the ring after Tab away and Shift+Tab back. Keep the system-colour editing cue in forced colours and check it in `wt-input.forced-colors.test.ts`. Fix any other reproduced ring at the shared component or app style that draws it, with a red then green check in its existing suite.
3. Add a shared-control guard alongside the existing CSS scanner in `scripts/no-hardcoded-chrome-views.test.ts`. Check plain `:focus` rules that draw a ring and `:focus-within` rules that use `--wt-focus-ring`, including selectors in lists. Use whole pseudo-class names and allow outline resets and editing cues. Prove the guard by temporarily changing a shared button ring selector to `:focus`, then restore and rerun. Run every changed test file and the existing Discount sheet focused checks.
4. Capture real tap and Tab on a pick-one bar, button, switch and list row in both apps and themes. Use the till's Discount and sent-dish sheets and More menu, and the dashboard's device profiles. Add before-and-after pictures for the table search and invalid field, a WebKit look at the till's focus transfer, and a setup field check. Lane P reviews the pictures. Put `Design rule change: focus rings show for the keyboard only` in the PR and follow the usual finish and landing checks.

Expected size is 40–90 added product lines and 90–140 added test lines, with fewer lines if existing selectors suffice. Keep picture artifacts outside Git.

The watcher cleared this plan at 13:25 on 11 December. Include the standalone box forms by inlining the same import-free field focus helper. Check box pointer and keyboard focus in Chromium and keep the forced-colours editing cue. Cover dashboard module screens, leave selection rings alone, and reuse the CSS template scanner in the root guard.

At 19:57 the watcher cleared extending the same handler to the shared focus ring after Chromium left it on a switch clicked after Tab. Keep the error, selection and refusal markers visible after a click. Check those markers, the switch, and keyboard return before taking the control pictures.

At 21:40 the watcher kept the search field's keyboard border and asked for a typing check. A letter and a space brought the outer ring back on a clicked invalid field. Keep it off while editing and show it on keyboard navigation or control activation. Include the till keypad, Counter cards and Routing cells in the second picture review.

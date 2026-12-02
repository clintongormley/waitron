# A1811 — Tabs, switches and top bars

**Goal.** Staff see one joined pick-one bar across the till, dashboard and setup. They can pick
several allergens or diets with wrapping pills and use the shared heading in My schedule.
[Round 10 decisions and approved frames](../specs/2026-12-02-one-of-each-ui-design.md#round-10--tabs-switches-and-top-bars-a1811).
The owner’s final pill answer is “change the pick several to black” (`f53618627b`).

### PR 1 — Joined bars on the till, in setup and in the Print editor

- Set the `wt-segmented-control.ts` selected fill and ink defaults to `--wt-color-text` and
  `--wt-color-surface`. Remove the dashboard shell override and the `dark` variant used by
  `adjustment-dialog.ts` and `invoice-details-fields.ts`. Keep the existing fill/ink hooks for
  callers that set them. While Calendar still uses `segmented-styles.ts`, change its defaults
  too so removing the dashboard override preserves its existing colours. Check Dining, Theme,
  Hours and Setup Handover on the new defaults. Make `menu-print-editor.ts` options bold.
- Move the simulator outcome, kitchen column/queue and station choices in `tender-pay.ts`,
  `station-queue.ts`, `till-station-screen.ts` and `till-table-order-screen.ts`, and the provider
  radios in `outside-card.ts`, onto `wt-segmented-control`; remove `segmented-control-styles.ts`.
  Keep each pick's current effects, including an explicit re-pick where the old button acted on
  it, and keep the provider default, field disabling and payment payload. Use the same change
  handler for pointer and keyboard. Put `wt-top-bar` in `till-schedule-screen.ts` and route
  `wt-back` through its existing leave check with the same translated destination label.
- Red then green: `wt-segmented-control.test.ts` checks default selected colours in both themes.
  `till-station-screen.test.ts` checks one keyboard station selection reaches the same route and
  queue, `tender-pay.test.ts` keeps its provider and simulation assertions, and the schedule
  accessibility and unsaved suites check the heading and back path. Estimated +155/−205 product,
  +110/−55 tests.

### PR 2 — Calendar, language and theme

- Replace the span and module bars in `calendar-navigation.ts` and `opening-hours-screen.ts`.
  Remove `segmented-styles.ts` and its imports, including `special-day-painter.ts`. Keep the
  current span, date, disabled state and URL behavior. Put `paint-row.ts` and the zone row in
  `painter-zone-picker.ts` onto `wt-choice-tile`, keeping the colour dot, adjacent edit pencil,
  enabled state and paint selection. Remove the zone-specific selected-fill override on the
  remaining joined bar. Keep any selected-zone scroll and focus behavior.
- Rebase the chooser changes onto A1798 PR 1a once it lands. Replace the button layouts in
  `wt-language-chooser.ts` and `theme-choices.ts` with the joined bar, with their `till-shell.ts`
  and `theme-chooser.ts` callers. Leave the menu layout on A1798’s shared pop-up. Keep the existing
  locale and theme events, visible labels and close behavior at the owning menu. Add optional icon
  and accessible label to `SegmentedOption` where the existing theme buttons need them.
- Red then green: `opening-hours-screen.test.ts` checks the Calendar switch and preserved date;
  `special-day-painter.paint.test.ts` checks apply and edit separately; `wt-language-chooser.test.ts`
  and `theme-choices.test.ts` check the new radio names and one selection per action. Run the
  sibling accessibility suites and the till and dashboard menu tests. Estimated +190/−230 product,
  +105/−65 tests.

### PR 3 — Nutrition and diet pills

- Add `wt-pill-group.ts` to `@waitron/ui` with a named group and a wrapping slot for native toggle
  buttons. Share the pill layout and paint there so the product editor retains its field names,
  errors, focus and handlers, and the till retains its existing filters, kinds step and Back.
  Use `aria-pressed` for each option. In `product-nutrition-picker.ts` and `diet-filter.ts`, put
  the tick before the name for selected pills. Paint explicit picks with the joined bar's chosen
  colours and derived picks with neutral `--wt-color-surface-sunken` and readable text, with the
  source hint where present. Keep the dashed none option and the indented dashboard kinds rows.
  Apply the pressed colours to Select days in `calendar-selection.ts` and `wt-help-switch.ts`.
- Red then green: new sibling pill tests check the native pressed/disabled interaction, wrap and
  token painting, plus axe in light and dark for off, on, derived and disabled. Keep nutrition’s
  inheritance and validation cases and the till filter’s include, exclude, kinds and Back cases.
- Add the scoped measure-3 check in `scripts/choice-controls.test.ts`. Reuse the repository’s
  source walk and match literal repeated `<button aria-pressed>` templates inside choice groups
  outside shared pieces. Pin remaining known groups by file and scope, and document that the
  check cannot infer a group from dynamic markup or judge its purpose. Prove it with a temporary
  added illegal group. Estimated +175/−105 product, +140/−55 tests, including the guard.

Each PR updates its part of `docs/developers/design-system.md` and the shared catalogue where
needed. Remove the A1811 row in `docs/backlog.md` with the last slice. For each PR, compare every
changed place in both themes and at phone width where it changes, with the round’s frames. Send
pictures to Lane P for its read and wait for the owner’s visual OK before landing with green CI.
The existing page tabs, filter tags, Find a bill chips and till redesign frames keep their roles.

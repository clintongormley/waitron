# A1811 — Tabs, switches and top bars

**Goal.** Staff see one joined pick-one bar across the till, dashboard and setup. They can pick
several allergens or diets with wrapping pills and use the shared heading in My schedule.
[Round 10 decisions and frames](../specs/2026-12-02-one-of-each-ui-design.md#round-10--tabs-switches-and-top-bars-a1811).
The owner’s final pill answer is “change the pick several to black” (`f53618627b`).

### PR 1a — Shared colours, card choices and My schedule

- Set `wt-segmented-control.ts` defaults to text fill and surface ink. Remove the dashboard shell
  override and `dark` variant. Keep larger type via `::part(button)` in `adjustment-dialog.ts`
  and `invoice-details-fields.ts`. Keep the fill and ink hooks, and mirror the defaults in
  `segmented-styles.ts` until PR 2. Check Dining, Theme, Hours and Setup Handover on the defaults.
  Remove the regular-weight override in the Print editor's `menu-online-save.ts`.
- Move the simulator in `tender-pay.ts` and the provider picker in `outside-card.ts` onto the bar.
  Keep the simulator result and draft flags, and `outsideCardValues` for the provider default.
  The branch review dropped the repeat notification because the draft already holds the chosen outcome.
  Use `wt-top-bar` in `till-schedule-screen.ts` and pass `wt-back` through the existing leave check.
- Check the shared colours, paper option weights, card details, draft tracking, and the schedule’s
  centred title, Back and leave question. Estimated 210 product lines and 240 test lines changed.

### PR 1b — Station picker and kitchen tabs

- Move `till-station-screen.ts` onto the bar. Add opt-in manual activation so station arrows move
  focus and Enter, Space or click selects once, without an extra history entry or queue load.
- Move `station-queue.ts` onto the bar. Add an optional accessible label and attention part for
  the translated count and late status. Style the part with the current late underline. Expose
  focus by option value so the board restores focus when columns disappear or the layout switches.
  Check that labels, counts and tap targets fit at 390 px. Drop `segmented-control-styles.ts` and
  its dead `till-table-order-screen.ts` import.
- Check arrow focus without selection once in `wt-segmented-control.test.ts`; station tests check
  manual activation is enabled and one choice updates history and loads its queue. Check counts
  and focus across layouts in `station-queue.test.ts`. Estimated 210 product and 120 test lines changed.

### PR 2 — Calendar and painter

- Replace the span and module bars in `calendar-navigation.ts` and `opening-hours-screen.ts`.
  Remove `segmented-styles.ts` and its imports, including `special-day-painter.ts`. Keep the
  current span, date, disabled state and URL behavior. Put `paint-row.ts` and the zone row in
  `painter-zone-picker.ts` onto `wt-choice-tile`. Supply a leading slot for the dot and keep the
  edit pencil beside the tile. Keep the department's neutral selected fill when a zone is the
  active brush, so the two rows do not both look chosen. Keep re-picks, scrolling and focus.
  Reconcile A1809's colour work on these two files at rebase.
- Red then green in `opening-hours-screen.test.ts` for keyboard switch and preserved date, and
  `special-day-painter.paint.test.ts` for owner, zone, paint and edit. Run sibling accessibility
  suites. Estimated +125/−160 product, +85/−45 tests.

### PR 3 — Nutrition and diet pills

- Share one `togglePill` template and its styles in `@waitron/ui`, following `themeChoices`.
  Both screens get wrapping named groups of native `aria-pressed` buttons. Keeping the buttons
  in the caller's root lets `product-nutrition-picker.ts` keep its error IDs, native disabled
  state and `focusField`. The template owns the icon, tick and hint. The existing choice tile
  already uses the selected colours, but its shadow button cannot use the picker’s error IDs.
- Keep nutrition field names, inherited state, the dashed none option and indented kinds. Keep
  `diet-filter.ts`'s existing filters, kinds step and Back. Explicit picks use the joined bar’s
  colours. Derived and inherited selections use a neutral 8% text and 92% surface blend with a
  tick and the existing “· from Vegan” hint where present. Keep disabled picks in that state
  readable. Give Select days in `calendar-selection.ts` the pressed colours and a decorative
  tick. Keep Help's icon and give `wt-help-switch.ts` the pressed colours.
- Red then green in a sibling `toggle-pill.test.ts` and `.a11y.test.ts` for off, on, derived and
  disabled in both themes, including wrap, tokens and contrast. In each existing caller suite,
  keep its own filter and field-validation assertions. Add `togglePill` to the shared pieces list. Estimated +130/−100 product, +125/−45 tests.

### PR 4 — Language and theme, once A1798 PR 1a lands

- Move the button layouts in `wt-language-chooser.ts` and `theme-choices.ts` to the joined bar.
  Reuse the till Settings' text-only theme choices for `theme-chooser.ts`, `till-shell.ts` and
  the dashboard account menu. Show the icons removed from the dashboard account menu and till shell
  in the PR pictures and state the change in the PR. Keep the pop-up layout on A1798’s piece. Use manual activation for
  language. Preserve each menu's close and focus behavior on committed selection in its owner,
  since the shared control stops the original click. Keep the locale and theme events.
- Red then green in `wt-language-chooser.test.ts`, `theme-choices.test.ts`, the till device-zones
  and dashboard theme suites for named radios, manual activation where used,
  one committed change and focus restoration where the menu closes. Run sibling accessibility suites.
- Add the round’s small source check in `scripts/choice-controls.test.ts`. Reuse the source walk
  and list the product files that still use literal grouped pressed buttons. Reject a new such
  file or a listed file that no longer has the group. Prove the new-file check with an extra group. Document that it misses dynamic markup
  and groups added to an already listed file. Estimated +65/−110 product, +105/−55 tests.

Update each part of the design system and shared catalogue where needed. Remove A1811 from
`docs/backlog.md` with the last slice. For every PR, compare changed places in light and dark
and at changed phone widths with the approved frames. Lane P reads the pictures, then the owner’s
visual OK and current-head green CI allow landing. Page tabs, filter tags, Find a bill chips and
pick-one surfaces outside the round's scope keep their existing controls.

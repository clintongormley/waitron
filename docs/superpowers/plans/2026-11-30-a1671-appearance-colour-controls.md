# A1671 slice 3 · Appearance colour controls and slider marks

[Appearance design](../specs/2026-11-29-appearance-design.md), §§4c, 4d (mistyped code), 4g, 4i and 6.
The owner answered “y” to “Is this the look to write up and queue?” after seeing f1–f10, in waitron-39
around 16:52 CET on 29 November. The relay is `desk/approvals/a1671-appearance-owner-words.md`.
The watcher’s 17:06 ruling keeps the slider’s teal and includes pictures of every affected editor.
The build plan awaits watcher clearance.

You can choose a named colour on a 44 px target, see which colour the preview is using while you fix
a mistyped code, and read the text-size steps. Reuse the shared dashboard colour fields, the existing
Look draft and preview, and the native range inside `wt-slider`. Allow 180–240 product lines and
100–150 test lines, plus guides. Stored settings, palette values, readability calculations and slider
behaviour stay as they are. The backlog has no A1671 entry.

- [ ] **Colour controls.** In `apps/dashboard/src/widgets/color-field.test.ts`, first measure all 24
  swatches and both kinds of custom well and check the no-colour button’s minimum height and width.
  Check all 24 accessible names against the hue and shade in English and Spanish. Check the hover/focus
  label and keep the selected and focus rings distinguishable. In `color-field.ts`, match the locale keys in
  `apps/dashboard/src/i18n/strings.ts` to the fixed `CATEGORY_PALETTE` hues and tones. Use one name for the
  radio and its visible label, keeping the latter out of the accessibility tree. Paint the swatch inside the
  `--wt-tap-min` target with `--wt-space-1` inset. Keep two four-hue groups with no gap when side by side and
  space between them when wrapped. Grow the no-colour choice and the native wells in both renderers to
  `--wt-tap-min`. Keep the existing custom picker and selection events. Update the existing paint assertion
  to check the inset colour. Run the existing Advanced and customer-menu style picker tests against those sizes.
- [ ] **Mistyped brand code.** In `apps/dashboard/src/screens/look-card.test.ts`, pick `#ededab`, check the
  warning, then type `#12zz`. Before Save, expect the striped well, hidden brand warnings and shade fixes,
  the note “Showing #ededab until the colour code is complete” and the last whole colour in the preview.
  Extend the existing Save and correction case to preserve its validation timing. In `look-card.ts`, derive
  the state with `codeInvalid(draft)` and use `draft.choices.brandColor`, or Waitron’s light primary when it
  is null, for the note. Pass only the well’s invalid display state to `colorField` and the note to
  `apps/dashboard/src/widgets/theme-preview.ts`. Dim the sample panels while the note shows. Use a brand-only
  error key for f5’s “Or pick a colour above”, since Advanced’s code fields share the current error key and
  have no palette. Keep the existing first-Save error and focus behaviour. Remove `size="sm"` from `brand-fix-*`
  and `pick-dark`. Exercise the valid and submitted invalid states in `look-card.a11y.test.ts` in both themes.
- [ ] **Slider marks.** In `packages/ui/src/components/wt-slider.test.ts`, first check that opting in renders
  one formatted, `aria-hidden` label under each existing mark, spaced under its thumb position, with marks-only
  callers still drawing ticks alone. Add `mark-labels` to `wt-slider.ts`, using the existing `format` with a
  mark context so the Look card can draw 100, 105, 110, 115, 120, 125, 130 and keep the current value as a
  locale-formatted percentage. Check those exact labels in `look-card.test.ts`. Extend `wt-slider.a11y.test.ts`
  for labelled marks in both themes. Keep the existing native input, value announcement and track paint.
- [ ] **Guides and proof.** Update `apps/server/src/guide/{en,es}/appearance.md` for the swatch names and preview
  note, keeping the anchors. Update the shared colour field, Appearance and `wt-slider` entries in
  `docs/developers/design-system.md`. Observe each new test fail for its intended reason before implementation,
  then run the affected suites, Dashboard and UI typechecks, `apps/server/src/guide-content.test.ts` and
  `scripts/guide-links.test.ts`. Picture f2–f5 and f9 at 1440 and 390 in both themes, including the error before
  and after Save. Picture product, category, section and include-folder forms, customer menu Style and theme
  Advanced in both themes and widths. Name the first-Save timing, the teal track and the toolbar row below the
  Themes heading in the PR comparison. Send the pictures to Lane P, then get the owner’s visual decision.

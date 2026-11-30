# A1671 slice 3 · Appearance colour controls and slider marks

[Appearance design](../specs/2026-11-29-appearance-design.md), §§4c, 4d (mistyped code), 4g, 4i and 6.
The owner answered “y” to “Is this the look to write up and queue?” after seeing f1–f10, in waitron-39
around 16:52 CET on 29 November. The relay is `desk/approvals/a1671-appearance-owner-words.md`.
The watcher’s 17:06 ruling keeps the slider’s teal and includes pictures of every affected editor.
Claude reviewed the plan at `d4dc7ce5dd`. The watcher cleared it on 30 November at 00:44 CET,
with product +180–240 and tests +100–150.

You can choose a named colour on a 44 px target, see which colour the preview is using while you fix
a mistyped code, and read the text-size steps. Reuse the shared dashboard palette field, the Look draft
and preview, and the native range inside `wt-slider`. Scope is presentation, feedback and guides.
Allow 180–240 product lines and 100–150 test lines, plus guides. The backlog has no A1671 entry.

The watcher cleared three changes from the spec. The chosen palette ring uses text colour (§4c).
Only the brand-code error suggests picking a swatch (§4d). `markFormat` formats the step labels,
while `format` keeps the slider’s current value as a percentage (§4g). At 01:43 CET the watcher
cleared a reserved line above the palette. This moves the name away from f2’s individual swatches
so every target remains clickable and you can move the pointer onto the name to read it.

- [ ] **Colour controls.** In `apps/dashboard/src/widgets/color-field.test.ts`, first measure all 24
  swatches, the Custom well and the Waitron’s choice. Check each swatch’s accessible name against the
  corresponding colour in English and Spanish, including Dark red and Pale yellow. In `color-field.ts`, map
  the fixed `CATEGORY_PALETTE` values to names in `apps/dashboard/src/i18n/strings.ts`. Use the same name for
  the radio and its visible label. Show the label on keyboard focus or when pointed at with a hover-capable
  device. Keep edge labels inside the form. Paint the 36 px inset and its border inside the 44 px target.
  Use f2’s text-colour selection ring with constant border width, and keep the focus outline. Keep the 24
  `data-color` buttons and the two four-hue groups, with vertical space when wrapped. Use `--wt-tap-min`
  for the targets, the Waitron’s choice and the palette’s Custom well. Adapt the existing paint and hex-name
  assertions to check the inset and the word name. Leave the compact palette-free `colourValueField` used
  by Style and Advanced at its current size. See `theme-advanced.test.ts:545` for the 260 px phone row.
- [ ] **Mistyped brand code.** In `apps/dashboard/src/screens/look-card.test.ts`, pick `#ededab`, check the
  warning, then type `#12zz`. Before Save, expect the striped well, hidden brand warnings and shade fixes,
  the note “Showing #ededab until the colour code is complete” and the last whole colour in the preview.
  In `look-card.ts`, derive the state with `codeInvalid(draft)`. While invalid, hide the brand warning, fix
  and undo lines and the aggregate Fix all action, which can otherwise fix the hidden warning. Pass the
  well’s display state to `colorField` and a note naming `draft.choices.brandColor` or “Waitron’s colour” to
  `apps/dashboard/src/widgets/theme-preview.ts`. Test the note and dimmed panels in `theme-preview.test.ts`.
  Keep the first-Save error and focus behaviour. Use a brand-only error key for f5’s “Or pick a colour above”
  at the local validation and server-refusal sites. Update the brand error assertions in `look-card.test.ts`
  and `look-card.themes.test.ts`. The palette-free Advanced fields use their existing copy. Remove `size="sm"`
  from `brand-fix-*` and `pick-dark`. Exercise the label and invalid state in `look-card.a11y.test.ts` in both themes.
- [ ] **Slider marks.** In `packages/ui/src/components/wt-slider.test.ts`, first check that opting in renders
  one formatted, `aria-hidden` label under each existing mark, spaced under its thumb position, with marks-only
  callers still drawing ticks alone. Add optional `markFormat` to `wt-slider.ts`. It enables a separate
  label row under the ticks, sharing their thumb positions and following text direction. Pass `String` from
  Look to draw f2’s 100, 105, 110, 115, 120, 125, 130 while the existing `format` shows the value as a
  localized percentage. Check those labels in `look-card.test.ts`. Extend `wt-slider.a11y.test.ts` for marks
  with labels in both themes. Keep the native range and its spoken percentage.
- [ ] **Guides and proof.** Update `apps/server/src/guide/{en,es}/appearance.md` for the swatch names and preview
  note, keeping the anchors. Update the shared colour field, Appearance and `wt-slider` entries in
  `docs/developers/design-system.md`. Observe each new test fail for its intended reason before implementation,
  then run the affected suites, Dashboard and UI typechecks, `apps/server/src/guide-content.test.ts` and
  `scripts/guide-links.test.ts`. Picture f2–f5 and f9, the product, category, section and include-folder forms,
  customer menu Style and theme Advanced at 1440 and 390 in both themes. Capture both languages
  where the swatch name or preview note is shown, and English for the other forms. For f5 picture the note
  with Save ready and then the field error with Save disabled. Note that f5 combines these moments, the track
  stays teal and the Themes toolbar sits below its heading. Post `READY FOR LANE P` for the Impeccable frame
  review, then get the owner’s visual decision.

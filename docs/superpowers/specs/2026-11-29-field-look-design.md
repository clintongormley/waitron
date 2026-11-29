# Form fields get a lighter look: teal-tinted fill, softer underline, softer and smaller text

Status: chosen by the owner on 2026-11-29 from the mock-ups below. Backlog item A1675.

## 1. Why

The owner: "our fields can look pretty heavy. What would you suggest to make them cleaner and
lighter?" An Impeccable critique of the shared field look on 2026-11-29
(`.impeccable/critique/2026-11-29T16-16-00Z__packages-ui-core-src-field-styles-ts.md` in the main
checkout, not committed) scored it 17 out of 24, weak only on how calm it looks. Two reviewers
worked separately. Both rebuilt the field look in a static page from `fieldStyles` and the token
files, and measured it in Playwright's Chromium; neither drove the real dashboard. What they found:

- Grey field fill covered 55% of the product editor's Details card (a pixel count of the owner's
  screenshot).
- The resting bottom line was the darkest mark in the card: 3.37 : 1 on the fill, about 2.7 times
  the card's own border, repeated under every field.
- Typed text was pure black (`#000000`) at 16px, louder than every other piece of text in the card,
  headings included.
- The automated checker found nothing in the source files (it cannot see inside shadow DOM).

## 2. Decisions (owner, 2026-11-29)

1. **No borders around fields.** The boxed look "makes it appear very busy". Fields stay a filled
   box with a line along the bottom.
2. **A lighter fill with a touch of teal**: `#edf5f8` light, `#24313a` dark.
3. **A teal-grey resting underline that still meets 3 : 1** (option b of three): `#7c9097` light,
   `#647c84` dark. The owner chose it over a pale 1.70 : 1 line once told that the 3 : 1 line is what
   lets a field meet WCAG 2.2's non-text contrast rule (1.4.11), recorded in
   [design-system.md](../../developers/design-system.md) and held by `colors.test.ts`.
4. **The selected field keeps its 2px teal underline and teal label**, as today ("i also like the
   bottom border in teal when the field is selected").
5. **Typed text in the body-text colour**: `#231f20` light, `#eceef2` dark, instead of pure black
   and pure white.
6. **Typed text is 14px with a mouse and 16px on touch screens.** Phones, tablets and the till keep
   16px, because iOS Safari zooms the page when a field's text is under 16px.
7. **Shorter description boxes in the product editor**: two lines instead of three, growing as text
   is typed.
8. **Everywhere**: the dashboard, the till, and every other surface that uses the field primitives.

Unchanged: the 56px field height, the floating label, the 12px gap between fields and 40px between
groups, the error and disabled states (apart from their colours following the new tokens), and the
bordered looks where they are used today: `wt-combobox variant="boxed"` (the till's menu switcher
and attendance correction dialog) and `wt-input variant="outlined"` (the customer menu and the
image library).

## 3. The frames

In `~/waitron-campaign-shared/mockups/2026-11-29-field-look/` (never committed). They are static
pages rebuilt from the field styles, not the real components.

| Picture | Page | Shows |
| --- | --- | --- |
| `1-underlines.png` | `lines.html` | **The chosen look is column b**, light and dark, with the top field selected. Columns a and c are the two underlines not chosen. |
| `2-fill-variants.png` | `variants.html` | Today's look beside the fill and text-size variants the owner chose from. |
| `3-critique-alternatives.png` | — | The critique's alternatives, including the boxed look the owner turned down. |

## 4. How it looks

- **Fill:** `#edf5f8` light, `#24313a` dark. Top corners 8px, bottom straight, as today.
- **Resting underline:** 1px, `#7c9097` light, `#647c84` dark.
- **Selected:** a 2px underline in `--wt-color-primary` and the label in `--wt-color-field-label-focus`,
  as today.
- **Invalid:** a 2px `--wt-color-danger` underline and red label, as today.
- **Disabled:** today's disabled fill and its dashed line, the line drawn in the new underline colour.
- **Typed text:** `--wt-color-text`'s colours, normal weight; 14px (`--wt-font-size-md`) where the
  primary pointer is fine, 16px otherwise; the venue's text-size setting still scales both.
- **Labels:** unchanged, `--wt-color-text-muted`, 12px floated and the body size resting.

Measured contrast of the chosen colours (Python, WCAG formula), all at or above what
`packages/ui-core/src/theme/contrast-rules.ts`'s "field" group asks:

| Pair | Light | Dark |
| --- | --- | --- |
| Underline on fill / surface / raised surface / page | 3.02 / 3.34 / 3.34 / 3.12 | 3.02 / 3.87 / 3.44 / 4.25 |
| Primary (selected underline) on fill | 4.92 | 7.51 |
| Focused label / muted label / typed text / danger on fill | 4.92 / 5.44 / 14.76 / 5.92 | 7.51 / 5.52 / 11.48 / 5.42 |

The 3.02 is tight: round any adjustment towards a darker underline, never lighter.

## 5. What the build changes

- **Tokens** (`packages/ui-core/src/tokens/colors.css`, every block that sets the field tokens):
  `--wt-color-field-fill` and `--wt-color-field-value` take the values above, and a new
  **`--wt-color-field-underline`** carries the resting underline. `--wt-color-field-line` keeps its
  value: the off-switch track, the held kitchen card's border and the floor map use it too
  (`rg -n color-field-line`), and they are out of scope.
- **Field drawing:** every place that draws a field's resting or disabled underline moves to the new
  token: `packages/ui-core/src/field-styles.ts`, `packages/ui/src/components/wt-combobox.ts`, the
  hand-drawn underline in `apps/dashboard/src/screens/floor-plan-table-panel.ts`, and the server's
  string-rendered pages (`apps/server/src/guide-pages.ts`, `apps/server/src/html-page-tokens.ts`).
- **Text size:** `--wt-text-control-font-size` (`packages/ui-core/src/tokens/structure.css`) becomes
  the body size under `(pointer: fine)` and stays as today otherwise. Check every field primitive
  that reads it (input, textarea, combobox, price input, stepper) at both sizes.
- **Venue brand themes** (`packages/ui-core/src/theme/derive.ts`): the field fill's tint target moves
  to match the new defaults (about OKLCH 0.965 / 0.01 light, 0.305 / 0.024 dark), and the new
  underline is derived like the other tinted colours, about OKLCH 0.64 / 0.025 light and
  0.57 / 0.03 dark, toward the venue's hue. The "field" group in `contrast-rules.ts` adds the same
  3 : 1 rules for the new underline that the field line has today, and keeps the field line's.
- **Product editor:** its two description boxes take `rows=2`; `wt-textarea` grows with its content
  where the browser supports it (`field-sizing: content`) and keeps its rows elsewhere.
- **Docs:** `DESIGN.md` (its colour list, Typography's "Control" line, Shapes, Components → Inputs /
  Fields) and its sidecar if tracked; `docs/developers/design-system.md` (the field token table and
  the contrast paragraph's figures).
- **Tests that pin today's values:** the "field tokens" cases in
  `packages/ui-core/src/tokens/colors.test.ts`, the theme fixtures under
  `packages/ui-core/src/theme/__fixtures__/`, the derive and contrast tests, and any field-painting
  test that reads the old hex values.

## 6. Done means

The PR shows the product editor and one till form built with this look, beside column b of
`1-underlines.png`, at 1280 and 390 wide in light and dark, plus a branded venue theme, and passes a
design review against that frame before it lands.

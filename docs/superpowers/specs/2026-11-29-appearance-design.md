# Appearance: say where the look shows, a Save row that never covers the form, swatches you can tap

> Superseded for the colour fields by [2026-12-02-one-of-each-ui-design.md](2026-12-02-one-of-each-ui-design.md) round 9, 2026-12-02.

Status: approved by the owner on 2026-11-29, from the mock-ups described in §3. Item A1671.

## 1. Why

An Impeccable critique of the dashboard's Appearance page on 2026-11-29 scored it 25 out of 40
(`.impeccable/critique/2026-11-29T15-40-41Z__apps-dashboard-src-screens-appearance-screen-ts.md`
in the main checkout, not committed). One reviewer drove the live demo venue in both themes at 1440
and 390 pixels; the other ran the automated checker, which found nothing because it cannot see
inside the page's components, then measured inside them by script. Each point below was checked in
the source:

- **The stuck Save row covers the form.** `wt-form-actions` sticks to the bottom of the window
  (`position: sticky; bottom: 0`, `packages/ui-core/src/components/wt-form-actions.ts`). In the
  Look card, "Use Waitron's look" is a sibling before it in the form's wrapping flex row
  (`look-card.ts`, the `form` and `form > wt-form-actions` rules, and the `use-waitron` button just
  above `<wt-form-actions>` in `render`), and it does not stick. So the stuck row starts partway
  across the form: measured at x 533 while the Colour code box ran from x 456 to 657, and fields,
  section dividers and a row label ("Text on switched-off butto…") show beside or under its left
  end while you scroll.
- **The page never says where the look shows.** The card's note (`appearance.note`) says "Applies
  to the dashboard and every till"; the switch dialog (`appearance.switch_body`) says "Every
  dashboard changes now, and every signed-in till within 15 seconds." The guide
  (`apps/server/src/guide/en/appearance.md`, "Where your logo shows" and "On receipts and invoices")
  lists more: handhelds, the logo on receipts and A4 invoices (reprints included, unless a
  department has its own receipt logo). Tills, handhelds and station screens run the till app,
  which follows the venue's theme (`followVenueTheme`, `apps/till/src/till-app.ts`). Customer menus
  have their own style (`customer_menu.style.*`, `apps/dashboard/src/widgets/menu-customer-style-dialog.ts`),
  and the page does not say so.
- **27 targets under 44 pixels, all in the editor** (measured inside the components). The brand
  swatches are `--wt-space-6` (32 px) square (`.swatch` in `apps/dashboard/src/widgets/color-field.ts`),
  "Waitron's" and the custom colour box are 32 px tall, and the fix button and "Pick a different
  colour for dark screens" are `size="sm"` (`look-card.ts`, `brand-fix-*` and `pick-dark`). A swatch's
  spoken name is its code, such as "#b12525" (`aria-label=${value}` in `color-field.ts`).
- **The preview is not where your eye is.** In a card 900 pixels or wider the editor is two columns,
  1:2 (`look-card.ts`, the `@container (min-width: 900px)` rule); the preview sits at the top of the
  wide one, with empty space under it once you scroll to Text size. On a phone it comes after every
  control.
- **"Theme" means two things.** The venue's theme, and each screen's own "Theme setting … Light,
  Dark or Follow device" in the note, which the account menu shows as Light / Dark / Device
  (`theme.device_short`).
- **Smaller points.** A mistyped colour code leaves the preview, the warning and its fix button on
  the last whole colour. "Fix and save" does not say which shade it uses. The editor shows four
  solid teal fills at once (two chosen segmented options, the slider, Save), and the Themes card's
  "In use" tag is a teal fill (`themes-card.ts`, `part(tag in-use)`). "built in" is lower-case
  (`appearance.built_in`). The column-chooser button floats alone above a one-row table, and the
  row menu opens past the card's right edge. The Text size slider's seven marks are unlabelled.
  The page has no link to its guide (`apps/dashboard/src/help-guide.ts` has no Appearance entry).

## 2. Decisions (owner, 2026-11-29)

1. After the critique: fix the layout first (the Save row and the preview), take on all five main
   issues and the smaller ones inside them, and change shared components where the problem lives
   in one.
2. The look in frames f1 to f10 (§3) is approved: "y" to "Is this the look to write up and queue?".
3. That question named one change beyond this page: the chosen option of a segmented button group
   is drawn in the text colour, not teal, **across the dashboard**. The till
   (`apps/till/src/widgets/dining-choice.ts`, `adjustment-dialog.ts`, `invoice-details-fields.ts`,
   `apps/till/src/screens/till-hours-screen.ts`) and the setup page
   (`apps/setup/src/screens/handover-screen.ts`) also use `wt-segmented-control`; the question did
   not name them, so they keep teal.

## 3. The approved look

The mock-ups are an HTML drawing on the real token values, kept outside the repository as the
convention requires: `~/waitron-campaign-shared/mockups/2026-11-29-appearance/` (`index.html`,
`look.css`, and `f1.png` to `f10.png`). The demo venue has no logo and one theme; "Terrace" in f6 is
illustrative.

**f1, Look read-only, light, 1440.** The Look card lists Theme in use, Logo, Brand colour (chip and
name), Background, Corners and Text size, as today. "Colours set by hand" and "Text set by hand"
show only when something is set. Under a rule, a bold "Shows on" heading and four pills, each a
rounded outline on the page background: "The dashboard", "Tills and handhelds", "Station screens",
"Receipts and invoices: the logo". Under them, one muted sentence: "Each screen chooses Light, Dark
or Device itself, in its account menu. Customer menus have a style of their own: open a menu on
Menus and choose Style.", where "Menus" is a link to the Menus page. Then the guide link, a circled
"?" before "Read more in the guide". The Themes card: "Built in" with a capital B, in its existing
outlined tag; "In use" as a tag filled with the text colour, its words in the surface colour.

**f10, the same at 390.** Labels above values; the pills wrap; nothing else differs.

**f2, editing, scrolled, light, 1440 (f3 the same in dark).**

- The controls column is wide enough for all eight colour families side by side; the preview takes
  the rest.
- The preview (heading "Preview", the muted line "Every screen shows one of these, by its own Light
  or dark setting.", then "Light screens" and "Dark screens" side by side) stays at the top of its
  column while the page scrolls.
- The swatches: each a 44-pixel square target holding a 36-pixel painted colour with small rounded
  corners, so 8 pixels of space show between colours. The chosen one has a 2-pixel ring in the text
  colour around the target. Pointing at one shows its name, such as "Pale yellow", in a small dark
  label above it.
- The custom colour well is 44 pixels square, beside the colour-code field.
- "Pick a different colour for dark screens" is a link-style button 44 pixels tall.
- Background (Neutral, Tinted) and Corners (Square, Standard, Round): the chosen option is filled
  with the text colour, its words in the surface colour; the others as today.
- Text size: the slider, its value at the end, and under each of its seven marks the step's number,
  100 to 130, in small muted text.
- The Save row is stuck to the bottom of the window and spans the card's full inner width, with a
  rule above it and the card's surface behind it: "Use Waitron's look" at its start, then Cancel and
  Save (and "Save as new theme" when editing a theme other than Waitron) at its end. Save is quiet
  and disabled until something changes, as today.

**f4, pale yellow chosen, light.** The chosen swatch is ringed and the custom field shows #ededab. The
amber warning line with its triangle icon, then the fix button "Use #8e8d4f on light screens" at the
default button size (44 pixels), then the dark-screens link-button, 44 pixels tall.

**f5, a mistyped colour code, dark.** The field holds "#12zz" with the error line under it in the
danger colour, and the custom well shows a striped "no colour". Error text: "A colour code is # and
six characters from 0–9 and a–f, like #b12525. Or pick a colour above." The warning and its fix
button are hidden. The preview is faded, and a raised note over its middle reads "Showing #ededab
until the colour code is complete". Save is ready, as today (pressing it shows the error).

**f6, switching theme, light.** "Use Terrace on every screen?" Then "It changes:" and three bullets:
"the dashboard, now"; "signed-in tills, handhelds and station screens, within 15 seconds"; "the logo
on the next receipt or invoice, reprints included". A muted line: "Staff see the change mid-service.
You can put Waitron back in use at any time." Then "Hard to read:" and its list, as today. Footer:
Back at the start, Use it at the end.

**f7, Hard to read, light.** Each line ends by saying what the fix uses: "Brand colour: buttons are
hard to see on light screens. **Fix and save** uses #8e8d4f there." Buttons as today.

**f8, editing on a phone, light, 390.** The preview comes first, under the card's opening line: its
heading and muted line, then a segmented choice "Light screens | Dark screens", then the one
version chosen. Then Logo, Brand colour and the rest. The opening line reads "Theme in use: Waitron.
Saving changes every screen, and the logo on the next receipt."

**f9, phone scrolled to the swatches, dark.** The swatches wrap as two blocks of four colour
families, each family's three shades in one column (red, orange, yellow, green; then teal, blue,
violet, magenta), as `color-field.ts` already wraps them. "Use Waitron's look" stays on its own row
above the stuck Save row, as today (at phone width the stuck row already spans the card).

## 4. What changes

### 4a. The Save row and the preview (`look-card.ts`, `theme-preview.ts`)

- Put "Use Waitron's look" inside `wt-form-actions`, at its start, so the stuck row spans the card.
  Check what `wt-form-actions` offers for a leading action before adding to it; if it needs a
  start slot, add it to the shared component (its tests and design-system.md's entry with it).
  At narrow widths, where four buttons do not fit one row, keep it on its own row above, as today.
- In the two-column layout, the preview column's content is `position: sticky` at the top of the
  scrolling area, so it stays in view; at one column it is not sticky.
- Widen the controls column so the 8 × 3 swatch matrix fits on one band (§4c); the preview column
  takes the rest.
- At one column, the preview comes before the controls and shows one version at a time, with a
  `wt-segmented-control` choosing "Light screens" or "Dark screens" (it starts on the dashboard's
  own light or dark). Rename the side-by-side labels to "Light screens" and "Dark screens".

### 4b. Where it shows (wording)

- Read-only Look card: the "Shows on" block of f1 replaces `appearance.note`. The Menus link opens
  the Menus page.
- Editor's opening line (`appearance.editing_in_use`): "Theme in use: {name}. Saving changes every
  screen, and the logo on the next receipt." `appearance.preview_hint`: "Every screen shows one of
  these, by its own Light or dark setting."
- Switch dialog (`appearance.switch_body`) as f6.
- Every string in English and Spanish (`apps/dashboard/src/i18n/strings.ts`); the Spanish uses the
  terms the dashboard already uses for tills, handhelds and station screens.
- The pill words and the receipt claim must stay true to the code: before writing them, confirm in
  the till app which device kinds follow the theme, and in the receipt and invoice renderers that
  the theme's logo prints when the department has none (the guide says so; check it).

### 4c. Swatches and small buttons (shared colour field, `apps/dashboard/src/widgets/color-field.ts`)

The colour field is used by the product editor, category forms, include-folder and section forms,
the customer menu style dialog and theme Advanced as well as here; the change reaches all of them,
which is the owner's choice (§2.1). Look at each in both themes.

- Each swatch button is `--wt-tap-min` square with its colour painted inset by `--wt-space-1`, and no
  gap between buttons. The chosen ring keeps `--wt-selected-ring`. The "Waitron's" choice and the
  custom colour well are `--wt-tap-min` tall.
- Each palette colour has a name in words, used as the button's accessible name and shown on
  pointing: "Dark red", "Red", "Pale red", and so on through orange, yellow, green, teal, blue, violet
  and magenta (the hue order and dark, mid, pale tone order in `CATEGORY_PALETTE`,
  `packages/ui/src/category-color.ts`). Spanish names in the Spanish strings. A custom colour keeps
  its code.
- In the Look card: the fix buttons (`brand-fix-*`) and `pick-dark` use the default size.

### 4d. A mistyped code, and Hard to read (`look-card.ts`)

- While the brand colour code does not parse (`codeInvalid`), hide that colour's warning and fix
  button, and fade the preview with the note of f5 naming the last whole colour. The error text
  `appearance.bad_code` becomes f5's.
- Hard to read: each line that has a fix ends with what Fix and save uses (f7).

### 4e. Less teal

- Dashboard segmented groups draw the chosen option in the text colour with surface-coloured words,
  the look `variant="dark"` already gives (`wt-segmented-control`, design-system.md's entry). Do it
  so every segmented group the dashboard draws, including those from packages (`adjustments`'s
  reasons screen, `staffing`'s painter), takes it and the till's and setup's do not: for example a
  custom property for the chosen fill and words, defaulting to the primary colours, set by the
  dashboard app. Tests: one dashboard group and one till group, each painting its chosen option, by
  computed colour.
- The preview's own "Light | Dark" sample (`theme-preview.ts`) follows, since it shows the dashboard.
- Themes card: "In use" tag filled with `--wt-color-text`, words `--wt-color-surface`.

### 4f. Themes card (`themes-card.ts`)

- `appearance.built_in`: "Built in" (Spanish to match).
- Add theme moves into the table's `toolbar-end` slot, so it and the Customise columns button share
  one row (f1 draws them on the heading's line; the table's toolbar puts them on the row under it).
- The row menu opens inside the card. Find why it overflows (it is the shared table's or menu's
  placement) and fix it there.

### 4g. Text size marks (`packages/ui/src/components/wt-slider.ts`)

- Add an option to label each mark with its value through the slider's `format`, drawn under the
  mark in `--wt-font-size-sm`, `--wt-color-text-muted`, hidden from assistive technology like the
  marks. Use it for Text size. Its tests and design-system.md's `wt-slider` entry with it.

### 4h. Help

- Add `"appearance.look": { page: "appearance", section: "look" }` to `GUIDE_LINKS` and draw the f1
  guide link from it.

### 4i. Guides and the design contract

- `apps/server/src/guide/en/appearance.md` and its Spanish twin: "See the look in use" (the Shows on
  block replaces the note's sentence; the two set-by-hand rows show only when set), "Put a theme in
  use" (what the question now lists), "When a colour is hard to read" (the fix names its shade; a
  mistyped code), and the swatch names where colours are chosen. Keep every section id.
- `docs/developers/design-system.md`: the `wt-segmented-control` entry (the dashboard's chosen
  colour), `wt-slider` (mark labels), the colour field's swatch size and names, and the Appearance
  section's description of the Look card.

## 5. Not changing

- What a theme stores, how colours are worked out, and the readability rules.
- Cancel throwing away every edit without asking (deliberate, per the guide).
- Segmented groups on the till and the setup page (§2.3).
- The customer menu's own style.

## 6. How to build it

Three slices for lane D, each with screenshots in its PR beside the matching frame, in both themes
at 1440 and 390 pixels, and an `impeccable:impeccable-finish-reviewer` pass against the frames
before landing. Slice 1 first; 2 and 3 after it, in either order.

1. **Layout and teal (§4a, §4e).** Tests: the stuck row's left edge equals the card's content edge
   while the form scrolls, at 1440 (measured by `getBoundingClientRect`); the preview's top stays
   within the scrolling area's top while the controls scroll at 1440, and is not sticky at 390; at
   390 the preview comes before Logo and shows one version, switched by its segmented choice; the
   dashboard and till segmented cases of §4e. Look at every dashboard screen with a segmented group
   in both themes.
2. **Wording, help and guides (§4b, §4d's Hard to read part, §4f, §4h, §4i).** Tests: the read-only
   card shows the Shows on block and hides the set-by-hand rows when none are set and shows them
   when one is; the switch dialog's lines; Hard to read names the shade; the guide link's href;
   `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts` pass; the row menu stays
   inside the card at 1440.
3. **Colour field, mistyped code, slider marks (§4c, §4d's code part, §4g).** Tests: every swatch,
   the Waitron's choice and the custom well are at least 44 × 44 by measured box; each swatch's
   accessible name is its word name in English and Spanish; a mistyped code hides the warning and
   shows the preview note naming the last whole colour; the slider's mark labels, and that they are
   hidden from assistive technology. The axe tests cover the colour field and the slider in both
   themes.

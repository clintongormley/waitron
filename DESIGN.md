---
name: Waitron
description: Restaurant point of sale, kitchen and back office, self-hosted on a box in the venue.
colors:
  waitron-teal: "#007392"
  waitron-teal-hover: "#09607a"
  waitron-teal-disabled: "#7acae9"
  sky: "#71cfeb"
  sky-hover: "#8ae2fd"
  on-teal: "#ffffff"
  on-sky: "#001016"
  page: "#f7f7f8"
  surface: "#ffffff"
  surface-lifted: "#d2effb"
  surface-sunken: "#d6d9e0"
  ink: "#231f20"
  ink-muted: "#626366"
  hairline: "#d6d9e0"
  field-fill: "#edf5f8"
  field-underline: "#7c9097"
  field-line: "#7d8390"
  field-value: "#231f20"
  danger: "#b3261e"
  danger-hover: "#9a1f18"
  success: "#1a7f5a"
  warning: "#8a5300"
  highlight: "#fff3b0"
  badge-neutral-tint: "#e8eaef"
  night-page: "#101216"
  night-surface: "#191c22"
  night-surface-raised: "#22262e"
  night-ink: "#eceef2"
  night-ink-muted: "#a1a7b3"
  night-hairline: "#333945"
  night-field-fill: "#24313a"
  night-field-underline: "#647c84"
  night-field-line: "#7a8291"
  night-field-value: "#eceef2"
  night-danger: "#ff7f73"
  night-success: "#4ac08d"
  night-warning: "#f2b24c"
  table-free: "#dff3e8"
  table-seated: "#1f6feb"
  table-bill: "#7e3fb8"
  table-reserved: "#fde7c8"
  table-calm: "#e4ecfb"
typography:
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  control:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "max(1rem, 1em, 0.875rem)"
    fontWeight: 400
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    letterSpacing: "0.04em"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
  customer-menu:
    fontFamily: "Waitron Menu Noto Sans"
rounded:
  sm: "4px"
  md: "8px"
  lg: "16px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
components:
  button-primary:
    backgroundColor: "{colors.waitron-teal}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.waitron-teal-hover}"
    textColor: "{colors.on-teal}"
  button-primary-disabled:
    backgroundColor: "{colors.waitron-teal-disabled}"
    textColor: "{colors.on-teal}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "44px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "44px"
  button-danger-hover:
    backgroundColor: "{colors.danger-hover}"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "16px"
  field:
    backgroundColor: "{colors.field-fill}"
    textColor: "{colors.field-value}"
    rounded: "{rounded.md}"
    height: "56px"
  lozenge:
    backgroundColor: "{colors.badge-neutral-tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    padding: "4px 8px"
  table-token:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "12px"
---

# Design System: Waitron

This file is the rulebook for anything a person sees (owner, 2026-12-07). Where
[docs/developers/design-system.md](docs/developers/design-system.md), the
[shared pieces list](docs/developers/shared-pieces.md) or a spec disagrees with it, this file wins;
design-system.md says how to use each shared component in code.

- **Build from the Current drawings.** Each screen is built from the frames its entry names, never
  from an older spec or from what `main` shows today.
- **One way per kind.** Each kind of thing a person reads is written as Formats says, and each
  repeated piece is drawn by the shared component Patterns names. A screen that shows one kind of
  thing two ways (two date styles, two steppers, two banners) is not finished.
- **Rules replace rules.** An owner-approved new look changes its rule here in place and deletes the
  rule it replaces. This file holds no history; the commit message does. Each rule names the owner
  decision it rests on.
- **Who edits it.** Only the design-review lane (lane P) edits this file (owner, 7 Dec 2026,
  "Impeccable needs to be involved with pruning that document, keeping it up to date, and setting
  the rules"). A pull request that changes how something looks writes one `Design rule change:` line
  in its description for each rule it adds or replaces; lane P writes it in here once the owner
  approves the look. A pull request that adds, changes or deletes a shared piece updates its entries
  in the shared pieces list and design-system.md itself; lane P prunes and rewords them (watcher,
  7 Dec 2026 19:05).
- **UNDECIDED** marks a kind where today's screens disagree and the owner has not picked; the item
  named beside it carries the question.

The token values come from `packages/ui-core/src/tokens/colors.css` and
`packages/ui-core/src/tokens/structure.css`; code reads the `--wt-*` custom properties, never the
hex values written here.

## Overview

**Creative North Star: "The Quiet Pass"**

A kitchen pass in good order: everything in its place, nothing shouting, and only what needs
attention lights up. Waitron's screens are calm grey and white surfaces with plain type, so
that the few things carrying colour, such as the one action to take, a table waiting for its bill
or a dish running late, are seen at a glance by someone who is not looking carefully.

The mood is calm, plain and dependable. Density follows the device: the till and station screens
use large touch targets and big, glanceable status marks; the dashboard is a quieter, denser
working space of tables, cards and forms. The venue's own logo, colours and text settings fill
the frame through Appearance, so Waitron's own identity stays in the background.

**Key Characteristics:**

- One accent, Waitron Teal, for the action to take, the current place and focus.
- Strong colour reserved for meaning: table states and warnings, and the colours a venue picks for
  prep stations, calendar entries and products.
- The device's system font unless a venue's Appearance picks serif or uploads a font; hierarchy
  from size and weight, not from typefaces.
- Thin hairline borders do most of the separating; dialogs, menus, dropdowns, tooltips and toasts
  carry a shadow.
- Light and dark themes are equal citizens, each with its own tuned values.
- Tap targets are at least 44 by 44 pixels, apart from the exceptions the contract lists under
  `--wt-tap-min`.

## Colors

A cool neutral ground with a single teal accent taken from the Waitron logo, and a separate,
deliberately wide set of status colours that only ever mean something.

### Primary

- **Waitron Teal** (`waitron-teal`): the main action's fill (Pay, Continue),
  focus rings, a focused field's bottom line, the selected item's edge in navigation and tabs.
  Text in the brand colour uses the separate primary-text token, which happens to share the value
  today, so that a venue theme can tune the two apart.
- **Sky** (`sky`): Waitron Teal's role on dark screens. It is the logo's second colour, and on a
  dark ground it carries the accent with dark text on top (`on-sky`).

### Neutral

- **Page** (`page`): the ground every screen sits on.
- **Surface** (`surface`): cards, banners, secondary buttons, table tokens.
- **Surface lifted** (`surface-lifted`): a pale teal wash for things like an active row, a chosen
  portion or the order preview. Dashboard list drag copies use the regular surface. Dragged
  shortcut tiles keep their own colours.
- **Surface sunken** (`surface-sunken`): wells and tracks set into a surface.
- **Ink** (`ink`) and **Ink muted** (`ink-muted`): body text, and labels, hints and resting
  navigation items.
- **Hairline** (`hairline`): borders and dividers.
- **Field fill** (`field-fill`) tints the box. **Field underline** (`field-underline`) marks its
  bottom edge and **Field value** (`field-value`) paints the typed text.
- **Field line** (`field-line`) paints switch tracks and shared edges such as the held kitchen
  card border.
- The `night-*` values are the dark theme's counterparts of the roles they name.

### Status

- **Danger** (`danger`), **Success** (`success`), **Warning** (`warning`): refusals and
  destructive actions, done and ready states, and things running late. Each has a dark-theme
  counterpart; danger and warning also have a dimmed shade their pulses fade to.
- **Table states**: free (`table-free`, pale green), seated (`table-seated`, strong blue), bill
  asked (`table-bill`, purple), reserved (`table-reserved`, pale amber), and a calm fill
  (`table-calm`) for the floor map. Each has its own text colour in the token file.
- **The palette family**: named colours (red to grey) that staff pick for calendar entries, and,
  for each but grey, a pale fill and a strong dot for prep stations, all with tuned dark versions.
  They live only in `colors.css`; never use them as decoration.
- **Highlight** (`highlight`): a soft yellow that marks found text in the guide and a highlighted
  cell in a grid.

### Named Rules

**The One Teal Rule.** Waitron Teal marks the thing to do or the place you are, and nothing else.
A screen with several teal-filled buttons has lost its one signal.

**The Colour Means Something Rule.** Never use a status colour (danger, success, warning or a
table state) as decoration: a status colour used for decoration teaches staff to ignore it.

**The Paired Colour Rule.** The accent, status, table-state and calendar palette fills each come
with their own text colour in the token file (`on-*`). Prep-station fills take ordinary body text,
and a colour that is data, such as a category's colour on a till tile, takes black or white text,
whichever reads better.

## Typography

**Body Font:** the device's system font (`system-ui`, then `-apple-system`, `Segoe UI`,
sans-serif), unless a venue's Appearance picks serif (`ui-serif`, then Georgia, Times New Roman)
or uploads a font. The upload is one WOFF2 file per theme, up to 262 kB, chosen under Advanced →
Text → Typeface. While that theme is in use, its font reaches every screen, including through
remote access, and the device's font shows until the file arrives; a saved font that fails to
arrive shows no refusal and the device's font stays. The browser draws any weight the file does
not hold from it.

**Mono Font:** `ui-monospace`, then SF Mono, Menlo, Consolas

Customer menu styles offer Noto Sans (`Waitron Menu Noto Sans`) for headings and body text
independently.

**Character:** One familiar typeface, by default the one the device already uses, so screens feel
native and read at once. On the dashboard, hierarchy comes from four sizes and three weights; the
till has five sizes plus its money figures (below). The kitchen card has
larger sizes and weights of its own (Patterns, "The kitchen card").

### Hierarchy

- **Title** (600, 1.375rem): a page's own heading.
- **Headline** (600, 1.125rem): dialog headings, setup's section headings, large till buttons,
  a table token's name and the till's search group headings.
- **Body** (400, 0.875rem): running text on the dashboard. A field value's weight follows the
  contract's "Typography roles" table.
- **Control** (400): text inside fields starts at 14px with a mouse and 16px on touch at the
  normal browser size. It follows larger inherited or venue text.
- **Label** (600, 0.75rem, uppercase with 0.04em spacing for group labels): group labels; field
  labels use the same size at normal weight in muted ink.
- **A fact shown as text** has a muted label in normal weight and its value in bold body text; on a
  settings card they stand side by side, and one above the other on a phone (no owner decision
  recorded).
- **On the till**, hierarchy comes from five sizes and three weights, plus the money figures.
  Label 12: group labels, map captions, small lines. Body 14: running text, the line under a name,
  a menu or list row that holds only its label, every price on a tile or an order row (new and
  sent), Bills' hint and the strip over its list, Paid's rows, "Change to give", the seat
  sheet's labels. Control 16: a full-size button, including
  every till window's and sheet's buttons (52 px tall) and the foot buttons on Pay and Paid; text in
  a field, typed or chosen; a name that heads a tile or row (dish names, menu tile names on Counter
  and table orders at every width, counted ones included, the menu path, Bills' row heading and its amount, the ways to pay, Cash's amount tiles, the
  menu switcher, the zone box); an order row's quantity, new or sent; the heading of a failed-load or connection panel ("Can't reach the box.", "[thing] could not be loaded."). Headline 18: a screen's title,
  a sheet's own title, a table's name on the map. Title 22.
  On a table's or a Counter order's totals, and above a bill's payments (Patterns), the last line, Still to
  pay or Overpaid, is 22, label and amount alike; Total, Discount, Tip and Paid are 14 (owner, 20 Dec 2026,
  A1988-2, #6562; Discount, Tip and the lists, see Patterns). Pay's own breakdown and
  the "Still to pay at this table" line stay 14. Kept for money only: Cash's typed amount
  and its € 24, the change to give 26, Paid's amount 30, the centred typed amount (An amount, Cash
  in or out, the float, the drawer count) 40, Pay's amount and Cash's "To pay" 42. On a tablet or
  till a menu column is never narrower than 100 px for each 14 px of name size, about 114 px, so a
  one-word name stays whole: four columns at 1024 px and six at 1280 px, as `b6` frame 13 draws
  them. On a phone, a sideways phone and an upright screen up to 900 px, the Counter keeps the same
  minimum. A name too long for two lines ends in "…" and a word is never broken. The table's menu
  on a phone or sideways phone still ends a long one-word name in "…". On
  phone menu tiles the count badge's line is 20 px inside its border, 4 px shorter than the shared
  badge, so its ring clears a 16 px name centred across the whole tile; the wide menu keeps the
  shared badge. Decision: phone sizes, the till spec frame `t1` and `NOTES-start.md` (the menu path,
  line 205), built in #6282; menu tile names centred across the whole tile, order-row quantities at
  16 px and prices at 14 px, the watcher, 17 Dec 2026 02:20 and 03:00, not owner decisions. Menu
  tile names at 16 px as `b6` frame 13 draws them: the owner, 17 Dec 2026, "16 px, as drawn
  (Recommended)", relayed by the watcher at 09:57; matching the Counter and widening the columns,
  the watcher at 15:36 (A1975, #6345). Failed-load and connection panel headings at 16 px: the
  watcher, 17 Dec 2026 22:25 (A1975, #6411), not an owner decision.

Waitron's own weights are 400 (normal), 500 (medium) and 600 (bold), and the sizes above are its
own. A venue's Appearance can set each of the four sizes and each of the three weights (from 400
to 800) itself, and its text-size setting scales all of it.

On the thermal roll (receipts, bills, kitchen tickets, order and bag slips, and the QR labels of
printers and card readers) text is Iosevka Term Bold. A normal character is a 12 × 30 dot cell drawn
at 24 px. A double-size line is 60 dots tall, so an accented capital keeps its accent's top (owner,
merging #6513, 20 Dec 2026; A2130). Large text has smooth edges: every double-size character, and
every digit of the collection number (up to 8 times the normal size), is drawn from the font at its
own size, never enlarged from the small letter (`packages/printing/src/glyphs.ts`, `raster-text.ts`;
owner, 24 Dec 2026 13:01, "Yes, land it (Recommended)"; A2363, #7068). A table's QR label is the
exception: its words are drawn from Noto Sans Bold at the printer's own dots, never enlarged
(`apps/server/src/table-label.ts`; owner, 26 Dec 2026 13:44, "yes build it, but smooth out the font,
it looks quite pixelated"; the choice of font, the watcher, 13:44, not an owner decision; A2452,
#7372).

A line of the roll holds 42 characters on 80 mm paper and 30 on 58 mm; a double-size character takes
two. The tax QR code is at most 40 mm wide, and at least 30 mm where the paper allows (no owner
decision recorded).

### Named Rules

**The Upright Rule.** No text is in italics (owner, 24 Nov 2026, A1570).

**The Label Versus Section Rule.** A group label is small, bold, uppercase and muted; a field label
is small, normal weight and muted. That difference is the only signal separating a section from a
field, so keep it exact.

## Layout

Spacing runs on a six-step scale (4, 8, 12, 16, 24 and 32 pixels). On a settings or detail page:
32 between the page title and the first group, 24 between sections, 8 between a group label and
its card, and 12 by 16 padding inside a card's rows.

- **Dashboard:** a full-width banner with the venue's logo and legal name, a sidebar of navigation
  on the left, and content anchored to the left edge. Narrow forms keep a maximum width but are
  never centred beside the sidebar. At 48rem and below the sidebar becomes a drawer, the banner
  takes two rows, and the page frame drops away to give tables room.
- **Till:** the screens a device offers come from its device profile. The profile's kind (till,
  handheld or prep display) sets the built-in screens; the profile can add others, such as
  Stations, Pass and My schedule, and can make one of those three open first. At 40rem and below
  the till's choosers switch to a phone layout. The till keeps its page and dialogs clear of a
  device's on-screen keyboard.
- **Till screens with their own top bar run edge to edge at every width:** the table order, the
  Counter's order, Bills, a reopened receipt, My hours, My schedule, Hours to approve, and a station or the pass
  opened from the menu. None sits in a framed card; the top bar, rows, search band and action
  panel reach the window's top and sides, and the words inside them keep the page's padding
  (`--wt-screen-edge`, set by `apps/till/src/widgets/shell-edge.ts`; which screens:
  `apps/till/src/drill-edge.ts`). On a phone the screen's own frame sets that distance instead. A
  room's title line on the floor runs edge to edge too, with the room's name 20 px in at every
  width. A notice stays above the bar, and the till-wide "Could not load menus" notice stays
  24 px in. A screen with no top bar of its own (a kitchen device's own station or pass, the
  Counter's after-sale receipt) keeps the page's padding all round. My schedule's top bar, with
  Back, stays in view while the schedule scrolls (#5912; the watcher, 13 Dec 2026). Owner decision:
  7 Dec 2026, "OK, land when green (Recommended)" for #5432 (desk
  `done/20261207-1049-o-5432-band.md`).
- **My hours on the till is the exception, on its day, week and month:** from 800 px wide everything sits in the 576 px middle column: the Worked panel, the rows, a day's waiting change, and the week's and month's switch and period row. The rows are one group with 12 px corners and a line on every side. The first block is 24 px under the top bar, and the rows are 16 px under the Worked panel, as a waiting change is under the rows. The week and month leave 24 px under their last line. Below 800 px there are no corners: the day's rows run the full width of the window, with a line above each and under the last; the week's and month's rows run the full width up to 576 px, with a line above each and none under the last. At every width the top bar, with Back, stays in view while the rows scroll. Drawn by `packages/workforce/src/hours-ui/hours-day-dialog.ts` and `hours-view.ts`; the Dashboard keeps its own look. Owner decisions: the day, frame `h3`, 11 Dec 2026, "Approve; yes to 9 (Recommended)" (desk `done/20261211-1817-b-a1979-drawings.md`), built in #5827; the week and month, 12 Dec 2026, "(a) Rounded box (Recommended)" (desk `done/20261212-0652-o-my-hours-week-wide.md`), built in #5897. Back staying in view on the week and month: the watcher, 12 Dec 2026 (#5897).
- **Dialogs** come in three widths: compact (28rem) for a confirmation or a short editor of a few
  fields (owner, 14 Dec 2026, desk `done/20261214-1136-p-design-window-sizes.md`), standard (42rem)
  for an ordinary editor, and wide (64rem). Fields inside stop at 36rem. On a phone the side margins
  shrink smoothly rather than at a breakpoint.
- **An account visit (Someone else… on a paired till)** runs edge to edge too: Find yourself, You,
  and You's Department, Change PIN, Language, Phone, My hours and My schedule. Done shows only on You, as a
  foot that reaches the sides and bottom; each screen inside You has Back instead. Owner decision:
  frames `t3`, `s1`–`s5`, 11 Dec 2026 (A2010 spec §1–4), built in #5812. On a kitchen board the
  same steps sit in a dialog instead (Patterns, "The kitchen device header", You on a kitchen board).
- A form's actions sit in a row along its bottom, the main action last at the right;
  `wt-form-actions` keeps a slot at the left for Cancel. On an upright phone some till and Dashboard windows
  stack them instead (Patterns, "Button row and pinned footer").

## Elevation & Depth

Today the system is mostly flat. Hairline borders and the step from page grey to white surface do
most of the separating; raised cards and switches carry a faint shadow, and dialogs, menus,
dropdowns, tooltips and toasts carry a real one. The owner has chosen to allow more depth than
this: future work may use shadows more freely to lift cards and buttons. Start from the two shadows
below, and add a token rather than an inline value when a new step is needed.

### Shadow Vocabulary

- **Shadow 1** (`box-shadow: 0 1px 2px rgb(0 0 0 / 0.08)`): a raised card, a switch, a selected
  calendar entry, the till's ticket, and the dashboard's sidebar, the panel its folded strip of
  icons opens, and its phone drawer.
- **Shadow 2** (`box-shadow: 0 8px 24px rgb(0 0 0 / 0.16)`): dialogs, popover menus, dropdown
  lists, tooltips, toasts, a row being dragged, and a till sheet that does not rise from the bottom
  or from the bar.
- **Till sheet shadow** (`0 -8px 24px rgb(0 0 0 / 0.2)`, `--wt-menu-sheet-shadow`) rises above a sheet
  at the bottom of the screen or joined to the bar.
- **Scrim** (`rgb(0 0 0 / 0.4)`, `--wt-color-scrim`) dims the page behind an ordinary window and the
  dashboard's drawer.
- **Frost** (the page's own colour at 70%, `--wt-color-veil`, over the screen blurred by 4px,
  `--wt-blur-veil`) goes behind every till sheet, and over what the till's open menu box covers. With
  reduced transparency it is the same colour at 85% (`--wt-color-veil-solid`), with no blur.

## Shapes

Gently rounded throughout. Small details such as dashed badges use 4px corners; buttons, fields,
table tokens and list rows use 8px; cards and dialogs use 16px (12px for the cards on Check your
times and the group of rows in My hours on a wide till, 10px for a kitchen card); status badges, round icon buttons and
status dots are fully rounded. The filled field box rounds only its top corners and runs a straight
line along its bottom. A table token carries a coloured left edge that names its state; under
reduced motion, when nothing pulses, a forgotten table keeps its red ring, standing still.

## Components

Calm at rest, clear on touch: controls stay plain until they matter, and the one action that must
be found is solid teal from the start.

### Buttons

- **Shape:** gently rounded (8px), at least 44 by 44 pixels at the default size; a large size
  (about 62 pixels tall) for till actions; the small size is 32 pixels tall, below the tap target.
- **Primary:** Waitron Teal fill, white bold text, 8 by 16 padding. Used for the one main action.
- **Secondary (the default):** white surface, ink text, hairline border; the border turns teal on
  hover.
- **Danger:** red fill for a destructive action. A Delete in the selection bar
  that only opens the window that asks is white with a red line and red words, faded to 0.7 when it
  cannot be pressed; the red fill is for the button in that window (owner, 26 Dec 2026; #7286).
- **Ghost and link:** no fill; link is teal, underlined and normal weight.
- **Disabled:** primary and danger switch to their own pale disabled colours; others fade to
  half. After a failed press (Inputs / Fields, Required) the main button keeps its colour and
  shows its pale version. Remove and Will not return on Servers turn white with grey words
  instead, as the shared delete window does (as built, #7694; lane P, 28 Dec 2026; not an owner
  decision).
- **Waiting for a change:** a form that saves opens with its button drawn as Secondary and greyed.
  The first change makes it teal, and undoing the change greys it again (owner, 7 Oct 2026, A331).
  Any other button that waits for a choice, a selection or a load, or that its own row's state
  rules out, is Secondary until it can act, and keeps its own colour while its action is being
  sent (owner, 8 Oct 2026, A416 and A427). The main button of a form with required fields can act
  from the start (Inputs, Required), so it has its own colour until a press fails (lane P, from
  the owner's two rules; not an owner decision; #7703). Exceptions: a form that can be saved as it
  opens, sign-in, setup's steps, an Unavailable button, a manager's Authorise, and Send for
  approval in Fix my hours.
- **Words:** a button or menu item says what it does and starts with a verb, and all text is as
  short as its meaning allows (owner, 9 Oct 2026), leaving out what the reader can infer. A button
  that creates something says "Add …" («Añadir …»), never New («Nuevo») or Create («Crear»), and its
  window has the same title. The button that finishes the form says Save, for a new
  thing and an edit alike (no owner decision recorded); it says Add on Add passkey, a printer that
  was found, the home shortcut picker and the till's Add bill (owner, 12 Oct 2026, A546, and A403).
  In the window a painter's Add period opens, it says "Add and paint with it" (no owner decision
  recorded). The till's New order and New sale stay.
- **Unavailable:** for a button that cannot be used yet, where the person needs to know why. It is
  painted as Disabled for its variant but still takes a tap, which starts nothing and says why on
  the refusal line above the foot buttons. The main-action rule picks the variant: while a table's
  bill has unsent dishes, or a sent Counter order has dishes added and not sent (A1988-2 5b, #6457),
  Send is the main action, so Pay, Pay the rest and, on a wide till, a new
  bill's Cash and Card are secondary and fade to half; a window's own main action stays primary and
  shows its pale colour. Pay greyed while dishes are unsent: owner, 9 Dec 2026 (A1984 spec §2,
  boards `b1` frame 2 and `b6` frame 13).
- **Loading:** the label stays and a small spinner leads it; the button ignores presses but keeps
  focus. In the order screen's foot, Send's spinner takes its room from Send's own side padding (4px
  while it spins), so no label in the row wraps (the spinner on Send: watcher, 9 Dec 2026). In the
  pairing number windows on Printers and Devices, a number button keeps 4px at each side and never
  changes size or place. Where it is too narrow for the spinner and the digits side by side, the
  spinner goes above the digits. Only Printers' numbers show a spinner (A1799, #6196; watcher, 16
  Dec 2026; not approved by the owner).
- **Amount not yet known:** while a till order's Pay is waiting for its amount, it shows its label
  alone, centred, and still opens Pay, which reads its own balance; the amount appears when it
  arrives, with no spinner. This is so for: a table's bill while its amount is being worked out,
  while the dishes on screen are newer than its total, or when that total could not be read; a sent
  Counter order while its balance is read or after the read fails; a Counter order with a discount,
  sent or not, from a change to its dishes until it is saved and the till has read its sum from the
  box; and a part-paid Counter order, with or without a discount, from a saved change, or another
  till's change once loaded, until the till has read again what it owes, and when its dishes are
  changed before its balance has been read, until it has. A discounted Counter order then leaves its
  sum out of the Total line, the ⋮ menu's heading, the phone menu's button, the check before Pay and
  "Where does it go?" too; a part-paid one with no discount, only out of the ⋮ menu's heading. A
  part-paid Counter order's totals show once its balance has been read, with View payments on an
  order not yet sent. On an order not yet sent, while that balance is read again after this till
  saves a change to the dishes, Paid and View payments stay, with no Total, Overpaid or Still to
  pay; if the read fails, or the order is loaded again first, they go. A sent order shows no Paid
  while its balance is read. After a payment or a refund, once the till reads the balance again, the
  old Paid is not kept. At the Counter and at a table, the row of a percentage discount, or of a
  fixed amount cut down to what it is on, keeps its words and its × with no amount while the box's
  sum is awaited; a fixed amount that still holds, and Free, keep theirs (lane P's reading, A2151
  reads 1 and 2, built in #6592; a sum only from the box at a table, the watcher, 25 Dec 2026 21:12,
  and at the Counter, the watcher, 26 Dec 2026 03:17; the discount's row and the part-paid order,
  lane P, A2369, #7470; Paid and View payments staying, lane P, A2498, #7477; not an owner
  decision).
- **Narrow side padding:** on a screen up to 440 px wide, the Fire button («Marchar») in a sent
  held course's heading keeps 8 px at each side, so the course title and Fire share one line at
  390 px in Spanish (A1984, #5990, landed 14 Dec 2026).
- **Card actions** on the dashboard stay secondary at rest and take a teal or red accent only on
  hover, with a fixed minimum width so a row of them reads as one set.

### Row action menus

- Each action fills one row with a normal-weight, start-aligned label and a muted icon in a fixed
  column. The row has no border or fill at rest and takes a neutral fill on hover or press.
- A row that is a link looks exactly like a button row: the menu's own text colour, never the page's
  link colour, and no underline (Image library and Floor plans corrected in #6770; not an owner
  decision).
- Delete comes last in red. Remove and Disable stay neutral. A hairline separates these actions
  from the ordinary rows above.
- **Disable, Delete and Remove:** Disable switches off something that is kept, and Enable brings it
  back; its status is Active or Disabled, never Enabled («Deshabilitar», «Habilitar»; «Activo/a»,
  «Deshabilitado/a»). Delete ends a record for good. Remove takes a row out of a list or undoes a
  link. Never Deactivate, Reactivate, Inactive, Restore or Add again for something kept. A setting
  that is turned off, such as backups, keeps its own words. A printer is "switched off"
  («desactivada») (one-of-each spec, Round 11). No owner decision is recorded for the rest.
- The menu has compact padding and a 12rem minimum where the viewport has room. Use an ellipsis
  for an action that opens a dialog asking for input or confirmation.
- The menu lines up with the right edge of its ⋮ button, so it stays inside the table or card at
  every width. `wt-row-actions` does this by default. A menu opened from a control at the start of
  a line, or from a whole row, lines up with the left edge instead (`align="start"`).
- **Owner decision:** the menu inside the table, Card readers `r5`, 4 Dec 2026; the same place on
  every list, and the left edge for leading controls and whole rows, the watcher, 16 Dec 2026
  (A2083).

### Cards / Containers

- **Corner Style:** 16px.
- **Background:** the surface colour; a raised card takes the raised surface, which is lighter
  than the plain surface on dark screens.
- **Shadow Strategy:** none at rest; Shadow 1 when raised.
- **Border:** one hairline.
- **Internal Padding:** 16px. Rows divide with a hairline only when a row carries its own action.
- **Headings:** a card's heading, and the small label of a group of fields, stand inside the card.
- **A long form in a Dashboard window** has the page's grey behind it, the foot included, with each
  part of the form on a raised card. A part that folds looks the same (owner, 23 Nov 2026, the
  product editor, to be reused across the Dashboard).
- **Editing from a card:** a card edited as one form has one Edit, below its last row, or in the
  window's foot when the card is already in a window. A card whose rows each do something different
  has no single action, and a row has no plain Edit when its action opens more than that one field.
  In a list, each row has its own Remove, and Add stands where Edit would. A password or PIN shows
  no dots, only its name and Change, on one row. A card that only informs is its sentence, muted,
  with no action. Each action opens a window, never a form in place of the page (no owner decision
  recorded).

### Inputs / Fields

- **Style:** a teal-tinted box (`field-fill`), 56px tall, with rounded top corners and a 1px
  `field-underline` along the bottom. The label rests in the middle while the field is empty,
  then floats small at the top left. A field whose name may not fit on one line, such as one that
  carries a language or Waitron Cloud's "App code or recovery code" («Código de la app o de
  recuperación»), keeps it small at the top from the start, at every width, where it wraps and
  is never cut off (`wrap-label`; lane P's read, D780, not an owner decision). Product descriptions start at two lines and grow with the
  text in browsers that support CSS field sizing.
  On a guest's menu whose style sets a page colour, the box takes a tint of that page colour instead
  of teal, always visibly different from the page: where the two would be nearly the same shade, the
  box moves a clear step away. With no page colour it stays teal-tinted (owner, 24 Dec 2026 09:49,
  "Sandboxes.", for Name and Email on the cream menu; every other field and page colour is the
  watcher's reading; A2280, #7033).
- **Focus:** the bottom line thickens to 2px of Waitron Teal and the label turns teal. Focused by
  keyboard, the field also shows the focus ring beside that line (Patterns, "Focus ring"). A boxed
  field has no bottom line: its border thickens to 2px of Waitron Teal instead, with no ring
  unless it is invalid.
- **Error:** a field filled in wrongly has a red bottom line and a message under it; one left
  empty has no
  message (Required). The message is red, in the small text size,
  4 px under the field, under the last choice of a group, under a switch, under a list's outline, or
  under a whole row with its button, drawn by `fieldFeedbackStyles`
  (`packages/ui-core/src/field-styles.ts`). In a long form, also show one line above the buttons
  saying what failed, such as “2 fields are not valid.”: that line is the red line (Patterns,
  "Refusal line"). A short form, a dialog, a keypad or one of the box's own pages (Carry on,
  shutdown, old-box download, Start again and the other recovery forms), shows no such line. Where
  either of two fields will do, such as an authenticator code or a recovery code, both are marked,
  and a sentence about what was typed sits under the second.
  A form in a page is long when, at 390 px, a field can be out of view of its main button (the
  watcher, 6 Dec 2026, not an owner decision); Staff details is long (owner, 6 Dec 2026).
  A form shows no error before its main button is first pressed, and nothing sums errors up at the
  top (owner, 28 Sep 2026).
  One exception: a staff role whose last place was deleted opens with Places red, because it
  cannot be saved until that is put right (owner, 1 Dec 2026, the staff roles spec, point 5;
  without its sentence since 28 Dec 2026, A2565).
  The daily report by email opens with Recipients red when it is on and nobody chosen for
  it can receive it any more (lane P, 28 Dec 2026, A2565; not an owner decision).
  A device profile whose zones have all been deleted also opens with Zones it serves and
  Starting zone red (as built, #7675; not an owner decision).
  A list's required date filter has no button to press: Issued from and Issued to on Invoices turn
  red as soon as they are cleared, with no sentence, and the list keeps the rows of the last
  complete dates (as built, #7686; not an owner decision).
  A message by each field: owner, 30 Sep 2026 (C97). A field's
  own message may say what to enter there, as in "Enter an email address." under "ana@" (owner, 6
  Dec 2026). A refusal
  from the box about a field on the form goes under that field, any other above the buttons, and a
  refusal never greys the main button by itself (owner, 29 Sep 2026). In Setup the sentence under a
  field is about that field alone (owner, 29 Sep 2026, C62). On the Dashboard a number field also
  shows its error when the person edits it and leaves it (A1807; no owner decision recorded).
  One look for every field: one-of-each spec, owner, 2 Dec 2026; A1912, #5931, cleared by the
  watcher 13 Dec 2026 22:41. Short forms and long ones: owner, 6 Dec 2026, "Short: none; long: say
  what" (A1888, desk `done/20261206-0636-e-a1888-fix-fields-line.md`); the box's own pages as short
  forms, and one sentence for either of two fields, cleared by the watcher 15 Dec 2026 05:06, not an
  owner decision (A1879, #6112).
- **Required:** a required field, choice group or switch shows a red * (Danger) 4 px after its label,
  drawn by the control itself (`wt-input`, `wt-textarea`, `wt-switch`) or by `fieldFeedbackStyles`;
  nothing else marks it, except that a table column's heading carries the * for fields that show no
  label of their own (as built; no owner decision recorded). The main button works until the first
  press; a press that fails turns every empty one red, moves the cursor to the first, and only then
  greys the button until they are filled. Nothing is written under an empty one, on any form;
  a screen reader is told that it is required and invalid. What turns red is the thing's own
  name and its outline: a field's label and bottom line; a pick-one bar's name and borders;
  the border of every choice in a group, and the group's name where one shows; a switch's or a
  tick's label, never the track or the box; for a list of ticks where at least one is needed,
  the list's name.
  Where any one of several controls will do and none is filled, each of them turns red and
  together they count as one field: on Scheduled backup with nowhere to save, Off-box
  storage's name and line and the names of the switches offered, with the cursor on
  Off-box storage. With Pick days chosen and no day ticked, Days' name and line turn red
  and the cursor goes to the first day (lane P, 28 Dec 2026, #7675; not an owner
  decision).
  In a list that needs at least one row, the field that adds a row turns red, and carries the
  star while the list has none it can use: New option in an options list, Product in an extras
  list. Where a button adds the row, the list's heading turns red and the cursor goes to the
  button: VAT breakdown and Add line in Add invoice, and Dates and Add dates on a special day.
  In a table, where the column's heading is the field's only name, the field's bottom line turns
  red and the heading does not; on a phone, where the name sits above each field, that name
  carries the star and turns red. For an allergen's cereals or nuts, the border of every choice
  turns red. For a number of seats on the till, the question ("How many seats?"), also when it is
  the window's heading, turns red with the borders of − and +, and the cursor goes to +. In Zones
  on this device each column is one question, so its heading turns red: the ticks under Show stay
  as they are, and the circles under Opens first turn red, also those that cannot be chosen yet
  (lane P, 28 Dec 2026, #7703; not an owner decision). A date or time typed only in part is filled
  in wrongly, not empty, and keeps a sentence: "Enter a valid date.", "Enter a valid time."
  A day and a month chosen from two lists, as in a season's Starts on, are two fields: only the
  one left empty turns red, together with the name above them, and nothing is written (lane P,
  28 Dec 2026, #7698; not an owner decision).
  In the floor plan editor's list of tables, the row of a table with something missing keeps its
  short sentence, such as "Enter a name.", because it says which table is wrong; the table's own
  fields have none (the watcher, 28 Dec 2026 17:00, #7698; not an owner decision).
  A group of switches with a name of its own, where at least one is needed, does the same:
  its name turns red, the switches and their labels do not, and the cursor goes to the
  first switch, as in Recipients for the daily report by email. With nobody to choose,
  there is no group and nothing red: "Nobody can receive the daily report." stands in its
  place (Nothing here) and Save stays greyed (the message and the greyed Save: the
  watcher, 28 Dec 2026 17:23; not an owner decision; #7682).
  A dish's required choices keep their sentence (Till, the dish's choices).
  Owner, 13 Dec 2026 (A1988-1, #5909) and 28 Dec 2026 09:54, "Yes, everywhere (Recommended)"
  (A2565, in place of the sentence under an empty field); which part turns red is lane P's,
  not an owner decision. Where the empty field is not on the step shown, as the password on the
  Dashboard's code step, its sentence stands above the buttons instead (as built, #7734; not an
  owner decision).
  A form nobody has changed yet keeps its button greyed (Buttons, "Waiting for a change").
  Reset this box, on the Dashboard's Servers and on the box's failed-start page, keeps its button
  greyed until the field holds exactly the word its label shows, in the page's language; a wrong
  word shows no message (A2121, #6621; lane P's read, not an owner decision).
  A box page without a script turns the field red and moves the cursor, but does not grey the
  button: cleared by the watcher, 15 Dec 2026 23:37, not an owner decision (A2074, #6160).
- **A saved value that can change only together with another** (Payments' Applies from): its label
  and value show as plain text (`settingsRows`) and turn into the field, in the same place, as soon
  as it can be changed; never both. The plain text of a day is a Single day (Formats). (The watcher,
  26 Dec 2026 16:53, A793, #7377; not an owner decision.)
- **Tick lists:** a required row in a tick list (`tickListRows`, `packages/ui/src/tick-list.ts`,
  `required: true`) shows the red * 4 px after its label. Why the tick matters sits on the grey line
  directly under the label (`description`), never behind a "?" help, and says what the tick means,
  never what to do. A required tick left empty has a red label and nothing written under it
  (Required); the box
  itself is not redrawn red. A refusal about the tick (`error`) sits under the grey line, red,
  in the small text size, drawn by `fieldFeedbackStyles`, and is read out with it. A
  required tick in setup's restore pages is a tick-list row, never a bare checkbox in a
  `label.field`. In a list of full-size ticks, a row with a reason or an error under it stands 16 px
  (`--wt-space-4`) above the next row; one-line rows touch. A full-size tick's label is at least
  44 px tall, its grey line included (`tickListStyles`), so the whole row can be pressed (lane P and
  the watcher, 16 Dec 2026 22:02, not an owner decision). A tick's reason is never a separate note
  beside or above it (no barred `p.warning`). Owner, 13 Dec 2026 22:32, "Build it
  (Recommended)" (the A1612 drawings, `a-check-*`, `a-ticked-*`, `old-box-live-*`); no next-step sentences,
  owner, 5 Dec 2026.
- **Hints:** a short explanation is the hint inside the empty field, muted and upright, never a line
  under it (owner, 30 Sep 2026) and never behind a "?" (Patterns, "Help bubble"). A control with no
  text box, such as the pick-one bar, has its hint as a muted line under it; a file box has it
  inside the box. A number field whose hint would be cut short has it wrapped under the field
  (A1856; no owner decision recorded).
- **A locked field** always has a visible line under it saying why it cannot be changed (owner, 16
  Nov 2026). A value shown as plain text needs none; Venue settings' read-only Province has a Help
  badge beside its label that says so (owner, 30 Nov 2026, A1666).
- **A value taken from elsewhere:** a field left empty to follow another setting shows that
  setting's value, muted, after a small ↳. In a drop-down the first row is "↳ Inherit: Mains" («↳
  Heredar: …»). In the pick-one bar, Inherit has the arrow and the choice it follows has a ring. A
  table column that repeats the field leaves the arrow out. Never "Same as…" or "(default)" (owner,
  24 Nov 2026, A1570; no arrow in a table column is not an owner decision). One exception: a closed
  By zone section on a department's Counter service tab says "Same as the department" when nothing
  in it differs (A2523, round 7 picture 07, approved by the owner, 27 Dec 2026; kept as drawn by the
  watcher, 28 Dec 2026).
- **Passwords and secrets:** a typed password, passphrase, PIN or provider's secret is hidden, with
  a button in the field that shows or hides it (no owner decision recorded). PIN keypads show dots
  only (Patterns, "PIN and approval steps").
- **Address:** suggestions appear in the Street field as the person types. There is no separate
  search field, and the address can always be typed by hand (owner, 25 Nov 2026).
- **Font upload:** `fontPicker` (`apps/dashboard/src/widgets/font-picker.ts`) is the one WOFF2
  picker, used in Customer menu styles and in Appearance's Advanced → Text. It is always compact:
  the box never lists the chosen file, and offers "Choose another file" once one is chosen. Its
  hint is "WOFF2, up to 262 kB". A refused file just picked shows the field's red line, with its
  sentence 4 px under the box (Error); a saved font that fails to load shows nothing. In
  Appearance it sits directly under the Typeface list, 186 px wide while Advanced is at least
  600 px wide, and full width below that. The licence sentence follows in body text 12 px under
  the picker, adding that the font reaches every screen, including through remote access. Both
  editors' font lists name an uploaded font by its file name, also when a saved theme is reopened.
  A long name wraps inside the list's box, breaking anywhere if it has no spaces, so it is never
  cut off. Two uploads with the same bytes show the first stored name. Owner decision: 19 Dec
  2026, "Allow it (Recommended)" (20:00) and "Keep the file name (Recommended)" (21:02), A2101,
  relayed by the watcher in lane I's questions.md; built in #6460.

### Navigation

- **Dashboard sidebar:** a search box, then Overview, Bookings, Calendar, Find a customer and the
  Sales and tax section, a thin line, and the other sections. Section names, Overview, Bookings,
  Calendar and Find a customer are bold (600) 14 px full ink
  in sentence case, each after an 18 px icon in muted ink; a section opens and closes with the muted
  arrow at its right. A section's pages are 14 px flat rows in muted ink on the page grey, with no
  icon, their text starting under its name; hover brings full ink and a white surface. Teal marks
  only the current page: bold teal text, a teal leading edge and a raised band across the row, white
  in the light theme. Its section's icon is in full ink. No icon is drawn in teal. Owner, 26 Nov
  2026: the look approved (A1606), then "Add the band, then land" (#4447). Calendar and Sales and tax
  above the line: owner, 27 Dec 2026 (A2523, round 7).
- **Tabs:** the selected tab carries a teal underline, the same idea as the sidebar's edge. A tab
  holding an invalid setting shows its label in the danger colour with the warning triangle after
  it, whether or not it is selected; when selected it keeps the teal underline. A Help badge comes
  after the triangle. Where a phone draws the tabs as sections (Device profiles), the section
  holding the invalid setting opens, shows its field error and carries no triangle. The kitchen's
  station tabs are the exception in size and weight (Patterns, "The kitchen device header"). Owner, 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#navigation)).
- **Banner:** full width, the venue's logo (or the Waitron lockup) and the legal name on the left,
  the account menu at the right once signed in.

### Status badges

A status badge (`wt-lozenge`) is a short word or two in a fully rounded soft tint: small bold text, 4px above and below and 8px at the sides, no border (a thin edge in the text colour under a Windows contrast theme), no icon, on one line unless the screen lets its words wrap (Bills, for a document's kind), when its corners stay as round as a one-line badge's. Its colour comes from what it says: grey for a plain fact, blue for what is current or in use, green for going well, amber for needs a look, red for failed or money back. Counts use `wt-count-badge`, not a status badge, except a kitchen column's count (Patterns, "The kitchen column heading"). A kitchen card's age and ALLERGY labels are not status badges (Patterns, "The kitchen card").

### Table Token (signature)

The till's picture of one table: a white rounded card with a left edge in its state's colour, the
table name at headline size, the covers in small muted text, an open tab's total in bold, and small
marks for a forgotten table, an unsent order or a course due to fire. Urgent states pulse: slowly
(two seconds) for time to fire and, in amber, for a late table; quickly (one second), in red, for
forgotten.

### Motion

Motion is functional only. A notice fades over 400ms. Rows in reorderable tables and shortcut tiles slide aside over
`--wt-duration-move` during a drag and move at once with reduced motion. A disclosure opens over
900ms, and urgency pulses at the two speeds above. Changing zone on the till's floor slides the plans
over `--wt-duration-page` (400ms) for a whole width, and a swipe let go carries on from where the
finger left it; a zone picked from the zone list changes at once, as does every change with reduced
motion. Paging into a counter opens its list once it has loaded, with no slide; paging away from a
counter's list changes at once (the A2043-2 plan, cleared by the watcher 14 Dec 2026; not an owner
decision).

A till sheet comes in over `--wt-duration-move` (150ms), fast then slowing (`ease-out`), and the
frost fades in with it:

- A sheet at the bottom slides up its own height; a panel joined to the bar slides up out of the bar.
- A wide panel placed by its button or row moves `--wt-space-4` (16px) from that side and fades in
  (owner, 12 Dec 2026; [receipts](docs/developers/design-decisions.md#motion)).
- A centred window only fades in.
- A step opened from a menu takes the menu's place without moving, and so does the menu on the way
  back. The table's menu does the same when it opens from the bill's menu: one frost throughout.

A till sheet leaves the way it came, over the same 150ms, slow then faster (`ease-in`), and the frost
fades out with it:

- A sheet at the bottom slides down its own height and the reach of its shadow; a panel joined to the
  bar slides down behind the bar; the phone's Menu over the order slides down the same way.
- A wide panel placed by its button or row moves `--wt-space-4` (16px) back towards it and fades out.
- A leaving sheet counts as closed, and takes no taps, from the moment it starts to go.
- Escape, and every close the browser starts itself (a tap on the bar below a menu, a window opening
  over one), leave the same way.
- A sheet that stops the page until answered (a dialog) goes at once when closed by its own buttons.
  Escape slides it away, or fades out a centred one. A window that did not slide or fade in goes at
  once however it is closed.

(Owner, 13 Dec 2026; [receipts](docs/developers/design-decisions.md#motion).) With reduced motion
everything appears and goes at once.

## Do's and Don'ts

### Do:

- **Do** read every colour, space, radius and font size from a `--wt-*` token; add a token when one
  is missing.
- **Do** keep Waitron Teal for the one action, the current place and focus.
- **Do** give every tappable thing at least 44 by 44 pixels. Smaller on purpose: a link inside a
  sentence, the 24 px wide − and + of a number field (owner, 3 Oct 2026), the 24 px help badge, the
  32 px small button, and the Dashboard sidebar's 32 px rows with a mouse (owner, 7 Oct 2026). The
  few places on single screens are in the contract, under `--wt-tap-min`.
- **Do** check a new screen in both themes and at phone width, by looking at it.
- **Do** fix a look problem in the shared `wt-*` component, for every screen that uses it.
- **Do** let the venue's logo, brand colour and text size show through; draw brand-coloured text
  with the primary-text token, not the fill token.

### Don't:

- **Don't** use hex values, named colours, `rem` or `em` in a component's styles; this file's hex
  values are for reading, not copying.
- **Don't** use a status colour as decoration.
- **Don't** fill every card action solid teal on the dashboard; colour there comes on hover.
- **Don't** centre a narrow form beside the sidebar; anchor it to the left like the table screens.
- **Don't** put text on a coloured fill without that fill's own text colour.
- **Don't** draw a form field by hand; use the field primitives.
- **Don't** add a small grey sentence that explains a choice, a figure or a button: the choice is
  its name and its amount, the figure its heading and its number. One may stay only where a person
  would do something wrong without it, and the change that adds it says which mistake it prevents.
  Status lines ("Started · fired 14 min ago"), errors and warnings are not explanations and stay.
  A sentence this file quotes for a named screen is not exempt: it stays only if it prevents a
  mistake. On the Dashboard and in setup, a line that only describes a page, a choice or a button
  goes, and one that says what will happen, or what is needed first, stays.
  - **Which lines go and which stay:** `~/waitron-campaign-p/receipts/a2317/grey-sentences.md`, line
    by line for the till and by kind for the Dashboard and setup. The till's are gone
    (A2317, #6973 and #6974), the Dashboard's (A2319, #6984 and #6997), and setup's (A2325, #6988;
    Join or recover's introduction, A2309, #6960; the finish, Cloud restore and backup location
    pages, A2332, #7011).
  - **Owner decisions, 23 Dec 2026:** Sales & takings, 11:40, "Delete the sentences like 'Cash from
    the drawer used to refund....because of it' and 'Cash and Card include...it is refunded'", then
    "Delete all, land it (Recommended)" (#6898); Finish table, 14:03, "Remove all of the grey reason
    sentences"; the till, the Cancel window included, 14:38, "Remove 17, keep 17 (Recommended)"; the
    Dashboard and setup, 14:39, "Yes, keep the accountant's (Recommended)", the lines under the
    accountant's download in Sales & takings that say which dates the file covers.

## Formats

Each kind of thing a person reads has one written form. The shared function named under each kind
is the only way to produce it: a screen never builds its own from `Intl`, `toLocaleString` or
string pieces. Where a kind says UNDECIDED, the owner has not yet picked between today's forms.

Basque (guests can already choose it for their bill; staff cannot until the owner offers it) writes
the year and month before the day, from the same shared functions: `2026 urt. 15(a)`,
`urt. 15(a)`, `2026(e)ko urt. 15–17`, `2026(e)ko urt. 30(a) – ots. 2(a)`, `2026(e)ko urtarrila`; the
business day keeps the shared order, `og. 15 urt.`. Ages read `duela 12 min`, amounts `1.234,50 €`
and counts `1.234`, grouped from four digits. Not an owner decision; a Basque reader checks these
forms before release.

### Month title

- **Rule:** the month in full and the year. English: `December 2026`; Spanish: `Diciembre de 2026`,
  capitalised as a title. Produced by `formatMonthTitle` in `packages/shared/src/date-time.ts`.
- **Owner decision:** 7 Dec 2026 (A1907) ([receipts](docs/developers/design-decisions.md#month-title)).

### Month in a pick list

- **Rule:** a Spanish month pick list shows the month's name alone, no number: `enero`, not
  `Enero (01)`. Produced by `formatMonthName` in `packages/shared/src/date-time.ts`.
- **Owner decision:** 8 Dec 2026 ([receipts](docs/developers/design-decisions.md#month-in-a-pick-list)).

### Week and date range

- **Rule:** the days, one short month and the year, both years when the range crosses New Year.
  English: `7 – 13 Dec 2026`, `28 Dec 2026 – 3 Jan 2027`; Spanish: `7–13 dic 2026`; Galician:
  `14–20 dec. 2026`, with no "de". Produced by `formatDateRange` in
  `packages/shared/src/date-time.ts`. A one-day range is written as a Single day. Special days still leave the year out unless their dates fall in more than one year.
- **Owner decision:** 7 Dec 2026 (A1907); the Galician form, the watcher, 15 Dec 2026, after the
  Spanish pattern (A2064) ([receipts](docs/developers/design-decisions.md#week-and-date-range)).

### Time range

- **Rule:** two 24-hour times joined by an en dash with no spaces, in every language: `10:00–17:00`.
  Produced by `formatTimeRange` in `packages/shared/src/date-time.ts`.
- **Owner decision:** 8 Dec 2026 ([receipts](docs/developers/design-decisions.md#time-range)).

### Single day (date with no time)

- **Rule:** the day, short month and year. English: `7 Dec 2026`; Spanish: `7 dic 2026`. Produced by
  `formatAbsoluteDate` in `packages/shared/src/date-time.ts`. Where the year is already on screen,
  the day and month alone (`7 Dec`, `formatDayAndMonth`). Printed paper keeps its own forms.
- **Owner decision:** 7 Dec 2026 (A1907) ([receipts](docs/developers/design-decisions.md#single-day-date-with-no-time)).

### Day and time

- **Rule:** today and yesterday in words, otherwise the day and short month, adding the year only
  when it is not this year, then the 24-hour time. English: `Today 14:05`, `Yesterday 23:59`,
  `28 Nov 14:05`, `28 Nov 2025 14:05`; Spanish: `Hoy 14:05`, `Ayer 23:59`, `28 nov 14:05`.
  Produced by `formatRecentMinute` in `packages/shared/src/date-time.ts`.
- **A booking or online order to come** has its short weekday in place of the year, because callers
  name the day: `Fri 8 Jan 21:00` / `vie 8 ene 21:00`, with the year only when it is a year or more
  away. Today's reads `Today 21:00`. Produced by `formatUpcomingMinute` in the same file. In the
  till's Bills the column has room for the day alone: `Sat 9 Jan`, or `Today`
  (`formatUpcomingDay`). The booking's own window always gives the year: `Sat 9 Jan 2027`
  (`formatWeekdayDate`). Owner, 24 Dec 2026 17:37, "Yes, build it (Recommended)" (A2374, #7216); the
  till's two, #7223.
- **Owner decision:** 2 Dec 2026, one-of-each design round 3, decision 1
  (`docs/superpowers/specs/2026-12-02-one-of-each-ui-design.md`). The same design allows the full
  date and year on the clock-check screens, in setup sentences naming a deadline, clock reading or
  saved event, and on the till's refund acknowledgment. That acknowledgment, on the screen and on
  the printed slip, leaves out "Original payment" for a booking's payment, because the box
  knows only the drawer the money went into, or Outside Waitron, and not how the guest paid it outside (the watcher, 26 Dec 2026, 18:46; the slip: lane P's read; not an owner
  decision; A2395, #7387).
- **The Dashboard's "Confirm the venue time zone" page** also shows the full date and year, never
  `Today`, because the date is part of what the person checks: `15 Oct 2026 01:30` /
  `15 oct 2026 01:30` / `15 out. 2026 01:30` (Galician). Produced by `formatAbsoluteTime` in `packages/shared/src/date-time.ts`
  (owner, 16 Dec 2026 09:49, "Yes, land it", to the page's picture; #6182).
- **The box's Start page** shows its Last error time with the full date and year, `18 Dec 2026 03:40`
  / `18 dic 2026 03:40`, from `formatAbsoluteTime`, as the clock-check pages do (watcher, 18 Dec
  2026 03:36; built in #6427; not an owner decision). The time in its heading "Why the last start failed (27 Dec 2026 19:56)" is
  written the same way (lane P's read, 27 Dec 2026, not an owner decision; A2370, #7568).

### Time of day

- **Rule:** 24-hour clock, hour always two digits. English and Spanish: `21:02`, `08:04`. Produced
  by `formatClockTime` (with a locale) in `packages/shared/src/date-time.ts`.
- **Owner decision:** 1 Dec 2026, on the till; 2 Dec 2026, a round 3 call the owner left unchanged (one-of-each spec); confirmed 7 Dec 2026 (A1907) ([receipts](docs/developers/design-decisions.md#time-of-day)).

### Relative day

- **Rule:** `Today`, `Yesterday` / `Hoy`, `Ayer`, capitalised when they stand alone; anything older
  reads as a date. Produced by `formatRelativeDay` in `packages/shared/src/date-time.ts`.
- **Owner decision:** 2 Dec 2026, round 3, decision 1; confirmed 7 Dec 2026 (A1907) ([receipts](docs/developers/design-decisions.md#relative-day)).

### Business day (the venue's trading day)

- **Rule:** short weekday, day and short month, no comma. English: `Mon 7 Dec`; Spanish: `lun 7 dic`;
  with its changeover time `Mon 7 Dec, 06:00`. Produced by `formatBusinessDate` in
  `packages/shared/src/date-time.ts`.
- **Owner decision:** 7 Dec 2026 (A1907) ([receipts](docs/developers/design-decisions.md#business-day-the-venues-trading-day)).

### How long ago

- **Rule:** always says "ago"; past an hour, hours and minutes; from 24 hours, whole days. English:
  `12 min ago`, `1 h 15 min ago`, `3 days ago`; Spanish: `hace 12 min`, `hace 1 h 15 min`,
  `hace 3 días`. Produced by `formatElapsedAgo` in `packages/shared/src/duration-format.ts`, or
  `wt-relative-time`. In its first minute a waiting pairing request says
  `Asked a few seconds ago` or `Solicitó hace unos segundos`. On an order, at a table and on the
  Counter, a sent course, round or dish says `Fired just now`, `Sent just now` or `Ready just now`
  for its first minute (Spanish: `Marchado ahora`, `Enviado ahora`, `Listo ahora`), never
  `0 min ago`; from one minute it says `Fired 1 min ago`, `Sent 1 min ago` or `Ready 1 min ago`.
- **Owner decision:** 2 Dec 2026, round 3, decision 2; the first minute, 11 Dec 2026, A1851 ([receipts](docs/developers/design-decisions.md#how-long-ago)). Exception, 4 Dec 2026: only where the Floor map has no room, `9′` and `75′`. Exception, 12 Dec 2026: a kitchen card's age label is the duration alone, `8 min` or `Ready 3 min` (Patterns, "The kitchen card"). Exception, 13 Dec 2026 (#5888): on the till's floor and a table's order screen a lateness label and Check the table's time say how long, with no "ago": `Late 12 min`, `Check the table 14 min`; every other floor job keeps "ago", and a small map table keeps `9′`. Exception, 9 Dec 2026: "just now" in the first minute after Fired, in the order screen spec the owner approved (`2026-12-09-phone-order-screen-quieter-design.md` §8.3). The watcher, not the owner, confirmed it as an exception to "ago" (21 Dec 2026 03:13) and extended it to the Counter's Sent, under §10 of the same spec, and to Ready (21 Dec 2026 03:26, #6651).

### Durations

- **Rule:** on a screen, hours and minutes in short units: `1 h 5 min`, `45 min`, `2 h`. Produced
  by `formatDayLength` in `packages/shared/src/duration-format.ts`. Inside a sentence, full words:
  `1 hour and 5 minutes` / `1 hora y 5 minutos`, produced by `formatDuration` in the same file. No
  screen keeps its own copy (Hours and My hours still write `1 h 05 min` until lane E's A1913). A
  live countdown reads `1:05` (a round 3 call the owner left unchanged).
- **Owner decision:** 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#durations)).

### Money

- **Rule:** euros with two decimals, written the language's way. English: `€9.90`, `€1,234.50`;
  Spanish: `9,90 €`, `1234,50 €`, `12.345,60 €` (Spanish groups thousands only from five digits);
  Catalan and Valencian: `1.382,50 €` (thousands grouped from four digits), on screen and paper.
  Galician: `999,99 €`, `1 310,00 €` (a space between the thousands, from four digits), on screen, on
  paper and in email.
  Whole-euro buttons: `€85` / `85 €`. In tables, amounts sit on the right in even-width digits.
  Produced by `formatMoney` and `formatWholeEuros` in `packages/shared/src/money-format.ts`.
- **Owner decision:** 2 Dec 2026, two decimals once a field is left (round 8); report tables put
  numbers on the right in even-width digits (round 12). Which side the `€` goes: none recorded
  (follows the language).
- **Galician thousands:** the watcher, 22 Dec 2026 (A2259, #6799), not an owner decision.
- Printed paper keeps its own copy, `packages/orders-sales/src/receipt-money.ts`, which writes a
  plain space before the `€` and, on a roll, a plain hyphen. The space between Galician thousands is
  a no-break space, on paper and in email as on screen, so a line does not break there. Where amounts
  hold a space themselves, a roll's tax table leaves at least two spaces between its columns.

### Negative amounts

- **Rule:** on screens and in email, the true minus sign, never a hyphen: `−€4.50` / `−4,50 €`,
  produced by `formatMoney`, and on A4 paper and its PDFs. A thermal roll, and a PDF copy of it,
  keeps its plain hyphen (see Money); a quantity keeps the hyphen on both.
- **Owner decision:** 7 Dec 2026; built 8 Dec 2026; A4, 10 Dec 2026 (A1955) ([receipts](docs/developers/design-decisions.md#negative-amounts)).

### Percentages and VAT rates

- **Rule:** the number, up to two decimals, then `%`, on screens and on paper alike. English:
  `21%`, `10.5%`; Spanish, Catalan and Galician: `21 %`, `10,5 %`, with a no-break space so the
  number and the sign stay on one line; Basque: `% 21`. Produced by `formatPercent` in
  `packages/shared/src/percent-format.ts`, which paper reaches through `formatVatRate` and the
  discount wording.
- **Owner decision:** 2 Dec 2026, "10%" in English and "10 %" in Spanish through one shared helper, a round 3 call the owner left unchanged. Paper follows the same rule: 8 Dec 2026. Basque keeps its `% 21` form on paper: 8 Dec 2026 ([receipts](docs/developers/design-decisions.md#percentages-and-vat-rates)).

### Quantities and weights

- **Rule:** the language's decimal mark, no trailing zeros, the unit after the number: `1.25 kg` /
  `1,25 kg`, `0.5`, `2`. Produced by `formatDecimalInput` in `packages/ui-core/src/decimal-input.ts`,
  through `quantityText` (till and receipts).
- **Owner decision:** 2 Dec 2026, "a portion reads 0.5 or 1, never 0.500 or 1.000", a round 8 call
  the owner left unchanged.
- **Rule, the unit an amount reads in, on paper and on staff screens:** an amount in grams,
  kilograms, millilitres or litres, Waitron's own units, reads in grams or millilitres below one
  kilogram or litre, and in kilograms or litres from exactly one up: `200 g`, `999 g`, `1 kg`,
  `1,25 kg`, `950 ml`. Milligrams stay milligrams, and a venue's own unit keeps its amount and short
  name. Chosen by `readableQuantity` (`packages/shared/src/readable-quantity.ts`) when the paper is
  made or the screen is drawn. The price beside it keeps its own unit, `€90.00 / kg`; on a menu
  tile, in a size's box and under the dish options heading it is written closed up, `€90.00/kg`.
  Best sellers, the adjustments report and the daily report show bare numbers, with no unit. An
  unsent dish's weighed extra reads as it will once sent, its portion times its count for one dish:
  `Manchego 200 g · Cabrales 100 g`. One in a venue's own unit, counted or measured, does too:
  `Rolls 6 pk`, `Oil 1.5 sp`. An extra sold as Each keeps its count, `Bread × 2`, and so does one
  the menu no longer offers. On a guest's phone a weighed dish in **Our order**, **Choose dishes**
  and under **What I ordered** reads `350 g`; until A2356 an extra's portion on the menu still shows
  `0,35 kg`.
- **Owner decision:** kilograms from one kilogram up and grams below, 24 Dec 2026 13:01, "1.25 kg
  (Recommended)" (`~/waitron-campaign-shared/desk/done/20261224-1126-a-a2364-units.md`); the staff
  screens as built, 25 Dec 2026 09:43, "Looks good" (`20261225-0323-a-7161-grams-on-screens.md`,
  same folder; #7161). Litres the same way: the watcher, 24 Dec 2026 13:01. Milligrams and a venue's
  own units: not owner decisions (#7135). An unsent extra's amount: asked for by lane P;
  the owner approved it as built, 25 Dec 2026 09:44 (#7169).
- **Rule, the amount before the name:** the kitchen boards (Station, Pass, Make now), invoices and
  A4 pages give the amount first. A counted quantity is the number, a space, the `×` sign, a space,
  then the name: `2 × Croqueta`. When a unit shows, for a weighed dish or a weighed extra, the
  amount and its unit come before the name with no `×`: `1,25 kg Lubina`. On the kitchen card the
  amount has a column of its own, but the words and their order stay the same. Drawn by
  `formatQuantityName` (`packages/shared/src/quantity.ts`) through `dishLine` and
  `kitchenExtraLabel` (`apps/till/src/widgets/dish-format.ts`) on the boards.
  - A full invoice's table and every A4 page keep the amount in a column of its own, without `×`
    (`4`, `150 g`, `1,25 kg`). For a dish sold in one of Waitron's own units, a full invoice's price
    before VAT says what it is per: `81,82 € / kg` on A4, and `81,82/kg` in the roll's narrower
    column, whose other prices have no € either. An A4 receipt also puts
    a space on each side of the `/`. The two forms: the watcher's plan clearance, 24 Dec 2026 19:47, not an owner decision. A
    full invoice's rows outside its table, on the roll, read `2 × Gravy`.

  On those invoice rows, `quantityLead` (`packages/shared/src/quantity.ts`) writes what goes before a
  name.

- **Rule, the amount after the name:** on these lists a dish's amount follows its name on the same
  line, held to the name's last word so it never starts a line of its own: `Croqueta × 2`, the name
  alone for one counted dish (kitchen paper and the bag slip print its count, `Tortilla × 1`), and
  `Lubina 1,25 kg`, with no `×`, where the list has the dish's unit. The amount takes the name's own
  colour and weight. Drawn by `formatNameWithQuantity` (`packages/shared/src/quantity.ts`); on the
  till through `dishQuantityText` (`apps/till/src/widgets/dish-format.ts`). The lists:
  - the Dashboard's Order details: `Burger × 2 — €10.00 · Served by Ana`, `Fish 350 g`, and one of a
    measured dish keeps its amount, `Hake 1 kg`. A dish a guest sent says `Fish — €10.00 · Online`,
    and nothing follows the price when nobody is recorded. A set menu's line says Online when the
    first dish in it came from a guest. Served by gives the person's name; if it cannot be found it
    reads `Served by Unknown person` / `Servido por Persona desconocida`, never their id (the
    watcher, 23 Dec 2026 11:17, 12:35 and 17:44; not an owner decision; #6989). Under Invoices, a
    receipt's line ends with who issued it, `Rung by Ana` / `por Ana`. A receipt the day close
    issued with no person to name says there `The box, at the day close` /
    `El servidor, al cierre del día`, with no "Rung by" before it (the owner: the words, 23 Dec 2026
    12:13, and this line, 24 Dec 2026 10:06; A2339, #7040). Any other receipt with nobody recorded
    shows no name. Under Party, the line says when the party was opened and by whom and, only
    once it is closed, when it was closed and by whom:
    `Opened: Yesterday 12:00, by Ana. Closed: Yesterday 14:00 by Luis` /
    `Apertura: Ayer 12:00, por Ana. Cierre: Ayer 14:00 por Luis`. An open party shows the first half
    alone, with no dash (the watcher, 26 Dec 2026 10:43; not an owner decision; A2449, #7312). Each
    name is the person's, or `Unknown person` / `Persona desconocida` when it cannot be found. A party seated by a
    phone order says `by Online` / `por En línea`, and so does one that the next guests' phone order
    finished by itself. When the day close finishes the table, show
    `Closed: Today 05:00 when the day closed` / `Cierre: Hoy 05:00 al cerrar el día`,
    using the actual closing time even if a staff name is saved. The receipt does not decide
    who closed the table. The words follow A2313 frame 02. The watcher set the rule on
    26 Dec 2026 at 07:57 and 16:38 (A2442).
  - Fire's window: `It goes to the station now: Grilled sea bass 375 g, Bread × 2`
  - the Counter's order preview, and the Counter list's folded summary. A folded summary too long
    for its line is shortened only between dishes, never inside one, so every dish it shows keeps
    its amount: `Staff soup (Large) 1 l, …`. When even the first dish does not fit, the line shows
    only `…`, and opening the row lists every dish (the watcher, 17 Dec 2026 22:44, A2096, #6388).
  - the floor's job list
  - the late-send window and its prompts: `Fish 350 g + Lime × 2`
  - the till's "The menu has changed" window, for a weighed dish only, in the unit the dish now has:
    `Ham 2 g`. A counted dish and an extra show the name alone there
  - the dishes of an unpaid online order in Bills' window, drawn as the Counter's order
    preview: `Ham 200 g`, and under it `+ Cheese 50 g`
  - Department transfers, and the local copy of a transferred tab's unsent edits
  - the allergy checks
  - dishes a stopped station cannot make
  - Cancel
  - Finish table
  - Close without paying, which no longer has the amount column of frames `b1`–`b4`
  - the order screen's and the Counter's rows, new and sent, and their opened portions:
    `Croquetas × 2`, `Jamón 375 g`, `Lubina 1,25 kg`, `Beer`. The rows have no amount column; a long
    name wraps and its amount stays after its last word. On a new row the price is centred on the
    row, as frames `b1` and `b6` draw it; on a sent row it stays on the name's first line. The
    extras in a row's grey details line, a dish's More sheet and the sent dish sheet, Last added,
    the dish options heading, Move to station's heading, Undo served, and the take-over sheet's
    draft summary follow the same form
  - the order screen's sent list when its portions cannot load, built from the bill's lines:
    `Burger × 2`, each extra on its own smaller, muted line with its amount for one dish
    (`Lime × 2`)
  - Items Pay's list, picked dishes and priced review, Paid's paid card (`Juice 250 ml, Steak`) and
    its list of dishes still owed. The rows have no amount column, on Pay or on Paid. A set menu is
    its name in bold with its price and no count of one, then its dishes indented under it, each
    with its amount after its name; a dish the menu covers shows no price, and a supplement reads
    `+€1.50`
  - a dish's read-only details on the bill and the Counter's set-menu Pay panel: `Soup`, never
    `1 ea`. Extras whose list the menu no longer offers sit under an **Extras** heading
    (`Extras` / `Extras`), and each extra shows its amount for one dish
  - the dishes in Move and in Split bill. A counted row picked in Move shows the name alone, the
    bill's count on its grey line (`4 on the bill` / `4 en la cuenta`) and the count to move in its
    stepper
  - the unserved dishes in bill printing and Cancel credit, and Give back's dishes, a weighed one
    with its unit: `Iberian ham 200 g`, `Hake 1 kg`
  - the bill the till shows a guest: `Jamón ibérico cortado 200 g`, `Lubina 1,25 kg`,
    `Pimientos de Padrón × 2`, and one counted dish or set menu by its name alone, `Tortilla`. The
    amount is written in the bill's language. There is no amount column: dish names and discounts
    start at the row's left edge, and a long name wraps. Each extra has a row of its own under its
    dish, 16 px in, with its amount over all the dishes on that row and its own price, `Bread × 4`.
    The dish's price leaves its extras out. A set menu's dish at no extra cost shows no price above
    its paid extras, and an extra's price has no plus (the extras: the watcher, 27 Dec 2026 14:19,
    A2527, #7533; the 16 px and the missing plus are as built; not an owner decision).
    `200 g`, `1,25 kg` and `× 2` are never split
    between two lines; a venue's own long unit can wrap. The amount after the dish: the owner, 25
    Dec 2026 09:43, "But on Aquí tiene su cuenta, i see the quantities are before the dish, unlike
    everywhere else". Each weighed dish has a row of its own, as on the receipt (not an owner
    decision)
  - simplified receipts and printed bills, on the roll: `Gravy × 2`, `Pescado 350 g`,
    `Lubina 1,25 kg`, `Tortilla`. A credit keeps its sign after the name, for one dish too:
    `Tarta × -2`, `Solomillo × -1`, `Jamón -350 g`. An advance deduction is its name alone. The
    price sits beside the last line of a long name. Under a dish sold in one of Waitron's own units,
    on a line of its own, two characters in and at the name's size, comes its price per unit,
    `90,00 € / kg`, at exactly one kilogram too. A dish with its own discount prints it above the
    discount's line. It is left out on a corrected receipt, and when that price times the amount,
    rounded to the cent, is not the amount printed. The price per kilogram: owner, 24 Dec 2026
    13:01; when it is left out: not an owner decision
  - the guest's own phone: **Our order**, **Choose dishes** and the names under
    **What I ordered** (#7213), a table order being sent, the extras and set-menu dishes in **Your
    order**, Order again, the collection payment page, and a set menu's course that takes several,
    `Starter × 2`, on the printed menu too. An extra's count is for one dish, except on the bill
    in **Our order**, where it is for all the dishes on its row. A course that takes
    several from a choice of two is in brackets, `(Dessert or Coffee) × 2`. The dishes themselves in
    **Your order** and **Our
    order**, and a set menu's dishes there, say `× 1` too ("Changing a dish"). The amount after the
    dish: the owner, 25 Dec 2026 09:43, as above, and
    for paper 24 Dec 2026 21:25, "i think the quantity should be after the dish". The `× 1`: the
    owner, 27 Dec 2026 16:06 and
    18:16 (A2520). Carrying the amount to the guest's phone and the printed menu, and the brackets:
    not owner decisions (A2394, #7208)
  - kitchen paper, every station ticket and kitchen slip, and the bag slip: `Paella × 2`,
    `Jamón ibérico 200 g`, `Lubina 1,25 kg`, and `Tortilla × 1`, so that a cook never wonders. Each
    extra is on its own line under its dish, with its amount for one dish: `+ Queso × 2`,
    `+ Queso 250 g`, or the name alone for one. "Also on this order", and a dish or extra made at
    another station, follow the same order. A long name continues four characters in, where no dish
    or `+` starts. A HOLD CHANGED slip says in a word, before the name, what happened to the dish:
    `ADD: Paella × 2`, `CANCEL: Tortilla × 1`, `CANCEL: Iberian ham 200 g` («AÑADIR: Paella × 2»,
    «QUITAR: Tortilla × 1», «QUITAR: Jamón ibérico 200 g»). An extra taken off reads
    `CANCEL: Cheese × 2` («QUITAR: Queso × 2»), two characters in, under its dish. The kitchen
    screens keep the amount first, a cancelled extra's notice included, and a changed held dish's
    notice keeps its sign, `+2 × Paella`. Drawn by `dishText` and `emitItem`
    (`apps/server/src/kitchen-ticket.ts`) and `extraLabel`
    (`apps/server/src/kitchen-ticket-items.ts`)

  **Owner decision, kitchen paper and the bag slip:** 24 Dec 2026 21:25, "i think the quantity
  should be after the dish", and, asked how far, "Paper only"
  (`~/waitron-campaign-shared/desk/done/20261224-2103-a-a2364-3-paper.md`); the paper as built, with
  the words on a HOLD CHANGED slip, 25 Dec 2026 09:41, "Yes, land it (Recommended)"
  (`20261225-0011-a-7135-kitchen-paper.md`, same folder; #7135). A single dish keeping its count:
  the watcher, 24 Dec 2026 21:25. The four characters: lane A's plan, not an owner decision.

  In the Counter's order preview and on the allergy checks a saved extra follows the same order,
  with its amount for one dish: `+ Queso 250 g`, `+ Lima × 2`, `+ Salsa`. When a unit has no word in
  the till's language, its first saved abbreviation shows (A2096: the Counter, the floor's job list,
  transfers and Fire in #6388; the allergy checks, dishes a stopped station cannot make, Cancel's
  free dishes, Finish table and Close without paying in #6413; the watcher's plan clearance, 17 Dec
  2026 05:32, not an owner decision).

  **Rule, extras and units on receipts and invoices:** an extra shows its total over its dishes, on
  the roll, on A4 and on a full invoice: two burgers with two cheese each read `Queso × 4` on a
  receipt. One extra on one dish is its name alone on a simplified receipt. The bill the
  till shows a guest and the bill in **Our order** show that total too. Other screens and kitchen
  paper show an extra's amount for one dish instead: a parked row of two Bocadillo, each with two
  Cheese, reads `Cheese × 2`. A venue's own counted unit prints with the amount (`Vino 2 bot`); only
  the built-in "each" unit, or a whole amount in a unit named like it, is written as a bare count.
  Half a dish in such a unit keeps it: `Hamburguesa 0,5 ud`. The amount and its unit come from
  `quantityText` in `packages/orders-sales/src/receipt-figures.ts`, and kitchen paper, receipts,
  printed bills and invoices trim their amounts with `quantityForDisplay`
  (`packages/orders-sales/src/receipt-lines.ts`). For an invoice with no bill, Order details may
  show a venue's own counted unit by its short name (`Wine 2 bot`), because the invoice's line does
  not record that the unit is counted (#6118).

  **Rule, the dishes on a corrected receipt or invoice:** when a printed bill is reopened and closed
  with a correction that replaces its receipt or invoice in full, the corrected paper lists the
  dishes on the bill at that moment, each once, drawn as a first receipt or invoice draws them. A
  dish that moved to another bill, or was cancelled off the bill, is not listed. When some of a
  row's dishes left, the row shows the number still there and their price. A set menu the bill no
  longer holds is not listed, and its dishes still on the bill print at their own price. A dish
  given away, still on the bill at 100% off, keeps its row and price, with "Discount 100%"
  («Descuento 100 %») beneath. Once a dish covered by a percentage off the whole bill has left, that
  discount prints under each dish without its percentage: `Descuento -0,34`. The paper says how much
  the correction took off, not which dish left. A later copy of that correction lists the same
  dishes, and so does a full invoice made from the receipt before any later correction. When every
  dish is cancelled, or the rest given away, the paper is one line, «Servicio de restauración», with
  the whole amount. Exceptions: a paper that counts money given back, or whose correction kept no
  lines, keeps every invoiced line, with what came off as a discount beneath it; a replacement
  repeats the invoice as it was issued; and a correction by differences lists only its own change.
  Drawn from `apps/server/src/restated-receipt-lines.ts` and `apps/server/src/kept-bill-lines.ts`.
  No approved drawing. Decision: a dish somebody else paid for, the owner, 23 Dec 2026 11:29, "Yes,
  the second one (Recommended)"; a cancelled dish left off and one given away still listed, the
  owner, 24 Dec 2026 10:13, "Yes, land all four (Recommended)"; not naming the dish that left, the
  watcher, 23 Dec 2026 07:19. The rest is not an owner decision (A1950, #6915).

  **Rule, the guests line on receipts and invoices:** a receipt or invoice with a guest count prints
  the count and the amount per person on one line, `4 comensales · por persona 15,00 €`: on the
  roll in a section of its own after the payment, on A4 under TOTAL. A paper whose total is zero or
  below, such as one that cancels a receipt or a bill discounted in full, prints neither the count
  nor the amount, and leaves no gap. The same holds for the emailed PDF and for copies. A corrected
  receipt with a total above zero keeps the line, with its own total divided. Decided in
  `receiptFacts` (`packages/orders-sales/src/receipt-facts.ts`). No approved drawing. Leaving it out
  at zero or below: the watcher, 28 Dec 2026 17:18, not an owner decision (A2578, #7696).

  **Decision, a set menu on Pay:** frame `sm-ab` 3 (owner-approved 27 Nov 2026), applied to Items
  Pay's list, the review's menu row and Paid's list by the watcher, 14 and 15 Dec 2026 (A1913,
  #6091; Paid's list A2065, #6132), without the frame's amount column since A2086.

- **Rule, a sent dish's details on the order screen:** the grey line under a sent dish's name gives
  its extras, each with its amount for one dish, then its options, joined by a spaced middle dot
  like every other details line: `Lime × 2 · Cheese 250 g · Medium` /
  `Lima × 2 · Queso 250 g · Mediano`. On a folded row of identical dishes the kitchen note ends the
  same line: `Lime × 2 · Cheese 250 g · Medium · No salt`. On a single sent row and on each opened
  portion the dish's state ends the line (`… · Medium · Held`) and the note has a line of its own
  with the speech-bubble icon. A detail that fits the column moves to the next line whole, so a line
  may end in ` ·` but never splits `No salt`. Drawn by `rowMore` and `dotParts`
  (`apps/till/src/widgets/row-text.ts`, `packages/ui/src/dot-parts.ts`) from `sent-row.ts`. The Move
  dishes picker gives extras and options in the same order and form, for new and sent dishes
  (#6189).
- **Rule, folding unsent dishes on the order screen:** unsent dishes fold into one row only when
  they are identical: the same dish, extras, options and kitchen note. The row reads the dish and
  its count (`Burger × 2`), and under it one dish's details in the same form as a folded sent row:
  `Chips × 2 · Medium · No salt` / `Patatas × 2 · Al punto · Sin sal`, with a weighed extra's amount
  for one dish, `Cabrales 100 g`. A dish that differs in any
  of these has its own row, and a plain dish reads `Burger`. A dish assigned to a guest with an
  allergy keeps its own row and the guest's label, even when it matches. Opened, each dish has its
  own row, its count and name set 24 px (`--wt-space-5`) in from the heading's, on the Table and the
  Counter alike, with its details, and the note gets a line of its own with the speech-bubble icon.
  On the Counter, folding combines the matching dishes into one line; closed and open, its heading
  reads the same and keeps its count and dish in line with the dishes around it. A detail that fits
  the column moves to the next line whole. Drawn by `rowMore`, `dotParts` and `portionRowStyles`
  (`apps/till/src/widgets/row-text.ts`, `packages/ui/src/dot-parts.ts`) through
  `draftPortionMore` (`draft-row.ts`) and `draft-portions.ts`, grouped by `portionGroups`
  (`apps/till/src/state/portion-groups.ts`).
- **Owner decision:** 13 Dec 2026 14:15, "the rule is that you only fold lines which are identical,
  including extras and options" (`~/waitron-campaign-shared/desk/done/20261213-1203-e-a1913-folded-frames.md`).
  Middle dots: the owner's "Use dots on the folded row too", 13 Dec 2026 16:43, applied to unsent
  rows by the watcher at 16:48. The allergy dish's own row and the Counter's fold: the watcher's
  14:30 plan clearance. The Counter's portion inset: the watcher's 23:07 clearance. A1913 (#5910).
- **Rule, extras under a dish on the kitchen boards:** each extra is its own smaller, muted,
  indented line starting with `+`, with the amount for one dish, counted or weighed alike:
  `+ 2 × Lima`, `+ 250 g Queso`; an extra taken once per dish is its name alone, `+ Salsa`. Drawn by
  `kitchenExtraLine` (`apps/till/src/widgets/kitchen-extra.ts`) on the Station, the Pass and Make
  now; the Counter's order preview writes the amount after the extra (above).
- **Owner decision:** 7 Dec 2026, one shared form used everywhere; the watcher reads the plain x as the `×` sign. The amount for each dish on every kitchen screen, and the `+` lines: 11 Dec 2026; no `×` with a weight: the watcher's ruling for dishes and the owner's for extras, 11 Dec 2026; a sent dish's details line, with middle dots on the folded row too, 13 Dec 2026; one counted dish reads by its name alone, and "Extras" stays as the heading: the watcher, 14 Dec 2026, 08:07; receipts, the printed bill and invoices, the watcher, 14 and 15 Dec 2026, and an extra's total on the roll, the owner, 24 Nov 2026; A1913 ([receipts](docs/developers/design-decisions.md#quantities-and-weights)). Amount after the name: the owner, 16 Dec 2026 (`docs/backlog/till.md` A2086: every till screen, the Dashboard following the till, kitchen and invoice columns first); this replaces the amount column of Close without paying's frames `b1`–`b4`. One new function, the default left alone, units left out: the watcher, 16 Dec 2026 19:32. The amount in the name's colour: the watcher, 17 Dec 2026 00:06 (A2086, #6265). Order and Counter rows: the owner, 16 Dec 2026 (`docs/backlog/till.md` A2086), replacing the amount column of `2026-12-09-order-screen-quieter` `b1`, `b3`, `b5`, `b6` and the Counter's `2026-12-09-counter` frames `c1`–`c6`; the amount in the name's weight, the watcher, 17 Dec 2026 06:25 (A2086, #6296). Pay, Paid, Move, the set-menu Pay panel, the unserved lists, receipts and printed bills: the same 16 Dec 2026 decision, "on receipts we keep the quantity inline after the name"; a credit as `Tarta × -2`: the owner, 17 Dec 2026, relayed by the watcher at 22:42; an advance deduction without `1 ×`: the watcher, 17 Dec 2026 09:28, not an owner decision (A2086, #6343).

### Counts

- **Rule:** a whole number written the screen language's way, its thousands grouped as in Money:
  English `1,310`; Spanish `1310`, `12.345`; Catalan and Valencian `1.310`; Galician `1 310`, with a
  no-break space. An alert that groups a number does so from four digits in Spanish too (`1.310`).
  Order numbers and other identifiers are never grouped. A count badge shows up to `99`, then `99+`.
  Bills lists the newest 1,000 of Any kind, Bills, Paid and Payments and then says `1,000+ found`,
  `1000+ resultados`, `1.000+ resultats` or, in Galician, `1 000+ resultados`. Staff,
  department, zone, dates and status apply before the limit. An order, receipt or invoice number
  typed in full is always kept. (Plan cleared by the watcher, 24 Dec 2026 18:58, #7185; Payments: the watcher, 28 Dec 2026
  20:52, #7717; not owner decisions.) Produced by `wt-count-badge`, and in text by
  `numberFormat(locale, {})` in `packages/shared/src/number-format.ts`; a few small counts, such
  as a booking's guests, still call `Intl.NumberFormat` themselves.
- **Owner decision:** none recorded (the code's current form). Galician counts: the watcher, 22 Dec
  2026 (A2252, #6846), not an owner decision.

### People's names

- **Rule:** a staff member shows their saved display name, which starts as first given name and
  first surname (`Alba Ruiz`) and can be changed (`deriveDisplayName`); initials are the first
  letters of the first two words, in capitals (`personInitials`, drawn by `wt-initials`). A guest
  party shows its name, otherwise each of its tables' saved names in full, joined by a comma:
  `Table 4, Table 5` (`partyDisplayName`); paper adds both, `Ana · Table 4, Table 5`. A sale's row in the till's Bills has the tables in bold and the guest in the grey line under them, and an open bill's row the guest in grey after the table, on the same line (A2540, #7580) (plan
  cleared by the watcher, 24 Dec 2026 18:58; not an owner decision; #7185). A bill advance's line
  names nothing: "Advance payment" / «Pago a cuenta», the same Spanish words being its filing
  description, and its receipt's header names no table or order, on paper and on its A4 copy; a
  booking payment keeps its date and guests. Everywhere else a single table is its long name exactly
  as the venue saved it, with no word for table added in any language: the Bookings row ("13:30 · 4
  guests · Table 2"), the Bookings form ("Patio isn't on Dinner's floor plan."), the zone,
  department and payment refusals ("Table 12 is in use: Anna."), the floor plan editor's booking
  warnings and its Made of column, the till's late-change lines ("Your change to Burger on Table 2
  was not saved.") and the guest's bill (owner, 19 Dec 2026 21:05, relayed by the watcher in lane
  E's questions; A2109, #6486). The Floor map draws a room in one name form: if any table's full
  name would not fit its tile beside the job line, cue or waiting ring it can show, every table in
  the room shows its short name (`T4`); otherwise every one shows its full name (`Terrace 4`). On
  the map a name still too wide shrinks to no less than 0.6 of its size (10 px on the till). Drawn
  alone, it may then run over its ring, centred, with an outline in the table's colour where it
  crosses the ring, but never past the table's own box; a longer name, or one beside a cue or job,
  is cut with "…". The floor plan editor names its tables the same way, one form per room and down
  to 0.6, where the text is 7 px. A party at tables pushed together is named in the room's form,
  each table's name in full, joined by a spaced `+`: `T4 + T5 + T7`,
  `Terrace 4 + Terrace 5 + Terrace 7`, the same on the table's details heading, the name-for-today
  placeholder, Station and the Pass; at tables linked but not pushed together, each table shows its
  own name (`wt-floor-map`). The order screen's title, with one bill, is the full form (`Terrace 4`,
  `Terrace 4 + Terrace 5 + Terrace 7`); with two or more, the short form, `·`, then the bill's name
  or number (`T4 · Ana`, `T4 + T5 + T7 · Bill 2`). Too long, it is cut with "…", the bill's part
  first; the short table name and the ⌄ never are. A Counter order is its number, then `·` and its
  name if it has one: `No. 43`, `No. 43 · Lucía`, on its list's row and as its order screen's title
  (`New order` until it has a number); a long name is cut with "…", the number never is. While the
  order is parked, its list row leaves out the typed name and keeps only the table its bill came
  from, if any.
- **Owner decision:** a name kept inside its table's box, and shrinking to 0.6, 11 Dec 2026; the outline, lane P's; one form per room, 9 Dec 2026 (A1969, the handheld redesign spec §9.2); a joined party following the room's form and each linked table keeping its own name, the watcher on the owner's words, 9 Dec 2026 (same place); the order screen's title, 9 Dec 2026, board `b5` (`docs/superpowers/specs/2026-12-09-phone-order-screen-quieter-design.md` §1); a Counter order, 9 Dec 2026, A1944 and A1988 boards `c1`, `c3`; no typed name on a parked row, 13 Dec 2026, A2043; its table kept, the watcher, 15 Dec 2026; each saved name in full, owner, 19 Dec 2026 21:05, relayed by the watcher in lane E's questions (A2109, built in #6514, landed by the owner 20 Dec 2026); the advance line naming nothing, owner, 20 Dec 2026 ("So we should name nothing"), and its header naming no table or order, owner, 20 Dec 2026 16:31, both in #6514; booking payments left alone, the watcher, 20 Dec 2026 12:23; the rest, none recorded ([receipts](docs/developers/design-decisions.md#peoples-names)).

### Dish names

- **Rule:** a product has up to three names, and each place shows one. The till and the Dashboard show the staff name; receipts, invoices and the customer menu show the customer-facing name; kitchen tickets and screens show the prep station name. An empty one falls back to the staff name (`docs/developers/products.md`; no owner decision recorded).

### Device, box and printer names

- **Rule:** the name as saved. In a list of printers, the name is followed by muted text: the
  printer's paper (`58 mm`, `80 mm`, `A4`, `Letter` / `Carta`, or `receipt paper` /
  `papel de ticket` where only that is known) and, when it cannot print now, `switched off` /
  `desactivada` or `busy` / `ocupada`, joined by a spaced middle dot: `80 mm · switched off`
  (`printerDetail`, `packages/ui/src/printer-detail.ts`). A device's lists leave out printers
  that are not on its profile. The machine is "box" in English and "servidor" in Spanish, never
  "equipo"; the Dashboard page keeps its name, Servers, and a sentence calls it "the Servers page"
  or gives its menu path, System → Servers. The spare is "spare box" in English and "servidor de
  reserva" in Spanish, Catalan, Valencian and Galician. The place for the continuous
  copy is "your backup location", never "bucket" except in the field's own name, "Bucket name". The
  copy that is always up to date is "Continuous copy" («Copia continua») in every place on the box,
  setup included (lane P at the watcher's request, 27 Dec 2026, confirmed by the watcher 28 Dec 2026
  11:11; not an owner decision; A2330). The
  device app is "Waitron" wherever it names itself: its installed name, its browser tab and the
  sentence on its offline page (`apps/till/src/manifest.ts`, `apps/till/index.html`); setup and
  the guides keep "Point of Sale" for the link to it.
- **Owner decision:** the printer line, and printers off the profile left out, 8 Dec 2026; the words box and servidor, and Servers, 22 Nov 2026 (root `CLAUDE.md` §3); how a sentence names that page, none recorded; "your backup location", 2 Dec 2026 (A1796); "servidor de reserva" is not an owner decision (the watcher, 24 Dec 2026; A2380); the app's name Waitron, 12 Dec 2026 (A2024, root `CLAUDE.md` §3, #5979); the name as saved, none recorded ([receipts](docs/developers/design-decisions.md#device-box-and-printer-names)).

### Invoice and document numbers

- **Rule:** series code, slash, number: `S/101`. Produced by `formatInvoiceNumber` in
  `packages/core/src/record-sale.ts`. A file name uses a hyphen: `S-101.pdf`.
- **No series on its own:** a screen, message, printout or setup command shows the whole number
  (`S/118`) and never the series as a fact of its own: no series row, list, label or code, and no
  sentence that explains a wait or a refusal by the series. The recovery pack custodian's rows and
  printouts show each reservation's name (`S000001`) and what it is for, without the series codes.
  Logs, signed data and raw evidence keep the codes, including the raw block at the end of a
  custodian printout. First setup shows none either (A2158).
- **Owner decision:** no series on its own, 20 Dec 2026, "no invoice series anywhere. it isn't
  useful info" (A2179, #6649); purposes kept for the custodian, and what keeps the codes, the
  watcher, 20 Dec 2026 22:16, not an owner decision; the number's shape, none recorded: it is the
  shape the record filed with AEAT carries.

### Phone numbers

- **Rule:** shown exactly as typed; only checked, never reformatted (`isValidTelephone`).
- **Owner decision:** none recorded.

### Addresses

- **Rule:** the province is left out when it names the city, on screens and paper alike. On
  screens, one line: `Calle Mayor 1, 28013 Madrid` (`joinRegisteredAddress`, which still repeats
  the province until lane E's A1913); on paper, two lines: `Calle Mayor 1` / `28013 Madrid`
  (`addressLines`).
- **Owner decision:** 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#addresses)).

### File sizes

- **Rule:** `346 MB`, `1.2 GB` / `1,2 GB`, everywhere; a size above zero and under half a
  megabyte in whole kilobytes, `4 kB`; zero is `0 MB`. Produced by `formatBytes` in `packages/shared/src/bytes-format.ts`.
- **Owner decision:** 7 Dec 2026; kilobytes below half a megabyte are the watcher's ruling of 7 Dec 2026 (A1918) ([receipts](docs/developers/design-decisions.md#file-sizes)).

### Time zones

- **Rule:** never the raw name (`Europe/Madrid`). Short `CET`; long `Central European Time` /
  `hora de Europa central` / `hora d’Europa central`, with a small first letter in Spanish, Catalan,
  Valencian and Galician. The Dashboard uses the long form: where a line gives the zone for the times under
  it, `Time zone: Central European Time` / `Zona horaria: hora de Europa central`.
- **Nobody picks a zone:** it follows the venue's province. Venue settings shows it as a line to
  read, under Province when editing, with no note about why it cannot be changed. The zone is always
  named alone, never with the place first.
- **Exceptions on the Dashboard:** UTC is always `UTC`. A saved zone that cannot be read is shown as
  it was saved.
- **Use:** `formatZoneName` in `packages/shared/src/date-time.ts`; on the Dashboard `formatVenueZone`
  (`packages/dashboard-kit/src/date-format.ts`).
- **Owner decision:** the zone follows the address, 15 Dec 2026 15:35, "Surely we should set this
  automatically based on the address" (A2076, #6182). None recorded for the wording: words in place
  of the raw name are the watcher's item A2073; `UTC`, the Catalan small letter and the zone named
  alone are lane A and lane P, 15 Dec 2026 (#6149); Galician's small letter, the watcher-cleared
  A2064 plan, 15 Dec 2026 (#6443).

### Language names

- **Rule:** a language is named in the screen's language, from the country pack's names (Spain:
  the official names, extended with Unicode CLDR), otherwise the browser's own name for it. It
  starts with a capital at the start of a row or label (`Castelán`) and with a small letter inside
  a sentence («amósase en catalán»).
- **Exception:** a list that chooses the app's own language, the guest menu's language or the
  language of a guest's bill on the till writes each one in its own name, whatever the screen's
  language: Español, English, Català, Valencià, Galego (`SUPPORTED_LOCALES`,
  `packages/shared/src/locales.ts`), and Euskara on the guest's menu and bill and on the USB
  installer's screen. The guest menu's button shows a short code: VA for Valencian, otherwise the
  first part of the language's code (PT for Brazilian Portuguese). (A2505, #7495; not an owner decision.)
- **Use:** the pack's `contentLanguageNames` (`packages/country-es/src/content-language-names.ts`
  for Spain), read through `packages/shared/src/content-languages.ts`.
- **Owner decision:** none; the watcher-cleared A2064 plan, 15 Dec 2026 (#6443).

## Patterns

Each kind of thing that repeats across screens has one shared piece that draws it; a screen never
draws its own copy, and a look problem is fixed in that piece. Below, "the
one-of-each spec" is `docs/superpowers/specs/2026-12-02-one-of-each-ui-design.md` and "the till
spec" is `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md`; a spec named by its
file alone is in `docs/superpowers/specs/`.

### Period stepper (‹ title › Today)

- **Use:** `periodStepper` (`packages/ui/src/period-stepper.ts`): secondary ‹, the title, ›, then Today; the title keeps the width of the longest one so ‹ and › never move, and is written as Formats' Month title or Week and date range, or as the year alone. For every week, month or year step; a single day stays one date box.
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 11; 7 Dec 2026, desk ([receipts](docs/developers/design-decisions.md#period-stepper--title--today)).

### Page banner and notices

- **Use:** `wt-banner` (`packages/ui-core/src/components/wt-banner.ts`): one message across the page, at most one action. The action may be a link to another page (`action-href`), drawn as the same button. `wt-banner tone="neutral"` is the grey status strip, used only for a kitchen device's profile change (The kitchen device header). `tone="warning"` is the amber warning strip: edge to edge on the till's orders, and with medium corners and normal-weight words inside a Dashboard page or form (Sales & takings, Cloud services, the period editor), and beside the recovery pack on the Dashboard and in setup. `wt-notice`: a short message beside its subject that fades after a few seconds, or stays with `duration="0"`. `wt-toast`: a dismissible message for success or information, and the Undo bar, with a thin border all round and no coloured stripe; never an error, which is the red line or the floating red box (Refusal line), except a tax-office file or a backup file that could not be prepared, or whose download is refused from its notice, which stays an error toast, with the shared red edge at its start, until A2037 places it (watcher, 20 Dec 2026, A2125, #6507; the backup file, A2323; not an owner decision). On a table's order and a Counter order it sits in the order's column, above any refusal; at every width the page's colour shows behind it, and the foot's white starts at its own top line (lane P's reads of #6138 and #6155, not an owner decision). On a table's order, dishes ready to collect show only as the shared warning strip at the top of that order ("Collect from Bar" when the station is known, or "1 ready" / «1 listo» without it), which stays while they wait and shows only on its own order while it is open; a dish marked ready never brings up a timed notice or anything else that pops up, on that order or while staff are elsewhere (owner, 19 Dec 2026 19:19, removing the timed Ready notice and strip). When staff open an order whose bill has been requested, "Bill requested" («Cuenta pedida») shows as a timed `wt-toast` in the order's foot, in the Undo bar's place; a request that arrives while the order is already open shows no notice. It sits above any Undo bar and any red line, 12 px in from the column's sides, level with the buttons' edges, 12 px above an Undo bar or else 10 px above the foot's line. No dish row or course action sits under it, so its ✕ is never over Fire or Serve all. While it shows over an order whose dishes are all sent, the order opens with the cut course's heading whole, even if that leaves at most one row to scroll to. It fades after 4 seconds, and it does not show while the on-screen keyboard is up or while dishes are being selected. For 400 ms after the foot's buttons change, a tap on them does nothing; a change of amount alone does not start this. A menu tile's hover border shows only on a device with a mouse. (Ready: owner, 19 Dec 2026 19:19. The rest: the watcher, 17 Dec 2026 23:07, 23:27 and 23:32, and 18 Dec 00:09, A1984 §8.3, #6406; not an owner decision.) A successful Send on the till shows no notice (owner, 11 Dec 2026). When a refund ends a cancelled bill, its result ("Refunded €8.00 in cash.") shows in the order's message box for any refund method and stays until staff close it with ✕; so does a refund's result in the message at the top of the Counter or Tables (Refunds entry). Other results fade on their own. The till whose refund ended the bill does not also say the bill is no longer at the table; other tills still do (the watcher, 17 Dec 2026 05:02 and 06:14, A1986, #6294). Leaving a new Counter order with no name, by Back or the counter button, parks it at the device's counter, and back on the Counter's list the shared `wt-toast` says "Parked as No. 31 at Downstairs bar" («Aparcado como N.º 31 en Bar de abajo»), with its ✕ and no tick, at least 8 px above the list's New order row, never over it (A2110 spec §6, frame 1b; the shared toast in place of the frame's dark bar and tick, the owner landing #6464 with that line, 20 Dec 2026). Till: `till-notice-strip` (`apps/till/src/widgets/notice-strip.ts`), the box's staff notices as one line above the screen with "+N". It runs from one side of the window to the other. On Tables, a table's order, Bills and the Counter's list and ticket (where no logo stands above it) it is at the window's top, or below any other notice there. A page's title line follows it directly; on All zones, and in a room on a phone held sideways, the page's padding is left below it instead when no other notice stands above (owner, 28 Dec 2026, start page drawing 06, "Yes, as drawn"; the place on All zones and sideways, lane P's read and the watcher, 29 Dec 2026, A2555-STRIP, #7735, not an owner decision). A guest's waiting order has its own amber line in the same strip, with its own "+N", under a red box notice and above an amber or blue one (Current drawings, "A guest's order that waits for a waiter"). On a preparation box whose restaurant has gone live on another box, it says "This restaurant now sells on another box" («Este restaurante ya vende en otro servidor») in amber, with no second half, for as long as that is so. It comes after any clock or disk notice, so it may sit behind "+N"; the PIN screen shows it too, as the last line.
- **Cloud services, before the switch to live sales:** on the main box only, one `wt-banner tone="warning"` for each menu whose printed address will open no menu after the switch, in normal-weight words, 16 px under the card's content and 8 px apart, 16 px above Connect to Cloud (or Sign in to Waitron Cloud), and above Check connection and Connect this venue. A refusal at Connect this venue sits under it; one at Connect to Cloud stays above the card's state line. It reads "[menu]: links and printed QR codes for addresses ending in /[address] will stop working when you connect." («[menu]: los enlaces y los códigos QR impresos de las direcciones que terminan en /[address] dejarán de funcionar al conectar.») and stops nobody (owner, 23 Dec 2026: the warning, 11:49, "Land it, add a warning"; its look at Connect this venue, 18:17, "Land it when green (Recommended)"; the main box only, lane A's, not an owner decision; A2314, #6991).
- **Cloud services, a restored box:** on the main box only, a filled button with Connect to Cloud (outlined; Sign in to Waitron Cloud where the ordinary card says that) after it, or under it on a phone or where there is no room. The filled button is Request reconnection, then Check reconnection once pressed. When the saved request cannot be read, it is Get a fresh reconnection request, under the red line, with no introduction. Connect to Cloud stays in all of these until the reconnection is approved; then Check reconnection stands alone. The red line about the saved request goes once a connection has started (lane P's and the watcher's, not an owner decision; D793, #7513).
- **Station's Changes to orders:** one row per change on the card surface, a 1 px border all round in the border colour with medium corners and no coloured edge, its kind in bold with its icon, then the dish, order and table, then the dish's note and the guest's red allergy lines, and its own Got it («Entendido») button at the row's end (below on a phone). "Allergy changed" carries the warning triangle in the label's colour, growing with the board's text size. Drawn in `apps/till/src/widgets/station-queue.ts`, not `wt-toast` (reason in shared-pieces.md). No frame; the watcher, 14 Dec 2026, after lane P's read of A1998, built in #6609; not an owner decision.
- **The kitchen boards' Undo bar (Station and Pass):** after a whole-card move on Station (Start, Start all, Ready, All ready or Back to Preparing) or Ready or Fire on the Pass, the shared `undoBar` (`wt-toast variant="bar"`; its place and colours in `apps/till/src/screens/kitchen-undo.ts`) shows for five seconds. A newer whole-card move replaces it. It names the table by its short name, once however many of its bills moved and without their names, and joins the tables of different bills with "·"; a counter order by its name; and any other order by its number, "#3". A named counter order being taken to a table shows the table, then its name. The course follows; when there are two or more, the Pass joins them with "+" and Station leaves them out. It is centred 26 px above the bottom edge, or higher so that it clears the till's bottom bar where one shows, always above any refusal box, and at least 60 px tall. It is dark on a light board and light on a dark board, with no border and the shared 8 px corners; on a phone it keeps 12 px clear at each side. Its words are 19 px semibold, "D3 · Sharing plates moved to Preparing" («D3 · Para compartir ha pasado a Preparando») or, after Fire, "D3 · Sharing plates fired" («D3 · Para compartir en marcha»), with Undo («Deshacer») at the right in 19 px extra bold, sky blue on the dark bar and teal `#007392` on the light one; both follow the board's Text size. The board does not scroll or jump, and while the bar shows, the last card can be scrolled clear of it. The till's other Undo bars stay dark in both themes.
- **Owner decision:** that a restaurant now sells on another box, on the till, frame `3-till-after-switch`, 23 Dec 2026 12:05 (desk `done/20261223-0930-b-a2305-1-practice-to-live.md`), A2305; the same line on the PIN screen, frame `3b`, 24 Dec 2026 10:47 (desk `done/20261223-2328-b-7008-old-box-notice.md`), #7008; its place among other notices, lane P's reads, not an owner decision; notice strip, 12 Oct 2026, `2026-10-19-a798-degraded-trading-design.md` §6; Undo bar, 2 Dec 2026, one-of-each spec, Round 11; on Station and the Pass, spec `2026-12-11-a2008-kitchen-boards-design.md` §3.6, frame `k4`, 11 Dec 2026, built in #6640 (Station), #6657 (Ready on the Pass) and #6684 (Fire on the Pass); undoing Fire prints "FIRE CANCELLED · HOLD" at each printer that got the ticket, the owner, "Print the slip (Recommended)", as the watcher recorded on 20 Dec 2026 at 21:15; one slip per dish, and refusing Undo when one of those printers is switched off, the watcher, 21 Dec 2026 16:03, not an owner decision; the word "fired", the plan the watcher cleared on 20 Dec 2026 at 20:23, not an owner decision; the box reversing the Pass's moves, the owner, 19 Dec 2026, "Undo on the box", as the watcher recorded at 19:13; how the bar names the order, lane P's read of #6657, not an owner decision; its place above the till's bottom bar and the refusal box, the watcher, 21 Dec 2026 01:43 and 02:19, not an owner decision; `wt-banner` itself: none recorded ([receipts](docs/developers/design-decisions.md#page-banner-and-notices)).

### "Can't reach the box"

- **Use:** the one failed-load panel (see Couldn't load) with the no-WiFi icon and "Can't reach the box." in bold: `wt-banner variant="panel"`, drawn by `packages/ui-core/src/danger-panel.ts`.
- **Owner decision:** 27 Nov 2026, the till spec §7.17 and §9.11 (frame `cf` 4); 7 Dec 2026, desk ([receipts](docs/developers/design-decisions.md#cant-reach-the-box)). The frame's WiFi sentence goes, by the 5 Dec refusal rule.

### Refusal line

- **Which look:** the place decides, not the message. Where there is a row of buttons (every form, window, sheet, sign-in step, setup or box page, and the till's order screens, a table's and the Counter's), a refusal is **the red line** above them. Where there is none (a list's row action, an item that no longer exists, the floor map, the kitchen boards, the Counter's list, a save refused after its window closed), it is **the floating red box**. A window's or till sheet's step whose choices are themselves its buttons or rows (the Refund window's "What is the refund for?"; a till sheet's reasons, stations or tables; the sent dish's "Has the kitchen started it?"; the choice sheets Changed dish and Check discounts, where a refused discount's line sits under that discount's own choices) draws the red line 16px under the last choice. On the Refund window's choices, why a turned-off choice must wait is that same line, never inside the choice: a refused press first, then each different reason once, each its own line and sign, 12px apart (lane P's read of A2118, #6488; not an owner decision). When the line would be below the visible rows, on opening or later, the sheet scrolls its rows just far enough to show it with the sheet's usual space beneath; the buttons do not move (watcher, 17 Dec 2026 10:12, A2037-3 PR 3, #6322). On a table's order, a menu section that disappears while the menu is open is the red line in the order's foot, above Pay and Send ("This menu section is no longer available."); the menu shown on its own, with no foot, shows it as the floating box. Finish table's "A bill for this table is still unpaid." is the red line at the top of the order's foot, under the foot's divider and above "Still to pay", with its own Take payment and Print the bill 8px under it at their ordinary size. Reopen bill's window draws its line under the window's text, its own Mark sent dishes served and Stop these dishes and reopen 8px under it at their ordinary size, then the Stop explanation and the dishes not yet served. Move to, Close for today, Take over, Department transfers, Split and Print the bill draw the red line above their buttons, under the divider (watcher, 17 Dec 2026 15:36 and 15:41, A2037-3 PR 4, #6352, inside the owner's one-look rule of 13 Dec 2026; not an owner decision). The receipt step after Paid draws the line 16px under its print panel, level with the panel's left edge (lane P's reading, A2037-3 read 1, built at the watcher's 05:17 instruction, 17 Dec 2026). After payment, the red line sits directly above the action that retries what failed. On a receipt opened from Bills it sits in the foot under the divider, above the receipt actions and level with them. On Customer document and Bills it sits above Print payment slip. On Pay's Payment taken panel it sits under "Payment taken." and above Print payment slip. On the Counter's paid card it sits under the card's divider, above Handed over. On the refund acknowledgment, on both routes (after a refund and from Bills), the line sits 16px under the acknowledgment and above Print. A refused invoice-printer save sits above Retry. A refused invoice delivery sits inside the "Full invoice not delivered" panel, above its buttons. On the device sheet, "The camera is not available." sits above Done, and the scanner is hidden (lane P's reading, A2037-3 PR 7, built in #6409, inside the owner's one-look rule of 13 Dec 2026; not an owner decision). On Pay's card-waiting screen, which has no foot, "Could not stop the reader." is the red line 16px under the waiting time, with Cancel payment 12px under it so the stop can be tried again; the line and Cancel payment start at one left edge, centred as a pair. While no stop has been refused, Cancel payment is centred 24px under the waiting time. When the reader is not set up on this device or not held by it, the screen shows its refusal with no Cancel payment, because Cancel cannot work while that charge runs; the screen ends when the charge answers (the watcher, 17 Dec 2026 20:54 and 21:20, A2037-3 PR 6, #6394; not an owner decision). On the Counter's card-waiting state, which shows "Tap or insert card…" and no waiting time, "Could not stop the reader." is the red line 16px under that prompt, with Cancel payment 12px under it; each is centred on its own in the order column (the watcher, 18 Dec 2026 00:36; lane P's reading, A2037-3 PR 7, built in #6409, inside the owner's one-look rule of 13 Dec 2026; not an owner decision). Where the reader's amount warning ("The reader was asked for €30.00 and took €25.00.") shows with another refusal, on Paid, the receipt step after Paid or the Customer document window, the other refusal's line comes first and the warning's second, 12px apart (lane P's reading, A2037-3 PR 6 read 2, #6394). On setup's page for a restaurant that cannot be opened, the red line sits above the two choice rows, 12px from them. On Main box or spare, which has Back under its rows, the line sits 16px under the rows and 12px above Back. On setup's First setup and First setup was interrupted, the red line sits 16px under the content and 12px above Reconnect, the press that retries what failed (A2037-5 plan, cleared by the watcher 18 Dec 2026 02:11; built in #6423; not an owner decision). On setup's Done page, a refused master key (including one from the automatic time check) or a refused clock change is the red line 16px under the two times, or under the introduction while there are no times yet, and 12px above Confirm the time and This device, which both stay; the automatic retry and same-device notes stay plain notes (watcher, 18 Dec 2026 02:11; hiding the empty times, watcher, 18 Dec 2026 03:26; built in #6423; not an owner decision). On setup's Review, an AEAT refusal that Waitron can explain is one whole sentence with the value typed, then a row for each value with its own Edit, drawn like Review's own rows and not in red, then AEAT's code and words in smaller text. A certificate AEAT does not accept keeps its own sentence. Any other refusal reads "AEAT refused the test." with any code and words AEAT gave below (the owner asked on 22 Dec 2026, "What id? What should they correct?"; the wording and an Edit for each value, the watcher, 10:23; the rows, the watcher, 11:47; their look, lane P's read; built in #6708; not owner decisions). On the box's Set up secure connection page, a failed Repair or Reconnect is the red line 16px under the status line, or under the certificate help when Reconnect sits below it, and 12px above the button that retries; it moves with Reconnect, is added only when the attempt fails, and goes at the next press or Stop (watcher, 18 Dec 2026 02:11 and 03:42; built in #6427; not an owner decision). Carry on sent over HTTP is refused as the red line 16px under the waiting page's text, with no sign-in form or button and only the card's own padding beneath it (watcher, 18 Dec 2026 02:11 and 03:36; built in #6427; not an owner decision). On print agent setup, a refused Join a new network or Cancel reset, while that button is still shown, is the red line directly above it, reading "Request unsuccessful, please try again." («No se pudo completar la solicitud. Inténtalo de nuevo.»). When the button has gone, including a Save on an agent that has already joined, the line says what failed and sits after the connection status or details; with no connection details it sits after the address introduction, above the fields, or after the fixed address. Where nothing follows it, only the card's padding sits below, and the Bluetooth notice stays last (A2126 plan, cleared by the watcher 20 Dec 2026 03:13; built in #6499; not an owner decision). Carry on's handover and newer-main-box messages, a wipe in progress and the unavailable clock page describe the box's state and are never the red line (watcher, 18 Dec 2026 02:11; not an owner decision). On Pay's **An amount**, an earlier card's late result is the red line above the question, because a line in the foot would move the keys while someone types. A field's own error stays under the field (Inputs, "Error"); a wrong PIN has its own look (PIN and approval steps); content that could not load is the failed-load panel (Couldn't load); the box's own state is the notice strip, the alerts or the stop screen, never the line or the box.
- **Words:** what failed, in the person's terms, never what to do next; the choices left stay on screen as controls. It never sends the person to somebody else ("Contact support", "Ask your administrator", "Ask whoever installed"): where a choice needs more rights, an administrator or the owner signs in there and then, and a safe Stop comes before anything destructive (owner, 25 Oct 2026). A field's own message is not a refusal line (Inputs / Fields, "Error"). Unknown cause: "Request unsuccessful, please try again." A notice on another page names what failed instead: "The invoices for {month} could not be prepared.", "The backup file could not be prepared." (A2323; not an owner decision). Two exceptions on the till. The owner's of 12 Dec 2026 (A1945, #5670): when **Check again** has not settled a card payment, the line ends "Check again, or ask a manager to finalise the payment in the dashboard.", or "Ask a manager to finalise the payment in the dashboard." where the device cannot check again. After a check on a whole bill or selected dishes the line says only what failed (A2092, #6263); the exception still covers a device that cannot check, and paying in equal shares or an amount until A2092's next part. The till never links to the dashboard for it. The till's full-disk refusals keep "Tell a manager" ("Not saved: the box is out of disk space. Tell a manager."), the owner's of 28 Oct and 6 Nov 2026 (A1127, A1384; `docs/developers/conventions-ui.md`, "Refusals say what failed"). When the amount to pay changes while Pay is open, the line adds "The bill changed while you were paying." after any refusal it shows. Pay's unsent-dishes refusal does not name the bill Pay is open on; when another bill's unsent dishes stop the payment, the sentence starts with that bill's name ("4 · Bill 2. This bill cannot be paid while it has unsent dishes.") (A1976 plan, `docs/superpowers/plans/2026-12-09-a1976-refusal-box.md`, built in #6346; not an owner decision). At a table, when a payment, discount, refund, dish change or send is refused over a card payment or refund in progress on a bill other than the one open, or because that bill is printed or closed, the sentence starts with that bill's label and a colon: "Bill 2: This order already has a card payment in progress."; when the till does not list that bill, the label is "Another bill" («Otra cuenta») (A1950, built in #6647; not an owner decision). After Other card machine, Pay's unsent-dishes refusal is followed by "Any charge made on the card terminal still stands." («Si ya se hizo un cobro en el datáfono, no se ha anulado.»), whether the box or the till itself refuses. Cash and a connected reader show the first sentence alone (the watcher, 22 Dec 2026 17:36, A2291, built in #6882; not an owner decision). A missing permission names who lacks it: the person signed in reads "You don't have permission to do that." («No tienes permiso para hacer eso.»); a manager whose approval PIN was refused reads "This person does not have permission to grant approval." («Esta persona no tiene permiso para dar la aprobación.»), in the approval window and on the screen behind it once the window closes, except where the box checks the operator's own right (Remove discount, adjustments). A Dashboard request refused because nobody is logged in, the Veri\*Factu filing pages included, reads "You are not logged in." («No has iniciado sesión.») (owner, 9 Dec 2026 21:50, refusal-look NOTES 640–646; the narrowing, watcher, 17 Dec 2026 17:13; "don't" and the filing pages, watcher, 17 Dec 2026 17:28; built in #6358). This covers refusals only: a Dashboard alert that refuses nothing keeps its instruction ("Check its date and time").
- **Waitron Cloud's identity check** ("Verify it's you", and the window that deletes backups): a refused passkey, too many tries or an unknown failure is the red line; in the panel it stands above Use a passkey. A wrong or badly typed code is the box's own error. A passkey prompt the person cancelled is not a refusal: "The passkey prompt was cancelled. Nothing changed." («Has cancelado la solicitud de la llave de acceso. No ha cambiado nada.») is an ordinary line. When the session has ended, the page goes to Sign in (lane P's reads, D780, not an owner decision).
- **The red line:** the warning sign (`dangerIcon`'s triangle, `packages/ui-core/src/danger-icon.ts`, 20px), an 8px gap, then the sentence in bold (`--wt-font-weight-bold`) 16px, line height 1.35 rounded up to a whole pixel, in `--wt-color-danger` in both themes, wrapping evenly, starting level with the buttons' left edge, on PIN screens too; 16px below the last field or content and 12px above the buttons; the same on the till, the Dashboard, setup and the box's pages. Where the buttons have a divider above them, the line sits under the divider. A note in the same foot ("A corrected receipt prints.") sits above the line, never between it and the buttons. Each thing refused has its own line and sign, 12px apart. It is read out as an alert and stays until the person's next change or press. On an order screen a line saying what became of a payment stays through a change to a dish and goes at the next press; in a window the line goes when the window clears it, and one that states something still true stays while it is true. On the till, a window's own refusals (Customer document's drawer, printing and handing over) show on that window's red line, and a new floating box waits until the window closes. An order's own red line is drawn behind the window, which stays in front and keeps focus, and its actions work once the window closes (watcher, 17 Dec 2026 03:59 and 05:27, A2037-3, inside the owner's one-look rule of 13 Dec 2026). While a table's order loads on a phone, the line sits above the greyed Menu button. On the Dashboard's menu editor, a refused or out-of-date **Publish now** is the red line on its own row 16px under the heading line, starting at the page's left edge, above the tabs, while Publish later and Publish now stay at the end of the heading line; on a phone, where the buttons sit under the heading, the line sits between the status and the buttons, 16px under the status and 12px above the buttons. It stays while the preview refreshes (owner, 17 Dec 2026 10:26, "Keep it (Recommended)", A1912, built in #6310). On Products, a refused download of a takeaway VAT correction's report is the red line inside the notice that recorded the correction, 12px above its Download the report button; the notice then stays until ✕ (watcher, 17 Dec 2026 11:20, A1912, #6334; not an owner decision). On Backups, a refused Back up now or Download is the red line directly above those two buttons, or in their place when neither shows, one line each when both are refused; above the filled button too where it stands with them; on the Scheduled backup page, a refused Turn off scheduled backups or administrator sign-in is the red line directly above that button, inside the page's stack of buttons, and the permission refusal shows once, above Sign in as an administrator; a failed reload after Save is the red line at the foot of the form, above Save changes or Turn on backups, and it ends with the reason where there are words for it; Save changes is quiet again after any save that did not load, until something is changed, but on a box with backups off, Turn on backups stays ready (A1912 plan, `docs/superpowers/plans/2026-12-16-d-a1912-dashboard-refusals.md`, cleared by the watcher 16 Dec 2026; the one permission line, the watcher, 17 Dec 2026 17:28; built in #6356; not an owner decision). On Sales & takings, Bills from before a switch or restore and Fiscal filing, a refused Download, Refresh or Export is the red line 16px under the page's description and 12px above that row of buttons, which moves down by the line's height. On Invoices, a refused month download is the red line on its own row 16px under the guide link, starting at the page's left edge and 12px above the date controls, while Download [month] stays in the heading. In View details, a failed invoice delivery is the red line under the foot's divider, above Close, Print…, Send the email again, Send to another address and Download PDF, which do not move. In Find a customer, a refused Download ZIP is the red line directly under the selection bar, with the ticks kept. When this account is no longer an administrator it ends "Signing in as an administrator signs you out here first.", with Sign in as an administrator 12px under it. In Recover from an invoice identity conflict, a missing confirmation is the field error "Both confirmations are required." under the two switches, and each unchecked switch announces it (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision). In the Calendar's opening-hours and staffing editors, a refused Save is the red line under the editor's top bar, 16px under it and starting at the editor's left edge; on a phone, where the buttons move to the foot, it is the red line under the foot's divider, 12px above them. In opening hours, a failed read of the special day being edited is the failed-load panel (Couldn't load); edits a refresh dropped ("Winter was removed; its changes were dropped.") are plain status text in the header, not red. A refused Copy, or a refused fill in the rota's slot picker or open-slots menu, is the red line inside the picker, 16px under its last choice and 12px above its buttons. A season or special day that no longer exists, or a special day the person may not open, is the floating red box just below the Calendar's date controls and its "Today is …" line, which stay visible; it may cover the "Now" line under them and the top of the season buttons' outline. It reads "This season is no longer available.", "This special day is no longer available." or "You don't have permission to do that." («Esta temporada ya no está disponible.», «Este día especial ya no está disponible.», «No tienes permiso para hacer eso.»), each on one line at 390 px (special days, A2127, built in #6503). On the Rota, a late fill or a refused Change this week is the same floating red box as a shift link's, just below the week's day headings; a newer one replaces the older, and the next action on the rota clears it, while a click on empty space leaves it (A1912 plan, `docs/superpowers/plans/2026-12-16-d-a1912-dashboard-refusals.md`, cleared by the watcher 16 Dec 2026; failed reads and dropped edits, the watcher, 17 Dec 2026 20:34; built in #6391; not an owner decision). On Profile, a refused Add passkey, Set up or Download is the red line at the top of its row, under the row's divider and starting at the row's left edge, above the row's label and button; the button keeps its place at the right edge and the row moves down by the line's height (watcher, 18 Dec 2026 01:22 and 01:28: "A refusal must never move the control the person is about to press again"; built in #6419; not an owner decision). On Users, a download refused because this account no longer has administrator permission is the red line 16px under the filters, ending with what the sign-in does ("Signing in as an administrator signs you out here first."), with Sign in as an administrator 12px under it and the table 12px under that (A1912 plan, cleared by the watcher 16 Dec 2026 and split 17 Dec 2026 23:46; built in #6419; not an owner decision). On Box status, a refused Free is the red line under the heading, above the Updated line and the page's panel. A refused clock confirmation or Retry now is the red line inside its row, under the row's text, with the row's buttons kept at its right; on a phone, where the button falls under the text, the line sits directly above it. A refused restart is the window's red line above Stop and Restart. On Diagnostics, a refused change of logging detail is the red line 16px under the heading and 12px above Turn on detailed logging, and the button row moves down by its height. A refused review of descriptions sits under its heading, above Refresh descriptions. On Email, a refused Resume sending is the red line 16px under the pause's text and 12px above Resume sending. On Cloud services, a refused check is the red line 16px under the card's content, above Check connection, with no focus ring. When an unpublished menu stops Connect, the line reads "[menu] is unpublished." («[menu] está sin publicar.»), and its own button, **Review and publish** (or **Sign in for this action** without Manage menus), sits 8px under it, 12px above Check connection or 16px above the card's state line (owner, 23 Dec 2026 11:49, "Land it, add a warning", shown the line with Review and publish; the sign-in button and the spacing, lane P's reads, not an owner decision; A2271, built in #6896). On the connected page, a refused Refresh status is the red line under that button, in the first card; a refused switch is the red line under its own row, 16px below it and inside the card's edges, with its own button under it; a refused Stop Cloud access is the red line in its window, and so is a refused change to Dashboard outside the restaurant while its window is open; for somebody who is not an administrator the line stands under its row, ending "Signing in as an administrator signs you out here first.", with Sign in as an administrator under it (lane P's, not an owner decision; A2461, #7539). A refusal above a Dashboard page's own buttons moves them down; Profile's rule that a refused control keeps its place covers its rows only (watcher, 20 Dec 2026 01:30, A1912 Box and alerts, built in #6471; not an owner decision). On the Dashboard's sign-in, the reason it reopened (the session expired, or the account was suspended) is the red line above the step's Continue; editing a field or pressing a control clears it, and a passkey offered in the background does not replace it. In the master key box (Dashboard and setup), a failed Copy or Print is the red line above Download, Print and Copy; Download stays available. In the shared QR scanner (`wt-qr-scanner`: the master key's scanner, the till's Hardware and Pay), a code that is not the one asked for is the red line under the camera, wrapping evenly, while scanning carries on (A2125 plan, cleared by the watcher 20 Dec 2026 03:08; built in #6507; not an owner decision). In Add a printer, a refused found printer is the red line under the divider, above Close, starting with the printer's name ("HP LaserJet — That office printer wasn't found."). A printer setting that is no longer available is the red line above Close in the printer's details window. Turn off [card provider], refused because readers are still switched on, is the red line above Cancel and Turn off, naming the readers and ending with a full stop ("These card readers are still switched on: Front reader."); Open Card readers stays a separate link under the window's explanation, outside the line (watcher, 18 Dec 2026 05:11; not an owner decision). Pair a new SumUp reader keeps its width when pairing fails or expires, showing its title and the red line above Back and Try again; when a status check times out, the form stays and the line sits above Back and Pair (A1912 plan, cleared by the watcher 16 Dec 2026; built in #6438; not an owner decision). On Customer menu, a failed Copy is the red line under the button pressed, scrolled clear of the footer (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision). The QR label's refused copy and the NFC sticker's refused write or lock are the red line under the window's divider, above its buttons (QR, the watcher, 22 Dec 2026 06:26; NFC, lane P's read 1; #6783; not an owner decision). On My hours' day and Check your times, on the till and the Dashboard, the red line sits 12px above the buttons. It starts at their left edge, except in the Dashboard's day window, where the buttons are at the right and the line starts at the content's left edge. On the till's My hours week and month, it sits above Retry read or Retry response (lane P's reading, 22 Dec 2026, #6760; not an owner decision). A refusal's own button (Full invoice) sits 8px under its sentence at its ordinary size. Where the buttons are fixed to the foot of a window or screen, the content above gives up the line's height and the buttons do not move; on a full-page form the buttons move down by its height; no room is kept for it in advance. Drawn once, by `formMessage` and `wt-form-actions`' `error` (`packages/ui-core/src/components/wt-form-actions.ts`); the box's string-rendered pages draw it with `formLine` (`apps/server/src/guide-pages.ts`) from the same style text (`packages/ui-core/src/form-message-style.ts`).
- **The floating red box:** pale red, the warning sign, one factual sentence ("This [item] is no longer available.", or the specific reason) and a thin ✕. It always floats over the page, also over a button, and never has a row of its own (owner, 10 Dec 2026, "Always float it, as on Orders", and 22 Dec 2026, "Always float"): on the Dashboard just below a list's headings, where it may cover the first row, or at the top of an open editor's scrolling body. On a shared table with no rows or no search matches it starts at the empty table's top edge, as wide as the table, where it may cover the empty sentence and any button under it; a long message runs past the table's end, and nothing moves (the place, built in #6850; not an owner decision). While a shared table loads, the box starts at the loading frame's top edge, where it may cover the first grey shape. After 5 s "Still waiting for the box…" sits over the last grey shape while the red box shows, and over the first when it does not, so both can be read. Under a plain error, or under the table's own failed-load panel when no rows are kept, the box sits 8px below, so the error can be read and Try again pressed. The table and what follows it do not move (A2286, #6889; the places are lane D's and lane P's, not an owner decision). On the till it floats above its bar, or 8px above the floor's paging dots, where that is the only foot. Two refusals at once are two boxes, 8px apart, the app's above the floor's own; ✕ closes only its own box. Two boxes means two sources at once; a newer refusal on the same list replaces the older one, and closing it brings neither back (watcher, 17 Dec 2026 12:09, A1912, #6334; not an owner decision). On Approvals, a refused Approve or Reject is the floating red box just below the heading of the list it came from (Shift swaps or Absences), as wide as that list, under that list's own failed-load panel when it shows, where it may cover the first row; the page's one panel stays above, under the page heading, with its Try again uncovered. On My schedule, a refused Accept is the same box just below Swaps offered to me («Cambios que me ofrecen»), where it may cover the first swap. On To approve, a refused Approve, Edit or Decline is the same box just below Asked to change, across the cards, where it may cover the first card (the watcher, 18 Dec 2026 00:00, after lane P's read 1 of A1912's People; built in #6402; not an owner decision). On Choose a device, a choice that could not be saved is the same box just below the page's heading, where it may cover the first group's label and first row (the watcher, 22 Dec 2026 01:31, after lane P's read 1; built in #6745; not an owner decision). The page scrolls back to its heading so the box is in view, also after a row far down the list (lane H's A2240, #6771; not an owner decision). On Users, a refused download other than a lost administrator permission, and on Access roles and Staff roles a refused or vanished role, is the floating red box just below the list's headings, where it may cover the first row. On Overview, a refused Dismiss or Undo of Still to do is the same box just below that card's heading, or under the page's date when the card has gone (lane P's read, not an owner decision; #7742). On Servers, a refused Check or Dismiss of a box asking to join is the floating red box just below the Boxes asking to join heading, as wide as the requests; it may cover the first request. On Modules, Card readers and each tab of the Printers page, a refused row action, or a printer or card reader that no longer exists, is the same box just below the list's headings, where it may cover the first row; on a Card readers list that loaded with no rows it sits just below the search (A1912 plan, cleared by the watcher 16 Dec 2026, and 18 Dec 2026 04:51; built in #6438; not an owner decision). On Drawer close history, a refused reprint is the floating red box just below the Drawer filter, and below the "Pending counts show for any date." note when it shows, where it may cover the first drawer. On Cancellations and discounts, a refused reorder, or a reason that no longer exists, is the floating red box just below the headings of the list it came from (Cancel reasons or Discount reasons), where it may cover the first row; a saved link that names only an id shows its box below Cancel reasons' headings. On Image library, a refused delete is the floating red box just below the photo count, where it may cover the first photos (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision). On Print queue, a **View printout** link to a finished job carries its queue page; when the job is not on that page, or the page number cannot be read, the queue opens on that page with no preview and the floating red box reads "This printout is not on this page." («Esta impresión no está en esta página.»); a drawer job, or an A4 job that is not an invoice, reads "This job has no viewable printout." («Este trabajo no tiene una impresión que se pueda ver.») (A1844, plan cleared by the watcher 19 Dec 2026 23:57; built in #6483; not an owner decision). On Hours, a refused Approve, Edit or Decline is the same box just below the selected day's heading, across its card, as on To approve. On Alerts, a refused Mark handled is the floating red box just below the Open table's headings, where it may cover the first row; the page's failed-load panel stays above the search. In the alerts bell it floats just below the bell's Alerts heading, where it may cover the first alert. When the bell's own read has failed, the box sits just under that panel, so Try again stays uncovered. When the refused alert was the last one, so the bell has no rows, it floats in the same place, where it may cover the empty sentence, which stays under it, or See all alerts when the bell's own read has failed. A box taller than the panel runs past the panel's end; in a window under 384 px (24rem) tall the panel scrolls instead, so ✕ can be reached. ✕ closes only the box and leaves the bell open (the place, watcher, 19 Dec 2026 23:16, A1912 Box and alerts, built in #6471; with no rows, floating since #6850; not owner decisions, except that it always floats). On My hours, a refusal while Fix my hours is open is that window's red line; a refused retry after Questions has closed, a link that names no real day ("This link does not name a valid work day." / «El enlace no indica una jornada válida.») and a question that no longer needs an answer ("This question no longer needs an answer." / «Esta pregunta ya no necesita respuesta.») are each the floating red box 8px under the week controls' row (12px clear of the drawn buttons), where it may cover the week's total, leaving the question card, Check your times and the week controls uncovered (A1912 plan, cleared by the watcher 16 Dec 2026 and split 17 Dec 2026 23:46; built in #6419; the two link refusals, A2221 plan, built in #6865; not an owner decision). On the kitchen boards and Pass, a refused reopening of the station sits above a refused ticket's box. A ticket's box starts with the ticket ("#1 T1: …"). A kitchen board or My schedule, scrolled to its end, lets its last card or control clear the boxes. On the till's To approve, a refused decision is the floating red box 8px above the bar, and the list, scrolled to its end, clears it as My schedule's does; while the box has not answered, it has no ✕ (the watcher, 22 Dec 2026 03:58, #6760; not an owner decision). On the till's Bills, a refusal on the list is the floating red box 8px above the bar and 12px in from each side. The list and its header do not move, and the box may cover the last row or Show more until ✕. A late card decline is a second box under it. Opening a bill clears both. Opening a receipt or a refund clears the refusal but not the decline, which is still on the list after Back; ✕, a newer decline or leaving the list also ends it. The reader's amount warning stays through all of these, until ✕, the next payment's result or sign-out (built in #6859; when each one clears, the 8px and the order of the boxes are not owner decisions). A screen with no bar under it puts the box 8px above the bottom edge of the screen. In the till's More sheet, the box sits 8px above the sheet's top edge, so Retry read and Log out stay visible. Losing clock access shows in the page's own stack, above New order on the Counter. (Lane E's build of A2037-3 PR 2, #6306, inside the owner's one-look rule of 13 Dec 2026; the bar's height, the watcher, 17 Dec 2026 06:56; not an owner decision.) While a table's order loads on a wide till, the box sits 8px above the bottom edge of the screen, across both columns (watcher, 17 Dec 2026 04:26, A2037-3). On the Dashboard, a save that fails after its window has closed ("The schedule change for Lunch was not confirmed.") is the same box at the top of the shell's pop-up stack, at the right on a wide screen and across the page on a phone. It sits below the page's heading, tabs, list toolbar and column headings, the floor plan editor's buttons and, on Overview, a card's own failed-read line, so it covers none of them; it may cover a first row or card or the top of the floor grid. It sits above any alert pop-ups and follows the page as it scrolls, keeping its ✕ in view. Unlike other boxes it stays when the person moves to another page, until ✕, a newer one, or signing out; ✕ puts focus on the page heading (A2125 plan, cleared by the watcher 20 Dec 2026 03:08, placement 04:01 and 04:05; built in #6507; not an owner decision). On Bookings, the notice that a corrected receipt or invoice was not sent, after a No-show, Cancel or Refund… that went through, is the same box at the top of the list, 16 px below the Date field, at every width, where it may cover the first booking; when the failed-load panel shows, it sits 12 px under that panel instead. When the list scrolls, it stays at the top of the view with its ✕. A refusal on Bookings floats in the same place; if one arrives while the notice shows, it takes the notice's place, and closing it does not bring the notice back (the notice, the watcher, 21 Dec 2026 09:24; staying in view and the refusal's place, lane P's read; built in #6674, the notice floating since #6850; not owner decisions, except that it always floats). On the Customer menu tab of a menu or a set menu, a style that no longer exists is the same box, shadow and ✕ included, 12 px below the Style line and as wide as the tab's content, where it may cover the controls below. Where a phone hides the Style line, it sits 12 px below Settings and Preview. It goes with ✕, opening the style window, leaving the tab, switching Online and Print or Settings and Preview, or choosing a preview language. ✕ puts focus on Change…, or on the page's heading where the Style line is hidden (the place, the watcher, 22 Dec 2026 10:47, after lane P's read 1; built in #6802, floating since #6850; not owner decisions, except that it always floats). Any other box stays until ✕, the next action, or its cause going away. On the till, when the box refuses to print the receipt a closed bill is owed, or does not answer, the message also shows after the till has left that table or order: the floating red box on Tables and the Counter's list, the red line on an order screen. It starts with the bill's name, as it was when the print was asked for, and a colon: "4 · Bill 2: Receipt could not print." («4 · Cuenta 2: No se pudo imprimir el ticket.»), a table's only bill included ("4 · Bill 1"). A party with a name of its own is called by that name instead of its table. Several bills of one table read "4: Receipts could not print." («4: No se pudieron imprimir los tickets.»); bills of different tables each have their own named sentence in the same box. A Counter order has its own name, or "No. 7" without one. A bill paid from Bills may have only its receipt's label, and a bill the till cannot name has the sentence alone. A full invoice with no original printed, queued or emailed reads "Full invoice not delivered." («Factura completa no entregada.»), after any receipts of the same table. It adds no reason. The box stays through other actions until ✕ or sign-out. A bill leaves it once the box accepts that bill's receipt or invoice from this till: Print again, a reprint, a print from the documents window, an email, the address given at Pay included, or the till asking again. Sending a document again after changing its customer does not clear it. On an order screen the next press ends it, as for every refusal there. Only the person signed in when the print was asked for sees it. A device with no receipt printer shows nothing here; Alerts lists that receipt. (That the till must say it, for every payment: the watcher, 24 Dec 2026 23:32; the no-printer case, the watcher, 25 Dec 2026 04:26; the customer change left as it is, the watcher, 25 Dec 2026 04:49; the name and when it ends, lane P's read; not owner decisions. A2384, #7168.) A word too long for its line, such as a long guest name, breaks inside the box, clear of the ✕. Drawn by `wt-banner variant="floating-dismissible"` with `ListRefusalActions` (`packages/ui/src/list-refusal-actions.ts`) on the Dashboard, and, on the till, `RefusalBox` (`apps/till/src/widgets/refusal-box.ts`), with `FloorRefusalBox` (`apps/till/src/screens/floor-refusal-box.ts`) placing the same box on the floor.
- **Not yet moved:** screens still being moved onto these looks show their old one until A2037's parts reach them (`docs/superpowers/specs/2026-12-13-a2037-one-look-per-error-design.md`, "Retired", lists every look that goes). Switch profile's window keeps a form's width (#5670) and grows by the line's height while a refusal shows (watcher, 15 Dec 2026, A2063, inside the owner's one-look rule of 13 Dec 2026).
- **Owner decision:** the words, 5 Dec 2026 (`docs/developers/conventions-ui.md`, "Refusals say what failed"); alerts keep their instructions, 15 Dec 2026; one look per place, 13 Dec 2026, A2037 spec (part 1 built in #6054, part 3's first PR in #6290, its till sheets in #6322; the line at the left on PIN screens and under the Refund window's choices is lane P's reading of it); the box for lists, 8 Dec 2026, and always floating, 10 and 22 Dec 2026 ([receipts](docs/developers/design-decisions.md#refusal-line)).

### Loading

- **Use:** `watchFirstRead` and `firstReadNotice` (`packages/ui/src/first-read*.ts`) with `wt-placeholder`; `wt-data-table`'s `loading`. Nothing for 0.3 s, then still grey shapes where the content will be, then after 5 s "Still waiting for the box…". Never a lone "Loading…". Shapes stand only where content will arrive. When a read only decides whether a button may be pressed (Clock in and End break on the till, and Hand over on Servers), the button stays in place, not pressable, with a spoken label and, after 5 s, the shared slow notice; no shapes. On Hand over the slow notice sits 12 px under the guide link, in a strip that keeps its height after the read succeeds, so the button does not move; a failed read's panel takes its own height there and the centred window grows (the wait, the watcher, 22 Dec 2026 07:05; the kept strip and the 12 px, lane P's read 1; the failed panel's height, as built; A2225, #6783; not an owner decision). In Check your times, questions already loaded stay where they are during a refresh, their answers not pressable, with the slow notice under them (the watcher, 22 Dec 2026 03:08, A2222, #6760; not an owner decision). A check that normally shows nothing (the handover check on Sales & takings and VAT) draws no shapes and no waiting notice while it is pending, and moves nothing. A table cell still waiting shows one plain grey shape (the watcher, 21 Dec 2026 23:35 and 22 Dec 2026 01:22, A2225, #6749; not an owner decision). A single field still waiting for its list (Sales' Printer, the till's invoice printer, Finish table's Reason) shows one grey shape and keeps one field's height, so nothing below it moves when the field arrives; Pay's amount under To pay, its reader and printer row and Paid's receipt status each show one grey shape as tall as what will arrive, and Other card machine's steps, Full invoice not delivered's print status and a table's balance still to pay on Paid show one grey shape. On Paid, "Still waiting for the box…" takes the grey shape's place (the watcher, 22 Dec 2026 02:32, A2225, #6749, as built on the till in #6745; not an owner decision). Finish table's Reason joined on the watcher's word, 22 Dec 2026 05:36, after lane P's read 1 (A2240, #6771; not an owner decision). Edit person's Language, Access roles and Staff roles, and the sign-in confirmation, follow this too (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision). Their shapes stay when "Still waiting for the box…" appears, until the list arrives or fails. In Edit person one notice, under the first field still waiting, speaks for all three, and the fields below it move down by its height and the form's own gap (lane P's read 2 and the watcher, 22 Dec 2026 04:56, A2225, #6764; not an owner decision). Wi-Fi's Network field, a device's printer fields and a new printer's purpose fields each wait as one grey shape of the field's own size. One slow notice speaks for them: under the Network field in Wi-Fi, and above the fields in the other two (lane I, as built, A2225, #6783; not an owner decision). Setup's Cloud email check waits with its sentence alone and no grey shape; the slow notice, when it comes, stands above the sentence (as built, D779, #7519; not an owner decision). Emergency start's slow notice says "Still waiting for Waitron Cloud…", because its box has failed (lane P's read, A1799, #7365; not an owner decision). The receipt logo preview's shapes are the same light grey on the white paper in both themes (lane P's read 1, #6783; not an owner decision). On Cloud services, Plan and prices and Emergency start in Cloud are not drawn, heading and all, until their first read answers or fails, with no shapes and no waiting notice, because Cloud may not offer them. A card Cloud says it does not offer stays away, with no sentence in its place, also when a later read fails, until a read finds it offered. When both are known not to be offered, Open Cloud account is the last item in the connection's button row, after Stop Cloud access, as an ordinary link (the absent cards and the silent wait, the watcher, 25 Dec 2026 00:40; the link's place, as built; D773, #7158; not an owner decision).
- **Owner decision:** 27 Nov 2026, the till spec §7.16; 2 Dec 2026, one-of-each spec, Round 2 decision 1 (every app).

### Couldn't load

- **Use:** one shared failed-load panel in every app, for every failure to load: pale red, an icon, the words, and Try again. The no-WiFi icon when the box cannot be reached, the warning icon for any other failure ("[thing] could not be loaded."). In a failed-load panel, in the page or floating, Try again sits at the right end of the panel's line at every width, and the heading wraps in balanced lines to its left. Only when a word would otherwise split does Try again move to the line below the message, still against the right edge (owner, 19 Dec 2026, on Card readers at 390 px, recorded by the watcher at 19:57; narrow-till exception cleared by the watcher at 21:09; built in #6438). Over a screen already showing content the panel floats, with a shadow, and the content kept under it is greyed; in a table it floats below the sortable headings, inside the table's frame, which grows to hold it. When a table that keeps its rows also shows a row's refusal (the floating red box), the refusal comes first and the panel sits 8px under it; with no rows the panel stays where it is and the refusal sits 8px under it. Otherwise it sits in the page where the content would be, with a thin rose outline, and the page keeps its heading. `firstReadNotice` (`packages/ui/src/first-read-notice.ts`) and `wt-data-table`'s `readError` draw it with the danger panel of `wt-banner variant="panel"` (`packages/ui-core/src/danger-panel.ts`). On the till its heading is 16 px; the Dashboard keeps 15 px. The icon sits level with the heading's first line. The words always start beside the icon, also on a screen that centres its text, and a heading that wraps never leaves one word alone on its last line. On a phone the panel sits inset from the screen's edges with its whole outline showing, as on the floor. One exception to the "[thing] could not be loaded." form: the Counter's failed refresh reads "The order lists could not be refreshed." («Las listas de pedidos no se pudieron actualizar.») (the watcher, 17 Dec 2026 22:25 and 18 Dec 2026 01:33, A1975, #6411; not an owner decision). Business-day start's clock preview shows its failure as this panel inside the window, under the time field and above the window's divider, with the panel's Try again in place of a separate retry button (watcher, 20 Dec 2026 01:30, A1912, built in #6471; not an owner decision). In the floor plan editor a failed read is the panel under the heading row. Zones and layout each have their own, 12 px apart, unless neither can reach the box, when one panel speaks for both; either Try again repeats every failed read and never saves. When a newer copy exists, its red line and Reload stay with the panel. A deleted zone is a red line with no Try again (the panel, the kept red line and the deleted zone, the watcher, 22 Dec 2026 05:47; the separate names, lane I under the watcher's 07:36; the 12 px, lane P's read 1; #6783; not an owner decision). On setup's handover page the panel has no Try again while the new box's start, or another request that makes the page busy, is being sent (lane P's read, A1799, #7365; not an owner decision).
- **Saved, but the list could not be read again:** the window closes and the list shows this panel,
  never a refused save. The staffing editors, an Extras list and the Scheduled backup page keep
  their own words (no owner decision recorded).
- **One per page:** when several reads on one page fail because the box cannot be reached, the page
  shows one panel, and its Try again repeats every failed read; a list that fails for its own reason
  keeps its own panel. On a page whose sections read separately (Backups, Box status, Cloud
  services, Handover intervals, Check card payments, Approvals, Email, the till's My schedule), that one panel sits at the top of the page under its
  heading (on Handover intervals, above the first table), even when only one section could not reach the box; a section that fails for its own reason keeps its panel where its content would be. On Box status the
  one panel speaks only when two or more of its four reads cannot reach the box (see Box status). A
  table that keeps its rows after a failed load keeps its page buttons under the greyed rows, clear
  of the panel. On Handover intervals, a list with no rows that the page's panel speaks for draws no
  table at all; a list with rows keeps them and its page buttons. On Check card payments and
  Approvals, a list that panel speaks for keeps its heading, with nothing under it when it has no
  rows. On Check card payments that panel also speaks for the open SumUp comparison, even when only the comparison could not reach the box, and its Try again repeats the comparison for the chosen day with the failed lists. The comparison's results stay greyed under it; its explanation, day field and Refresh comparison stay usable. A comparison that fails for another reason keeps its own panel above the comparison (A2147, #6568; plan cleared by the watcher, 20 Dec 2026 13:57; not an owner decision). On Approvals that panel also speaks for the staff names' failed read, whatever the reason. On Orders, a failed read of the Staff filter's names alone shows its panel under the page heading, 12 px above the filters, with the Orders rows under it usable; when the orders also fail, one panel in the table speaks for both and its Try again repeats both (the watcher, 20 Dec 2026 03:52 and 04:05, lane D's questions; A1799, #6504; not an owner decision). While an order's View details window is open, the window holds the Orders page's one panel, under its title and above the order or its grey shapes, for the order's own read and any failed orders or staff list. It says "Can't reach the box." when any of those reads cannot reach it, otherwise it names the order's failure first ("Order details could not be loaded.", «No se pudieron cargar los detalles del pedido.»), and its Try again repeats every failed read. The order details stay at full strength under it. While the order has not been read, the window is form width with grey shapes. A missing order shows "That bill was not found" as a plain line, with no Try again. Closing the window puts any list failure still open back on the page (A2147, #6568; the watcher, 20 Dec 2026 15:09; not an owner decision). Overview shows one panel for its two reads (the day's sales and the orders taking too long), under its heading and the day's date line, 12 px above the figures. It says "Can't reach the box." when either read could not reach it; otherwise it names the first that failed, sales first ("Sales could not be loaded." «No se pudieron cargar las ventas.»; "Orders taking too long could not be loaded." «No se pudieron cargar los pedidos que tardan demasiado.»). Its Try again repeats only the failed reads. What has loaded stays at full strength, and when one read recovers the panel names the one still failing. Orders taking too long is not drawn while its read has failed. Units shows one panel for the units list, the content languages and a Products window's list of products, whatever the reason. When the list's own read failed it is the table's panel; otherwise it sits under the page description, 12 px above the search, and the rows under it stay ungreyed and usable. It says "Can't reach the box." when any of those reads could not reach it, otherwise it names the first that failed, in that order ("Units could not be loaded.", "Languages could not be loaded.", "Products could not be loaded."). Its Try again repeats only the failed reads; after a Products window failed to open, it opens that window with focus on Close and adds no Back step. Save, Delete and Move keep their own messages. In a special day's hours editor, a failed read of the season's hours ("The season's hours could not be loaded." «No se ha podido cargar el horario de la temporada.») shows the panel at the top of the hours column, above the Paint row. Painting carries on while it shows, and Try again brings the season back behind the painted hours without saving them (A2147, #6576; cleared by the watcher 20 Dec 2026 13:57 and 15:09; not an owner decision). On
  Email, every read that cannot reach the box (the mail server settings, the daily report settings,
  the guest emails, the inbox, the failed deliveries and the open message) shares one "Can't reach the box." panel directly under the page
  heading, above the guide link, and its Try again repeats only those reads; a read that fails for
  another reason keeps its own panel where its content would be. While that panel speaks for them,
  the Mail server card is not drawn unless it already shows settings or its editor is open, the
  inbox is not drawn, and Couldn't deliver is not drawn when it has no rows, unless it holds the
  result of Resume sending, because its heading would read as a second failure (the watcher, 20 Dec
  2026 04:25, A2129, #6511; not an owner decision). The daily report keeps its heading and
  introduction while that panel speaks for it, and the Guest emails card its heading alone. When the mail server settings fail for another
  reason, their card says "The mail server settings could not be loaded." (the sentence, lane P's
  read 1, agreed by the watcher, 22 Dec 2026 10:08; A2225, #6797; not an owner decision). On Cloud
  services, every read that cannot reach the box (the status, the recovery requests, the plan, the
  emergency-start details and who can start) shares one "Can't reach the box." panel under the page
  heading, as wide as the card and 12 px above it, and its Try again repeats only those reads. The
  section headings, links and buttons stay, except those of a card Cloud has said it does not offer,
  which stays away (Loading). Any other failure is a panel in its own section, 12 px
  under its heading or button; the status's is at the top of the card. When the status has never
  loaded, its panel stands alone under the heading. The sentence that Cloud may not provide
  emergency hosting shows only when Cloud answers that the details are unavailable (the place and
  the named failures, lane P's read 1; the rest, lane I, as built, A2225, #6797; not an owner
  decision). The
  Printers page shows one panel for all its lists, whatever the reason, and its Try again repeats
  every read. It stands where the rows would be when the open tab's own list failed and has no rows,
  and otherwise at the top of the open tab. While another window that shows the failure is open, the
  panel is at the top of that window instead. While the print job preview or the window of numbers
  when pairing a print agent is open, that window holds the page's one panel, which speaks for the
  window's own read and any failed list: in the preview directly under the job summary, above the
  printout or its grey shapes; in the pairing window under the agent's name, above "Tap the number
  the print agent is showing." and the numbers or their grey shapes. It says "Can't reach the box."
  when any of those reads cannot reach it, otherwise it names the window's own failure first, and
  its Try again repeats every failed read. Closing the window puts any list failure still open back
  on the page (the watcher, 20 Dec 2026 04:25, A2129, #6511; not an owner decision). Account settings shows one panel for a failed read of the person's profile or of the Google settings, whatever the reason. While the profile has not been read, it stands under the window's title where the tabs and rows will be, as wide as the rows, with Close and a greyed Edit in the foot. When only the Google settings fail, it sits under the title above the tabs, and the rest of the window stays usable. While a smaller window opened from Account settings is open (Change password, Change PIN, the authenticator steps, Remove passkey), the panel is at the top of that window instead, under its title, as wide as its fields and 16 px above the first; closing that window puts it back in Account settings. It says "Can't reach the box." when either read could not reach it, otherwise "Your profile could not be loaded." («No se ha podido cargar tu perfil.») or "Google settings could not be loaded." («No se ha podido cargar la configuración de Google.»), naming the profile first. Its Try again repeats only the reads that failed and keeps any half-typed password or open removal (A1799 plan, cleared by the watcher 18 Dec 2026; built in #6549; not an owner decision). Departments shows one panel for its two reads (the
  departments and the opening hours). It says "Can't reach the box." when either cannot reach it;
  otherwise it names the first that failed, in that order ("Opening hours could not be loaded.").
  Its Try again repeats only the reads that failed. Now keeps its last values under it, or stays
  blank when the hours have not been read (lane P's reads 2 and 3, A2523, #7600; not an owner
  decision). Periods shows one panel for its three
  reads (the periods, the seasons and special days they are open in, and the floor plans), whatever
  the reason, and its Try again repeats all three. It says "Can't reach the box." when any of them
  cannot reach it; otherwise it names the first that failed, in that order. It stands in the table
  when the periods' own read failed and there are no rows, at the top of a period's page while one is
  open, where it also speaks for that period's Last orders, and otherwise above the table's toolbar,
  also over the grey shapes and over the empty sentence. While the Delete window shows its own
  failed load, the page's panel is not drawn. In a department, the page and its open tab never both show a panel for a failed read. While the page's panel is showing, the tab draws none, and the page's Try again also reads the tab's lists again. A tab whose list has not been read yet stays empty under that panel, without the list's frame or "No periods"; Add period is greyed until the periods have been read. A department with no periods whose refresh fails shows the one panel and no list, and Add period still works. For a person who may only look, the panel stands between the department's name and the tabs (lane P's reads 1 to 3, A2523; not an owner decision). In Delete [season], a failed read of the effects shows
  the panel under the window's title, 12 px above the sentences, and Delete stays available. It says
  "Which departments lose hours could not be read."; in an outage that sentence stays below "Can't
  reach the box." Its Try again only reads and never deletes. Every delete window that keeps its
  content under this panel leaves the same 12 px (the 12 px, lane P's read 1, asked for by the
  watcher, 22 Dec 2026 11:53; the rest, lane I, as built, A2225, #6809; not an owner decision). Devices and Device profiles show one panel for the reads beside
  their list, whatever the reason: on Devices the printers, the device profiles, the numbers, the
  pairing status and the stations; on Device profiles the profile being opened, the printers, the
  stations, the kitchen screens, the staff roles and the department and zone names. It sits under
  the page heading, 12 px above the search, and the rows under it stay ungreyed and usable. It names
  the first of those reads that failed, in that order ("The stations could not be loaded."), and
  says "Can't reach the box." only when that read could not reach it; its Try again repeats every
  failed read, and after a profile failed to open it opens that profile. When the list's own read
  fails, the table's panel speaks instead and the page's panel is not drawn. A profile that no
  longer exists, or that this person may not open, is the floating red box (Refusal line), not
  this panel. Device profiles' Add a profile and Edit pages show one panel under the page heading, above the tabs (above General on a phone), as wide as Name, with the tabs' own padding as the space under it, for a failed read of the department and zone names, the card readers, the printers, the stations, the kitchen screens or the staff roles, whatever the reason. It names the first of those that Try again can repeat, in that order, and says "Can't reach the box." only when that read could not reach it. Its Try again repeats every failed read except one refused for a missing permission, keeps the draft and never saves, and the rest of the form stays usable; after it succeeds, focus moves to the page heading. When every failed read was refused for a missing permission, the panel names the first of them, adds "You don't have permission to do that." («No tienes permiso para hacer eso.») and has no Try again; the Device profiles list keeps its Try again. While the printers' read has failed or been refused and no printers were read, the Printers list is not drawn, heading and all, so the tab shows only Card readers (A1799 plan, cleared by the watcher 18 Dec 2026 05:19, 20 Dec 2026 00:02 and 00:18; built in #6485; not an owner decision). While the department and zone names have not arrived, still loading or failed, the Where it serves tab draws nothing (on a phone its section opens empty) and a pass screen's zone list is not drawn, unless the person has already changed them there; a Where check that fails on Save meanwhile is said in the form's message at the bottom (A2159, cleared by the watcher 20 Dec 2026 17:52; built in #6594; not an owner decision). In Devices' Add a device window, while the pairing status (the address and QR code)
  loads, grey shapes stand where it will be: a square the size of the QR code beside two text bars,
  under it on a phone. No "Waiting for devices…" line shows until the address arrives, nor while
  a read has failed, and devices already asking to pair still show. A failed read of the pairing
  status or of the devices asking to pair shows the shared panel at the top of the window, under
  its heading ("The pairing status could not be loaded.", "The numbers could not be loaded." or
  "Can't reach the box."). Its Try again repeats only that read and never starts pairing again. In
  a device's Edit window, a failed read of the card readers shows the panel at the top of the
  window, above Name, as wide as the fields ("Card readers could not be loaded.", as on Card
  readers). The rest of the form stays usable, and Try again repeats only the reader reads and
  never saves. After a successful Try again, focus moves to the window's heading (A1799, #6448;
  cleared by the watcher, 18 Dec 2026 05:19 and 19 Dec 2026 19:02; not an owner decision). Card readers shows one panel under its heading, above the search, when the card
  providers, the readers' tills or the other card machines cannot reach the box; its Try again
  repeats only the failed reads. When the providers' or the tills' read fails for another reason,
  its own panel sits in the same place and names it ("Card providers could not be loaded.", "The
  readers’ tills could not be loaded."), the providers first when both fail (watcher, 18 Dec 2026
  05:11 and 19 Dec 2026 18:28; built in #6438; not an owner decision). In opening hours'
  special day editor, a failed read of the day shows the panel in the header, 16 px under the top bar and as wide
  as the editor. Name, Every year, Paint and Save are greyed; Department, Zone and Cancel stay. Its
  Try again reads the day again, keeps a date being added and never saves (the 16 px, lane P's read 1,
  asked for by the watcher, 22 Dec 2026 11:53; the rest, lane I, as built, A2225, #6809; not an owner
  decision). The Calendar shows one panel for its reads, under its heading. It also speaks for the
  "Now" line's hours and for a ticked date that could not be checked. The date's failure is always
  named ("Could not check the selected date."), under "Can't reach the box." in an outage. The page
  scrolls just far enough to show the panel, and the selection bar keeps the date and its buttons. Try
  again checks the date again and opens the special day editor when that succeeds. While the day
  window shows a failed read of the same month, the "Now" line adds no panel to the page (lane I, as
  built, A2225, #6809; not an owner decision). While its day window is open, a failed read of the station times shows at the top of the
  window instead of on the page. In the Year, so does a failed read of that day's month; in Month
  and Week that read stays the page's. When the page's read and the window's both cannot reach the
  box, only the window shows "Can't reach the box."; the page's panel comes back when the window
  closes. The period editor opened from a painter shows a failed Last orders read inside its Last
  orders section. Alerts shows one panel for its open and handled lists, and its Try again repeats
  both. Sales shows one panel for the business day, the day's or period's report, category sales, the
  printers, drawer close history and the handover check when they cannot reach the box, and its Try
  again repeats every failed read. A Sales read that fails for its own reason keeps its own panel: the business
  day's under the date picker, leaving a loaded report at full strength; the report's where the
  report would be, or floating under the report's first heading (By department for a day, VAT by
  rate for a range), at the top of its frame, over a report kept on screen, which is greyed; category
  sales' above Print category sales; the printers' above the Printer field; drawer close history's
  above its counts. While category sales cannot reach the box, their empty sentence is left out.
  Sales' one panel also speaks for the handover check, even when only that check cannot reach the box: it adds "Handover status could not be checked. Takings from another box may be missing." under "Can't reach the box." On VAT the same panel sits under the page heading, 16 px above the introduction. A handover check that fails for another reason shows that sentence alone, under the page heading on both pages (one notice on Sales and the shared panel on VAT, the watcher, 22 Dec 2026 01:22, A2225, #6749; not an owner decision).
  Menus shows one panel for its publication and periods checks, under the page heading, 12 px above the search, with the rows at full strength; it says "Can't reach the box." when either could not reach it, otherwise it names the publication check first, and only a failed read of the menus themselves is the table's own panel (lane P's read 1, A2225, #6749; not an owner decision). While the publication check has failed and the Status filter is on, the list's "Nothing matches your search or filters." is left out (lane P's read 2 and the watcher, 22 Dec 2026 02:32, A2225, #6749; not an owner decision).
  In the menu editor, one lost connection shows one panel inside the open tab, and its Try again repeats every failed read; a publication check that fails while the tab's own content loads sits above the tabs (one panel, the watcher, 22 Dec 2026 02:07, A2225, #6749; not an owner decision). On Customer menu that panel stays in the tab, in the same place, until the settings and publication retries have both finished (lane P's read 2 and the watcher, 22 Dec 2026 02:32, A2225, #6749; not an owner decision).
  Translations shows failed suggestions, and missing names that could not be loaded, under the introduction, 16 px above the languages, naming what failed first and then the reason, the suggestions' panel first and 12 px between the two when both show; after 5 s the slow notice for the missing names stands in the same place; while the missing names could not be loaded, the languages show no count; when the box cannot be reached, one panel there speaks for the languages, the missing names and the suggestions (the named subject, the watcher, 22 Dec 2026 01:22, A2225, #6749; the missing names' place and the 12 px, lane P's reads 1 and 2, A1799, #7354; not an owner decision).
  The attendance export window shows a failed read of its options under its title, 16 px above From and as wide as the fields (lane P's read 1, A2225, #6749; not an owner decision).
  In Edit person, a failed read of the languages, access roles or staff roles shows its panel under the field it fills. When several cannot reach the box, one panel under the first of those fields speaks for all of them, and its Try again repeats each. The rest of the form stays usable (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision). "No access role" is left out until the roles have loaded (the watcher, 22 Dec 2026 04:33, A2225, #6764; not an owner decision).
  In the unit form and the product editor, a failed check of what uses a unit shows its panel 12 px under the field or switch it belongs to, and Save stays available. When both of the unit form's checks cannot reach the box, one panel under Sold by weight or volume speaks for both and keeps the warning about extras under "Can't reach the box." (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision).
  In an Extras list, a product that could not be opened or read shows the panel under the Product field at every width. After a new product was saved, it says "The product was saved, but it could not be loaded.", under "Can't reach the box." in an outage. Its Try again reads the list and never saves again, and the page behind shows no second panel (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision).
  When someone else changed a menu version or photo being edited, the conflict stays on the red line and Reload stays. Only a reload that then fails adds the panel, at the end of the window's content, 12 px from what is above it (the watcher, 21 Dec 2026 23:35; the place, lane P's read 1, A2225, #6764; not an owner decision). A photo that no longer exists is the red line "This photo is no longer available.", with no Reload and no Try again, and Save is disabled (the watcher, 22 Dec 2026 04:33, A2225, #6764; not an owner decision).
  Cancellations and discounts shows one panel for the reasons and the bill's discount limit. It says
  "Can't reach the box." when either cannot reach it; otherwise it names the reasons if they failed,
  otherwise the limit. Its Try again repeats only the reads that failed. A section whose first read
  failed is not drawn; when both first reads fail, the panel stands alone under the page heading.
  The Adjustment report shows one panel for the report and an open list of adjustments, whatever
  the reason. It says "Can't reach the box." when either cannot reach it; otherwise it names the
  report if it failed, otherwise the list. Its Try again repeats only the reads that failed. When
  the list's first read failed, the list keeps its heading and Close the list, with no table under
  them. The season and special-day staffing editors show one panel for the staffing and the staff
  roles. It says "Can't reach the box." when either cannot reach it; otherwise it names the
  staffing if it failed, otherwise the staff roles. Its Try again repeats only the reads that
  failed. After a save whose refresh cannot reach the box, the line "Saved." stays under "Can't
  reach the box."; when the refresh fails for another reason, the panel says "Saved. The staffing
  could not be reloaded." Only the editor's own panel says "Saved."; while the staff role window is
  open over the editor, its panel says "Can't reach the box." or "The staffing could not be
  loaded.", and the editor's panel, with its "Saved." line, comes back when the window closes (the
  watcher, 18 Dec 2026, 00:10). In those editors the title reads "Standard week" or "Special day"
  until the first read, the loading shapes start where the panel does, and a shift whose role has
  no colour is drawn in the neutral grey (the watcher, 17 Dec 2026, 21:29). Staffing month shows
  its one panel under the month controls and Show, 12 px under them and 12 px above the calendar,
  with the days at full strength (unlike the Calendar's Month, whose panel sits under its heading,
  above the date controls). Staff roles shows it inside the table when no list has loaded, and
  12 px above the toolbar when rows are kept, with the rows at full strength. While the staff role
  window is open, the page's panel moves into the window, under its title and 16 px above Name, and
  speaks for the page's failed reads and the window's own. The typed draft stays at full strength.
  Try again repeats only the reads that failed (the watcher, 17 Dec 2026, 23:06; built in #6405).
  The Rota shows one panel for the week and its labour warnings, under the week controls and Show,
  12 px under them and 12 px above the grid, with the grid at full strength. It says "Can't reach
  the box." when either read cannot reach the box; otherwise it names the week if it failed,
  otherwise the labour warnings. Its Try again reads the week again, with its labour warnings, when
  the week failed, and otherwise only the warnings. Publish stays disabled until both reads have
  loaded, including after a failed refresh of a week already on screen. While Publish's window is
  open, the page's panel moves into the window, under its title and above the warnings, and
  Publish week stays disabled until both reads load. The open-slots menu and the slot picker show
  no panel of their own (the watcher, 18 Dec 2026, 01:10; built in #6415; not an owner decision).
  Fiscal filing shows its panel under the page heading, 12 px above Refresh and Export, both when
  the first read fails and when a refresh fails; after a failed refresh the last report, its Last
  read time and Export stay at full strength. Venue settings › Business shows one "Can't reach the box." panel under the tabs when the business details, the AEAT certificate or both cannot reach the box, and its Try again reads again only those that could not. A section the panel speaks for is not drawn: the Business card, or the AEAT certificate card including its heading. A section that loaded stays drawn under the panel, and an install or check window already open stays open. When the box refuses the certificate's read for another reason, the AEAT certificate card shows its own panel under its heading in place of its details, and hides the details, Replace certificate or Install certificate, and Diagnose connection until a read succeeds (the card's own panel, the watcher, 18 Dec 2026, 02:46 and 03:09, #6425; the one panel and the undrawn card, A2149, #6571; not an owner decision).
- **On the till:** the panel is in place, never floating, in these places: on the sign-in screen under Choose your name, above the names, or above the PIN keys, which do not move; at the top of Pass and Stations, under the header; below a merged board's station choices; in the order's foot, above Pay and Send; and in the foot of Paid and Split, above their button. On Paid, a failed receipt status sits under the amount, above the payment rows, with Open delivery options kept under it. When the receipt status cannot reach the box and the balance still to pay could not be read either, this one panel speaks for both and its Try again repeats both, for a table and on the Counter (on a table, only when the balance could not reach the box either). On Pay the panel sits above the ways to pay, or under the Items question; on An amount, above the amount; on Other card machine it takes the steps' place while the amount is not known; in the reader and printer row it takes the fields' place. When an earlier balance is still showing, the panel stays, its Try again busy, until the new read ends; Cash, Other card machine with its amount showing, and Pay's smaller window say it on the red line above their buttons instead ("The bill's payments could not be read again.", also when the box cannot be reached), with no Try again. While no box is reached, or none is taking sales, the till's own connection notice ("Can't reach the box.", or why the box is not taking sales) stands inside the staff's Pay, for an open bill and for one already presented: above Pay's heading, or under the title in Pay's smaller window. On a full-screen Pay it is 10 px from the top and 12 px in from each side; everywhere in Pay it is 12 px above what follows. The page behind does not repeat it. It is left out where Pay's own panel already offers Try again for the balance or the price, and on the guest's own bill and tip screen. Its Try again only looks for the box and never charges. While a payment is unconfirmed the notice has no button: **Check again** stands beside that payment, and the till keeps looking for the box by itself (the watcher, 27 Dec 2026 12:19, A2514, #7517; the notice without a button, lane P's read; not an owner decision). While Pay shows "Can't reach the box.", the buttons for a new payment are grey: the reader's button, Cash, Other card machine, the buttons that confirm inside them, and Take another. They come back by themselves when the box answers. **Check again** is never grey for this, nor is Confirm payment on a printed bill whose payment got no answer, which asks about that same payment (owner, 27 Dec 2026 16:38, A2514, #7517). After a part payment, a failed second read of the bill sits above the bill's amounts. On the Counter after a payment it stands in the order's foot, and says "Payment recorded. The receipt could not be loaded." also when the box cannot be reached. In Full invoice not delivered it sits inside the box, above its buttons, and Check print status is hidden while it shows. After a payment, Try again only reads: it never sends a payment, an email or a print again (A1799, #7401; not an owner decision). In Bills it takes the list's place when no bill has loaded or the filters cannot load, and sits under the heading of the unpaid bills and counter orders when those cannot load; in the bills still open sheet it takes Show more's place. In a booking's window it sits under the facts; in the card outcome sheet under its two fields; in the approval sheet for an item not on the menu in place of Who approves and the PIN keys; in the changed-dish sheet in place of Ask for approval, under the red line that says why. In the bills still open sheet, the booking's window, the card outcome sheet and the changed-dish sheet, the button that would repeat the same read is hidden while the panel shows (#7385, A1799; not an owner decision). In Give back and the bill refund it sits under the Reason field; in Finish table it takes the Reason row's place until the reasons load (built in #6771, lane H's A2240, and moved in #6856; not an owner decision); when only its amounts cannot be read, the panel sits above its button, and when the reasons fail too, the reasons' panel speaks for both and its Try again repeats both; the amounts' panel is hidden while Finish table is being sent or its answer is not known (#6969; not an owner decision). In the Clock out sheet it sits under the heading, with Clock out and Stay clocked in always usable (the watcher, 22 Dec 2026 03:27, #6760; not an owner decision). On Check your times the panel has no Try again while Answer later is running (lane P's reading, #6760; not an owner decision). The content kept beside it stays ungreyed and usable. When the till's setup and the staff list both fail for their own reasons, one panel shows both sentences and one Try again. When no box answers on the sign-in screen, one "Can't reach the box." panel floats over the names' loading shapes, as on the floor. On the guest bill the panel and Try again are in the guest's language, Skip and the language choice stay, and the total is hidden until the lines load. Pass, Stations and their destinations name what could not load ("The Pass could not be loaded."), and Try again is never paired with "Trying again…".
- **Keyboard focus after Try again:** when a keyboard user presses Try again and the read fails again, focus goes to the Try again drawn again in the same panel; when it succeeds, focus moves to the window's heading, else a till screen's top bar title, else the screen's heading, with no ring (Focus ring, "Headings"). Focus the screen has already moved elsewhere stays put. Retries whose handler does not hand back its read still leave focus on the page, except on the till's Pay, its second read of the balance included, Other card machine, Paid's receipt status and balance still to pay, and Full invoice not delivered (focus to the top bar's title), on the till's booking window (focus to Change booking's heading), its approval sheet for an item not on the menu (focus to Approval needed), its changed-dish sheet (focus to the approver's PIN window) and its bills still open sheet (focus to the first new bill, else Show more, else the last bill), on Periods, the Calendar and its day window, opening hours' special day editor (focus to its title), the period editor's Last orders, Departments, Prep stations, Cancellations and discounts, the Adjustment report, My hours, its day window, Check your times, Hours, To approve and its approval queue's own Retry read on the Dashboard and the till, the correction window's own Retry read on the Dashboard and the till (focus to the window's heading), the till's own correction window when a Retry read recovers the sent correction or a Save closes it (focus to the day window's top bar), Menus' publication and periods checks and its editor's tabs, the menu preview included (focus to the Menus or the menu's heading), Invoices, Translations' suggestions, the attendance export window, the handover check on Sales and VAT, Edit person, the sign-in confirmation, the unit form, the product editor, the Extras list's Product field, the menu patch window, the Image library's preview, Edit photo and Adjust framing, the season and special-day staffing editors, Fiscal filing (focus to its heading), the AEAT certificate card (focus to the Venue settings heading, the Business tab's page heading, not the card's own AEAT certificate heading), and the Rota and its Publish window, and opening a table on a wide till (focus to the order's top bar title once the order shows, not when the menu answers), which follow this rule, and in delete windows, which move it to Cancel when their panel goes. On the Adjustment report, when opening a list fails while focus is on its heading, focus moves to Try again (lane P's read 1, 17 Dec 2026, #6373; not an owner decision). When Wi-Fi's Scan again or Diagnostics' refresh of the problem descriptions fails while focus is on that button, focus moves to Try again (lane I, as built, #6783; not an owner decision). When Load recovery requests on Cloud services fails for any reason, focus moves to the failed-load panel's Try again (the page's panel when the box cannot be reached, otherwise the section's) unless the person has moved it elsewhere (lane P's read 1, agreed by the watcher, 22 Dec 2026 10:08; A2225, #6797; not an owner decision). The approval queue, the correction windows' own Retry read, the till's own correction window and Menus joined the list with lane O's item A2144, queued by the watcher (20 Dec 2026, #6566; not an owner decision).
- **Exception:** where a floating panel would cover an action on the content kept on screen (Schedule's shifts at 390 px, Purchases' invoices at every width, the till's Department transfers list at every width, Courses' new-course row when no courses are listed, at every width, the SumUp comparison on Check card payments, at every width, and the till's All zones, at every width), the panel sits in the page above that content. The SumUp comparison stays greyed under it. On All zones the panel keeps its shadow, and only the parked rows and a waiting transfer's row are greyed. Purchases, Department transfers and Courses leave the content under it ungreyed, as do the till's sign-in screen, Paid, Split and the order's foot, and so do these places in the Dashboard whose content stays usable while a read failed: Access roles' open role, whose switches stay live while Save is unavailable; Modules' list; Menus' list, so each menu's ⋮ stays usable; Card readers' list, so each reader's menu stays usable; Appearance's theme cards; the printer list in the windows that print or reprint a receipt or invoice, and on Sales, with the panel above the Printer field; Alerts' open alerts, so Mark handled stays usable; Sales' drawer close history, so each drawer's counts still open; Check card payments' lists; Approvals' requests; Email's captured messages and failed deliveries; the Printers page's lists (printers, print queue, print agents); Periods' table; the Calendar's Month, Week and Year; Bookings' list, so each booking's buttons and menu stay usable; Departments' list, so Add department and each department's menu stay usable; Prep stations' Stations and Routes tabs, so the tabs, Add a station, the station menus and the routing grid stay usable; the Scheduled backup page's status rows kept from an earlier read, and its settings form, which stays open; Cancellations and discounts' two lists, their Add buttons and the bill's discount limit, an unsaved limit included; the Adjustment report's report and its buttons, and an open list's kept rows and Show more; My hours' period controls, Worked panel, day rows, Export and question strip, and Check your times' That's right and Fix my hours; Hours' kept days, each with its Open day to propose a change, and its requests, so Details stays usable; To approve's Asked to change and Finished days, so Approve, Edit and Decline stay usable; the season and special-day staffing editors' grid and paint tools; Staffing month's days and Staff roles' kept rows (#6405); the Rota's grid, its open-slots menu and its slot picker (#6415); Fiscal filing's last report, its Last read time and Export (#6425); and Handover intervals while any of its three lists (the intervals, Returned invoices, the bills from before a switch or restore) cannot reach the box. On Backups the one panel takes the first card's place under the heading, whichever read failed, so nothing says the backups are all right, and Recovery pack and More stay under it (`load-failed-*`, owner, 25 Dec 2026 19:24, A2372); on the Scheduled backup page it sits under the title (lane P's read 1 of A1912's Backups, written in by the watcher, 17 Dec 2026 17:28; built in #6356; not an owner decision). On Handover intervals the page's one panel sits above the intervals table, whichever list failed and also when the intervals have no rows, and every list's kept rows and page buttons stay at full strength, except in a list showing its own failed-load panel, which greys its rows as every table does. On Check card payments, a list that fails for its own reason shows its panel under its own heading, above any rows it already has. Those rows, and rows kept under the page's "Can't reach the box." panel, stay ungreyed, so Check with provider, Record confirmed outcome and Record outcome stay usable. On Approvals the same holds, so Approve and Reject stay usable. On Email the inbox's panel sits under the delivery line, above Refresh inbox and the messages; the failed deliveries' own panel sits under Couldn't deliver, above any rows it already has, and Retry email stays usable. On the Printers page the panel sits at the top of the open tab, under the tab strip, above the kept rows. On Periods it sits under the introduction, above the table's toolbar and the kept rows. On the Calendar it sits under the heading and its Year, Month and Week switch, 16 px above the date controls, in all three views, and the date controls and the season buttons stay at full strength. On Alerts the panel sits under the Open and Handled tabs, 12 px above the search and the kept open alerts; on Handled, and on Open with no alerts, it is the table's own panel. On Sales the printers' panel sits 12 px above the Printer field, and drawer close history's sits under its heading, 12 px above the Drawer field and the kept counts. On Bookings the panel sits under the Date field, 12 px above the kept bookings; a refused row action's floating red box sits 12 px under the panel, at the top of the list, where it may cover the first booking. On Departments the panel sits under the page heading and Add department, 12 px above the kept list, at every width. On Prep stations it sits under the tabs and Add a station, 12 px above the open tab's content, on both tabs; on Routes the search, the colour key and the grid stay at full strength. A failed check of which passes cover the stations shows its own panel in the same place, above the stations' own panel and 12 px from it. When both cannot reach the box, one panel speaks for both and its Try again repeats both. Before the stations have loaded, the panels sit under the page heading, 12 px apart and 12 px above any grey shapes (the 12 px before loading, lane P's read 1, asked for by the watcher, 22 Dec 2026 11:53; the rest, lane I, as built, A2225, #6809; not an owner decision). On Cancellations and discounts it sits under the page heading, 12 px above Search. On the Adjustment report it sits under the date filter, above All adjustments, for every failure except when only Show more fails. On My hours the one panel sits 20 px under the period controls and 16 px above the Worked panel; while a day or Check your times is open, that window shows it under its heading instead. On Hours the one panel sits under the Worker and Date filters, 16 px under Open day to propose a change and 16 px above the kept days, and speaks for the people, the hours, an opened day and the export choices. On To approve it sits 16 px under the Worker and Date filters and 16 px above Asked to change, and speaks for the people, the requests and a day opened with Edit; its Try again reopens that day, and when the requests also failed, one Try again repeats both (#6402; not an owner decision). While the Dashboard's correction window is open, a failed check of a sent change shows in that window instead, 16 px under its title bar and above Shift 1, and the draft is kept. In the season and special-day staffing editors it sits under the area selector (and, in a season, its sentence), 12 px above the Paint row, at every width. Diagnostics' log has one panel for a failed first read and a failed refresh, in the page where the log lines start, under the level and search row; Turn on detailed logging, Pause, Clear, the level and the search stay usable and do not move, and the log stays under the panel, not greyed (watcher, 20 Dec 2026 01:30, A1912 Box and alerts, built in #6471; not an owner decision). When the problem descriptions and the log both cannot reach the box, one panel, where the descriptions would be, speaks for both and its Try again repeats both; otherwise each keeps its own (lane I, as built, #6783; not an owner decision). In Venue printers, a failed reread after a refused Save is the panel under the two printer fields, above the red line and Save; the fields stay usable and Try again never saves (lane I, as built, #6783; not an owner decision). In the till's bills still open sheet, when only Show more fails, the panel takes the button's place under the rows and says "Can't reach the box." or "More results could not be loaded." On Invoices, the Adjustment report and Find a customer, when only Show more fails, the panel sits under the rows beside the button, 12 px below the table and above Show more, because the person is at the bottom of a long list; the rows and Show more stay at full strength. It says "Can't reach the box.", or "More invoices could not be loaded." / "More adjustments could not be loaded." / "More results could not be loaded." Every other failed read keeps its panel above, and a failed Show more never moves or hides the report's own failure (the watcher, 22 Dec 2026 02:07, A2225, #6749; Find a customer, the watcher, 25 Dec 2026 16:57, #7216; not an owner decision). On Find a customer, tables that could not be loaded when Seat is pressed, and a linked booking that could not be loaded, show one panel under the search field, 12 px above the results, which stay at full strength; it is brought into view when it appears. If the search failed too, the same panel names it, and with no results to keep nothing stands under the panel. Try again repeats only the reads that failed, and a new search removes the panel (the one panel, the watcher, 26 Dec 2026 16:16; its place, lane P's read 1, A1799, #7354; not an owner decision).
- **Department transfers:** a tab that fails to load shows its panel under the incoming list, where the tab would open; choices that fail to load show theirs under the field they fill, above Cancel and Save. While Request transfer's destination departments could not be loaded, Save is disabled and Cancel stays; Accept keeps Save, since its table is optional.
- **Box status:** when the first load fails, the page shows its title and the panel, without tabs; under it stay Network, Restart the box and Automatic upgrades, for people who may use them (the watcher, 28 Dec 2026 23:02: a person with a fault needs them most then; not an owner decision). When the box cannot be reached and the network cannot be read either, the Network row is left out. While the page loads, the tabs show without dots. When a later read fails, the panel floats, with its shadow, over the first row of the open tab; the rows, "Last checked", the notes and the tabs' dots are greyed, and the tabs still work. Network, which is read separately, Restart the box, Shut down and Automatic upgrades are not greyed. On Upgrades without a version row, the panel stands in the page, 16 px above Automatic upgrades. The alerts' own panel, "The alerts could not be loaded.", sits above the tabs. The network's own panel, "The network could not be loaded.", sits in the row Network, which then has no dot. Backups is read separately. Until its first answer the loading bars stay. After one later failure its last known row stays and nothing is said; when the reads keep failing, the panel "The backup status could not be loaded." sits in the row Backups, under what it last said, and the row keeps its dot. If its first read fails, the row holds that panel and has no dot, unless the bell has a backup alert: then the row says that alert in amber, with the panel under it. While the page's one panel speaks, the row has none of its own. The tab's dot does not count a row without a dot. The upgrade hours are kept through one missed read too; after a second, "The box could not read upgrade settings." stands in grey under them. When the settings for other card machines cannot be read and no reader is connected, Card readers has no dot and says that a check could not be made. (Keeping the last backup answer, and speaking only when the reads keep failing: the watcher, 29 Dec 2026 02:00. The same for the hours, and the Card readers row: lane I's build after its own review. The rest: lane P's reads. None is an owner decision.) When two or more reads fail because the box cannot be reached, the page's one panel speaks for them and its Try again repeats each. A refused Free keeps its red line under the heading, above the panel; a refused Shut down has its red line above the two buttons.
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 2 decision 2; 7 Dec 2026, "One shared panel (Recommended)"; the content kept under it greyed, 27 Nov 2026, the till spec's frame `cf` phone 4; one panel per page, and "[thing] could not be loaded.", 10 Dec 2026. The outline, shadow, table placement and the exception as built (9 Dec 2026), the exception cleared by the watcher (8 Dec 2026), Department transfers' panels as built (13 Dec 2026), Courses' new-course row placement (the watcher, 14 Dec 2026), keyboard focus after Try again (the watcher, 14 Dec 2026; the Image library's preview, Edit photo and Adjust framing joining it, lane P, 17 Dec 2026, #6349), and Box status's kept rows greyed under the floating panel, with no exception, the one panel at the top of a page whose sections read separately (cleared 21:49, built in #6048 and #6073), Access roles' open role, Modules and Appearance named in the Exception, ungreyed (the watcher, 14 Dec 2026), the panel inside a table's frame as built (#6088), Handover intervals' kept rows ungreyed, its lists without rows drawing no table, and its one panel above the intervals table whichever list failed (the watcher, 15 Dec 2026), the print windows' printer list and Check card payments' lists, ungreyed (the watcher, 15 Dec 2026, #6144), and the SumUp comparison's panel in the page and the kept headings on Check card payments (the watcher, 16 Dec 2026, #6144), Approvals' requests and Email's captured messages, ungreyed (the watcher, 16 Dec 2026, 05:16), Email's failed deliveries, ungreyed (the watcher, 16 Dec 2026, 07:08), and Approvals' one panel and kept headings, after Check card payments, and Email's undrawn Couldn't deliver heading (lane P, 16 Dec 2026; all #6204), the Printers page's lists, ungreyed, with the panel at the top of the tab (the watcher, 16 Dec 2026, 10:30), and its one panel for every list and the refusal above the panel in a table (lane P, 16 Dec 2026; both #6229), Periods' table, ungreyed, with the panel above it, in it with nothing loaded, or at the top of an open period (the watcher, 16 Dec 2026, 14:21), and its one panel for three reads, its place over the grey shapes and the empty sentence, its Delete window and its keyboard (lane P, 16 Dec 2026; both #6252), the Calendar's Month, Week and Year, ungreyed, with the one panel under the heading above the date controls (the watcher, 16 Dec 2026, 20:45), its one station retry, in the day window while it is open and on the page otherwise, and one "Can't reach the box." when the page and the window both fail (the watcher, 16 Dec 2026, 22:25), and Periods' panel speaking for an open period's Last orders (the watcher, 16 Dec 2026, 16:02; all #6273), Alerts' open alerts and Sales' drawer close history, ungreyed, with the panel above them (the watcher, 17 Dec 2026, 03:12 and 03:18), and Sales' printers' panel above the Printer field and the report's panel under its first heading (lane P, 17 Dec 2026; all #6285), Bookings' list, Departments' list and Prep stations' two tabs, ungreyed, with the panel above them (the watcher, 17 Dec 2026, 08:50 and 08:55), Departments' panel under its heading and Add department, and Bookings' refused row action as the floating red box under the panel (the watcher, 17 Dec 2026, 09:14; all #6315), Cancellations and discounts' lists and limit, ungreyed, with one panel for both reads above Search (the watcher, 17 Dec 2026, 16:48 and 17:17), and its sections left undrawn after a failed first read (lane P's read 2, 17 Dec 2026; all #6361), the Adjustment report's one panel under the date filter for every failure except Show more alone, with its report, kept rows and Show more ungreyed (the watcher, 17 Dec 2026, 18:33; #6373), My hours' page, day window and Check your times, ungreyed, with the one panel under the period controls or in the open window (the watcher, 17 Dec 2026, 19:00; #6377), Hours' and To approve's kept content, ungreyed, with one panel under the filters, and the correction window's panel under its title bar (the watcher, 17 Dec 2026, 20:50; #6383), 16 px above and below that panel on both pages (the watcher, 17 Dec 2026, 21:29; #6386), the season and special-day staffing editors' grid and paint tools, ungreyed, with one panel under the area selector, 12 px above the Paint row (the watcher, 17 Dec 2026, 19:31), and "Saved." kept under "Can't reach the box." after a save as a named difference (the watcher, 17 Dec 2026, 20:28; both #6387), the Rota's one panel under the week controls, its grid and pickers at full strength, and its panel inside Publish (the watcher, 18 Dec 2026, 01:10; #6415), Fiscal filing's and the AEAT certificate card's panel placements, and Fiscal filing's last report, Last read and Export at full strength (the watcher, 18 Dec 2026, 02:46 and 03:09; #6425), the Business tab's one panel for the business details and the AEAT certificate, with a section it speaks for left undrawn (A2149, #6571; not an owner decision), the till's in-place panels on sign-in, Pass, Stations, a merged board, the order's foot, Paid and Split, and the guest bill, with their kept content ungreyed (the watcher, 17 Dec 2026, 03:40, and 18 Dec 2026, 03:42; #6430), Card readers' list, ungreyed, with one panel above the search (the watcher, 18 Dec 2026, 05:11, and 19 Dec 2026, 18:28; #6438), all inside "One shared panel" and the owner's one-look rule of 13 Dec 2026; All zones as built in #6245 (17 Dec 2026), not an owner decision ([receipts](docs/developers/design-decisions.md#couldnt-load)).

### Nothing here

- **Use:** `emptyReadMessage` (`packages/ui/src/empty-read-message.ts`); `wt-data-table`'s `emptyMessage`. One muted sentence, body size, centred in the list's own frame with room above and below. No icon, and no Add button when the page already shows one. On Periods, "No periods" is left out while the periods' own read is failing, and "Nowhere yet" and "No hours yet." while the seasons and special days read is failing; a "Set hours" link already there stays. On the Adjustment report the first empty sentence is centred in a card under the All adjustments heading, above its zero totals; the second has its own card under By reason (#6373, lane P's reads 1 and 2, not an owner decision). The Rota's open-slots menu ("No open slots this day."), slot picker ("Nobody holds this staff role.", with the Everyone link kept under it) and Publish window ("No labour warnings.", only after the warnings loaded with none) use it, centred in the menu or window (lane P's reads 1 and 2, 18 Dec 2026, #6415; not an owner decision).
- **Exception:** a section of the Counter's list with nothing in it has no sentence: on a till its column keeps its heading and stays blank; on a phone it is not shown. A Counter order with no dishes has no sentence either, except on a phone when there is no menu to order from (Menu sheet and period dropdown). On Hours and To approve, a request section with nothing in it is left out, heading and all. On Handover intervals, Payment differences is left out, heading and all, when there are none (A2270, #6891; not an owner decision). In an order the box took dishes off, empty Items, Invoices and Payments are left out, heading and all (A2397, #7499; not an owner decision). On setup's Review configuration page, Reconnect after setup is left out, heading and all, when no printer or station is listed (A2370, #7115; not an owner decision). On a paid bill opened from Bills, "No receipt printers are available." under the Receipt printer field and "No invoice printers are available." under the Invoice printer field have 8 px above and below them, so Back, Open drawer and New sale keep their place (A1799, #7262; not an owner decision).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 2 decision 3; the exception, 9 Dec 2026, A1988 board `c1` (`docs/superpowers/specs/2026-12-09-counter-on-the-new-order-column-design.md` §3, §4.1). Periods' words left out, lane P, 16 Dec 2026, #6252, not an owner decision. Hours' and To approve's empty request sections left out, the watcher, 17 Dec 2026, 20:50, #6383, not an owner decision.

### List rows

- **Use:** dashboard: `wt-data-table` rows, opening from a click anywhere. A row, Edit or Details action that opens an item is a real link to that item's address: a plain click opens it in place, and a new tab shows the list with that item's window open on top, or the item's own page where it has one; tables outside `wt-data-table` (a product's attached Extras and Options) use the same shared row link. On the Rota's Week, a saved shift's card in a draft week is the same kind of link, drawn exactly as the card it replaces, with no underline or link colour: a plain click or Enter opens Edit shift in place, and a new tab shows that week and area with the shift's window open on top. On the Rota, the Month day box's Edit or Show [season]'s standard week and Edit or Show [special day] staffing, Staffing needs, Week's Paint, Edit or Show for an area with no needs, and setup's Paint are the same kind of link to that season's or special day's staffing, drawn exactly as the buttons they replace, with no underline or link colour: a plain click opens the editor in place (the day box closes first), and a new tab shows Month for that month and area with the editor open on top. Rota for this week, Fill on an open slot, Add, published weeks and the Week and Month switch are not links. In the Calendar's day pop-up, Edit [special day] for a saved special day is the same kind of link, keeping its primary button look: a plain click closes the pop-up and opens that day's opening hours in place, and a new tab opens them with Close returning to the Calendar's Month as it was filtered (A2127 plan, cleared by the watcher 20 Dec 2026; built in #6503; inside the owner's real-links decision of 4 Dec 2026). In the Calendar's standard week and special day editors, a saved period's ✎ is the same kind of link, keeping its look, with its name in its label and tooltip ("Edit Lunch"): a plain click edits the period over the Calendar, and a new tab opens it on Periods while the Calendar's unsaved hours stay; while the offer to add dates is open the ✎ is greyed and is not a link (A1844 plan, the Periods new tab cleared by the watcher 20 Dec 2026 04:53; built in #6517). In Email, each captured message in the test inbox is the same kind of link, drawn exactly as the row it replaces (subject, address and first line in its bordered box), with no underline or link colour: a plain click or Enter opens the message below the inbox, and a new tab shows Email with that message open below the inbox; Back clears it. A message that no longer exists is the floating red box just below Refresh inbox, where it may cover the first message: "This email is no longer available." («Este correo ya no está disponible.»). A person who may not read captured messages sees "You don't have permission to do that." («No tienes permiso para hacer eso.») as the red line directly above Email settings' own **Sign in as an administrator**, which returns the administrator to the list. On a box that does not keep account emails, a message link shows the floating red box below "Couldn't deliver" and any delivery controls, where it may cover the first row, or below the email status when there is no delivery section: "This box does not save account emails." («Este servidor no guarda los correos de las cuentas.») (A2127 plan, cleared by the watcher 20 Dec 2026 03:32 to 06:21; built in #6523; inside the owner's real-links decision of 4 Dec 2026; no frame). A season or special day that no longer exists returns to Month, replacing the address, with the floating red box just below Month's day headings, where it may cover the first row, with the date controls left visible: "This season is no longer available." or "This special day is no longer available." («Esta temporada ya no está disponible.», «Este día especial ya no está disponible.»). A link that cannot open shows the week with the floating red box just below the week's day headings, where it may cover the first row, with the week controls left visible: "This shift is no longer available.", "This week is already published." or "This week is no longer available." («Este turno ya no está disponible.», «Esta semana ya está publicada.», «Esta semana ya no está disponible.»). The product count under Used by in Extras and Options is the same kind of link, small, teal and underlined: a plain click opens the window listing those products in place, and a new tab (Ctrl-click, Cmd-click or a middle click) shows Extras or Options with that window open on top. In the wide table it can be pressed over at least 44 × 44 px, like the device count in Device profiles; the phone row keeps its smaller target, described below. In Products' Tree, Rename in a category's menu keeps its look and is the same kind of link: a plain click edits the name in place, and a new tab shows the tree with that category's name field open and its name selected; a category that no longer exists is the floating red box once the list loads. On a phone the field's focus outline stays clear of the menu, and the routing asterisk stays beside the count (A1844 plan, cleared by the watcher 20 Dec 2026 03:39; built in #6505; inside the owner's real-links decision of 4 Dec 2026). A category's colour square there is the same kind of link, keeping its look and its square focus outline: a plain click opens its colour window in place, and a new tab shows Tree with that window open on top; a category that no longer exists is the same floating red box, "This category no longer exists." («Esta categoría ya no existe.») All products' square is a venue setting, not an item, so it stays a button (A2230 plan, not an owner decision; built in #6742; inside the owner's real-links decision of 4 Dec 2026). In Prep stations' Routes, each cell a person can open, including one that follows another setting, is the same kind of link, drawn exactly as the button it replaces, with no underline or link colour: a plain click, Enter or Space opens the cell's window in place, and a new tab shows Routes with that window open on top. A cell whose row or zone has gone, from its address or because a refresh removed it while its window was open, is the floating red box just below the grid's headings, where it may cover the first row: "This row or zone is no longer in the grid." («Esta fila o zona ya no está en la cuadrícula.»). When the refresh drops a changed choice, the red line at the foot of the grid says so instead, with no box. The default station (All categories, Every zone) stays plain text for a person who cannot change it, and its address shows the same box: "You don't have permission to do that." («No tienes permiso para hacer eso.») (A2230 plan, not an owner decision; built in #6761; inside the owner's real-links decision of 4 Dec 2026; no frame). In a set menu, Variants… in a dish's ⋮ menu and Edit variants for [dish] under Fix before publishing are the same kind of link, keeping their looks: a plain click opens the dish's variants window in place, and a new tab shows the set menu with that window open on top. A dish that has left the set menu, or has no variants left, is the floating red box just below the first dishes table's headings, where it may cover the first row: "These variants are no longer available." («Estas variantes ya no están disponibles.») (A2230 plan, not an owner decision; built in #6750; inside the owner's real-links decision of 4 Dec 2026). On the Menus list, Patch live menu… in a menu's ⋮, and each item and variant in the live menu window it opens, are the same kind of link, keeping their looks: a plain click, Enter or Space opens the window or shows the item in place, and a new tab shows the list with that window open at that item, the window's item list scrolled to it on a wide screen. Choosing another item changes the address without adding a step to Back. A menu that no longer exists is the floating red box just below the list's headings, where it may cover the first row: "This menu is no longer available." («Esta carta ya no está disponible.»). An item that has left the live menu is the red line above the window's Close, with no item chosen: "This item is no longer in the live menu." («Este elemento ya no está en la carta publicada.») (A2221 plan, not an owner decision; built in #6782; inside the owner's real-links decision of 4 Dec 2026; no frame). On the Customer menu tab of a menu or a set menu, Change… beside the style, and Rename… in the style window it opens, are the same kind of link, drawn exactly as the buttons they replace, with no underline or link colour: a plain click, Enter or Space opens the window or the name field in place, and a new tab shows that tab with the window open at that style, or at its name field. Choosing another style, Rename… and its Cancel change the address without adding a step to Back. A style that no longer exists is the floating red box under the Style line (The floating red box): "This style is no longer available." («Este estilo ya no está disponible.»). On a phone, a set menu's Preview and a menu's Print Preview hide the Style line, and the window and the box still show; a menu's Online Preview keeps the Style line (A2221 plan, not an owner decision; the box's place, the watcher, 22 Dec 2026 10:47; built in #6802, the box floating since #6850; inside the owner's real-links decision of 4 Dec 2026; no frame). In Appearance's Themes list, Rename… in a theme's ⋮ menu is the same kind of link, drawn exactly as the button it replaces, with no underline or link colour: a plain click, Enter or Space opens Name this theme in place, with the caret at the end of the name, and a new tab shows Appearance with that window open. Back closes it and Forward opens it again. Unsaved changes in the Look card are kept, and nothing is asked about them. A theme that no longer exists, or that this person may not edit, is the floating red box in the same place as for the theme's Edit link, over part of the Look card's Edit: "This theme is no longer available." or "You don’t have permission to edit this theme." («Este tema ya no está disponible.», «No tienes permiso para editar este tema.») (A2221 plan, not an owner decision; the box floating over a button, owner, 22 Dec 2026, "Always float"; built in #6816; inside the owner's real-links decision of 4 Dec 2026; no frame). In the Image library, a photo's thumbnail, its Edit (in the ⋮ menu, in the preview's foot and beside a reused upload), its Adjust framing (in the ⋮ menu and beside the warning for a very wide or tall upload) and Replace photo beside a low-resolution upload are the same kind of link, drawn exactly as the buttons they replace, with no underline or link colour; the browser's own drag and right-click menu on the thumbnail stay. A plain click opens the preview or Edit photo in place, and a new tab shows the library with that photo's window open on top. Adjust framing opens Edit photo with Adjust framing over it, in place or in a new tab; Cancel and Done leave Edit photo open. Adjust framing inside Edit photo stays a button (A2221 plan, not an owner decision; built in #6770; inside the owner's real-links decision of 4 Dec 2026). A photo that no longer exists, or that this person may not open, is the floating red box just below the photo count (and the page buttons, when there is more than one page), where it may cover the first photos: "This photo is no longer available." or "You don't have permission to do that." («Esta foto ya no está disponible.», «No tienes permiso para hacer eso.») (A2127 plan, cleared by the watcher 20 Dec 2026 03:39; built in #6520; inside the owner's real-links decision of 4 Dec 2026; no frame). On My hours, each day in Week and Month, and Fix my hours in a day or on a question, are the same kind of link, drawn exactly as the buttons they replace, with no underline or link colour: a plain click, Enter or Space opens the window in place. A new tab on a day shows the week holding it, also from Month, with that day open on top; on a day's Fix my hours, that window over the day; on a question's, that window over Check your times. Back closes Fix my hours, then the day. A Fix my hours link for a day already waiting for a manager opens the day alone. Check your times is a list and has no address. The till keeps buttons (A2221 plan, not an owner decision; built in #6865; inside the owner's real-links decision of 4 Dec 2026). On a phone, every dashboard list is one row per item, drawn by `wt-data-table`'s `phoneRow` option (`packages/ui/src/components/wt-data-table-phone-row.ts`) once the table is 48 rem wide or less: bold name, status at the end (with the wide table's status dot where the list has one), muted details under, ⋮ kept (Alerts differs, below); the hidden headings appear when keyboard focus reaches them. Reports keep their table and scroll sideways inside their card. Users, Card readers, Device profiles, Products, Extras, Options, Menus, Set menus, Printers, Devices, Floor plans, Periods, Departments, Staff roles, Access roles, Prep stations, Print agents, Print queue, Modules, Units, Translations, Themes, Servers, Scheduled versions, Bookings, Purchases and Alerts use it, and so does Units' list of products sold in a unit; in Print queue on a phone, a job a manager may move keeps its Print on another printer button under its details, the one button a phone row carries; the other lists keep their wide table until later parts of A1920 move them. Servers marks the box you are on with the shared grey This box badge at every width, as Themes marks Built in; on a phone the box's address is the bold name and breaks only after "/", "." or "-", Main box or Spare box sits at the end and wraps only when it does not fit, and This box and a spare's copy details go under the address. Translations on a phone puts Main language and Required in … as badges under the name, before the missing count. Themes on a phone shows the theme's three colours first under the name, then its Built in and hard-to-read badges, with In use at the end. Bookings on a phone: the contact's name, with the booking's state at the end; the time, guests and table under it, and a "Paid before the day" line on its own line; Seat, Record a payment…, No-show (a person with a cross), Edit…, Email … and, under a line, Cancel booking (a cross in a circle) are in ⋮, the same menu as on Find a customer. A tap on a Booked booking opens Edit…; on Bookings a booking in any other state does not open, and on Find a customer one with no order, such as a cancelled one or a no-show, opens its facts to read. The receipt or invoice number in its "Paid before the day" line is a link of its own in every state, for a person who may open Invoices. For a booking with no table the action reads Seat…: on a phone it opens the standard dashboard dialog, headed "Seat <name>", with the Table chooser, Cancel at the left and Seat at the right; on a wide screen the chooser opens inside the booking's card. Find a customer uses the shared phone row too: the name in bold with the total at the end; the phone, email, tax number or typed number under it; then the visit and its date, joined by " · ", with the status unless it is simply Paid, or Booked for a booking to come; then any payment line of a booking (#7216). Purchases on a phone: the supplier, with the invoice total at the end; the invoice number, the received date and the tax regime badge under it; Edit… and Delete… in ⋮; a tap opens Edit…. Units' list of products on a phone keeps the tick before each name and the › at the end. The Used by window in Extras and Options keeps its table at every width, phones included: a Name column and, for a person with access to Products, a › column. Each row then opens its product: a plain click opens it in place, and a new tab shows Products with that product's editor open on top. Without access to Products the names are plain text and there is no › column. Till: `wt-menu-row` (label: on Order's table and bill menus, the floor plan's table menu, the bill switcher, Move to and both Counter menus, 16 px at the default text size, growing with it, the bill switcher's amounts too; on every other till menu, the ☰ sheet and Find yourself included, 14 px (owner, 9 Dec 2026 22:00; the 16 px menus, owner, 20 Dec 2026, via the watcher 16:50, A1984: "Use 16 px menu words, as the frames draw; keep the other two.", built in #6604); a leading icon sits 14 px before its words, as `b6` frame 14 draws, and leading content that is not an icon, such as staff initials, keeps an 8 px gap; the bill menu's Bill requested is a 44 × 26 px switch with a 20 px thumb inset 3 px, its track the shared grey when off, as `b2` frame 5 draws it, the only switch drawn at this size, while Press buzz and the Dashboard's switches stay 32 × 16 (same decision); muted value, › when it opens a step; a value that wraps ends every line beside the ›, like a one-line value (spec `2026-12-11-a2008-kitchen-boards-design.md` §1, frames `k17`–`k18`, 11 Dec 2026, built in #6017); a leading icon on every row of a menu about one thing, the bill's, the table's or a dish's, and none in a ☰ menu); `wt-answer-row` (answer with detail and amount); `wt-choice-tile size="row"`, the till's boxed action row: bold label, 8 px corners, no check, a short value at the end of the label's line, and, when a tap opens a further step, the shared › (`chevron-right`, large, muted, as `wt-menu-row` draws it) at the row's end, centred on the row; a label that wraps keeps 8 px above and below, as `wt-menu-row`'s does (owner, 14 Dec 2026, A2052: "any shared boxed row that opens a further step shows ›"). Bills' actions and the found receipt's rows use it with a leading icon; Fix my hours' choices from a till-use card use it with the time the choice would change at the end of the label's line and no icon. Every one of them opens a further step and shows the › (the found receipt's rows: the watcher, 14 Dec 2026, from the owner's "any"). A boxed action row is always this piece, even where a frame draws another corner (lane P read 1 and read 2 of #5984, under the one-look rule).
- **Printers, card readers and devices** are added and deleted, never switched off by hand: no Disable, Enable or status filter (card readers: owner, 5 and 13 Dec 2026, A1854 and A2036; printers and devices: no owner decision recorded).
- **Owner decision:** click anywhere, 3 Dec 2026 (`.claude/rules/ui.md`); real links, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md`); phone rows, 7 Dec 2026, extending Devices and Card readers of 4 Dec 2026, and for Print agents, Print queue and Modules with the Move button, the watcher, 13 Dec 2026, inside that approval (#5928); for Units, Translations, Themes, Servers and Scheduled versions, the same approval (#5981); for Bookings, Purchases and Units' list of products, the same approval (#6004); the Used by window's product links, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` §4.4, D2.6: "Every other place that names one item and opens it … becomes a real link to that item's address"), and its table kept on phones, the watcher, 17 Dec 2026 04:19, not an owner decision (A1844, #6288); Rota shift cards, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` D2.6), plan cleared by the watcher 17 Dec 2026 10:27, the look not an owner decision (A1844, #6325); Bookings' row, ⋮ and its icons, the booking-payments frames `B4` and `B4-menu`, 7 Dec 2026; Bookings' Seat… dialog on a phone, the watcher, 14 Dec 2026, from the shared dialog pattern (#6004); till rows, the till spec §14.2 and §7.13; icons in the bill's, table's and dish's menus, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §3); the › on the till's boxed rows, 14 Dec 2026 (A2052, desk `done/20261214-0706-o-a1979-boxed-row-chevron.md`) ([receipts](docs/developers/design-decisions.md#list-rows)). Rota staffing links, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` D2.4, D2.6), scope cleared by the watcher, 20 Dec 2026 00:36, #6490, the look not an owner decision. My hours' days and Fix my hours, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` D1, D2), the look and the refusals not an owner decision (A2221, #6865).
- **A row that opens and has nothing else to do:** a dashboard row whose only action is opening its
  item has no ⋮ menu; it ends with a › chevron (the shared `chevron-right` icon, large) in a column
  pinned to the end under a blank heading, after the status, and keeps the shorter height a row
  without ⋮ has (about 50 px in Fiscal filing, against about 68 px with ⋮). The chevron is drawn
  over the row's own link, so the row stays one link and one keyboard stop. A row with other actions
  keeps its ⋮ menu. Use `rowLinkColumn` for a column that only opens records, and `rowLinkChevron`
  inside a column that also holds ⋮ menus; both are in `packages/ui/src/row-activate.ts`. Fiscal
  filing, Invoices, Problem reports on Diagnostics, Find a customer (on a row with no ⋮ menu), Units' list of products, the Used
  by window in Extras and Options (for a person with access to Products), Translations and the
  adjustment report's By person table draw it on every row. To approve's Finished days, on the
  Dashboard, draws it on every row except the viewer's own day, which stays plain text with its
  sentence. Orders draws it on a row with nothing to print, Printers on an office printer the person
  cannot manage, Modules on a provider whose only action is Configure, Units on Waitron's own five
  units, and Floor plans, on a phone, on a zone the person can edit. A column holding only chevrons
  has a blank heading, keeps a name for screen readers, and stays out of the column chooser. A
  column that mixes the two keeps its ⋮ heading and centres both marks on one line. An ordinary
  one-line Invoices row is about 51 px. In Orders, where › and ⋮ rows share one list, every row is
  the same height, about 49 px on a computer and 53 px on a phone, with its text and its mark
  centred; a row with three or more lines of data is taller. In Translations on a phone, the › opens
  all the names, and the count under a language, such as "4 missing", opens only the missing ones.
- **Owner decision:** the mark in place of a ⋮ that only held View, the › chevron and the shorter rows, 11 Dec 2026 (A1844); equal row heights in Orders, and the other lists, 12 Dec 2026 (A2000) ([receipts](docs/developers/design-decisions.md#list-rows)).
- **A built-in access role that shares its name with a custom one:** Access roles marks the built-in
  role with the shared grey Built in badge, as Themes does: beside the name in the wide table, and
  first on the line under the name on a phone, before the People count ("Integrat · Persones: 3").
  Where a role's name is plain text (the Add user and Edit user pickers, the Users role filter, the
  roles in a Users row, the role's own page heading, and the invitation and role-change emails the
  box sends itself), the word follows the name in brackets, in lower case in every language, while
  the badge keeps its capital: "Personal (integrat)". An email goes by the reader's language and by
  the venue's roles at the moment it is sent. Users
  sorts Access roles by the name shown, so "Responsable" comes before "Responsable (integrat)". The
  role menu's label joins its two parts with a spaced dash in every language ("Rols d’accés — què
  pot fer"). The custom role keeps its plain name, and a built-in role with no clash is
  not marked. The wide name and badge are drawn by `listNameWithBadge`
  (`apps/dashboard/src/widgets/list-name-badge.ts`), which Themes and Units share.
- **Decision:** the watcher, 15 Dec 2026, not an owner decision (A2066, #6128); the lower-case word, the sort and the dash, the watcher, 20 Dec 2026 05:27 and 05:33, built in #6528, not an owner decision; the box's own emails, the watcher, 22 Dec 2026 09:43, built in #6803, not an owner decision ([receipts](docs/developers/design-decisions.md#list-rows)).
- **An item named inside text:** where a dashboard window or sentence names an item that has its own address, such as an invoice number in Order details, in a Bookings payment line ("Paid before the day: Receipt S/118 · …", on a phone and on a wide screen) or in Fiscal filing's red conflict notice, an order, an invoice or an abandoned refund's payment reference in Check card payments (which opens the bill in Orders), a printer's name in Print queue's wide table, or "filing case" in an alert about one open case on the Alerts page, in the Alerts bell, in the alert pop-up or on Box status, the name itself is the link: teal, underlined, normal weight, at the text's own height. It is plain text for a person who may not open that item, and in the conflict notice for a series conflict (which has no case) or a case outside the loaded list. In Check card payments it is also plain text when Orders does not list the bill: an ended bill with no dishes and no history. An alert that covers several cases has no link. In Find a customer the whole row is the link to the booking or order. An ordinary press opens it over the results, and Close returns to the same results. Only a booking's payment line has a link of its own there: its document's number, for a person who may open Invoices. On the Alerts page's Open and Handled tabs, in the bell and on Box status, a filing incident whose record has one of the newest 200 open cases ends "This record has a filing case.", with "filing case" as the link, for a person who may open Fiscal filing; in every other instance that sentence is left out. Box status shows incidents with the same words as one sentence, which has that ending only when every incident behind it points to the same case; otherwise the sentence has no link, and the row's Go to Fiscal filing button, where shown, opens the list. The alert pop-up shows the same sentence after its message, under the same conditions, for one filing incident or for the alert that one case needs a decision; otherwise it leaves the sentence out. The sentence sits beside the message, or, where it does not fit, below it and in line with its text. When an incident and that alert arrive together about the same case, the pop-up shows the incident's message and the link; a person who may not open Fiscal filing sees the count instead. If the case closes while the pop-up is showing, the message stays and the sentence goes. Any other alerts that arrive together show only their count ("2 new alerts"), with no link. Pressing the message or the count opens the bell.
- **Decision:** the link, the owner, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` §2); Print queue's printer name, the same decision (§2 point 6, "Beyond tables"); its look and every placement after it, the watcher, 10 to 15 Dec 2026 (Bookings' payment number, 15 Dec, #6110); Check card payments, in the plan the watcher cleared, 23 Dec 2026 (A2313), and its plain text for a bill Orders does not list, the watcher, 24 Dec 2026 10:54 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **On a phone, Products and Floor plans:** a product's row has no Available switch; turning a product off or on is in its ⋮ menu. Floor plans is one row per set, with its periods; its zone count, such as "2 zones", opens the zones in place under it, one row per zone with its table count. A zone the person can edit ends in › and opens its plan.
- **Products' Tree on a phone:** one row per category, product and variant, each level starting 12 px further in. The count under the name ("2 variants") is the only thing that opens a branch; an empty category's count is plain grey text. The price sits beside the name, or below it at the right where a narrow list would squeeze the name. The photo or colour square sits before ⋮.
- **Owner decision:** the Available switch in ⋮ and zones through the set, 7 Dec 2026; zones opening in place, 11 Dec 2026; the Tree, 8 Dec 2026, and its build, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **A value a device takes from its profile:** on a wide equipment list it is muted, with a muted ↳ before it, and one muted note under the table explains the mark: "↳ comes from the device's profile." A value set on the device itself is in ordinary text with no mark. Supported but not assigned reads a muted None; not supported, or a battery that has never reported, a muted dash (—).
- **Owner decision:** 4 Dec 2026, frame `m1` (`2026-12-04-a1851-devices-and-pairing-design.md`); 11 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Printers and Devices on a phone:** a printer's status word and dot sit at the end of its row;
  what it prints, the reason for a printer problem or an office test page's result sit under the name.
  The Printers page keeps its own lighter green and amber dots (`--wt-color-success-printer-dot`,
  `--wt-color-warning-printer-dot`), on the phone row and in the wide table alike. Devices shows Last
  seen as Now, a time today, Yesterday or the date, at both widths, in grey on the phone row; a
  battery reading uses the shared percentage, and an old one has its own "Battery updated" detail.
  A device's details name its profile and its supported equipment, including "no printer" or "no
  card reader" where one is supported and none is set.
- **Owner decision:** 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Alerts, in the bell and on the Alerts page where its list draws rows:** each alert is one shared row, `dashboard-alert-row` (`apps/dashboard/src/widgets/alert-row.ts`). It has a 4 px edge in the alert's colour (red for Problem, amber for Warning, teal for Notice), then, 8 px in, the alert's words in normal weight, across the full width. An alert with no wording has its code on its own grey line. Then comes one 12 px grey line joined by " · ": how serious, area, where it came from (left out when that names the area again) and when. That line never ends or starts with a dot: a part that wraps takes its dot with it, hidden at the start of the next line, and a part of several words moves down whole unless it is longer than the line. The buttons (Mark handled, Go to …, and Go to Diagnostics on a backup-copy alert for a person who may open Diagnostics) sit under the grey line, one under another at every width, at the small size (32 px). On the alert about different payments after a switch, the second button reads "View payment differences" instead of "Go to" and the page's name, and opens Handover intervals at that table (owner, 22 Dec 2026, recorded by the watcher at 22:37; A2270, #6891). The page moves to the table's heading once, after the lists above it have loaded (as built in #6891; not an owner decision). On an invoice delivery alert that names its order, for a person who may open Orders, Go to Orders is a real link to that order, drawn exactly as the other buttons, with no underline or link colour: a plain click opens the order in place, and a new tab shows Orders, unfiltered, with that order open on top (A2221 plan, cleared by the watcher 21 Dec 2026 22:59; built in #6733; inside the owner's real-links decision of 4 Dec 2026). The same link is on the alerts for a payment refunded too much and for a cancelled collection whose refund failed. That last one is a Problem, "Order 42 was cancelled. €10.00 left to refund.", has no Mark handled, and stays until the money is back (the owner approved it, 24 Dec 2026 09:52; no Mark handled, the watcher, 24 Dec 2026 01:11; A2280, #7080). When SumUp already shows that payment refunded by a refund this box did not make, a Warning takes its place: "Order 42 was cancelled. SumUp shows €10.00 already refunded. This box has no record of that refund.", with Mark handled and the same link to the order. It stays until a person marks it handled, or until the refunds this box holds, another box's included, reach the whole payment (an alert to mark as handled: owner, 25 Dec 2026 14:25, `desk/done/20261225-1321-l-7187-already-returned.md`; its words and colour are not owner decisions; A1342, #7187). Two more Problems, both found by the payment check, have Mark handled and the same link to the order. The first says "Refunds on a payment for receipt A/1042 exceeded the payment by €5.00." («Se devolvieron 5,00 € de más en un pago del ticket A/1042.»), or "for invoice F/17…". It stays until a person marks it handled, and returns only when still more of that payment is given back, with the whole amount refunded too much. If more goes back while it is open, the box ends it and shows the larger amount in its place. One receipt or invoice shows one of these at a time, the largest first. The second says, when two boxes each corrected the same receipt or invoice, "Receipt A/1 was corrected on more than one box." («El ticket A/1 se corrigió en más de un servidor.»), or "Invoice F/17…"; and when both boxes issued a document for one sale, "Two boxes issued A/1 and NS/1 for the same sale." («Dos servidores emitieron A/1 y NS/1 para la misma venta.») (the words: the watcher and lane P, 27 Dec 2026, not an owner decision; A2469, #7480). It stays until a person marks it handled, and does not come back for that correction. Either can show once more if the box dies before its spare has copied that mark. (Mark handled on the first: the owner landed it, 26 Dec 2026 13:52, "Yes, land it (Recommended)", `desk/done/20261226-1344-l-7325-copy.md`; the words are not owner decisions; A2409, #7258, #7325.) When two boxes each issued a document for the same original, a Problem names all three with what they are, then says what to do: "Two boxes issued invoices F/1 and NX/1 for receipt A/1. Check both documents with your adviser." («Dos servidores emitieron las facturas F/1 y NX/1 para el ticket A/1. Revisa ambos documentos con tu asesor.»), or "Two boxes issued corrections R/1 and NR/1 to replace receipt A/1. Check both documents with your adviser.", with "invoice" or "correction" when the original is one. It has Mark handled and the same link to the order, and stays until a person marks it handled. (What it says to do: the watcher, 26 Dec 2026 19:16; the words are not owner decisions; A2420, #7382.) Four alerts tell of an old box's return after a switch. A Problem in Tax filing says "This box could not take in invoices that Bar box is returning. The tax agency may not have them." («Este servidor no pudo recibir facturas que está devolviendo Bar box. Puede que la Agencia Tributaria no las tenga.»), with one more sentence when they are dated later than this box's time or the two boxes hold different records of the same bill, and other words when only working hours and other records were refused. When every invoice is here but one bill's payment waits, it says instead "This box is still missing a payment on receipt A/1, recorded on Bar box. It has that box's invoices." («A este servidor aún le falta un pago del ticket A/1, registrado en Bar box. Sí tiene las facturas de ese servidor.»), or "invoice F/17". (The watcher, 27 Dec 2026 09:52; the words are not owner decisions; A2468, #7482.) A person who may open Servers has Go to Servers. It has no Mark handled, shows one at a time for each old box, and goes when the whole return is in or that box is removed. A Warning in Bills says "A €12.00 refund was under way on receipt A/2 when the old box stopped. No correction has been filed for it." («Había una devolución de 12,00 € en curso en el ticket A/2 cuando se detuvo el servidor anterior. No se ha presentado ninguna corrección por esa devolución.»), or "invoice F/17", with Mark handled and a Go to Orders that opens that bill. It goes by itself once the receipt matches the money kept, or once the refund fails and nothing else on the bill is owed a correction, and does not come back once handled. (The words are not owner decisions; A2467, #7406.) Another Warning in Bills says "Some money on receipt A/1 is not recorded on this box. The old box took €37.00 and was refunding €7.00. It had already refunded €5.00." («Hay dinero del ticket A/1 que no consta en este servidor. El servidor anterior cobró 37,00 € y estaba devolviendo 7,00 €. Ya había devuelto 5,00 €.»), or "invoice F/17". The amount taken leaves out payments this box already holds. When it holds them all, the second sentence is only "The old box was refunding €7.00." The last sentence is there only when the old box had finished a refund that this box does not hold. It has Mark handled and a Go to Orders that opens that bill, stays until a person marks it handled, and does not come back. (The amounts: the watcher, 27 Dec 2026 07:38, 08:08 and 08:24; the words are not owner decisions; A2468, #7482.) One more Warning in Bills lists the cash and card payments and finished refunds of the old box that this box does not hold, after an emergency switch only. Its first line is "Money not recorded on this box" («Dinero que no consta en este servidor»). Each entry starts on its own line, 4 px below the one before, oldest first. Its parts always come in this order: order number, table, time, cash or card, the amount, the tip, what was given back, the receipt. A payment reads "#17 · Counter · Today 06:00 · Cash · The old box took €10.00." («#17 · Mostrador · Hoy 06:00 · Efectivo · El servidor anterior cobró 10,00 €.»), and a refund ends "The old box refunded €5.00." («El servidor anterior devolvió 5,00 €.»). A card payment or refund the old box started without learning the result has its own sentence in the same row, "The old box started a payment of €32.00. It is not known whether it went through." («El servidor anterior inició un cobro de 32,00 €. No se sabe si se completó.»), and never says took or refunded. The table's name takes the place of Counter, also once the table has finished. An amount with a tip in it, taken or refunded, adds "That includes a €2.00 tip." («Incluye 2,00 € de propina.»). An advance with its own receipt adds what was already given back from it, when there is any, then the receipt: "The old box took €30.00. The old box refunded €10.00. Receipt A/1 already issued." («El servidor anterior cobró 30,00 €. El servidor anterior devolvió 10,00 €. Ticket A/1 ya emitido.»). When a bill's receipt covers only part of a payment, the entry gives only the part held back. The list shows up to 20 entries, then "and 5 more" («y 5 más»), or "and more" («y más») when the number is not known. It has one Mark handled for the whole list and, for a person who may open Orders, one "Go to Orders #17" («Ir a Pedidos #17») for each order this box holds, however many entries that order has. New entries join it until a person marks it handled, and handled ones do not come back. The alert pop-up shows only its first line. (The list, one alert, the receipt and the pop-up: the watcher, 27 Dec 2026 10:30 and 12:09; what was given back, the part held back and the table's name: the watcher, 13:42; the tip: the watcher, 13:48; the unknown result: the watcher, 15:41; the other words, their order and the gap are lane P's and lane I's; not an owner decision; A2468, #7560.) A bill the box could not close at the end of the business day, because a payment or refund on it had not finished or because closing it failed, is a Problem in Bills, one for each bill: "The box could not close order 42 at the end of the day." («El servidor no pudo cerrar el pedido 42 al final del día.») It has the same link to the order and no Mark handled. It shows from about an hour after that bill's day ended (for a reopened bill, the day it was reopened), and for a payment or refund still under way only once the box has found that same one unfinished for an hour. It goes when the bill closes, and its grey line keeps the time that day ended. It gives no reason. A bill left open on purpose is not named: an online order for today or a later day, one waiting for "Has this table paid?", or one whose receipt was issued before a switch to another box, a restore or a change of producer. A dish never sent, a bill not paid in full and a bill below an advance no longer keep a bill open (A2397, #7402). A bill that has to wait for one of these, because one of its dishes came from it, is named. (Reopened bills: not owner decisions; A1950, #7166.) (An alert that names the bill: the watcher, 25 Dec 2026 23:32; the words are not owner decisions; A2418, #7299.) The bills the box closed at the end of the day are one Warning in Bills for the night: "The box closed 4 bills at the end of the day." («El servidor cerró 4 cuentas al final del día.»), or "1 bill". It has Mark handled and, in place of Go to Orders, "See the bills" («Ver las cuentas»), a real link to Orders filtered to Closed by the box for that business day. A person who may not open Orders does not have that button. The alert lists no bills. (A link to the closed bills instead of a list in the alert, and Orders as the place: owner, 27 Dec 2026, "Perhaps the alert should link to a report showing the bills that were closed, because that's more durable than just marking the whole alert as handled." and "Yes, in Orders (Recommended)". The words are not owner decisions; A2397, #7499.) The alert for months not fully checked against AEAT's list is one Warning for all of them. It opens by saying that Waitron could not fully check the invoices, because an invoice missing from AEAT's list is not detected in such a month. Then, for each month, come its name and year, "not checked" and the first five invoice numbers in number order, with "+2" for the rest; and, in a sentence of its own, how many new AEAT records have no readable invoice number ("new" because those already handled are not counted). The words are the same for one invoice or several. Its only button is Mark handled. While it is open its list changes at once. A month leaves it when a later check finds nothing in it that was not already handled. What was handled never comes back; what is found later waits until a day after the last one was handled or raised, then is listed by itself in a new alert. (One alert for all the months, the watcher, 26 Dec 2026 02:26; at most once a day, the watcher, 26 Dec 2026 03:30; the words are not owner decisions; A2415, #7353.) On the Handled tab the row has no buttons, the edge keeps its colour, and "Handled: <when> by <who>" is a grey line under the details. Above 48 rem the page keeps its wide table: Alert, Area, Since (Handled on that tab) and Actions, and how serious as a word with no colour. The buttons stand one under another, 8 px apart, their left edges level, and the Actions column is only as wide as its widest button. On Open, the alert's words take the width that leaves, up to `60ch`, and are the part that narrows when the page does. Handled, which has no Actions column, keeps its own narrower limit. The Alert column's last line leaves out where an alert came from when that names the area, and the column narrows rather than let the table scroll sideways or cut off a time.
- **Owner decision:** the bell's row, 13 Dec 2026 14:06 ("Use the bell's row (Recommended)"); rows only where the list draws rows, and where an alert came from, the watcher, 13 Dec 2026 16:04; the grey line's dots, the Spanish wide table and no repeated area, the watcher, 14 Dec 2026 08:12; the edge on Handled and stacked buttons on wide rows, lane P's read 2 of #5898, passed by the watcher 14 Dec 2026 09:08 with no owner picture step; the wide table's buttons one under another, 27 Dec 2026 21:35 ("stack the buttons vertically"); the words taking the freed width on Open, lane P's read, confirmed by the watcher 27 Dec 2026 22:30, not an owner decision (#7560) ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Waiting pairing requests:** Add a device and Add an agent draw each waiting request as a card:
  the name in bold, with how long ago it asked in grey under it, level with two full-size buttons,
  outlined **Deny** then **Pair**, teal where it is the main action. The buttons stay side by side
  wherever they fit, on a phone too (`pairingRequestCard`).
- **Owner decision:** 4 Dec 2026, frame `m2`; 11 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Editing a device:** Name and Device profile come first, with no heading; Device profile shows the
  profile's name and kind, as in "Deli till · Till, phone or tablet". Printer, cash drawer and card
  reader fields show only where the profile supports them, under one heading: "Printers and card
  reader", "Printers" where there is no card reader, or "Equipment" where there is a drawer or card
  reader and no printer. "Profiles staff can switch to" is an ordinary section of full-size
  checkboxes with no box around it, shown for a till, phone or tablet profile when there is another
  of that kind. "Prep station", for the same kind, asks "Is this till at a prep station?", answered
  "No" or a station's name, with its hint under the field.
- **Owner decision:** 4 Dec 2026, frame `m6`, with fields following what the profile supports (`2026-12-04-a1851-devices-and-pairing-design.md`, decision 10); 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Periods on a phone:** a running period's **Now** sits at the end of its row, in the status place,
  never after the name; the list holds one department's periods, so it has no department row. A
  department with none shows **No periods** in the list's frame. **Closed now** is on the
  Departments list.
  The menus are one grey line joined by " · ": the customer menu, then each zone that has its own
  ("Terrace: Terrace menu"), then "Staff-only menus:" and their names. The wide table puts the
  zones' menus after the customer menu, in the same column (lane P's read, not an owner decision;
  A1523).
- **Owner decision:** Now at the row's end, 11 Dec 2026; one department's periods in its own tab, 27 Dec 2026 (A2523, round 7), which replaces §1–§2 of `2026-12-01-periods-headings-and-now.md` for Closed now and No periods ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Staff roles, Access roles and Prep stations on a phone:** a staff role's or station's colour
  square stays before its name. Each detail is named by its wide column heading and a colon, and
  details are joined by " · "; a label stays beside the first word of its value, so a line may end
  in " ·" (`phoneRowLabelled`). Staff roles shows Works in and People, or just "No people" when
  nobody holds the role; Access roles shows People. Prep stations shows Tickets printed on and Shown
  on, and Held at the pass only when it is Yes; each screen's name links to its device, at the
  text's own height, separated by commas. Today's note, such as "Closed for today → Grill", is a
  grey line of its own under the details, as a printer's note is.
- **Owner decision:** 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **The Departments list:** one row for each department, with Name, Zones (by name, joined by commas)
  and Now ("Lunch until 16:00" or "Closed now"). A department with no zones says "No zones yet." On
  a phone, the name in bold, then any setup note, the zones and Now, each on its own line, with ⋮ at
  the right. Zones are not rows here and nothing is dragged. Owner, 27 Dec 2026 (A2523, round 7);
  "No zones yet.", muted in the wide table, is lane P's drawing, not an owner decision.
- **A department's page:** a "Departments" link on its own line, the department's name, then tabs in
  one row at every width, phones included; they do not become sections as on Device profiles. Where
  the tabs do not fit, the row slides and fades at its edges, and the chosen tab is kept in view. The
  page itself scrolls, with the tabs held at its top and Cancel and Save at its bottom; nothing on
  the page is drawn over them. The bottom row's background and line run across the page; Cancel and
  Save stay at the form's width. Changing tabs asks nothing; leaving the department with unsaved
  changes asks first.
  The department's zones are rows on Details: the zone's name, its Service (Table service or Counter
  service) and a bin at the right edge. The names, the Service buttons and the right edge line up in
  every row; on a phone, Service stands under the name. A refusal wraps under its own field and moves
  nothing else in the row. Add zone adds an empty row with neither service chosen; both the name and
  the service are required. A zone never takes its service from the department, and the department
  has no such choice. Rows are saved with the page. An unsaved row has a Remove button, which takes
  it away at once and offers Undo above Cancel and Save. A saved zone's bin asks, then deletes at once
  and keeps everything else as typed. Table service shows only when the department has a saved table
  zone, and Counter service only when it has a saved counter; Online collection follows the same rule,
  once guests can order. With two or more counters, Counter
  service ends with By zone: each folded section says "Same as the department" or names what differs.
  A counter can still take when customers pay and the numbered ticket from its department. The Service
  buttons on Details say «De mesa | En mostrador» in Spanish and «De mesa | De mostrador» in Galician;
  the tabs keep their full names. Owner, 27 Dec 2026 (A2523, round 7); Undo, tabs following the saved
  zones, how the rows line up and the short button words are lane P's drawings and reads, not owner
  decisions (#7664); what is held in view, lane P's reads 1 to 3, not an owner decision
  (#7600).
- **Periods and Floor plans in a department:** two of its tabs, no longer pages in the sidebar;
  Search pages finds both. Floor plans shows only when the department has a table zone. Add period
  and Add set stand beside the tab's sentence, at the right when wide and under it on a phone, not
  at the end of the tab row, because the row is full (owner, 27 Dec 2026 21:31, "both fine"). With
  help switched on, the "?" follows the sentence. An opened period stands under the tabs: a
  "Periods" link, its name at 18 px, its fields, and its own Cancel and Save at the form's width.
  Changing tabs keeps it open as typed. Its Periods link, its Cancel, Cancel on any other tab of the
  department and leaving the department ask first when it has unsaved changes, an exception to
  Cancel's rule under "Unsaved changes". After a new period is saved, Calendar opens so its hours
  can be set; when the department has unsaved changes, the list of periods opens instead and those
  changes are kept. A floating red box over either list never covers the tabs, and is never drawn
  over by them where it stops below them; on the wide Floor plans table it scrolls away with the
  list. Owner, 27 Dec 2026 21:29, round 7; what asks first is the drawing's proposal, and Cancel on
  the other tabs, where a saved period leads and the red box's place are lane P's reads, not owner
  decisions. A person who may only look has these two tabs alone, with no Add, no ⋮ and rows that do
  not open; each row of their Departments list ends with a › under a blank heading (lane P's
  drawing, not an owner decision) (A2523).
- **Setup notes on Departments, at every width:** a department's notes stand under its name in the
  list, a zone's under its row on the department's Details; an amber dot, then a sentence with a teal
  link to the fix. "Set up the tax-agency description" is the one note that is a link as a whole,
  level with its dot and about 25 px tall: a plain click opens the department at its description,
  and a new tab opens the department's Details (A2221, #6733; the
  watcher, 21 Dec 2026 22:59; inside the owner's real-links decision of 4 Dec 2026).
- **Owner decision:** 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Extras and Options on a phone:** the list's name, with Active or Disabled at the end, then grey
  details joined by " · ": the products or options it offers, then "Used by:" and the product count,
  or "Not used". An extras list with no products starts at its use. The count is a small teal
  underlined link that opens the window listing those products. It stays on one line with its label
  and can be pressed over about 27 px, from 4 px above its words to 8 px below, one of the small
  targets listed in `docs/developers/design-system.md`.
- **Decision, Extras and Options:** the owner's phone rows of 7 Dec 2026, above; the count's size, the watcher, 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Menus and Set menus on a phone:** a menu is its name, with its state at the end, then grey
  details joined by " · ": when it was published, "Main menu:" and "Staff menus:" with their periods,
  and "Online:" with its address. "Unpublished changes" (amber dot) and the price clashes (red dot)
  are links on a line below, side by side where they fit, about 31 px tall. A set menu is its name,
  with its price at the end, then "Offered on:" and its menus, or "Not on any menu". The period,
  online and menu links are as tall as their text. Both sizes are listed in
  `docs/developers/design-system.md`.
- **Owner decision:** 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **A phone list's toolbar and card:** a list drawn one row per item has no column chooser; Filters and Search share one line, and column choices stay in the wide table. Every list's card lines up with its toolbar's left and right edges.
- **Owner decision:** 8 Dec 2026, inside phone rows' approval of 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **Opened from a product:** an attached Extra or Option list, and an option opened from a product, have no address under the product. A new tab (Ctrl or Cmd click, or a middle click) opens the list or option on its own page in Extras or Options; a plain click still opens it in place over the product. This is the one exception to "a row that opens an item is a link to that item's address".
- **Decision:** the watcher, 7 Dec 2026, inside the owner's ask of 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` §1) ([receipts](docs/developers/design-decisions.md#list-rows)).

### A bill's payments (till)

- **Rows:** every payment, kept tip and refund is one `wt-menu-row` in its own border, oldest first, 8 px apart: what happened at 16, then in the row's small text the day and time and "by" the person. A payment the guest made without staff shows the day and time alone. The right column holds only money that moved, and always adds up to Paid: received with no sign, returned with the minus sign. Money that has not moved is in the words: "€4.00 kept as tip" («4,00 € de propina»), "Refund of €5.00 to card 4242", "Card · €7.00". Between the words and the time, "Waiting for the card provider" («Esperando al proveedor de pagos») is amber; a refund's "Did not go through" («No se completó») and a card payment's "Declined" («Rechazado») or "Failed" («Fallido») are red. A kept tip given back reads "Tip refunded in cash", "Tip refunded to card 3721" or "Tip refunded outside Waitron" («Propina devuelta fuera de Waitron»); other money, "Refunded in cash", "Refunded to card 3721" or "Refunded outside Waitron" («Devuelto fuera de Waitron»). A tip given while paying is a line of its own, "Includes €1.00 tip". Icons: cash, card, a calendar for a booking payment, a check for a kept tip, undo for a refund, a clock while waiting. In View payments and Pay a row's own button sits under its words, 44 px tall. When staff may count an unanswered card as paid, "No answer" («Sin respuesta») stands in amber under the time, with Check again and Count as paid side by side below it, 44 px tall and 8 px in from the border at the sides and below. On the Dashboard a cash refund's row also names its drawer (A closed bill's money).
- **Totals:** Total, Discount, Tip, Paid and, while a card payment waits, Card payment in progress, at 14; then Overpaid or Still to pay at 22 under a line, only when there is an amount. A table's **Pay** names the same amount as Still to pay; when waiting cards cover the rest, it reads "Pay" with no amount and still opens the waiting payment. While the amount of the bill on screen is not yet known (Buttons), "Still to pay at this table", when it shows, keeps its words with no amount. "Still to pay at this table", another bill's row in the bill switcher and the next bill on the Paid screen name what that bill's Pay names: its saved unsent dishes counted, whether the table's other bills are paid or not, and waiting card payments left out. When waiting cards take all of a bill, its row says "Card payment in progress" («Pago con tarjeta en curso») in the amount's place, in the same grey as "Paid"; the words may wrap beside a long name, an amount of money never does. The row stays blank while the bill holds unsent dishes with no price yet. Such a bill does not count towards "Still to pay at this table". A reopened bill whose money is right says "Reopened" («Reabierta») in the amount's place, in the same grey, at once and for everybody; at a table, the ⋮ menu's heading says it too, in the heading's own colour ("Bill 1 · Reopened"). (The heading: lane P, 27 Dec 2026 20:35, not an owner decision; A2531.) When money is owed or overpaid, or the bill holds unsent dishes the box could not price, its row reads as any other bill's. The Paid screen offers the first bill that still has an amount to pay; it offers one whose waiting cards take all of it only when there is no other, and then has no "Still to pay on {table}" line. The table's amount on the floor map and list still counts waiting cards (A2311, #6951; the watcher, 23 Dec 2026 10:19 and 14:24; not an owner decision). **Discount** («Descuento») shows only on a reopened bill whose earlier refunds lower what is owed: one line with their sum, "−€10.00", while each refund keeps its own row. Tip shows no name. It is left out when the bill never had a tip and on a cancelled bill, whose Overpaid already includes it, and reads €0.00 once a tip has all gone back. Paid includes a card tip, and is the same amount on the table and in every list. The Paid screen after a counted card is declined or pays less keeps its own full-width lines, all at 14.
- **Where:** `billPayBalance` (`packages/ui/src/bill-money/balance.ts`) and `paymentHistory` (`packages/ui/src/bill-money/history.ts`) in Bills' Tip and Overpaid windows, under a closed receipt and in the Dashboard's View details; `paymentsList` in View payments and Pay. The table and a Counter order show the same totals. View payments shows as soon as a bill has a payment. The part-paid screen, an equal share with no other payments, and the Counter show only the unanswered card (`pendingRows`), in the same words while it waits, without the time or person. When a closed receipt is opened from a payment on Bills, that payment is scrolled into view with a 2 px outline in the main teal, and a screen reader hears it as the current one. A payment that was not received has no row there, so nothing is outlined. (Lane P's drawing A2540, #7717; not an owner decision.)
- **Paid from a guest's phone:** guests cannot pay a table's bill from their phones yet; the till is ready for it. While one pays, the row reads "Card · €20.00" and, in amber, "Being paid online" («Pago en línea en curso») in place of "Waiting for the card provider", in View payments, Pay and the short list. Under the words is **Cancel payment** («Cancelar cobro»), outlined, 44 px tall, with no Check again. It shows on any device that takes payments, a cash-only till too, and asks nothing first. After the press the amber line reads "Stop requested. Checking the payment…" («Cancelación solicitada. Comprobando el cobro…») on every till, and the button goes until the payment ends. Keyboard focus moves to that line, with no ring. If the request fails, the red line says "The box did not answer." or "The payment could not be cancelled."; it goes once the request shows as saved or the payment ends. While the payment holds everything still owed, Pay's ways to pay are Unavailable (Buttons) with no standing red line; a tap says "This bill is being paid online." («Esta cuenta se está pagando en línea.»). When the payment settles the bill, Pay closes with no Paid screen, because this till took no money, and View payments stays open with the payment received. The totals keep "Card payment in progress".
- **Owner decision, paid from a phone:** the design, so that a waiter can take cash instead, 22 Dec 2026 (`2026-12-22-online-ordering-design.md` §6); going back to the table with no Paid screen, and Cancel payment on any device that takes payments, 24 Dec 2026 09:45, "Yes, land it (Recommended)" (desk `done/20261224-0426-i-7031-table-pays-by-phone.md`). The words after the press and the red lines for a failed request are not owner decisions (A2277, #7031).
- **Owner decision:** 22 Dec 2026, "I think that all transactions should be listed", and "Listed transactions should include kept-as-tip and by whom. The summary line can include the total tip without who kept it"; the drawings the same day, "Yes, build it (Recommended)"; the word Discount, recorded 23 Dec 2026, "Just Discount, or a total discount". One row for each act, the Discount line itself and the table's Tip line are the watcher's, 22 Dec 2026, not owner decisions (A2257, #6828).

### Button row and pinned footer

- **Use:** `wt-form-actions` for a form or a dialog, on the dashboard and on the till: Cancel at the left, then any Delete, the main action alone at the right; it stays at the bottom of whatever scrolls (except on first setup's Review in Prepare and Live, where it follows the tick for error reports) and, while held there, draws a line along its top, in Chromium and in WebKit (the till's iPhone and iPad) alike, above the red line when one shows. In a Delete window whose buttons do not fit on one line, Cancel stays at the left of the first line. The others wrap in their order (the second choice, then Delete), each at its own width with its right edge level (lane P's read, 28 Dec 2026; D780, #7598; not an owner decision). The row's buttons are 52 px tall with 16 px labels on the till, and 44 and 14 on the dashboard and in setup; a link in the row keeps its own size. On the till every window's buttons sit on `wt-form-actions`, 52 px with 16 px labels: Cancel, Back or Close at the window's left content edge, the main action at its right edge, each at its own width. A window whose only button is Cancel or Close puts it at the left edge (Join with, Held orders, the card reader picker, device Settings, adding a spare table, the About sheet, Bills' window when Close is its only button, View payments). The receipt language and diet filter windows put Cancelar (or Cerrar) at the left and the main action (Elegir, Borrar todos) at the right. Late send's row reads Cancelar at the left, then Quitarlo, Enviar el resto and the agreement at the right. The three-choice merge window puts No juntar at the left and both "Facturar a …" choices at the right; the Keep or Discard question puts No mover (or No juntar) at the left, and Mantener and Descartar at the right, only Descartar teal. In both, a choice that does not fit goes alone under the others, its right edge level, and the window stacks only on an upright phone, the cancelling button on top. The "Where should these dishes be made?" window opens with no red instruction line; Continue stays disabled until every dish has a station. On an upright phone (up to 640 px wide), a till window whose buttons would not fit side by side sets `stacked`: each button takes a full-width row, Cancel or Close on top and the main action at the bottom (Bills, a booking opened from it, Cancel credit, Defer payment, the time window, unsaved changes, Report a problem while it has three buttons, Late send, the different-people question, the two-choice invoice question, the email window that closes a bill, and the floor's waiting window when Leave here shows). The Dashboard's Report a problem stacks the same way. On a phone held sideways the time window keeps its buttons in a row, so they do not cover the two times. Where the time window's choices do not fit on one line (from 641 to about 710 px wide), Close stays at the left of the first line and the other choices gather at the right, the one that wraps alone under them with its right edge level. In Department transfers, Accept transfer and Decline transfer are two outlined buttons at the left under the tab they answer, 8 px apart, with Refresh current tab 8 px below them. All three have the same height and lettering, 52 px and 16 px, and scroll with the tab. On a phone they stack one per line (lane H's A2240; one size on the watcher's word, 22 Dec 2026 05:36, after lane P's read 1, #6771; not an owner decision). The foot of a till's full-screen panel or order screen: `wt-foot-button-bar`: 52 px buttons, the main one teal, side by side on the order screen (Menu, Pay, Send on a phone; Pay, Send on a tablet or till, where the menu is always on screen; a Counter order's foot is the same, with no Park (owner, 13 Dec 2026, A2043); the Counter's list has New order alone, where Pay sits; once every bill with dishes is paid in full and closed, and nothing waits to be sent, Finish table takes Pay and Send's place, alone in the foot at every width, until a dish is added; an open bill with nothing left to pay shows its closing buttons instead (Closing a bill with nothing left to pay)), stacked on Pay, on Paid and in the till's Refund window with the main one on top, a lesser way as a link under the stack. On a phone held sideways, the buttons on Pay, on Paid and where a refund ends sit side by side with the main one last, at the right, and Pay's links, "Other card machine" and "Defer payment" where offered, sit at the right end of that row: one link takes a third of Pay's foot and two links share half (as built in #6880, not an owner decision). Upright, the two links sit side by side under the buttons. Where Defer payment cannot be used yet, it stays a greyed button in the page with its reason (approved drawings `d1-pay-*`; owner, 22 Dec 2026 08:52, "Yes, build them (Recommended)"; the greyed button's place is not an owner decision). A red refusal line sits above the buttons; on Pay held sideways it has its own row across the whole foot. On the clock-in prompt, Close the drawer, Give back and a waiter's float, the foot's line spans the screen and its buttons sit in a centred column: 400 px on the clock-in prompt (`h8`), the window's width on the others; on a narrower screen the sides stay 16 px (`--wt-foot-content-max-width`, #6002). On the Dashboard, View details stacks its five foot buttons up to 48 rem wide, each the full width, 8px apart, Close on top (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision). `wt-full-screen-panel` keeps header and footer in view.
- **Equal answers (Dashboard):** a dialog that asks one question with two or more equal answers, and no main action, lists them under its sentences in its body. Each answer is an outlined `wt-button` on its own line, the dialog's full width, 8 px apart, in the order set for that question (Bookings' No-show and Cancel: Keep, then Refund €40.00…). Nothing is teal. The foot holds only Back («Volver»; Galician «Atrás», Catalan «Enrere», Valencian «Arrere») at the left, at every width. A refusal is the red line in the foot, above Back, with every answer kept. The dialog is `wt-modal size="compact"`, 480 px wide. With only one answer, the normal row stays: Back at the left and that answer teal at the right. Dialogs with one main action keep the row above. On the till, the refusal at Take off draws Keep the difference and Refund the difference the same way, both outlined, with Stop under them in the foot; when the bill owes nothing, it offers Stop alone (lane P's read and #7439's review, not owner decisions; A2395).
- **Owner decision, equal answers:** 20 Dec 2026 21:07, "Stack, use Back (Recommended)", and "outlined when 2+", the same day; built in #6482 ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).
- **Owner decision:** 16 Oct 2026 and 14 Nov 2026 (`docs/developers/design-system.md` Forms); till foot, 26 Nov 2026, the till spec §14.2; the order screen's foot at every width, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §10); the Counter's foot, 9 Dec 2026 (`2026-12-09-counter-on-the-new-order-column-design.md` §3, §4.2); sideways Paid, 8 Dec 2026, frame C (below); sideways Pay, the watcher's decision of 8 Dec 2026, not the owner's ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).
- **Decision, a till window's buttons:** `till/` `cb`, `ce` (27 Nov 2026) draw the 52 px foot buttons of a full-screen panel; `mockups/2026-12-09-check-your-times/` `h2` (11 Dec 2026) draws a window's pair, Cancel at the left edge and the main action at the right at their own widths, and on an upright phone the stacked pair, Cancel on top, both full width. Applied by the watcher's items A2027 (#5904) and A2032 (#5929); the windows each moved, the lone Cancel at the left, Late send's stack and the merge window's layout follow the watcher's rulings and lane P's reads, not the owner's ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)). A choice sheet (copied bill, check the discount) asks one question, lists its answers as full-width buttons with the main answer first, and offers a small way back underneath. A till window with a confirm pair follows h2, with Cancel on top when stacked on an upright phone. A sheet that opens a choice onto a keypad (the changed dish) keeps its drawn order, with Confirm last. No sheet is reordered to match a window (watcher, 17 Dec 2026 02:20, A1975, #6282; not an owner decision).
- **The Keep or Discard question (till):** when moved or merged dishes carry a share of their old bill's whole-bill discount into a bill with a percentage off the whole bill, a `wt-dialog` asks: the heading "Original discounts", the statement "One or more items from Bill 1 are discounted, but Bill 2 has 10% off the whole bill already.", then "Keep or Discard the original discounts?" on its own line. Closing it moves nothing. No frame drew it.
- **Owner decision:** when to ask, the statement and question, and Discard in teal, 20 Dec 2026 20:08 (A1950). The heading, the visible cancelling button and building it without a drawing are the watcher's, 21 Dec 2026 07:40, not the owner's; built in #6685.
- **Which side a phone opens:** a bill with no dishes opens on Menu; one with dishes, sent or not, opens on Order.
- **Owner decision:** A1981; Finish table in the paid foot, the order screen spec of 9 Dec 2026 §2, its place alone on a wide till the watcher's, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).
- **A table finished or freed on another device (till):** an order left on screen goes to Tables by itself, on a phone and on a wide till, with no message, and stays there; opening the table again shows what is on it now. It also goes to Tables when somebody else moves the guests to another table. It waits while Pay, the Finish table sheet, Close without paying, a refund window or Split a table is open on this device, while "Receipt could not print." shows after Close without paying, while this device's own move, join, split or merge is being saved, and while the order holds a dish not sent or not saved, which never vanishes. When Pay, a refund window or that print warning closes, the till checks the last floor answer at once; after any other wait it goes the next time the till reads the tables. It opens the table's new bill instead only when that bill was reopened from the one on screen.
- **Decision:** the watcher, 27 Dec 2026 08:24, 08:50, 09:18 and 09:36 (A2500, #7486 and #7492); the waits for this device's own windows, lane P's reads 1 and 2. Not owner decisions.
- **Closing a bill with nothing left to pay (till):** a payment, a refund or Keep as tip closes a
  bill by itself. When an open bill with dishes owes nothing and no dish is in the basket (a
  pay-first counter does not wait: Counter entry), "Print receipt" («Imprimir ticket») takes
  Pay's place, teal, at the left, and "Email receipt" («Enviar por correo») stands beside
  it, outlined. Either one closes the bill; Finish table closes such a bill too (Overpaid bills
  entry). When the bill will close as a full invoice they say "Print invoice" («Imprimir factura»)
  and "Email invoice" («Enviar factura»), Pay's words. On a pay-first counter they also send the
  dishes, with the same words. The buttons do not show while a card payment or a refund is under way, on a reopened Counter order, or on a €0.00 bill that holds only a tip. A change staff make (a discount, Free, a cancel, an edit, a move, a save or a send) never closes a bill, first or reopened, even when it leaves nothing to pay: the bill stays open with its closing buttons, and a reopened Counter order keeps Pay. Changing a reopened bill's customer still closes it and files at once, until A2369's PR 3.
  - **Allergies not answered:** when closing would send a dish to the kitchen and the table has no
    answer, either button, and Finish table, asks the allergy question first, as Pay does. The answer
    carries on with the close; Cancel leaves the bill open.
  - **The email window's** main button repeats the button pressed: "Email receipt" or "Email invoice", or on a reopened bill "Email corrected receipt" or "Email corrected invoice". On an upright phone its buttons
    stack, Cancel on top. A refused close stays in that window, on its red line. On a till that may
    not take orders, at a table or at the Counter, a full invoice saved for email goes to its saved
    address with no window, and the box above the buttons shows that address (not an owner decision;
    #7195, #7226).
  - **May print, no printer assigned:** the same two buttons, and nothing by them about the printer;
    the wide till's amber "No receipt printer" stays above the menu. Pressing print closes the bill.
    Customer document then says "Bill closed." («Cuenta cerrada.»), with "No receipt printer is
    assigned to this device." on the red line, then "Receipt printer: None", which opens the list of
    printers, "Send by email" under it, and Done. Once a printer is picked the red line goes and
    "Print on Barra" stands between the two. The window has no Receipt or Full invoice choice and no
    closing sentence, and its email step keeps the button Send.
  - **May not print:** for a receipt, "Email receipt" alone, teal, full width, and no amber "No
    receipt printer" on a wide till. **Neither way:** "The receipt cannot be printed or emailed."
    above "Close bill" («Cerrar cuenta») alone.
  - **Open drawer in the window a bill closed with no payment opens:** it stands at the right of the
    receipt printer's controls, level with their top. Those controls keep at least 352 px of height,
    so it stays in place when the printer changes or its list opens; a short answer leaves empty
    space above Done. The window keeps its top edge when the printer changes, and a longer message
    scrolls inside it (A1799, #7262; not an owner decision).
  - **A full invoice, at a table and at the Counter:** when the bill will close as a full invoice,
    Pay's box, "Full invoice · Acme SL" with Change, stands above the closing buttons at every
    width, with "Receipt instead" under it where the bill may have a receipt. The box starts 10 px
    under the foot's line, and Receipt instead's tap area ends 16 px above the buttons or the red
    line, which comes between the two. Without Receipt instead, the box ends 16 px above them. While
    the buttons are grey, Change and Receipt instead fade to half. At a table they stay grey after
    Change or Receipt instead until the bill has been read again, and the customer's page then
    offers Receipt instead only where the box does. A till that may not take orders shows the
    customer without Change or Receipt instead, and only the button for the way already saved. At
    the Counter, free dishes not sent, outside a set menu, close with a receipt and show no box.
  - **After the close** no window opens when the document could go. When the email fails, or a full
    invoice did not go to the address typed, Customer document opens with "Receipt not sent" or
    "Full invoice not delivered"; on a till that may not print, that is the red line on the order. A
    receipt this till cannot print and nobody sends is listed under Alerts; one it can print, the
    box prints by itself about ten minutes later.
  - **A reopened bill, at a table:** with nothing left to pay, also when every dish was cancelled, "Print corrected receipt" («Imprimir ticket corregido») and "Email corrected receipt" («Enviar ticket corregido») stand in the same places. For a full invoice they say "Print corrected invoice" («Imprimir factura corregida») and "Email corrected invoice" («Enviar factura corregida»), with no Full invoice box above them. A bill that is as it was last closed has "Close, no changes" («Cerrar sin cambios») alone, teal, full width, and files nothing. Any till that takes orders may press them; Finish table closes such a bill too. At a table that pays first, a free dish not sent shows "Pay and send €0.00" first, as on a first bill: it sends the dish, files nothing and opens no payment window, and these buttons follow.
    - The email window opens with the address the last receipt was emailed to, when this person may see it, ready to send.
    - The box prints or emails the correction itself. When no printer took it, Customer document opens as for a first bill and prints the correction on the printer picked; one nobody sends is listed under Alerts. Its email button and window say "Send by email", never "a copy", and nothing there speaks of the earlier receipt.
    - When the correction did not go the way pressed, Customer document opens and says only that. Email pressed, and the box printed it, or another till had just emailed it to another address: "Receipt not sent" («Ticket sin enviar»), or "Invoice correction not delivered" («Corrección de factura no entregada»), with no print button, and with Send by email only when the box can email. Print pressed, and another till had just emailed it: "Not printed" («Sin imprimir»), with the print button, and with Send by email only when the box can email. The window does not say where the correction went. A person who may not see the guest's address is not told that it went to another one. On a till that may not print, the words for Email are the red line on the order.
    - On a till that may not print, the email button stands alone. With neither way, "The receipt cannot be printed or emailed." stands above "Close bill".
    - (Drawings `mockups/2026-12-24-a2369-close-button/` `2`, `2b` and `2c`: owner, 24 Dec 2026 15:59, "Yes, as drawn (Recommended)". Not owner decisions: who may press, and Close, no changes for a bill that is as it was, the watcher, 27 Dec 2026 08:08; the rest, lane N's build and lane P's reads; A2369.)
- **Owner decision:** 24 Dec 2026 15:59, the drawings, "Yes, as drawn (Recommended)"; with no
  printer, "Do as we do elsewhere, allow the user to proceed and add an alert." A change never closes a bill, first or reopened: owner, 24 Dec 2026, "yes" (`~/waitron-campaign-shared/edits-never-close-20261224/decision.md`). (`mockups/2026-12-24-a2369-close-button/` `1` to `1e`; all but `1e` were redrawn after that
  answer, for the new words and the no-printer window). "Print receipt" and "Email receipt"
  everywhere, in place of the words in those drawings, and sending with the same words on a
  pay-first counter: 26 Dec 2026 12:41, "yes to 1 and 2 and 4"
  (`desk/done/20261226-0842-n-7278-changes-never-close.md`; #7278). "Print invoice" and "Email
  invoice" (26 Dec 2026 14:33) and the allergy question (27 Dec 2026 04:22) are the watcher's. The
  Counter's buttons and "Close bill" were shown as built, 25 Dec 2026 09:50; the owner's one change, "Show the invoice
  first" (`desk/done/20261225-0143-n-7156-closing-buttons.md`; A2369, #7156), is "A full invoice, at
  a table and at the Counter" above. They approved it from pictures of the build, "Yes, land it
  (Recommended)" both times: the Counter's, 25 Dec 2026 14:31
  (`desk/done/20261225-1357-n-7195-invoice-first.md`; #7195), and a table's, 25 Dec 2026 22:10
  (`desk/done/20261225-2113-n-7226-table-full-invoice.md`; #7226). Its distances, the fading and
  what a till that may not take orders shows are lane N's and lane P's. "Bill closed." and the
  choice of window are not owner decisions.
- **Paid's foot is buttons only:** "Print payment slip" is `wt-button variant="link"` in the result, centred under the receipt line (under the red receipt link when the receipt could not print), on Paid, Split equally and Items Paid, at every size: upright, sideways, full screen and in the Counter's docked pane (`apps/till/src/widgets/paid-screen.ts`). Once the slip is sent, the same place shows a muted line in its stead. A slip that could not print is said on the refusal line above the buttons, and the link stays.
- **How a refund ends (the till's Refund window):** one layout, `refundResult`, `resultTitle` and `refundFoot` (`apps/till/src/widgets/give-back-result.ts`): the title (Refunded, Partly refunded, Refund waiting, Refund failed or Refund cancelled); Paid's green mark only when all the money went back and the refund is recorded; one large centred line with the amount and, where known, how it went back; muted lines under it, with a cash instruction and "The refund could not be recorded." in the normal text colour, and so is "SumUp shows €4.00 already refunded." when a refund under way ends with money left that SumUp had already returned: the large line is what was refunded here, the title stays Partly refunded, and the sentence is said once (lane P's read; not an owner decision; A2392, #7206); the buttons in the pinned foot. They are "Back to the receipt" (main) and "Bills"; while money still waits, "Check again" or "Refund the rest" (main), then "Back to the receipt". Never "Done". A refund given in two steps shows its total; the earlier part has a muted line of its own only when that line can say how the money went back. When the box answers that it had already paid a cash part the till sent again, the cash instruction is a check, "Check that the customer has their €4.00 in cash." («Comprueba que el cliente ha recibido 4,00 € en efectivo.»), because the customer may already have it. Cash given afterwards in the same window still says "Give the customer €4.00 in cash." A tip or an overpayment given back from Bills does the same; when it goes back in several parts, the cash paid now and the cash already paid are added up separately, each on its own line (the watcher, 25 Dec 2026 15:03, 15:26 and 18:37; the other words, lane P; not an owner decision; A2392, #7206, #7219; A2411, #7225). A refusal is the red line above the buttons. When the box did not queue the corrected receipt, or its print failed, the red line says "Receipt could not print" («No se pudo imprimir el ticket»), on whichever till shows the filed correction (`filingReceiptNote`, `apps/till/src/screens/receipt-printer-note.ts`). The same goes for a booking advance's credit filed with it. When the box queued nothing for a correction this device filed and the device's printer settings explain why, the line gives that reason instead: "No receipt printer is available to this device." when it has no receipt printer to choose, "No receipt printer is assigned to this device." when printers are offered but none is assigned, and the till's switched-off sentence when its printer is off. There is no line while the print is queued, printing or printed, or when the receipt was emailed and that email has not failed. When the box does not answer a refund, "The box did not answer, so it is not known whether the refund went through. The same refund is never made twice." is the red line above Send again, in the Refund window and in Refund under way, and the body still shows the refund being sent. When staff open a refund that has ended while the answer to its last part was lost, and the box still does not answer, it is drawn that way too: titled Refund, the lost amount and how it was going back, that red line, then Send again with Close under it, and no "refunded so far", Check again or Refund button. There the red line is hidden while Send again is busy (lane P's read; not an owner decision; A2392, #7206). The result draws no focus ring. The Refund window's other steps also keep their main buttons in the pinned foot, except the notice that a receipt could not be read and an open refund's own list of choices, which stays in the page; there "Stop here" is never teal, and Send again, when shown, is the one main button. Bills' Tip window uses the same ending above the bill's own lines, with Close in place of Back to the receipt and Bills; its red line sits 16px under the window's last line or button, and in its Refund method step in the foot, above Refund (built in #6756; not an owner decision).
- **Owner decision:** 12 Dec 2026 12:16, "the "done" buttons seem to float in the middle of nowhere" (desk `done/20261212-0436-l-5780-refund-done.md`); the printer sentence as the red line, 13 Dec 2026 16:25 (desk `done/20261212-2130-l-a2011-pay-no-printer.md`); "assigned", as the till says elsewhere, 14 Dec 2026 11:37 (desk `done/20261214-0317-l-a2011-printer-wording.md`); landed 14 Dec 2026 14:59 (desk `done/20261214-0618-l-a2011-5780-land.md`), #5780; "Receipt could not print" from the box's own print result, 21 Dec 2026 23:28, "Land it" (desk `done/20261221-2311-l-a2011-3b-print-line.md`), #6718.
- **Owner decision:** 8 Dec 2026, frame C; the failed slip on the refusal line, 8 Dec 2026 ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).

### Pop-ups, sheets and dialogs

- **Use:** pop-ups: `wt-row-actions`, `popupSurfaceStyles`, `popupPlacement`; the dashboard uses pop-ups at every width. Till sheets: `wt-step-sheet` (also behind `wt-row-actions bottom-sheet`): rows edge to edge, no line under the last row, nothing in its header that its rows already say; More and the phone's Menu stop at the till's bar, and every other sheet over an order covers it (The till's bar and its More sheet); on a tablet or till, a sheet from the order screen opens inside the order column and leaves the menu as it is. Dialogs: `wt-dialog`; `wt-modal` for a form. A name or a date under a dialog's title (Fix my hours' day, on the till and the dashboard; the kitchen's Columns board) is its subtitle (`description-subtitle`): muted, 14 px, 2 px under the title and 20 px above the content. A sentence there keeps the ordinary ink, with 12 px above and below. A dialog's title, content and buttons share one left and one right edge; Custom item beside the menu keeps 24 px on every side, and its contents scroll above its buttons when they do not fit. A saved thing is deleted only after `wt-delete-dialog` asks; an unsaved one goes at once with Undo. While a zone, department, product or image cannot be deleted, its window lists why and leaves out the irreversible warning ("This can't be undone."), which returns once nothing blocks it (zones and departments: the watcher, 20 Dec 2026 01:39, A2109, #6486; not an owner decision). A product's window asks the box as it opens: until the answer comes it shows "Checking…" («Comprobando…») with Delete greyed, and when the product cannot be deleted it shows only the reason, without What changes. For several ticked products with no folder among them it does the same, waiting with "Checking what this affects…" («Comprobando a qué afecta…»), and when only some are held the reason names those (the watcher, 27 Dec 2026 15:52 and 16:12, A2535, #7540; not an owner decision). Turning off remote access, turning the Dashboard outside the restaurant on or off, stopping Cloud access and answering an owner recovery request, on Cloud services, use the compact dialog with the shared button row: Cancel at the left, the main action at the right, red for stopping Cloud access and for refusing a recovery (A2305, #6939; not an owner decision; Stop Cloud access as drawn in A2461, owner, 26 Dec 2026 22:59).
- **A window's further step:** a till window or sheet that moves to a second step inside itself (Fix my hours from a till-use card, the allergy sheet at the table, in a table bill's Pay and at Counter Pay) draws a back arrow before its title in the heading row: icon only, in the link colour, its name spoken and not shown (`wt-dialog` `back-label`, `wt-step-sheet` `heading-back`), with the subtitle lined up under the title's text. It returns to the step before with nothing sent, is disabled while a request is being sent, and the window never opens with focus on it.
- **Unsaved changes:** Close, Back, Skip, Escape or moving elsewhere asks before unsaved changes are thrown away ("Discard unsaved changes?", with Keep editing and Discard changes). Cancel throws them away without asking (no owner decision recorded). Sign-in screens never ask (owner, 11 Oct 2026, A499).
- **A Delete window's words:** its title is "Delete <name>?" («¿Eliminar <name>?», Catalan and Valencian «Vols eliminar <name>?»), and the name is not repeated under it. It leaves out what obviously goes with the thing, such as a zone's own settings, and says what a person may not expect, above all what changes for something else, such as dishes that will go to another prep station (owner, 28 Dec 2026 02:33: "when you delete the zone and everything about the zone stops working, that's kind of obvious. When you delete something that has unintended consequences, like changing the routing of dishes that were once prepared in a prep station and now go to a different one, that can be useful."; the zone is the first case, A2523). Windows built before that day keep their lists (owner, 28 Dec 2026 02:32: "Only the zone"); new and redrawn ones follow this. When it cannot be deleted, it says only why. When it can, it says "This can't be undone." («Esta acción no se puede deshacer.», Catalan «Aquesta acció no es pot desfer.», Valencian «Esta acció no es pot desfer.») in bold (owner, 2 Dec 2026, one-of-each spec, Round 11). Any other closing line goes just before that, in normal weight. The image library's "Delete this photo?" keeps its photo and name.
- **Owner decision:** frames `h2g` and `h2h` of `mockups/2026-12-09-check-your-times/`, approved 11 Dec 2026 ("Approve; yes to 9 (Recommended)", desk `done/20261211-1817-b-a1979-drawings.md`). The arrow is lane P's read 8 within that approval. Built in #5984.
- **Account settings is one window:** Edit swaps Your details' rows for the form under the same title and tabs, never in a second window, and Cancel and Save take the place of Close and Edit in the window's foot. A refused save's message sits in that foot, above the buttons; the privacy notice, where the venue has one, stays above the foot. The window's top edge, title and tabs stay in place when the tab changes or Edit opens; only the bottom edge moves. Changing tab with unsaved edits asks first. Its smaller forms, such as Change PIN, open in their own window with their own foot. (Frames `d2`, `d2b`, `d3` of `mockups/2026-12-11-a2010-account-section/`, owner, 11 Dec 2026; the unsaved-edits question, and the refusal in the foot, the watcher, 16 Dec 2026; built in #6169.)
- **After Reset this box is accepted (Dashboard):** the window keeps its title and says "The box is restarting. Setup will open when it is ready.", with no button. After a minute it says only "The box is taking longer than expected." («El servidor tarda más de lo previsto.»), with no link. The page goes on asking the box with no time limit, and Setup opens by itself; on the box's own screen the page with the setup address opens instead. On a phone or computer, Close appears after that minute, alone at the left of the foot, and closing ends the checks. The box's own screen never shows a button there. (No frame. The watcher, 27 Dec 2026 09:02, 09:42, 10:06 and 10:18; A2481, #7498; not an owner decision.)
- **Setting up an authenticator app:** directly under the sentence that asks for the app, one muted line: "No app yet? Google Authenticator: App Store · Google Play" («¿Aún no tienes una? Google Authenticator: App Store · Google Play»). Any authenticator app works, so no words say Google's is required. The two links stay together, on a line of their own where they do not fit, each at least 44 px tall. They open a new tab, because the key is lost if the page is left, and say so in their spoken names; they have no new-tab icon. A key lasts 15 minutes, and the time is not shown. On the Dashboard, a code sent after that gets the red line "This setup has expired." («Esta configuración ha caducado.») above the window's buttons, with no field marked; Cancel goes back to Account settings, where Set up on the Sign-in tab gives a new key. A wrong code before then is still the field's own error. Waitron Cloud has the same line wherever an app is set up, and allows the same 15 minutes (Cloud #1766); its live service keeps five until its own setting is changed. (The links: owner, 25 Dec 2026, 11:31, "we should link to Google Authenticator app on both app stores." The line as pictured, the Dashboard's 15 minutes and its expired sentence: owner, 25 Dec 2026, 14:49, "Yes, land both (Recommended)", `desk/done/20261225-1448-b-7199-d773-authenticator.md`; #7199. Leaving out the icon is lane P's, not an owner decision.)
- **A till sheet's surface:** the surface colour (white, or dark in the dark theme), solid, with a 1px `--wt-color-border` line over its top and down its sides. A wide panel not joined to the bar, and a centred window, have the line on all four sides.
- **Grab bar and shadow:** a sheet that rises from the bottom has a grab bar at every width, 10px under its line (`--wt-menu-sheet-handle-gap`), and the till sheet shadow. A wide panel joined to the bar has that shadow and no grab bar. A wide panel placed by its button or row, and a centred window, have Shadow 2 and no grab bar.
- **Behind a till sheet:** the screen is frosted, not dimmed (Elevation & Depth, Frost). On a tablet or till, a sheet opened from the order column frosts that column only; the menu and the line between them stay clear, and the shadow of a sheet inside the column stops at that line. The reader-and-printer sheet opened from the centred Refund window frosts the whole screen.
- **What this covers:** every `wt-step-sheet`, every `wt-row-actions bottom-sheet`, the phone's Menu, and the three windows that rise from the bottom: clocking out, a manager's PIN where it rises, and a dish's options beside the order column. On a tablet or till, Finish, Handed over and Refund for an overpaid bill stay centred and frost the whole screen. There too, an approver's PIN window opened over a discount question is an ordinary window: centred in the order column, with the scrim over the whole screen.
- **Owner decision, a till sheet's look:** 9 Dec 2026; the drawings, 10 Dec 2026 (A1975). The three rising windows and the approver's PIN window: the watcher, 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#pop-ups-sheets-and-dialogs)).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 1 (sheets are the till's only; panel continuous with the bar) and Round 11 (delete asks; Undo for unsaved); the last row, the header and the order column, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §3, §10) ([receipts](docs/developers/design-decisions.md#pop-ups-sheets-and-dialogs)).

### Tables and their filters

- **Use:** `wt-data-table` for every list and report: white rounded card, small grey headings, lines between rows, a bold Total row under a dark line. A column of numbers or money takes the table's `numeric: true` column option: heading and figures on the right, even-width digits (Products, Set menus and Menu Structure's Price; Orders' Total and Still owed; the Adjustment report, Invoices). Filters live in its Filters panel; each chosen one shows as a tag with ✕ and Clear all. A date filter is the one exception: `wt-date-range-filter`, its own chip at the front of the toolbar, naming the range and listing ready-made ranges and From / To; every other filter goes in the Filters panel, never beside it as a chip (`mockups/2026-12-02-report-tables/option-filters-A.png`). Every dashboard table shows its configured toolbar at every list size, including zero rows. Filters sits at the left, Search comes next, and the column chooser sits at the right; a phone list drawn one row per item drops the chooser (see List rows). The number of filters in use sits inside the Filters button, beside the funnel, in every table with the shared Filters button. Till one-choice filters: `choiceChip`.
- **While it scrolls:** when a table scrolls sideways, its ⋮ column stays in view at the right edge (owner, A155). A long Dashboard table keeps its toolbar and headings in view while its rows scroll (no owner decision recorded).
- **The Filters panel** opens beside the rows, at their left, when the table is at least 768 px wide, and over the full screen when it is narrower. A press outside does not close it (no owner decision recorded).
- **A report's figures:** a figure or table stands on its heading, column names and amounts, with no sentence beside it explaining how it was worked out (Do's and Don'ts).
- **Top sellers (Overview, Sales & takings):** its amounts are headed **Net** («Neto»), the category table's word for amounts before VAT (the watcher, 27 Dec 2026 13:55; A2527, #7533; not an owner decision).
- **By department (Overview, Sales & takings):** the department's name stays at the start while the table scrolls sideways, with a dividing line beside it only while there is more to scroll; the table's explanation is in the help bubble beside its heading.
- **Owner decision, By department:** 11 Dec 2026 ([receipts](docs/developers/design-decisions.md#tables-and-their-filters)).
- **Still to do (Overview, live restaurants):** under the date, one card like Overview's others, with one row for each thing the box knows is undone: Recovery pack, Tills (only if none was ever added; a retired one counts), Card payments, Email, Backups (only while no copy leaves the box), in this order, with a hairline between. Each row has a name, one or two sentences that say what does not work or is missing, and one outlined button. Only administrators see it. A row goes away by itself when it is done. Card payments, Email and Backups also have **Dismiss** («Descartar») as a text button; it is for the whole restaurant, and the Undo bar follows it ("Reminder dismissed: Email" / «Recordatorio descartado: Correo»). The keyboard then goes to the next row's button, or to the page's heading. With no row left, or when the list cannot be read, there is no card and no error. It never offers a service.
- **Owner decision, Still to do:** the drawing of the card, its rows and Dismiss, 28 Dec 2026 (recorded 20:08), `~/waitron-campaign-p/designs/a2370-8/` `09`, `10`, `20`. Administrators only, and a retired till counts: the watcher and lane O, 29 Dec 2026 01:33 and 02:13. The Undo bar's words are lane D's, and where the keyboard goes is lane P's read; not owner decisions (A2370, #7742).
- **Tips by person (Sales & takings):** Person first, staying at the start while the table scrolls sideways, then Tips, then one column per department in name order, with the hours small and grey under each amount. In a venue with one department, the columns are Person, Hours and Tips, with no Hours column when no row has hours; a venue with several shows the department's column, and no Hours column, even when only one of them has tips. No hours show under a tip given back on another day. "Not shared out" is the last row before Total. It has the same remembered column chooser as Tender by device: Hours, or any department, can be hidden; Person and Tips always show. Person stays first and the other columns can be moved. With only Person and Tips there is no chooser.
- **Tips by person, its warnings:** `wt-banner tone="warning"` between the heading and the table: one for missing clock times, and one for every department with no choice, or with tips from before its first day, a sentence each. The button is the banner's own action, left out for a person who may not use it. A venue with one department does not name it.
- **Tips by person, the days counted:** only trading days that have ended. Where a range runs past the last ended day, the heading adds the days counted, written as Formats' Week and date range, or as a Single day when only one is counted: "Tips by person · 19 – 25 Dec 2026". The running day alone shows "This business day has not ended." in the usual empty box, and only when it has tips. A range whose ended days have no tips, or that starts on the running day, shows neither heading nor box. A tip given back counts on the day it is given back, once that day has ended. Only a person who may export reports sees any of this, and nobody does until somebody has clocked in.
- **Owner decision, Tips by person:** 26 Dec 2026 13:42 and 13:43 (the drawings) and 21:38, "Only up to the end of the previous working period (ie yesterday)" (A793, #7377). Not owner decisions: a tip given back taken from the whole day's pool, the watcher, 19:05, and the day it counts on, 21:46; the chooser, the watcher, 19:59; the sentence about earlier tips and the words in the heading, lane P's.
- **Bills from before a switch or restore (Handover intervals):** Total is the whole bill, as on Orders, with any advance that has its own receipt included; the spreadsheet gives the same figure. Under How it ended, the ending and the answer below it share one width, 176 px (11 × `--wt-space-4`), at every screen width, and both wrap inside it (#7524; not an owner decision).
- **Payment differences (Handover intervals):** its heading is one level below "Bills from before a switch or restore", at the medium size, 24 px (`--wt-space-5`) under the bills table. The invoice number stays at the start while the table scrolls sideways, with the same dividing line only while the table is wider than its card. Old box always comes before New box, and the table has no column chooser, so neither can be hidden or moved. Up to 48 rem wide each box's column is 200 px (176 px of text, 11 × `--wt-space-4`, and its padding), so the start of the New box column shows at the faded right edge before scrolling; a longer heading, as in Spanish and Galician, may be cut there. Wider screens keep the table's ordinary widths (A2270, #6891; the held column, the order and the next column showing, the watcher, 22 Dec 2026 21:09; no chooser, the watcher, 23 Dec 2026 03:14; the heading and the width are the drawings').
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 12 (report table, filter tags) and Round 11 (date chip); 7 Dec 2026: tags and shared filters, the date as its own chip (which replaces Round 11's chips beside the date), and the toolbar at every table size; the Price columns, landed 7 Dec 2026 as the owner's Round 12 choice; 8 Dec 2026, the phone toolbar and the count inside Filters. Toolbar arrangement follows lane P's design read and the watcher's notes ([receipts](docs/developers/design-decisions.md#tables-and-their-filters)).
- **Orders, Closed by the box** («Cerradas por el servidor»): a switch in Filters under Only credited, each switch on a line of its own at every width. Its tag reads "Status: Closed by the box", and Clear all turns it off. While it is on, the dates are the business day that ended when the box closed the bill, not the day it opened: a bill closed on 26 Dec at 05:00 is under 25 Dec. The date choice's heading reads Closed («Cierre») in place of Opened, and its fields read From and To. With no dates chosen it reads "Previous business day" («Día de negocio anterior») and shows the last night that ended; dates already chosen, or Any date, stay. The rows are today's and show how each bill stands now. A bill closed on two nights is found on both. (Finding the bills in Orders: owner, 27 Dec 2026. The filter, for any dates: the watcher, 27 Dec 2026 00:52. What the dates mean and Previous business day: lane P. A2397, #7499.)

### Tabs, pick-one bar and on/off pills

- **Use:** `wt-tabs` for parts of a page holding different things; `wt-segmented-control` for the same things another way or one of a few, the chosen option filled with the text colour in every app; `togglePill` (`packages/ui/src/toggle-pill.ts`) for several at once: round pills, black with ✓ when on, pale grey with ✓ when on through another.
- **Device profiles on a phone:** up to 48 rem wide its editor draws the parts as `wt-disclosure` sections on one page, each opening and closing on its own, General open on entry, lines only between them and one Save row. Every other tabbed page keeps its tabs at every width.
- **Exception:** `wt-choice-tile variant="pill"` is black with no ✓ when chosen. It is used for Move dishes' destinations, for the guest's How many are you?, for the tip on the guest's phone (`mockups/2026-12-22-online-ordering/` `s3` 3), and for Fix my hours' Rota pills, which fill in times rather than switch something on (frame `h2d` of `mockups/2026-12-09-check-your-times/`, approved 11 Dec 2026).
- **Exception:** a till sheet's question with two full-width answers (Eat here or take away?, Allergies?, Kitchen closed, This device's Starts on), and the guest's Any allergies?, uses side-by-side `wt-choice-tile`s, as `b3` frame 11 and `c3` frame 6 draw, not the pick-one bar (owner, 13 Dec 2026, #5909).
- **Exception:** the till's guest allergy group ("Allergic to" / «Alergia a») draws the 14 allergens with `allergenChoices` and `allergenGridStyles`, the buttons' edges lined up with the Who field and the note, and the window's contents 25 px from its edge at every width. Each button is at least 44 px tall, with the allergen's 22 px mark first and its name starting just after it. Names wrap only between whole words, pressed or not. Off is pale grey with no outline. On is filled in the text colour, with bold text and the ✓ at the end, about 16 px in, centred top to bottom. The mark and the ✓ stay at least 8 px from the button's rounded edge. The group draws two equal columns when they hold the longest word of every allergen name in bold beside its mark and ✓ at the current text size, and one column otherwise; at 390 px with standard text that means two columns, at the table and at the Counter, as frames 3 and 10 draw. Turning on Cereals containing gluten or Nuts opens its kinds directly under that allergen's row, indented, as pills with the ✓ at the start and the same pale-grey off look. At least one kind is required. After a failed press with none chosen, every kind button under that allergen has a red border and nothing is written (no sentence: owner, 28 Dec 2026 09:54; the borders: lane P, accepted by the watcher, 28 Dec 2026 14:40; #7703). The Dashboard product picker and the till's menu filter keep the outlined pill with the ✓ at the start. (Board a1 frames 3–4 of `mockups/2026-12-14-allergy-window/`, owner, 14 Dec 2026; the one-column rule and the restored margins, the watcher, 22:19 and 22:55 on 14 Dec 2026; built in #6072, the table's sheet in #6105, the Counter's in #6170.)
- **Exception:** Theme in the dashboard's account menu is three separate, equal, rounded buttons under its label, each with its icon (sun, moon, screen) before its word, drawn by `themeChoices` with `layout: "buttons"`. The chosen one has a pale fill, a 2 px teal outline and words in the text colour. The till's menu and the kitchen header keep the joined bar with the black choice. (Frame `d1` of `mockups/2026-12-11-a2010-account-section/`, owner, 11 Dec 2026; as a layout of the shared piece, the watcher, 16 Dec 2026; built in #6169.)
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 10 (pills changed to black by the owner the same afternoon); sections, 8 Dec 2026, and the build, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#tabs-pick-one-bar-and-onoff-pills)).

### Choosing one

- **Which control, by the question the setting asks:** a setting that turns one thing on or off is a `wt-switch` whose label names that thing, never a dropdown or joined buttons offering yes and no. A setting that picks one of a few named ways is the pick-one bar below. A dropdown (`wt-combobox`) is for a longer list, or one that grows with the venue's data (owner, 30 Nov 2026). Some older forms still offer a short choice as a dropdown.
- **Order of a dropdown's choices:** alphabetical in the page's language, unless they have an order of their own: one the venue set, a tree, dates or stages (no owner decision recorded).
- **Use:** a short fixed set (two to four options whose labels fit one row at 390 px in every language the app has) uses `wt-segmented-control`, the pick-one bar. Radios are used only when the options grow with the venue's data, sit one per row in a table, or carry their own field or long explanation under them: on the till as `wt-choice-tile` rows, on the dashboard through `renderRadioChoices` (`apps/dashboard/src/widgets/radio-choice-row.ts`), on the guest's menu as plain rows with the shared mark (`packages/ui/src/choice-control-row.ts`). An option that cannot be used is left out, never greyed, with three exceptions: on the Dashboard's Options list, a sold-out default stays checked but cannot be pressed, its radio keeping its dot, drawn in the muted text colour so it still reads as chosen; on the till's Pay, Items stays in its place, greyed, with its reason under the ways to pay (not an owner decision); and on the guest's menu, when ordering is on, a variant, an extra or a set menu's dish with an excluded allergen, its own or in a required or already ticked extra, stays, greyed, with its reason, as does a variant, an option, an extra or a set menu's dish that is sold out or has nothing left to choose, and the other ticks are greyed at a list's maximum (not an owner decision). A new Options list starts with no Default radio selected (watcher, 17 Dec 2026 22:23, A2099, #6408; not an owner decision). A single fixed option is shown as text, not as a choice.
- **Exception:** the till's Language choice (You's Language page, the menu before sign-in and the kitchen ☰ menu) is the Dashboard's drop-down list, `wt-language-chooser`: a button with the current language and ⌄ that opens a list, one language to a row at least 44 px tall, a single line between rows, a tick and a pale fill on the chosen one. In a menu it is one row: the label at the left, the button at the right with the language's full name at every width, and the list ending where the button ends. On You's Language page the title is the label, and the list starts where the button starts. In the corner of a screen with no menu, the button shows the short code on a phone. Theme keeps the joined bar. (Owner, 22 Dec 2026, "A drop-down list", and on the built screens, 23 Dec 2026, "Land it when green (Recommended)"; #6873, C125-GL. The label's place, the full name and the alignment are lane P's reads, not an owner decision.)
- **Exception:** "When it needs approval", in a cancellation or discount reason, is the pick-one bar although its options carry fields: the chosen option's hint and then its fields sit under the bar.
- **A choice names what it will do now:** when someone pays part of a bill, the bar reads "Part payment | Separate receipt" («Pago parcial | Ticket propio»), or "Part payment | Separate invoice" («Factura propia») while that payment has full invoice details. It starts on Part payment for every payer, and shows no caption or required star; its name, "Receipt for this amount" («Ticket de este importe»), is spoken only. "Receipt instead" clears those details, changes the word back and leaves the choice selected. Pay, its confirmation and the An amount keypad always agree, and Paid uses the same words (owner, 12 Dec 2026 10:48; landed 13 Dec 16:35, desk `done/20261212-2306-e-a1949-separate-invoice.md`, #5781; starting on Part payment with no caption, owner, 13 Dec 2026 16:17, desk `done/20261212-2130-l-a2011-pay-no-printer.md` Q2, A2031, #5960).
- **Width:** the print-or-email bar and Pay's Part payment bar are as wide as the fields around them, on every device (lane P's read of the drawings; not an owner decision).
- **Owner decision:** 8 Dec 2026, on lane P's survey of the till's and dashboard's choices; the approval exception, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#choosing-one)).

### Expand and collapse

- **Use:** `wt-disclosure` (`packages/ui-core/src/components/wt-disclosure.ts`). The whole heading row opens it; a thin chevron at the row's far end points down closed and up open; a summary line under the heading while closed. No `<details>`.
- **In a long form** the fields people change often stay in view and the rest folds. A closed section says what is set inside it, and marks a value that needs attention as a warning. A section with an error opens by itself and stays open until it is fixed. A section does not remember being opened (no owner decision recorded).
- **The guest's menu:** the allergen and diet key is one closed line at the end of the menu, "Allergen and diet key" («Leyenda de alérgenos y dietas»), in the menu's heading font and without signs. It starts closed on each visit and always lists all 14 allergens and 6 diets. The page follows it as it opens, so the signs stand above the order bar, and stops if the guest scrolls. When larger text makes the key taller than the screen, its heading stays under the section strip and the guest scrolls to the last signs. The printed menu's key is always open. (Closed until pressed: owner, 28 Dec 2026, "Yes, as drawn (Recommended)"; the place, the words and the movement: lane P's read, not owner decisions.)
- **Exception:** a heading whose far end holds its own count or action ("2 dishes", "Serve all") puts the open-and-close mark at its left instead: a filled triangle, 6 px wide and 10 px high pointing right when closed, 10 px wide and 6 px high pointing down when open, beside the first line of the title when the title wraps. Done and every course draw the same triangle (`foldMarker`, `packages/ui-core/src/fold-marker.ts`), and their titles start at the same left edge (while sent dishes are ticked, an open course has its tick box there instead: Selection bar). On the order screen, Done and every sent course's name and state are small spaced capitals of one size, at rest and while dishes are ticked; counts ("2 dishes") stay in ordinary letters. A held course whose title does not fit on one line beside its ⋮, Fire and Serve all puts those three together on a row of their own under the title, at its right, at every width and in every language; a title that fits keeps them beside it. A held course with only ⋮ and Fire keeps them beside its title, which may take two lines. (The order screen's Done and its folded courses, A1984 boards `b1`, `b6`; the size is the boards' own drawing; the first-line placement, the watcher, 14 Dec 2026 23:20; one shared triangle at that fixed size, the watcher, 15 Dec 2026 00:35; the actions under a long title, the watcher, 15 Dec 2026 01:26, from the owner's rule that the phone and the wide till work the same way, not an owner decision on this placement; A1984, #6095, since the frames draw only one-line titles; the capitals and ordinary counts, the owner's `b1`, 9 Dec 2026, put in at rest by the watcher, 16 Dec 2026 16:07; the two-line held title, lane P, #6237.)
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 5; the exception, 9 Dec 2026, desk ([receipts](docs/developers/design-decisions.md#expand-and-collapse)).

### Status badges and count badges

- **Use:** `wt-lozenge` for a status word (soft tint, text in its meaning's colour, no border: grey, blue, green, amber, red by what it says); `wt-count-badge` for a number, except a kitchen column's count (Patterns, "The kitchen column heading").
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 4; count badges kept separate was a call the owner left unchanged.

### Selection bar

- **Use:** `wt-selecting-header` (`packages/ui/src/components/wt-selecting-header.ts`): one line in the colour of a ticked row. From the left: Cancel in teal words, which only clears the ticks, the tick box for all without a word (or in a table's heading), the number, then the ordinary buttons, with Delete outlined in red at the right edge. On the dashboard it sticks over the table. What does not fit goes under ⋮ at the right edge, the last ordinary action first; Delete goes there with it, last, below a line. A single action never goes under ⋮. While an action under ⋮ runs, the turning circle takes the place of its dots. If the line is still too long, the word after the number is cut with "…", or left out where not even the dots fit; the number and ", 1 hidden" are never cut. Only then do a single button's words take more lines, and where only a few letters of large text would fit, that button takes a line of its own below, at the right edge. In Find a customer the bar opens at "0 selected", before anything is ticked. A tick belongs to a visit and the person its row is for: it stays through a new search, and the bar counts every tick, on screen or not. When a new search shows the same visit for somebody else, or under another phone, email or tax number, that row stands unticked. Cancel clears the ticks and closes the bar (#7239). On Waitron Cloud's backups, Select opens the bar at "0 selected" and Cancel closes it (Current drawings, "Backups in Waitron Cloud").
- **On the till's order screen** the bar takes the top line's place, N counts dishes, and the actions sit in the foot, filling its width. New dishes: the bin, Move (to another course) and "Send these 3 now". Sent dishes on an open table bill: "Cancel 3" («Cancelar 3»), red and outlined, first at the left (unlike the dashboard, where the red action is last), then Station; each starts from the width of its words and they share what is left of the foot. A screen reader hears "Cancel 3 dishes" («Cancelar 3 platos»). New and sent dishes are never ticked together. An action that one ticked dish cannot take is Unavailable (Buttons): a tap says why on the red line in the foot (Refusal line). An action changes every ticked dish or none.
- **Courses while sent dishes are ticked:** an open course has a tick box where its triangle was: ticked, empty, or a minus for part of it. A folded course keeps its triangle and has no box until it is opened. Serve all stays and serves the whole course. A course with a ticked dish stays open, also when a new dish is added, and does not move into Done. A course already in Done stays there when one of its dishes is ticked.
- **Move to station for several dishes** names them under the heading, "Bravas × 2 · Croquettes" (Quantities and weights), has no Back, and marks a station only when every ticked dish is there.
- **Cancel for several dishes** opens the dish's own Cancel sheet (`till-cancel-sheet`) for every ticked dish. It is headed "Cancel 3 dishes" («Cancelar 3 platos»), names them under the heading as Move to station does, and has no Back. Its answers speak of them all, as far as they apply: "Not started yet" («Aún no se han empezado»), "Started, still charge" («Empezados, se cobran») and "Started, don't charge" («Empezados, no se cobran»), or "Take them off the bill" («Quitarlos de la cuenta») alone when none has gone to the kitchen. No line under an answer says what it does to the bill. The answers carry no amounts (owner, 27 Dec 2026, 21:40, A2361). One answer, one reason and one approval (PIN and approval steps, "Approval inside a sheet") cover every dish. With one dish ticked it is headed "Cancel Bravas". Over 100 rows (a folded row counts once; Station counts each portion), Cancel is Unavailable and a tap says "Too many dishes to cancel" («Demasiados platos para cancelar»). If the ticked dishes change first, the foot's red line says "The dishes changed before they could be cancelled." («Los platos han cambiado antes de que se pudieran cancelar.»), the ticks stay, and the window closes; one ticked dish keeps "The dish changed before it could be cancelled."
- **Owner decision:** the pale line, on the dashboard and the till, 26 Dec 2026 23:02, "Yes, everywhere (Recommended)", with Cancel at the left, 25 Dec 2026 22:43 (it replaces the dark bar of Round 6, 2 Dec 2026); the cut word and a single button's lines, lane P's reads, 27 Dec 2026, not owner decisions (D780, #7286); till, the till spec §14.2 (frames `af` 3, `bi` 1); several sent dishes at once, 12 Dec 2026 12:05, "Yes, several at once"; the drawing without Discount, 16 Dec 2026 12:34, "Station and Cancel only" (both in `~/waitron-campaign-shared/desk/done/`). The courses' boxes, Serve all staying and the named dishes are in the approved drawing, from lane P's read of it; the foot filled by one button is lane P's reading of the drawing's button rule (#6237). Cancel: frames `s2` and `s7-2`, approved 16 Dec 2026 with the drawing; the over-100 refusal and the changed-dishes sentence have no drawing (lane P, A2085 Cancel reads 1 and 2; #6311).

### Search and pick

- **Use:** search: `wt-input type="search" variant="outlined"` (white outlined box, magnifier, hint inside, ✕ to clear). Pick one or several: `wt-combobox`; closed, a multiple pick shows "Manager, Staff +1". A pop-up whose whole job is picking uses `tickList` (`packages/ui/src/tick-list.ts`).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 7.

### Number entry

- **Use:** money and percentages: `wt-price-input` (two decimals once left; left in a form, right in a column). Dashboard counts: `wt-number-stepper`. Till counts, a guest's own order, and the number of people on a guest's Split equally (full width there): `wt-stepper`; the − n + row that sets how many of a dish is labelled "How many" / «Cuántos» / «Quants» (`adjust.quantity`), as on Cancel, Change dish, Discount and Undo served; the stepper on a dish's options sheet takes the dish's name instead. Cancel for a dish sold in a unit, Waitron's own or the venue's, has no such row and shows its amount alone, `1.25 kg`, with no label; an amount with no unit keeps "How many" (A2364; not an owner decision). Times: `wt-input type="time"`. Any amount typed on the till: `amountEntry` with the till keypad (`apps/till/src/widgets/till-amount-entry.ts`), 1 2 3 on top; the device keyboard never opens. The amount of a dish sold in one of Waitron's own units, and an extra's Portion on the Dashboard, is typed in whole grams for a price per kilogram and whole millilitres for a price per litre: `1250` with `g` for `1.25 kg`. A price per gram, milligram or millilitre keeps its unit, and a venue's own unit is typed as it is sold. The unit stands in grey after the number, inside the field: `amountEntry` on the till, `wt-price-input` with `fixed-unit` and no € on the Dashboard and on a guest's phone, which opens the phone's number keyboard. A dish's price keeps its own unit, `€90.00 / kg`; an extra's price is for its portion and shows no unit. An amount opened again shows what was typed. Digits only: `12.5`, `1.250` and 0 are refused with "The amount must be a whole number over 0." / "La cantidad debe ser un número entero mayor que 0.", the sentence for any typed unit without decimals, a venue's own included. Typing grams for a price per kilogram: owner, 24 Dec 2026 14:01, "ok"; the screens as built: owner, 25 Dec 2026 09:44, "Yes, land it (Recommended)" (`~/waitron-campaign-shared/desk/done/20261225-0623-a-7169-type-grams.md`; #7169). The details of the refusal and of a venue's own unit are not owner decisions (A2364).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 8; bold keypad keys, 6 Dec 2026 (the till spec §14.2 Keypad line); "How many" everywhere, 13 Dec 2026 ("how many is fine", `desk/done/20261213-1222-p-quantity-or-how-many.md`).
- **An amount typed alone on its screen (till):** the figure is large and centred in a teal-edged box
  (`amountEntry` with `centered`), its muted label above it, what belongs to it under it, then the
  keypad, at the foot. The keys stay where they are when an error under the amount comes or goes, and
  on **An amount** when an earlier card's result arrives. **An amount** at Pay,
  Cash in or out, Take a float, Add to float, Settle's count and recount, the drawer's blind count and
  recount, and the amount left in the drawer draw it. Empty, it shows a grey zero beside the €, never
  the € alone. A chosen quick amount is in the ordinary text colour, and the first key replaces it.
  An error turns the whole box and its label red. A wrong amount also has its sentence centred
  under the box; an empty one has none. The box has no line inside it and its label no required
  star. Cash at Pay, the card tip and the guest's custom amount draw the
  plain field. Its figure and € are 40 px at normal text (Pay's 42 px amount less 2). On a phone held
  sideways, Pay's An amount, Cash in or out, the waiter's float and the drawer close share one
  starting size: the largest that leaves room for four whole-euro digits, the decimals and the € in
  the narrowest of their columns, never above 40 px. Five or more whole-euro digits make the figure
  smaller at any text size, and the box keeps one height while typing, so nothing under it moves.
  The float's quick amounts shrink to keep each € beside its number. The field shows the digits as
  typed, with no thousands separator; the button shows the grouped amount (typing 123456,30 shows
  "123456,30 €" in the field and "Añadir 123.456,30 €" on the button).
- **Decision:** the watcher, 15 Dec 2026 11:57, from the rule to reuse the shared piece; the card tip
  and the guest's custom amount keeping the plain field, the watcher, 16 Dec 2026 10:04 (the guest's
  screen is the owner's approved frame G3, 13 Dec 2026); the red box, lane P's read of #6179, from the
  look every boxed field has; **An amount**'s keypad at the foot, the watcher, 16 Dec 2026 12:14
  (A2081); the shared sideways size and steady box, the watcher, 17 Dec 2026 03:55, and the digits
  as typed, the watcher, 17 Dec 2026 04:44 (A2095, #6292). The centred look on these screens, the
  keypad's place and these sizes are not owner decisions.
- **A keypad inside a till sheet:** the Discount sheet's and the changed-dish sheet's keypads are
  always compact, at every screen size and whichever way the screen is held, so the sheet's buttons
  stay in view. While the one-dish sheet's keypad is open, its controls sit closer together; with
  several changed dishes the spacing does not change (the watcher, 17 Dec 2026 18:04, A2081-2,
  #6370; not an owner decision).

### Signing in for one action, in place (Dashboard)

- **The window's title says who and for what:** "Sign in as an administrator to go back to Preparation". It says "manager" for every right a manager has as delivered, and "administrator" only where no manager has it. The action named is the one pressed. No sentence stands under the title, and "Please log in to continue" and "Remember my email" are left out. The card is as wide as the title. Cancel is at the left.
- **The Email field opens empty,** also on a device that remembers somebody, and the window never changes whom the device remembers.
- **What goes on without a second press,** after signing in with a password or a passkey: a refund, Keep as tip, Check again in an order, a booking's answer, and opening a page, the devices or Box status. Everything else comes back to its page to be pressed again: Table codes and Tax filing keep what was chosen or written, and a certificate's file is chosen again, with the cursor in the empty field.
- **Google leaves the page:** the person comes back to it signed in, nothing chosen or written is kept, and the action is pressed again.
- **Owner decision:** the title, no sentence under it, the two things left out and Cancel at the left, 28 Dec 2026 (recorded 20:08), `~/waitron-campaign-p/designs/a2370-8/`. The two role words and the action named, the watcher, 29 Dec 2026 03:08 and 03:13; the empty Email, and what goes on and what comes back, the watcher, 29 Dec 2026 03:27. The card's width and the words about Google are lane P's, from the build. Not owner decisions (A2370, #7749).

### A code or temporary password from an email

- **Dashboard:** the emailed temporary password (12 capital letters and digits in three groups, like K7MQ-4XPD-9RTW, without 0, O, 1, I or L; small letters and missing hyphens are accepted) goes in the sign-in card's ordinary Password field; in the restaurant there is no code field. After "I've forgotten my password" the card keeps the email with Change, shows under the title, in muted text, "If there's a Waitron account for {email}, we'll send a temporary password." for every address, and never where to type it (owner, 28 Dec 2026 19:17: "that's obvious"). A box that cannot send email shows the red line instead, the same for every address: "This box cannot send email. The temporary password was not sent." («Este servidor no puede enviar correos. No se ha enviado la contraseña temporal.»); the card stays on the password step, with the email and every way to sign in (A2388, #7172; the watcher, 25 Dec 2026 06:02, not an owner decision). When the email can be sent, under Log in is a centred link "Send a new temporary password" («Enviar otra contraseña temporal»), pale and counting down ("… in 60s") until it can be pressed. A wrong or expired temporary password, including one that runs out before Save, gets the ordinary wrong-password refusal on the sign-in card. A sign-in with it opens the required change on the same card, with the email shown and no Change: an existing account gets **New password** (New password, Type it again, Save password); a new account gets **Set up your account** (New password and New PIN, each once, Set password); under the button, a centred Back returns to sign-in. The temporary password typed again as the new one is refused under New password in red: "This is the temporary password." («Esta es la contraseña temporal.») (the words, lane P's, 28 Dec 2026; not an owner decision). Account settings' code for a new email address is one ordinary filled field (`wt-input`), never separate boxes; a wrong or out-of-date code says "This code is incorrect or no longer valid." under it, and never which of the two. A Dashboard invitation link from before temporary passwords opens the ordinary sign-in card, with nothing said about the link; new invitations send six digits, typed in Password.
- **A refused login, on the Dashboard,** says only "The login failed.", whatever the cause, and marks no field; only an empty or malformed field is marked (owner, 30 Sep 2026, A153). A sign-in step's main button fills the card's width (no owner decision recorded).
- **Dashboard, from outside the restaurant** (A2407, #7411, #7575): it opens only while Remote access and Dashboard outside the restaurant are both on, on Cloud services. The password step asks only for Password. Log in with an ordinary password is always followed by a step of its own for the code, "Confirm it's you", the same for every email and every password, so that it never says which was right. Under its title, in muted text: "Enter the code from your authenticator app. If you have no app and your password is right, we’ll email you a code." («Introduce el código de tu aplicación de autenticación. Si no tienes ninguna y tu contraseña es correcta, te enviaremos un código por correo.») One field, "Code" («Código»), takes either, with "Use a recovery code" under it, then Back and Log in, and "Send a new code" («Enviar un código nuevo») centred below, counting down from 60 seconds. In recovery-code mode the muted line and "Send a new code" are left out, and the link says "Use a code from the app or an email". The email goes only to somebody whose password is right and who has no authenticator app. A box that cannot send email says to everybody "Enter the code from your authenticator app. This box cannot send a code by email." («Introduce el código de tu aplicación de autenticación. Este servidor no puede enviar un código por correo.») and shows no "Send a new code". A passkey needs no code, and Google is not offered. A refused login says "The login failed." on the code step, above Back and Log in, marks no field, empties the code and puts the cursor there. Back returns to the password, still typed. While the box answers, Log in, Save password or Log in with passkey shows its spinner. The right temporary password of somebody without the app opens New password at once, with no code; somebody with the app gives its code or a recovery code once, before New password. Saving logs the person in; only from outside. A refused Save returns to the sign-in card with Password empty and the cursor there, and "The login failed." "Send a new temporary password" is left out, with no countdown, until 11 minutes after the last request. After an ordinary login with a password and code, "Set up a passkey?" is offered once for that address; after a new password is saved it is always offered, also to somebody who skipped it before or already has one. An invitation is not accepted there. The foot shows no version number, and stays empty while the page does not yet know where it is. **Owner decision:** 26 Dec 2026, 13:13 and 13:56, logging in from outside; 28 Dec 2026: 00:41, a code by email; 02:30, the code as a step of its own; 10:09, the drawings; 10:11, a strong temporary password, changed at the first login; 19:17, the passkey offered again after a new password. The single code check and the hidden version number: the watcher, 26 Dec 2026 23:25. One email for a forgotten password: the watcher, 28 Dec 2026 01:12. The temporary password's length and groups: the watcher, 28 Dec 2026 10:11. The words, the 60 seconds and that the code step follows every password: lane P's or the watcher's, not owner decisions.
- **Till:** six boxes over the till's one keypad (frame `s4-till-code` for the boxes; the keys are the square ones with Clear, as in PIN and approval steps). It says "This code is incorrect or no longer valid." in the muted line's place; "Send a new code" counts down as the Dashboard's resend link does (PIN and approval steps, "Forgot PIN?"). The same step takes the six digits of an invitation (PIN and approval steps, "First PIN from an invitation").
- **The email that carries it** follows "Emails": the person is greeted, the code or temporary password is the main figure, when it runs out is directly below, then where to type it. A forgotten password's email does not say where: the Dashboard's address, where there is one, stands alone as a link (owner, 28 Dec 2026 19:17). The login code's email says "Enter it only at" and the restaurant's outside address, then, as its own paragraph: "If you were not logging in, somebody else used your password. Without this code, they cannot log in from outside the restaurant. Change your password in Account settings." («Si no estabas iniciando sesión, otra persona ha usado tu contraseña. Sin este código, no puede entrar desde fuera del restaurante. Cambia tu contraseña en Configuración de la cuenta.») It never says that the email can be ignored (A2407, #7606; picture 4 of `~/waitron-campaign-p/designs/a2407-email-code/`).
- **Owner decision:** 11 Dec 2026, frames `d4` and `s4` (`2026-12-11-a2010-account-section-design.md` §6); the Dashboard's temporary password in place of a code, 14 Dec 2026 15:58 (spec §6), with `d4`'s card, fields and action, and old invitation links retired to ordinary sign-in (built in #6094); where the line about the email and the resend link sit, and the muted text, the watcher, 14 Dec 2026 17:09 and 19:54, inside that decision; built in #6040 ([receipts](docs/developers/design-decisions.md#a-code-or-temporary-password-from-an-email)).

### Emails

This covers what goes through the venue's own mail server: a guest's receipts, invoices, corrections and copies, the email that says a collection order is ready ("Ready"), staff's emails that carry a code (invitation, new password, new PIN, change of email address, login code), the box's warnings and AEAT certificate reminders to managers, the test email, the daily report, the monthly hours reminder, the missing clock times reminder, and the notices that someone's account, sign-in address or roles changed. It also covers every email Waitron Cloud sends for a venue. Drawn by `renderEmail` (`packages/ui-core/src/email.ts`).

- **One layout:** the logo, the sender's name, what the email is, its main figure, the venue's own message on a collection receipt, its rows of details, then at most one button, and the privacy notice last. An email with a code greets the person in place of saying what it is ("Hola, Mar"); an invitation has their roles under the greeting, and the daily report has its day under the title. A warning, a reminder, a notice of a change and the test email have no main figure: the heading says what the email is about, starting with a capital and without the venue's name in front, then comes the text, then the button where there is one. No red and no warning sign. White ground, ordinary text colour, the device's font, 16 px side margins, one column up to 560 px wide.
- **Rows of details** (the daily report's figures, the bank account before and now): the label on the left in ordinary weight, the value on the right in bold (600) with even-width digits, a thin line in the border colour above each row, 10 px above and below the words. A label never breaks inside a word; a long value wraps. The daily report's rows are Bills closed, Payments received, Tips, Deferred payments. Tips has its own row, not indented as drawn, because a tip can be kept today from money taken earlier (the watcher, 24 Dec 2026 18:39; not an owner decision). The bank account's rows: the watcher, 24 Dec 2026 19:50.
- **A bill missing from the daily report:** when the box could not close a bill of that day, one paragraph stands between the main figure and the rows: "The box could not close order 42 at the end of the day. These totals may leave out some or all of it." («El servidor no pudo cerrar el pedido 42 al final del día. Puede que estos totales no incluyan una parte del pedido o el pedido entero.») It is ordinary text, 16 px, normal weight, in the email's text colour, 22 px under the main figure and 16 px above the rows, with no red, icon or box. Several bills share one paragraph: up to four order numbers, lowest first, then "and 3 more" («y 3 más»). It names only bills of the report's own day, which is the day a bill was opened. A bill that already has its receipt or invoice, as a reopened bill does, is not named here, only under Alerts. A bill closed or marked left unpaid before the email is prepared is not named: money staff take the next day counts on that day. An order placed for a later day follows the same rule, so only Alerts names it on the day it is wanted. With no bill to name there is no paragraph and no gap. The subject does not change. The plain text has the same paragraph in the same place. The daily report Waitron Cloud sends has the same paragraph, in English or Spanish only, when both the box and Cloud support it; otherwise the report goes without it. (Its words, place and rule are lane P's, not owner decisions; A2425, #7309; bills with a receipt, A1950, #7166; through Cloud, D787, #7323.)
- **Invoices that may be missing at the tax agency:** through the venue's own mail server, managers get one email once the fault has lasted about a minute, and none while it goes on or when it ends. If the box restarts meanwhile, they may get it again. No email goes out for a refusal the box corrects by itself, or for a returning box's invoices refused only because they are dated later than this box's time. It gives no number, invoice or customer. (Owner, 26 Dec 2026 23:09, "Yes, one email (Recommended)"; the wait, and the email after a restart: the watcher, 27 Dec 2026; the words and the button: lane P, not an owner decision; A2477, #7445.)
- **The sender:** the name is always written as text, once, bold, 20 px. With no logo, or with images blocked, the name stands alone and leaves no gap. The venue's own colours and fonts are not used.
- **Which logo:** the same one as the attached PDF, in its own colours: the department's own receipt logo where it has one, and otherwise the main logo of the theme in use, never the version for dark screens. Where the PDF has no logo, as when the department's settings cannot be read, the email has none. Ready and every email to staff except the test email have no PDF: they carry the venue's name and the main logo of the theme in use, never a department's. If that logo cannot be read, the email goes without it. The test email has no logo; it carries the sender's name, or "Waitron" where the sender is only an address. A receipt, invoice, correction or copy sent by Waitron Cloud carries the same logo as the attached PDF. Where the box or Cloud is not yet updated, or the logo is too large to send, the name stands alone. Cloud's other emails have no logo. Its emails with a code say "Waitron" in place of the venue's name until the box sends that name.
- **How the logo is drawn:** a PNG on a white plate with 4 px corners and a 4 px white edge on every side, which is part of the image. The plate is at most 36 px tall and 224 px wide, edge included, and the image is made at twice the size it is shown. A smaller logo is shown at its own size, never enlarged or stretched. Its alternative text is empty.
- **The main figure,** where there is one, is the largest thing, 36 px bold, with its label above it in the email's language: "Total" on a document, "Total including VAT" («Total con IVA») on the daily report, "Your number" («Tu número») on Ready, as on the guest's page, and "Temporary password", "PIN recovery code" or "Code" on staff's. A code is shown once, whole, with no space in it (a temporary password has two hyphens, and on a narrow phone breaks only after one; lane P's, not an owner decision), and when it runs out is directly below, with the year and the time zone. Then comes where to type it, except for a temporary password sent for a forgotten one; two places are one sentence with "or".
- **A cancelled collection order:** when a guest's order is cancelled and the correction that follows brings its receipt to zero, with all of that correction's money returned to their card through SumUp, the email to the guest's own address opens with the title "Your order 42 was cancelled" («Tu pedido 42 se ha cancelado»), bold, 18 px, and 8 px below it "€15.50 refunded to your card." («Se han devuelto 15,50 € a tu tarjeta.»), ordinary text, 16 px. They stand under the sender's name, 24 px above the correction's own title and total, which do not change. The number is the one on the guest's page. The amount is what this correction returned, any tip included, with no minus sign and never broken across two lines; money returned by an earlier correction is not in it. It is the same whether the guest or staff cancelled. For any other correction, for money given back in cash, and in a copy to another address, nothing is added. The subject does not change. The plain text has both lines in the same place, then an empty line. Waitron Cloud's emails do not carry them yet. (Only when the receipt comes to zero, and this correction's amount: the watcher, 27 Dec 2026 06:01. The words and places: lane P. Not an owner decision; A2493, #7464.)
- **A copy** carries the receipt's own word for it ("DUPLICADO", "DUPLICATE") in the subject and, in a thin outline, beside the document's title. From Waitron Cloud the word is in the email's language, Spanish or English.
- **A practice invoice**, receipt or correction carries the attached PDF's own word for it ("TEST DOCUMENT", «DOCUMENTO DE PRUEBA», «PROVA» in Catalan and Valencian, «PROBA» in Galician and Basque) at the end of the subject and in the same thin outline beside the title, before the word for a copy: "TEST DOCUMENT · DUPLICATE". In the plain text it follows the title on the same line. The box's own emails carry it (A2447, #7322); Waitron Cloud's do not yet. In the box's own emails the outline, for a copy too, stays in one piece: where it does not fit beside the title it moves whole to the next line, in line with the title. (Not an owner decision: the words and the outline in one piece, the watcher, 26 Dec 2026; the places, lane P's read.)
- **The privacy notice,** where a full invoice or correction carries one, comes last, whole, in ordinary text at the ordinary size, with its address and link drawn as links. It names the company that issued the invoice, as printed on it, not the trading name. Through Waitron Cloud it names the sender where the box has not sent the company. Staff's emails with a code end with a "Privacy notice" link where the venue has a privacy page. Waitron Cloud's do not, because Cloud cannot check that address.
- **The button** is the primary button (Buttons), as wide as the text column, and says what it opens: "View order" («Ver pedido»), "Open Account settings" («Abre Configuración de la cuenta»), "Open Backups" («Abre Copias de seguridad»), "Open Alerts" («Abre Avisos»), "View full report" («Ver informe completo»), "Open Hours" («Abre Horas»). With nothing to open there is no button and no gap. The Dashboard's address in an invitation, new password or login code email is a link shown as the address itself, not a button.
- **An attached PDF** is shown by the mail app, in its own place. The email draws no box or button for it.
- **Money and minus signs** follow Formats. The subject says what the email is, with its number where it has one; on Ready, the venue's own words replace it. The daily report's is the name of its Dashboard page and the day: "Sales & takings · 23 Dec 2026". From Waitron Cloud, a notice about a role the venue named itself leaves the role's name out of the subject and the heading; the text has it. The subject of an alert from Waitron Cloud is its heading alone (the watcher, 27 Dec 2026 16:43; not an owner decision; D784, Cloud #1815).
- **Dates and times:** a day alone, as in the daily report and the missing clock times reminder, is a Single day (Formats): "23 Dec 2026". When hours close, and when an account, sign-in address or role changed, is the full date, the time and the time zone: "24 Dec 2026 10:00 CET" (`mailTime`, `packages/ui-core/src/email/mail-time.ts`; the watcher, 24 Dec 2026 21:09; not an owner decision). Times in the box's warnings, the bank account change among them, are still "24/12/2026 10:00".
- **Dark:** the email carries the dark theme's colours, and stays readable where the mail app inverts colours or blocks images.
- **Language:** the email states the language it is written in, for screen readers. A privacy notice in another language states its own. Waitron Cloud writes documents and the daily report in Spanish or English only, and Ready in English, Spanish, Catalan or Galician. A Catalan, Valencian, Galician or Basque invoice goes with a Spanish email.
- **Plain text** goes with every email, with the same facts in the same order. Ready's keeps its approved two lines: the sentence with the number, or the venue's own words in its place, then the venue's name. A certificate reminder's and the test email's is the sender's name, then the text; so are Waitron Cloud's box alerts and its role and hours emails. A warning's, a reminder's or a change notice's from the box is the text alone. The heading of all of these is in the subject only. A backup warning's, the missing invoices warning's and the hours reminder's plain text writes out the address its button opens.
- No small grey explaining sentences.
- **Owner decision:** the drawings, 24 Dec 2026 13:02, "Yes, build it (Recommended)"; the built emails, 24 Dec 2026 16:34, "Yes, land it (Recommended)" (A2357, #7096); Ready in this look, with the venue's own name and logo even where a department has its own on receipts, 24 Dec 2026 17:39, "Yes, land it (Recommended)" (#7102); staff's emails with a code, from the invitation drawing of 13:02, 24 Dec 2026 18:36, "Yes, land it (Recommended)" (#7108); the box's warnings, certificate reminders and the test email in this look, 24 Dec 2026 21:21, "Yes, land it (Recommended)" (#7125); the daily report, the bank rows and staff's other notices, 24 Dec 2026 21:26, "Yes, land it (Recommended)" (#7131). The 4 px edge and the same logo as the PDF: the watcher, 24 Dec 2026 16:20 and 16:25. Waitron Cloud's documents, Ready and daily report in this look (waitron-cloud#1775): the drawings' decision covers emails from the box and from Cloud. The logo and the company's name on Cloud's documents (D786, #7277): the watcher, 26 Dec 2026 03:58; not an owner decision.

### Focus ring

- **Use:** one ring on every screen, `--wt-focus-ring`: 2px of Waitron Teal, Sky on dark screens. It shows where the keyboard is: after Tab, an arrow or another navigation key, or when Enter or Space presses a control. A tap or click clears it, and typing in a field afterwards does not bring it back.
- **Fields:** an underlined field or dropdown shows its 2px line however it was reached, and the ring beside it when reached by keyboard. A boxed field whose border thickens on focus, such as a table's search box, shows that border alone, with no second ring round it, unless it is invalid; a boxed field whose border stays thin shows the ring. Leave 4px round a field inside a scrolling box, or the ring is cut off.
- **The × at the end of an order's row** (`removeX`: a dish's, an extra's, a discount's): the ring is drawn inside the button, because a phone's row can end at the screen's edge (lane P's read, not an owner decision; #7194).
- **Marks that are not focus:** an outline that says something is selected, in error or refused stays after a tap or click; one drawn like the ring uses `--wt-state-outline`.
- **Till keypad:** on a touch screen a tapped key keeps its resting border; under a mouse the border turns teal.
- **Headings:** a heading that takes focus only to place a keyboard user (an `h1`–`h3` with `tabindex="-1"`, such as after a successful Try again, the till's guest bill, My hours and the split-joined window) shows no ring, on every screen; it is not a control. In a bill's payments and Pay, the status line of a card payment being cancelled shows no ring either.
- **Fold-open headings:** on a touch screen a tapped heading keeps its resting background, white where the section paints its heading white; under a mouse it takes the hover tint, and the keyboard still gets the ring.
- **Owner decision:** the ring on underlined fields, 4 Dec 2026 (`2026-12-04-a1849-device-profiles-redesign-design.md` §8, F32); no ring after a tap, 11 Dec 2026 (A2001); the keypad, 12 Dec 2026; the marks that stay, the watcher, 11 Dec 2026; fold-open headings follow the same no-ring-after-a-tap decision (A1984); headings, the watcher, 14 Dec 2026 ([receipts](docs/developers/design-decisions.md#focus-ring)).

### PIN and approval steps (till)

- **Dots:** every PIN entry shows one filled circle for each digit typed and nothing before the first, so it never hints at how long a PIN is. Every PIN keypad (sign-in, an account visit, Change PIN, setting someone's PIN, Forgot PIN's new PIN, an invited person's first PIN, and a manager's approval in its window, step or sheet, which the kitchen's approval and the box clock's administrator PIN use) draws them with `pinCircles` (`apps/till/src/widgets/pin-dots.ts`), under one line drawn by `pinLine`. An account visit's PIN steps centre the heading, the line and the dots above the keypad.
- **Keys:** the till's one keypad, square outlined keys with Clear, on every PIN entry. On an upright phone, when the browser's bar covers the bottom of Sign in, the empty space between the dots and the keys gives way first, down to 44 px, and then the keys get shorter, never below 48 px (44 px on Sign in while a refusal shows), so Forgot PIN?, "Not {name}?", Log in and Choose another device stay in full view above the bar, with no reload. When the whole page shows, the keys keep their usual height (62 px at 390 × 667). Seat and wide screens are unchanged. Owner decision: landing approved 13 Dec 2026 (A2041, #5969; checked in Chromium at 390 × 620, the owner's Android phone not yet checked). On Sign in, "Not {name}?" and Log in share their row according to their labels: Log in never shrinks and stays on one line, and "Not {name}?" wraps onto a second line only for a long name (lane P's read 2 of #6320, built there).
- **Setting someone's PIN:** picking a name in ☰ > Set someone's PIN first asks about any unsaved work, then opens the full-screen panel Change PIN uses (`apps/till/src/widgets/till-manager-pin.ts`): **‹ Cancel** in the top bar; the person's initials, "{first name}, choose your PIN" and "Set up by {manager}"; the dots, the keypad, and a full-width **Next**, then **Save** after the second entry. Two PINs that differ go back to the first entry and look like a wrong PIN: the dots of the second entry turn red and shake once, and "The PINs do not match." in bold `--wt-color-danger` takes the place of "Set up by {manager}"; the keys do not move. The first digit of the next entry brings back the muted line. Save and Cancel both end the manager's sign-in, because the colleague is holding the till; after Save, sign-in shows "PIN saved" in muted text under its heading.
- **Forgot PIN?** («¿Has olvidado el PIN?»): on a paired till's sign-in, reached by tapping a name or through Find yourself, a teal text button on one line, centred under the keypad and above "Not {name}?" and Log in (frame `s5`). It opens the code step (`s4`): **‹ Back** in the shared top bar (`wt-top-bar`), which goes back one step at a time; the person's initials and name; "Type the code from your email" («Escribe el código de tu correo») in the muted line; six boxes 56 px tall; the keypad; and "Send a new code", which reads "Send a new code in {seconds}s" («Enviar un código nuevo en {seconds} s») after each send, as on the Dashboard. The sixth digit checks the code. A wrong or out-of-date code empties the boxes, with no shake, and "This code is incorrect or no longer valid." («Este código no es correcto o ya no es válido.») takes the muted line's place in bold `--wt-color-danger`, drawn by `pinLine`. "The email could not be sent." («No se ha podido enviar el correo.») takes the same line. Too many tries reads "Too many attempts." («Demasiados intentos.») with the seconds left beside it on that line, and dims the keys. On this step the line keeps room for two lines, so a wrapped sentence never moves the boxes or the keys. Then the new PIN twice: the name stays the heading, with "Type your new PIN" and then "Repeat your new PIN" as the muted line, a full-width **Next**, then **Save**, with the same spacing round the dots as Change PIN. Two PINs that differ go back to the first entry and look like a wrong PIN: red dots, one shake, and "The PINs do not match." in bold red in the muted line's place. A refusal at Save, with any wait's seconds, sits on the red line above Save. After Save, the sign-in shows "PIN changed" under the name. Drawn by `TillPinRecoveryScreen` (`apps/till/src/screens/till-pin-recovery-screen.ts`). Owner decision: frames `s4` and `s5`, 11 Dec 2026 (`2026-12-11-a2010-account-section-design.md` §6); built in #5996.
- **First PIN from an invitation:** on a paired till, an invited person whose role the till's profile admits is on the main sign-in list, drawn like every other name with no mark, and never in Find yourself. Tapping the name opens Forgot PIN's code step (`s4`) with the same refusals and keys, but the muted line reads "Type the six digits from your invitation" («Escribe los seis dígitos de tu invitación»). Opening it sends no email, so "Send a new code" can be pressed at once; a resend replaces the earlier digits and starts the 60-second countdown. Back from the six boxes returns to the list. Then the new PIN twice, as in Forgot PIN, and **Save** signs the person in without asking for the PIN again. If that sign-in fails, ordinary PIN sign-in opens with "PIN saved" («PIN guardado») in the muted line under the name and the refusal on the red line above Log in; from then on the name opens ordinary PIN sign-in, and finishing Forgot PIN there shows "PIN changed" instead. The till never asks for a Dashboard password here. Drawn by `TillPinRecoveryScreen`. Owner decision: frames `s1` and `s4`, 11 Dec 2026; PIN only, 15 Dec 2026 11:03. Who is listed, the refusal and signing in at Save, the watcher, 15 Dec 2026 13:22; the resend, the watcher, 15 Dec 2026 13:44; the muted line's words, "PIN saved" and the email refusal, the watcher, 15 Dec 2026 14:15; built in #6146.
- **Approval inside a sheet:** a till sheet that needs someone else's approval asks for it as its own step, not in a window over the sheet: what is being approved, **Who approves**, the dots, the keypad, then **Cancel** and **Authorise** side by side at the bottom. That step has no Back at its top; Cancel returns to the step before with every choice kept. Drawn by `approvalStep` (`apps/till/src/widgets/approval-step.ts`) in a dish's Cancel, Discount, Finish table, an extra's Cancel and Bills' Record confirmed outcome. The other approvals open `till-supervisor-override-dialog` as a window or a sheet of its own, with this step's look.
- **A wrong PIN:** on every PIN keypad above, the dots fill `--wt-color-danger` and shake sideways for about 300ms (with reduced motion they only turn red), and "Wrong PIN." in bold `--wt-color-danger` takes the prompt's place at the same size, so nothing moves and the keys stay put. No box, nothing to dismiss. "Too many wrong PINs." and the seconds left while the box makes that person wait use the same line. The first digit of the next try clears the red and brings back the prompt. Two new PINs that differ look the same (Setting someone's PIN, Change PIN, Forgot PIN, an invited person's first PIN). The prompt's place is the muted line directly above the dots. On a manager's approval the prompt names the permission above **Who approves** and stays, so the words go on a line kept empty directly above the dots; after a wrong PIN the step scrolls so that line starts its rows, and Who approves may scroll out of view above. On a phone held sideways that line has no space above it and the dots have 4px above and 8px below, so the words, the dots and two key rows fit above the buttons. The prompt is read out politely, a refusal as an alert, and the seconds are not read out. The shake also runs when a PIN is refused for too many tries. The box clock's administrator PIN reopens the approval with the refusal on its dots; after a correct PIN the clock question with both times shows again. Sign-in's other refusals ("Could not log in.", a full disk) use the red line above Log in. No room is kept for it: the empty space above the keys gives way first, then the keys, down to 44 px, then a notice that is showing, down to its first line, so Log in and "Not {name}?" stay put. Where that still is not enough (the smallest phones with large text, or with a venue logo), Log in moves down by at most the line's height and the page scrolls (the watcher, 14 Dec 2026). Authorise keeps its primary fill, pale while it cannot be used.
- **Owner decision:** the step and Cancel at the bottom, 11 and 12 Dec 2026; the dots, 11 Dec 2026 (`2026-12-11-a2010-account-section-design.md` answer 11); the keys, 12 Dec 2026; a wrong PIN and the circles, 13 Dec 2026 (A2037 spec, frame `e1b`); two PINs that differ look like a wrong PIN, 14 Dec 2026; Forgot PIN's wrong code, its short wait wording and keys that never move, and the box clock's PIN, the watcher, 14 Dec 2026; Authorise's fill, the watcher, 11 Dec 2026; a manager's approval keeping its prompt, and its sideways fit, lane P's read 4 of #5885 within the 13 Dec decision; setting someone's PIN, frame `m2` and 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#pin-and-approval-steps-till)).

### Colour pickers

- **Use:** colours that mark things apart: `wt-colour-chooser`, 16 named colours in two columns, each saying what uses it, no custom colour. Brand and page colours: `colourValueField` (`apps/dashboard/src/widgets/color-field.ts`): square, code box, ✕ back to the default.
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 9.

### The till's bar and its More sheet

- **Use:** the till's bar (`apps/till/src/widgets/floor-bar.ts`), along the bottom of every signed-in till screen, the order screen included: Tables, Menu, Bills, More (Mesas, Carta, Cuentas, Más), on every device. Each is a 26 px outlined icon above a 12 px label; the button for where you are is teal, icon and label, and the others are muted grey. Tables opens All zones, a room's page is its map, and Bills opens the one searchable list of bills, with no Back; pressed again there, it starts afresh at the top of Open, with the search and filters cleared, while coming back from a receipt or window keeps them (A2540 part 2a, #7607); there is no zone dropdown, no Map | List switch and no remembered view. On a tablet or till the bar's band runs the full width, but the four buttons sit in the order column's place at the right, with nothing at the bar's left: 420 px with 98 px buttons sideways, 400 px with 93 px buttons upright. They keep the same place, to the pixel, on Tables, the Counter list, Bills and an order (owner, 20 Dec 2026 21:06, "Right, like the order (Recommended)", and 27 Dec 2026 11:51). The panel beside a room's map has the order column's width and both its edges (`orderColumnWidth`, `apps/till/src/screens/order-column-styles.ts`). It meets the right edge of the screen, with square corners and no border on that side; its left corners stay rounded, like the map's (the square corners: lane P, not an owner decision; A2518, #7520). On a phone the four buttons share the full width, and the menu sheet from Menu ends above the bar. More's count badge sits at its icon's top right. The signed-in person's name is only in More. More rises from the bar as a sheet joined to it, at the right on a tablet or till, in the order: the person's row with their clock buttons under it (Start break and Clock out; End break, teal; or one full-width Clock in); Waiting for you, only while something waits (Hours to approve, Department transfers, each with its amber count); Cash, where the device can open a drawer (Cash in or out, Close the drawer, Take a float); Department transfers, only when there is something to act on and it is not already under Waiting for you; the selected room's layout, only when a room is selected; Set someone's PIN (below); This device; Dashboard (below); Help, at every width; Log out, last. Collection lists and kitchen screens open from Kitchen on All zones. This device holds Theme, Vibrate on button press where offered, Hardware, Profile where offered, Choose zones on the floor, Report a problem and About Waitron, in that order (A2084 2b-i, #6420; Help and Log out, the spec §2; the kitchen rows' move, the owner, 19 Dec 2026 19:26, option 1; the room's layout in this sheet and Choose zones in This device, the owner, 20 Dec 2026 10:19, "Keep both as placed (Recommended)"). A float already taken shows as a card under the clock buttons. Rows look like `wt-menu-row`, 48 px tall with 14 px labels and no leading icons; the person's name is 16 px bold. Only This device has a second line, and nothing is written under the person's name. Each group opens with a line above its first row, and so does a step under its title; 12 px with no line separates Waiting for you from the rows below it. On a phone, the till's bar and an open More sheet end at the top of the browser's bar, and the sheet still meets the till's bar (A2041, #5969, 13 Dec 2026; Sign in: PIN and approval steps, Keys). On a tablet or till's order screen, the bar sits under the right-hand order column only, its four buttons sharing that column's width, and the menu runs to the bottom of the screen (owner, 20 Dec 2026 11:13, replacing frame 17's full-width bar and the name at its end); the line between the menu and the order column stops where the bar starts, as drawn (owner, 20 Dec 2026 21:12). Tables and Menu in the bar replace the order's ⌂ and the foot's Menu; the arrow in the order's title goes back to the order's own place (Top bar and title row). On a table's order, Pay is at the left and Send at the right; on a Counter order, the main button is at the right, as in frames 13 and 14. The main button is teal and 1.3 times as wide as the button beside it (A2084 spec §5.9; on a table's order, the watcher). Pay covers the bar at every width, and its back arrow leaves Pay (owner, 20 Dec 2026 11:13). Every dialog that opens from the bottom over an order starts at the bottom edge of the window and covers the bar, at every width: Where does it go? and its steps, the dish sheets, and the order's and a bill's ⋮ menu (owner, 21 Dec 2026 09:11: "whenever we have a dialog pop up from the bottom, it should cover the bottom bar completely"). Two things are not such dialogs and stop at the bar, which stays usable under them: the menu on a phone, meaning any window under 800 px wide, where the order screen takes its phone layout (watcher, 21 Dec 2026 09:11), and More, the bar's own panel, joined to it at every width (watcher, 21 Dec 2026 09:18). The order screen's part was built in #6636 (A2084 2b-iii), which the owner approved on 21 Dec 2026 at 17:13. The bar on every screen, Bills and Help in More: owner, 16 Dec 2026, A2084 spec §1–§2; Tables, the watcher (A1900); no name at the bar's right, owner, 20 Dec 2026 11:13; built in #6607.
- **Before sign-in:** the names screen has ☰ at the right of the device name. It opens the same
  menu, as a bottom sheet on a phone and a panel under ☰ on a wide screen: Language and Theme as
  compact rows, each with its label at the menu row size: Language's drop-down list at the row's
  right (Patterns, "Choosing one"), and Theme's joined pick-one bar. Then Report a
  problem, About Waitron, and Choose another device where offered. The device chooser on a demo
  venue or a development box has the same ☰ at the right of its heading, without Choose another
  device. The PIN steps have no menu, and kitchen screens keep their corner controls. Owner
  decision: `p0b` (`mockups/2026-12-09-calmer-phone-till/`), 10 Dec 2026; the compact rows, "Keep compact rows
  (Recommended)", 17 Dec 2026 (the watcher's 09:53 note in lane G's questions); built in #6320;
  Language as a drop-down list, 22 Dec 2026, built in #6873.
- **Demo and Preparation:** a demo venue shows a grey `wt-lozenge` reading "Demo" / "Demostración",
  and a venue in preparation "Preparation" / "Preparación", beside the person's name in ☰, at the
  top right of the PIN screen, and beside the title of Cash («Efectivo») and Other card machine
  («Otro datáfono»), for a table's bill and a counter sale. Pay's first screen and a connected
  reader's payment have none, and nor does a card confirmed by hand inside a sent Counter order,
  which has no such title. No till screen has a strip for it, and a live venue shows nothing.
- **Owner decision, the order, sizes and badge:** 9 Dec 2026 (A1975; row size "B: money kept
  (Recommended)", transfers "Leave it off (Recommended)"); frames `m1a`–`m1h`, `p1b`, `p1c`, "Build it
  as drawn (Recommended)", 10 Dec 2026. The badge beside the name, and Take a float in Cash alongside
  the card under the name: the watcher, 16 Dec 2026 (#6216). The badge on Cash and Other card
  machine: the owner, 23 Dec 2026 12:08, "Yes, on those two pages (Recommended)" (A2305, #7008).
- **Where the Dashboard's kept emails are:** a staff invitation kept on the box names the page as
  the person sees it: **Email** in Preparation, **Email inbox** («Bandeja de correo») in Demo. In
  Preparation the page search finds Email by either name (the watcher, 27 Dec 2026 13:55; A2527,
  #7533; not an owner decision).
- **You:** the person's row ends in an arrow and opens You: their name and email, then Department
  («Departamento») on its own, only while clocked in or on a break and on several departments' tips
  lists, then My hours and My schedule, then Change PIN, Language and Phone. Department opens a page
  like Language, in the same column: one `wt-choice-tile` row for each department, then Both
  («Ambos») or, with three or more, All («Todos»). A press saves and goes back; a refusal shows on
  that page. There is no Your time row, and Language is in You,
  not This device. In the sheet, You's groups are plain edge-to-edge rows 16 px apart, each
  opening with one line and with none under its last row. On an account visit they are rounded,
  outlined groups.
- **Set someone's PIN** / "Poner el PIN de alguien" shows only for a person who may manage both staff
  details and staff permissions, and has no second line. It opens a list in the same sheet:
  edge-to-edge `wt-menu-row` rows with initials, the name, "No PIN yet" or "Has a PIN" in small muted
  text under it, and an arrow, with no line under the last row. Below them, in muted text: "Hand the
  device to the person to type their PIN." It lists the colleagues whose PIN this person may
  set, whether active or invited and still Pending (including after Reset login or re-enabling),
  never the person's own name (their own PIN is in You) and never a disabled account. An invited
  person reads "No PIN yet" / "Sin PIN", like anyone else without a PIN. Saving their PIN makes
  their account Active in Users straight away; they can set a dashboard password later from an
  emailed code and keep the PIN. What a name opens: "PIN and approval
  steps".
- **Dashboard** / "Panel" (`DASHBOARD_NAMES`) shows only for a signed-in person who has a Dashboard sign-in method,
  and has no second line. It opens the serving box's Dashboard in a new tab; the till stays where it
  was. The row ends in the shared new-tab icon (`wt-icon` `open-in-new`) in the same muted grey and
  at the same size as Help's question mark, in line with the other rows' arrows, and its spoken name
  says it opens in a new tab. Owner decision: placement and icon, 13 Dec 2026, 16:02 (lane D's
  questions, A2038, #5952).
- **This device's first rows:** On a device with a room or a counter, This device opens with Starts on, two side-by-side
  `wt-choice-tile`s, Tables or Menu («Mesas» or «Carta»), with Menu
  chosen until somebody chooses Tables (owner, 27 Dec 2026, A2518, #7520; the tiles, frame 15, `o5`,
  of `mockups/2026-12-16-order-first/`), then, with two or more counters, Counter for named
  orders, a `wt-menu-row` naming the saved counter or "Ask each time" («Preguntar cada vez») with an
  arrow, then the rows listed under Use. Counter for named orders opens a step of `wt-choice-tile`
  rows, Ask each time first and the current choice marked; Back returns to This device.
  When somebody signs in on a device that starts on Menu, the page behind stays, the counter's list or
  Tables in a room, with any notice and its Try again, until a box answers and the first order lists
  have been read. Then a new order opens by itself, unless somebody has already pressed something on
  that page. Menu always opens an order at once, and so does New order where it shows, also while a
  list cannot be read. A later failed read never closes an order that is open (the watcher, 27 Dec
  2026 14:20 and 14:48, not an owner decision; A2518, #7520). After a counter order's Send or Pay, a device that starts on Menu opens a fresh order and one that starts on Tables opens the counter list. Send never opens payment, at a counter paid first
  either: the order is paid from the counter's list or Bills (the watcher, 27 Dec 2026 12:09, not an
  owner decision). When an order started without a place is sent to a pay-later
  table, Menu opens a fresh order and Tables opens that table's room. After the last payment at a
  table, a device that starts on Menu offers New sale (the Paid entry in Current drawings). None of
  these shows a message (the owner's A2143 "Remove every such message", over frame 9's confirmation,
  the watcher, 20 Dec 2026 13:24). With no counter, Starts on works the same and there is no counter
  row. Starts on and the landing: owner, 16 Dec 2026, A2084 spec §1, §5.8 and §7; the counter step,
  the watcher, 20 Dec 2026 13:24 (not an owner decision); built in #6556; with no counter, and after
  a table's payment, A2445, #7450.
- **This device** has no second line (owner, 23 Dec 2026, 14:38, "Remove 17, keep 17
  (Recommended)", A2317, #6973).
- **Every other till ☰ menu** (`menu`, `tillMenu`) takes the floor ☰'s rows where they apply, its order and its no-icon look, from one shared builder; the builder does not exist yet (lane E's A1913).
- **The count of open questions:** while Check your times questions are open, the person's row in ☰ and
  the **My hours** row inside You each carry an amber `wt-count-badge` of their number before the arrow,
  as the Waiting for you rows do. The person's row is spoken as their name, their clock state, then "My
  hours" and the number. These questions put nothing on ☰ itself: its number is for incoming transfers,
  and its dot means "on a break".
- **Owner decision, the count:** 9 Dec 2026; frames approved 11 Dec 2026, A1979 `h4`, `h4b`, `h4d`; which rows, now that Your time has gone, 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#the-tills-bar-and-its-more-sheet)).
- **Owner decision, You and Set someone's PIN:** frames approved 11 Dec 2026, A2010 `t1`–`t5` and `m1`
  ("Current drawings").
- **Owner decision, invited people on Set someone's PIN:** 12 Dec 2026 10:42, "Yes to all three
  (Recommended)" (desk `done/20261211-2236-d-a2010-first-pin.md`). People put back to Pending by
  Reset login or re-enabling are included (watcher, 14 Dec 2026 08:47, A2010).
- **Owner decision:** 26 Nov 2026, the till spec §9.1, §9.9, §9.10 and §14; every ☰ alike, 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#the-tills-bar-and-its-more-sheet)).

### Lateness on the till's floor (till)

- **One word and one colour:** wherever the floor says a table or a Counter order is late (the map, the jobs list, the Key, table details, All zones' rows and the Counter's own list), it says Late in amber or Forgotten in red, with the minutes after it: `Late 12 min`, `Forgotten 23 min` (Spanish `Retraso 12 min`, `Olvidado 23 min`, never «Olvidada»). Table details and the Key show the word alone. In the jobs list the row's edge and minutes carry the colour. On the map a late table writes the word under its name and its minutes on the line below, `12 min`, or `12′` where `12 min` has no room; a table too short for those lines writes `Late 12′` on one line, and one too small for that shows its name only (`latenessJob`, `apps/till/src/state/floor-look.ts`, drawn by `packages/ui/src/floor-map-caption.ts`). Round and oval tables fit their words inside the curve (next rule). A late table pulses slowly in amber, a forgotten one quickly in red.
- **Words inside a round table:** on a round or oval table that is not joined to another, room is judged inside the curve at every screen width. The full words show only where they fit a box seven-tenths of the table's width and height, and that box is at least four times the name's type size tall. Below that, the table writes the short job and time on one line (`Late 12′`). Where that does not fit, it writes them on separate lines, each inside the curve at its own height; there the time stays in full if it fits and the job has no shorter word (`Forgotten`, `23 min`). On a circle with no outline and no allergy badge, the short label also shows on one line where its letters fit inside the rim, down to a table about 45 px across (`Pay 3′`). A table too small for these shows its name only, with its colour and any ring. The amber or red ring is 4 px on every table, the smallest included, as the Key shows it.
- **Food on its way is grey:** its row's edge and time in the jobs list, the thin frame on its map table, and its label wherever a table's labels are drawn, "Food on its way" («Platos en camino») with a grey edge. Amber always means somebody is needed.
- **Needs clearing or moving is dashed amber:** the row's 6 px left edge in the jobs list, the border on its map table, its swatch in the Key and its zone's dot. The row's edge always belongs to the job the row names, so a row led by Held stays grey.
- **A receipt to correct is solid amber:** a table with a reopened bill not yet closed, whose receipt or invoice still stands, says "Receipt to correct" («Corregir el ticket») or "Invoice to correct" («Corregir la factura»), with no minutes, whether or not the bill has been changed. A table with both, or too small for the full words, says "To correct" («Corregir»); a smaller one shows its name and colour only. It ranks just below Not sent and above Food on its way. A table that is not on the plan says it in the Unplaced box as that box's other jobs do: an amber outline chip with the receipt icon, in the same order of urgency, the tile itself not amber. A bill you reopened shows as soon as you are back on the floor, somebody else's a minute after they reopened it. A first bill left with nothing to pay has no mark. The floor's table menu says it in the amber warning strip; the order screen's top band leaves it out. (Drawing `mockups/2026-12-24-a2369-close-button/` `4a`, `4b`; owner, 24 Dec 2026 15:59, "Yes, as drawn (Recommended)". Not owner decisions: the rank and when the mark appears, the watcher, 27 Dec 2026 08:08; "To correct" for both documents, the table menu, the top band and the chip, lane P's reads of #7488; A2369, #7488.)
- **When:** a table shows grey Food on its way from five minutes after a dish is sent, only while every waiting dish is still inside its station's **Late after** time (owner, 26 Nov 2026, the till spec's floor table). It turns to amber Late when any dish reaches its station's **Late after** time, so a station set to five goes straight to Late, and to red Forgotten at that station's forgotten time. A table shows the minutes of its oldest dish in its most urgent group, Forgotten first. A Counter order shows its age from its oldest dish still being prepared, and turns Late at the same station time. The kitchen boards keep their own warnings. (Late at **Late after** and the Counter's order age: watcher, 14 Dec 2026 20:00 and 20:15, A2055, built in #6068; not an owner decision.)
- **A zone's alert:** a 12 px dot in the alert's colour: green for dishes ready to collect, red for Forgotten, amber for Late and the other jobs that need somebody (a guest's call, a guest's order waiting for a waiter, an allergy alert and a receipt or invoice to correct included), purple for a table that wants to pay, blue for an order not sent or a delivery, grey for food on its way, and a dashed amber ring for a table that needs clearing or moving. In the zone list the dot stands alone and its words are for a screen reader only. On All zones the words and minutes follow it on one line, in the same colour, 15 px (`Forgotten 23 min`). When they do not fit beside the name, the whole alert goes under it.
- **All zones (the till's home):** one boxed row for each zone (`wt-choice-tile size="row"`, at least 56 px tall, 8 px apart, 16 px from a phone's edges, three to a line on a wide till). Counters come first, then seating areas, then Parked, then Kitchen, at every width; counters sit under Counters and seating areas under Seating, those two labels only when the device has both. Within each group the zones are in name order, never sorted by urgency. A row has the name in bold 17 px, then that zone's most urgent alert, then ›. On All zones' rows only, Forgotten comes first, then Late, then dishes ready to collect. The map and the zone list also use name order. With no alert, a seating area says how many tables are free ("5 free") and a counter how many orders are ready ("2 ready"), in grey with no dot; a counter with none ready says nothing. A due booking shows as "Booking due at 20:30", in amber, when nothing more urgent is waiting. There is no map, card, Key or jobs list. A waiting transfer keeps its own row above the zones.
- **Parked on All zones:** after the zones, under Parked, newest first, each the Counter's plain parked row, not frame 1's boxed tile: the number and the table its bill came from, then one grey line with the dishes, who parked it most recently and the minutes since, the time never cut; the amount at the right, with what is left to pay under it. Tapping the row opens the order; it has no › and no ⋮. It lists only orders parked at counters this device can use (the watcher, 17 Dec 2026 15:41; not an owner decision). Plain rows: owner, 17 Dec 2026 22:50, "Land, then rows (Recommended)" (#6338).
- **Kitchen on All zones:** last, under the grey group label Kitchen / Cocina, shown only when there is a row. One boxed row (`wt-choice-tile size="row"`, the zone rows' piece, three to a line on a wide till) for each kitchen station this device can open or collect from: the station's name, then its status on the same line. Dishes to collect show as the collect alert, with its green dot and words ("Collect 2 min ago"); the Pass's "1 to send out" keeps its green dot. A station's cooking count is muted ink with no dot ("1 cooking"); with an alert it follows it after " · ", also muted (the tile's `hintSuffix`). A station with nothing to show keeps its row with nothing after the name. When the status does not fit beside the name, the whole status goes under it, as a zone's alert does. A row with one destination opens it directly. A station with both a collection list and a kitchen screen opens a sheet headed with the station's name, offering To collect and Kitchen screens (Para recoger, Pantallas de cocina) (`wt-step-sheet`, `wt-answer-row`). Kitchen is not shown on Bills. Owner, 19 Dec 2026 19:26, option 1, landed by the owner 20 Dec 2026 10:14 (#6420); both marks on one row and the choice sheet: the watcher, 19 Dec 2026 19:55, not an owner decision. No frame.
- **All zones while the box can't be reached:** the notice takes its own space above the zone rows, under a waiting transfer's row. Parked rows and the transfer's row are faded and cannot be opened. Rooms and counters still open.
- **A room's title line:** 60 px, white, across the full width at the top, the room's name 20 px in and 18 px semibold, nothing at the right, a hairline under it. It stays below every notice. Bills has the same title line (A2540 part 2a, #7607). On a phone held sideways it is left out while the bar names the room.
- **One zone chosen, nothing from another zone:** no line naming another zone's job or a counter's ready orders, under the map, under the list or at the top of the jobs column. The one exception is the bar for a guest's waiting order, which shows whichever zone is open. Ready orders show in the zone list, on All zones and on the Counter's own list.
- **Owner decision:** drawings `a1`–`a7` approved 9 to 12 Dec 2026 ("Current drawings", "One alert per table"); "Grey" for food on its way, 9 Dec; the bigger dots, 9 Dec ("accept, but make the dots bigger"); "It goes", 9 Dec, and "Yes, the line goes", 12 Dec 12:07; built in #5888, landed 13 Dec 2026. The dashed edge on a Move the table row, 16 Dec 2026 09:48, "Dashed amber (Recommended)" (#6205). All zones as a short home, the venue's order within each group (name order since A2523: a proposal the owner was told of, not an owner decision) and "5 free": owner, 16 Dec 2026, A2084 spec §1 and §3, frames 1 and 16. Counters above Seating, then Parked, at every width, and the screens as built: owner, 17 Dec 2026 09:49, "Put counters first, then land it" (desk `done/20261216-1926-j-a2084-pr1-look.md`; #6245). Forgotten, then Late, then dishes ready to collect on All zones' rows: owner, 17 Dec 2026 09:42, "Forgotten first (Recommended)" (desk `done/20261216-1849-j-a2084-home-alert.md`). The room's title line: the same spec, §4, frame 2 without its Map/List switch. The words inside round tables as built, the 4 px ring on every table, and the dashed amber outline shared by clearing and moving: owner, 21 Dec 2026 09:23, "Right: keep both, land (Recommended)" (#6652). Not owner decisions, the watcher, 16 Dec 2026: the transfer row (12:13), no List until 2a (15:16), no title on a sideways phone (18:02), Parked for this device's counters only (18:54). The due booking's fallback and the switched-off parked rows: lane P's first read of #6245, cleared by the watcher ([receipts](docs/developers/design-decisions.md#lateness-on-the-tills-floor-till)).

### Lateness on the order screen (till)

- **A late course:** a sent course that is late shows Late in amber or Forgotten in red with its
  minutes, as the floor says them (`Late 12 min`, `Forgotten 23 min`; `Retraso 12 min`,
  `Olvidado 23 min`), in the heading's small spaced capitals on one line, on the heading's amber
  or red tint, which runs to the edges of the dish rows, with the timer before the course name.
  The timer, the name, the state and a folded course's count (`2 to serve`) take the same colour,
  and the course keeps all of it while folded.
- **Another bill's late course:** when another bill at the table has a late or forgotten course,
  one line under the top names it, `Bill 2 · Drinks · Forgotten 16 min`, with the timer and an
  arrow; a tap opens that bill. That line is the shared warning strip, red for Forgotten and amber
  for Late.
- **The Bills picker:** each affected bill shows its course, when known, and its wait under its
  name, `Drinks · Forgotten 16 min`; the bill on screen keeps its tick, and each other waiting bill
  shows the timer in its wait's colour in the tick's place.
  A reopened bill shows, by the same rule as the floor, "Receipt to correct" («Corregir el ticket»)
  or "Invoice to correct" («Corregir la factura») there in amber, with the receipt icon in the
  tick's place; the bill on screen keeps its tick. A bill that is also late keeps the timer and
  shows both lines. Every such line starts level with the bill's name, close under it. (Drawing
  `mockups/2026-12-24-a2369-close-button/` `4c`; owner, 24 Dec 2026 15:59. The bill on screen and a
  late bill: not owner decisions; A2369.)
- **Check the table:** at the top of the order, the shared warning strip with Snooze 5 min and
  Checked under its words. No fading Forgotten pop-up.
- **Owner decision:** the late course, owner boards `b1` frames 1–2, `b3` frame 12 and `b6` frame
  13, 9 Dec 2026; the line naming another bill and its tap, 13 Dec 2026 ("flag which Bill is
  forgotten, and allow switching to that bill by clicking the Forgotten banner"; `b1` frame 3); the
  Bills picker, `b2` frame 6; no pop-up, 13 Dec 2026. That line as the shared warning strip, lane
  K's build read by lane P, not an owner decision; Check the table as the floor list's `a1b` strip
  (#5792) in place of `b3` frame 12's single line, the watcher, 17 Dec 2026 08:40. Built in #6316.

### The floor map's Key (till)

- **Use:** `till-floor-key` (`apps/till/src/widgets/floor-key.ts`) on every till floor map: a small **Key** button in a room map's top right corner, at every width. A list has none. On a map fitted to the screen it never covers a table or a badge: only a room with a table in that corner is drawn lower or smaller. While "Can't reach the box" sits over a room's map the Key is not shown, an open one closes, and no table moves. A refusal floats at the map's foot and leaves the Key in place.
- **What it opens:** a till sheet, or a panel beside the button on a wide screen, titled Key; the title stays while the rows scroll. It lists every table colour under Colours, every border under Borders and, side by side under Icons, the small icons: Held, in the jobs list, and Not sent, in the jobs list and on a table's corner («En espera», «Sin enviar») (owner, 9 Dec 2026, "Bare icon + key line"; frame `a2d`; #6029). Each swatch is drawn with the map's own styles, rings included, and a row that names a job uses the words the map shows: food on its way is the 2 px grey border, Late the 4 px amber ring, Forgotten the 4 px red ring, and only Free has the 1 px grey edge. A table with nothing needed reads "Seated, nothing needed" («Ocupada, sin tareas»). "Not sent" has no second line. Needs you also names Calling, Allergy alert, Order waiting and a receipt or invoice to correct («corregir el ticket o la factura»).
- **Rows:** 44 px tall, words 14 px; a line runs the full width under each row, with none under a group's last row.
- **A change to a table's colour, border or words on the map changes the Key in the same pull request.** `apps/till/src/state/floor-key.test.ts` fails when the map gains a colour, border or state the Key does not list; nothing checks a change of words.
- **Owner decision:** 1 Dec 2026 (`2026-12-01-till-floor-plan-fit-swipe-design.md` §9, drawing `key.html`); asked for again 9 Dec 2026. The rings, rows and words, drawing `a2d`, approved 12 Dec 2026, built in #5888. The drawing's "Or dishes to deliver" under Not sent went when a transfer began seating the order at its table (owner, 10 Dec 2026, `docs/backlog/till.md`; #6199). The map's words, the panel beside the button and hiding under "Can't reach the box": as built, none recorded from the owner. Staying visible during a refusal: the watcher, 16 Dec 2026 01:49 (A474, #6181), because the box floats at the map's foot (frame `r10`, owner, 9 Dec 2026); not an owner decision ([receipts](docs/developers/design-decisions.md#the-floor-maps-key-till)).

### The unsent pencil on the floor map (till)

- **Use:** set `unsent` on a `wt-floor-map` table. A table with an order not sent, anyone's, carries a round 26 px pencil on its top right corner, or on the rim of a round table, whatever the table's colour. On a turned table that is the corner furthest up and to the right, or the top one when two tie, so a diamond's is its top point. No word or pencil for it is drawn inside the table. Tables pushed together share one, on the highest table, or the one furthest right when several are level.
- **The table under it:** solid blue when no more urgent job gives the table its own colour. A table to clear, or with food on its way, keeps its word and border on that blue; one with a receipt or invoice to correct keeps its words.
- **While somebody else is taking the order:** no pencil, no solid blue, no Not sent row, icon or zone dot, and no Unsent on a table that is not on the plan. The table shows its next state, at least «Seated, nothing needed», never Free, and nothing says that somebody is in the order. Another person's order counts as being taken for a minute after its last save; then all of it comes back by itself. Your own unsent order always shows. A table with several unsent orders shows as not sent as soon as one of them has been left.
- **Room for it:** on an upright or single round table its centre stays at least 19 px (13 px for the small one) above and to the right of the table's centre, so it never covers the table's name. On a turned table or an uneven join it sits on the corner or rim itself; where that is less than 19 px above the centre and the name is drawn, it stays at least 26 px to the right, at either size. A table too small to show its name keeps the pencil on its corner. An allergy mark is always drawn over it. A map with a Key always leaves room for it, so no table moves when an order starts or is sent.
- **The way back to an order left part-way is the table itself:** no row of table buttons above the map, in a wide handheld's bar or in Bills' bar.
- **Owner decision:** 9 Dec 2026 and frames `f1`, `f3`, approved 10 Dec 2026, "Build it as drawn"; no pencil while somebody is taking the order, frame `f1b`; built in #6238 and #6256. Not owner decisions: the minute, and your own order always showing, the watcher, 12 Dec 2026; a real corner on turned and joined tables, the watcher, 16 Dec 2026; which corner, the 26 px and tables not on the plan, lane P's reads of #6256; a table to clear or with food on its way keeping its word and border, the watcher, 16 Dec 2026 16:07; the room left for the pencil and the allergy mark on top, lane P's reads of #6238, 16 Dec 2026.

### Answering "Check the table" (till)

- **Use:** two secondary buttons, **Snooze 5 min** and then **Checked**, side by side on a line of their own under the warning's words, their left edge level with the words, 44 px tall. The same two, in the same order, wherever staff can answer: the table's row in the floor's jobs list (`apps/till/src/screens/floor-job-list.ts`), and the warning strip (`tableWarningBand`, `apps/till/src/widgets/table-status.ts`) in the menu that opens when a table is held on Tables and at the top of the order.
- **What they do:** Snooze 5 min hides the warning for five minutes. Checked clears it and restarts the department's full quiet-table countdown. While either is being sent, both are greyed. "Take the order" has Snooze 5 min alone.
- **Owner decision:** 12 Dec 2026, approved as shown ([receipts](docs/developers/design-decisions.md#answering-check-the-table-till)).

### Answering a guest's call (till)

- **Use:** **On my way** («Ya voy») for Calling and **OK** for Allergy alert, in that order: secondary buttons, 44 px tall, each under its own words, their left edges level. They are in the table's row in the jobs list, the menu that opens when a table is held, and the top of the order, also when another job leads. A free table that calls has **On my way** in its row and its menu. In the menu and the order each job is its own amber strip, with no icon. Calling gives its age, "just now" and then the minutes, in amber in the jobs list even under Forgotten. Order waiting has **Review** in the jobs list and first in the table's details, 8 px above the main button with no line between them; the details also have **Move the booking** while a booking is due. For joined tables each action works on the table that has the job: when several have one, the longest-waiting call first, and for clearing, a booking or a delivery the table that was opened first. The line under the heading then names the table that needs clearing ("7 needs clearing", «7 está por recoger») (the watcher, 28 Dec 2026 02:17 and 02:58; A2540 part 2a, #7607). A till that cannot take orders shows the words without the buttons.
- **What they do:** On my way ends the call and tells the guest. OK clears the allergy alert only.
- **Owner decision:** `mockups/2026-12-22-online-ordering/` `s5` 1 and 2, approved 22 Dec 2026; one row for each table with every answer in it, in place of the drawing's row for each job, and the strips on the order, 24 Dec 2026 09:45, "One row, land it (Recommended)" (#7019).

### Top bar and title row

- **Use:** till: `wt-top-bar` (back as ‹ and a word, title in the centre, one outlined icon button at the right). The order screen's top is one line and nothing else: the title, centred, and ⋮ (the bill's menu, or the table's menu at a table with no bill, in the same outlined box with the same large dots) at the right, and a back arrow at the left, icon only, its name spoken ("Back to {place}", «Volver a {place}»). The arrow opens the counter's list, the table's room, or All zones for an order with no place yet and for a room this device does not show; on a device with one counter, an order with no place opens that counter. A paid counter order opened again from the counter's list has it too; the page straight after a payment keeps its own Back to {place}. A new order with dishes is parked and an empty one leaves nothing; dishes added to a sent order or a table stay on it, not sent. A refused save stays on the order with the red line. The arrow is off while a payment, a send or a table order's save is running. On a phone, the menu has the same arrow, at the same size, at the left of the menu's name, while the order has no dishes. With two or more bills the title ends in ⌄, which only picks a bill. At a table, a reopened bill's title ends in "· Reopened" («Reabierta»), after the table's name and, with two or more bills, the bill's, in the grey of the bill's name, until the bill is closed again: "Dining 1 · Reopened", "D5 · Bill 1 · Reopened ⌄". There is no blue note on the order. (The word and its place: lane P, 27 Dec 2026 20:35, not an owner decision; A2531.) On a Counter order the title has no ⌄. A till Back that returns to the Counter shows the Counter's name (Counter, «Mostrador», «Taulell») and speaks the full phrase ("Back to counter", «Volver al mostrador», «Torna al taulell»), on Station, Pass and My schedule, in every language. Menu Add and a dish's Options, sent or unsent, draw Back as the arrow alone, its name spoken and not shown, in place of × (watcher, 15 Dec 2026 06:05). An unsent dish's Options has nothing else in that bar. Dashboard: `titleRowStyles` (`apps/dashboard/src/widgets/title-row.ts`): the page's h1 at the left, its main action, or a ⋮ with its rare ones, at the right.
- **Owner decision:** till, 26 Nov 2026, the till spec §14.2; the order screen, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §1); the Counter's, 9 Dec 2026, A1988 §4.1, and 13 Dec 2026, A2043; Back named after the Counter, as Station and Pass were built (#4934) and the watcher extended to My schedule, 14 Dec 2026 (#6012); the order's back arrow, on a table's order too, and in the phone's empty menu, 27 Dec 2026 16:10, "Yes, as drawn (Recommended)" (A2519, #7550); All zones for a room this device does not show, the counter's name on a device with one counter, the arrow off while a table order saves and the page after a payment, the watcher, 27 Dec 2026, not owner decisions; dashboard, approved page by page (Card readers, 4 Dec 2026; Printers, `2026-12-01-printers-page-design.md`); no general rule recorded ([receipts](docs/developers/design-decisions.md#top-bar-and-title-row)).

- **A title that may wrap** (the seat dialog, Name this bill, the refund panel, Station, Pass, Close without paying; `wt-top-bar`'s `wrap-heading`): the title stays centred and wraps, balanced across its lines, rather than crowd the back button. Each side keeps room for the ‹ and about 64 px of label, so a short one such as "Cuenta 1" or "Compte 1" is whole; a longer one is cut with "…", except on the refund panel (`keep-back`), where each side widens to the Back label, up to about a third of the bar, the title wraps to make room and stays centred, and a label of several words may wrap; only a label too long for that is cut (lane P's read of A2118, #6488; not an owner decision). The bar grows to fit, with a small space (`space-1`) above and below.
- **Decision:** the watcher, 14 Dec 2026 03:48 and 04:30 (#5992), not the owner.
- **Larger text** (every till `wt-top-bar` without `wrap-heading`, except the order screen's): in a bar narrower than 18.7 lines of its title (`18.7lh`: under 337 px at normal text, 431 px at 125% and 130%, 673 px at 200%, so every phone held sideways at 200%), a title or subtitle too long for one line wraps onto balanced lines instead of ending in "…". Back and the action stay level in the bar's usual 56 px top row and the bar grows downward; on a phone held sideways at 200% with a subtitle, that puts Back about 9 px higher, and the keypad's last row may need scrolling. The title is centred between Back and the action, not on the screen. A bar narrower than 337 px wraps even at normal text: a 320 px phone, or a narrow panel on a wide till. A wider bar keeps a long title on one line ending in "…", which at 125% and 130% includes screens from 431 px (such as a 440 px phone). The order screen's top stays one line at every size (`single-line`), its name ending in "…". On a reopened bill the bill's name is cut first; when there is room for no more than about a letter of it, it goes completely, with its dot, and only then is the table's name cut. "Reopened" and the ⌄ are never cut, and a screen reader always hears all the names. The dot before a reopened bill's name is grey, like that name, because it goes with it; on any other bill it is bold, like the table's name. On any other bill with ⌄, only the bill's name is cut. (Lane P's reads of A2531, 28 Dec 2026, not an owner decision.)
- **Decision:** the watcher, 17 Dec 2026 01:15 (lane G, A2095; plan cleared 00:28), built in #6292; not the owner.

### Sub-page heading

- **Use:** no shared piece yet.
- **UNDECIDED:** two approved forms. A335 (owner, 8 Oct 2026): "<parent> ›" on a line of its own above the page's `h1`, the parent an underlined link inside a named `nav`, and a short fact in brackets after the `h1`. The menu editor (owner, 24 Nov 2026, `docs/superpowers/specs/2026-11-24-menu-editor-redesign-design.md` decision 1): one line, **Menus › Casa Delgado**, at a list page's heading height, with no brackets; that spec replaces A335 for the menu editor, and, as the spec writer's own call, for the set menu's page that shares its heading; other sub-pages were left unchanged.

### ☰ and ⋮

- **Use:** ☰ (`hamburger`) opens a screen's own navigation and tools, once per screen, as More in the till's bar does (`apps/till/src/widgets/floor-bar.ts`) and the kitchen device header's ☰ does on Station, Pass and Pass display. Both draw it with `screenMenuIcon` and `screenMenuIconStyles` (`apps/till/src/widgets/screen-menu-icon.ts`): a 22 × 22 px icon whose three bars snap to whole pixels, each 16 × 2 px at 1×. In the till's bar it is drawn at the bar's 26 px icon size, in the button's colour. ⋮ (`kebab`, `wt-row-actions`' default icon) opens the actions of one item, once per row or card. Beside a Dashboard page's title it may hold the page's rare actions, never its main one (Find a customer, owner, 24 Dec 2026 17:37, "Yes, build it (Recommended)").
- **Owner decision:** none recorded for the rule; the kitchen header's ☰, 13 Dec 2026, 14:17 ("☰, as the rule says (Recommended)"), built in #5964.

### Help bubble

- **When:** only for an explanation too long for a field's hint, a field that starts filled in, or a control with no text box, such as a file picker or a dropdown that starts empty; it stands beside the field, outside its box (owner, 3 Oct and 3 Nov 2026). A tick's reason is never behind one (Inputs / Fields, "Tick lists").
- **Use:** `wt-help-tooltip mode="help-mode"`, shown only while Help is on; in Setup the "?" always shows (owner, 18 Oct 2026, A582). A few short sentences: the main points, what people would not find by trying, and a guide link (owner, 3 Nov 2026, A1315).
- **A guide on the box's own screen (Dashboard, Setup and handover):** in a browser running on the box that serves the page, every guide link in the Dashboard, in Setup and on the handover page opens in the till's guide sheet over the page: `waitron-guide-sheet` (`packages/ui/src/guide-sheet.ts`), a `wt-modal size="full"` titled "Guide" («Guía»), the guide in a frame that follows the theme, and Close alone at the left of the foot, 44 px tall as in the Dashboard's other windows (52 px on the till). The spare serves the page of a planned handover, so on the main box's own screen the Dashboard's Servers page and the Progress link on the stopped main box's page add `#box-guides` to its address, and the guide opens in the sheet there too. The replaced main box's page adds it to the new main box's Dashboard link as well, and that Dashboard remembers it in the tab after a reload (the watcher, 27 Dec 2026 07:04 and 09:02, #7489; not an owner decision). A link to another guide opens in the same sheet. Close goes back to the same page, with any open window and anything typed still there; on the handover page, when the link has gone meanwhile, the keyboard goes to the page's heading. The page a box shows when another box has replaced it keeps its plain guide link, which replaces the page, on purpose. On any other computer or phone a guide opens in a new tab or in place of the page, unless the handover page's address was copied with `#box-guides`. The watcher, 27 Dec 2026 01:56, 02:18, 03:34 and 06:48 (A2481, #7436, #7469); not an owner decision.
- **Not yet true:** nothing starts the box's own screen yet. On that screen, guide links would still leave the page in Setup, when it carries on after an interrupted setup without a reload (A2490).
- **Owner decision:** 18 Oct 2026 and 3 Nov 2026 (`.claude/rules/ui.md`).

### Open on your phone (the box's own screen)

- **When:** on the box's own screen, a Dashboard button that would save, browser-print or choose a file, and a link that would open a new window, open one small window instead, "Open on your phone" («Abrir en el teléfono»): a code, the address under it and Close at the left. A page on this or another Waitron box adds "On the same network, scan the code or open:" above the code. This box's own pages use its number address. Without a network address the window says "The box has no network address for the phone." Ordinary browsers keep the file controls.
- **The address** is the page the person is on, except: a file-ready notice opens Backups or Invoices, a VAT correction opens VAT return, and any other link keeps its own. Guides open in the guide sheet (Help bubble).
- **The recovery pack and codes:** no recovery pack or master key is made there. Overview's **Download a new recovery pack** shows the network line, a code that opens Overview, the short Dashboard address, and **Close**. New recovery codes have no Download and are copied by hand.
- **Problem reports:** Report a problem shows only when the report can be saved. Preview and Send stay as they are, with no Download before or after saving. A report already on Diagnostics downloads through the phone window.
- **Not yet true:** nothing starts the box's own screen yet.
- **Owner decision:** the window, 27 Dec 2026 16:11, "Yes, as drawn (Recommended)" (A2516, #7564). The recovery codes (18:19) and the problem reports (19:30 and 19:49) are the watcher's, not owner decisions.

### A dish's facts (till)

- **Use:** `wt-dish-facts` (`packages/ui/src/components/wt-dish-facts.ts`) wherever the till shows a dish's allergens and diet labels: icons only, a chevron with no words opens one per line.
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 13.

### The kitchen device header (Station, Pass and Pass display)

- **Use:** `kitchenDeviceHeader` (`apps/till/src/widgets/kitchen-device-header.ts`) on every kitchen device board: one row at least 68 px tall (60 px on a phone).
- **Left:** the Waitron lockup (`wt-waitron-lockup`, 26 px; 18 px on a phone), then the board's name in bold at 26 px (22 px on a phone): Pass, the station's name, or Stations. On a station screen with every visible station on Watch, the name is the watched stations' names joined by " + " ("Kitchen + Deli prep"), and the screen is a Pass display. On a station board, "n dishes to make" follows the name, muted at 18 px, except on Tabs, where each tab carries its own count; nothing else follows it. On a phone the count sits on its own line under the row; on a wider screen it moves there only when it does not fit beside the name.
- **A long name:** one that does not fit beside the logo moves whole to its own line under the logo row, with the count under it; a word breaks only when it cannot fit on a line of its own.
- **Right:** on a single station, a quiet Close for today, or Open for today (on a phone it sits below the header); on Merged neither, because each station's chip carries it; on Tabs the button names the station on screen, "Close Kitchen for today" or "Open Upstairs bar for today"; then Columns, a secondary button with its icon and word (the icon alone on a phone), which opens that board's own columns. A Pass display has no Columns: it shows a grey View only status badge (`wt-lozenge`) and always shows its three work columns. Last, a 48 × 48 px ☰, its icon the till floor's 22 px ☰ (`screenMenuIcon`), that opens a 300 px menu of 52 px rows: You, with a divider under it, on Station and interactive Pass but never on a Pass display; Language, with its drop-down list in the row itself ("English ⌄"), Theme, Text size, Stations, a divider, Help, About Waitron, and Choose another device on demo and development boxes only. Stations appears only on a station screen whose profile allows more than one station; its value sums up the choices, "2 controlled · 1 watched", or "Kitchen · 1 watched" when one station is on Control, and wraps only between its parts, so each count stays whole ("2 a cargo ·" / "1 en seguimiento").
- **The Stations sheet:** `kitchenStationSettings` (`apps/till/src/widgets/kitchen-station-settings.ts`) in the shared `wt-step-sheet`, opened from Stations in the ☰: a 470 px side panel on a wide screen, a full-width bottom sheet on a phone. Back, the sheet heading "Stations", and the caption "Watched stations show on cards, view only", lined up with the heading as the rows are. One row per station the profile allows: its colour dot and name, 17 px semibold, wrapping between words, then a `wt-segmented-control` of Control | Watch | Off whose labels never break inside a word in any language. Control is left out for a profile without "Marks dishes ready"; Off is left out on the last station still on Control or Watch. The device keeps the choices, as it keeps its theme. With two or more stations on Control, a last row, "Stations I control", offers Merged | Tabs; the device remembers that choice and the last tab, and starts on Tabs when none is saved.
- **Text size:** the ☰'s Text size row offers Normal, Large and Extra large («Normal», «Grande», «Muy grande»), opening under the row as Theme's choices do (`menuChoices`, `packages/ui/src/theme-choices.ts`). The device keeps the choice, as it keeps its theme; it never changes the venue's till text size. Large draws everything inside the board (column headings, cards, dish rows, Overview and its width, column tabs, Station tabs and station chips) at 1.15× and Extra large at 1.30×; the header, the ☰ menu and pop-up windows keep their sizes. The sizes given in this section are Normal's. When the larger text no longer fits the columns side by side, the board takes its narrow layout (tabs on a Station, a stacked list on the Pass) at a wider screen than at Normal.
- **A profile change:** when a kitchen device's profile moves it to another board, the old board stays on screen until the new one draws, never a blank page. Under the header a grey strip reads "Switching to Station…", "Switching to Pass…" or "Switching to Pass display…" («Cambiando a Estación…», «Cambiando a Pase…», «Cambiando a Pantalla de pase…»), the screen's name keeping its capital in every language. The strip is `wt-banner tone="neutral"`: the neutral badge tint (`#e8eaef`, `#4a5160` in the dark theme), no side stripe and no bottom line, 18 px bold words starting 18 px in, 12 px above the board, its height and inset from `--wt-banner-strip-height` (52 px) and `--wt-banner-strip-inset` (18 px). Everything below the header (Station tabs, station chips, column headings, columns and cards) dims to the shared disabled opacity (`--wt-opacity-disabled`, 50 %) and takes no taps; the header (name, count, Close or Open for today, Columns and ☰) keeps its full strength but takes no taps either. Screen readers hear the strip's words once, as a status. The strip goes when the new board draws. A reload that keeps the same board shows no strip. A Station board with every station on Watch counts as a Pass display: reloading it, or moving between it and a Pass display, shows no strip, and when it gains permission to prepare orders the strip reads "Switching to Station…". A move to a till starts the till normally, with no strip (spec `2026-12-11-a2008-kitchen-boards-design.md` §3.11, frame `k7`, owner, 11 Dec 2026; the shared 50 % in place of the spec's "about 45 %" and the header taking no taps, the watcher, 18 Dec 2026 05:08; `wt-banner` and the dimmed tabs and chips, 19 Dec 2026 18:28; the two shared values, 19:02; no strip on a same-board reload, 19:29; the all-Watch board counting as a Pass display, 19:55; those are the watcher's, not owner decisions; built in #6450).
- **You on a kitchen board:** You opens Find yourself, the PIN step and You (`till-lock-screen` and `till-account-visit`) in one centred `wt-dialog` over the board, one surface in both themes, sized to each step (frames `k2a`, `k2`, `k3`). Find yourself lists every active person with a PIN, A to Z, under a 26 px bold left-aligned title, with Cancel alone at the left of the foot. The PIN step has the name at 26 px, Enter your PIN, the dots, 32 px of space, then the keypad, with Cancel and **Next** side by side under it, because a PIN's length varies. Find yourself and the PIN step use the board's language. You and the screens inside it use the visitor's, while the board keeps its own. You's rows are 58 px and its clock button 64 px, with an outlined Done at the right of the foot. My hours and My schedule keep the till's top bar with Back, as in an account visit on the till. Done, or 30 seconds untouched, ends the visit. A PIN holder may clock in or out where the venue has clocking on, with every till profile rule kept. After Change PIN the visit closes and the till's full-width success toast says "PIN changed" in the visitor's language. Dish moves stay recorded against the screen.
- **Station tabs:** on a station screen that controls two or more stations, with Tabs chosen, a `wt-tabs` strip 60 px tall sits under the header (`stationTabs`, `apps/till/src/widgets/station-tabs.ts`), one tab per controlled station; watched stations are never tabs. Each tab has a fixed 22 × 22 px slot with the station's dot centred in it, the name at 19 px, and its count of dishes to make, muted. The selected name is extra bold in normal ink over a 4 px teal underline; the others are bold and muted. A closed station reads "Upstairs bar · Closed", the till's one label for a closed station, with no count.
- **A station tab's warning:** the dot warns with no words. It is the station's own colour when all is well; a 12 px solid red dot when an unfinished card is late; and the same dot inside a 3 px gap and a 2 px red ring, 22 px across, when one is forgotten. The gap is the shared red tint, `--wt-color-tab-danger-tint`. The ring flashes, and stays still and fully red with reduced motion. No tab's name moves when its dot changes.
- **A warning past the edge:** when the tabs do not all fit and a late or forgotten station's dot is in the fade or past an edge, the same dot or ring shows at that edge instead, with no words, and no tab moves. Each edge shows one mark, the ring before the dot. The mark sits in its own space on the page's background, closed by a 1 px vertical line in the border colour, 8 px clear of the ring; names slide under the line, so the mark never reads as the next tab's own dot. With no mark there is no line and no reserved space.
- **A page's tabs that carry a state (Dashboard, Box status):** each tab starts with the dot of its worst row: 8 px green, 12 px amber, or 12 px red in the station tabs' ring, which does not flash here (`packages/ui/src/tab-marks.ts`). Its slot is always there, so no name moves. A tab that is not well is read out with its state ("Box, Needs attention"). An amber or red tab out of view shows its dot at that edge, as station tabs do. On Box status up to 480 px wide, a tab has 4 px at each side and its dot a 16 px slot; the 22 px red ring reaches out of the slot only on the side away from the name, so at least 4 px stay clear between the ring and the name. The buttons Restart the box, Shut down this box (Check and shut down with a paired spare) and Automatic upgrades, where they stand side by side, have 12 px at each side. (The padding: lane P's reads, not an owner decision; A2586, #7727.)
- **Station chips (Merged):** under the header, one row of 48 px round chips, one per controlled station that is switched on, drawn by `till-station-today` with `chip` (`apps/till/src/widgets/station-today.ts`) in the shared chip look (`choiceChipStyles`). Each has the station's 8 px dot, its name at 19 px bold, its count of dishes to make, muted, and ⌄. A closed station reads "Upstairs bar · Closed", muted, with no count. The row scrolls sideways and fades at an edge with more chips past it, as the tabs do. The filters on Bills slide and fade the same way. 16 px separates it from what is below. The default station cannot be closed, so its chip has no ⌄ and no menu. A switched-off station has no chip; its work keeps its tag and still counts in the header.
- **A chip's menu:** the open chip has a 2 px border in the text colour. The menu is 300 px wide, under the chip and always on the screen: the dot and name at 19 px extra bold; "Open · 2 dishes to make" or "Closed for today", 16 px and muted; a line; then one 52 px row, Close for today or Open for today, with no "…". Each leads to the same question and manager's PIN as on a single station. A refusal shows across the full width below the row, never inside it.
- **Owner decision:** spec `2026-12-11-a2008-kitchen-boards-design.md` §1, answers 5 and 8, frames `k2` and `k12`, 11 Dec 2026; ☰ in place of the drawn ⋮, 13 Dec 2026, 14:17 ("☰, as the rule says (Recommended)"), built in #5964; the Stations row, the Stations sheet and the all-Watch name, spec §1, answers 19–22, frames `k17`–`k19`, 11 Dec 2026, built in #6017; Station tabs, spec §1, answers 11, 13, 14, 16, 17, 19 and 20, frames `k15` and `k17`, 11 Dec 2026, and the owner's look at the built strip and its edge marks, 15 Dec 2026 23:21 and 16 Dec 2026 09:33, built in #6122; You in the ☰, the centred dialog and the visitor's language, A2010 spec §4, answers 3, 7 and 8, frames `k1`, `k2a`, `k2`, `k3`, 11 Dec 2026, interactive Pass included, the watcher, 16 Dec 2026 19:08, personal clocking and the board keeping its language, the watcher, 16 Dec 2026 22:53, built in #6299; the station chips and their menus, the same spec, §1, answers 8, 10 and 11, and §3.7, frames `k5`, `k13` and `k14`, 11 Dec 2026, and no menu on the default station, as built, the owner, 17 Dec 2026 09:47, "Yes, land it (Recommended)" (#6241); no chip for a switched-off station and "Open for today", the watcher, 16 Dec 2026 12:54, not owner decisions; Next on the PIN step, the PIN changed toast, the picker and PIN step in the board's language, and My hours and My schedule keeping the till's top bar inside the dialog, owner, 17 Dec 2026 10:15, "Keep all four (Recommended)"; Text size, spec §3.10, frames `k2` and `k12`, 11 Dec 2026, its 1.15× and 1.30× factors, what keeps its size and the earlier narrow layout as built after the watcher cleared the plan (17 Dec 2026 16:53), not owner decisions, built in #6359 ([receipts](docs/developers/design-decisions.md#the-kitchen-device-header-station-pass-and-pass-display)).

### The kitchen column heading (Station, Pass and Pass display)

- **Use:** `columnHeading` with `kitchenBoardStyles` (`apps/till/src/widgets/kitchen-board-parts.ts`) for every column on the three boards. Station on a phone keeps its column tabs.
- **The bar:** 52 px tall, on the card surface, with a 1 px border and 8 px corners. The name is 19 px bold in normal ink, never in capitals, and stays whole whatever the count. The count follows it in a grey pill with 17 px figures. A muted chevron sits at the far end, pointing down when open and right when folded, unlike `wt-disclosure`'s. The whole bar opens and folds the column.
- **The count:** a grey `wt-lozenge`, not `wt-count-badge`, so an empty column still shows 0 and a long one shows its full number, `100`.
- **Overview:** 250 px wide. On a board up to 1200 px wide (the board, not the window) it is 176 px, which leaves the order cards room for Undo; on a wider board it grows to 250 px as space allows. Under 208 px its bar tightens its gaps and the pill's side padding, and its name still stays whole (the narrowing is the build's, not an owner decision). With nothing to make, its heading keeps its 0 and nothing is drawn under it, on Station, Pass and Pass display, in a phone's tab and where columns stack (owner, 27 Dec 2026 11:57, A2518, #7520).
- **Overview's rows:** each dish's name wraps in 19 px bold, 12 px clear of its count. The count is 24 px extra-bold with equal-width figures. Portions held show as a right-aligned 15 px semi-bold grey "1 held" («1 en espera») under the count, beside a wrapped name's second line; in a column narrower than 13 rem it takes its own line, and the name moves below the count when its longest word needs more room. Rows have 10 px above and below, 14 px at each side and a hairline between them. Drawn by `kitchen-board-parts.ts` with the shared kitchen size tokens (`--wt-font-size-kitchen-count`, `--wt-font-size-kitchen-note`). Spec §3.8 and frames `k3` and `k5`, 11 Dec 2026; the held line's place, the watcher, 17 Dec 2026 13:31; the name below the count, the watcher, 17 Dec 2026 14:10; built in #6336.
- **Where columns sit side by side:** a folded column becomes a 44 px wide vertical strip with the chevron at the top, then the name and the pill turned on their side, with no dot between them. On Station, a 4 px red edge at the top means a card in it is late.
- **Where columns stack (Pass and Pass display on a phone):** a folded column keeps the full-width bar.
- **Held cards inside a column:** a plain line above them, "Held · 1", 16 px bold and muted, never in capitals (`heldPart`).
- **Owner decision:** spec `2026-12-11-a2008-kitchen-boards-design.md` §§3.3, 3.8 and 3.12, frames `k1`, `k3`, `k6`, `k8` and `k9`, 11 Dec 2026; the folded strip, 16 Dec 2026 09:46, "Yes, as built"; built in #6134 ([receipts](docs/developers/design-decisions.md#the-kitchen-column-heading-station-pass-and-pass-display)).

### The kitchen card (Station, Pass and Pass display)

- **Use:** `kitchenCard` with `kitchenCardStyles` (`apps/till/src/widgets/kitchen-card.ts`) for every order card on the three boards, and `kitchenBoardStyles` (`apps/till/src/widgets/kitchen-board-parts.ts`) for its dish rows.
- **State is the whole border:** fresh, a 1 px hairline; warm, 3 px amber; late or forgotten, 3 px red, the forgotten one pulsing; Ready, 3 px green, or red when it is late or forgotten. A held card has a 2 px dashed border and no fill. A card whose dishes wait to be fired from the pass looks the same, but its dashes turn 3 px amber, then red, as it gets late.
- **No boxes inside:** 10 px corners, and plain hairlines running edge to edge between the heading, the order notes, the dishes and the buttons. On a mixed Pass card, the line above a held dish is dashed.
- **Heading:** the place at 30 px extra bold (800), the shared course at 21 px bold, and at the right the age; a place that does not fit beside the age keeps its whole words, and the age moves to the line below it, still at the right; a word breaks only when it is wider than the card; under them, on a Merged board first the station's tag, then the order number, muted at 16 px, and ALLERGY. On a Station card whose dishes are all held, and on a held card on the Pass and Pass display, the same line then says who releases it, "Held by the waiter" («En espera por el camarero»), muted. On a card of joined bills each place sits beside its own number.
- **Age and ALLERGY labels:** filled, with 8 px and 6 px corners. The age is 20 px and says the duration alone, `8 min`, or `Ready 3 min` counted from the recorded ready time (no label if none was recorded). A held card has no age. A card waiting to be fired from the pass says "Asked 1 min ago" in its heading instead, muted even when late.
- **Table allergy band (held cards):** on Station when every dish on the card is held, and on the Pass and Pass display on the held cards the box sends, a band directly under the heading, above any order notes, with a hairline above and below it like the card's other parts. It is pale red (`--wt-color-notice-danger-tint`; in dark mode the system's `#592222`, deeper than `k1` draws it), 10 px above and below the text, with the warning triangle lined up with the heading at the card's 16 px side margin; the text is the scalable 19 px kitchen detail size, bold, in the danger colour, lines spaced at 1.35. One guest is one line, "Table allergy · May: milk, eggs" / «Alergia en la mesa · May: leche, huevos»; two or more are "Table allergy" / «Alergia en la mesa» once, then one line per guest, indented 14 px like a shared dish's warning, "May: milk, eggs" / «May: leche, huevos». Allergens are in lower case, separated by commas in English and Spanish, the last two joined by the language's "and" in Catalan, Valencian and Galician. It lists the table's current answers, every allergen each guest gave, whether or not a dish contains it; it shows no guest notes and does not add the ALLERGY label to the heading. It is not shown on a Counter order, or on a card with any dish fired or asked for. A dish warning saved by an advance HOLD ticket stays on its dish unchanged.
- **Station tag (Merged only):** one per card, in place of the station's name on each dish: a pill at least 30 px tall in the station's pale colour, with its 8 px dot and its name in 16 px bold normal ink. A long name wraps and is never cut. A station with no colour gets a grey tag and a muted dot. Work left at a switched-off station keeps its tag, in that station's own colour. Tabs, a single station, the Pass and the Pass display have no tag.
- **A dish:** the amount in a column of its own and the kitchen name beside it, both at 26 px bold (700); the name wraps and is never cut. It can use the side margin up to 4 px from the card's edge, never past it, and a word breaks only when it cannot fit on a line of its own. The amounts line up within a card, not across the board. An amount in one of Waitron's own units, `200 g` or `1,25 kg`, stays on one line at every text size and widens the column if it must; only a venue's own long unit can wrap (A2364; not an owner decision). On a card less than 300 px wide inside there is no column: the name follows the amount on the same line, or starts on the next when its first word does not fit, and the details start at the card's left margin. Everything else sits under the name: first its state word or caption, then, in this order: each option answer on its own line with its question's name, `Cooking: Rare`; each extra on its own muted `+` line, the only lines indented; the waiter's note with the speech mark; other stations' details, small and muted; Contains, 16 px bold and muted; then, for a dish given to a guest, the guest's warning in red bold: "For May" / «Para May» on its own line; "Allergies: milk, nuts" / «Alergias: leche, frutos de cáscara», every allergen the guest gave, in lower case and separated by commas (in Catalan, Valencian and Galician the last two joined by the language's "and"), whether or not the dish contains one; the guest's note in normal ink with the speech mark; then "Sent anyway" / «Enviado de todos modos», 16 px bold red, only while the dish's overlap with the guest's allergies is the one the waiter confirmed in Allergy alert. Any change to that overlap removes it; a new allergy the dish doesn't contain leaves it. The printed ticket carries the same lines under the dish: `*** FOR May ***` (the name as typed), `ALLERGIES: MILK`, the note, `!! SENT ANYWAY` / `*** PARA May ***`, `ALERGIAS: LECHE`, `!! ENVIADO DE TODOS MODOS`. The "Allergy changed" notice on Station shows the dish's own note first, with the same speech mark, then the same warning lines. For a dish shared by the table, the same red bold warning names only the guests whose allergies the dish contains, and only those allergens: "For the table" / «Para la mesa» on its own line, then "Allergies:" / «Alergias:», then one line per guest, indented 14 px, "May: milk" / «May: leche», in lower case. A shared dish that contains nothing anyone gave carries nothing. A Counter order has no "For the table" line and keeps its list; while the Counter has no allergy answer, the kitchen keeps the last shared warning, and the first answer there rechecks earlier dishes still waiting. The "Allergy changed" notice takes the same lines; "Allergy removed" comes only when no warning is left, and the station card keeps its first copy. The printed ticket carries the same lines under the dish, each on its own line with the names not indented: `*** FOR THE TABLE ***`, `ALLERGIES:`, `May: MILK`, `Tom: EGGS` / `*** PARA LA MESA ***`, `ALERGIAS:`, `May: LECHE`. A Moved slip prints the warning as it stands now. Answers, extras, notes and the warning are 19 px. A held dish's name keeps normal ink; one the Pass shows only for reference is muted throughout. Allergen marks show, for the dish and for its extras alike, in a 26 px box, the size of the dish name; diet labels do not.
- **A dish's state word:** 16 px and muted, with Ready bold in green. A held dish says Held when another dish on the card has been sent or is waiting for the pass; on the Pass and the Pass display, only dishes shown there that the pass can act on count, and the held dish keeps the dashed line above it as well.
- **A dish's step button on Station, on a card of two or more dishes:** at the row's right, 52 px tall, at least 110 px wide, 19 px extra bold. It reads Start (outlined) while the dish waits, Ready (teal) while it cooks, and a quiet Undo (`wt-button`, secondary) on a finished dish outside the Ready column, whose amount and name are struck through in muted ink with Ready under them. The button sits at the right, beside the name when the longest word of the name and its details fits, and below otherwise; on a card less than 300 px wide inside, a dish with a plain count keeps Undo beside it only when the count and the whole name fit on one line, and a long note wraps without moving Undo. A dish with a guest's allergy warning, still 19 px red bold, gives its details the full row, with Undo below. Undo sends back that row alone, with all the portions grouped in it.
- **The card's action area:** one 64 px `wt-button` (`card-action`, 23 px extra bold) under the dishes, shared by Station and Pass. Start and Start all are outlined; Ready, All ready and Fire are teal. A one-dish Station card has only this button. Tapping a card's heading or a dish row moves nothing.
- **Move…:** only on a Station card whose dishes all wait, held ones included, never on one with a dish cooking or ready. It is a quiet secondary `wt-button`, 64 px tall, at its label's width: a right arrow and the word in the secondary button's own type. It sits beside the big button, and moves below it (on the left, still at its label's width) only when the big button's label would not fit on one line beside it. A card whose dishes are all held shows Move… with no Start. It sends one bill at a time and stops and reloads on a refusal.
- **Back to Preparing:** on a Ready card, a quiet secondary button 52 px tall, at its label's width, on the left.
- **Also on this order:** on a station card with dishes to list from watched stations or, on Tabs, from the other stations this screen controls, between the dishes and any buttons, a section on the page grey inside the card's border and rounded corners (`alsoOnThisOrder`, `apps/till/src/widgets/also-on-this-order.ts`). Its heading, "Also on this order", is 15 px bold and muted. One row per dish: the station's dot; the amount and kitchen name, 17 px semibold in normal ink; "· station", muted and regular; and the dish's state at the row's right end, 17 px semibold and muted, with Ready in green. It is view only, and not drawn when there is nothing to list.
- **Overview on Station:** starts hidden on a screen less than 1200 px wide. Columns can show it, and a layout saved on the device wins.
- **Overview's station dots (Merged only):** before each dish name, one 8 px dot for each station with portions in that row, held ones included, each station once and in the board's station order. The dots have no words on screen; each carries its station's name for screen readers.
- **Owner decision:** the 11 Dec 2026 kitchen boards (spec `2026-12-11-a2008-kitchen-boards-design.md` §1); the dish rows with the question's name, the card and its late dashes, and the amount's column, Held, Undo and the larger allergen marks, 12 Dec 2026; Overview's starting state, the same spec, §3.8; Also on this order, spec §1, answers 15–20, frames `k3`, `k17` and `k18`, 11 Dec 2026, built in #6017; the station tag and Overview's dot, the same spec, §1, answers 7 and 8, and §3.7, frame `k5`, 11 Dec 2026, as built, the owner, 16 Dec 2026 18:09, "Land it" (#6233); the tag on switched-off work and one dot per station on a shared row, the watcher, 16 Dec 2026 12:54, not an owner decision; a title breaking a word only when it is wider than the card, the watcher, 16 Dec 2026 15:29, not an owner decision (#6241); the dish's step button, the card's 64 px action area, Move… and Back to Preparing, the same spec, §1, answers 11 and 12, and §3.6, frame `k16`, 11 Dec 2026, built in #6426; the step button in Undo's place, one shared action button for Station and Pass, and one Move per card sending one bill at a time, the watcher, 17 Dec 2026 23:26; Move… quiet and only while every dish waits, and Back to Preparing on the left, the watcher's reading of `k16`, 18 Dec 2026 03:16, not owner decisions; the held card's table allergy band, the same spec, §1, answer 6, and §3.4, frames `k1`, `k3`, `k6`, `k8` and `k19`, 11 Dec 2026, built in #6432, with names and allergens only, the watcher, 18 Dec 2026 04:00; who releases a held card, the same spec, §3.4, frames `k1`, `k3` and `k6`, 11 Dec 2026, built in #6609 ([receipts](docs/developers/design-decisions.md#the-kitchen-card-station-pass-and-pass-display)).

### The kitchen ticket (paper)

- **The first line:** a kitchen ticket or slip starts, under its marks, with one line: table, order, party's name and station, joined by `·`, with the time at the right edge. It breaks only between them, and a table's name is never split from its number. On a shared printer the sections name the stations and the first line does not. Each dish, extra, note and allergy line keeps its own line.
- **Owner decision:** 27 Dec 2026 16:11, "Yes, as drawn (Recommended)" (A2515, #7562).

### Drag, and the box's plain pages

- **Use:** every drag: `packages/ui/src/components/wt-drag-copy.ts`. Every plain page the box serves: `renderBoxPage` (`apps/server/src/guide-pages.ts`), a white card with the logo in its header.
- **Buttons on the box's plain pages:** at most one teal button on a page. On a failed-start page it is "Retry a normal boot", unless the page has another main action, such as Continue on Start again; then Retry is outlined. An action that throws data away or puts the venue's files aside is red, and does not count as the main action. A password form that offers a safe choice (Stop, Keep it stopped) puts it first and the action last, 12 px apart, so Enter in the password field sends the safe choice. Drawn by `BOX_BUTTON_STYLE` and `BOX_FORM_STYLE` (`apps/server/src/guide-pages.ts`). On a Demo or Preparation box's failed-start page, Reset this box is a red button alone under Retry. Pressing it opens the reset warning in place, never as a window: its heading, the two warning lines, then the field with its label above it, 'Type “reset” to confirm \*' (the word in the page's language, «restablecer» in Spanish), as wide as the page's other fields, then Stop and a red Reset this box together at the start of the row, 12 px apart. Stop has focus, and Enter in the field chooses Stop. A refusal is the red line between the field and the two buttons, and the typed word stays (`wt-reset-confirmation`, `packages/ui/src/components/wt-reset-confirmation.ts`; A2121, #6621, lane P's read, not an owner decision). Once the reset is accepted, the same two sentences as in the Dashboard's window take the place of the warning, with no button and no link. Retry a normal boot, the lines above it, any other form, the language choices and the declaration link go; the heading, the details and the log stay. The page goes on asking until Setup is ready. After the minute, and not before, it also asks whether the failed-start page is back; if it is, the page loads again by itself, once, with its buttons and links working. (No frame. The sentences and the endless wait, the watcher, 27 Dec 2026 09:42 and 10:18; that no control works once the reset is accepted, and the page loading again, the watcher, 27 Dec 2026 10:41; hiding the controls and the lines, lane P's read 2, 27 Dec 2026; A2481, #7498; not an owner decision.)
- **Go back to Preparation, on a failed-start page:** When a box that has just gone live does not start and has not yet opened for sales, **Go back to Preparation** is a red button alone under Retry, 24 px below it, over HTTPS only. It opens its form in place of the page's other forms, Retry and the "Request unsuccessful, please try again." line; the line naming the cause stays. The form has its heading, what comes back, what stops working when a new recovery pack was given out as a paragraph of its own, the administrator password, then Stop, with the focus, and the red button. A wrong password is said under the field, which then has the focus: "That password does not belong to an active administrator." Stop brings the rest back with "Nothing was changed." If the box has opened for sales meanwhile, the rest comes back without the red button, with "This box has already opened for sales." as the red line above Retry. Once accepted, one sentence takes the place of the cause's line and the form, heading included. After a finished answer to any password form on this page, reloading opens the box's first page and never sends the form again. (The button and form: owner, 24 Dec 2026 18:38, "Yes, build it (Recommended)"; the other states have no frame, lane P's reads, 27 Dec 2026; A2370, #7568.) The page approved on 28 Dec 2026 02:29 (`~/waitron-campaign-p/designs/start-page/`, not built yet) will replace this button.
- **The box's own screen, signing in and leaving it:** its sign-in page offers the password and the passkey, never Google. The browser starts empty. Once somebody has used the screen, ten minutes without a touch, key or pointer move start it again, empty, at the sign-in page, with no warning, and only while the box says it is serving. A screen nobody has touched stays as it is. (The watcher, 27 Dec 2026 07:38, 07:45 and 08:00; A2481, #7498; not an owner decision.) Not yet true for anybody: nothing starts the box's own screen yet.
- **The box's own screen before setup:** a full-screen page of the box's plain kind (`apps/server/src/box-screen-page.ts`), with no buttons except the language names and no scrolling, light or dark as the system asks. It is in one language, Spanish at first, with the box pages' row of language names at the top right, level with the logo and always shown: Català, Valencià, English, Español, Galego, each at least 44 px wide and high. A press on a name or the left and right arrow keys change it at once; nothing on the page mentions the keys. The choice stays while the page is open, and a page opened afresh starts in Spanish. Everything starts at the left, "Connect this box to the network" included. It says what to do, then shows a code to scan and the address in large type: waitron.local with the box's own number address under it, or the number address alone whenever this box does not answer waitron.local, for example because another box does. The code always holds the number address. With no network it says only "Connect this box to the network" («Conecta este servidor a la red»). Once a setup, a restore or a join is saved on the box it says "This box is being set up" («Se está configurando este servidor»), with the code and address still there. That stays after the phone is closed, until the setup ends or is given up, and also shows when the box cannot read its setup record. The page changes by itself. After setup it opens the box's ordinary first page: the Dashboard, the spare's own page, or a waiting page first. When Waitron cannot start, the screen shows the recovery page. Setup is done from a phone or computer, not on this screen: owner, 27 Dec 2026 00:55, "Yes, phone or computer (Recommended)". The look and words, lane P's frames, in the plan the watcher cleared, 27 Dec 2026 01:21; the message for an unreadable record, the watcher, 09:02; not owner decisions (A2481, #7489). One language with a chooser: the watcher, 27 Dec 2026 11:25, 11:43 and 11:49, from the owner's words about the USB installer at 11:11; not an owner decision (#7514).
- **The USB installer's screen:** a full-screen page of the box's plain kind (`scripts/box/installer-page.mts`), in one language, Spanish at first, light or dark as the system asks. With a keyboard, mouse or touch screen connected, the box pages' row of language names stands at the top right, each name at least 44 px wide and high, with "← →" before it when there is a keyboard. The arrow keys, a click or a touch change the language and never stop a countdown or restart its seconds. It says one thing in large type: what is happening, with the seconds left larger when it counts down, or what failed, in red under the warning sign, and whether anything was erased. After a failed start it says nothing was erased only when this installer wrote nothing; otherwise it says what was on the disk may have been erased. "You can remove the USB now" appears only once it is true. A countdown that can be stopped has one outlined button named for what it does, Stop or Reinstall, with the focus on it; every key but the left and right arrows does the same. With no keyboard, mouse or touch screen, there is no row and no button, and the page stays in the language last chosen. A box that already has Waitron shows its restaurant's name and starts by itself; when its disk stops a reinstall, one line says why. The code for the installer's own Wi-Fi shows only while that Wi-Fi is open; otherwise the page that waits for the internet asks for a network cable, with no code.
- **The USB installer's screen, a disk that cannot be locked:** a box with no security chip, or with Secure Boot switched off, says so in large type under an amber warning sign («Este servidor no tiene chip de seguridad» / "This box does not have a security chip"; «El arranque seguro (Secure Boot) de este servidor está desactivado» / "Secure Boot is switched off on this box"; with both, the chip). Under it: «Quien robe su disco podrá leer todo lo que hay en él.» / "Anybody who steals its disk can read everything on it." With a keyboard, mouse or touch screen, Cancel is outlined and first, and Continue is teal, last and has the focus. Enter and Space press the focused button, Tab moves, the left and right arrows change the language, and other keys do nothing. An arrow pressed while a language name has the focus moves the focus to the new name. Cancel switches the box off with nothing erased. With nothing to press there are no buttons, and one sentence says how to go on: scan the code for the installer's Wi-Fi while that Wi-Fi is open; otherwise scan the code for the box's address when it has one; otherwise "Connect this box to the internet with a network cable.", with no code. The phone's page has the same words, the row of language names and Continue alone. It never names the restaurant and has nothing that stops, switches off or erases. The page waits with no time limit. Nothing is downloaded or erased before Continue, and Continue itself erases nothing. On a box that already has Waitron it comes only after a reinstall is confirmed. Such a disk is never called locked or encrypted.
- **When the box's disk does not open:** the screen plugged into the box asks for the master key as plain text, Spanish first: "Waitron", «Waitron necesita la clave maestra para arrancar.» / "Waitron needs the master key to start.", «Está en tu paquete de recuperación.» / "It is in your recovery pack." and the field «Clave maestra» / "Master key:". The key shows as it is typed and leaves the screen on Enter. A wrong or mistyped key leaves only «Clave maestra incorrecta.» / "Wrong master key." and an empty field, with no wait and no count of tries. When no key can open the disk, «Waitron no puede abrir el disco.» / "Waitron cannot open the disk." stands alone under "Waitron", with no field. (Owner, 26 Dec 2026 22:53, "Yes, simpler (Recommended)", `desk/done/a2471-disk-does-not-open.md`; the last screen: the watcher, 26 Dec 2026 23:08; A2471, #7551.)
- **Not yet true of the USB installer's screen:** nothing opens it yet, on the box or on a phone, the page about a disk that cannot be locked included (A2511). The forms after Stop and Reinstall, and the phone's other pages, are not built.
- **Owner decision, the USB installer's screen:** 27 Dec 2026 11:11, one language with a chooser; 11:37, "Yes, build it (Recommended)" (A2486, #7508). A disk that cannot be locked: owner, 27 Dec 2026 11:37, going on after the warning, with Cancel and Continue; the heading's final words and that Cancel switches the box off, the watcher, the same day; the sentence about the cable and the size of the language names, lane P's read, not an owner decision (A2511, #7588).
- **Owner decision:** 2 Dec 2026, `docs/superpowers/specs/2026-12-02-one-drag-look-design.md`; one-of-each spec, Round 13; teal Retry, the same day's drawing (`pB-recovery-*`). The other button rules: lane P's read and the watcher, 15 Dec 2026 23:32 and 23:37, not an owner decision (A2074, #6160).

### A restaurant that cannot be opened (setup)

- **Use:** `apps/setup/src/screens/setup-recovery.ts`. The title says what failed, over two `wt-choice-row`s: Recover from backup, "Sales made after the last backup may be lost.", then Set up again, "Only if there is no backup. All data will be lost."
- **Title:** "Waitron cannot open this restaurant's data" only when the box has found that the sales cannot be read. When they can be read, or the box could not check, "Waitron did not start", the words of the box's own start page. It never names damage the box has not found. The page that offers only a retry follows the same rule.
- **Unsent invoice records** are counted in one sentence between the title and the rows, only for a live restaurant, when the sales can be read in full and the count is above zero. It says "invoice records", because corrections are counted too. There is no number when the main file holds more sales, records or acceptances than the copy read with its log, because an older log could then make the number wrong.
- **While a press is being sent** both rows stay and are faded with `--wt-opacity-disabled`. **A failed press** shows the red line above the rows, 12 px from them.
- **The box's own settings cannot be read, and the restaurant's data can** (`apps/setup/src/screens/restore-settings.ts`): "Waitron did not start", "A report has been sent to Waitron." only once it was, "This box's settings are damaged or missing." on the red line, and "This box cannot be used until they are restored." Then the heading Restore the settings: "No sales, menu or invoices are lost by restoring the settings.", "You need the master key. It is on the first page of the recovery pack.", its field, one required tick, "No other box is taking sales for this restaurant.", and Restore settings, 24 px under the tick, which puts the settings back from the box's own copy. It is a short form: a wrong key has only its sentence under the field, and the button follows Required (Inputs). With a spare box that has joined, what becomes of the invoice records without confirmation (the next entry's words, only when the count is above zero) and Switch to the spare box stand first, and the form's heading is Or restore the settings. Over plain HTTP, "Restoring them needs a secure connection." and the link Set up secure connection stand in place of the form.
  The red line stands 12 px under the report line and shows without a press: it says what is wrong with the box. A refused press has its own red line above the button.
- **The box's own copy of its settings cannot be used, or there is none:** the same title and report line. The red line is "This box's settings are damaged or missing, and could not be restored.", or without its second half when there is no copy. Then "This box cannot be used until you recover from backup or set it up again.", the count of unsent invoice records, and the two rows. With a spare box: "This box cannot be used.", what becomes of the invoice records, and Switch to the spare box, in place of the rows. The records, only when the count is above zero: "This box has no confirmation from the tax agency for 1 invoice record. After the switch, the spare box sends it if it already has a copy. If not, the record is only on this box and is not sent."; for several, "This box has no confirmation from the tax agency for 12 invoice records. After the switch, the spare box sends those it already has a copy of. Any others are only on this box and are not sent." Never "A spare will not send it" here: that is about turning this box into a spare.
- **Restarting after Restore settings:** "The box is restarting" with the spinner and no sentence; after a minute, "Restarting is taking longer than expected." beside the spinner. It never says what the page does by itself.
- **Decision:** owner, 28 Dec 2026 00:23, "Yes, as drawn (Recommended)" (`~/waitron-campaign-p/designs/a1159-6/`, frames 07 and 08). "Invoice records": the watcher, 28 Dec 2026 01:21. When the number is left out: the watcher, 03:08 and 03:29. The title "Waitron did not start": the watcher, 03:29, from lane P's read. The fading: lane P's reads. None of these last is an owner decision (A1159, #7506). The settings page: `~/waitron-campaign-p/designs/a2561/round-3/`. The spare box first: owner, 28 Dec 2026 13:06. That nothing is lost: owner, 28 Dec 2026 13:08, "Say nothing is lost (Recommended)". The page only for lost settings, a box without a spare included: the watcher, 28 Dec 2026 13:59. No sentence while restarting, and the one after a minute: the watcher, 28 Dec 2026 16:48, from the owner's words on the Go live drawing. What becomes of the invoice records with a spare: lane L's words, and the sentence over plain HTTP: lane P's; both cleared by the watcher, 28 Dec 2026 17:23. The other words and distances: lane P. None of the watcher's, lane L's or lane P's is an owner decision (A2561, #7673).

### Main box or spare (setup)

- **Use:** `mainOrSpare` (`apps/setup/src/screens/setup-recovery.ts`), in two places: after Recover from backup or Set up again on the page of a restaurant that cannot be opened, when the box asks about another box; and after Review of a backup file, a backup location or a Waitron Cloud copy, before "Restore this backup?". It is a page of its own, with no tick.
- **Title:** "Is this the main box or a spare?" («¿Es este el servidor principal o uno de reserva?»). When the box knows which box replaced it, "Box 5F3A 9C12 was set up to replace this one" («El servidor 5F3A 9C12 se configuró para sustituir a este»), with the box's short number, never its name.
- **When a check found a recent write to the backup location,** the first line under either title, in plain text, is "A box of this restaurant was still running on 28 Dec 2026 11:14." («Un servidor de este restaurante seguía en marcha el 28 dic 2026 11:14.»), with the date in the absolute format, in a `<time>`, never broken across lines. It never says which box, because the box cannot tell. With no known time, the page says nothing about it, not even that the box could not check.
- **Content:** the owner's two sentences, "Only one Waitron box should be allowed to take sales at a time." and "If another box is running Waitron, either (a) add this box as a spare or (b) shut down the other box to set up this box as the main Waitron server." Then two `wt-choice-row`s with a name and no short line, except the count below: Add this box as a spare, then Set up this box as the main Waitron server. Back stands alone at the left, 16 px below the rows. "Main Waitron server" is the owner's phrase; everywhere else English says "box".
- **The count of unsent invoice records:** with a known count above zero, on the page of a restaurant that cannot be opened, the spare row has a grey line: the counted sentence, then "A spare will not send them. The old files stay on this box if there is room." (owner, 28 Dec 2026, relayed by the watcher at 13:29; the words are lane P's). The count is there again after Back.
- **On a restaurant that cannot be opened,** either row sets the old files aside and restarts the box. Main then opens what the person had chosen: Join or recover after Recover from backup, Set up this box after Set up again. Spare opens Join the main box. Back there goes to Join or recover, because the files have already moved.
- **Before a restore,** Main opens "Restore this backup?". It sends nothing, except on a backup location where the question came during Review: there Main sends the review again, and this page stays until the box answers. Spare opens Join the main box, after "Discard unsaved changes?" if a file or key was given. Back returns to the page before, with what was chosen and typed kept. Back from "Restore this backup?" returns here when the question was asked there, with the ticks kept.
- **Asked once for each backup.** Main given on the page of a restaurant that cannot be opened is not asked for again, unless the backup names another box. The question comes back when a box wrote to the backup location after the answer, with the new time and the red line "The other box is still running." («El otro servidor sigue en marcha.»). That line never stands on "Restore this backup?", wherever Main was pressed. When the backup file changed, its sentence is the red line here.
- **While a press is being sent** the rows are faded with `--wt-opacity-disabled` and Back is off. **The red line** sits 16 px under the rows and 12 px above Back. After a failed press on a restaurant that cannot be opened, focus returns to the pressed row.
- **Restarting:** "The box is restarting", with the spinner and "This page will continue when the box is ready." The same page follows Start again.
- **Focus** goes to the title of the question, of the restart page and of Join the main box, with no ring.
- **Join the main box** has one introduction, wherever it is opened from: "This box joins the main box as a spare. It keeps an up-to-date copy of the restaurant's data and can take over if the main box fails."
- **A setup that stopped before any sale** keeps one required tick instead, drawn by `oldBoxQuestion` (`apps/setup/src/screens/old-box-question.ts`): "Another box may have taken over", 18 px at weight 600, then the tick, which names the replacement box by its number or says "If there is a replacement box, it is switched off for good.", with "If two boxes sell, it cannot be undone." on its grey line. It has no red line under the heading. Cleared by the watcher, 15 Dec 2026 (#6104) and 27 Dec 2026 (A1159, #7479); not an owner decision.
- **Decision:** owner, 28 Dec 2026 00:23, "Yes, as drawn (Recommended)" (`~/waitron-campaign-p/designs/a1159-6/`, frames 10 to 14). The time sentence and "The other box is still running.": owner, 28 Dec 2026 13:27, "Yes, both (Recommended)". Back from Join the main box: the watcher, 28 Dec 2026 03:39. When a restore asks again: the watcher, 28 Dec 2026 04:37 and 05:08. Neither of these last is an owner decision (A1159, #7511, #7643).

### Join or recover (setup)

- **Use:** `apps/setup/src/screens/role-screen.ts`. Three `wt-choice-row`s in this order: Restore from my backup location, Restore from backup, Add a spare box. No paragraph above them. Each has one short line, kept because it prevents a wrong choice: which copy the first two restore, and that adding a spare box needs a main box that still works. Back goes to Set up this box.
- **Decision:** the live backup first, from the owner's "i would expect them to use the live backup first", 23 Dec 2026 13:57. The order of the rows is the watcher's from that answer, and the short lines are lane P's read; neither is an owner decision (A2309, #6960). The title "Add a spare box": the watcher, 27 Dec 2026, from the owner's house words of 22 Nov 2026; not an owner decision (A1159, #7448).

### Setup's restore pages: Review and the confirmations

- **Use:** on all three pages before (backup file, the backup location's list, Waitron Cloud), "Review backup" («Revisar copia») is the filled button of the foot row, with Back at the left, and it opens the check page in place of this one (next entry). The page has no confirmation tick and no "Before you restore". A refusal of a field is that field's own error; any other refusal is the red line above the buttons. A failed read of the backup files, or of the request or its copies in Waitron Cloud, is the failed-load panel, under the list or in its place; on the Waitron Cloud page it stands under the master key when a copy is chosen. There its Try again only reads again and never chooses a copy (the watcher, 26 Dec 2026 17:33, A1799, #7365; not an owner decision). When Start, Start again or choosing a copy gets no answer from the box, the red line says "Can't reach the box."; a lost Restore keeps its own sentence, which also says what the box may do next (lane P's read, A1799, #7365; not an owner decision). On the Waitron Cloud page the copies are listed in the same rows as the backup files (`backupChoiceStyles`, `apps/setup/src/form-styles.ts`), with no sentence under them. They stand newest first, whatever their kind. The kind is on the second line, muted: "Continuous copy" («Copia continua»), "Weekly backup" («Copia semanal») or "Monthly backup" («Copia mensual»); a nightly backup has no second line. The newest is chosen, unless the approval names another; none is chosen when the choice must be approved again, or when setup is reloaded while a month is being checked. Five rows, then Show more, centred, five more at each press. A monthly backup that Waitron Cloud must check again is in the same list and looks like the others. Pressing it starts the check and does not choose it: the copy chosen before stays chosen, with its master key and Review backup, or none is. A month that was ready to choose but has lost its pass by the time it is pressed is checked again in the same way, with no refusal. While the check runs, the month's third line says "Checking the copy" («Comprobando la copia»), muted, after a small spinner, and the month cannot be pressed. Back and every other copy can be used meanwhile, choosing another copy does not stop the check, and the person may leave the page. A check never chooses a copy. When it passes, the third line says "Copy checked" («Copia comprobada»), muted, with no icon, and the month can be chosen like any other; the words are also there when it passed while the person was on another setup page, and go when they next leave this one. When the check fails, the reason is the red line (Refusal line: the warning sign, then bold 16 px words) inside the month's own box, 8 px under its kind and 8 px above the box's lower edge, with the sign under the radio button and the words level with the date. It says "This copy could not be checked." («No se ha podido comprobar esta copia.»), and pressing the month checks it again; or, for a file that does not open, "This backup could not be opened. It is damaged, or the backup encryption key Waitron Cloud holds for it does not open it." («No se ha podido abrir esta copia. Está dañada, o la clave de cifrado de copias que Waitron Cloud guarda para ella no la abre.»), and the month cannot be pressed. Each failed month has its own red line, and the other copies can still be chosen. The reason is still there when the person comes back, and the list opens far enough to show a month that is being checked or has failed. The start, the pass and the failure are each read out once, the failure as an alert; the reason is also the description of its month's radio button. A pass or a failure does not move the keyboard's place. A continuous copy without a time is never listed. When the continuous copy was written moments ago, Review is refused with "The old box may still be working." Another copy can be chosen after Review and after a refusal, and choosing one empties the master key, except through "Use the continuous copy instead", which keeps it: one approval in Waitron Cloud covers every checked copy until the restore is done (owner, 24 Dec 2026 10:26, "Yes, until it's restored (Recommended)"). The list is locked only while Review or another request runs, or when Waitron Cloud answers that the choice is fixed (lane A's plan and the watcher, 24 Dec 2026 01:35, not an owner decision; D766, #7027). Neither the backup location page nor the Waitron Cloud page has a sentence that describes it: the first field, or the button, code or status, comes straight after the heading (A2332, #7011). The backup file page can also take a file from the phone or computer: "Upload a file" stands beside Look again, both at least 44 px tall (drawings `up-*`, owner, 24 Dec 2026 13:40, "Yes, build it (Recommended)"; that there is an upload, up to 4 GB: owner, 23 Dec 2026, "We'd need a corresponding upload button" and "Both, up to 4 GB (Recommended)"; A2323, #7315). The emergency switch has the same list without the upload and without Show more. An uploaded file is the first row and becomes the chosen one when it arrives, with "Uploaded" on the row's third line; when its name gives no date, the name takes the first line and "Uploaded" the second. While a file is sent, a line of text gives the amount sent and the total and says "Keep this page open.", Cancel takes the upload button's place, and Review backup is pale and cannot be pressed. A refused upload is the small red sentence above Look again, until the person looks again, chooses a row or uploads another file.
- **Restore from my backup location** has two steps under one title. First the storage details, with Back and "Find backups" («Buscar copias»). Then "Backup" («Copia de seguridad»), one list of every backup in the folder typed and the folders directly inside it, newest first, with the master key under it, Back and Review backup. A row shows the date and time, and the size at the right. The continuous copy has no size and "Continuous copy" («Copia continua») on its second line; with no date it says "Unknown" and stands first. When the backups come from more than one box, the second line also gives the box ("Box 7C21 E09D"). The newest is already chosen, unless there is more than one box, a continuous copy with no date, or a list that may be incomplete. Then nothing is chosen, and Review backup follows Required (Inputs). When some backups could not be read, or there are more than 24 folders, "Newer backups may be missing from this list." («Pueden faltar copias más recientes en esta lista.») stands in small red text under the list. Five rows, then Show more; the backup file page has the same, and the emergency switch shows every row. File names and Look again are on the backup file page only. While a backup is fetched, "Downloading backup: 1.2 GB of 3.4 GB" stands above the buttons ("Downloading backup…" for the continuous copy), and the list, Show more and the key are locked. Back keeps the storage details and the master key. (Owner, 26 Dec 2026 13:05, "Yes, build it (Recommended)"; the incomplete list's sentence, lane P's read, not an owner decision; A1612, #7369.)
- **Owner decision:** the backup file page, drawings `before-file-*`, 13 Dec 2026 22:32 (#6141); the location and Cloud pages, drawings `before-location-*` and `before-cloud-*`, 13 Dec 2026 22:32, landed by the owner 17 Dec 2026 (#6259); the location page's two steps, frames `1-storage` to `5-downloading`, 26 Dec 2026 13:05 (#7369); the list's rows, lane P, 16 Dec 2026, not an owner decision. The Waitron Cloud list's order, kinds and Show more: drawings 15, 16 and 18, owner, 27 Dec 2026 16:20, "Yes to both (Recommended)". No row for a copy without a time: the watcher, 28 Dec 2026 11:47. The refusal's words: lane P's read. Neither of the last two is an owner decision (A2330). Checking a chosen month: that it is checked when pressed, that the person sees it and may leave, that the failure stays on the month's own row, and that the other months can still be chosen: the watcher, 28 Dec 2026 23:28 and 29 Dec 2026 00:01 and 02:46. That a check never chooses a copy, that the earlier choice stays, that the row says when it has passed and is read out, and that the keyboard's place does not move by itself: the watcher, 29 Dec 2026 03:13. That a month which lost its pass is checked again instead of refused: the watcher, 29 Dec 2026 03:27. That the reason is the shared red line and not small red text: the watcher, 29 Dec 2026 03:59. The spinner, the reused sentences, the red line's place in the row and that each result is read out once: lane P's reads, 29 Dec 2026. The words "Copy checked": lane H, read by lane P, 29 Dec 2026. No frame shows it, and none of this is an owner decision (A2330, #7752).

### The restore check page (setup)

- **Use:** after Review of a backup file, a backup location or a Waitron Cloud copy, and after Main box or spare when that is asked (`apps/setup/src/screens/restore-check.ts`). "Restore this backup?", one sentence on what is replaced, the facts (Venue, Business, Backup made with, under the date, "Sales and changes made after 23 Dec 2026 02:52 are not in this backup." («Las ventas y los cambios posteriores al 23 dic 2026 02:52 no están en esta copia.») in bold, the date in the absolute format and never broken across lines, and, for a live venue's backup, "The tax agency may not have those sales either. Keep the paper receipts and the cash in the drawer." («Puede que la AEAT tampoco tenga esas ventas. Conserva los tickets en papel y el dinero del cajón.») in normal weight under it, for a backup file or a Waitron Cloud backup with a newer continuous copy, Continuous copy («Copia continua»), Mode), "More about this backup" folded shut, then "Before you restore" with two required full-size ticks, "No other working box has newer sales." and "Nobody else is setting up or restoring a box for this business.", 8 px under "More about this backup" or 24 px under the other master key's field. When the box asks for another master key, its field stands above "Before you restore". The foot has Back and Restore backup, the one filled button unless a newer continuous copy is offered (below).
- **A backup location's date** is when the location was last written, or the time the box gave when it refused, never the copy's own date. When the box cannot tell, it says "Unknown" («Desconocida») with "Recent sales and changes may be missing." («Pueden faltar ventas y cambios recientes.») under it, in bold, with the same second line for a live venue's backup. The watcher, 16 Dec 2026 22:02, and lane P; not an owner decision.
- **A newer continuous copy:** for a backup file, when its own backup location was last written more than 2 minutes after the file was made; and for a Waitron Cloud backup, when the continuous copy is the newest in the list and newer than the chosen backup; when a scheduled backup is newer still, the page says nothing. The facts gain "Continuous copy" («Copia continua») under Backup made, with the time of its last confirmed write in the absolute format, never broken across lines. For a file the red line above the buttons says "The continuous copy was updated after this file was made." («La copia continua se actualizó después de crear este archivo.»). For a backup chosen from storage or from Waitron Cloud it says "The continuous copy is newer than this backup." («La copia continua es más reciente que esta copia.»). "Use the continuous copy instead" («Usar la copia continua») is the filled button at the right edge, with Restore backup plain beside it and Back at the left; on a phone Restore backup goes alone above them. One red line at a time: a press's own answer replaces the sentence until the person's next change; the row and both buttons stay. None of this shows on Main box or spare, which comes first. For a file, the button opens the backup location page's list, showing only the continuous copy, chosen, with the key filled in, which reviews it by itself, with the spinner on Review backup, and then shows its check page. Back returns to the file's check page with nothing ticked, unless the person changed the master key; for a backup chosen from storage it returns to the list. For Waitron Cloud, the button returns to the list and chooses the continuous copy under the same approval, with no new code and the master key kept; it is reviewed by itself, Main box or spare is asked for it unless already answered during this recovery, and its check page opens with nothing ticked. Back then leads to the list with the continuous copy chosen. When Waitron Cloud refuses the switch, the list shows the reason above the buttons, with the older backup still chosen and the focus on it. When the review is refused, the continuous copy stays chosen and the focus is on Review backup. The button is not offered when Waitron Cloud says the choice is fixed. When the box sends a file's time without the location's details, as it does over a connection that is not secure, the row and the sentence show without the button, and Restore backup stays filled. When the box cannot check the location, the page says nothing.
- **A press with a tick missing** turns its label red and brings that tick into view above the button row.
- **After a refusal:** the page comes back with the reason, and the ticks are kept only for the same backup. For another backup the ticks are empty and the line says "The backup file changed after you reviewed it.", whatever the refusal was. When Main box or spare is asked again, the line stands there and is not repeated here. When the box asks for another master key, the emptied field says in red why the last key was refused, takes the cursor, and Restore backup is grey until it is filled. When a box wrote to the backup location after the answer, or the box names a replacement not yet answered for, Main box or spare opens first, and the ticks are kept for the same backup. Otherwise the page opens on its title. A location or Cloud copy comes back here only for the old box, the replacement box, the invoice numbers or, on a location, another master key. Every other refusal goes to that source's first page, with its words above the buttons or under its field. For a backup location that is the list, with the choice and the key kept. When the storage details were refused it is those details, and the key is shown again when the list opens. A scheduled backup that has gone says "The selected backup is no longer available." and the list is read again. A changed copy says "The backup changed after you reviewed it." («La copia ha cambiado después de revisarla.») there. Cloud asks for one master key, so a refused key is marked under that field, with no count above the buttons, since the form is short (Inputs / Fields, Error): "Wrong master key." when the box can tell the typed key is not the backup's (adding "The expected key is dated …" when the backup names it), and "The master key was not accepted." only when it cannot (A1879, #6337).
- **Waiting:** "Getting ready to restore", why it waits, the countdown, "Keep this page open.", the facts without the missing-sales lines or the Continuous copy row, and Cancel alone at the left. The restore starts by itself; Cancel goes back with the ticks kept. When the box must compare clocks, the shared Check the time window opens over this page, with seconds, and Close, which returns to "Restore this backup?" with the ticks kept. When the clock check or the request fails, the failure is the red line above the buttons, in place of "Keep this page open.", and Check again or Try again stands beside Cancel; a failure that cannot be tried again leaves Cancel alone. (Owner, 26 Dec 2026 13:05, "Yes, build it (Recommended)", `desk/done/20261226-0502-e-a1612-restore-storage.md`; A1612, #7340.)
- **Cannot restore:** "This box cannot restore this backup", the facts without the Continuous copy row, the reason as the red line, and one filled button, "Choose another backup". For a file and for a backup location it opens Join or recover, with nothing kept of what was chosen or typed. For Waitron Cloud it goes back to the Cloud page, with the request, the chosen copy and its master key kept and the focus on the chosen copy in the list (lane A's plan; the focus, lane P's read, 24 Dec 2026; not an owner decision; D766, #7027).
- **Owner decision:** drawings `before-file-*`, `a-check-*`, `a-more-open-*`, `a-ticked-*`, `a-not-ticked-*`, `a-other-key-*`, `a-waiting-*` and `cannot-restore-*`, 13 Dec 2026 22:32; the built pages, 16 Dec 2026 09:34, "Yes, land it" (#6141); the grey button, "Required", 13 Dec 2026. Where the page opens after a refusal, and the file-changed line: lane P's reads of 15 Dec 2026, not an owner decision. The bold sentence with its time and the second line: 23 Dec 2026 11:58, "Land both when green (Recommended)" (A2309, #6912). A newer continuous copy: the words, then with the name Live backup, and sending the storage keys only while the warning shows, 13 Dec 2026 16:09; drawings `a-live-newer-*`, 13 Dec 2026 22:32, "Build it (Recommended)"; the built page, 23 Dec 2026 11:58, "Land both when green (Recommended)"; the 2 minutes, the watcher, 23 Dec 2026 09:35, not an owner decision (A2309, #6924). Choose another backup opening Join or recover for a file or a backup location, with no live backup on that page: the owner, 23 Dec 2026 13:57, "perhaps we just send them back to the same screen where they can select live backup or from a list of older backups", then "Yes, land it when green (Recommended)" (A2309, #6960). For Waitron Cloud: drawings 19 and 20, owner, 27 Dec 2026 16:20, "Yes to both (Recommended)". The name in them: the watcher, 28 Dec 2026 11:11, not an owner decision (A2330). The third tick, "The old box and any spare box are switched off.", went when Main box or spare came before this page: owner, 28 Dec 2026 00:23, "Yes, as drawn (Recommended)" (A1159, #7643). The drawings `a-check-*`, `a-ticked-*` and `a-not-ticked-*` still show it.

### Recover a Cloud backup (Waitron Cloud)

- **Use:** `apps/portal/src/recovery-screen.ts` in Waitron Cloud, where the owner approves a replacement box's recovery and later confirms the restored box.
- **Approving a recovery:** a request that can use the live backup is approved once, with no choice of source, and speaks of "a backup". Once the box has chosen the live one, it is "Live backup" («Copia en directo»), until Waitron Cloud's page takes setup's name, "Continuous copy" («Copia continua»); never "continuous recovery". When such an approval fails, the red line directly above Authorise recovery says "The recovery was not authorised." («La recuperación no se ha autorizado.»). The page says there are no backups only when Cloud has checked and found none. When the only backups that can be chosen are monthly ones that Waitron Cloud has not checked for this box, the recovery can still be approved, also while the live backup cannot be read. The page then says "There are only monthly backups to choose from. They haven’t been checked for this box yet." («Solo hay copias mensuales para elegir. Aún no se han comprobado para este servidor.»), above the sentence about the live backup when that shows. A damaged monthly backup does not count. The loss warning before approval is "After you authorise, choose the backup on the replacement box. Changes made after that backup will be lost." («Después de autorizar, elige la copia de seguridad en el servidor de sustitución. Se perderán los cambios posteriores a esa copia.»). After approval, until the box has chosen, it is "Choose a backup on the replacement box. Changes made after that backup will be lost." («Elige una copia de seguridad en el servidor de sustitución. Se perderán los cambios posteriores a esa copia.»), whatever the kind of backup. When the live backup could not be read, the page says so before and after approval: "The live backup could not be checked. Only scheduled backups can be chosen now. Newer sales may be missing." («No se ha podido comprobar la copia en directo. Ahora solo se pueden elegir las copias programadas. Pueden faltar las ventas más recientes.»).
- **Confirming a restored box:** the details start with the restaurant's name, when Cloud has it. For a live restaurant, under them, in this order: what happens to the old box, that both boxes can sell until it stops, and which sales the restored box does not have; then that the old box loses its Cloud connection for good. For any restaurant, in bold, that it was in contact less than five minutes ago, when it was. The last two use the words of the page that connects a box. Then one tick, "The old box is switched off for good." («El servidor anterior está apagado para siempre.»), and the main button.
- **What happens to the old box:** when the restored box sent its signed list, "If the old box connects to Waitron Cloud again, it will be told to stop selling." («Si el servidor anterior se conecta de nuevo a Waitron Cloud, recibirá el aviso de dejar de vender.»). Without a list, "The old box will not be told to stop selling." («El servidor anterior no recibirá el aviso de dejar de vender.»). Never that the old box "will stop" or will certainly be told: a box already removed may never connect again, and an older box or one with a spare may not stop.
- **Not yet true:** the live backup, and weekly and monthly backups, are switched off here in production (A2330), and no box sends the signed list or stops on the notice yet (A2550).
- **Decision:** one approval, the plan the watcher cleared on 27 Dec 2026 (A2330, Cloud #1821); the words, lane P's reads of 27 and 28 Dec 2026 (D804, Cloud #1823). Approving when only monthly backups are left, and saying that they are not checked yet: the watcher, 29 Dec 2026 03:51 and 04:29. The sentence's words: lane H and lane P's read, 29 Dec 2026. None of these is an owner decision (A2330, Cloud #1857).

### The finish page after a restore (setup)

- **Use:** `apps/setup/src/screens/done-screen.ts`. When the box has given no answer for 20 seconds after a restore, counted from its last answer, the page shows Dashboard and Point of Sale under "The box may be ready now. Open it here; your browser may warn you again. If it does not open, try again in a few minutes." («Puede que el servidor ya esté listo. Ábrelo desde aquí; el navegador puede volver a avisarte. Si no se abre, inténtalo de nuevo en unos minutos.»), with no spinner.
- **The rows:** each is a `wt-choice-row` with its name alone, no line under it, and `new-tab`: it opens a new tab, ends in the shared new-tab icon (`wt-icon` `open-in-new`) in muted grey instead of the arrow, and says so in its spoken name. Once the box is ready, the rows open in place and end in the arrow. `/setup/trust` is a link while the rows show. After a failed start the one row is Box («Servidor»), under "The box did not start." («El servidor no ha arrancado.»): its name alone too, opening in place, with the arrow (A2332, #7011).
- **After ten minutes without an answer** the rows stay and the sentence is "This page still cannot find the box. Open it here. If it does not open, check that it is switched on and connected to the network." («Esta página sigue sin encontrar el servidor. Ábrelo desde aquí. Si no se abre, comprueba que esté encendido y conectado a la red.»).
- **The page keeps checking.** Any answer from the box replaces this state. When the box goes silent, this state replaces the time question, but never a failed start. First setup and joining do not use it.
- **Owner decision:** the 20-second state, 23 Dec 2026 11:58, "Land both when green (Recommended)" (A2309, #6912). "Try again in a few minutes": first the watcher's words, 23 Dec 2026 07:01, then shown to the owner in that question. The ten-minute sentence and what replaces what: the plan and lane P's reads, not an owner decision.

### A booking's payments (Dashboard)

- **Record a payment** asks the kind of money first, Deposit or Advance payment («Señal» / «Pago a cuenta»), with neither chosen when it opens. Pressing Record payment with neither chosen turns the name and both buttons' borders red, with nothing written under them (Inputs / Fields, Required).
- **Payment method** («Método de pago») stands between Amount and Received on: a bar as wide as the fields, Cash | Outside Waitron («Efectivo | Fuera de Waitron»), with neither chosen at first. Cash opens the required list **Cash to** («Destino del efectivo») 8 px under it, with only the drawers a till uses ("Bar drawer", «Cajón de Bar»). The only drawer is chosen by itself; with several, none is. Outside Waitron opens an optional **Note** («Nota»), one line, at most 200 characters. Changing the answer keeps both, and only the chosen one is saved. Pressing with something missing turns it red with nothing written, moves the cursor there, and leaves the button pale until it is answered. A drawer that has gone empties the list, with "That drawer is unavailable." («Ese cajón no está disponible.») under it. When it was the last one, that sentence is on the red line above the buttons, and Outside Waitron shows as text with its note. With no drawer, the name and Outside Waitron are text, then Note. The chosen drawer opens once a payment received today is recorded, never for an earlier day or for Outside Waitron, and the window does not say so. While loading, one grey shape keeps its place, and the one "Still waiting for the box…" under the printer's shape speaks for both. When loading fails: "The drawers and printers could not be loaded." («No se pudieron cargar los cajones ni las impresoras.») with Try again.
  - It then asks how the receipt goes: "Print receipt | Email receipt" («Imprimir ticket | Enviar por correo»), as wide as the fields, with a required "Receipt printer" list or "Email for the receipt" 8 px under it. The list starts on the venue's own printer, or on the only one offered, and otherwise empty; pressing with none chosen puts "No printer is selected." under it. With only email there is no bar, just the address.
  - "Full invoice instead" opens the company details in place, above "Print invoice | Email invoice" («Imprimir factura | Enviar factura») and a "Printer" list that includes A4; "Receipt instead" goes back and drops the company.
  - With neither way, one quiet line says "The receipt cannot be printed or emailed.", Full invoice instead shows only if the invoice has a way, and Record payment still records the payment and lists the receipt as not delivered.
  - A refused printer empties the list, with "That printer is unavailable." under it. Refused email is the red line above the buttons, "Receipt email is unavailable." or "Invoice email is unavailable.", with the address kept and unmarked. Record payment is pale teal, never grey, while it cannot be used.
- **The booking's row** names each payment by its kind and where the money went: "Deposit: Receipt S/4 · €40.00 · Bar drawer · 7 Dec 2026" («Señal: Ticket S/4 · 40,00 € · cajón de Bar · 7 dic 2026»), or "outside Waitron" («fuera de Waitron») in the drawer's place. Find a customer shows the same line on the Dashboard and the till. Once settled, a second line says what became of it: "Kept by the restaurant", "Refunded from Bar drawer · 14 Dec 2026" («Devolución desde el cajón de Bar · 14 dic 2026»), "Refunded outside Waitron · 14 Dec 2026" («Devolución fuera de Waitron · 14 dic 2026»), "Used on Terrace 3's bill" or "Used on a bill". All that has been refunded of it follows, whichever receipt was corrected, with how it went back: "Used on Terrace 3's bill · €3.00 refunded in cash · €5.00 refunded outside Waitron" («Se usó en la cuenta de Terrace 3 · 3,00 € devueltos en efectivo · 5,00 € devueltos fuera de Waitron») (lane C's and lane P's words, not an owner decision; A2395, #7387). The payment's receipt or invoice, on paper and in the email, names how it was paid as "Other" («Otro»), the word Bills uses (the watcher, 27 Dec 2026 15:26; not an owner decision; A2536, #7543). The date and "outside Waitron" are never split; a drawer's name may wrap. When a drawer did not open, "Drawer didn’t open" («El cajón no se abrió») stands in amber directly under the payment or refund line it belongs to, here and on Find a customer. Nothing is said about the opening while the box waits or cannot know, and there is no button to open it again. A note has its own small grey line under its payment or refund, "Note: Bank transfer 22 December" («Nota: …»), and wraps anywhere. It shows in Bookings, in the Dashboard's Find a customer and in the booking payment's row of a bill in Orders. It does not show in the till's booking window, and is never on a receipt, invoice, email or the guest's page.
- **No-show and Cancel** (Cancel booking in ⋮) act at once unless a payment is still waiting. Then they ask first, in a dialog titled "Mark Ana López as a no-show?" or "Cancel Ana López's booking?":
  - One sentence names the money: "Ana López paid a €40.00 deposit." or "Ana López made a €40.00 advance payment." When part of it was already corrected, the sentence also says what is left ("Ana López paid a €40.00 deposit; €25.00 of it is left." / «Ana López pagó una señal de 40,00 €; quedan 25,00 €.»), and the buttons carry the amount left.
  - The answers are Keep €40.00 and Refund €40.00… («Quedarse con 40,00 €», «Devolver 40,00 €…»), for the whole amount waiting, one per line with Back alone in the foot (Button row, **Equal answers**). Refund €40.00… opens a second step under the same title: "Refund €40.00 to Ana López.", then Cash and Outside Waitron (**Refund method in Bookings**). While nothing is chosen, the button says "Cancel and refund €40.00" or "No-show and refund €40.00". Its main button is "Cancel and refund €40.00" or "No-show and refund €40.00" («Cancelar y devolver 40,00 €», «Marcar y devolver 40,00 €»); for Outside Waitron, "Cancel and record refund" or "No-show and record refund" («Cancelar y registrar devolución», «Marcar y registrar devolución»). Back returns to the two answers. All the booking's waiting payments go back from one place.
- **Refund method in Bookings:** two rows, one above the other, as on the till and in Orders: Cash, with **Cash from** («Origen del efectivo») 8 px under it, and Outside Waitron, with an optional **Note** 8 px under it. There is no "up to", because the whole amount always goes back. The group's name is only spoken. It starts where the money came in: Cash with that drawer, or Outside Waitron; Cash with no drawer when it came into two drawers or the drawer has gone; neither when some came in cash and some outside. When money came in outside and Cash is pressed, the only drawer is chosen, otherwise the one last used in this browser. The way, drawer and note are kept through Back and a sign-in, and only the chosen way's are sent. The note starts empty, and payments refunded together all get the same note. When something is missing, every row's border, or the list, turns red with nothing written; the cursor goes there and the button is pale until it is answered. A drawer that has gone empties the list, with "That drawer is unavailable." («Ese cajón no está disponible.») under it. With no drawer, Outside Waitron alone stands as plain text, with no name over it, 16 px under the sentence, and Note 8 px under it. When the last drawer has gone it looks the same, with "That drawer is unavailable." on the red line above the buttons. While the drawers load, one grey shape of the field's size stands in their place, then "Still waiting for the box…" 8 px under it. When they cannot be read, the failed-load panel stands there with Try again: "The drawers could not be loaded." («No se pudieron cargar los cajones.»). In both, only Back stands in the foot. The chosen drawer opens once the refund is recorded; Outside Waitron opens none.
- **Refund…** («Devolver…») gives one waiting payment back, the whole of what is left, from a drawer or outside Waitron, whatever the booking's status. On a wide screen it sits before Email at the right of the payment's line. On a phone, and on Find a customer at every width, it is "Refund €40.00 deposit…" or "Refund €1,000.00 advance payment…" in the ⋮, above that payment's Email item. A payment already used, kept or refunded has no Refund…. The dialog is titled "Refund deposit" or "Refund advance payment" («Devolver la señal» / «Devolver el pago a cuenta») and says "Refund €40.00 to Ana López." («Devolver 40,00 € a Ana López.»). Under it stand the same two rows (**Refund method in Bookings**). Back is at the left and closes the window; one teal button is at the right (Button row, **Equal answers**, "With only one answer"): "Refund €40.00" («Devolver 40,00 €») or, for Outside Waitron, "Record €40.00 refunded" («Registrar 40,00 € devueltos»). No window says how the corrected document goes.
- **A booking completes by itself** when a bill takes its payment off and none of its other payments is still waiting, whether it was Booked or Seated. No button is pressed for it.
- **Refusals:** a missing permission keeps every button; pressing an answer signs in in place and then sends it, with the way, drawer and note already chosen. Either refund also needs Give cash refunds; Keep does not. When the booking's payments changed since the dialog opened, the dialog shows the payments now waiting, with the red line in its foot; No-show and Cancel go back to the two answers. If none is waiting, it closes and the refusal is the floating red box on the list. For Refund…, only the payment being refunded counts: once it no longer waits, the dialog closes and the floating red box reads "This payment has already been used, kept or refunded." («Este pago ya se ha usado, retenido o devuelto.»).
- **Email with no contact address on receipts:** the red line says "The contact email address on receipts is missing." («Falta el correo de contacto en los tickets.»). For a person who may change venue settings, the link "Go to Receipts" («Ir a Recibos») stands under it, above the buttons, and opens the default department's Receipts tab. Everybody else sees the sentence alone. (The watcher, for the sentence and who gets the link; the link's words: lane P's read; not owner decisions; A2536, #7543.)
- **A corrected document that could not be emailed:** when a corrected document that was to go by email could not, the booking still closes, or the refund still goes through, and the floating red box at the top of the list names each one by its own number, and the guest: "Corrected receipt R/7 for Acme SL: not sent", or "Corrected receipt R/7 and corrected invoice FR/3 for Acme SL: not sent" («Ticket corregido R/7 de Acme SL: sin enviar», «Ticket corregido R/7 y factura corregida FR/3 de Acme SL: sin enviar»). The number is the corrected document's, not the original's. It gives no next step, and never names a document that was not going by email.
- **Owner decision, Record a payment's receipt:** Full invoice instead in place of the Receipt / Full invoice bar, and print or email: owner, 13 Dec 2026 16:16, point 4, and 22 Dec 2026 08:52, "Yes, build them (Recommended)" (pictures `d4-booking-*`); landed 22 Dec 2026 18:06, "Land it (Recommended)" (#6830). Not owner decisions for this window: no Full invoice instead with neither way, taken from the owner's 13 Dec point about Pay, and recording the payment then (the watcher, 22 Dec 2026 13:44); the states with no drawing (lane P's read).
- **Owner decision:** drawing 2 ("Current drawings", "No-show, Cancel, Refund… and Record a payment"), with the owner's answers of 20 Dec 2026 over it: no Refund to card yet, no default kind, "Advance payment" everywhere, and the stacked answers with Back; landed 21 Dec 2026 09:24, "Land it (Recommended)" (#6482). No Bills line: owner, 21 Dec 2026 17:54; landed 21:00, "Land it (Recommended)" (#6674). Refund… and a booking completing by itself: the owner, 21 Dec 2026 16:48, "Both (Recommended)", and "not the complete button, a deposit is used by adding it to a bill, not by pressing complete"; "Refund €40.00 to Ana López.": the owner, 22 Dec 2026, "Replace "goes back to" with "Refund 40€ to....""; landed 22 Dec 2026, "Land it" (#6725). Not owner decisions: the sentence that says what is left, the red box for an unsent document (the watcher, 21 Dec 2026 03:20); the document and the guest named in the notice (the watcher, 21 Dec 2026 17:54), after the owner said it "doesn't say which receipt wasn't sent"; the corrected document's own number (the watcher, 21 Dec 2026 19:03); «Se queda en el restaurante» for kept (lane N); completing a Seated booking too, and "used, kept or refunded" (the watcher, 21 Dec 2026 17:14); Refund… on every status (lane N's plan, cleared by the watcher). The drawer opening, and no line about the corrected document: owner, 26 Dec 2026, 13:01, "Standard refund window (Recommended)", and 13:02, "Yes, as in the examples (Recommended)"; a refund starting where the money came in, 13:55, "Yes, with both (Recommended)". Cash or Outside Waitron as two choices, and the optional note, 28 Dec 2026 09:53; as drawn, 10:26, "Yes, as drawn (Recommended)"; the name Payment method, 13:44. Not owner decisions: the 200 characters and the name "Cash to" (lane P); nothing chosen for mixed money (lane P, in the drawing the owner approved); no note in the till's booking window, and the payment's note in the guest's copy of their data (the watcher, 28 Dec 2026 10:24); whole amounts only, and the rights (the watcher, 27 Dec 2026 03:25); the counts and the date (the watcher, 28 Dec 2026 00:06, 00:51 and 00:58) (A2402, #7574, #7612) ([receipts](docs/developers/design-decisions.md#a-bookings-payments-dashboard)).

### A closed bill's money (Dashboard)

- **Window:** View details is 576 px wide. On a closed bill its subtitle names the table (or Counter), the bill and when it opened; an order placed online reads "Online order 1042" («Pedido en línea 1042») in place of Counter and the bill. When the order has a booking or a collection, open or closed, that guest comes first: **Booking** («Reserva»: name, phone, date, time and party size, with Status only for Cancelled or No-show), only for a person with Manage bookings, or **Collection** («Recogida»: name, email and time). When two booked tables were joined, each booking has its own **Booking** heading. A booking without a phone has no Phone row. A counter bill that took over an online order keeps Counter and its own number, and still shows Collection. Then come the bill's totals and payments, drawn as on the till (A bill's payments). The row of an overpaid refund, or of a refund of a kept tip alone, gives no reason; another refund's reason, also when a tip goes back with the meal, is in the row's small text, "Reason: Cold soup".
- **Total after a correction:** in Orders, Find a customer and View details, Total is what the order came to after its refunds and corrections, with any deposit counted as part of the meal. When the order has a correction, View details shows rows above Total, drawn as the bill's other amount rows: **Original** («Original»), then one row for each correction, oldest first. Money given back is **Refund** («Devolución»), a rise is **Increase** («Aumento») and any other cut is **Difference** («Diferencia»). A correction of €0.00 has no row. An order with no correction has none of these rows. While the bill is open again, its change since the last receipt is one more row, Increase or Difference, and Total is what the bill comes to now. The row in Orders keeps "Credited in part" or "Credited in full" only when a correction took money off. The copies report and the customer export keep the receipt's own amount. Not an owner decision: one meaning for Total, the rows above it and the marks staying (the watcher, 27 Dec 2026 09:55); the names of the rows (lane D, read by lane P, 27 Dec 2026); Increase while open, no €0.00 row and no mark for a rise (lane P's read, 27 Dec 2026) (A2504, #7500).
- **Taken off by the box** («Quitados por el servidor»): the dishes the box took off a bill at the end of the day, straight after Items, also on a cancelled bill. The heading gives the time, "Taken off by the box · Today 05:00", with one section for each night, oldest first, and none for a night on which nothing came off. Each dish has its name, quantity and price, and no "Served by". A dish inside a set menu, or one only typed in, has no price and no dash. In such an order Items, Invoices and Payments are left out, heading and all, when empty. On a bill the box left unpaid, Left without paying reads "Today 05:00 · €18.00 · The box, at the day close"; one a person marked keeps its sentence. (Showing the dishes in the order: the watcher, 27 Dec 2026 00:52. The rest: lane P. Not owner decisions; A2397, #7499.)
- **Overpaid:** under the payments, "Refund €5.00" («Devolver 5,00 €») and "Keep €5.00 as tip" («Dejar 5,00 € de propina») are two outlined buttons, each the window's width. Refund shows whenever any of the money can go back. Keep always keeps the whole amount. When an advance holds part of a closed bill's extra, both buttons leave that part out (Overpaid bills).
- **Kept tip:** once the money is kept, "Refund €5.00" stands alone in the place of the two buttons, for the part still kept. It opens the same window, titled "Refund €5.00 tip on Bill 2". Only the kept part can go back, never a tip the guest gave while paying. When the tip changed meanwhile, the red line says "The refundable tip has changed."
- **Refund window:** 480 px wide, "Refund €5.00 overpaid on Bill 2" («Devolver 5,00 € pagados de más en Cuenta 2»): the amount, Cash, each card that can take money back, then Outside Waitron («Fuera de Waitron»), last. No line gives the reason, because the title says it. Cash is already chosen, as on the till for a guest's money. For Outside Waitron the button reads "Record €5.00 refunded" («Registrar 5,00 € devueltos»), and the refund needs Give cash refunds. When the bill holds a booking's payment and the money going back is the guests', each way says "Paid by guests" («Pagado por los comensales») under its name, as in Bills on the till. A single way is text; otherwise each way is a choice. When Cash from goes because another way is chosen, the window keeps its height, with the space above the foot; the room for "left to refund" is kept from the start, above the red line. The window may still change height when the main button takes two lines on a phone, when a message appears, or when the last drawer goes (every refund: owner, 26 Dec 2026, 12:54; last place and the kept height: the watcher, 26 and 27 Dec 2026; the rest: lane P's reads; A2456). The amount typed stays when another way is chosen: "up to", the button and "€2.00 left to refund." follow **Refund method** (Current drawings, Till). A card taken on a separate terminal is refunded there first, then confirmed with the switch. When somebody else is already refunding this bill on the separate terminal, the window's first line says so, as on the till (Current drawings, Refunds).
- **Cash from** («Origen del efectivo»): directly under Cash, 8 px from it and from the next way, and only while Cash is chosen. It lists by name each drawer a till uses ("Bar drawer", «Cajón de Bar»), and nothing else; money from anywhere else is Outside Waitron. The only drawer starts chosen, otherwise the one last used in this browser. With neither, nothing is chosen, and Refund then turns it red. A drawer that has gone meanwhile empties the field, with "That drawer is unavailable." («Ese cajón no está disponible.») under it, or on the red line when no drawer is left. The field does not show where no till uses a drawer, or when the cash given back never went into a drawer or a waiter's float. The chosen drawer opens once the refund is recorded. Where no till uses a drawer, cash taken into a waiter's float is refused, on the red line. (The watcher, 27 Dec 2026, 04:46, 05:05 and 16:09; the only drawer and the red line: lane P's reads; A2456.)
- **After a cash refund:** its row names the drawer above the time, with "Drawer didn’t open" («El cajón no se abrió») in amber above that when it did not. It says nothing about the opening while it waits or when the box cannot know. One refund over several payments has a row for each and opens the drawer once. There is no button to open it again.
- **While a card refund waits:** both buttons go, and Check again is the main button at the right of the foot.
- **Refusals:** when the overpaid amount changed before a refund, only the title, the red line and Close show, and the bill behind keeps Close and Print…. When it changed before a Keep, the red line is in the bill's own foot and both buttons go. With no answer from the box, the line says "The box did not answer." («El servidor no respondió.») and Check again replaces the choices. Without the right, both buttons stay and pressing one signs in on the spot; Cancel keeps what was typed until a password or passkey has been sent.
- **Two full invoices for one receipt:** when two boxes each made the same receipt a full invoice around an emergency switch, **Invoices** («Facturas») gives each its own line in the same words, "Made a full invoice: F/1 Acme SL · credit FS/1" («Factura completa emitida: F/1 Acme SL · abono FS/1»), one under the other. The invoice that refunds go against comes last. Each number is a link for a person who may open invoices, and plain text for anyone else. (Both invoices on the order: the watcher, 26 Dec 2026 19:39; the matching lines and their order: the watcher, 27 Dec 2026 02:44, from lane P's read 1. A2443, #7443. Not an owner decision.)
- **Owner decision:** settling bills on the Dashboard, 23 Dec 2026 11:42, "the dashboard should be able to do this as well"; the closed bill, the card refund, the kept tip's refund window and no answer as pictured, 24 Dec 2026 10:21, "Yes, land the three (Recommended)" (A2313, #7026, #7062). The other states' details are the watcher's, 23 and 24 Dec 2026, not owner decisions.
- **Owner decision, cash:** the list, the last used drawer and opening it, 23 Dec 2026 18:20, "We have to open the drawer, so we should provide a list of drawers (defaulting to the last used) and open that drawer for them"; Outside Waitron in place of "Not from a drawer", 26 Dec 2026 21:44, "Yes, land it (Recommended)" (#7358), and the windows as pictured, with no line for the reason, 28 Dec 2026 14:24, "Yes, land it (Recommended)" (#7644); Cash chosen, 18:22, "B. Cash"; the window, the open list and the row that names the drawer as pictured, and the refusal for a waiter's float, 24 Dec 2026 10:21, "Yes, land it (Recommended)" (A2313, #7074). Not owner decisions: saying when the drawer did not open, no button to try again, and one opening over several payments (the watcher, 23 and 24 Dec 2026); the words of the float's refusal (lane P's read).

## Current drawings

Build each screen from the frames in its entry, with the spec section beside them; where an entry
names a later change, the later words win over the picture. Mock-ups are never committed, so the
frames live outside the repository. Below, `mockups/` is `~/waitron-campaign-shared/mockups/`,
`till/` is `mockups/2026-11-26-till-handheld-redesign/`, `shots/` is the main checkout's
`~/workspace/repos/waitron/.impeccable/shots/`, specs are in `docs/superpowers/specs/`, and desk
files are the owner's answers in `~/waitron-campaign-shared/desk/`. "Set aside" names an older
drawing that no longer counts. The desk files, the owner's words and the pull requests behind
these approvals are in [design-decisions.md](docs/developers/design-decisions.md). A screen with no entry: see the last part, "Screens with no approved drawing".

### Till

- **Every till sheet's surface, how it comes in, and the screen behind it:**
  `mockups/2026-12-09-calmer-phone-till/` `m2b`, `m2e`, `m3a`–`m3f`. Approved 10 Dec.
  They win over every older picture below that draws a sheet over a dark layer, and over the round 1
  sheet in "Shared pieces on every screen"; that picture keeps its contents and layout. Rules:
  Patterns, "Pop-ups, sheets and dialogs"; Motion.
- **Floor, phone (map, jobs list; its bottom bar and zone sheet are replaced by the till's bar, A2084 2b-ii):** `till/` `t` A, `z` 1, `aa`, `ag`,
  `ak`; `mockups/2026-12-01-floor-menu/` `floor-plan.html#phone`, `key.html`,
  `join-seats.html#phone`, `split.html`, `table-sheet.html`. Spec: till redesign §9, §14.3;
  `2026-12-01-till-floor-plan-fit-swipe-design.md`. Approved 26 Nov; 1 Dec (spec status lines).
  Later words win for the zone sheet: the Counter entry, board `c4`; and for `key.html`, at every
  width: Patterns, "The floor map's Key", and the 9 Dec note in that spec's §9. The two zone arrows
  stand at the ends of the paging dots, above the bottom bar, on every floor page and on a
  counter's list, not halfway up the map (owner, 10 Dec; the counter's list, 13 Dec 2026, A2043).
  `mockups/2026-12-09-calmer-phone-till/` `f1`, `f3` (the map) and `f4` (the list's heading) win over
  the older pictures: no row of table buttons above the map or in a bar (approved 10 Dec, "Build it
  as drawn"; #6238; Patterns, "The unsent pencil on the floor map"). Their arrows at the map's sides
  are set aside. `f1b`, no pencil while somebody is taking that order, is built as a minute after the last save (#6256). Splitting a table (`split.html`) has no "T8 takes…",
  "T7 keeps…" or "Single dishes go on a new bill" line, and a set menu's dishes say "in menu", or
  "+€x" for a paid addition (owner, 11 Dec).
- **One alert per table, in its own zone (built: Checked, #5792; one word and one colour for lateness, #5888; one row per table in the jobs list, #6029):**
  `mockups/2026-12-09-one-alert-per-table/`
  `a1`–`a7` (the jobs list, the map and its Key, All zones, a late table, the Counter, the zone
  list). Approved 9 to 12 Dec: "It goes", "Bare icon + key line", "Grey" for food on its way, and the last drawings, 12 Dec, "Yes, the line goes": a room's page shows only that
  room, with no "ready to hand over" line either. `q6b`: a due booking on a table with another job
  keeps its own row (owner, 14 Dec 2026, "Own row, Move button (Recommended)"). The list's heading is
  Jobs, not `a2b`'s "Other jobs" (owner, 13 Dec 2026, A2043, #5974); `a1`'s room page has
  no heading when nothing is above its jobs (built, #6238). All zones is now the short home (A2084,
  below). Rules: "Floor jobs list", below. Set aside: `a2b`'s All zones, `a2c`, and
  `till/aa`'s "Rows are jobs, not tables".
- **All zones, the till's home, and a room's title line (A2084 PR 1, built, #6245):**
  `mockups/2026-12-16-order-first/` `o1` frames 1 and 2, `o6` frame 16. Spec:
  `2026-12-16-a2084-order-first-and-till-bar-design.md` §3, §4. Decided 16 Dec 2026; the built
  screens approved by the owner on 17 Dec 2026 09:49 with counters first ("Put counters first, then
  land it"). Later words win: Counters, then Seating, then Parked, then Kitchen, at every width, where the frames
  put Seating first; "Booking due at 20:30" in amber, not frame 1's blue "Booking 20:30". Not built yet: frame 1b's note, and every parked order in the venue.
  Frame 1's boxed parked tiles are replaced by the Counter's plain row (owner, 17 Dec 2026 22:50).
  Bills: A2540's drawing (`~/waitron-campaign-p/designs/a2540/`), part 2a,
  #7607; spec §8 no longer counts. Frame 2's Map/List switch is set aside (spec §4, §10).
  The bar of frames 1–3 and 16–17 is built in A2084 2b-ii (#6607), its first button reading Tables,
  not Floor (the watcher, A1900). Rules: Patterns, "Lateness on the till's floor".
  Set aside: `mockups/2026-12-14-all-zones-phone-map/` (`z1`–`z4`, All zones' Map and List) and its
  plan, `2026-12-15-a2043-3-all-zones-phone-map.md`.
- **A refused action:** `mockups/2026-12-13-one-error-look/` `e1b` (a wrong PIN), `e3` (the red
  line on a form), `t-r2-…-line` (the order screen), `t-r4-…-line` and `t-r5-…-line` (a till window
  and sheet). Later words win: 12px from the line to the buttons, where `t-r4` draws 36 and `t-r5`
  about 22, and weight 600, where the frames draw 700. `t-r5`'s Close Bill 1 sheet is not a screen;
  Close without paying draws its line. Spec: `2026-12-13-a2037-one-look-per-error-design.md`. Approved 13 Dec (Patterns,
  "Refusal line"). Still current from `mockups/2026-12-09-refusal-look/` (approved 9 Dec): `r1`
  (Pay faded), `r6` and `r7` (the plain pop-up), `r8` and `r8b` for the foot buttons' fit, and the
  floating box where there are no buttons, `r7b`, `r9`, `r10`, `r14` and `r16`. Set aside: every
  box over buttons or keys there (`r2`, `r2b`, `r3`, `r4`, `r5`, `r11`, `r12`, `r12x`, `r13`, `r15`),
  and `e1`, `e2` and the `t-r*` pictures without `-line`.
- **Floor, wide, and the till's bar:** `till/ai` (bar at the bottom); `floor-plan.html#wide`,
  `join-seats.html#wide`; `till/cf` panel 1 for the opening state. Spec: till redesign
  §9.10, §14.1. Approved 26 Nov; `ai` again 6 Dec; opening look 7 Dec. Set aside: frame `m`'s
  top tabs, and `floor-plan.html#overview`'s All zones of room maps (All zones is now the short
  home, A2084, above).
- **Floor ☰ menu:** `mockups/2026-12-09-calmer-phone-till/` `m1a`–`m1h` (the first layer by rights
  and state, and `m1e` the Cash layer). Plan: `2026-12-12-a1975-calmer-phone-till.md`. Approved 10 Dec. What This
  device opens: `#phone` of the 1 Dec file below, without second lines. The first layer's order and Cash were built in #6216. Set
  aside: `set-aside/` in that folder; the 1 Dec file's `#top-busy`, `#top-quiet`, `#bills` and `#wide`; `aj` 1's one-layer
  ☰; `floor-menu.html`. Help sits in the sheet at every width, as `m1a`–`m1h` draw it on a phone (A2084 §2, #6420). Kitchen on All zones: no frame; the owner's words, 19 Dec 2026 19:26 (#6420).
- **Floor zone sheet:** `mockups/2026-12-01-floor-menu/floor-menu-two-layers.html` `#zone`, `#zones2`.
  Spec: `2026-12-01-till-floor-menu-two-layers-design.md`. Approved 1 Dec. Set aside: `#zones`.
  Later words win for the zone list: Seating and Counters groups, a seating area's alert as a dot, a
  counter's "2 ready" (the Counter entry, board `c4`).
- **Order screen, phone and wide (one-line top, Done, what needs doing, the new order, the foot,
  the Send check):** `mockups/2026-12-09-order-screen-quieter/` `b1` frames 1–3, `b3` frames 11–12,
  `b5`; on a tablet or till, `b6` frame 13 (the phone's screen as the order column, no Menu
  button) and frame 14's caption (the Send check opens in the order column); Menu and Tables are in the till's bar at every width, with no ⌂ and no Menu in the foot (#6636; Patterns, "The till's bar and its More sheet"); the title's back arrow, and the empty phone menu's, are as `~/waitron-campaign-p/designs/a2519` draws them (owner, 27 Dec 2026). Selecting and dragging new dishes and the selection foot: `till/` `af` 2–3, `bi`; selecting sent dishes: `mockups/2026-12-12-sent-dishes-selected/` `s1`, `s4`–`s6`, `s7-1`, approved 16 Dec without Discount, and Cancel, `s2` and `s7-2` (#6311; set aside: `s3`, `sent-selected-light.png`, `sent-selected-dark.png`); a served dish's tick sits in the last column, and a row with the unfold arrow keeps its tick beside the price, because the arrow has that column (lane P, #6237); the
  words of a folded row follow Quantities and weights, "folding unsent dishes", whose 13 Dec rule
  replaces `af`'s mixed fold ("3 Burger · 2 Chips · 1 Salad"); seating a party: `till/u`. Spec: `2026-12-09-phone-order-screen-quieter-design.md` §1, §2, §5, §7, §10.
  Approved 9 Dec (the spec's status line); the same at every width, 9 Dec (spec §10, which `b6` draws). Set aside:
  `till/` `d`, `g`, `af` 1, and the order column of `m` and `s`. A table's order is always eat-in and has no Eat here or Take away choice (owner, 28 Dec 2026 00:43, "Always eat-in"; A2523, #7603). A takeaway bill moved to a table stays takeaway (owner, 14 Nov 2026, A1522, "Stays Take away") and shows a grey `wt-lozenge`, "Take away" («Para llevar»), above its dishes, on a strip that runs the full width of the order at every width. An eat-in bill shows nothing, whatever its department sells. (The badge and the strip: lane P's read and the watcher, 28 Dec 2026 03:08, not an owner decision.)
  The Send check at a table is the Counter's check sheet (`till-late-send-dialog`'s check; see the
  Counter's "one check at Pay or Send"), drawn the same at every width: when the till has marked
  dishes as closed, Allergies? (when asked) and Kitchen closed share one sheet with the Counter's
  words, tiles and foot. Send anyway only chooses, keeps its tick, and fits one line in English and
  two in Spanish at 390 px; Send n sends; Remove these n takes the marked dishes off and leaves the
  rest unsent, and is disabled while a sent submission has no answer from the box, as after a lost
  reply, when the red line reads "Request unsuccessful, please try again." above a live Send n. An
  allergy question alone keeps the 14 Dec allergy window and its one-tap None (the watcher, 20 Dec
  2026 20:11; not an owner decision). A closure the box reports first keeps its own station or zone
  window. On a tablet or till the sheet opens in the order column (`b6`, frame 14's caption).
  Owner, 9 Dec 2026: `b3` frame 11, spec §§5 and 10; built in #6616.
  The foot of a first bill with nothing left to pay: `mockups/2026-12-24-a2369-close-button/` `1`,
  `1b`, `1c`, `1d-no-printer-assigned`, `1d-no-printer-assigned-pressed` and `1e` (owner, 24 Dec
  2026 15:59, "Yes, as drawn (Recommended)"; all but `1e` redrawn after that answer; A2369, #7156;
  Patterns, "Closing a bill with nothing left to pay"). The full invoice above these
  buttons, at a table and at the Counter, has no drawing; its box is Pay's, `d1-pay-full-invoice-*`. A reopened bill's foot: `2`, `2b` and `2c` in the same folder (same owner answer; A2369).
- **Menu sheet and period dropdown:** `mockups/2026-11-27-period-line/shots-light/` and
  `shots-dark/` `1400x1300-full.png` (second version); the veil under the open box,
  `~/waitron-campaign-c/a1624-2-shots/round3/`. Spec: `2026-11-27-till-menu-period-dropdown-design.md`
  §4. Approved 27 Nov; veil 30 Nov. Set aside:
  `period-line-light.png`, `-dark.png`.
  **When there is no menu to order from** (A2302, #6957): one `emptyReadMessage` sentence under the
  menu box, at the Counter and at a table. On a phone's Counter it also shows in a new order with no
  dishes; on a wide till the Counter's order column stays blank. It reads "Dining room: closed,
  opens at 20:00." («Comedor: cerrado, abre a las 20:00.»), or "Dining room: closed." («Comedor:
  cerrado.») after the business day's last service or on a day off; the closed zone's own sentence,
  with no time ("Terrace is closed.", «Terraza está cerrada.»); "No menu is published." («No hay
  ninguna carta publicada.»), which comes before the others; "No menu for this zone." («No hay carta
  para esta zona.»); or, while a period runs but nothing can be ordered, "Nothing can be ordered
  now." («Ahora no se puede pedir nada.»). Under a closed department or zone, a person with a
  Dashboard sign-in who may change the hours has an outlined **Opening hours** («Horario de
  apertura») button; under the no-menu-published sentence, one who may manage menus has **Menus**
  («Cartas»). Each is the shared button at its normal height, with bold ink words, ends in the muted
  new-tab icon and opens the Dashboard in a new tab. This is the one place the next opening shows
  outside the open dropdown. A stopped station is unchanged: its line under the search box, and
  faded tiles with the clock in the top left corner that can still be tapped. Owner, 23 Dec 2026
  11:56, "yes build it", to `proposal-3.png`. "No menu is published." without "yet": the watcher, 23
  Dec 2026 14:07, not an owner decision.
  **An order while closed** (A2315, #7015): under a closed department's sentence, a person who may
  take orders has a secondary **Continue anyway** («Continuar de todos modos») button, 44 px tall
  and as wide as its words, when there is a service to offer. Where **Opening hours** also shows, it
  goes on its own line underneath, 8 px below, both centred. Pressing it opens the menu for that
  order only, at the Counter and at a table: the zone's main menu for the next service while one is
  still to come that day, otherwise for the last service; on a day off, for the most recent service.
  If that menu is not published, the service's first published menu opens. The menu box still says
  Now · Closed, and Next where there is one, and ticks the menu on show. Keyboard focus moves to the
  menu box, or on a phone's Counter to the menu sheet. The choice ends when the order is sent or
  paid, or the person leaves the table, and the sentence and button come back. Dishes left unsent at
  a table stay in the order, marked "Not on sale now", until someone presses Continue anyway again.
  Other tills, guests' menus and online orders stay closed. A closed zone has no such button. Owner,
  23 Dec 2026 18:12, "1, this one order (Recommended)", to `comparison-4.png`, column 1. The day
  off's menus: the watcher, 23 Dec 2026 16:57; the end on leaving: the watcher, 24 Dec 2026 00:08;
  the place above Opening hours: lane P; none of these is an owner decision.
  **One price and one search result per dish** (A1523, #6967): a dish or size that the zone's main
  menu also sells separately shows and charges the main menu's price, whichever menu it is opened
  from; any other keeps its own menu's price (owner, 23 Dec 2026 12:10, "Yes, build it
  (Recommended)"). A dish the main menu lists only as an extra stays for sale on the staff menu at
  the staff price (watcher, 23 Dec 2026 16:03; not an owner decision). A menu whose period has ended
  follows that period's main menu. Search shows a dish once across the menus on now: under the open
  menu when it lists the dish, otherwise under the first menu that does (once: owner, 23 Dec 2026
  12:11, "Once (Recommended)"). When both menus sell the dish in sizes, a size sold only on another
  menu joins the same result. When only one of them has sizes, the result takes the main menu's
  form, plain or with sizes, and the other form is reached by opening its own menu; the staff menu's
  form shows only when the main menu does not sell the dish separately (watcher, 23 Dec 2026 15:38;
  not an owner decision). A period that has ended keeps its own group (lane G's build, not an owner
  decision). Set aside: the repeated results in A1523's v4 `search` picture.
- **Till menu, an open category and Home (table and Counter, A2115, #6465):**
  `mockups/2026-12-16-order-first/` `o2` frame 4 (an open category) and `o3` frame 9 (Home). Spec:
  `2026-12-16-a2084-order-first-and-till-bar-design.md` §5.2. Decided 16 Dec 2026 in the owner's
  design session over drawings (§1). Opening a category shows every dish inside it on one page, in
  menu order, instead of one folder at a time. Each sub-category, and each one inside it, is a
  heading in small grey capitals (13 px, 0.06 em letter spacing, 14 px above its tiles); a category
  with no sub-categories shows its tiles under the breadcrumb, with no headings and no shortcuts.
  Under the breadcrumb, one outlined pill per heading, in menu order: 36 px tall, 14 px bold, 8 px
  apart, drawn with the shared `togglePillStyles` and never shown pressed; a row that does not fit
  scrolls sideways. A tap scrolls to the heading and moves focus to it. The pills and the breadcrumb
  scroll away with the dishes (watcher, 19 Dec 2026 22:18). The customer menu keeps its own links,
  which mark the current section. Home shows the category tiles and the venue's explicit Home
  placements: dishes placed on Home, venue shortcuts, set menus and Custom item; a category's
  dishes appear only once it is opened (owner, §1; the placements kept by the watcher, 19 Dec 2026
  22:01). Every dish grid follows one width rule: two to a line at 360 px on the Counter, three at
  390 px, four at 1024 px (watcher, 19 Dec 2026 22:18); this wins over §5.2's "three to a line on a phone" and
  over frame 4. Not taken from these frames: the path still starts with the house icon; Home's
  tiles keep the folder icon and outline; frame 9's "Sent to Terrace 2" notice (§5.8) and the bar
  (A2084, lane J) are not part of this entry.
- **Dish options sheet (an unsent dish, at a table or on the Counter):**
  `mockups/2026-12-09-order-screen-quieter/b3` frame 10. Spec:
  `2026-12-09-phone-order-screen-quieter-design.md` §4. Approved 9 Dec. Set aside: `till/f` 1.
  Built in #6117.
  - **Sheet:** it rises from the bottom with a grab bar, inside the order column on a tablet or
    till. Everything in it keeps the dish sheet's side margins, the arrow included.
  - **Top:** an icon-only Back arrow on its own line, then the dish's name over its price with the
    – n + stepper at the right, drawn by `wt-dish-facts` (the arrow's line: watcher, 15 Dec 2026
    06:05). While the
    row's own size is sold out, the price is followed by `· Sold out` («Agotado»), or that stands alone
    where there is no price, and the number cannot go above the row's (A2537, #7544; not an owner
    decision). A weighed dish has no stepper; its amount is typed under the note. A size sold in
    another unit than the dish the sheet opened with asks for its own amount, here and in Menu Add:
    a weighed or measured size has an empty Amount field under the note, showing its unit, and a
    counted one has the stepper at 1; between two counted units the count stays. The heading is then
    the name alone, and Add shows no price until there is an amount. Going back to a size in the
    first unit shows that unit's amount again. A folded group has no stepper or amount; its count is
    on the dish sheet, and it offers no size that would ask for an amount except the one it has.
    (The size in another unit: the watcher, 25 Dec 2026 14:13, not an owner decision; A2389, #7204.)
  - **Back:** returns to the order, not to the dish sheet, and asks before dropping changes. It
    stays available while the order is busy (watcher, 15 Dec 2026 06:05).
  - **Choices:** equal boxes, two to a row, where frame 10 draws each only as wide as its words
    (owner, 16 Dec 2026 09:41, "Equal boxes"). No course field; a required choice starts unpicked
    unless the venue set a default, and also while that default is sold out, until it is back on
    sale (owner's 9 Dec 2026 spec, `2026-12-09-phone-order-screen-quieter-design.md` §4; A2099,
    #6408).
    Each group's name, "Note" and "Contains" are group labels: small, bold, capitals, muted. Menu
    Add and a sent dish's Options draw their group names the same way.
  - **Size prices:** each size's box shows its full price with its own unit, `€48.00/kg` /
    `48,00 €/kg`, and a size sold as Each shows the price alone, `€12.00`. The price is small and grey at
    the box's right. When the longest word of the name has no room beside it, the price goes on its
    own line under the name, at the name's left edge; each box does this on its own, so the price
    beside it in the row can stay at the right. A word is split only when it is wider than the
    name's line, which keeps room for the ✓ at its end; a price wider than the whole box, as with a
    venue's own long unit, wraps inside it. When a dish's sizes are sold in different units, its
    menu tile's price range names no unit, `€12.00–€48.00`, and Menu Add shows the chosen size's
    price under the heading. When they share one, the range names it, `€40.00–€48.00/kg`. Lane P's
    read, cleared by the watcher, 25 Dec 2026 14:48; the price under a long name: lane P; not an
    owner decision (A2389, #7217).
  - **Foot:** Remove and Done at equal widths. Remove has red text and the ordinary border, and the
    order's Undo brings the dish back. Done returns to the order, saving any change. Done, and Menu
    Add's Add, follow Required (Inputs): each works until its first press. A press with a required
    choice missing puts '‹group name› — choose one.' in red under that group's last choice; a group
    allowing several says '‹group name› — choose at least ‹n›.', ‹n› being its minimum, or
    '‹group name› — choose ‹n›.' when its minimum equals its maximum (watcher, 17 Dec 2026 23:16,
    A2099, #6408; not an owner decision). The
    sentence uses the venue's own name for the group. The press marks every such group, moves the
    cursor to the first (whose focus ring runs 4 px round the whole group, inside the sheet's side
    margins), and only then greys the button until every required choice is made. A required group
    that cannot be met, with every choice sold out or too few left for its minimum, keeps the button
    greyed from the start, with no sentence. Owner, 17 Dec 2026 10:14, "Follow the 13 Dec rule"
    (A2097, desk `done/20261217-0522-g-required-choice-groups.md`); the group that cannot be met and
    the wording for several, the watcher, 17 Dec 2026 22:43, not an owner decision (#6396). Change
    dish, on a dish already sent, follows the same rule, with the same sentences in the same place,
    once something has changed (the watcher, 21 Dec 2026 20:30, A2216, #6707; not an owner
    decision).
- **Set menus on the order:** the price column of `mockups/2026-11-27-set-menus-on-the-till/`
  `sm-ab` 2, with the menu named: a covered dish says "in Menu of the day" («en Menú del día»),
  never a bare "in menu"; a supplement or paid extra says "+€5.00", an à la carte dish its own
  price, on the order screen as `mockups/2026-12-09-order-screen-quieter/` `b1` and `b6` draw it,
  with no Courses/Bill switch at any width (owner, 9 Dec 2026, A1984 spec §1: "Drop it, pay opens
  the bill"). The Counter uses the same words once the box has saved the dish in a menu. A folded
  row shows the sum of its dishes: €21.50 and +€8.00 read €29.50, two +€5.00 read +€10.00, and
  dishes included in two menus with nothing extra to pay name both. When every dish in a row is in a
  menu, its sheet, new or sent, repeats the row's words; otherwise the sheet shows the price of
  each. The menu's name wraps in a column no wider than 18 characters or 36% of the window,
  whichever is smaller; money stays on one line. On a dish whose order moved zone, the crossed-out
  old price sits in that same column, before the name. If a saved Counter dish's count is raised,
  the name goes until the order is saved again, and no old price is struck out. Split keeps "in
  menu". Menu named and folded sums: owner, 9 Dec 2026, A1984 spec §8.3; the Counter, §10. The
  column's cap, the sheet's words, the moved dish and the raised count: the watcher, 21 Dec 2026
  17:31, 18:14 and 18:50, not owner decisions (#6696). Each set menu is read in Pay's Items list,
  Items review and Paid's list of dishes still owed as `sm-ab` 3's lines without the course word
  under each dish: the menu's name in bold with no count of one, its dishes one step in on the
  page's grey under it, and a supplement as `+€1.50`. The Items list, Paid and the guest's **Choose
  dishes** draw them with `wt-dish-pick-row` and the shared
  `packages/ui/src/bill-money/set-menu-rows.ts`, on the till through
  `apps/till/src/widgets/set-menu-pay-rows.ts`. The review draws them with
  `till-set-menu-bill-view`, which adds `sm-ac` 1's grey "still to order" row and draws the menu's
  price bold and a dish's price regular, as `sm-ab` 3 does (watcher, 14 and 15 Dec 2026, A1913,
  #6091; Paid, A2065, #6132). Order shows no count of them (watcher, 14 Dec 2026, A1984, #5990).
  Spec: `2026-11-24-set-menus-automatic-grouping-design.md` §2a. Approved 27 Nov. Set aside: `sm-ab`
  1; the switch in `sm-ab` 2–3 and its Bill view in `sm-ab` 3 and `sm-ac`; `sm-ad`.
- **A dish's sheet, new or sent (a tap on any dish row; nothing opens inside the list):**
  `mockups/2026-12-09-order-screen-quieter/b4` frames 7–9. Spec:
  `2026-12-09-phone-order-screen-quieter-design.md` §4. Approved 9 Dec. Set aside:
  `mockups/2026-12-01-sent-dish-sheets/` phone 1. Built in #6061; on the Counter in #6138.
  - **Header:** the dish's name (a weighed dish's amount follows it, `Cheese 250 g`), then one muted
    line, then its allergens and diets on their own row through `wt-dish-facts`, chevron at the
    row's end. The – n + stepper sits at the right (spec §4, owner 9 Dec 2026). The muted line joins
    its facts with a spaced middle dot, in this order: price, state,
    **Sold out** («Agotado») on a dish not sent yet that has sold out, who took the order once sent,
    and `n of m served` where part is served:
    `€2.00 each · Sent 21:45 · Taken by David · 2 of 4 served` /
    `2,00 € c/u · Enviado a las 21:45 · Pedido tomado por David · 2 de 4 servidos`. The price is
    plain at one (`€5.00`), `€5.00 each` / `5,00 € c/u` above one, and per unit when weighed
    (`€12.00 / kg`), for a new or sent dish, at a table and on the Counter alike (frames 7 and 8,
    owner, 9 Dec 2026, #6189; a sent dish at one, `mockups/2026-12-16-guests/` frame 5, A2086). The
    states are not sent, Sent hh:mm (when its group went to the kitchen, also for a dish with no
    kitchen work), Preparing, Ready, At the pass, Held, Served hh:mm, and Cancelled, charged
    (watcher, 16 Dec 2026 19:32 and 19:52). **Taken by** / **Pedido tomado por** names the staff
    member credited with the order (whoever sent it from their device), in every sent state
    including Served and Cancelled, charged, in the same muted grey as the price, and is left out
    when nobody is recorded. It never names who sent, served or cancelled the dish (owner, 17 Dec
    2026: "who took the order rather than who sent it to the kitchen or who delivered it… It doesn't
    need to be very visible"; watcher, 17 Dec 2026 09:52 and 10:38; #6251). A dish a guest sent from
    their phone says **Online** / **En línea** in that place and names nobody, also when a waiter
    sent the rest of its course. A row of identical dishes names everyone who took one, waiters
    first and Online last: `Taken by David · Online`. The step that asks whether the kitchen has
    started it says the same after the time (spec `2026-12-22-online-ordering-design.md` §6,
    approved by the owner 22 Dec 2026; naming everyone is not an owner decision; A2299, #6989). A
    guest who gave an allergy from their phone is **Online 1** / **En línea 1** wherever the till, a
    kitchen screen or a kitchen ticket names them, in that screen's or ticket's own language (the
    watcher, 24 Dec 2026 09:21; not an owner decision; A2276, #7149). A fact that fits the column
    moves to the next line whole (`dotParts`, `packages/ui/src/dot-parts.ts`). The order list does
    not show who took a dish (owner, 16 Dec 2026). A cancelled dish that charges nothing, its extras
    included, is left out of a table's order and out of Done, so "Cancelled, charged" never stands
    beside €0.00. It is left out of Pay's Items too, so choosing every dish listed there pays the
    whole bill. The Paid screen's dishes left to pay, and a paid Counter order, leave the same dish
    out (A2385). Move dishes leaves it out on a bill that has a receipt; on a bill without one it
    stays listed, so that it can move with the rest. When only some of a free dish is cancelled, the
    order lists what is left. The plain list shown while the current orders cannot be read follows
    the order's rule. A cancelled dish in a set menu stays in all of these, because the menu charges
    for it, and on the order its price column names the menu (the watcher, 25 Dec 2026 03:01 and
    03:45, for leaving the row out; the set menu's dish, the bill without a receipt, the Paid screen
    and the paid Counter order: A2385, #7165; not owner decisions).
    A sold-out dish not sent yet reads `€3.00 each · Not sent · Sold out` /
    `3,00 € c/u · Sin enviar · Agotado`; its + is greyed, and − and Remove still work (A2537, #7544;
    not an owner decision).
  - **Serve buttons:** a sent dish still to serve has Serve 1 and Serve n under the header. The
    sheet closes once the last of that dish is served, on this till or another, so Undo, Pay and
    Tables can be pressed at once. With some left, or when the serve is refused, it stays. A dish
    already served when its sheet was opened keeps its sheet (A2311, #6951; the watcher, 23 Dec 2026
    10:19; not an owner decision). A served dish has the checkmarked **Served · Undo** / **Servido ·
    Deshacer** button in their place: same size and style, same Undo (frame 9; watcher, 14 Dec 2026
    17:57). Buttons and stepper sit inside the sheet's text margins.
  - **Rows:** `wt-menu-row` with a leading icon and a › on every row except Remove, and no "…"
    (watcher, 14 Dec 2026 18:31).
  - **Served dish:** Options first, showing what was recorded, and no Move to another station (frame
    9; watcher, 14 Dec 2026 18:31).
  - **Partly served dish:** Options first, showing what was recorded, then **Undo served** /
    **Deshacer servido** as its own row; it keeps Move to station.
  - **Remove at one:** – at 1 asks "Remove {dish}?" / «¿Quitar {dish}?» as a step inside the sheet,
    with a red Remove row (frame 7 caption).
  - **A table's new dish:** no Discount (watcher, 14 Dec 2026 19:06). The Counter keeps Discount on
    its saved dish.
  - **Move to another bill on one portion:** one sent or served portion of a saved line of several
    has it too, in the same place as on a whole dish (spec §4, frames 8–9, owner, 9 Dec 2026; built
    in #6111).
  - **An opened sent portion** looks like the portions beside it; only its sheet shows that it is
    open (spec §4 and `b4`, "Nothing opens inside the list", owner, 9 Dec 2026; #6111).
  - **Move to another bill on a new dish:** a table's new dish that can be edited has it too, between
    Note and Remove (spec §4, frame 7, owner, 9 Dec 2026; built in #6189). A new dish inside a set
    menu has no such row (the plan the watcher cleared, 16 Dec 2026 04:50).
- **Sent-dish sheets (Cancel, Discount, Move to station):** `mockups/2026-12-01-sent-dish-sheets/`
  phones 2–5; the dish's allergens and diets, `mockups/2026-12-02-built-twice/dD-chevron-pair.png`.
  Spec: `2026-12-01-till-sent-dish-sheets-design.md`; one-of-each round 13. Approved 1 Dec; dish
  facts 2 Dec. Set aside: `void-approaches.html` B and C. No answer in the Cancel sheet carries an
  amount, at a table or on the Counter (owner, 27 Dec 2026, 21:40, "should we remove the prices from
  all the cancel / still charge etc lines"). On a paid bill the separate answer "Cancel and refund
  €7.80" keeps its amount, because it gives the money back (the watcher, 28 Dec 2026, 00:38; not an
  owner decision; A2361, #7618).
- **The allergy window (table Send, a table bill's Pay and Counter Pay):** `mockups/2026-12-14-allergy-window/` `a1`–`a5`
  (frames 1–16). Spec: `2026-12-14-allergy-window-design.md`. Approved 14 Dec, board by board.
  Built so far: the guest step's allergen buttons (frames 3–4, #6072; Patterns, "Tabs, pick-one bar
  and on/off pills"); the question, guest, dish and Allergy alert steps as one sheet for table Send,
  Change, the table name's Allergies and Move to a table (frames 2–8 and 14–16, #6105), for
  Counter Pay (frames 9–12, #6170), for accepting a transfer at a table (#6199) and for paying a
  table's bill, from the table or Bills, when paying sends dishes and the table has no answer
  (#7380; the watcher, 26 Dec 2026, A2466, not an owner decision). The kitchen's copies of a dish given to a guest are built too (frame 13: Station, Pass, the "Allergy changed" notice and paper, #6275), and so is a dish shared by the table (frame 13: Station, Pass, the notices and paper, #6283); the Counter's copy has no "For the table" line (owner, "No label on the Counter (Recommended)", 16 Dec 2026, `desk/done/20261216-0320-h-6170-for-the-table.md`, carried to the kitchen by the watcher, 17 Dec 2026 01:29). Keeping the last shared warning at the Counter, Moved slips showing the current warning, and the first Counter answer rechecking earlier dishes are the watcher's (17 Dec 2026 03:38), not owner decisions. Set aside:
  the window #5978 drew.
  - **The sheet:** one till sheet, rising from the bottom on a phone and inside the order
    column on a tablet or till. Over Pay on a wide till it sits in Pay's column, also when Pay was
    opened from Bills. Saving the answer carries on with the same payment; Cancel returns to
    Pay with nothing taken or sent. At a table that pays first, with dishes still to send and no
    answer yet, Take off, Keep the difference and Refund the difference ask too, even when the
    booking's payment covers only part of the bill; the dishes still wait until the bill is paid. The
    question and the approval for Keep the difference or Refund the difference are never open
    together: the question comes first. A table that
    left without paying and has since been closed is not asked (the watcher, 26 Dec 2026, A2466 and
    A2472; not an owner decision). Accepting a transfer with a table chosen asks the same question
    before saving; the sheet rises over the Transfers window, centred at the foot of the screen on
    a tablet or till. With no table chosen, nothing is asked. If the box refuses the allergy
    details, does not answer, or finds the same party changed, the sheet stays open with its
    answers, as in Move to a table, and the refusal shows once, as the red line above its buttons;
    a different party starts the question again. A table that cannot take the order (for example
    one waiting to be cleared) closes the sheet, and the refusal is the red line above Transfers'
    Cancel and Save, the table still chosen (the watcher, 16 Dec 2026 07:47 and 17 Dec 2026 01:44;
    shown to the owner, who asked only that the refusal show once, 17 Dec 2026 10:11, #6199). Its guest and dish steps have the back arrow in the heading
    (Pop-ups, sheets and dialogs, "A window's further step"). A later Send opens on the first
    guest's dishes; Back there opens the saved guest's form and keeps the dishes chosen. At the
    Counter the steps replace Pay's questions inside the same sheet. Pay, Send and every step share
    one title size (22 px) and 52 px buttons, and their buttons and dish rows share one left and
    right edge. Back on the first guest's form returns to Pay.
  - **Guests:** one already entered shows above the form as one muted line, "May: milk", and the
    saved-guest list uses the same line. Delete is as wide as its word, at the left edge, in the
    form and in the list.
  - **Dishes:** each is a `wt-choice-tile round-check` row at least 64 px tall, which grows with its
    content and keeps about 12 px clear above and below: the count and name, its allergen marks
    muted under it, each extra on its own line with its marks, and an empty circle at the end. A
    chosen dish is the ordinary chosen tile with a filled teal tick. One chosen for another guest is
    muted, cannot be tapped and says "May's" / «De May» in place of the circle. When staff edit
    saved allergies, a dish given to a guest who is allergic to something in it says
    "Contains: milk" in bold red on its row, at the alert's text size; Save still works.
  - **Allergy alert's labels:** a dish given to a guest says "For May" / «Para May» at the right of
    its name, at tables and on the Counter. A dish given to nobody says "For the table" / «Para la
    mesa» there at a table, and has no label on a Counter order, where its name stands alone above
    "Contains: milk" and the guests' allergies.
  - **Buttons:** Cancel and the main button share the width equally. Allergy alert has a red
    triangle and heading with no back arrow; Back is at the left and Send anyway (Continue anyway
    at the Counter and in a table bill's Pay, where the last dish page's button is Continue), the
    ordinary teal main button, at the right, each at its own width on one line, level with the
    edges of the alert's text. Where they do not fit, each takes a full-width row, Back on top.
    Deleting a guest from Pay does not mention sending the order.
  - **Decisions:** the boards, owner, 14 Dec 2026. The watcher, 15 Dec 2026: the arrow and the
    circle, 02:17; teal Send anyway and the saved-guest line, 03:24; the warning while editing,
    03:38; Back on a later Send's first page, 11:09. No label on the Counter for a dish given to
    nobody: owner, 16 Dec 2026, 09:45 ("No label on the Counter (Recommended)").
- **Taking dishes off a bill:** `mockups/2026-12-08-cancel-items/`: Remove on an unsent dish's ⋮
  with its Undo bar (`c1`, `c1b`); dishes still unserved at Finish table, all on one sheet (`c7`,
  `c7b`, `c11`); a manager's approval as a step (`c5`, `c5b`). Approved 8 Dec; `c5`, 11 and 12 Dec.
  Patterns, "PIN and approval steps", wins over `c5` for Cancel in place of Back and for the dots.
  Set aside: `c8`, `c10`, `c12`, `c13`. Finish table asks what happened to each unserved dish with
  `c7`'s cards (`wt-choice-tile size="row"`), each with only its name (owner, 23 Dec 2026, 14:03,
  "Remove all of the grey reason sentences"; no amounts: owner, 27 Dec 2026, 21:40, A2361; this wins
  over the sentences drawn in `c7` and `c7b`), under "3 dishes not served on Bill 1" (built in
  #6826), where a weighed dish counts as one dish, whatever its weight (A2364). Nothing is chosen
  beforehand. The button is grey until every dish has its answer and the table its reason, with a
  note where that reason needs one; this is an exception to Required. Until every dish has its
  answer it reads "Cancel and refund" with no amount, as `c7` draws, or "Cancel" where no dish can
  give money back. Under each bill's dishes stands one line for the bill, on every bill: 22 px,
  bold, a thin line above and below, "Refund €3.50" («Devolución») or "Still to pay €7.00" («Queda
  por pagar»). It shows once every dish of that bill has its answer, changes as staff tap, and stays
  in sight while that bill's dishes scroll. When nothing goes back it reads "Refund —", never €0.00
  (owner, 27 Dec 2026, 21:38, "Yes, no €0.00 anywhere (Recommended)"), and the button reads
  "Cancel". The button adds up what goes back on all the bills, so it and the refund that follows
  agree (owner, 25 Dec 2026, 10:38, "Yes, land it (Recommended)", A2387, #7179). One bill's refund
  is never set against another's debt. While any bill owes, the button is grey, and when the window
  lists several bills a red line above it names each one that owes: "Bill 2 · Still to pay €7.00".
  (Drawing `~/waitron-campaign-p/designs/a2361/`, which the owner answered on 27 Dec 2026 with the
  two changes above; on every bill: the watcher, the same day; A2361, #7618.) No amount is lowered
  to what this device can give back; the refund window then says what is left to refund. On a paid
  bill that the box does not price as a whole (next sentence), once the dishes listed before it use
  up what this device can give back, a dish is offered no refund and stays charged (the watcher, 25
  Dec 2026 06:43; not an owner decision). On a paid bill with a set menu, also after an earlier
  refund has broken the menu up, on a paid bill that already has a correction, goodwill included
  (A2350), on a paid bill with a discount on a dish that still costs something (A2361), and on a
  paid bill where a dish given free holds a share of the price paid, as a drink with its own VAT
  rate can on a takeaway bill, whether that dish is waiting, served or cancelled, the box prices all
  the dishes taken off together, in the bill's own order, so the amount is the same whatever the
  order of the taps, and the guest ends up paying what they would have paid without it (owner, 23
  Dec 2026, 11:36, "Same as before paying (Recommended)"; after a menu breaks up: the watcher, 24
  Dec 2026, 15:55; with a free dish: the watcher, 24 Dec 2026, 18:45, A2377; with any discount:
  owner, 25 Dec 2026, 14:36, "yes land it", A2361). On these bills a missing dish comes back at its
  discounted price, and an amount off covers what is left first: with €10.00 off a Soup, a Hake and
  a Water and €6.00 paid, a Hake that never came gives back all €6.00 (owner, 25 Dec 2026, 09:53,
  "Yes, land it (Recommended)", A2350). A dish given free stays free after it is served, so the
  amount keeps to that rule. The paid dishes can all come back although a dish given free was
  served, also when only some of its portions were: a €19.00 menu of which only the free water
  arrived gives back €19.00 (owner, 24 Dec 2026, 17:45, "Yes, give back €19.00 (Recommended)",
  A2335), and a €30.00 wine that never came gives back €30.00 although the soup of a menu given free
  was served (owner, 24 Dec 2026, 21:15, "Yes, land it (Recommended)", A2377). Taking a dish off can
  break up a set menu, and the menu's own discount goes with it, so the refund can fall, with no
  warning on the dish: with a menu at 75% off, and a €15.00 tart and the menu's soup both missing,
  the bill gives back €1.00. When what is left costs more than was paid, the line reads "Still to
  pay". Waitron adds no discount by itself; staff who want to give one reopen the bill (owner, 26
  Dec 2026, 22:33, "the staff can add their own discount to fix it.no extra logic"). On one of these
  bills, taking dishes off can never leave the bill below a booking's payment after Keep the
  difference, or a dish below its part of a refund already made, goodwill included (A2335, A2377,
  A2350, A2353, A2395; not an owner decision). On such a bill, where the dishes chosen would do
  that, as dishes never sent or still held can from the start, the red line above the button says
  so: "The booking's payment (€10.00) is more than this bill would come to (€6.00).", or "A dish on
  this bill holds part of a refund already made, so its price cannot go below that part." The lines
  of the bills the box prices do not show, each dish not started has its "Cancel, still charge"
  card, and the button is grey until enough dishes are charged again (for a booking's payment, that
  it gives the reason and staff can keep the charge: owner, 24 Dec 2026, 17:45, the same answer; the
  words are lane P's and the watcher's, 24 Dec 2026, 17:05; for a refund already made: A2353, not an
  owner decision). On any other paid bill the box checks such a payment only when "Cancel and
  refund" is pressed. The same red line then shows and each dish not started gets the same card; the
  amount and the button stay as they were, and the line goes when an answer changes. What the bill
  would come to is its dishes less what was already given back on it, and reads €0.00 when that is
  below zero (A2353, lane P's reads 2 and 3; not an owner decision). A payment with its own receipt
  or invoice, a guest's or a booking's, does not stop the refund, on any paid bill: a €7.80 dish
  that never came gives back €7.80 although the last payment was only €2.20, and a company that paid
  €10.00 for its booking gets €8.00 back, in cash or Outside Waitron, when only €2.00 of dishes came
  (both: owner, 25 Dec 2026, 10:37, "Y", `desk/done/20261225-0633-c-7142-unserved-dish.md`; A2353,
  #7142; A2395, #7242 and #7387). While a booking's payment can still go back Outside Waitron,
  Finish table leaves the bill and the table open until the extra is refunded or kept as a tip
  (A2395, #7387; not an owner decision). A booking's payment after Keep the difference does not go
  back yet; that limit is to go (owner, 26 Dec 2026, 09:58,
  `desk/done/20261226-0233-c-7242-booking-refund-cash.md`). While the box works the amount out, the
  words and amount of each bill it is pricing are hidden and the button is off. Their row keeps its
  height and its two thin lines. After 0.3 s two grey shapes stand in the row, and after 5 s one
  "Still waiting for the box…" floats over the button. If the amounts cannot be read, the
  failed-load panel sits above the button, "don't charge" is off on those dishes, and the charge can
  still be kept; an answer that changes no "don't charge" choice leaves the panel there (lane P's
  reads 1 and 2; not an owner decision). (Built in #6969.) An unsent dish is a plain line, "Not sent
  to the kitchen · take it off the bill"; on a device that does not hand orders over, a held dish
  with a kitchen ticket says only "Take it off the bill" (the watcher, 22 Dec 2026 15:19; not an
  owner decision). Where the charge must stay, the dish reads "Cancel, still charge" as text; if it
  was sent and its start is unknown, "Has the kitchen started it?" comes first, with the required
  star, for a free or already refunded dish too (the watcher, 22 Dec 2026 14:13; not an owner
  decision). A till that takes no cash still offers the refund for a dish a booking's payment paid,
  and the Refund window then has Outside Waitron alone; for a guest's cash the dish keeps "Cancel,
  still charge" (the watcher, 26 Dec 2026, 17:14; not an owner decision; A2395, #7387). A dish with
  money already refunded shows "€5.00 already refunded" («Ya se han devuelto 5,00 €») in place of
  the choices, and the total leaves it out (the watcher, 22 Dec 2026 12:07, #6496; not an owner
  decision). A dish given free that holds a share of the price paid shows "Given free: no refund"
  while any of it is still to be served, never "already refunded" (the watcher, 22 Dec 2026 13:12,
  #6496; the words: lane P's read 1, A2377; not owner decisions). The whole price stands on the paid
  dishes, and the free dish comes off the bill with the last of them. Once all of it is served, it
  is not listed. "Cancel, still charge" is also a card for a dish not started, once its bill has
  owed money; or after the box refuses because a booking's payment after Keep the difference is more
  than the bill would come to, or because a dish holds part of a refund already made; or while the
  amounts cannot be read; or when the person may not take payments (the watcher, 22 Dec 2026 15:19),
  where the red line stays and says why. Beside it a dish's plain line becomes a card, "Take it off
  the bill", still ticked. Both stay until the window's dishes are read again, so that the choice
  can be taken back (A2335, A2353, A2361). Not owner decisions. A corrected receipt that can be
  neither printed nor emailed never stops "Cancel and refund"; it is listed under Alerts (owner, 22
  Dec 2026, "No, take the money"). Finish table is one sheet, titled "Finish Table 7" in bold with
  ✕, in the middle of the screen on a tablet or till (built in #6856). Where a listed dish can be
  marked served, and the device's profile hands orders over, **Mark sent dishes served** («Marcar
  enviados como servidos») stands once, outlined, first on the sheet, 12 px under the title row and
  above every bill's dishes. It marks the sent dishes of all the listed bills served and closes the
  sheet. The bill that was open stays open, with the "Octopus · Served" bar and Undo for five
  seconds, and staff press Finish table again. A dish on hold or not sent stays as it is, and on
  such a device its line says so: "Still on hold · take it off the bill" («Aún en espera · quitarlo
  de la cuenta») or "Not sent to the kitchen · take it off the bill" («Sin enviar a cocina ·
  quitarlo de la cuenta»). A sent dish with no kitchen station says "Take it off the bill". While it
  is serving, the button keeps its place and its look with the spinner on it, and "Cancel and
  refund" is grey with no spinner. While "Cancel and refund" is being sent, while the reasons load,
  or when an earlier Finish has no answer, the button stays in its place, grey. A refusal keeps the
  sheet open, with the red line above "Cancel and refund"; when someone else changed the table or
  the box did not answer, the sheet closes, the table is read again and the order shows the message.
  A changed answer, reason or note is asked about before the sheet closes. The button is not on the
  Reason, note or approval steps (the button and the Served bar: the watcher, 27 Dec 2026 04:54 and
  05:16; the line for a dish on hold: lane P's read 1, cleared by the watcher 05:26; its place: lane
  P's drawing; the spinner: lane P's read 1; A2492, #7455; not owner decisions). One Reason row
  covers every dish. It shows the reason's name and an arrow, starts on the venue's Not served
  reason where it has one, and carries the required star; with none chosen it says "Choose a reason"
  in regular weight. It opens "Why?" inside the sheet, with the current reason ticked (the star and
  the tick: the watcher, 22 Dec 2026 21:09; not an owner decision). A reason that needs a note opens
  "Add a few words", with the refund button still under it (`c11`, without its counter link) and 16
  px between the note box and the line above the button; Back returns to the dishes. Nothing in the
  sheet sends the food to the counter (owner, 24 Dec 2026, "Then we can remove it entirely from the
  cancel order workflow"; frame 4 of `mockups/2026-12-24-a2379-finish-table-counter/`): Move this
  bill does (Table and bill menus entry). The approval is a step in the same sheet and names the
  table, the action and the amount: "Finish Table 7 · Cancel and refund €15.50". While the box
  checks the PIN the step stays open and sends once, and a refusal keeps every choice (the watcher,
  22 Dec 2026 18:09; not an owner decision). A press on the button that begins within half a second
  of its appearing does nothing (the watcher, 22 Dec 2026 18:18; not an owner decision). "Cancel and
  refund €5.50" corrects the receipt in one press (owner, 8 Dec 2026, one-refund-window spec, O17),
  then the refund window (`4-refund`, Refunds entry) opens over the floor. When several bills are
  overpaid, a window titled Refund first lists them by name ("4 · Bill 1"), one button each, with
  Back at the left (as built in #6496, no frame; not an owner decision). Where a bill would come to
  less than the payments on it with their own receipts or invoices and what was already refunded,
  the same press takes the dishes off, but the table stays open and the refund window opens over its
  order. Once nothing is overpaid, the receipts are corrected and the table closes by itself. The
  Finish sheet (`1-finish`, Overpaid bills) shows instead, with each bill's amount and its Refund,
  when several bills are overpaid, when the amount changed after the press, when the window was
  closed, and after a refund of only a part. On such a bill the window does not ask how the receipt
  goes. If no printer can print it, Customer document opens after the refund and can send only the
  bill's own corrected receipt; the corrected receipt or invoice of such a payment is listed under
  Alerts (that it is listed only there: owner, 25 Dec 2026, 10:37; the rest: the watcher, 24 Dec
  2026, 12:02, 19:32 and 23:19, not an owner decision; A2353, #7142). When the corrected receipt was
  neither printed nor emailed, and the device has no receipt printer or may not print, that refund
  window also asks how it goes, for any amount, with the choice and words in the Refunds entry. If a
  card refund fails, the window stays open however the receipt went, with any choice and address
  kept; the red line says "The card refund of €9.50 did not go through, so nothing was refunded."
  («La devolución de 9,50 € con tarjeta no se completó, así que no se ha devuelto nada.»), and
  Refund stays pressable. (Lane N's build and lane P's reads, not owner decisions; A2011, #7012.)
  When SumUp already shows that payment refunded, the line says "SumUp shows €9.50 already
  refunded." instead, and Cash then leaves that card's share out unless no other share is left. A
  refund tried from the bill's own window on an ordinary bill says the same, also when it was first
  shown as waiting. In Bills, the windows that refund a kept tip or an overpaid amount say it
  as the large line, in place of "Nothing was refunded", for a card or a cash refund. When part of
  the cash already went back, the large line gives that amount and SumUp's sentence is the red line
  (A2404). (Not owner decisions; A1342, #7187.)
- **Close without paying (the ⋮ menu's last row):**
  `mockups/2026-12-09-close-without-paying/` `b1`–`b4`, in place of Record unpaid departure and Nothing
  was served. The bill decides the ending: with a dish served, "Record €24.50 unpaid"; with none,
  "Cancel Bill 1". Approved 9 Dec. Patterns, "PIN and approval steps", wins over `b3` for Cancel and
  the dots. Set aside: `mockups/2026-12-08-cancel-bill/`. Built in #5992
  (`apps/till/src/widgets/close-without-paying-screen.ts`). A printed cancelled bill's ⋮ offers
  neither Reopen bill nor Close without paying (the watcher, 16 Dec 2026 06:57 and 07:08, A1986,
  #6294). At a table, a reopened bill's ⋮ does not offer Close without paying, because the box
  refuses it once a dish has been sent (lane P's read of A2531, 28 Dec 2026, not an owner
  decision).
  A sent Counter order's ⋮ offers it as its last row too, a plain row with no line under its words,
  and the bill decides the ending the same way. It is greyed while a card payment is unconfirmed, and
  not shown while the order has changes not yet sent (owner approved the pictures, 20 Dec 2026 23:39,
  A1988-2, #6618).
  - **Top line:** one muted line names the receipt ("Receipt S/412 · printed at 21:06"; from another
    day, "Receipt S/412 · printed: Yesterday 21:06"), else the payments ("Paid €20.00 by card"),
    else nothing.
  - **Groups:** the list is read-only: Served, with a green check, "stays on the bill"; then Sent and
    Held, "comes off". Each has the shared course heading with its total at the right, and a group
    with no dishes is not drawn.
  - **A dish coming off:** its quantity and name are muted and its price is struck through, with no
    price in its place. A dish whose charge stays on the bill keeps its price unstruck.
  - **Totals:** under a 2 px line, Served and Paid (with a minus) in muted text, then Unpaid, bold
    and extra large; with nothing paid, Unpaid alone. On a cancel that gives money back: Paid, Tip
    when a card tip goes back, then Refund, bold and extra large, which includes the tip.
  - **Foot:** one main button, teal for "Record €24.50 unpaid", red for "Cancel Bill 1" and "Cancel
    and refund €20.00". Back joins it at the left only when a message shows above them. "A corrected
    receipt prints." shows there, muted and centred, when one will.
  - **After "Someone else changed this bill.":** each dish that is new or has moved, and the bottom
    total if it changed, are tinted `surface-lifted` until the main button is next pressed.
  - **After the press, when its receipt went nowhere:** when no print of the receipt it filed, a
    bill's first or a corrected one, could be queued and it is not going by email, the till says so.
    The reason is "No receipt printer is available to this device." or "No receipt printer is
    assigned to this device." On the floor and the Counter's list it is the floating red box, "Receipt
    could not print." and then the reason; for any other cause, a switched-off printer included, that
    first sentence alone. On an order that stays open it is the red line in the foot: the reason
    alone, or "Receipt could not print" for any other cause. The line shows behind the refund window
    and stays when that closes, until the next press on the order. A Counter order with no Pay or Send
    keeps the foot for it: the divider, 10 px, the line 12 px in from each side, then the foot's usual
    space below (22 px on a phone, 12 px in the wide order column). When the refund that opened with
    the cancellation settles that Counter order, the floating red box shows on the screen the till
    returns to. Nothing shows once the till has left that table or order, or for a full invoice
    (Alerts lists one that was not sent). A receipt the till asks for because a payment, a refund,
    Keep as tip or an edit closed the bill follows the Refusal line entry instead, also after the
    till has left (A2384, #7168). No frame (plan cleared by the watcher, 22 Dec 2026 03:58, changes
    ordered 10:56; A2011, #6786; not an owner decision).
- **A receipt or invoice to correct (till):** `mockups/2026-12-24-a2369-close-button/` `4a` (the
  map), `4b` (the jobs list), `4c` (the Bills picker) and `4d` (the Key; its "Sat down" is now Order
  waiting). Approved 24 Dec 2026 15:59, "Yes, as drawn (Recommended)" (A2369).
- **Table and bill menus, the bill switcher, Move dishes:**
  `mockups/2026-12-09-order-screen-quieter/` `b2` frames 4–6 (⋮ the bill's menu, its first row
  opening the table's menu, the title's arrow picking a bill); on a tablet or till, `b6` frame 14
  (sheets open inside the order column). Frame 5 is also the floor plan's table menu, whose copy may
  keep the unsent-order line, wrapped. That line, and the one under another bill in the bill
  switcher, counts saved dishes as Send does: whole units by quantity, a weighed or fractional dish
  once (A1984, #6623; lane P's read, not an owner decision). The ticked bill in the switcher shows
  no unsent line and no Unsent mark, whoever saved the dishes, because its order is the one on
  screen; it keeps its tick, name, any late-course alert, and what Pay names or "Card payment in
  progress" (Patterns, Totals; A2311, #6951; the watcher, 23 Dec 2026 14:24) (A1984, #6646; cleared
  by the watcher 21 Dec 2026 02:03, inside spec §0 and `b2` frame 6; not an owner decision). In both
  menus the Kitchen note row shows the note on one line, cut with "…", and one clear gap, with no
  line, sits above Finish table (approved 12 Dec). In both menus every row's icon is 22 px at the
  default text size and grows with it, and the table's row and Guests carry the two-person icon
  (`menu-guests`). The same action has the same icon in both: naming the tag, Move to another table
  and Move dishes the → arrow, Join tables and Merge bills the two linked boxes, Bill requested the
  outlined receipt, Finish table the circled tick (`b2` frames 4–5). Allergies keeps the till's
  allergies icon and Kitchen note its pencil, not frame 5's (watcher, 20 Dec 2026 23:49, A2186; not
  an owner decision). The first row of the bill's menu has its › at the far right, like every other
  row. The floor plan's copy opens with the table and, on a line of its own, when it was seated
  ("seated 15:17"); a free table shows its state, seats and shape there. An occupied table's heading
  lines up with the row icons. Under it come any unsent-order line and the warning strip, then
  **Open the order** and the rows. Outside the strip it has no lines for dishes to serve or ready, a
  course due to fire, a booking or a delivery, and no signal chips (watcher, 20 Dec 2026 23:49,
  building to frame 5; #6634). **Move this bill** also shows on a paid bill, in its usual place,
  while a dish a kitchen station makes is neither served nor cancelled. Its only destination is then
  The counter, with no "Closed" hint. The row is not shown on a reopened bill, nor on an overpaid
  paid bill until the extra is refunded or kept as a tip (overpaid: the watcher, 24 Dec 2026 20:41;
  not an owner decision). When the paid bill was the table's last, the table finishes and the till
  goes back to the tables; with another bill left, the till stays at the table on that bill (frames
  1, 2 and 5 of `mockups/2026-12-24-a2379-finish-table-counter/`; owner, 24 Dec 2026 18:35, "Yes,
  table finishes itself", which wins over that folder's notes; A2379, #7136). Move dishes:
  `till/h` 3. Opened from one portion of a saved line, it lists that portion alone, its count fixed at one
  and its price in place of "n on the bill", with no "How many of each" heading; a served portion
  reads "Sent", as a whole served dish does. Back returns to the portion's sheet. When the move
  would leave the bill with less than its payments, Move is greyed and the line under the dish says
  "This bill must keep €7.00 for payments received or reserved." (watcher, 15 Dec 2026 04:52 and
  05:32, A1984, #6111; no frame). On a reopened bill that has already had money given back, that
  money counts towards the limit and the line says so: with €11.70 paid and €8.00 given back, "This
  bill must keep €19.70 for payments received, reserved or refunded." Split the table says the same
  under a dish (these words: lane P's read, not an owner decision), and its "€11.70 paid" leaves out
  what was given back (owner, 25 Dec 2026, 10:38, "Yes, land it (Recommended)", A2387, #7179). On a
  reopened bill the box also refuses a move, a cancelled dish
  or extra, or a discount that would leave the bill below a booking's payment after Keep the
  difference. The red line then gives Finish table's sentence, "The booking's payment (€10.00) is
  more
  than this bill would come to (€3.90).": after a move, above Pay and Send; in the Cancel and
  Discount sheets, above the button, or under the last row where the choices are rows. For any other
  payment with its own receipt or invoice, a guest's or a booking's, a cancelled dish or a discount
  goes through and the extra is refunded. Only a move or a split that leaves dishes worth less than
  it is refused: "Part of this bill was paid with its own receipt or invoice (€10.00), so it cannot
  come to less than that." (Move and split: the watcher, 25 Dec 2026, 14:18; the places: lane P's
  reads; not owner decisions; A2353, #7142; A2395, #7242; no frame.) Opened from a new dish, it
  lists that dish alone,
  with its extras, then its options, and no "Sent". A row of several opens with all of them chosen
  and "n on the bill"; one dish, or a weighed one, has its count fixed at one and its price instead.
  It offers the table's other open bills, New bill and **Another table…** («Otra mesa…»). Another
  table opens the shared table list; a table chosen there, free or occupied, takes the chip's place
  under its name, and the button reads "Move 2 dishes to a new bill at 7". The dishes go to a new
  bill at that table, still under New order, and the screen stays on the original bill. An existing
  bill at the other table cannot be chosen. A closed area at the other table asks the same question
  as a move of sent dishes ("Terrace closed at 22:00 / Do it anyway?"), and a refusal shows the same
  line above the order's bottom bar ("7 needs moving.") with the dishes left where they were
  (watcher, 16 Dec 2026 12:44, A1984, #6280; frame `till/h` 3; the question and refusal have no
  frame). If the dish changes or goes while it is open, it says "No dishes to move". The dishes stay
  under New order on the bill they move to (watcher, 16 Dec 2026 04:50, A1984, #6189). A table's
  long-press sheet on the floor: `till/v` (sheets only). Spec:
  `2026-12-09-phone-order-screen-quieter-design.md` §3, §10; till redesign §6. Approved 9 Dec
  (`b2`); 26 Nov (`h`, `v`). Set aside: `till/` `i`, `j`. Under the bill's ⋮, after Discount the
  bill and only when staff can discount a saved set menu, **Discount a set menu…** («Descuento en un
  menú…») with the discount icon opens a sheet with the table menu's Back heading (no "…") and one
  row per saved set menu: its name and price, with its saved dishes on a grey line below in the
  Items review's order, joined by " · ". Nothing is highlighted until a row is tapped. Two menus
  with the same name read "Menu of the day 1" and "Menu of the day 2", and the order's Discounts
  foot names the discounted menu the same way. Choosing a row opens the Discount sheet (watcher, 14
  Dec 2026 02:07 and 04:08, A1984, #5990; no frame).
  **Show QR code** («Mostrar QR») in a table bill's ⋮: lane P's A2457 part 2 frames 1–3. Approved by
  the owner 26 Dec 2026 22:58, "Yes, as drawn (Recommended)"; built in #7458. No restaurant can use
  it yet. The row stands after Print bill, Invoice and Receipt and before New bill, with ›. It shows
  for a table bill that is open or printed and has a dish, sent or not, or a payment on it, and for
  a paid bill that staff reopened (the reopened bill: lane N's fix, not an owner decision). It does
  not show for a bill that is still paid, cancelled or closed without paying, nor for a Counter
  order, nor where table ordering is Off (owner, 26 Dec 2026 22:59, "show qr code shouldn't be
  available if order-from-table is disabled"), nor while the restaurant has no online address. It
  opens a `wt-step-sheet` with the same title, the table and the bill in bold, and the code as in
  "Sharing the bill": on a white rounded square of 272 px, white in dark too, with a white border
  four of its squares wide, smaller only where the window is too narrow or too low. It has no
  button. While the box makes the link, a still grey square stands in the code's place, and the slow
  notice lies on it, 12 px in from its top and sides, its lines starting at the left. A failure
  takes the square away: the red line "Request unsuccessful, please try again." stands 16 px under
  the foot's divider and 12 px above **Try again**, and the window becomes shorter. (Frame 3 draws
  28 and 24 px; the red line's rule wins.) It closes by its bar, a tap outside or Escape, and by
  itself when the bill is paid, cancelled, merged away or closed, or the table is finished. Not
  shown to the owner, and not owner decisions: the failure, the grey square, the slow notice and the
  sideways size.
- **Payment (guest's bill, Pay, ways to pay, cash, reader, Paid):** `till/` `o`, `q` 1, 2, 4, `r`,
  `k` 2–4, `ah`, `ba`, `bb`, `bc`, `bd`; sideways Cash `mockups/2026-12-04-o7c-tip-row/png/D-st-844-*`.
  Spec: till redesign §7.1–7.11. Approved 26 Nov; on 4 Dec `ah` 3's tip caption went and the Cash
  keypad became full size, compact sideways. Later
  words win: Pay's first view is the guest's bill whether or not tips are on, and tips start on
  for a new venue (owner, 9 Dec, A1984 spec §6). On the guest's bill each amount follows its dish,
  `Estrella beer × 2`, with no amount column, where `o` 1 and `ah` 1 draw the amount first (owner,
  25 Dec 2026 09:43, A2364, #7161; see Formats, "Quantities and weights"). A guest paying for their
  dishes on Items sees the
  share screen (`ba` 2) on the dishes' price, the line under "Your share" naming the table by its
  long name as saved, with no word for table in any guest language, and the bill's total with no
  guest's place: "Patio · bill €73.20"; the whole bill's line names it the same way (A2109, #6486). Pay the rest after that always shows the
  whole-bill guest screen (`ah` 1) on what is left, nothing chosen, agreed tip or not (owner, 12 Dec).
  The guest's words win over every drawing and the spec (owner, 13 Dec, A2035, #5939): the last tip
  choice is "Other amount" («Otro importe»), declining is "No tip" («Sin propina»), and where no tip
  is offered the guest's one button is "Done" («Listo»); no button says "hand back to your waiter"
  in any language. Suggested tips: `mockups/2026-12-13-tip-rates/` G1–G5 (owner, 13 Dec, A2045,
  #5997; spec `2026-12-13-a2045-tip-rates-design.md`). A tap on a suggested tip finishes: neither
  the tip page nor the guest's share has Done. The tip page (G2, sideways G4) uses the share's
  layout: the venue, "Your bill", the table and the total in large type, the tiles under "Leave a
  tip?", and a small teal Back at the foot. The share's (`ba` 2) foot holds "No tip" alone, except
  after **Change** (below); Skip shows only on the bill and on a share or dishes the guest is asked
  about.
  **One tip on a bill split equally:** `~/waitron-campaign-p/designs/a2277-tip/pictures/` (numbers
  13 to 21). When the table has chosen a tip on the whole bill, Split equally asks no guest again.
  In the list of guests, the row of the guest who is paying shows "Tip" («Propina») under their
  name and the tip under their share, on the same right edge and in regular weight, with
  **Change** («Cambiar») under it, 44 px to tap; the big amount is the two together. When the
  table chose no tip or skipped it, when the waiter typed or removed the tip on the whole bill, or
  when there is nothing left of it, each guest is asked on their share first, with nothing chosen
  beforehand, and their tip then shows in the same way. A tip the table chose on a phone counts
  too while guests are splitting there (below). After "No tip" or Skip nothing stands there: **‹
  Split equally**, then **Start**, asks again, or brings back the table's tip. Change opens the
  guest's share on the tip they have, with **No tip** and a small teal Back at the foot and no
  Skip; held sideways, Back stands at the left of No tip. Back leaves the tip as it was. The page
  brings the paying guest into view when the turn changes. If the table chose a percentage, every
  guest gets that percentage of their own share; if it typed an amount, no guest's tip starts
  above their equal part of it: with €10.00 for four, if one gives no tip or pays cash, the
  others' rows still say €2.50; if one gives more, the others' go down, and can come back up to
  €2.50. Another number of guests divides the amount again by everybody, those who have paid a
  share since it was agreed included. If the table typed an amount on the till and somebody has
  since paid by phone, each guest is asked, unless guests are splitting on their phones with a
  tip. When a guest's share changes, the table's tip is worked out again without asking; a guest
  who chose their own tip is asked again; one who left none is not. Cash takes no tip, and going
  back from it brings the row back. On a till with no card reader that records what another card
  machine took, no guest is asked, there is no row, and the tip is typed on Pay with **Enter
  tip**, as before (the watcher, 28 Dec 2026 03:53; not an owner decision). The drawing: owner, 28
  Dec 2026 02:19, "Yes, as drawn (Recommended)" (A2277, #7652).

  **While guests split the bill on their phones**, Split equally on the till opens on their split.
  It asks "How many guests are still to pay?" («¿Cuántos comensales quedan por pagar?»), also
  above guests this till has already taken, and starts at the number the phones show. At 1, −
  cannot be pressed. Guests who paid by phone are not in the till's list, and its Guest numbers do
  not count them; their payments stand under Payments on this bill. The tip chosen on the phones
  shows in the paying guest's row without asking, whatever was chosen, typed or removed on the
  till's whole bill. With no tip chosen on the phones, the till's own rule above holds. Another
  number is sent when **Start** is pressed, and the phones then show it too. While it is sent,
  Start keeps its colour with its spinner, − and + are greyed, and Back works. If it fails, the
  red line stands above Start and the number stays. When a phone pays, or guests change the number
  or the tip on a phone, just before **Charge**, nothing is charged: "The bill changed while you
  were paying." stands above the buttons, with the split worked out again. Once the bill is
  printed or reopened, the phones' split is over and the till splits as before.

  Who decided: a share taken on the till counts as one person paid, owner, 27 Dec 2026 18:17
  (#7547). That the till opens the phones' split was in the spec the owner was told of on 22 Dec 2026. The phones' tip winning, and a number changed on the till changing the phones: the plan,
  cleared by the watcher, 28 Dec 2026 14:15. The question above guests already taken, − at 1, the
  spinner and the red line's place: lane P's reads, 28 Dec 2026. None of these but the first is an
  owner decision (A2277, #7702).

  Each tile shows its percentage over its amount. The venue's
  one to three rates come smallest first, then "Other amount" in a full-width row, which shows a
  typed tip beside its words; Other amount's keypad keeps Done, with Back centred under it. Other
  amount is offered on any positive total that can take a tip, alone when every rate rounds to
  €0.00 (watcher, 14 Dec 03:38). On Items, and on a share opened with **Change**, a table's
  agreed rate shows highlighted and is announced as "pressed", with no label, even when the venue's
  list no longer has it (watcher, 14 Dec 02:18 and 02:46). Held sideways (#5719, owner, 13 Dec): the venue's name, "Your share", the table's line and
  the share on the left half; "Leave a tip?" over the rates across, with "Other amount" in a
  full-width row under them, on the right half; four tiles sit in two rows of two. On an upright
  phone, where the tips do not fit above the foot without scrolling, in this order: the tiles go
  from 64 to 56 px; the venue's name goes, the tiles shrink to as little as 44 px and each amount
  sits beside its percentage; the table's name is cut to one line ending in "…", over the guest number and the bill,
  which always show in full; and where the guest number and the bill need both lines, the table's
  name is not shown (screen readers still hear it). On an upright phone, when Pay's choices don't fit
  above the buttons, Pay keeps `ah` 2's order and sizes (56 px ways, 52 px Charge and Cash) and
  tightens only its spaces: 8 px above the amount and 4 px under it, 8 px above and below the ways
  (4 px above them when the tip line shows), 4 px between the ways, and 8 px under the foot's last
  line. At 390 px wide, with the tip line on one line, the tightened Pay fits from 632 px tall
  (measured in Chromium, 13 Dec 2026, English and Spanish, with and without a tip); below that, or
  with a refusal line in the foot, the body scrolls under the foot, which stays in place (owner
  approved the preview 13 Dec 2026 18:18, A2041, #5969). The switch for the guest's own receipt in `bc` 1
  is the pick-one bar "Part payment | Separate receipt" (owner, 5 Dec), or "Separate invoice"
  (Patterns, "Choosing one"): `~/waitron-campaign-e/receipts/a1949/own-receipt-choice/look/r6/`
  `keypad-390-*`, `pay-390-*` and `confirmation-*` (#5781), except that Pay and its confirmation
  start on Part payment and drop the caption "Receipt for this amount" and its star, as the keypad
  already does (owner, 13 Dec, A2031, #5960). On the Counter, **An amount** opens the same keypad
  screen as a table's (`keypad-390-*` above) from three places: Pay on the Counter order (docked
  beside the order); the amount still owed after a card reader takes less than it was asked for,
  with the reader's ask and take in one line above the question and the rest filled in; and a
  printed, partly paid table bill reopened from Bills (full screen). Only the subtitle's bill
  name differs ("Counter · €35.00 to pay", "Ana · €70.00 to pay"). After a part payment from any of
  them, the Counter shows the part-paid Paid screen, as a table does, whose Back reads **Counter** as
  in the Counter Paid frame (**Bills** when Pay was opened from Bills), while Pay's own
  Back keeps the zone ("Counter · {zone}"): **Pay the rest · {amount}**, **Another amount** and
  **Back to** the same place. An unpaid parked Counter bill reopened from Bills keeps its older
  Pay form, but **An amount** there opens the same keypad, full screen, with Back reading **Pay**;
  confirming the amount returns to that form with it chosen (owner approved the pictures, 20 Dec 2026
  23:39, A1988-2, #6618).
  When the whole bill is paid on a device with no receipt printer, "Print receipt | Email receipt"
  («Imprimir ticket | Enviar por correo») sits 16 px under the ways to pay, as wide as they are,
  starting on Print. Choosing Email shows "Email for the receipt" («Correo para el ticket») under
  it, with "Full invoice instead" below. Held sideways, all of it sits in the left half, under the
  amount. The button at the top right shows a crossed-out printer from the start (drawings
  `~/waitron-campaign-l/receipts/a2011/drawings/` `d1-pay-*`; owner, 22 Dec 2026 08:52, "Yes, build
  them (Recommended)"; the built pages, owner, 23 Dec 2026 11:31, "Land it when green
  (Recommended)"; A2289, #6880). Print still takes the money: Paid then says "No receipt printer
  assigned" and offers email (owner, 22 Dec 2026, "Take the money (Recommended)", in place of the
  drawings' red line). With Email chosen, on the first press an empty address turns red,
  and a wrong one also gets its red sentence. All four ways to pay go pale until it is valid. After any refused payment on the
  same bill, the choice and the address stay; Back out of Pay, sign-out and another bill clear them
  (the watcher, 23 Dec 2026 00:42; not an owner decision). Where the device can neither print nor
  email a receipt, one quiet line says "The receipt cannot be printed or emailed." and the payment
  goes through (owner, 22 Dec 2026 17:38, "No, take the money"; the line's look is not an owner
  decision). Full invoice instead is left out only when there is no office printer either (not an
  owner decision). A device that may not print shows the address alone, with no star and no
  crossed-out printer; an empty address pays, and a wrong one is refused (not an owner decision).
  After payment, Paid says "Receipt sent by email." or, in red, "Receipt not sent". A device that
  may print and has a receipt printer assigned, even switched off, shows none of the receipt choice.
  When the whole bill has a full invoice and the box can email, at a table or at the Counter, the
  customer's box shows "Full invoice · Acme SL" with Change and nothing about how it goes. "Print
  invoice | Email invoice" («Imprimir factura | Enviar factura»), in the same words as Record a
  payment, sits 8 px under it, with a printer assigned or not, then "Receipt instead" where the bill
  may have a receipt. It starts on the way saved on the bill. Email shows "Email for the invoice" («Correo para la factura»),
  required, 8 px under the bar and filled with the saved address (drawings
  `~/waitron-campaign-l/receipts/a2011/drawings/` `d1-pay-full-invoice-*`; owner, 22 Dec 2026 08:52,
  "Yes, build them (Recommended)"; the built pages, owner, 23 Dec 2026 11:32, "Land it when green
  (Recommended)"; A2289, #6890). A changed choice is saved before any payment; a refused save takes
  no money and keeps the address (not an owner decision). Another customer or "Receipt instead"
  clears a typed address (not an owner decision). With no printer assigned, the crossed-out printer
  shows from the start and Pay says nothing more: the press takes the money and Paid says so (owner,
  22 Dec 2026 20:14, "Take the money (Recommended)"). A device that may not print and has no invoice
  printer shows the address alone, with no star, and an empty one pays (not an owner decision). On a
  phone held sideways, the whole address comes into view when Pay opens on Email and when Email is
  chosen, with the amount still readable; there the two buttons fill the bar but take widths that
  follow their labels, so each label stays on one line in every language, and elsewhere they are
  equal halves (not an owner decision). When the box cannot email, the box under the customer's name
  says how the invoice goes, and the choice stays on the customer's page.
  Where Pay shows the receipt choice, a separate receipt on Split, An amount and the confirmation
  window shows "Print receipt | Email receipt" 24 px under "Part payment | Separate receipt", then
  "Full invoice instead". Chosen dishes show it under the dishes. An ordinary part payment asks
  nothing; the payment that finishes the bill uses the bill's own choice. The confirmation's title
  names the table, "Pay · Table 4" (drawings `~/waitron-campaign-l/receipts/a2011/drawings/`
  `d1-split-guest-*`, `d1-amount-*`, `d1-items-no-printer-*` and `d1-confirmation-*`; owner, 22 Dec
  2026 08:52, "Yes, build them (Recommended)"; the built pages, owner, 23 Dec 2026 16:33, "Land it
  when green (Recommended)"; A2289, #6959). The drawings' red line is not built: the press takes the
  money (owner, 22 Dec 2026 20:14, "Take the money (Recommended)").
  Held sideways, Split's choices sit in the left half under the amount, 8 px apart, beside the
  guests. The cash confirmation puts its three totals on one row, so the change shows before
  scrolling to the choices. An address belongs to one payment and is empty for the next guest. Paid
  says whether the email went, in red when it did not; the payment is kept either way (not owner
  decisions).
  A sent Counter order opened from Bills offers the same full invoice choice in Pay to a
  person who can take orders and payments (one Pay for tables and Bills: owner, 21 Dec 2026
  23:31, A2229; the built pages, owner, 23 Dec 2026 17:09, "Land it when green (Recommended)";
  A2298, #6970). While its invoice is read, the window's Pay button shows its spinner for up to
  three seconds and Bills still works. If the read fails or takes longer, Pay opens
  anyway and shows a saved customer's name without Change or "Receipt instead" (the wait and this
  read-only line are not owner decisions).
  After a card reader times out on a table bill, the wide till opens Pay directly; the phone first
  offers Take the next. An amount opens the shared keypad screen and keeps a typed amount when the
  earlier card's result arrives: Received shows "Payment taken." above the question; Declined or
  Failed shows the earlier card's sentence as the red line above the question, where the warning was,
  so the keys do not move (on the Counter too; the watcher, 16 Dec 2026 12:45, A2081); Pay itself
  keeps it above the buttons; a result before any typing opens Paid, or Pay with the full
  balance. While a card waits, its row reads "Card · {total}" and, in amber, "Waiting for the card provider" («Esperando al proveedor de pagos»). Outside a bill's payments list (Patterns), once staff are offered the choice or have counted it as paid, it reads "Payment {n}: Card · No answer" («Sin respuesta») or "Payment {n}: Card · Pending: no answer yet", with "Amount {total}" («Importe {total}») under it. When the unanswered card belongs to a separate bill of selected dishes, its row reads "Payment 1: Card · No answer yet" («Sin respuesta aún») and its amount line names the bill first, as the till names a bill elsewhere: "Bill {n} · Amount {total}" («Cuenta {n} · Importe {total}»). The line breaks only after the dot, and Check again moves under the words where they would not otherwise fit. This applies on Pay and on the handheld's result. The Paid screen lists only its own bill's payments, so it names none, and an unnumbered Counter order's card keeps just its amount. On Pay, the sentence under the greyed Defer payment names that bill too: "A payment on Bill {n} could not be confirmed and may have gone through." («No se ha podido confirmar un pago de Cuenta {n} y puede que se haya cobrado.») (owner, 17 Dec 2026 22:37, "Land, then name the bill", on #6333; no frame; A2100, #6403). A card the reader has not answered is said once, on its own row, the status in amber, with **Check again** at the row's right, the words wrapping beside it, and under the words where the button cannot fit and always in a bill's payments list (Patterns); when the waiter is offered the choice below (Payment entry, **Count as paid**), its two buttons always sit under the words. No box or grey line repeats it. After a lost reply at the Counter, each row carries its own red line. The same row, 12 px in from each side, shows, where the bill's payments are not listed, on Pay, a guest's Split equally screen, the split result, the Paid screen after a part payment, the Counter's older form, the Counter's own foot and Pay for a separate bill of selected dishes. In Split equally the guest's line reads "No answer yet" in amber, and the split result shows no green tick while the card waits. Check again only asks the box and never charges the card (frames `2026-12-16-card-no-answer/6`, `7`, `8`; A2092, #6333).
  Charge then asks "A card payment is in progress on this bill. Take another?" inside Pay, at every
  width, with Pay's own header (Back named for the table, or "Back" from Bills; Pay's reader button at the right), in a
  box 12 px in from each side above Cash, its Back and Take another 52 px like Cash (no frame,
  built from Pay's pieces; the watcher, 14 Dec 2026 13:48 and 14:10, A2051, #6044).
  (Owner, 9 Dec: "there should be no distinction between a counter and a table bill", cohesive Pay
  review point 7; the watcher cleared the three entries and Paid, 14 Dec 03:32 and 04:13; A2031,
  #6000.)
  Pay's Hardware sheet opens by itself only when this device has no ready card reader and either has
  readers to choose from or has a reason to show for the reader it lost. Printers alone never open
  it; the button at Pay's top right does. On a wide till, a bill's Pay does not open it by itself. A
  choice closed without picking stays closed after Cash or Other card machine. On a phone, and at
  every width when paying a bill already presented, Charge with no ready reader is Unavailable
  (Buttons): a tap sends nothing and the red line says "This device shows no card reader ready. No
  card was charged." On a wide till's bill Pay, Charge keeps its full colour and a tap opens the
  sheet with that sentence under Card reader. Where an earlier card on the bill has no answer, the
  second sentence is "The first payment may have gone through.": in a phone's bill Pay whichever
  device sent that card, and in a wide till's bill Pay or on a bill already presented when this
  device sent it. (Opening with no reader: owner, 19 Oct 2026, A796. Printers alone, and the reason
  on Charge: A2308, #6938; not an owner decision.)

- **Demo card reader (demo and preparation boxes):** `mockups/2026-12-11-demo-card-reader/`, shown
  where the real reader's screen would be, with Approve, Decline and No answer. Approved 11 Dec: the real
  reader's Cancel payment link in place of the drawing's Back.
- **Paid (after a card or cash payment, Split equally, Items Paid, the Counter's Paid, full screen
  and docked):** the screen as #5508 built it on `main` (`apps/till/src/widgets/paid-screen.ts`),
  drawn to `mockups/2026-12-08-paid-foot/` frame C (`C-*`); its pictures are
  `~/waitron-campaign-o/receipts/o15a/r11d/` and `r11e/`. Spec: till redesign §7.11, §14.5.
  Approved 8 Dec. Where the build and frame
  C differ, the build wins: the slip link's tap is 44 px tall sideways, not C's 36 px. Two scrolls
  are accepted: in the Counter's docked pane, on a window under 752 px tall, when a dish is still
  owed or change shows; and at 1024×768, when two dishes on the paid card take three lines each,
  the first owed dish sits partly under the foot until scrolled (the watcher, 9 Dec). Set aside: the slip link in the foot in `till/` `k` 4 and
  `bc` 2, and the paid-foot drawings' `A-*` frames and `today/`.
  - **Still on Bill after Pay for items:** at a table and at the Counter, the rows add up to the
    amount left. Each dish or set menu has its own discount under it. After the dishes come the
    booking payment and other payments, each at the amount still applied after any refund; a payment
    returned in full is not listed. On a reopened bill, money already given back is one Discount row
    after the payments, as in View payments. Whole-bill discounts come last, under Discounts.
    Payments and money given back are grey and in regular weight, and every deduction has the minus
    sign. A card still waiting reads "Card" with "No answer yet" («Sin respuesta aún») in amber
    under it. A card staff chose to replace is not listed; the Paid screen after a part payment
    leaves it out of its sum too, but keeps its row with Check again. Amounts end on one line, and
    there is no ×. When the rows do not add up to the amount left, the list is not shown: "The
    balance for D2 could not be loaded." (at the Counter, "The balance for No. 7 could not be
    loaded.") stands with Try again, and the only other button in the foot is Back to the table or
    order. (The watcher, 27 Dec 2026 08:24, 09:24, 09:36 and 09:58; the look and the
    replaced card's row, lane P's reads 1 and 2; A2500, #7492. Not owner decisions.)
  - **The main button at a table:** after Pay for items, with dishes left on the bill, it is Next
    guest. Otherwise it is **Pay** with the next bill's name while another bill still has an amount
    to pay. When no bill at the table is left to pay, it is **New sale** («Nueva venta») on a till
    that starts on Menu, and opens a blank order with the menu up. On any other till, or while a bill
    with nothing to pay is still open or one is overpaid, it is **Back to** the table. A closed
    bill whose extra is all held by an advance, or was set aside by the day close, does not count
    as overpaid here, as in Finish table (A2397, #7392). The arrow at
    the top always goes to the table. Until the bills have been read there is no main button, only
    an outlined **Back to** the table. New sale and the arrow: the watcher, 26 Dec 2026 09:22, from
    the owner's A2084 spec §5.8; not an owner decision (A2445, #7450).
- **Full invoice printer list on Pay:** `~/waitron-campaign-o/receipts/o6-mockup/`
  `1-phone-all-printers`, `2-phone-receipt-only`, `3-till-1024`. Spec: till redesign §7.4. Approved 30 Nov.
- **Print or email on Pay:** `~/waitron-campaign-l/receipts/a2011/drawings/` `d1-pay-full-invoice-*`
  (whole bill), `d1-split-guest-*`, `d1-amount-*`, `d1-items-no-printer-*` and `d1-confirmation-*`.
  Approved 22 Dec, except their red line. The printer list above stays inside Reader and printer.
- **Defer payment (its window):** `~/waitron-campaign-l/receipts/a2011/drawings/` `defer-confirm-*`.
  Approved 22 Dec, except their red line; the built window, owner, 23 Dec 2026 16:33, "Land it when
  green (Recommended)" (#6959). The summary shows Bill and Total. It asks Print or Email where Pay
  would. A full invoice is Pay's own line above the bar, without Change. The button is "Issue
  receipt and close" («Emitir ticket y cerrar») or "Issue invoice and close" («Emitir factura y
  cerrar»). The reader-and-printer button ends the title row and shows a missing printer; nothing is
  red before a press. Not owner decisions: held sideways, Bill and Total share one row, and the
  whole address and its red sentence come into view; the main button waits up to five seconds for
  the box to say how the document can go; a wrong address greys it until valid; a device that can
  neither print nor email a receipt shows Pay's quiet line and still closes the bill.
- **Discounts on the bill:** `mockups/2026-11-29-discounts-on-the-till/` `dt-a` to `dt-e`. Spec:
  `2026-11-27-discounts-as-bill-lines-design.md`. Approved 29 Nov. Two things they draw on a
  discount's line are replaced: its label ("10%", "Discount €10.00", "50% · Menú del día") and its
  Remove button. The line reads **Discount** («Descuento»), then what came off (left empty for a percentage or a cut-down
  amount while the box's sum is awaited, see Buttons), then an ×, never the
  percentage or the amount it was given as: at a table and at the Counter, under a dish, an extra or
  a set menu, and at the foot of the order. The × is the one a dish's row has (`removeX`,
  `apps/till/src/widgets/remove-x.ts`), 44 by 44 px to touch, in the same column, and takes that
  discount off at once. The amount ends where the dishes' prices end. On a full Counter row under
  360 px wide, the × drops below the amount, as a dish's drops below its price. While a discount is
  being removed, a spinner takes the ×'s place. In Pay for items the line under a set menu has no ×,
  and its amount still ends with the prices. At the foot a set menu's name follows, "Discount ·
  Daily menu"; where a dish's extras show only as words, the extra's name does, "Discount · Bacon".
  A long name wraps. A dish, an extra or a set menu given with Free reads "Free" («Gratis»); one
  discounted 100% reads "Discount", and so does the whole bill given with Free. The ×'s spoken name
  keeps the value, "Remove 10% off the Steak", so that two discounts on one dish can be told apart.
  The Discount sheet, and the headings and sentences that say which discount is meant, keep it too.
  The answers in Check the discount, the cancel question and the changed dish question stay words,
  never an ×. Receipts, printed bills, invoices and the bill the till shows a guest keep their own
  wording. The word: owner, 25 Dec 2026 09:48, "I see a discount line in there saying 100%. We
  agreed that it should just read Discount, didn't we?"
  (`~/waitron-campaign-shared/desk/done/20261224-2313-n-7143-unsent-dish-date.md`). The ×: owner,
  25 Dec 2026 14:24, "Replace the Remove button with an X" (`20261225-1316-c-a2393-discount-word.md`
  there), and, shown it on every discount's line and told that it acts at once, 16:53, "Yes, land it"
  (`20261225-1553-c-7194-x-on-discounts.md` there). The foot of the order, Free staying, and paper
  and the guest's bill unchanged (the watcher, 25 Dec 2026 11:08), the dish's column and Remove's
  spoken name (the watcher, 25 Dec 2026 14:24), and the rest are not owner decisions (A2393, #7194).
- **Counter (its list, its order screen, the one check at Pay or Send, the zone list and All
  zones, the number slip joined to the receipt):** `mockups/2026-12-09-counter/` `c1` to `c6`
  (`-dark` alike, rendered but not reviewed by the owner); the order foot's Pay and Send,
  `mockups/2026-12-16-order-first/` `o5` frames 13 and 14 (A2084 part 4, #6401). Spec:
  `2026-12-09-counter-on-the-new-order-column-design.md` (A1988). Approved 9 Dec (the spec's status line). The order column is the Order screen entry's, piece for piece;
  only what follows is the Counter's own.
  - **The list** (`c1`): the counter opens on Ready to hand over, Preparing and Parked, each headed
    by its name and count; three columns side by side on a till, where an empty one keeps its
    heading and stays blank; stacked on a phone, where an empty one is not shown. A row is the
    number and name, then muted dishes and minutes. A paid order's row names only the dishes not
    cancelled and shows its total after refunds: with a €12.00 burger cancelled and refunded, a
    €49.00 order leaves the burger out and says €37.00. On an order not paid yet, a dish cancelled
    with its charge kept is still named, and one that charges nothing is left out (A2379, #7123;
    frame `3-counter-after-refund`, owner, 24 Dec 2026 18:35; the unpaid orders are not an owner
    decision). In Preparing, on a counter that takes payment
    afterwards, an order holding dishes added since it was sent says `not sent` («sin enviar») after
    `not paid` and before the minutes, in the same muted words and `·` separators:
    `Paella, Cava × 2 · not paid · not sent · 3 min`; like `not paid` it moves whole to a second
    line when the line is full. When the dishes are shortened, a dish that does not fit is left out
    whole, so a space can stay between the `…` and `· not paid` (the watcher, 19 Dec 2026 20:30;
    spec §4.2, owner, 9 Dec 2026; A1988-2 5b, #6457). A parked row never shows a name somebody typed
    (owner, 13 Dec 2026, A2043): it is the number, then the table its bill came from, if any
    (`No. 41 · Terrace 4`; the watcher, 15 Dec 2026 16:28). Once a parked bill has a payment, a
    smaller muted line under its total says what is left, `€3.90 to pay`, or what was paid over,
    `Overpaid €3.00`, the words the order itself uses (as built; the Overpaid line the watcher,
    15 Dec 2026 23:27; not owner decisions). A parked row is the same plain row; its grey line is the dishes, who parked it most recently and the minutes since, in All zones' words (A2084 §3; the watcher, 17 Dec 2026 18:45 and 18:50). It stays on one line: the dishes shorten first to a stub, then the name, and the time is never cut; a late one under
    Preparing says `Late 12 min` in bold amber, then `Forgotten 23 min` in bold red, `a6`. When a
    row's words do not fit on one line, the dishes (except on an online row, below) shorten first, to a stub ending in "…"; then
    "not paid" or the time moves whole to a second line that starts level with the order number,
    and the dishes take back the room it left. The time keeps the Durations format, `1 h 23 min`,
    and never splits. The amount and ⋮ stay centred in the taller row. The amount is at the right
    unless the row has a button: Handed over on a paid ready order, Pay €x on an unpaid one,
    which also hands it over. An overpaid ready order that is still open also has Handed over, which
    asks Refund or Keep as tip first (the question, owner, 2 Dec 2026; the button on the row is not
    an owner decision; A2209, #6723). On an order already paid, Handed over asks nothing about extra
    money (as built; not an owner decision). The muted dishes are one line, `Croqueta × 2, Caña`, cut with `…`;
    an order closed with payment left for later opens on its row to its full dish list, which
    replaces the line (owner, 11 Dec 2026; `counterFloorRow`, `apps/till/src/widgets/counter-floor-row.ts`); a paid order opens as below. No ⋮ on a row: a parked row
    opens its order, whose ⋮ holds Move to a table and Discard (A1988-2 6b, #6510). New order is the main button at the foot, where Pay
    sits on the order screen. The till's bar stays along the bottom of the list and the order at every width.
    **Later** (`mockups/2026-12-22-online-ordering/` `c3` frame 1; spec
    `2026-12-22-online-ordering-design.md` §5; owner, 22 Dec 2026): paid online orders the kitchen
    has not started, between Preparing and Parked, soonest first, and no heading when there are
    none. On a till it sits under Preparing in the same column, so the three columns never change
    width and their lines always run full height. An online order's grey line starts with "Online".
    On that line the dishes are not cut to a stub first: they keep room for about 14 characters, so
    the late notice, `not sent` or the minutes move whole to the next line sooner, and the dot
    before them stays at the end of the dishes' line (the watcher, 24 Dec 2026 12:01; not an owner
    decision). Under Preparing and Later its collection time, in bold, takes the amount's place. An
    order that starts a minute or more late says `Late 12 min` in the minutes' place, counted from
    when it should have started or, if later, from when it was paid. A row has one lateness mark,
    which becomes `Forgotten 23 min` at the kitchen's own limit. If the moment it is counted from
    was on another day, the word stays Late, and a dot, the day and the time replace the minutes:
    `Late · Yesterday 22:17`, `Late · 19 Dec 22:17` (the watcher, 23 Dec 2026 22:20). Ready to hand
    over never shows a late mark. A Later order names its sold-out dishes on a line below, in bold
    amber: `Sold out: Croquetas`. Once an online order has started and no printer was found for the
    slip that goes on its bag, its row under Preparing or Ready to hand over says
    `Bag slip not printed` on a line below, in the same bold amber, until it is handed over. It
    shows only while the venue has an active receipt printer (the watcher, 24 Dec 2026 07:04 and
    07:20). The built list, with its late marks and the bag slip line: owner, 24 Dec 2026 09:37,
    "Yes, land it (Recommended)" (A2279, #7066).
  - **The list's title bar, and Pause collection orders** (`mockups/2026-12-22-online-ordering/`
    `c3`, first and second phones, which still say "Pause online orders"; spec
    `2026-12-22-online-ordering-design.md` §5, approved by the owner 22 Dec 2026; built in #7034;
    renamed in A2453): every counter's list has `wt-top-bar` over it at every width, edge to edge,
    with the counter's name in the centre. It is there from the first draw, and at ordinary text
    size it stays 56 px with or without its second line, so the list does not move. On the counter
    that takes online orders for collection, ⋮ sits at its right in the order screen's outlined
    box, once the box has said so; other counters have no ⋮. It opens **Pause collection orders**
    («Pausar pedidos para recoger»): For 15 minutes, For 30 minutes, For 1 hour, Until I turn it
    back on. One tap pauses new collection orders only; orders already placed carry on, and guests
    at tables can still order from their phones (owner, 26 Dec 2026 11:20, "Only collection",
    `desk/done/20261225-2322-k-a2373-2-pause.md`). While paused, the bar's second line says
    "Collection orders paused until 13:45" («Pedidos para recoger pausados hasta las 13:45»), in
    the venue's time, or "Collection orders paused" («Pedidos para recoger pausados») with no end
    time, and the same ⋮ opens one row, **Resume collection orders** («Reanudar pedidos para
    recoger»), under the counter's name. Both menus are `wt-row-actions bottom-sheet`: a sheet from
    the bottom on a phone, a panel under ⋮ on a wide till, with the heading of the order's own ⋮
    (18 px bold, ordinary ink, never capitals). While it saves, the menu stays open with its rows
    off; a failed save is the red line under the last row, level with the rows' text, and the focus
    returns to the row that was pressed. The bar on every counter and the paused line: owner,
    24 Dec 2026 09:52, "Yes, land it (Recommended)". Not owner decisions: the wide panel, the
    Resume menu, the outlined box, the failed save and the exact words in the other languages.
  - **A paid order** (paid first, or paid early on a counter that takes payment at collection)
    opens the order column read-only (`apps/till/src/screens/counter-paid-order.ts`): the order
    title and the same sent dishes as the order screen, with no Park, Pay or Menu. A set menu is
    one row, its name in bold with its price where a dish's name starts, its dishes 24 px further
    in with no amount, and no €0.00 rows. The foot is empty while the kitchen prepares it and holds
    Handed over, full width, once it is Ready. Its ⋮, headed `No. 11 · Ana · €30.00`, holds Full
    invoice (where full invoices apply), Kitchen note and, while any dish can still move, Move to
    station. A paid online order also has **Cancel and refund** («Cancelar y devolver») as its last
    row, drawn like the others, until it is handed over. It opens the Refund window at the reason,
    titled "Cancel and refund", with the order's number and name under the title and no amount to
    type; the way back names the order and returns to it. The last button is red and gives the
    amount, which is what is left after any earlier refund: "Cancel and refund €17.00". Once the
    refund has started, the result also says "The order is cancelled.", and when the card company
    declines, "You still owe the guest €17.00." Refund under way says the same two sentences under
    its first line while that window stays open, the second in place of "€17.00 left to refund." and
    only for money that is not waiting for the card company. When SumUp already shows the payment
    refunded, "SumUp shows €17.00 already refunded." («En SumUp ya constan devueltos 17,00 €.»)
    replaces "You still owe the guest €17.00." in both places; in the result it is the large line,
    in place of "Nothing was refunded", and is said once (the sentence, and that Cash is then
    refused: owner, 25 Dec 2026 14:25, "Yes, land it (Recommended)",
    `desk/done/20261225-1321-l-7187-already-returned.md`; the large line: lane P's read, not an
    owner decision; A1342, #7187). Once all the money has gone back and
    the total is €0.00, the last row is **Cancel order** («Cancelar el pedido») instead, drawn like
    the others, on a till that takes orders. It asks first, in a window headed "Cancel No. 11 · Ana"
    with the dishes, Back and a red **Cancel order**, and moves no money. The row cannot be pressed
    while it is sending; success returns to the Counter's list, and a refusal stays on the order as
    the red line in the foot. (Spec `2026-12-22-online-ordering-design.md` §5, `c3` frame 3; the
    owner approved the built screens, 24 Dec 2026 09:52; the sentences on Refund under way, the
    watcher, 24 Dec 2026 03:34, not an owner decision; A2280, #7080. Giving back what is left, and
    **Cancel order**, which asks once and moves no money: owner, 25 Dec 2026 11:12, "Land it, lift
    both next (Recommended)"; the row and its question have no frame; A2338, #7167.) Like every
    order it sits above the till's bar.
    While its dishes load it shows the grey shapes; if they cannot be read, the failed-load panel "The dishes could
    not be loaded." with Try again where the rows would be. Spec §4.2; Move to station, the watcher, 16 Dec 2026 20:09; early payments, 17 Dec 2026 00:37;
    set menus, 01:06 (A1988-2, #6267).
    An online order's first row is its collection time in bold, "Online · paid" under it and the
    total at the right (`c3` frame 3). ⋮ adds Start now until every dish has reached a station. It
    cannot be pressed twice while it is sending; success returns to the Counter's list, and a
    refusal stays on the order as the red line in the foot. When only dishes that never reached a
    station are left, Handed over first asks about them by name, in a window headed "Hand over Ana’s
    order": "This dish did not reach the kitchen. Is it ready?", or "These dishes did not reach the
    kitchen. Are they ready?" (the watcher, 23 Dec 2026 20:29 and 22:20; no frame; A2279, #7066).
  - **The order screen** (`c2`, `c3` frame 5, `c6` frame 11, whose ⌂ is replaced by
    Tables in the till's bar, #6636): the title
    is "New order" until the order has a number, a back arrow at the left, ⋮ at the right, and nothing else above the dishes but the table's "New order" heading: no service, printer, dining or empty-basket line.
    On a phone, a new order with no dishes and no menu to order from shows the reason (Menu sheet
    and period dropdown). The heading sits directly above the unsent dishes, after any sent ones,
    and is not drawn when there are none (`c2` frame 3, `c6` frame 11; the watcher, 15 Dec 2026 13:19); a later round
    keeps its own "Not sent" heading. An unsent dish has the table's grip and opens the table's
    dish sheet; with no courses, the bin is the only place to drop it. Custom items, set menus and
    sent dishes keep their own controls for now (the watcher, 15 Dec 2026 01:47).
    Anything sent that can be cancelled has one ×, at least 44 by 44 px to touch, which opens its
    Cancel sheet; there is no Cancel button beside it (owner, 23 Dec 2026 18:17, "Land it, then drop
    the button (Recommended)"). A discount's line under it has an × of its own, which takes off only
    that discount, at once, with no Cancel sheet (owner, 25 Dec 2026 16:53, "Yes, land it"; see
    Discounts on the bill). An extra that can be cancelled on its own has its own ×, at the end
    of the extra's row, or between its name and its price where the order is under 360 px wide. Its
    spoken name and its sheet's title name the extra and the dish, "Cancel Cheese (with Croquettes)"
    (the extra's ×, the watcher, 23 Dec 2026 19:54, not an owner decision; A2308, #6995). The screen
    was built in #6138, which the owner cleared on 15 Dec 2026 14:31. It is the handheld order screen at every width, with the till's bar along its foot,
    on a tablet or till under the order column only (owner,
    16 Dec 2026, A2084 spec §1–§2, reversing A2043). The foot is the table order's, with no Park,
    except Pay and Send: on an order with dishes not yet sent, the counter's payment setting picks
    the main button, teal, at the right, 1.3 times as wide as the button beside it, both 52 px tall
    and 8 px apart (`o5` frames 13 and 14). A pay-first counter shows Send, without a dish count,
    then Pay with its amount; a pay-later counter shows Pay with its amount, then Send with its dish
    count; anyone may use either. An order started in a dining room is drawn as on a pay-later
    counter: Pay with its amount, then Send n as the main button (the owner's 16 Dec 2026 counter
    rule, A2084 §1, applied to rooms by the watcher, 20 Dec 2026 22:28, not an owner decision for
    rooms; A2110 6c, #6611). Once part of a pay-first order is paid, Send is not shown and Pay
    and the payment controls stay (watcher, 17 Dec 2026 21:20). An order with nothing left to pay
    has the table's closing buttons, in the table's places and widths, "Print receipt" at the left
    also on a pay-first counter (Patterns, "Closing a bill with nothing left to pay"). When it will
    close as a full invoice, Pay's invoice box and "Receipt instead" stand above them (the same
    entry). A pay-first
    counter shows them before the dishes are sent; a pay-later one only after. When an order owes
    nothing but holds a dish not sent, Send n stands alone, on a pay-later counter and on any order
    already sent, and View payments stays under the totals if the order has a payment. A reopened
    order keeps Pay. After the close nothing opens, and the Counter is ready for a new order; only a
    document that could not go opens Customer document, or shows as the red line on a till that may
    not print (nothing opens: the watcher, 24 Dec 2026 23:13; the buttons at the Counter: shown to
    the owner as built, 25 Dec 2026 09:50; the rest is lane N's build and lane P's reads, not owner
    decisions; A2369, #7156). Pay and Send keep 8 px of side padding,
    where a table's foot keeps 16 px; a label too wide for its button puts the amount under the
    word, as Spanish and Catalan do at 360 px and, on a pay-later counter, at 390 px. While Send or
    Pay works, the spinner leads its label (A2084 part 4, #6401). Tables in the till's bar, the title's arrow and Back save an order with dishes that is not yet paid or sent, and the Counter's list then shows it under Parked. Tables opens All zones; the arrow and Back go to that list, with no question about leaving and no name asked (owner, 13 Dec 2026, A2043, replacing
    `c2` frames 3 and 4 and `c6` frame 11's Park). An edited unsent bill with a payment is saved the
    same way, its payments untouched (the watcher, 15 Dec 2026 15:35). A question the save itself
    needs, such as a closed kitchen, is still asked. On a sent order opened again from Preparing, Tables, the arrow and Back keep dishes added since on the order, not sent and not parked. While they wait, and the order still
    owes something, Pay stays beside Send in the Unavailable state (secondary, faded to half); a tap
    says "This bill cannot be paid
    while it has unsent dishes." («Esta cuenta no se puede cobrar mientras tenga platos sin
    enviar.») on the red line. Send n is the main button, at the right, 1.3 times as wide as Pay,
    both 52 px tall and 8 px apart, sized as on a new order; at 390 px Pay's amount goes under the
    word (spec §4.2; A1984 §2; the watcher, 19 Dec 2026 20:30; A1988-2 5b, #6457). A refused save stays on the order, dishes
    intact. ⋮ is the table's bill sheet. Its heading is the order's number, collection name and
    amount ("No. 43 · Lucía · €26.60"); a long name wraps, and the number and amount are never
    cut. Its rows are Full invoice; Name this order, only on an unsent order that already has a
    collection name, to correct it (A2043); Kitchen note; Discount the bill, in the table's words,
    never "Comp"; Move to a table («Mover a una mesa»), only on a numbered order with dishes;
    Defer payment («Aplazar el pago»), only for staff allowed to defer; then
    Transfers («Traspasos»), only when the bill can be transferred, opening the Transfers window;
    incoming transfers stay on the list (owner, 14 Dec 2026, "Transfer in the order's ⋮
    (Recommended)"); then Discard («Descartar»), last and in red, only on a numbered order with
    dishes that can still be changed (c1 and c3 frame 5; A1988-2 plan, cleared by the watcher
    13 Dec 2026 15:53 and 19:23; built in #6510). Defer payment is in
    this sheet, not on the Counter's Pay; a table's Pay keeps it. Cancel in Defer payment leaves
    the order open, nothing sent. While a payment on the order has no answer, Defer payment is
    greyed with "A payment on this bill could not be confirmed and may have gone through." («Un
    pago de esta cuenta no se ha podido confirmar y puede que se haya cobrado.») under it, the
    unnumbered form a Counter order keeps (A1988 §4.4, owner's go in the A1988-2 spec; the sheet,
    the watcher, 20 Dec 2026 00:39; the greyed row, the watcher, 20 Dec 2026 02:30; #6493). A refusal is the table order screen's own red line above the foot's
    buttons, drawn by the same piece (`orderRefusals`, `apps/till/src/widgets/refusal-box.ts`); only
    the Counter's list keeps the floating box (owner, 13 Dec 2026, A2037).
  - **The one check** (`c3` frames 6–7, `c6` frames 12–13): the order screen entry's Send check,
    at Pay on a counter paid first and at Send on one paid afterwards, and only when it has
    something to ask. Its parts, each only where it applies: Name for collection (a counter without
    numbered tickets, for an order that sends something to a preparation station; required), Eat here or take away? (where the department is set to Chosen on the till: every order at a counter, drinks included, starting as the department's Starts as says; and an order with no table at Pay, also on a device that starts in a dining room, where Eat here starts marked (owner, 16 Dec 2026, "if you're starting from a counter or without a location, then yes"; the marked answer is not an owner decision); never an order at a table (owner, 28 Dec 2026 00:43). A department set to Eaten in or Taken away is not asked, and an order with no table sells that way (the watcher, 28 Dec 2026 03:08). For drinks:
    owner, 15 Dec 2026 11:00, "Always ask before Pay", which overrides `c3`'s drink going straight
    to payment; on a counter paid afterwards it is asked once, at Send, and not again at Pay: the
    watcher, 15 Dec 2026 12:35), Allergies? (an order that sends something to a preparation
    station); then Pay €x or Send n, and Cancel. When the order is closed with nothing left to pay,
    the sheet's title and button repeat the button pressed: Print receipt or Email receipt (owner,
    26 Dec 2026 12:41), Print invoice or Email invoice (the watcher, 26 Dec 2026 14:33), or Close
    bill (as built, not an owner decision; A2369, #7156, #7278). Pay and Send are 52 px buttons
    across the full width, with Cancel as a link centred under them (`wt-foot-button-bar`). With
    numbered tickets, Send's sheet
    says "A number slip prints for the customer." The name is the standard filled field with its *.
    Each question is a small grey capitals group label ending in ?, answered by two side-by-side
    choice tiles. Kitchen closed is `b3` frame 11's amber ⚠ capitals label, with the dishes on one
    line joined by " · " and its two tiles, Remove these n (Remove it for one) and Send anyway; Pay
    or Send stays pale until Send anyway is chosen (owner, 13 Dec 2026, #5909). Allergies? sits after Eat here or take away? and before Kitchen closed, answered by None and Add allergies, which start unpicked; Pay or Send stays pale until one is chosen, so an unread question never counts as None. When Allergies? is the sheet's only pair of choices and the sheet is too narrow for equal halves, Add allergies takes the wider share, so its words stay on one line; with another pair on the sheet, every pair keeps equal halves and the columns line up (lane H's change for CI's wider lettering, judged by lane P, 16 Dec 2026, #6170; not an owner decision). Add allergies turns the same sheet into the allergy steps (`till-party-allergy-dialog`, check mode), starting at the first guest, or at its dish step with the staged guests when reopened; its own no-allergies button reads None there. Continue returns to Pay with Add allergies chosen and one muted line under the tiles, each name in the text colour: "Marc: milk · Change". With more guests the line wraps at even line spacing, with the same gap under the tiles. Change reopens the dish step. Back, Cancel and Continue put focus back on Add allergies. When Pay, or Send on a later round of a counter paid afterwards, finds saved guests and newly added dishes, the sheet opens on the dish step with no Back and the guest details fixed. Cancel leaves Pay or Send. Continue opens Allergy alert first when a dish clashes. Send on such a later round never repeats None and Add allergies. When the order still needs its collection name, the Send sheet that follows asks only for the name. A saved answer of None covers the order's later rounds, which do not ask again (owner, spec A1988: "we need to ask once"). On Send with numbered tickets, the slip line sits under the Allergies? tiles, after Kitchen closed when both are asked (unpicked: owner, 14 Dec 2026, overriding `c3` frame 6; the rest as built in #5978, cleared by the watcher on 14 Dec 2026; Send as built in #6064, cleared by lane P on 14 Dec 2026).
  - **Send on an order with no place** (A2084 §5.3–5.7; frames `o2` 6, `o3` 7–8, `o4` 10–12, `o6` 17; the three choices, owner, 16 Dec 2026, "that's ok"; plan cleared by the watcher, #6245; built in #6527, A2110 6a, and #6692, A2110 7b; not an owner decision beyond the choices and the frames): Send opens **Where does it go?** («¿Adónde va?»), a `wt-step-sheet` with the dish count and total under the title (the count alone while the total is not yet known) and edge-to-edge `wt-menu-row` rows: **A table** (the guests icon, "n free"), **An open bill** (the receipt icon, "n open"; «Una cuenta abierta») and **A name** (the shared rename icon, and the counter's name when the order started at one or the device has only one). On a wide till it opens inside the order column and frosts that column only. An order that already has a place, and Pay, skip it. On a device with one counter and no tables, a new order belongs to that counter from the start: Send goes straight there, and Custom item is offered to staff who may use it (the watcher, 27 Dec 2026 12:53 and 13:05, not an owner decision; A2518, #7520). **A table** lists free tables by zone, the current zone first, under the shared outlined search box "Find a table". A table then asks for its guests on the till's one keypad, titled "{table} · Guests", with **No guests** and **Seat** side by side (Catalan «Omet» for No guests), under the table's booking warnings as on Seat. When every dish can go at the same price and no course is held, the keypad's main button reads **Send n** with the dish count, and it and No guests send the order to the seated table at once. Otherwise it reads **Seat** and opens the placed order for review: the shared warning band under the table's heading, "Placed at {place}. Check before sending." («Pedido en {place}. Revisa antes de enviar.»), and, on a dish whose price changed, the old amount struck through beside the new one (`lineTotal`, `apps/till/src/widgets/price-was.ts`) with the zone's reason under the dish; on a pay-later table Pay stays pale until the dishes are sent, and on a pay-first table Pay and send stays (frames `o3` 8, `o4` 10; A2084 §5.4, §5.6; the pay-first exception, the watcher, 20 Dec 2026 17:21; built in #6595, A2110 6b; not an owner decision beyond the frames). **An open bill** lists the bills in the zones this device allows, tables' bills and named orders already sent and not yet paid together, newest first, under the shared outlined search box "Find a bill". Each is an edge-to-edge `wt-answer-row`: the bill's name, its guests or its counter and how long it has been open under it, and its amount at the right; a table with several bills lists each. With no open bill it says "No open bills"; when the search matches none, "No results". Choosing a bill adds only the new dishes to it, and sends them at once when no price changes and no course is held, except on a pay-first table, whose order opens for Pay and send. Otherwise a table's bill opens on the order screen for review, as above. A named order whose price changes is checked inside the sheet, before anything moves: Back and the order's name, the warning band "Order for {name}. Check before sending." («Pedido para {name}. Revisa antes de enviar.»), the dishes, read-only, with the old amount struck through beside the new one, Pay pale, and **Send n**. Here and on an order opened for review, a set menu whose price changed has one row of its own, drawn like a dish's, above its first dish: its name, the zone's reason under it, and its old price struck through beside the new one, with no grip or remove button. A set menu's dish whose supplement changed shows only the two supplements, "+€2.00" struck through beside "+€3.00", also when its price outside the set changed. When only its price outside the set changed, the old one is struck through before "in Lunch" or its supplement. A dish the box charges on its own shows its own price, with the old one struck through when it changed. Under a new name, a set menu's dish with nothing to compare keeps the Counter's usual row (set menus and their prices, the watcher, 26 Dec 2026 09:37, 10:04 and 10:33; the row's look and a dish's own price, lane P's read; not owner decisions; A2444, #7314). Back returns to the order. A refusal about the bill starts with its name ("Sam — That bill is no longer open."), and one about a dish names the dish; it is the red line under the last row, the choices stay, and changing step clears it (frames `o4` 10 and 11; A2084 §5.5, §5.6; the check inside the sheet, the watcher, 21 Dec 2026 15:53; the wording, lane P's read of #6692; not owner decisions beyond the frames). **A name** opens the Counter's own Send check (The one check) with the back arrow to Where does it go?, and requires Name for collection even with numbered tickets or nothing for preparation; the Counter's own Send and Pay keep both exceptions and the number slip (watcher, 19 Dec 2026 22:49). Custom item is hidden while a new order has no place, as on a device with tables or several counters (watcher, 19 Dec 2026 23:32). A device with no seating zones hides A table (watcher, 20 Dec 2026 06:07).
  - **Where an order nobody places goes, and Which counter?** (A2084 §5.7, §5.9; frames `o4` 10 and
    12): Menu, Pay and parking put a new order in the device's starting zone, or else its first
    selected zone, whether a dining room or a counter ("the default zone, whichever that is, not
    necessarily a counter", owner, 20 Dec 2026 10:19). An order started in a dining room stays on
    the room's menu, even when the device has only one counter; **A name** shows that counter. A tap
    on Menu uses the counter saved in the device's settings only while that setting is shown, which
    needs two or more counters. Under Where does it go?, A name uses the counter the order started
    at, or the device's only counter, without asking. An order started in a dining room on a device
    with several counters asks **Which counter?** («¿Qué mostrador?») under Name for collection, a
    question label like the check's others over side-by-side `wt-choice-tile`s that start unpicked,
    and Send stays pale until one is chosen. When the chosen counter changes a price, the order
    opens there for review: the amber band "Placed at {counter}. Check before sending." directly
    under the order's title on phone and wide screens, the old price struck through beside the new
    one, and a second Send sends it. When the order goes to a table or a counter, a dish or size
    that the zone's main menu sells separately takes that menu's entry and price. When that is a
    different entry from the dish's own, it must be available, offer the same extras and list the
    same allergens, or the move is refused as below. A dish or size that the main menu does not
    have, or lists only as an extra, keeps its own entry while that is still on the menus there,
    even if it has sold out, its period has ended or its allergens were corrected, and the usual
    checks there apply. Only when that entry is absent is it matched to the one available entry
    there that sells the same product and variant separately. Dishes already sent keep their price.
    (Owner, 23 Dec 2026 12:10, "Yes, build it (Recommended)"; the rule for counters was the
    watcher's proposal, shown in that question; the extra-only rule is the watcher's, 23 Dec 2026
    16:03, not an owner decision; A1523, #6967.) A dish picked from a set menu
    moves only where the same set menu offers it, or where the bill already has that set; it is
    never matched to the dish sold separately. The move is refused on the red line, and the dishes
    stay as they were, when the set menu or its dish is missing there ("{set} with {dish} is not on
    this counter's menu.", «{set} con {dish} no está en la carta de este mostrador.», or "this
    table's"), when the set menu no longer has the dish on the menu the order started from ("The set
    menu with {dish} is no longer on the menu.", «El menú con {dish} ya no está en la carta.»), when
    the set's dish is sold out there ("{dish} is not available", «{dish} no está disponible»), or
    when a dish has no match ("{dish} is not on this counter's menu.", «{dish} no está en la carta
    de este mostrador.», or "this table's"), has more than one, has an extra the matching dish does not offer, or lists different
    allergens there; each has its own sentence, and the missing-extra one names the extra, the dish
    and the table's or counter's menu. While the moved order is being checked, two dishes matched to
    one entry whose prices changed stay on separate rows, each with its own old price struck through
    (A2110 6d, #6659). The owner's words cover the default zone; the rest is the watcher's, 20 Dec
    2026 10:46, 12:07 and 16:28 and 21 Dec 2026 04:08, 04:31 and 04:46, and lane P's reads of #6611
    and #6659, not owner decisions beyond the frames. Set menus: the watcher, 26 Dec 2026 09:37 and
    10:33, not an owner decision (A2444, #7314).
  - **Zone list and All zones** (`c4`): All zones first, then the seating areas under Seating and
    the counters under Counters (the labels only when the device has both). A seating area's
    alert is only a dot in its most urgent alert's colour; a counter row says only "2 ready",
    muted, then the dot of its most urgent late order, in line with the seating areas' dots.
    On All zones each counter is one row (A2084, above). The swipe and arrow loop
    runs All zones, the seating areas, then the counters, and wraps round. A counter's list draws
    the floor's paging dots above its bottom bar, under New order, with the two arrows at their
    ends on a phone and the dots alone on a wide till; its order screen draws neither (owner,
    13 Dec 2026, A2043). On a phone the list's foot is New order on its white band, then a grey
    strip with the dots and arrows, then the bottom bar (owner, 14 Dec 2026, "As built").
  - **Paper** (`c5`): on a counter paid first with numbered tickets, one piece of paper: the
    number slip, a partial cut, then the receipt, unchanged, its Veri\*Factu QR at its top. The slip prints alone at Send on a counter paid
    afterwards, and when the receipt is emailed.
  - **The bag's slip** (`mockups/2026-12-22-online-ordering/` `c3` frame 4; spec
    `2026-12-22-online-ordering-design.md`, design approved by the owner 22 Dec 2026; the slip as
    built, owner, 24 Dec 2026 10:33, "Yes, that's good"; A2279, #6996): prints once at the counter's
    receipt printer when an online collection order goes to the kitchen. **To collect** («Para
    recoger») stands in place of the number slip's "Order", bold, double size and centred, so the bag
    is told apart from orders to be delivered (owner, 24 Dec 2026 09:34, "We should probably put to
    collect on it"). Then come the number, the customer's name and the pickup time, the last two also
    bold, double size and centred, a solid line, and the dishes from the left edge. A number slip for
    any other order keeps "Order" («Pedido») at normal size. The bag slip's words are in the first
    receipt language, and dishes, extras and answers use their customer-facing names; an amount in
    one of Waitron's own units reads as on kitchen paper, and a venue's own unit prints the word
    saved with the order. Dishes print as on kitchen paper, the amount after the name: `Paella × 2`,
    `Jamón 200 g`, `Lubina 1,25 kg`, a wrapped name continuing four characters in, then each chosen
    answer (`+ Preparation: Medium`) and each extra on its own line. An extra's amount is for one
    dish, counted or measured alike: `+ Queso × 2`, the name alone for one, `+ Queso 50 g` or
    `+ Queso 1,25 kg` for a measured one. A set menu prints its dishes, not its own
    name. The time has no label and no date: orders are for the same business day. Guests cannot place these orders yet. Not owner decisions: the answers and extras (the
    watcher, 23 Dec 2026 20:10), the heading's size and its place instead of "Order" (the watcher,
    24 Dec 2026 09:34), and the centring, the solid line and the `×`, which are not in the frame.
  - **Set aside:** the till redesign's Counter screen (§9.8: New order in the middle of the page, "Open
    orders", `ad` 1's To do section) and today's Counter column (its "‹ Counter" bar, service line,
    printer line, Take away chip, "Receipt: Catalan" bar, every Park button, the Hold window, "Leave this order?", row ⋮ and Discount buttons).
- **Counter after part of an order is paid:** `mockups/2026-12-04-counter-part-payment/png/` `B-*`,
  `s4a-*`. No spec. Approved 4 Dec (its `NOTES.md`); on 5 Dec `s4a`'s muted "… was paid as No. 42."
  line went: the order shows only its rows and total.
  Later words win: `s4a`'s order screen is the Counter entry's (`c2`, `c3`).
- **After payment (Bills, receipt):** `till/` `be`, and `bf` with the actions of
  `mockups/2026-12-08-one-refund-window/` `7-receipt`; overpaid bills' settle view
  `mockups/2026-12-20-keep-as-tip-always/` `4-settle-not-decided`. Bills
  is one results list, `be`'s rows; there is no separate Overpaid section, and overpaid bills
  are found with a filter. Spec: till redesign §7.12–7.13; `2026-12-02-overpaid-bills-simpler-design.md`
  §12 item 6. Approved 26 Nov; settle view 20 Dec; one list, 7 Dec 2026. Set aside: `6a-find-bill-*`'s Overpaid group.
  **What it opens on:** Bills, Open and Any date. Under the title and the search box is one row of filters: Kind (Any kind, Bills, Payments), Status, Dates, Staff, Department, Zone. On a narrow screen the row slides sideways and fades at a side with more; the From and To fields open under it. Status follows Kind and is absent for Any kind. For Bills: Any status, Open, Parked, Preparing, Ready to hand over, To pay, Reopened, Paid, Deferred payment, Full invoices, Corrections and credits, Overpaid, Cancelled. For Payments: Any status, Received, No answer yet, Failed, Declined, Refunds, Outside Waitron; choosing Payments starts at Any status, which includes refunds. A bill can be under more than one: a parked order that is part paid is under Parked and To pay. A bill open for changes is under Reopened, not Paid, until it is closed again. From the start, typing or choosing a date switches to Any kind; clearing both returns to Open. Anything somebody chose stays, and a date chosen before Open stays and narrows it. The date button may show a shorter word than its list («Fechas» for «Cualquier fecha»). Bills with Open or Any status, No answer yet, and Payments, Refunds or Any kind with a date chosen refresh by themselves; other lists refresh when the person acts. Department and Zone list what the device may use now, and each shows only when there is more than one to choose from. They narrow whatever is listed, bookings included, and never change Kind. Choosing a department leaves only its zones in the Zone list, and sets Zone back to Any zone when the chosen one is not among them. A bill counts under the department and zone recorded on it, also after the zone moves to another department; a payment or refund counts under its bill's, and a booking under its table's. An order or booking with no zone shows only under Any zone. A zone that is switched off cannot be chosen; its old bills stay under Any zone. When nothing matches, the list says "No results". In every language but English these two buttons show a shorter word than their list until something is chosen («Departamento» for «Cualquier departamento», «Zona» for «Cualquier zona»). (The filters: owner, 27 Dec 2026 17:55. Their layout and behaviour: lane P's drawing A2540 and lane D's build, #7724; not owner decisions.)
  An open bill's row has the time at the left, the table or "No. 213" in bold with the guest after it in grey ("No. 213 · Sam"), and the total at the right. The second line is its state, the staff, then the dishes of an order with no table, on one line cut with "…"; at its right stands the amount still to pay, Paid or Deferred payment. A table's state has the words and colour All zones gives it, with a 12 px dot; Needs clearing and Needs moving have the hollow dashed ring. Parked, Nothing needed, Preparing and Ready to hand over are grey with no dot; Ready says how long ago ("Ready to hand over 2 min ago"). A counter order running late says Late or Forgotten with its minutes, in a table's colours and dot. Late and Forgotten are bold, for tables too; the other states are not. An unfinished refund is drawn as a finished one: time, table, minus amount, arrow and red Refund badge, with "Left to refund" («Por devolver») or "Waiting for the card company" («Pendiente de la tarjeta») under it. (One page for open and paid bills, newest first, with filters: owner, 27 Dec 2026 16:34 and 17:55. The rows' details: lane D's build and lane P's reads, not owner decisions; A2540 part 1, #7580. Opened from the bar's Bills: part 2a, #7607. The filters by kind and status, and the late words: part 2b, #7631; reopened bills under Reopened, the 1,000 limit and Open keeping a date are the watcher's, 28 Dec 2026 04:53, not owner decisions. Payments as rows and search by time: part 3, #7717. The Department and Zone filters: part 4, #7724.)
  A payment's row has the time at the left, the table or "No. 198" in bold, and the amount charged, tip included, at the right. The second line has the card or cash icon, then "Card ··4242 · Tip €4.20 · Lucía"; at its right stands "of €62.40" when the amount before the tip is less than the bill's total. In Any kind it also has a grey Payment badge («Pago») on its own line; when only payments are listed it has none. In Any kind a payment has its own row only when the search finds it by amount, card or time and it is not the whole bill. A payment that was not received says so first: Failed or Declined in red, No answer yet in amber with a clock, and its amount is grey and not bold. A payment on an abandoned order also says Cancelled; one on a bill merged into another does not. Tapping a payment opens its bill, or its receipt at that payment, with the day in place of the time under the receipt number when it is from another day. A payment with neither stays in the list, faded, and does not open. (Lane P's drawing A2540 and its read of #7717; rows that do not open and Cancelled: the watcher, 28 Dec 2026 20:52, 21:27 and 21:46; not owner decisions.)
  Extra money kept as a tip is a row with its table and
  bill number, a grey Tip badge, "Tue 1 Dec · Kept as tip by Ana" and the amount still kept; once it
  has all gone back the row stays, at €0.00. The row opens a window with the bill's totals and
  payments (Patterns), and one "Refund €5.00", which opens Refund method (Refunds entry): the main
  button, at the right of the foot, with Close at the left. While a refund waits, the refund button
  is hidden and Check again is the main button, with Close at the left. When the list cannot be read
  after Cancel or Back, the window returns to the bill's lines with "The box did not answer." on the
  red line, or why it could not be read, no refund button, and Close and Check again. Frames:
  `mockups/2026-12-20-keep-as-tip-always/` `2-find-bill`, `3-settle-tip`, `5-settle-tip-cash`, the
  last two set aside for the totals and the rows, which follow A2257's drawings
  (`~/waitron-campaign-f/receipts/a2257/` `returned-*`, `kept-*`, `waiting-*`, `overpaid-*`;
  approved 22 Dec 2026);
  `6b-settle-*` is set aside. (The rows, the window, its buttons and words, and the cash permission:
  owner, 20 Dec 2026. The amount still kept, the €0.00 row, the history and hiding the button while
  a refund waits: the watcher, 22 Dec 2026 01:11; the waiting words and Check again, 02:02 and
  03:02; hiding the button while the list cannot be read, 03:27; A2209, #6756.) (One Refund button
  in place of two: owner, 22 Dec 2026 10:10; A2257, built in A2256, #6893.)
  A bill with extra money undecided is a row with a red Overpaid badge, "Mon 30 Nov · Not decided"
  and the amount still undecided. Only while the bill is closed, and nobody but the box has reopened it (A2397, #7402), the row says "Mon 30 Nov · Not decided, closed at the end of the
  day". A bill that has its receipt or invoice and is still open is listed from the business day
  after it was opened; money the day close set aside, and a closed bill the day close itself
  reopened to take a dish off, are listed at once. A paid bill staff reopened, closed again by them or by
  the day close, is listed from the business day after it was first reopened. Money never received because it
  was deferred is not extra. An open bill is left out
  while a card paying for one of its dishes on another bill has no answer, unless staff counted that
  card as paid. The date is the business day of the meal, the day the bill was opened, and the date
  filter finds the row by it. Its window shows the receipt, with "issued when the day closed" only
  when the day close issued it, the bill's totals, its payments (Patterns), "Refund €5.00" and, for
  someone with Take payments, "Keep €5.00 as tip", two equal outlined buttons under the payments,
  with Close alone in the foot. The window does not repeat "Not decided". (The row, the window, its
  buttons and words: owner, 20 Dec 2026, §13, frames `2-find-bill` and `4-settle-not-decided`, whose
  "Not decided at the table." is set aside: the watcher, 23 Dec 2026 23:20. Listing open bills from
  the next day, here, in Alerts and in Sales & takings: owner, 23 Dec 2026 11:22, "Wait for the
  missing part", and 24 Dec 2026 10:13, "Yes, land all four (Recommended)". Which open bills, and
  the date filter: lane L's plan and lane P's reads, not owner decisions; #7029. Bills closed again,
  and the words for one that has been reopened: not owner decisions; A1950, #7166.
  A closed bill the day close reopened, listed at once, and deferred money not extra: lane L's plan and
  the watcher, not owner decisions; A2397.) Paid is less any
  refund. A refused Keep shows why on the red line and leaves any choices that still apply.
  When someone else has already dealt with the money, the window stays open with its title, the date
  and receipt line, "What this bill was paid over its total has changed." on the red line and Close,
  without figures or choices (the watcher, 22 Dec 2026 09:24 and 09:43). With no answer, the line says
  "The box did not answer." and Check again replaces the choices. (Paid, the refused Keep's choices and
  no answer: lane P's read of #6787, not an owner decision.)
  The Refund window's third choice is titled Tip, «Propina», for money left as a tip, and Overpaid,
  «Pagado de más», for money paid by mistake (owner, 27 Dec 2026 16:45, "Yes, call a tip Tip
  (Recommended)", A2542, #7548; the word Overpaid: owner, 21 Dec 2026, #6488). With both it stays one
  button with two lines drawn alike, Tip first: each name at the left, its amount in muted 14 px at
  the right end of its own line. The next step is then titled "Tip · Overpaid". When the way chosen
  holds both, the tip goes back first. Beside Dishes or An amount, one switch names what else goes
  back: "Refund the tip too (€3.00)", "Refund the overpaid amount too (€2.00)" or, with both,
  "Refund the tip (€3.00) and overpaid amount (€2.00) too" («Devolver también la propina (3,00 €) y
  lo pagado de más (2,00 €)»). (One button, the two lines and the switch's words: lane P's read, not
  an owner decision.)
  The title line is "Bills" alone. Whenever the page is not on Open and something is found, a
  44 px line over the rows says how many ("10 found", «10 resultados»). Nothing says the order. The
  hint in the box is "Table, name, amount, card or time" («Mesa, nombre, importe, tarjeta u
  hora»). A time with a colon, "21:15" or "9:15", finds ten minutes either side in the venue's
  time; "21.15" is an amount. With Any date, a time looks in the latest 1,000 payments and the
  latest 1,000 refunds. When there are more than that, the line says "16 found among the latest
  1,000 payments", "16 found among the latest 1,000 refunds" or, in Any kind, "16 found · latest
  1,000 payments and 1,000 refunds", with a singular for one. When none is found, the same words
  with 0 replace "No results". (The limits and the count's words: the watcher, 28 Dec 2026 21:27
  to 21:56, #7717; not an owner decision.)
  (Lane P's drawing A2540, #7631; not an owner decision. It replaces the heading of
  `mockups/2026-12-09-calmer-phone-till/` `f2`: owner, 10 Dec 2026, #6238.)
  The field finds a guest's name, phone and email too. An order, receipt or invoice number typed
  in full comes first. The bold line is the table, or "Online · No. 1187"; the grey line names
  the guest, then the way of paying, then who served, with the payment icon beside its first
  line. A full invoice names its customer, and the guest too only when that name does not hold
  theirs. A row from another day shows its day with the time under it. The date column is 48 px,
  and 70 px, growing with the text, while such a row is listed. (Drawings
  `~/waitron-campaign/receipts/a2374/draw/till-*-results.png`, shown to the owner with the till
  question they answered "Yes, everybody (Recommended)", 24 Dec 2026 17:37. Who served: decided with
  the owner, 26 Nov 2026, till redesign §7.12. The icon and the invoice's names:
  lane P's read, not owner decisions; #7185.)
  With words typed, bookings still to come are listed first: the day, the name in bold, "Booking ·
  21:00 · 4 guests" and the table. They are left out once a kind of sale, a member of staff or a
  range of past dates is chosen. When both have rows, Coming up stands over the bookings and Past
  over the sales. Bookings alone have no heading. A booking opens a window with its facts,
  its date with the weekday and year, and its payments. Its foot has Bills and an outlined
  red Cancel booking at the left and Change booking at the right, stacked on an upright phone.
  Change booking changes the guests, date, time and table. Cancel booking acts at once. While a
  payment is waiting it is Unavailable (Buttons), and a tap says "This booking has a €40.00
  deposit." on the red line; Change booking still works. A booking that can no longer be changed
  says so on the red line and has neither button. When the box does not answer a change or a cancel,
  the red line says "The box did not answer." Without Manage bookings, both ask for the PIN of
  someone who has it, in a window that names the action above Who approves; moving a booking on the
  floor plan and changing a customer name it there too. (Drawings
  `~/waitron-campaign/receipts/a2374/draw/till-*`; everybody may find a booking, with a manager's
  PIN to change it: owner, 24 Dec 2026 17:37, "Yes, everybody (Recommended)". The headings' rule,
  the stacking, the approval's words and no answer: lane P's reads, not owner decisions; #7223.)
  A receipt recorded as not delivered shows **Send by email**, where the box can send it, in an
  amber outline between the receipt and Print again. So do a receipt correction, cancellation
  receipt or credit of a receipt recorded the same way or whose print gave up, and a guest's own
  receipt recorded the same way or whose email failed or may not have arrived. A guest's own receipt
  whose automatic print gave up does not offer it, and a guest's own full invoice offers it only
  when recorded as not delivered. When a receipt's email failed the outline says "Not delivered.";
  when the box never learned whether the email arrived, "May not have been delivered."; under
  either, **Send the email again** (left out when the mail server refused the address) and **Send to
  another address**. Once it is emailed the outline is grey and says "Receipt sent by email." Once
  its original has printed, those two lines and the amber go; a printed copy leaves them. The
  outline is never drawn empty. When the email of a receipt failed, its first paper is the original.
  When the box never learned whether it arrived, the paper says DUPLICADO and Retry original is not
  offered; a full invoice still prints its original. (The first paper as the original: owner, 24 Dec
  2026 10:26, "Original, land it (Recommended)". The failed and unknown emails, and the button on a
  guest's own receipt: the watcher, 25 Dec 2026 08:49. Never empty, and no "Not delivered." once
  printed: lane P's reads, not owner decisions. The owner said yes to landing the button on a listed
  corrected receipt, 25 Dec 2026 16:53; A2392, #7191.)
  The on-screen receipt's tables (no frame): a price, amount, unit or figure heading never breaks
  while its row can fit on one line; a dish's name wraps between words in the width left. Where the
  card is too narrow for its text (a 320 px phone, or larger text), each dish on a full invoice keeps
  its quantity before its name, as 58 mm paper prints it, with its price and amount directly under
  the name at the spacing of the name's own wrapped lines, then a clearly larger gap before the next
  dish. An extra's name is set in; its quantity is not. The VAT table stays on one line, its figures
  spread across the card, and puts the rate on a line of its own only when that line cannot fit.
  Whole figures and the weighed dish's left edge: the watcher, 15 Dec 2026 12:27, not an owner
  decision (A2075, #6150). The quantity before the name: owner, 16 Dec 2026 09:44, "Before the name
  (Recommended)".
- **Refunds (reopen a closed bill, the refund window, View payments, move a payment):**
  `mockups/2026-12-08-one-refund-window/` `1-closed` to `8-closed-underpaid`. Spec:
  `2026-12-08-one-refund-window-design.md` §4. Approved 8 Dec (the spec's Drawings note). Later words win: receipt numbers and quantities follow Formats, not the
  frames ("T-0412", "1 Croquetas"; its `NOTES.md`); the frames' "How to refund" is "Refund method"
  in English (owner, 12 Dec 2026), and stays «Cómo devolver» in Spanish. Set aside: `till/` `bg`; `till/` `bh`, Change how it was paid (owner, 8 Dec); `2-reopened` and `2b-reopened-unchanged`, replaced by `mockups/2026-12-24-a2369-close-button/` `2`, `2b` and `2c` (owner, 24 Dec 2026 15:59; A2369). On a cancelled bill, the last refund's result shows bold at the top
  of the next refund window, or of the payments list when several payments are left, until the
  next refund starts; other bills show no such line (the watcher, 17 Dec 2026 05:02, A1986, #6294;
  no frame).
  **Refund method, everywhere a refund asks how:** one Cash choice, listed first, then one choice for each card that can take money back, which only ever goes back to that card, then Outside Waitron («Fuera de Waitron»), for every payment and kept tip (every refund: owner, 26 Dec 2026, 12:54; last: the watcher; A2456). The receipt's own window does not offer it yet for a guest's payment. The choice
  already made follows the money that goes back first: Outside Waitron for a booking's payment,
  otherwise Cash, a card payment included (Outside Waitron first: the watcher, 26 Dec 2026, 13:55 and
  16:38; not an owner decision; the pictures the owner approved that day at 12:54 opened on Cash;
  A2395, #7439). Cash
  gives back the guests' own money first and a booking's payment last (the watcher, 25 Dec 2026,
  13:57; not an owner decision; A2395, #7242). On a reopened bill that is overpaid, Outside Waitron gives back a booking's payment first; otherwise the same money as Cash. When the ways would give back different people's money, each choice says whose under its name, at 14 px in the normal text colour: "Paid by guests" («Pagado por los comensales»), "Paid by Acme SL" («Pagado por Acme SL»), or "Paid by guests · Acme SL" for both, following the amount typed. The name is the invoice's customer, else the booking's contact; with neither it reads "Booking payment" («Pago de la reserva»). In Bills, "Paid by guests" also shows when every way gives back the guests' money and the bill holds a booking's payment (the names: owner, 27 Dec 2026, 00:57; the order: the watcher, 26 Dec 2026; Bills: the watcher, 27 Dec 2026, 16:24 and 19:12; the place: lane P's read; A2456). Outside Waitron is money the restaurant gives back without a till, such as from its
  bank, with no box to tick and no drawer opened (the name, the rule and no tick: owner, 25 Dec 2026,
  14:26 and 14:30; A2395, #7387). No way has a small grey sentence under it; only whose money it gives back, or the reason it cannot be used, stands there (owner, 26 Dec 2026, 12:54, for the first Refund
  window; every other one: the watcher, the same day). Refund beside one payment taken on the separate
  terminal still has one line below the choices while that card is chosen, "Next, refund it on the separate card terminal it was
  keyed on.", which also says that a PIN follows when one is needed (as built). A device that cannot give cash leaves Cash out, and still offers Outside Waitron. Only in the receipt's own window, when Cash was the only way, the red line says "This device cannot refund cash." («Este dispositivo no puede devolver en efectivo.»). A card is "Card
  ending 4242" («Tarjeta acabada en 4242»). Each choice shows "up to" what it can refund, never more
  than the amount typed. A single way is text. Each of these refund windows on the till has one
  field, **Amount to refund** («Importe a devolver»), already holding all that can go back, a
  payment's tip included; staff type a smaller amount over it. No window asks whether all or part
  goes back (owner, 27 Dec 2026, 00:57; A2456). Refund the difference gets the same field in a later
  step (the watcher, 27 Dec 2026, 01:40). The receipt's own window keeps Dishes and An amount until
  it goes. The button that opens the choice shows the whole amount overpaid or kept, less any part
  an advance holds on a closed bill (Overpaid bills); the choice's own main button shows what will
  really be refunded. For
  Outside Waitron it reads "Record €8.00 refunded" («Registrar 8,00 € devueltos»), because Waitron sends no money (lane P's
  read, not an owner decision; A2395, #7387). When that leaves part of an overpayment, a muted 14 px
  line centred in the foot, under the divider, says "€3.00 left to refund." («Quedan 3,00 € por
  devolver.»). For a kept tip it names only what the chosen way cannot give of the amount typed,
  because the rest stays as the tip. Its room is kept from the start, so the line never moves the
  keys when it comes or goes (lane P's reads, not an owner decision; A2456). No other sentence says
  that a PIN is needed; it is asked for
  after Refund. The overpaid window lists the amount, the choices with no heading above them (the
  group's name is spoken only), how the receipt goes (below), then the keypad; Cancel is at
  the left. When only part of a cash refund went through, its foot also says "Refunded €3.00 in
  cash." («Devueltos 3,00 € en efectivo.») (words: owner, 24 Dec 2026 10:24). The foot's order is that
  sentence, what is left, the red line, the buttons. On a short phone (390 x 640) the amount, the choices and the keys are 44 px tall and closer together, and so are the foot's buttons in a sheet; beside a payment those stay 52 px. A choice that says whose money it gives back is 54 px tall there, and taller when the name wraps. It goes down to 44 px, or to what its lines need, while Cash from shows, or when the window would otherwise hide part of the amount or the keys. The whole amount and the last row of keys show together when the window opens, also with Cash from. When a sheet also shows the payment it refunds, or asks how the receipt goes, the red line under Cash from may hide part of the last row until a drawer is chosen. A taller screen first uses smaller keys, 46 px, then closer rows: 8 px apart, or 4 px with Cash from. There the amount may go down to 44 px, and beside a payment so may the choices; a sheet's choices and the foot's buttons keep their full size. When Cash from goes, the window keeps its height and the keys stay where they are; the space stands above the keys in a sheet and above the amount beside a payment. Beside a payment on a short phone, the heading, who paid and the card reader button may be out of view; in Bills, a refusal that takes two lines may hide part of the field's label (lane P's reads, not an owner decision; A2456).
  In Bills the choice is its own step, a sheet on a phone and a window on a wide till: the way
  back at the top, "Refund method", "Refund · €5.00" in small grey under it, the amount, the choices
  with Cash from under Cash, the keypad, and Refund alone at the right of the foot. A payment's own
  Refund uses the same
  choices within that payment, so a card payment's also starts on Cash. A booking's payment's starts on Outside Waitron. Bookings' own windows on the Dashboard start where the money came in, and show no "up to", because only the whole amount can go back. A cash payment's offers Cash and Outside Waitron. Outside Waitron always needs Give cash refunds; the PIN window then says "Enter a PIN with Give cash refunds permission" (the right: the watcher; the sentence: lane P's read; A2456). A payment's window lists how it was made and what is left of it, with a Tip line only
  when some of a tip is left, then the reason, the choices with Cash from, how the receipt goes, the
  amount and the keypad. A tip goes back only with all that is left of the payment; an amount that
  would take part of the tip is refused under the field (lane P's reads, not an owner decision;
  A2456). On an overpaid bill that is
  not cancelled, a payment's "up to" in View payments is never more than what the bill is overpaid.
  On a reopened bill that is not overpaid, a booking's payment has no Refund; the rest of its row
  stays. The window names a booking's payment with the date it was paid, "Paid €10.00 · 15 Sep
  2026", and any other with its time (lane P's reads and lane C's, not owner decisions; A2395,
  #7242; the row without Refund: no frame). From a receipt, the choice
  is its own full-screen step: the way back at the top, "Refund · €20.00" under the title, and
  Refund across the foot's width. A closed bill's own receipt never gives back a booking's payment,
  nor, beside one, a guest's payment with its own receipt (the watcher, 26 Dec 2026, 17:08; not an
  owner decision; A2395, #7387). A refund still under way that you come back to draws the same
  choices, with "€17.00 refunded so far, of €20.00." above them. Its foot has Close at the left and
  Refund at the right, stacked on an upright phone with Close on top. What is left shows once: above the buttons when the
  chosen way cannot refund it all, otherwise only as the amount on Refund. A chosen card stays
  chosen until its refund has an answer; then Cash is chosen again when it is available. One Cash
  refund also covers the advance payments taken off the bill, however they were paid, and a
  booking's payment: the guests' own money goes back first and the booking's last, in one payout. A
  till with no drawer of its own shows **Cash from** («Origen del efectivo») while Cash is chosen, a
  booking's payment included, the same field as on the Dashboard (A closed bill's money): directly under Cash and above the next way. The drawer last used on that device starts chosen. The chosen drawer pays the
  whole amount and opens once; if its printer is switched off, it opens when the printer is switched
  on again. The list holds only drawers; money from anywhere else is Outside Waitron. When there is only one drawer, it starts chosen. The field does not show where no till uses a drawer, or when the cash given back never went into a drawer or a waiter's float (the watcher, 27 Dec 2026, 04:46 and 05:05; the single drawer: lane P's read; A2456). Refund with nothing chosen marks
  the field, moves to it and stays greyed until a choice is made. A drawer that has gone meanwhile
  empties the field, with "That drawer is unavailable." («Ese cajón no está disponible.») under it,
  and moves to it. After a cash refund that got no answer, the bill's window, the overpaid window
  and Refund the difference keep the drawer it was sent with; Refund the difference also keeps the way,
  Cash or Outside Waitron, and neither can be changed (#7439's review, not an owner decision; A2395). A till with its own drawer is not asked. (Owner, 26 Dec
  2026 10:04, "Land it, add Cash from (Recommended)"; a booking's payment: the watcher, 26 Dec 2026 17:39; the switched-off printer: the watcher, 26 Dec 2026 15:43; the greyed Refund: lane P's read; A2448, #7358.) A device whose profile may
  not open drawers is not asked and keeps the earlier limit (the watcher, 26 Dec 2026 11:34): when a
  card could be refunded in cash but the device has no drawer, Cash is greyed, with "This device has
  no cash drawer assigned." («Este dispositivo no tiene un cajón asignado.») under it, and the card
  is chosen. When part of what goes back was paid in cash, Cash can be pressed there, "up to" that part, and the rest stays open as a refund under way. When one card payment covers all of it, Cash is greyed. A booking's payment goes back in cash or Outside Waitron, however it was paid,
  never to a card. On such a device Cash is greyed for it too, with the same sentence, and Outside Waitron is chosen (greying Cash: the watcher, 27 Dec 2026, 06:35; A2456). Outside
  Waitron needs no drawer, and is offered on a device that takes no cash too (the two ways: owner, 25
  Dec 2026, 10:37 and 14:30; the rest: not an owner decision; A2395, #7387; no frame). On a refund you come back
  to, a card payment that SumUp already shows refunded is left out of the choices and of Cash's
  amount. When that covers all that is left,
  "SumUp shows €25.00 already refunded." stands in place of what is left; with no other way to
  refund, the foot has Close alone and "€0.00 refunded so far" is left out. Check again and Cancel
  this refund stay, with "Keeps what is already refunded; refunds no more." under Cancel this
  refund. (Lane P's read, not an owner decision; A1342, #7187.) When an advance has been refunded and its bill is reopened and not closed
  again, Finish and Stop here are left out, and "The bill is still open. The refund document has not
  been issued." («La cuenta sigue abierta. No se ha emitido el documento de devolución.») stands
  under Check again in the normal text colour (owner, 23 Dec 2026 21:13, "Land it when green
  (Recommended)"; its place is the watcher's; A2321, #6976). On a receipt the day close issued,
  Overpaid is the bill's whole excess, less any part an advance holds (Overpaid bills), and opens
  the overpaid window; when some came later it says "€7.00 overpaid: €5.00 when the day closed
  and €2.00 since." («7,00 € pagados de más: 5,00 € al cerrar el día y 2,00 € después.»), otherwise
  only the amount, "€5.00", at the right end of its row, level with the name. After that refund the receipt
  says "Refunded €7.00 in cash." above the choices, and a tip still held becomes the third choice,
  titled Tip. Until then the tip is a plain line under the choices, "Tip" under their names and
  "€3.00" under their amounts, and cannot be pressed (lane P's read, not an owner decision; A2542,
  #7548).
  Why Overpaid cannot be pressed, or why its window could not open, is the red line under the
  choices. While a card refund on the bill has no answer yet, "A card refund on this bill is still
  waiting for the card provider." («Una devolución con tarjeta de esta cuenta sigue esperando al
  proveedor de pagos.») is plain text there instead, with Check again in the foot. (The order and
  the breakdown: the watcher, 23 Dec 2026 05:20; greyed Cash on a refund you come back to: the
  watcher, 23 Dec 2026 10:53; the rest is from the plan and lane P's reads; not owner decisions;
  A2256, #6943.) Drawings:
  `~/waitron-campaign-h/receipts/a2256/revision-2/` `cash`, `card`, `only`, `overpaid`, `tip`,
  `finish` and `handed`; `failed` is set aside. (The amount alone
  on the button, Cash first and chosen for a guest's money, the card's limit with what is left, and only the card that
  holds the money: owner, 22 Dec 2026 17:13, "Yes, build it (Recommended)"; a card payment's own
  Refund starting on Cash: owner, 23 Dec 2026 11:35, "Land it (Recommended)". Find's sheet and
  window: the watcher, 23 Dec 2026 02:33. The rest is from the plan, lane H and lane P's reads, not
  owner decisions; A2256, #6893.)
  **How the corrected receipt goes:** when refunding the whole extra on a reopened bill will correct
  its receipt, and the device has no receipt printer or the last receipt was emailed, the overpaid
  window shows "Print receipt | Email receipt" («Imprimir ticket | Enviar por correo») between the
  ways to refund and the keypad. The same choice shows on a device with no receipt printer, or one
  that may not print, when the refund will issue a bill's first receipt; not when the bill has a
  full invoice, and not when its total is €0.00. It starts on Print, or on Email with the known
  address filled in. No reason is shown. "Email for the receipt" is required; on the first press an empty one turns red,
  and a wrong one also gets its red sentence. Both grey Refund until the address is valid. A device that may not
  print shows the address alone, with no star, and an empty one refunds. A full invoice's correction
  has the small heading "Invoice correction" («Corrección de factura») and Pay's words, "Print
  invoice | Email invoice" and "Email for the invoice". Where neither way works, a quiet line says
  so, "The receipt cannot be printed or emailed." or, for a full invoice, "This device cannot print
  the invoice correction, and it cannot be emailed.", and nothing repeats it after the refund.
  Nothing about a missing printer is said before the press. Refund gives the money back at the first
  press; if the receipt, corrected or first, was then neither printed nor emailed, the same Customer
  document window opens with a red line directly above Send by email naming the printer's fault:
  none assigned, none available, switched off, or could not print. On a device that may not print,
  that line is "The receipt cannot be printed or emailed." when a typed address could not be used,
  or "Receipt not sent" when the sheet never asked. After Send by email the window says "Sending the
  receipt.", then "Emailed to ana@example.com". A receipt nobody sends is listed under Alerts. When
  the box emailed an address that was not on screen, the refund's own sentence ends "The correction
  is being emailed to anna@example.com.", for a receipt and a full invoice alike; at the Counter the
  whole sentence stays over the new sale until staff close it. Held sideways, the whole address
  comes into view when the window opens on Email and when Email is chosen. (Drawings
  `~/waitron-campaign-l/receipts/a2011/drawings/` `d2-refund-*`: owner, 22 Dec 2026 08:52, "Yes,
  build them (Recommended)". Their red line before a press is not built: owner, 22 Dec 2026 08:53,
  "After a press (Recommended)". The money first, then the window about the printer: owner, 24 Dec
  2026 10:23, "Give it back, then say so (Recommended)". The rest is from the plan and lane P's
  reads, not owner decisions; A2011, #6981 and #7012.)
  **Somebody else refunding on the separate terminal:** while one person is at the separate
  terminal's step, anybody else who opens a refund of the same receipt or bill, on the till or the
  Dashboard, sees one line first in the window, above the choices or the amount, in the normal text
  colour and weight, with no icon: "Ana is already refunding €5.00 on the separate terminal." («Ana
  ya está devolviendo 5,00 € en el datáfono aparte.»). Nothing is turned off. The line is asked for
  when the window opens. On the till, a receipt's refund asks again when Refund method opens and
  when the receipt is read again, and a bill's own refund asks again after a refusal. In between it
  does not change by itself. The box forgets it when that person records the refund, goes back or
  closes the window, after 10 minutes, or at a restart. (The line, no lock and no polling: the
  watcher, 26 Dec 2026 09:35, 09:42 and 10:27; its look and place, and asking again after a refusal,
  lane P's reads; not an owner decision; A2446.)
  **Reader and printer on the Refund window:** Pay's reader-and-printer button stands at the right
  of the title, level with ✕ and 14 px from it at every width; on the refund of one payment, which
  has no ✕, it ends the title row, 6 px in from the text's right edge, as on Defer payment. It shows
  the crossed-out printer from the start when no receipt printer is assigned, and is off while the
  refund is sent. It opens Pay's own sheet over the window. However that sheet is closed, only it
  closes, and the amount, the way to refund and any choice and address still shown are kept. On a
  tablet or till, over the centred window, the sheet opens from the button and the whole screen is
  frosted; on the refund of one payment it stays in the order column. Once a printer is picked,
  "Print receipt | Email receipt" goes and the receipt prints, with nothing more said. The choice
  stays when the last receipt was emailed, or when Finish table has already issued the correction.
  What a sticker did shows at the top of the window; a refused sticker is the red line above Cancel
  and Refund. After Finish table, Print receipt, or Print invoice for a full invoice's correction,
  prints that document as the original on the printer picked, and no window opens. When a refund's
  document could not go, whether Finish table or the refund itself filed it, Customer document says
  "Receipt could not print", "Printing failed.", "Receipt not sent" or "Invoice correction not
  delivered" on one red line, and offers "Print on Bar printer" above Send by email, 8 px apart,
  while a printer can print. A correction's first paper from there is the original; later ones say
  DUPLICADO. Send by email is off while the print is being asked for. If the print is refused,
  "Printing failed." takes the red line's place above the buttons; there is never a second one. Once
  the print is taken, the red line and both buttons go, and the window says "Receipt printing", or
  "The original is waiting to print." for a full invoice. Once an email is asked for they go too,
  and the window says "Sending the receipt.", or "Sending the invoice.", then "Emailed to" and the
  address. (Drawings `~/waitron-campaign-l/receipts/a2011/drawings/` `d2-refund-*`: owner, 22 Dec
  2026 08:52, "Yes, build them (Recommended)". Picking a printer as built, and the first paper as
  the original: owner, 24 Dec 2026 10:26, "Original, land it (Recommended)". The rest is lane N's
  build and lane P's reads, not owner decisions; A2011, #7077.)
  **What a refund says when its window closes:** the refund's row in View payments says it, and an
  order still on screen, or Pay, shows no sentence (owner, 27 Dec 2026, 00:57; A2456). Only a card
  refund that is waiting, was refused or had already been made, and an email to an address staff had
  not seen, still show under Paid. Made beside a payment, a waiting refund shows only in its row. A
  cancelled bill keeps its bold line. Where the till has left the bill, at the Counter over the new
  sale and on the Tables screen when the refund itself finishes the table, the refund's own
  sentence, "Refunded €9.50 in cash." («Devueltos 9,50 € en efectivo.») or "Refunded €9.50 to the
  card." («Devueltos 9,50 € a la tarjeta.»), is the message at the top (which lines stay: the
  watcher, 27 Dec 2026, not an owner decision), which stays until staff close it with ✕ or a press
  on it, or until
  Pay or another Refund window opens. When Customer document opens, it is that window's first line,
  in the normal text colour, above the red line; when the list of bills still to refund, or the
  Finish sheet, comes back, it is the first line there. It names an email address only for a
  corrected receipt that the box
  sent to an address staff had not seen. (The words: owner, 24 Dec 2026 10:24, "Yes, but don't say
  hand it over in cash. Say refunded €9.50 in cash." Where they show: lane P's reads, not an owner
  decision; A2011, #7012.)
  **When the receipt already has another refund:** if somebody refunds the receipt while this window
  is open, Refund gives nothing back. The button stays busy while the window reads the receipt
  again, then one red line says "There is already another refund on this receipt. Yours was not
  made." («Ya hay otra devolución de este ticket. La tuya no se ha hecho.»), also when that refund
  is still under way. Refund stays on while the amount still fits. When it no longer fits, the
  amount's own red line follows and Refund is greyed; the amount left is not repeated otherwise. A
  dish no longer offered is unticked; with none left, the line stands alone and Refund is greyed.
  When something else changed, or the receipt cannot be read again, the line is "What can be
  refunded on this receipt changed since it was checked. Nothing has been refunded." Refund the rest
  says only the first of those two sentences. Once staff have confirmed a refund on the separate
  card terminal, a refused record never says that nothing was refunded: it gives the reason, then
  "The refund could not be recorded." («No se pudo registrar la devolución.»). That sentence stands
  alone when the people who can approve could not be read or this device could not save. Three
  reasons stand alone instead: "Can't be recorded: the box is waiting for its time to be
  confirmed.", that an earlier refund on the receipt still waits for the box's answer, and, for a
  failure with no known cause, "Request unsuccessful, please try again." When a record whose answer
  was lost is sent again, Send again stays while the box does not say whether it was recorded. If
  the box did not record it and the window cannot go back to the form, the result is titled
  "Refunded", without the green mark, with "The refund could not be recorded." as its large line in
  place of the amount and the reason on the red line. Cancel and refund gives its own reason
  instead: "The order is cancelled." or "Part of this order has already been refunded." (Only the
  first refund going out, the first line, Refund pressed again for a second one, and the separate
  terminal's sentence: owner, 25 Dec 2026 10:40, "Yes, land it (Recommended)". The rest is lane C's
  build and lane P's reads, not owner decisions; A2349, #7075.)
  Next works until its first press. Pressed with no dish ticked under Which dishes? (marked *, in
  the same small muted label as Why and Refund), it turns that label red, moves the cursor to the
  first tick and greys Next until a dish is ticked. Nothing is written under the list, and the
  ticks and the dishes' names stay as they are (Inputs / Fields, Required). Pay by items, in the
  older form, does the same with the name of its own list, "Items to pay for *". In full-screen
  Pay, where that name is hidden, the line above the dishes stands in for it: "Tap the dishes this
  guest is paying for *". "Choose dishes" works until its first press. Pressed with none picked,
  it turns that line red, moves the cursor to the first dish that can be picked, and is greyed
  until one is picked. (The grey Next: A2097, the watcher's clearance of 17 Dec 2026 22:15, #6396.
  No sentence: owner, 28 Dec 2026 09:54, "Yes, everywhere (Recommended)", A2565. That the list's
  name turns red, and full-screen Pay's line and button: lane P, the last two accepted by the
  watcher, 28 Dec 2026 14:40; not an owner decision; #7703.)
  While its table is open, a paid bill's ⋮ offers **Reopen bill** («Reabrir cuenta») as its last
  row, with no arrow, to someone with Take payments. It reopens the same bill at one press, with
  no question. For a bill of an earlier business day the PIN window opens, unless the person has
  Issue corrective receipts and invoices, and says "Reopen bill" above Who approves. The row is
  not shown on a bill whose receipt was corrected to €0.00, unless a payment on account still
  stands on it, nor on a bill once recorded as left unpaid. While the box answers, Finish table
  and the back arrow are pale and cannot be pressed, as while Print the bill waits; the bar along
  the bottom still works. Reopen bill is grey in the ⋮ menu meanwhile. `1-closed`'s button under
  the totals and its "Closed. Receipt … printed at" line are set aside, and so is the blue
  Reopened note of `2`, `2b` and `2c`. (Reopen, a discount and Refund after the meal, with no new
  button: owner, 26 Dec 2026 22:54. The menu row alone and no blue note: owner, 28 Dec 2026 16:32.
  The rest: lane C's build and lane P's reads, not owner decisions; A2531.)
- **Booking payments (recorded on the dashboard before the day, taken off the bill on the till):**
  `mockups/2026-12-07-booking-payments/index.html` `B1` to `B4-receipt` (dashboard) and `T1` to
  `T6-unsent` (till), with their `-es` frames; pictures in
  `~/waitron-campaign-l/receipts/adviser-advances/piece4-drawing/`. Plan:
  `docs/superpowers/plans/2026-12-05-adviser-advances-piece4.md`. Approved 7 Dec. Later words win, same answer: the date uses the
  browser's own box, the till says «Aplicar», Record a payment has no Receipt / Full invoice bar: "Full invoice instead" opens the company
  details in place (owner, 13 Dec, point 4, and 22 Dec;
  `~/waitron-campaign-l/receipts/a2011/drawings/` `d4-booking-*`), Pay is teal when nothing is unsent, and `B2b`'s refusal names €3,000.00. When the booking's payment is more than the bill, the till offers Keep the difference, Refund the difference and Stop. Refund the difference is drawn like the Keep step (T6), with the refund choices under its two rows, and Cash from under Cash as in the bill's own Refund; its main button reads "Refund €4.00" for Cash and "Record €4.00 refunded" for Outside Waitron. It then closes Pay. On a table's order, or a Counter order still open, nothing is said and the refund is the row in View payments; for a closed Counter order, or a bill opened from Bills, it is a message at the top. It may be used while another bill of the table is open (the watcher, 26 Dec 2026, 16:38). That these can be changed at any time: owner, 26 Dec 2026, 09:58; no sentence on the order: owner, 27 Dec 2026, 00:57; where the message at the top stays: the watcher, the same time; the step's look and words: lanes C and P, not an owner decision; no frame; A2395, #7439. Take off, Keep the difference and Refund the difference may first open the allergy window (the watcher, 26 Dec 2026, A2472; Refund the difference: A2395, not an owner decision; see "The allergy window").
- **No-show, Cancel, Refund… and Record a payment on a booking with a payment (dashboard):**
  `mockups/2026-12-20-bookings-deposit-dialogs/proposal/`, drawing 2, frames R1, P1, P2, P5 to P8,
  P10, P11, P14 and P15, with `money-buttons/` M1 to M3 and A1 for the buttons. Answered by the owner 20 Dec; the built look landed 21 Dec.
  Later words win: no Refund to card until A2178, no default kind, and Back in place of Cancel
  (owner, 20 Dec). R1's Receipt / Full invoice bar is replaced by Print receipt | Email receipt and
  "Full invoice instead" (owner, 22 Dec; pictures `d4-booking-*`). Refund…: frames P3, P4, P9, P12 and P13, with Back in place of Stop, the 480 px
  window, "used, kept or refunded", "Refund €40.00 to Ana López." (owner, 22 Dec) and the owner's
  words of 21 Dec 17:54 over the pictures (no Bills line); the built look landed 22 Dec. See
  Patterns, "A booking's payments (Dashboard)". For the refund
  steps, Record a payment, the bookings list and the bill's row, the drawings are
  `~/waitron-campaign-p/designs/a2402/round-3/pictures/` 1 to 13 and 15 to 18 (owner, 28 Dec 2026
  10:26); in 11, the 16 px above Outside Waitron and 8 px under it in Patterns win over the picture,
  and "Payment method" wins over "Where the money went" (owner, 28 Dec 2026 13:44). From
  `~/waitron-campaign-p/designs/a2402/round-2/`, only `1-cancel`, `4-no-show` and
  `11-drawer-did-not-open` stay, without the grey line about the corrected receipt (owner, 26 Dec
  13:55; A2402).
- **Bills' collection window (a bill left unpaid, a Counter bill issued and unpaid, Reopen
  bill):** `mockups/2026-12-07-a1914-reopen-left-unpaid/` R1, R1-es, R6, with R2, R1b and the
  Counter row `R2-counter-390-light` (pictures in `~/waitron-campaign-l/receipts/a1914/drawing/`).
  Spec: plan `docs/superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md` §4, §6. Approved 7 Dec; the Counter, 7 Dec. Later words win: the tiles read "Defer payment" and
  "Reopen bill", with no hints (owner, 7 Dec).
  On a bill the box closed unpaid at the day's end, the last tile is "Cancel bill" («Cancelar
  cuenta»), with the exit icon, at a table or on the Counter, while the bill holds no money, tips
  included, no dish is marked served and this box issued the receipt. "Reopen bill" is then left
  out, because the box refuses it while no dish is marked served. While a card payment on such a
  bill is unconfirmed, neither is shown. "Cancel bill" opens the Close without paying screen under
  the title "Cancel bill", with the red "Cancel A/1"; on a wide till it sits in the order column's
  place, as Pay does, and Back returns to the bill's window, or to the list when the box never
  answered the cancel. (A2397; no frame; lane P's read, and the watcher, 28 Dec 2026 01:27, for
  leaving out Reopen bill; not an owner decision.)
- **Bills' collection window, paying the bill (one Pay button; the connected reader):**
  `mockups/2026-12-08-collection-reader/proposed/` P0-window, P0-counter. Plan: `docs/superpowers/plans/2026-12-08-a1945-collection-window-reader.md`
  Task 0. Drawn to the owner's 8 Dec answers on where the Pay button goes and what it opens.
  Approved 9 Dec. Pay itself is the Payment entry's Pay: Whole bill, Split equally and An amount, the
  connected reader, Cash, Other card machine and a card tip. One Pay for tables and Bills: owner,
  21 Dec 2026 23:31 (A2229). Its Back reads "Back" (owner, 9 Dec 2026). P1, P2, P5 to P7, C3 and C4 in
  that folder no longer count. A Counter order gets the same choices as a table bill, set by the bill's state (owner, 9 Dec). Set
  aside: the window's Cash / Card on the terminal row and its terminal fields in A1914's R1, R1-es
  and R6; options A and C's other frames. Later words, as built in #5670: on a wide till, Pay opened
  from the window, each of its steps and Paid sit in the order column's place on the right (420 px,
  400 upright) in place of the window; a phone is unchanged. Items is greyed, with "Items is not available from Bills." («Artículos» no está disponible en «Cuentas».) in small muted text under the ways to pay, until Pay for items is built there. Split equally opens the table's own screens. The guest's share names the bill's table, or the bill's name when it has none. After a share, Paid offers **Next: Guest {n} · {amount}**, **Change the number of guests** and **Back to Bills**. After An amount, or a share received once its split is no longer open, Paid offers **Pay the rest · {amount}**, **Another amount** and **Back to Bills**. On Paid after a share, here and at a table, the way back shows its whole label, up to half the header. When a card for a guest's share, or for part of the bill, gets no answer, Pay stays full screen on a phone and in the order column's place on a wide till: that card's amount under To pay, its row with **Check again**, the red line and **Back**, with no ways to pay and no next guest. Once Pay is opened again, the rest can be paid. While a card with no answer covers everything still owed, To pay shows that amount, with no tip link and no ways to split (frame `2026-12-16-card-no-answer/4b`), from the moment the reader gives no answer. "Take another?" shows inside Pay, as at a table, and one press sends the charge. Cash with no reply, here, at a table and at the Counter, fills the phone's screen, or sits in the order column's place on a wide till: what the payment takes off the bill, the cash handed over and the change, the red line once, **Back** and **Check again**, with no reader row. The bill's total, what is paid and what is still to pay are hidden until the box answers, because they may be out of date (no frame; the watcher, 27 Dec 2026 12:19, A2514, #7517; not an owner decision). Lane E's choices, cleared by the watcher and landed by the owner 22 Dec 2026, "Land it (Recommended)" (A2229, #6819). When a card payment with no answer covers the whole amount, only the reader's button is live among the ways to pay, labelled **Check again**, with no card icon. That holds only while the reader may still answer. Once the reader gives up on a card that covers everything the bill owes, the waiter chooses on the same screen, at a table, at the Counter and in Bills, and nothing asks a second question. The card's row reads "No answer" («Sin respuesta») in amber, then "Last checked {time}." («Última comprobación: {time}.») on a grey line once it has been checked. **Check again** and **Count as paid** («Dar por pagado») sit side by side under it, 8 px apart, the same height, and together fill its width, each label on one line at normal text size. The ways to pay are live, and pressing one takes another payment; Charge shows the total with any tip entered, and one press sends that total to the reader. While a check runs, **Check again** shows its spinner, and Count as paid and the ways to pay are greyed; at the Counter, **Use a different reader** and **Enter tip** are not. While the choice is open, the red line above the ways to pay reads "The card of {amount} got no answer and may have gone through." («La tarjeta de {amount} no ha tenido respuesta y puede que se haya cobrado.»), the amount including any tip; a newer refusal takes its place. Counted as paid, the Paid screen shows no green tick: the amount "by card" is centred, with "Pending: no answer yet" («Pendiente: sin respuesta aún») in bold amber under it, "Last checked {time}." in grey once it has been checked, then the receipt line, and a Tip row when there is one. The foot holds the way back as the main button and **Check again**, full width, under it. The same screen shows at a table, at the Counter and in Bills, and the way back names the place. When another payment was taken instead, Paid keeps its green tick and says in bold amber "The earlier card payment of {amount} has no answer yet." («El pago anterior con tarjeta de {amount} aún no ha recibido respuesta.»), with the same **Check again**; with two such cards, each has its own under its line. A check that fails shows the red line above the buttons until the next press or the card's answer. The screen updates by itself when the reader answers. Charged, a counted card shows the ordinary Paid, with "Paid by" and the payment slip link where Waitron prints the slip. If the bill was also paid another way, the screen says "The earlier card payment of {amount} was successful." («El pago anterior con tarjeta de {amount} se ha realizado correctamente.»), with that card's tip under it, and shows Overpaid. Not charged, or charged for less, a counted card's Paid becomes "This bill" («Esta cuenta»), with what is still owed. A card not charged also has the red line above the buttons, "The earlier card payment of {amount} was declined." («Se ha rechazado el pago anterior con tarjeta de {amount}.»), followed by "{amount} is still owed." («Quedan {amount} por pagar.») when the amount owed is not the card's own or the card carried a tip; a card charged for less has the "was successful" sentence with the amount actually charged (frames `2026-12-16-card-no-answer/10` to `13`; owner, 17 Dec 2026 09:39; the late answers have no frame: owner, 21 Dec 2026 20:57, for their words, and 22:42, "Land it"; A2092, #6686); the Counter's totals show the card's amount under "Pending: no answer yet", in place of "Card payment in progress". A receipt that can be neither printed nor emailed does not stop Count as paid: the dashboard raises an alert, and the till shows no refusal (owner, 21 Dec 2026). A bill held only by such a card opens straight at Pay from Bills; where its window does open, Defer payment and Reopen bill stay greyed until the card is answered (frames `2026-12-16-card-no-answer/10`, `11`; owner, 17 Dec 2026 09:39; A2092, #6630). For a whole bill, selected dishes (Items), equal shares, an amount and a bill opened in the Counter's payment window, Check again asks the box what became of the first card payment and never charges the card again (A2092, #6333). When the box has no record of that payment, it blocks that request, so it can never charge the card later, and the red line above the ways to pay reads "Payment request failed." («La solicitud de pago ha fallado.»), with the ways to pay live again. The till's automatic check after a lost Charge does the same. A copied bill still waiting for staff's answer after an emergency switch or a restore stays unconfirmed, as does a missing payment at the direct Counter and in the older payment window (the words, owner, 22 Dec 2026 20:52; the rest, the watcher, 22 Dec 2026 17:03, not an owner decision; no frame; A2263, #6844). At the Counter, on a printed bill with no set menu, while a card payment waits for part of the bill, the order's totals show it as "Card payment in progress" («Pago con tarjeta en curso»), and **Cash** and **Card** («Efectivo», «Tarjeta»; Card opens the hand-keyed card form) take the rest from the order's own foot, with **Other card machine** («Otro datáfono») beside them where a card reader is connected. The foot's buttons and lines sit 12 px in from the column's sides, level with the totals, under the foot's divider. On the wide Counter the hand-keyed card form fills the order column, 12 px in from each side, its Tip field and keypad as wide as the fields and buttons below them. After a payment that leaves only the waiting card, the order stays open, and Pay's own line, "Payment taken. Give €40.00 in change." («Pago cobrado. Devuelve 40,00 € de cambio.»), or "Payment taken." («Pago cobrado.») for a card, shows in bold 16 px above the foot's buttons, level with their left edge and 12 px above them, until the next press. Until the reader gives up, Cash and the card buttons are then greyed with the shared button's unavailable state; a tap sends nothing and shows "A payment on this bill could not be confirmed and may have gone through." («Un pago de esta cuenta no se ha podido confirmar y puede que se haya cobrado.») in that line's place (A2092 PR A, #6417; the watcher, 18 Dec 2026 01:02, 01:38 and 02:09; not an owner decision). With a card reader connected, while a card waits for part of a printed bill, that card's row ("Card · {total}", "Waiting for the card provider", **Check again**) sits above the ways to pay, 12 px in from each side. **Enter tip** («Introducir propina»), frame 6's link, drawn as on Pay, opens the tip field and keypad for the reader's **Card** only; **Cash** never carries a tip (owner, 4 Dec 2026: "drop it. tips in waitron attract tax. tips in cash that nobody knows about don't", as relayed by the watcher, 18 Dec 2026 03:16). **Card** asks "A card payment is in progress on this bill. Take another?" in a box 12 px in from each side, with the waiting card's row and the red line above it, and **Take another** charges the free amount once. While the reader may still answer and the waiting card covers everything, Cash and Other card machine are greyed and the reader's **Card** reads **Check again** in the primary colour, as on Pay, and the row keeps no button of its own. When a reader's reply is lost, each waiting card shows its own row with its amount, the red line "This payment could not be confirmed and may have gone through." («Este pago no se ha podido confirmar y puede que se haya cobrado.») and its own **Check again**, with **Cancel** below; "Still to pay" is unchanged. When Check again finds the card taken and money is still owed, its row goes, the totals count it as Paid, and "Payment taken." («Pago cobrado.») shows above the ways to pay, which stay live, with Pay's **Print payment slip** («Imprimir justificante de pago») 12 px under it where the reader does not print its own slip. When it settles the bill, the Counter's Paid opens as after any reader payment, naming the reader when this till started that card and reading "Card" otherwise. When the card settled the bill but its receipt cannot be read, the totals show the whole bill paid with no "Still to pay", and the red line "Payment recorded. The receipt could not be loaded." («Pago registrado. No se pudo cargar el ticket.») sits above **Check again** («Comprobar de nuevo»), the foot's only button, which reads the receipt again and never asks about or charges the card. When the amount still owed cannot be read as a card starts, Retry after a decline included, the red line reads "Could not check what is still owed. Nothing was taken." («No se pudo comprobar el importe pendiente. No se ha cobrado nada.») above the ways to pay, and any waiting card's row stays as it was (A2092 PR B, #6456; the watcher, 18 Dec 2026 01:00, 01:02, 02:46, 03:16, 03:21 and 03:36, and 19 Dec 2026 20:16, 20:27, 20:49 and 22:48; not an owner decision). While the till asks, Pay stays on screen with a spinner
  inside Check again, and an automatic check on Items shows only the spinner and the amount. Stop,
  the reader's name, the card icon, the timer and "Tap or insert card…" show only while the reader
  is collecting a card. If the answer is still unknown, the red line says only what failed, and
  Check again stays (the watcher, 17 Dec 2026 00:50; the owner, "Land as it is (Recommended)", 17
  Dec 2026 09:54, A2092, #6263). While no newer refusal shows the red
  line reads "A payment on this bill could not be confirmed and may have gone through." until the reader answers, the box says it never received the payment, or the reader gives up on a card that covers everything the bill owes. From then the red line names the card and its amount (Count as paid, above). Only while the reader may still answer and its card covers everything the bill still owes are **Cash** and **Other card machine** greyed with the shared button's unavailable state, a tap sending nothing and showing that sentence; while it covers part, they take the rest (greying and explaining: owner, 10 Dec; only while it covers everything: owner, 16 Dec 2026 17:58, #6178, A2092, #6333; showing it after any other refusal: the branch's choice). The table's Pay does not repeat
  the sentence under the greyed Defer payment; in the window, Defer payment and Reopen bill are greyed while a card payment on that bill is unconfirmed, that sentence is the red line above the window's buttons, and the main button reads **Check again**, opening Pay to ask about the card (frame `2026-12-16-card-no-answer/4`; the watcher, 17 Dec 2026 12:36). **Exception, a restored card with no record at the card provider:** its row shows "No answer" in amber, "Restored bill" («Cuenta restaurada») on a grey line, and **Record confirmed outcome** («Registrar resultado confirmado»). The main button stays **Pay {amount}**; a press while the card has no outcome shows "A card payment on this bill has no outcome yet." on the red line. **Record confirmed outcome** opens a sheet with the Dashboard's outcome and note under a bold title, then a manager's PIN. **Continue** follows Required (Inputs), without the sentences. Cancel on the PIN step returns to the outcome and note, both still filled in. **Payment received** opens Paid when it issues a receipt, with **Receipt options** to print or email it. With no new receipt, a bill still open shows "The earlier card of {amount} was charged." in the window as Pay's information box, and a bill now closed shows "Payment received" («Pago recibido») as a `wt-toast` floating over the header; neither is ever red. **Payment not charged** returns to the window with the amount owed. Bills whose guests are still seated are listed too, only on a till and for a person that can take reader cards. A bill with no invoice number is named by its number at the table, "Bill 1", in the window and in the sheet. A card counted as paid, and a bill from an emergency switch, do not offer this, so the approved words "Counted as paid" («Dado por pagado») and frame `06` are not built (frames `01` to `05` and `07` to `10` in `~/waitron-campaign-i/a2023/drawings/`; the step and the words "Restored bill" and "Counted as paid", owner, 17 Dec 2026 22:35 and 22:36; leaving out counted cards and switched bills, and listing seated bills, the watcher, not owner decisions; A2023, #6699). After a decline, when the amount to pay
  changed, the button offers **Charge** with the new amount in place of **Try again**. When a
  card counted as paid is later declined, reopening the bill from Bills shows one red line
  above the buttons, unless payments taken after the decline already cover that card: in Pay, on
  **An amount** and on the Counter order, where it sits inside the foot, 12 px in from each side. It
  reads "The earlier card payment of {amount} was declined." («Se ha rechazado el pago anterior con
  tarjeta de {amount}.»), the amount including any tip, followed by "{amount} is still owed."
  («Quedan {amount} por pagar.») when the bill owes a different amount. Only the latest such card is
  named. Once shown, it stays while the bill still owes anything; any other red line in that place
  shows instead of it, and the Counter order hides it while Pay is open. In Bills, when the answer to **Check again** arrives after staff pressed **Back**, or **Check again** finds that the card has ended and the bill is settled or owes a different amount from the one its window showed, the till names that card, with its amount without any tip. A declined or failed card reads "The earlier card payment of {amount} was declined.": on the red line above the buttons while the bill's window is open, followed by "The bill changed while you were paying." when **Check again** itself finds a different amount owed; otherwise in the floating red box over the list. A payment received reads "The earlier card payment of {amount} was successful." («El pago anterior con tarjeta de {amount} se ha realizado correctamente.»): as Pay's information box in the window while the bill is still open, with no red line; otherwise as a `wt-toast` floating over the header. When **Check again** itself finds that the card settled the bill, the window closes with no message and the receipt is asked for. When it finds the bill settled by other payments, with that card not among them, the window closes, the receipt is asked for, and the list says "Payment not recorded: the bill changed while you were paying. Any charge made on the card terminal still stands." («Pago no registrado: la cuenta ha cambiado mientras cobrabas. Si ya se hizo un cobro en el datáfono, no se ha anulado.») in the floating red box above the bar, like the list's other refusals. An answer that arrives after **Back** is not shown if someone else has signed in, or another bill or Pay is open: a bill that still owes keeps its unanswered card line until the next check, or until the bill is read again and the box says how that card ended, and a settled bill's receipt is still asked for (no frame; the watcher, 22 Dec 2026 15:45, 15:50 and 16:11, after lane P's reads; not an owner decision; A2229). Frame 14's **Pay in parts** is
  replaced by the ways to split on the same screen (A2229) (frame `2026-12-16-card-no-answer/14`; owner, 17 Dec 2026 09:39; the words,
  owner, 21 Dec 2026 20:57; the debt named when it differs, and the Counter and set-menu orders: the
  watcher, 21 Dec 2026 07:18 and 17:14, not an owner decision; A2092, #6703).
- **Overpaid bills:** `mockups/2026-12-02-overpaid-bills-simpler/` `1-bill` to
  `4-move-last-dish` and `5b-handed-over`; Finish is `mockups/2026-12-20-keep-as-tip-always/`
  `1-finish`. Set aside: `5a-finish`, and `1-bill`'s small line under the two buttons (owner, 22 Dec
  2026).
  The Overpaid label is 22 px like its amount, and Total, Discount, Tip and Paid are 14, label and amount alike,
  where the frame draws them larger (owner, 20 Dec 2026, A1988-2).
  Spec: `2026-12-02-overpaid-bills-simpler-design.md` §12 and §13. Approved 2 Dec; §13, 20 Dec.
  Keep as tip stands beside Refund on every overpaid bill, open or closed again after a correction,
  cash or card, whether or not the venue takes tips, always for the whole amount (owner, 20 Dec
  2026); someone without Take payments sees Refund alone. So does everyone, on the till, on a
  **reopened** bill that already has its receipt, while the payments without their own receipt
  cannot cover the whole
  extra: the box refuses to keep as a tip what lies in a payment with its own receipt. Once that
  part is refunded, Keep as tip is there for the rest (owner, 25 Dec 2026, 10:37; A2353, #7142).
  When an advance holds part of a closed bill's extra, every place that names the bill's extra
  names the whole of it: the totals, the bill list and the ⋮ heading ("€9.00 overpaid", «9,00 € de
  más»; grey in the list, with no tick after it), Finish, Bills and the Dashboard. Only a
  receipt's Overpaid choice leaves the advance's part out. The bill list, the ⋮ heading and Finish
  say the same of a closed bill whose extra the day close set aside. For now Refund and Keep as
  tip offer only what the bill's other payments hold ("Refund €5.00", "Keep €5.00 as tip"), on the
  till too; with nothing there, neither shows, and no line says why. Both are to be offered for
  the whole extra (owner, 26 Dec 2026, 13:18; not built). (One figure everywhere, and no button
  for the advance's part yet: the watcher, 26 Dec 2026 09:48. No line: lane P's read 1. Not owner
  decisions. A2397, #7392.) On
  a bill the day close closed with its extra undecided, Keep as
  tip and the refunds are in Bills and in the Dashboard's View details; if another bill keeps its table open, the table shows that
  bill's Total, Paid and Overpaid with no Refund or Keep button (A2209, #6787; not an owner
  decision). A bill staff had reopened, which the day close closed again, keeps both buttons on
  the table (A2397, #7392; lane P's read 1, not an owner decision). In Finish a bill answered with
  Keep as tip reads "€4.00 kept as tip ✓"
  («4,00 € de propina ✓») each time the window opens, less any tip refunded from the same payment
  since it was kept, once that refund completes; with none left it reads "Paid ✓" («Pagada ✓»). A
  closed bill with nothing to settle in this window, because an advance holds all the extra that
  is left or the day close set it aside, is a row with that extra, "€17.00 overpaid" («17,00 € de
  más»), grey and with no tick, also when part of the extra was kept as a tip. It does not hold
  Finish table back: the extra stays in Bills and under Overpaid on the Dashboard (lane P's
  reads 1 and 2, not an owner decision; A2397, #7392). The
  sentence above the pair, in Finish and Handed over, says only what is overpaid. (The amount
  after a refund and the shorter sentence are not owner decisions; A2209, #6723. Refund with Keep as
  tip on a closed bill: owner, 22 Dec 2026 17:13; drawing `closed` in the Refunds entry's folder;
  A2256, #6943.)
  In Finish an open first bill that is exactly paid, with dishes and none in the basket, is a row
  above the paid ones, with no tick: "Receipt to print" («Ticket por imprimir»), or "Receipt to
  issue" («Ticket por emitir») when the receipt will not go to a printer; a full invoice says
  "Invoice to print" («Factura por imprimir») or "Invoice to issue" («Factura por emitir»). A reopened bill that is exactly paid is such a row too: "Corrected receipt to print" («Ticket corregido por imprimir») or "Corrected receipt to issue" («Ticket corregido por emitir»), and for a full invoice "Corrected invoice to print" («Factura corregida por imprimir») or "Corrected invoice to issue" («Factura corregida por emitir»). One with nothing to correct says "No changes" («Sin cambios») and files nothing. A device
  that may print but has no printer assigned still says "to print". The window opens for such bills
  only when no other bill still owes money; an overpaid bill beside them keeps its Refund and Keep
  as tip, and Finish table is grey until that is settled. Finish table closes them one at a time and
  sends each document as its bill says; meanwhile it keeps its colour, with its spinner, and Back
  and ✕ are greyed. If the box refuses one, it stops there: the red line above the buttons says why,
  and the bills already closed read "Paid ✓" («Pagada ✓»), under the ones still to close. Dishes not
  yet served are asked about only after the bills are closed, on the sheet in the Taking dishes off
  a bill entry, so a dish refunded there gives a corrected receipt as well. When documents cannot be
  printed or sent, every bill still closes and no Customer document window opens. Once the table has
  finished, one floating red box on the floor says "Receipt could not print." («No se pudo imprimir
  el ticket.»), or "Receipts could not print." («No se pudieron imprimir los tickets.») for more
  than one, then the reason when the till knows it. For a full invoice it says "Full invoice not delivered." («Factura completa no entregada.»), and for a corrected invoice "Invoice correction not delivered." («Corrección de factura no entregada.»), then its reason; when receipts failed too, they
  and their reason come first and the invoice's sentence stands alone. If the table stays open, the
  same words are the red line on its order. A receipt or invoice the box itself refuses to print, or
  does not answer for, has its bill's name instead and no reason: "4: Receipts could not print.", as
  in the Refusal line entry (A2384, #7168). (Frame `mockups/2026-12-24-a2369-close-button/`
  `5-finish-table`: owner, 24 Dec 2026 15:59, "Yes, as drawn (Recommended)"; with no printer, the same day, "Do as we do elsewhere, allow
  the user to proceed and add an alert." Closing every bill and saying so afterwards, with no window
  per bill: the watcher, 24 Dec 2026 16:30. Asking about the dishes last: the watcher, 25 Dec 2026
  02:19. The "to issue" words, "No changes", the spinner and the red box's words: lane P's reads; not owner decisions. A2369, #7162.)
  Set aside: `2-refund`, for `4-refund` in the Refunds entry.
  Sales & takings is `7-sales`, redrawn on 2 Dec 2026 after the owner asked for "one alert saying (n)
  overpaid bills" (built from it on the watcher's word, 23 Dec 2026 01:58, #6898), without its two
  notes: the owner deleted the sentences under Cash refunds for card payments and under the Overpaid
  table (23 Dec 2026 11:40, "Delete all"). The warning is `wt-banner tone="warning"` with medium
  corners, above the date chip: the shared triangle and amber words in place of the frame's round
  mark and dark words, with nothing in bold. While any of the bills is still open, the warning ends
  "Settle it in Bills on a till." («Resuélvela en Cuentas en una caja.»), or "Settle
  them in Bills on a till." («Resuélvelas en…») for several, as
  `7-sales` draws, because an open bill cannot be settled on the Dashboard. When every bill is
  closed it has no such sentence. (Alerts keep their instructions: owner, 15 Dec 2026. The sentence
  for an open bill: the watcher, 24 Dec 2026 19:05; in the banner as well as the bell: lane P's
  read; not owner decisions. A2313, #7157.) The same alert in the bell has the same words and Go to
  Sales & takings. It counts every unsettled bill in the venue whatever dates are chosen, the open
  bills that Bills on a till lists under Overpaid included, and leaves out the receipt sentence unless the
  day close issued the receipt of every one of them. The Overpaid table sits directly under the
  warning, above the date
  chip, and is the same on a day and on a range; it stays in place, with the dates it was read for,
  while new dates load, when they cannot be read, and while From is after To. Its drawings are
  `~/waitron-campaign-o/receipts/a2313/` `01` to `01e`, which replace `7-sales` for this table. Each
  bill is a link that opens it over the page, its name underlined in the link colour, with no › at
  the row's end. Its Status filter starts on Not settled each time the page opens or reloads; only
  the column choices are remembered. Not settled lists every unsettled bill, closed or still
  open, whatever dates are chosen. Kept as tip lists the bills of the chosen dates whose extra was
  kept, with who kept it and how much is still kept (€0.00 once it has all gone back), and names the
  dates: "Kept as tip · 22 – 23 Dec 2026". All lists both, with a total for each, never added
  together, and its Kept as tip total names the dates. A bill with money kept and more still waiting
  has a row for each. With none under the chosen filter it says "Nothing matches your search or
  filters."
  It wraps long names so
  the amount stays in view on a phone, keeps the day on one line, and is left out when none is
  waiting and none was kept on the chosen dates. On a phone its cells have 4 px at the sides, where
  the page's other tables have 12, and at every width a total's label runs across the empty columns
  beside it. When that label needs two lines, it breaks before its dates, which stay together. It
  has the same remembered column chooser as Tender by device: Day and Status can be hidden, Bill and
  Overpaid always show. (One list with a filter: owner, 23 Dec 2026 18:26, "Single list but with
  ability to change the filter". The list as drawn in `01`, `01c` and `01e`: owner, 23 Dec 2026
  19:15, "Yes, build it (Recommended)". The place, the dates and the separate totals: the watcher,
  18:26. Unsettled bills always listed, and always starting on Not settled: the watcher, 18:42. The
  empty sentence, `01b` and `01d`: lane P's reads. The 4 px and the running label: lane P's read 2.
  The unbroken dates: lane P's read 3. Not owner decisions. #7071.) A range has no cash refund line
  (the watcher, 23 Dec 2026 02:05 and, for the chooser, 03:31; not owner decisions).
  Tips by person: `~/waitron-campaign-p/designs/a793/round-2/` `day-*` and
  `~/waitron-campaign-p/designs/a793/` `month-*` (owner, 26 Dec 2026, A793, #7377); the rules are in
  Patterns, "Tables and their filters".
  A Refund button for overpaid money gives the amount only, "Refund €9.50" («Devolver 9,50 €»), on
  the bill's and the Counter's totals, in Finish and Handed over, in Bills, and on the
  Refund window's Overpaid choice, because the next screen asks cash or card (owner, 22 Dec 2026
  17:13; A2256, #6893 and #6943). On a cancelled bill,
  Paid, Overpaid, Refund, the ⋮ heading and the selected bill's row in the bill picker show the
  money received plus tips not yet given back; other cancelled bills in the picker show no amount.
  With only a tip left, the totals show Overpaid with View payments as the way to refund it; neither
  Refund nor Pay appears (the watcher, 17 Dec 2026 05:02, 05:27 and 06:14, A1986, #6294; no frame).
- **Check your times, clocking in and out, My hours, approving hours, drawer, float:** `till/`
  `ca`, `cb`, `cc`, `cd`, `ce` (`cc` 2's single break is out of date). Spec: till redesign
  §7.14–7.15. Approved 27 Nov. Set aside: `shots/mock-check-times.png` (25 Nov). The blind count
  (`cd` 2) and its recount draw the amount as An amount does (Patterns, "Number entry"), in place of
  `cd` 2's unboxed 44 px figure and 13 px label: the label, the figure (a grey "0.00" beside the €
  while empty) and the keypad in one centred column the keypad's width. On a phone held
  sideways the note is on the left, then the label and figure in a 308 px column beside the
  keypad, narrower on phones under about 620 px wide (256 px at 568) so the note stays readable (the
  watcher, 14 Dec 18:37 and 15 Dec 2026 01:20, not an owner decision; #6090).
  Cash in or out (`cd` 1), Take a float and Add to float (`ce` 1), Settle's count and recount (`ce` 3)
  and the amount left in the drawer (`cd` 3) draw it the same way. The frames' order stands: **Why**,
  the quick amounts, or "Same as the last close." and For the bank sit under the amount. `cd` 3's
  left-aligned field with a star and no keypad is set aside. On a phone held sideways the words, the
  amount and the keypad stand side by side. The words go in a row above the other two under 660 px
  wide on Cash in or out, Take a float and Add to float, and under 740 px on the amount left in the
  drawer; never on the counts. The last key row keeps 8 px under it when scrolled. Cash in and Cash
  out are equal halves side by side; when a word would not fit in its half, they stack at full width.
  On a phone held sideways, from 660 px wide, they always stand one above the other beside the
  amount, and at larger text the label and its tick shrink together to fit. A word never breaks
  (lane P's reads 1 and 2, 16 Dec 2026, not an owner decision; #6258). The float names the
  drawer as Cash in or out does, "Bar drawer" / «Cajón de Bar» (the look, the watcher, 15 Dec 2026
  11:57; the sideways layout, lane N's plan and lane P's read 1; the drawer's name, lane P's read 1,
  from `ce` 1 and 3; #6179). The slip printed when a drawer is closed starts its amounts with
  "Cash at the start" / «Efectivo al inicio», what the last close left in the drawer, or zero on a
  first close. With Cash sales, Cash refunds, Cash in and Cash out, all up to the final count, it
  adds up to Expected in drawer; cash that moves after the count shows only in "Cash moved after the
  count" (owner, 23 Dec 2026 18:13, "Land it (Recommended)"; no frame; #6962). Later words win for
  a question about a clock-out: `h1` and `h1b` in the folder named next (approved 11 Dec). There each question is one plain line, with no line under the title; the answer that
  changes a time is always **Fix my hours**, and a card with one answer draws it as the teal button.
  Each open question is its own card with its own buttons, in the order the events happened, on the
  till and in the dashboard's My hours (`h1c`, approved 11 Dec; #5932). A till use outside the
  clocked times has its own card, "Were you working when you used the till at 16:52?" / «¿Estabas
  trabajando cuando usaste la caja a las 16:52?», with no list of the day's times under it. A rota
  shift nobody clocked has a card laid out the same way, "Rota shift 17:00–23:30, no clock-in or
  clock-out." / «Turno del cuadrante 17:00–23:30, sin entrada ni salida.» (no frame; owner, 12 Dec). Its date is the calendar date the shift starts, in the business day format: a 00:30–03:00 shift starting on Fri 27 Nov is "FRI 27 NOV" / "VIE 27 NOV", "Rota shift 00:30–03:00, no clock-in or clock-out.", with no "(+1)" (the working-time record files a shift under its clock-in's date; the watcher, 14 Dec 2026 18:02, in lane I's questions, not an owner decision).
  Both answer **I wasn't working** (teal, on top) or **Fix my hours** under it. I wasn't working
  closes that one question, with no confirmation and no undo; it adds no time and shows on no
  manager screen, and Waitron does not ask about that till use again, nor about that rota shift
  while it keeps its times. When a card is answered, a card that moves up into its place, or a new
  card that appears there, ignores a press that began in its first 800 ms there and looks the same
  throughout, so a quick double tap never answers a second question (`h1c`'s notes, "Two
  questions, two answers").
  They also win for
  when Check your times appears and for the menu's count: `mockups/2026-12-09-check-your-times/`
  `h4`, `h4b`, `h4d`, `h5` (A1979, approved 11 Dec). It opens when the person presses Clock in with
  questions open, never at sign-in. Answer later clocks them in, and the questions come back at the
  next clock-in. For the ☰ menu's own look, see its entry, not these frames; the count sits on the
  person's row and on My hours inside You (A2010), not where `h4b` and `h4d` draw it. Signing in while clocked out: `h8` in the same folder (A1979, approved 11 Dec; owner, 10 Dec 2026: "i think "not now" will probably result in the "used a till" entry. but "i'm not working" should prevent that"; #6002), for the prompt's foot only. When the till has read that the person is clocked out with no clock-in yet today, and the sign-in has not already been counted as till use, the prompt offers **Clock in · {time}** and under it **I'm not working** / **No estoy trabajando**, in Not now's place and look. I'm not working opens the till without clocking in, and that sign-in never shows as Till used, so it raises no "Were you working…?" question. **Not now** / **Ahora no** stays for End break, while the clock state cannot be read, and for a sign-in already counted as till use; it counts the sign-in as till use, as before. The prompt's foot line runs the full width of the screen, and from 432 px wide its buttons sit in a centred 400 px column (`h8`). The greeting above the foot is `p3` (`mockups/2026-12-09-calmer-phone-till/`, approved 10 Dec; built in #6320): "Hello, {first name}", or "Welcome back, {first name}" when ending a break, in bold, over one rounded card with the shift's or the break's start, with no initials and no repeated clock status. Somebody on several departments' tips lists, when today's rota does not say where they work, is asked Department in place of that card: one `wt-choice-tile` row each, then Both or All. Their last answer is already chosen; with none, or one that no longer fits their lists, nothing is, and Clock in waits. Drawings: lane P's `~/waitron-campaign-p/designs/a793/round-2/` `clock-rota`, `clock-ask`, `you`, `you-change`. Owner, 26 Dec 2026, 13:42, "yes build it" (A793, #7415). Not owner decisions, lane P's: the page's width, the refusal on it, and Department's place in the signed-in menu. My hours' day is `h3` in the same folder (approved 11 Dec), in place of the day in the 27 Nov frames. While a question about a day is open, My hours on the till opens on that day, and its back arrow goes to the week. The day keeps its rows in time order, as `h3`, and each question sits inside the row of the event it is about: the same sentence as its Check your times card (a manager's proposal without its date, which the day's title shows) and the same two answers, stacked full width at 52 px with the teal one on top, under the row's time (`h4f` in the same folder, approved 11 Dec; owner, 10 Dec 2026, the folder's notes, "One question per event"; #5954). Waitron's clock-out question is in the Clocked out row, a missing clock-out in the Clocked in row, and a manager's proposal in the row of the earliest recorded time it changes (a break's end counting as its break's row), with no status line of its own while it is asked (no frame; lane P, #5954). A till use outside the clocked times is a row of its own, **Till used** / **Caja usada** with its time, in time order. A question about nothing the day records (a rota shift nobody clocked, at the shift's start; a proposal that only adds times, or other missing times, after the rows) is a row with no visible label, its sentence starting where a label would, and a label hidden on screen naming it for screen readers: "Rota shift" / "Turno del cuadrante", "A manager proposed a change" / "Un responsable ha propuesto un cambio", or "Time" / "Hora" (no frame; lane P, #5954). While any question is open the day has no Fix my hours in its foot, though Retry read and Retry response stay; once none is left it is `h3` again, with Fix my hours in its foot. The Dashboard's My hours keeps its own question strip and passes no questions to the day. From 800 px wide the week and month take the day's rounded group (no frame in that folder; owner, 12 Dec 2026); below that, `cb` still shows the week. Fix my hours is `h2a`, `h2d`, `h2`, `h2e`, `h6` and `h7` there (same approval), replacing `cb` 3's full screen and its "Which time" picker. `h2b-add-break-1` to `-4` there add its Add a break (owner, 12 Dec 2026), and win where the older frames show no Add a break; the two refusal sentences in that drawing's README are out of date. It is a `wt-dialog` holding the day's recorded times, filled in, with an empty clock-out for a shift that has none; then "Worked would be …" in full words, then Why. The day's rota shifts are pills just above the times ("Rota 17:00–23:30"), in time order and one under the other when they do not fit, with fixed-width digits. Each fills the clock-in and clock-out of the clocked shift nearest its own times, is pressed while both match, and on a second tap puts back the times the window opened with. A rota shift whose nearest clocked shift already belongs to a closer rota shift has no pill; a day with no recorded times shows every pill. A shift ending after midnight reads "20:00–00:30 (+1)". Break start and Break end sit side by side from 800 px wide and one under the other below that. Add a break, a text button in the link colour, is at the left under each shift's Clocked out once the shift has both times. It puts an empty Break start and Break end before that Clocked out, both required, with the cursor in Break start and a grey Remove added break under them at the right; only a break added in the window has Remove, and it stays where it was added, whatever its time. "Worked would be …" counts it once both times are in. A recorded break that was never ended has an empty Break end with no star; left empty, the break runs to the clock-out (no frame; the watcher, 12 Dec 2026). A manager's Edit window on the same day shows an empty Break ended, with no star, between that break start and the clock-out; it may stay empty, and it has no Remove added break (no frame; the watcher, 13 Dec 2026). There is no date field: a changed time earlier than its shift's clock-in is on the next day, and a time on another day than the window's shows that day under it, muted, in the business day format, starting under the time's first digit. When two shifts overlap, the refusal is under the time the person typed: "The clock-out must be before the next clock-in." under a clock-out, "This shift overlaps another shift." under a clock-in, and under the later shift's clock-in when they typed both or neither. Send for approval is in the primary's pale disabled colour until Why is filled and a time changes or an added break has a time; while it is being sent it keeps its full colour, with the spinner. Below 800 px the buttons stack, Cancel above Send for approval. It opens from My hours' day and from a card about Waitron's clock-out or a missing clock-out. From a card about a rota shift nobody clocked, it opens the same whole day: the day's recorded times, with an empty Clocked in and Clocked out for that shift in its place by time (after a shift clocked in before the rota shift starts, before one clocked in after it), drawn like any other shift, with no label of its own. Only that shift's Rota pill shows; it fills those two times alone. Send for approval also waits until both are typed (no frame: h2a's window with the shift's times empty; change 4 of the A1979 plan, cleared by the watcher 12 Dec 2026; #6041). A rota shift starting after midnight but before the business day starts opens the whole day of the calendar date it starts, the same date its card shows (a 00:30 shift starting on Fri 27 Nov opens "Fix my hours · Fri 27 Nov", its empty pair placed among that day's recorded times by time; the watcher, 14 Dec 2026 18:02, not an owner decision). While that question is open, My hours on the till opens on that same date and draws the question in that day at the shift's start, in its card's words, with no "(+1)" (the watcher, 14 Dec 2026 18:31, not an owner decision). When one of a rota shift's times is already sent for approval, the window shows only the other, empty, in its place by time; the Rota pill fills that one time and is pressed while it matches, Send for approval waits until it is typed, and there is no "Worked would be …" (no frame; A2054; the lone time kept by the watcher, 14 Dec 2026 18:31, not an owner decision). For a rota shift starting after midnight but before the business day starts, a clock-in from the time the business day starts until midnight is on the evening before, the start of that business day, and shows that date under it, muted (23:50 for a 00:30 shift on Thu 26 Nov shows "Wed 25 Nov" / «mié 25 nov»); an earlier time is on the window's date. The shift counts on the date of its clock-in, the evening before: the waiting request shows on both dates (23:50 · 03:00 (+1) on the first, 23:50 (-1) · 03:00 on the second), and once approved the first date counts the shift's time and the second shows its clock-out. "Worked would be …" counts every shift the window shows (3 hours and 10 minutes for 23:50 to 03:00). A manager's Change of such a request may keep its exact earlier clock-in, but not set a new earlier one, which is refused under its Date field: "This clock-in isn't on the work date." / «Esta entrada no es de la fecha de la jornada.» (no frame; A2054, #6308; the watcher, 17 Dec 2026 07:49, 07:53, 08:02, 08:07 and 08:17, in lane I's questions, not an owner decision). Any other card missing a clock-in still opens a window for those times alone, with date fields.
  From a till-use card it opens as `h2f` to `h2i` in the same folder (owner, 10 Dec 2026; approved 11 Dec 2026 as above; #5984).
  - **At the top:** the **Till used** / **Caja usada** row, drawn as My hours' row with no panel and held there while the window scrolls.
  - **The choices:** only those that fit the day's recorded shifts, each a `wt-choice-tile size="row"` with no icon, the time it would change at the end of its line, and the › after it, as the frames draw it (owner, 14 Dec 2026, A2052). The frames' larger time is not drawn: the shared row's value keeps its own size. Before a shift: **Change clock-in** / **Cambiar entrada** under the shift's label ("Shift 17:10–21:20" / «Turno 17:10–21:20»), then **Add a separate shift** / **Añadir un turno aparte**. After a shift: **Change clock-out** / **Cambiar salida**, then **Add a separate shift**. Between two shifts: each shift named over its one choice (the earlier one's clock-out, the later one's clock-in), then **Add a separate shift**. No shift that day: **Add a shift** alone, with no label (no frame). The choices are disabled while a request is being sent. Cancel is alone in the foot.
  - **The time step** (`h2g`, `h2h`): a choice opens it with the back arrow before the title (Pop-ups, sheets and dialogs, "A window's further step"). It shows the shift's label and the one time it changes, or both times under "Separate shift" / «Turno aparte» for a new shift; then "Worked would be …" and Why, as in the whole-day window. Send for approval also waits until every time shown is typed.
  - **Refusals:** a refusal about a time the step hides shows under the time it asks for: a new shift's clock-in after midnight, "A new shift can't start after midnight." / «Un turno nuevo no puede empezar después de medianoche.»; a time past the day after the work date, "A time can't be later than the day after the work date." / «Una hora no puede ser posterior al día siguiente a la jornada.»
  - **After sending:** Send for approval answers the till-use question. Its card leaves Check your times, its row and question leave My hours, the count on the person's row and on My hours drops by one, and the change shows on My hours as today's waiting card (`h4g`). A manager's refusal brings the question back with its card, row and count; approval keeps it answered, even when the approved times do not cover the till use (lane P read 8).
  - **Department, only in a venue with several departments:** when somebody on several departments' tips lists adds a shift the rota does not cover, Fix my hours asks Department («Departamento») above the times: one `wt-choice-tile` row each, then Both («Ambos») or, with three or more, All («Todos»). Nothing is chosen at first, and Send for approval waits. On a day with a rota shift, the question waits for the clock-in. The manager's card shows the answer after the clock-in: "Clock-in **10:00** · Deli". In the manager's window each finished or requested shift has a Department field under its times, which takes several, and "Add a change of department" («Añadir un cambio de departamento») for a change from a certain time; an added shift has both once Clocked in is typed. The field's text is the size of the times. A requested shift starts with the person's answer and, after a disagreement, with the departments on the manager's last proposal; an added one starts with the rota's department, otherwise every list the person is on, and is empty for somebody on none. If a department is not available on the shift's trading day, the field starts as on an added shift. A field nobody touched may stay empty, and only a shift whose departments were edited can turn red: its star shows once they are edited, an empty Department has no message (Required), and a time outside the shift has one. When only the departments of a clocked shift change, there is no Why, the button says "Save", and nothing is sent to the person. When times change too, the button is "Save and send to {name}": a clocked shift's departments are saved at once and the times wait for the person; a requested or added shift's departments wait with its times. Drawings: lane P's `~/waitron-campaign-p/designs/a793/round-2/` `hours-own`, `hours`, `hours-change`. Owner, 26 Dec 2026, 13:42, "yes build it" (A793). Not owner decisions: the person's answer kept when a manager edits, and the same field on requested and added shifts (the watcher, 27 Dec 2026, 00:58); an added shift's start, and a disagreement opening with what is saved (the watcher, 27 Dec 2026, 01:51); the field waiting for Clocked in; the wait on a rota day; several departments joined by commas; the words of the red messages.
- **Floor jobs list (a frame only where one is named):** with one zone chosen, the jobs for that zone: what
  to collect from each station, then the other jobs (taking an order, clearing a table), under the
  heading Jobs only when another section is above them (owner, A1975, frame `f4`, 10 Dec 2026); with one station
  chosen, what to collect from that station as one list ordered by lateness, not grouped by zone.
  Owner, 6 Dec. A counter shows
  only its own alerts, on the late order's row and as its dot in the zone list and on its All
  zones row (A1988 §3, approved 9 Dec); with one zone chosen, nothing from another zone shows
  (Patterns, "Lateness on the till's floor").
  - **One row per table** (owner, 9 Dec 2026, "don't show multiple alerts for the same table"; frames
    `a1`, `a1b`, `a2b`; #6029). Under Jobs a table, or a joined party once, has one row: its name,
    then its most urgent job in the map's order. When several tables of a party share that job, the
    one that has waited longest gives the minutes. Calling, Allergy alert, Order
    waiting, Waiting for payment and Being paid online always show in words, with their button if they
    have one, under the main job when another leads, so such a row is taller (owner, 24
    Dec 2026, "One row, land it (Recommended)"; #7019; Answering a guest's call). Its other jobs that
    have an icon, Held and Not sent, are small grey icons at the row's end and add no height.
    A row led by a receipt or invoice to correct has the solid amber edge and no minutes; when
    another job leads, it is a small grey receipt at the row's end, the same icon as Wants to pay,
    drawn once when both apply. The row names no total, bill number, person or zone, with one zone
    chosen, and no guests. A late or
    forgotten row names its dish's course first ("Mains · Late 12 min"). A row's buttons sit under its
    words. To collect stays its own section, by station; a table with dishes to collect also has a row
    under Jobs when it has another job. Somebody else's order while it is being taken shows no Not
    sent, and the table opens as usual (The unsent pencil on the floor map).
  - **What counts as free:** "2 tables free" counts and lists only tables with no move waiting. A
    table that needs moving is left out, because the box will not seat anyone there until it is
    marked moved or left where it is. It shows once, as its "Move the table" row; tapping the row
    opens "D7 needs moving" with Cancel, plus Leave it here and Mark moved for someone who may change
    today's floor (watcher, 16 Dec 2026 07:08 and 10:30, A1974; not an owner decision; #6242).
  - **Spanish jobs are infinitives:** «Recoger la mesa», «Mover la mesa» (owner, 10 Dec 2026; #6238).
  - **One exception:** a due booking on a table with another job keeps a row of its own, "Booking due
    at 21:00" («Reserva a las 21:00») with Move the booking under it, below every other job, naming no
    guest (owner, 14 Dec 2026; frame `q6b`).
  - A long table name wraps inside a name column no wider than a third of the list; while it is
    listed, every row's words start further right (no frame; kept as built by the watcher, 14 Dec 2026,
    #6029).
  - A table's row, its To collect row, its map table and its tray entry, tapped or held then **Open the
    order**, open the signed-in person's unsent dishes whenever the table's row shows Not sent, as its
    job or as its icon, at every width. A To collect row carries no Not sent mark. Kiosks and kitchen
    displays open the table as usual (watcher, 14 Dec 2026, from the owner's 9 Dec "it shouldn't be
    like using two different UIs"; not an owner decision; #6029).
- **A guest's order that waits for a waiter:** `first-order`, `large-order`, and the bar's pictures
  `k2360-counter` and `k2360-phone` (A2360, #7272; owner, 24 Dec 2026 13:48: "It shouldn't open a
  modal over what a waiter is doing. instead it should add an alert bar to the top so they see it
  the next time they look at their phone (a buzz and a beep would be good too)" and "we should have
  an assigned device for it to go to, eg a counter"; drawings and the 90 seconds approved 24 Dec
  2026 14:29, "Yes, with the 90 seconds (Recommended)"). No guest can send one yet. It covers the
  first order a guest sends at a table no waiter has seated, an order from a phone that scans once
  the party has paid but is still waiting for food (the watcher, 27 Dec 2026 13:26; not an owner
  decision), and any order that takes the table past its limit of items or money in ten minutes.
  What the guest sees is "An order that waits for a waiter, on the guest's phone".
  - **The bar:** a line of the till's notice strip in amber with the warning triangle: "Terrace ·
    Table 12 · Order waiting" («Terraza · Mesa 12 · Pedido pendiente») and **Review** («Revisar»),
    which goes under the words when it does not fit beside them. It shows whichever room is open and
    pushes the page down. An open window or menu sheet stays in front of it. It has no ✕ and stays
    until the order is answered, taken back or its guest's visit ends. It gives no waiting time.
  - **Where it shows:** at once on the room's assigned device; after 90 seconds unanswered, or with
    no device assigned, on every open till serving that room. The device is chosen on the Dashboard
    ("Table QR codes"); Any till assigns none, so the order waits the 90 seconds.
  - **With other notices:** a red box warning keeps its own line above the bar, and neither hides
    the other. The oldest waiting order comes first; further orders are behind "+N", each with its
    own Review. An amber or blue box notice has its own line under them, with its own "+N".
  - **When it moves the page:** it appears, goes or changes height only when no finger is on the
    screen, and presses do nothing for 400 ms after, except in an open window, on an amount's keypad
    or in a text field. While someone is typing a PIN it does not change at all.
  - **On the PIN screen** of the assigned device it says only "Table 12 is waiting" («Mesa 12 está
    esperando»), with Review, and still beeps. No dishes, room, guests or amounts. On the names page
    it is the first thing, edge to edge, above the device's name, and it scrolls with a long list of
    names; the box's other notices stay under the names. Where the PIN is typed it is 44 px tall, in
    the space for notices above the keys, so the keys never move. Review is remembered while the
    person picks a name and types the PIN, and then the window opens if exactly one waiting order
    has that table's name. Signing in without Review opens nothing.
  - **Sound:** a short beep and a buzz on arrival, then every 20 seconds until answered, whatever
    "Vibrate on button press" says, and also while the box cannot be reached. A device that cannot
    buzz only beeps. A page nobody has touched since it loaded may stay silent until the first
    press.
  - **On the floor,** every till that takes orders in that zone shows Order waiting in the table's
    one row in the jobs list, "Order waiting · 2 min" («Pedido pendiente · 2 min») with the minutes
    in amber and Review under it; under a table's other job it is a second line of the same row. The
    table on the map turns amber with the same words, and so does its zone's dot. All zones gives
    the words with no minutes. It adds no strip to the table's order or its menu.
  - **The window** opens only from Review. A press outside it or Escape closes it without answering,
    and the bar stays. It closes everywhere once somebody answers or the guest takes the order back.
    The next order never opens by itself. A press in it within 800 ms of it opening does nothing.
    While the till waits for the box's answer, Close («Cerrar») takes Decline's place. After Accept,
    Accept keeps its label with the small spinner; after Decline, Accept is greyed. Close or Escape
    hides the window and the answer still goes; a press outside does nothing. The bar stays until
    the order is answered, and Review opens the window again. If the answer fails after the window
    has closed, the floating red box says so, with the table's name first: "Table 12 · Order not
    sent. The guest has not chosen a bill." The next press of Accept, Decline or Allow online orders
    clears that box.
  - **What it shows:** the table as title; the zone and guests as its grey subtitle; the reason in
    16 px bold; "Allergic to: milk" («Alergia a: leche») in bold red, only when the guest gave an
    allergy; a line; the dishes, each with its amount in bold in a column before its name, as
    `first-order` draws it (an exception to "the amount after the name"), its size with its name,
    its extras and then its options in grey under it, "Contains: milk" («Contiene: leche») in bold
    red under a dish that declares one of the guest's allergies, and its price at the right; a line;
    "This order" («Este pedido») and its amount in 18 px bold; a line; the buttons. The window grows
    to the shared dialog's full height. After that only the dishes scroll, and while more are below,
    the last one showing is visibly cut.
  - **The reasons:** "First online order" («Primer pedido en línea»); "Order at a table that has
    paid" («Pedido en una mesa ya pagada»; the watcher, 27 Dec 2026 14:19, lane P's words; not an
    owner decision); "39 items sent in 10 minutes, 8 more now" («39 artículos enviados en 10
    minutos, 8 más ahora»), or "48 items in this order" («48 artículos en este pedido») when nothing
    came before; the same with amounts for the money limit. Two reasons are two lines.
  - **Buttons:** Decline («Rechazar») outlined at the left edge, Accept («Aceptar») teal at the
    right, 52 px. Where the table pays later, Accept puts a first order, or an order at a table that
    has paid, on the table's only open bill, and opens one without a name when none is open. With
    several open it is refused: "Order not sent. The guest has not chosen a bill." (the watcher, 27
    Dec 2026 13:54). Where guests pay before the kitchen cooks, the order keeps its own bill (the
    watcher, 28 Dec 2026 00:20). Neither is an owner decision. A failed answer is the red line above
    the total. When the order can no longer be accepted, the window stays with the reason and only
    Close until the person closes it.
  - **After Decline** no phone can order at that table until a waiter seats it or chooses "Allow
    online orders" («Permitir pedidos en línea»), the first row under the main button in the menu
    that opens when the table is held. On a table with guests the row has the undo arrow
    (`menu-undo`), never a tick, which means chosen; on a free table it has no icon, like the rows
    under it. The table is not a job and counts as free when it is free.
  - **Not owner decisions:** red and amber together, the PIN screen and the 20 seconds, the watcher,
    24 Dec 2026 14:04 and 14:05; no job for a declined table, its place in the menu, closing the
    window without answering and keeping a refused order's reason, the watcher, 24 Dec 2026 23:32;
    reminders while the box cannot be reached, 26 Dec 2026 03:17, Close while waiting, 04:04, and
    the spinner and the red box, 04:21, the watcher; the amber, the order of lines, the 400 ms, no
    change while a PIN is typed, the row's icon and clearing the red box, lane P's reads.
- **A guest's order that waits for payment, on the till:** `~/waitron-campaign-p/designs/a2375/`
  frames 11 to 13, without their "until 14:32" and "0 items" (A2375, #7444). No guest can send one
  yet. It is an accepted order in a room that pays first, not yet paid.
  - **In the jobs list** its table, or a joined party once with its joined name, has a row with a
    grey edge after every other job: "Waiting for payment" («Pendiente de pago»), or "Being paid
    online" («Pago en línea en curso») while a guest of that party pays. It has no button, sound,
    minutes or mark. Under another job it is a second line of the same row. None of the party's
    tables is counted in "tables seated, nothing needed" or gets the "Take the order" warning.
  - **On a card** the words take the place of "Nothing needed", in the same grey without the tick,
    under any badge, and "0 items" is left out. The map does not change.
  - **Inside the table** the dishes are drawn as saved dishes under "Waiting for payment" and cannot
    be changed, with nothing below them when the bill is empty. There is no "Finish table" while an
    order waits.
  - **Pay:** when the bill on screen owes nothing (one whose dishes are newer than its total, or
    whose total could not be read, counts as owing), one order waits and no new dish is unsent, the
    bar's filled Pay is that order's, "Pay €34.50", beside a grey Send. Otherwise, and while the bar
    shows the buttons that close a bill with nothing left to pay, each order has its own outlined
    Pay with its amount under its dishes, and the bar serves the bill and the new dishes. Pay shows
    its spinner while the box answers, puts exactly those dishes on a bill and opens Pay for that bill alone. The box checks the order first. When the dishes, their amounts, their prices and the total are the same, and no guest's allergy is newly touched, Pay simply opens; a dish, option or extra renamed at the same price changes nothing. Otherwise Pay does not open: the order waits for a waiter again, and the window of "A guest's order that waits for a waiter" opens with the dishes that are left and the new total. Its reason is "No longer available" («Ya no está disponible», or «Ya no están disponibles» for more than one; one weighed dish is one) in bold, with the dishes that went under it, as "Octopus (Large) × 2" or "Hake 200 g"; or, when none went, "The total has changed to €36.50." («El total ha cambiado a 36,50 €.») in bold, or "This order changed." («El pedido ha cambiado.») in bold when the total is the same. A set menu goes whole, under its own name. A weighed dish's amount has its unit, "200 g", in the window and under "Waiting for payment". The bar, its 90 seconds and its minutes count from that moment. After Accept the order waits for payment again, with its Pay and the new amount. When no dish is left, or only free ones are, the order closes and no window opens: the table's order shows "Order not sent" («Pedido no enviado») in bold at its top, then "No longer available" and the dishes, and there is no Pay when the table has no other bill. When a dish now declares an allergen that a guest gave and was not warned about, the order closes too: under "Order not sent" come that dish and "Contains: milk" («Contiene: leche») in bold red. Staff never accept that for the guest. The table's other bills do not change. When staff cancel a phone's payment before any money was taken, dishes that have gone come off that bill (a set menu goes whole, unless staff had already taken part of it off; then only its dishes that have gone), and Pay shows the new amount with "No longer available" and those dishes above the ways to pay, 16 px from them, for as long as that Pay stays open. When none is left, the bill and Pay close, and the table's order shows "Order not sent" and the same list. Once any money was taken, the bill stays as it was. When the guest has taken the order back or it has been paid, the red line says "This
    order is no longer waiting for payment." («Este pedido ya no está pendiente de pago.»).
  - **Once staff press Pay,** or Cancel payment on any such order, it is an ordinary unpaid bill of
    that table: no time limit, cooked only once paid in full, and it never goes back to waiting for
    the phone. The guest's phone then shows it in **Our order** as any bill, each dish "Not started"
    («Sin empezar») until it is sent, with Pay where phones can pay and no Change order.
  - **Owner,** 26 Dec 2026 22:35, on the drawings: "yes but without a time limit". Not owner
    decisions: the one handover (the watcher, 26 Dec 2026 18:22), the return to review and the closed order (the watcher, 27 Dec 2026 20:32), the bill left alone once money was taken (20:38), the notice after a cancelled payment (21:10), the allergen that closes the order (21:14), Pay opening when nothing anyone can see has changed (21:27), and the outlined Pay, the joined party, no "Take the order", the red line's words, the bold reasons, the 90 seconds counted again, and the words and places of the notices (lane P's reads) (A2375, #7577).
- **Bills left from before an emergency switch:**
  `mockups/2026-11-30-a1660-bills-after-switch/a1660-light.png`. Spec:
  `2026-11-30-a1660-bills-after-emergency-switch-design.md` (its "not approved yet" is about the
  build plan's size, not the drawing). Approved 30 Nov, C1–C6 by picker.
  - A Counter order asks "Has this order been paid?" («¿Se ha pagado este pedido?»), wherever the
    question is opened; a table's bill asks "Has this table paid?" («¿Ha pagado esta mesa?»). No
    notice about either quotes the question (#7524; not an owner decision).
  - Under either question, and under "Paid on the old box" on the next step, one line names the
    order: its number, its place and its amount, "No. 17 · Counter · €12.50" («N.º 17 · Mostrador
    · 12,50 €»). The place is Counter or the table's saved name; from Bills it is every
    table of that bill, joined by commas, whichever table is open behind it. The amount is the
    whole bill after discounts, with no payment or advance taken off (#7524; not an owner
    decision).
  - A guest's online collection order asks "Did the guest pay on the old box?" from its row in Find a
    bill, in the same sheet. Under the heading are its number, name, collection time (with
    the day when it is not today) and amount. "Not paid" says until when the guest can still pay, or
    that the order ends; it says only "Not paid" when the order has no confirmed opening time. On the
    last step the heading, that line and a bold "This box sends no kitchen ticket." stay pinned, while
    every dish with its options and extras, the invoice number and the buttons scroll under them as
    one. An answer the box refuses because the order has changed closes the sheet, and the usual red
    message says "The order changed. Your answer came too late.". Built without a drawing; the owner
    approved the built screens on 24 Dec 2026 (A2334, #7032).
- **Till sign-in, the names and the PIN step:** on a paired till the names follow
  `mockups/2026-12-11-a2010-account-section/png/` `s1`: the device name centred, two columns of
  cards with initials, and Someone else…, but without `s1`'s Waitron wordmark; only a venue logo
  shows, when the venue has one. An unpaired till uses `mockups/2026-12-09-calmer-phone-till/` `p0`'s
  full-width rows under a left-aligned device name, the names lined up under it. Both have `p0b`'s ☰
  at the right of the device name (what it holds: Patterns, "The till's bar and its More sheet",
  Before sign-in). The PIN step is `s5` (Patterns, "PIN and approval steps"), with the person's
  name small and no initials circle. Approved: `p0`, `p0b`, 10 Dec; `s1`–`s5`, 11 Dec. `s1`'s cards
  on a paired till with `p0b`'s ☰ beside the title, and `p0`'s rows elsewhere: the watcher, 17 Dec
  2026 00:19 (lane G's questions), not an owner decision; built in #6320. On a demo venue or a
  development box, an unpaired till first opens on `p2` (same folder, approved 10 Dec): one 18 px
  heading, "Choose a device", with the names screen's ☰ at its right; the devices as 14 px rows edge
  to edge with ›, grouped under the 12 px uppercase labels "Point of Sale" and "Station screens", in
  the names screen's column, with no teal; a tap on a row uses that device; a quiet ＋ Pair another
  device under the list. The owner landed it in #6364, 17 Dec 2026.
- **You, Someone else…, PIN codes and Set someone's PIN (till, handheld, kitchen):**
  `mockups/2026-12-11-a2010-account-section/png/` `t1`–`t5`, `s1`–`s5`, `m1`, `m2`, `k1`, `k2a`,
  `k2`, `k3`. Spec: `2026-12-11-a2010-account-section-design.md` §1–4, §6–7. Approved 11 Dec. Later
  words win over the Floor ☰ menu entry for its name row, its Your time row, and This device's second
  line and Language row. The sheet's own look follows the Floor ☰ menu entry, not the grey cards in
  `t1`, `t2`, `t4`, `t5` and `m1`. Patterns, "PIN and approval steps", wins over `m2` for the square
  keys with Clear, the top bar's ‹ Cancel and the full-width Next.
- **Station (kitchen) screens and the pass:** reached through `till/aj` (approved 26
  Nov). The boards: `mockups/2026-12-11-kitchen-boards/png/` `k1`–`k9` and `k12` (one header row
  with the Waitron logo and a ⋮ menu (built as ☰, owner, 13 Dec 2026), the shared kitchen card, Overview, merged stations, Pass
  display, profile change, tablet and phone). Spec: `2026-12-11-a2008-kitchen-boards-design.md` §3. Approved 11 Dec
  ("Yes, write it up", spec §1). Later the same day: `k13`–`k14` (a merged station chip's Close
  for today / Open menu; shown with answer 11, whose changes left the chips as drawn; built with "Open for today" and "· Closed", and with no menu on the default station) and `k15`
  (Tabs, the station dot warning of late or forgotten work, "Also on this order"; answers 14 and
  16, "Yes, add to the spec"); `k16` (a button on every dish, with Undo on a finished dish; answers
  11–12); `k17`–`k18` (the Stations panel: Control, Watch or Off; answer 20, "Yes, add to the
  spec"); `k19` (every station on Watch shows the Pass display; answer 22, "The Pass display
  (Recommended)"). Set aside: `k20` (not chosen, answer 22) and the Stacked layout (answer 11).
  Later words win over `k1`–`k9`: an option shows its question, and a late card waiting to be fired
  turns its dashes amber, then red (Patterns, "The kitchen card").
  Notes on tickets: `mockups/2026-11-29-station-notes/html/`
  frames 1–5 (frame 5's speech-mark icon is the boards' note icon too). Spec: till redesign §9.9;
  plan `docs/superpowers/plans/2026-11-29-a1661-kitchen-notes-and-print-warning.md`. Approved
  29 Nov.

### Dashboard

- **Still to do, the recovery pack window and its warning:**
  `~/waitron-campaign-p/designs/a2370-8/pictures/` `09`, `10`, `20`, `20b`, `21`, and `29` in setup.
  Approved 28 December 2026 (recorded 20:08). Undo, the refusals and the phone window have no frame.
- **Shell (sidebar and account menu):** `shots/nav-a1606-1-…` to `-10-…`. Spec:
  `2026-11-26-dashboard-sidebar-and-account-menu-design.md`. Approved 26 Nov.
- **A closed bill (View details, Refund, Keep as tip):** `~/waitron-campaign-o/receipts/a2313/` `02`,
  `03a`–`03c`, `03d`, `03d-two-drawers-refused`, `03e`–`03j`, `03l`–`03o`. Approved as built 24 Dec 2026. "The box did not answer." has no frame. See "A closed
  bill's money (Dashboard)".
- **Who an order was for (View details):**
  `~/waitron-campaign/receipts/a2374/draw/dash-*-order.png`. Owner, 24 Dec 2026 17:37, "Yes, build
  it (Recommended)". A booking there has no drawing of its own: it follows
  `dash-*-past-booking.png`, without the table (owner, 25 Dec 2026 14:23, "Yes, land it
  (Recommended)"); built in `~/waitron-campaign/receipts/a2374/built-2/` (#7197). Refund… in the
  drawing comes with A2313.
- **My hours:** `mockups/2026-12-02-built-twice/hX-dash-my-hours-1440.png`. Spec: one-of-each
  round 13. Approved 2 Dec. Fix my hours there is the till's window (see the Till entry), with its
  buttons in the window's footer; no dashboard frame draws it.
- **Account menu, Account settings, password codes:** `mockups/2026-12-11-a2010-account-section/png/`
  `d1`, `d2`, `d2b`, `d3`, `d4`. Spec: `2026-12-11-a2010-account-section-design.md` §5–6. Approved
  11 Dec. Later words win over `shots/nav-a1606-…` for the account menu's rows. `d4` is now the
  required password change after signing in with a temporary password: its card, fields and
  full-width action stand; its Code field and "Check your email" heading are retired (owner, 14 Dec
  2026). `d1`, `d2`, `d2b` and `d3` built in #6169. Later rules win over the pictures: required
  fields take the red star, and Save waits for a change. Each saved passkey has its own line under
  Passkeys: its name in bold, its dates small and grey, and Remove (lane P's reads, cleared by the
  watcher, 16 Dec 2026). The Google row also shows for someone already linked when Google sign-in
  is off, so they can remove it (the watcher, 16 Dec 2026). On the box's own screen the row shows
  only for someone already linked, with Remove; Set up is never offered there (the watcher, 27 Dec
  2026 10:06; A2481, #7498; not an owner decision).
- **Logging in to the Dashboard from outside:** `~/waitron-campaign-p/designs/a2407/pictures/`
  7 and 11, and `~/waitron-campaign-p/designs/a2407-email-code/pictures/` 1 to 7. Approved 26 Dec
  and 28 Dec 2026. In 7 of the second folder, "Send a new temporary password" shows only 11 minutes
  after the last request, and "Enter it in the Password field." is gone (owner, 28 Dec 2026 19:17).
- **Devices and pairing:** `mockups/2026-12-04-devices-pairing/` `d1`–`d5`, `m1`–`m7`, `d2-dark`,
  `m3-dark`. Spec: `2026-12-04-a1851-devices-and-pairing-design.md`. Approved 4 Dec. Later words win
  over the number step's picture: the grey note is gone, leaving "Tap the number {name} is showing."
  (decision 12, 6 Dec).
- **Dashboard lists on a phone:** `mockups/2026-12-07-phone-rows/` right halves of
  `staff-`, `products-`, `printers-` and `floor-plans-today-vs-rows.png`, with Devices `m7`. Spec:
  none; the owner's answer in `desk/done/20261207-1148-p-a1906-phone-rows.md`. Approved 7 Dec.
- **Device profiles:** `mockups/2026-12-04-a1849-device-profiles/` `caps`, `add`, `equip`, `list`,
  `kitchen`. Spec: `2026-12-04-a1849-device-profiles-redesign-design.md`. Approved 4 Dec. The Pass
  switch's words on the Kitchen screen tab: `mockups/2026-12-11-kitchen-boards/png/k11`, spec
  `2026-12-11-a2008-kitchen-boards-design.md` §3.14, approved 11 Dec, built in #6609.
- **A profile's home tab:** `shots/menu-editor-mock-10.png`, `-11.png`. Spec:
  `2026-11-24-device-home-page-design.md`. Approved 24 Nov.
- **Card readers:** `mockups/2026-12-04-a1854-card-readers/` `r1`–`r7`, `r9`–`r14`. Spec:
  `2026-12-04-a1854-card-readers-design.md`. Approved 4 Dec. A reader's one removal action is the last row of its ⋮, red **Delete…**, as on
  Printers and Devices; its confirmation asks "Delete <name>?" with a red **Delete** button
  (owner, 13 Dec, A2036, #5947). Set aside: `r8`, `r5`'s "Pair again…" and "Unpair from SumUp…",
  and `r14`'s test-account switch.
  While a restaurant is being prepared, a paired, switched-on SumUp reader has **Test…**
  («Probar…») after Details, as long as SumUp is connected; the Demo card reader and Stripe readers
  have none. It opens one small window. "Test Bar?" says "This charges €1.00 to the
  card you tap on Bar, then refunds it. SumUp may keep a fee.", and only **Charge €1.00** starts it.
  Then "Tap your card on Bar.", then "Refunding €1.00…"; Close leaves the test running, and Test…
  shows it again. The end is one line with a coloured dot, the facts under it, the time always
  among them, and **Test again…**, which goes back to the question: "Bar works." (green) with Charge
  and Refund; "SumUp has not confirmed the refund." (amber) with Charge and, when there is one,
  SumUp's transaction number; "SumUp has not confirmed the €1.00 charge. If it went through, it has
  not been refunded." (amber), also when nobody tapped and SumUp gave no final answer; or "Nothing
  was charged." (red), with "SumUp could not be reached." after it when that is the cause. Test
  again… is the filled button only after "Nothing was charged."; money that may be gone is never
  called not charged. While the reader is offline, Test… is greyed unless the box holds a running
  or finished test, which it then opens without Test again…; Charge €1.00 is greyed too. With such
  a reader in the list, the page's notice says "Order payments are simulated. Testing a card reader
  charges a real card." instead of "Card payments are simulated. No real card is charged."
  (`~/waitron-campaign-p/designs/a2002-rest/`; owner, 26 Dec 2026 13:07, "Yes, build it
  (Recommended)"; opening a held test offline and the words when nobody taps: the watcher and lane
  P, 26 Dec 2026, not owner decisions; A2002, #7341).
- **Printers, print queue, Add a printer, printer window, calibration, print agents:**
  `mockups/2026-12-01-printers/` `p1`–`p9`, `c1`–`c8`. Spec: `2026-12-01-printers-page-design.md`.
  Approved 1 Dec; `p1`'s columns again 5 Dec, except that the last one reads "Last sent" («Último
  envío»), not "Last printed", for every printer, and the printer's window says "Last sent {time}.":
  Waitron knows that a job was sent, not that paper came out (the watcher, 27 Dec 2026 12:16, A2514,
  #7517; not an owner decision). In that window the whole waiting count, "3 tickets are waiting.", is
  the link to the print queue, with no separate "See them" (owner, 27 Dec 2026 16:38, #7517). On a phone, the shared row of
  "Dashboard lists on a phone" (above) replaces `p3`'s table (10 Dec).
  The Printers tab has a "Venue printers" settings card between the tabs and the attention line, for
  people with Manage hardware: Receipt printer and Invoice printer, side by side on a wide screen and
  stacked on a phone, "None" first, with one Save, as the Payments card saves. The Prints of the
  printer chosen for receipts adds "Dashboard receipts", and of the one chosen for invoices
  "Dashboard invoices": each with "Booking payments" in the wide list and in the printer's window
  (`p8`), and the name alone in a phone row. A printer that prints a department's receipts, chosen
  there or inherited from the venue, adds "Department receipts" («Tickets de departamento») with the
  names of those departments in the wide list and in the printer's window, and the name of the line
  alone in a phone row (lane P's reads, 23 Dec 2026, #6954; not an owner decision). Record a payment
  starts on the printers the Venue printers card names, and staff can choose another.
  The setting: owner, 20 Dec 2026 21:05, relayed by the watcher. Its place and look: lane P's reads, cleared by the watcher
  21 Dec 2026 06:19; not an owner decision (#6674).
  A network receipt printer's address shows its port only when it is not 9100, "Network · 10.0.0.9:19109", in the printer's window and in Add a printer. After Connect finds a printer, the line says only "Printer reachable." («Impresora accesible.»), because Add is in sight. Not an owner decision: the watcher, 27 Dec 2026 09:55; the words after Connect are lane P's read, 27 Dec 2026 (A2504, #7500).
  In Print queue, a kitchen ticket that Waitron keeps trying stays "Queued", with the connection
  failure and the number of tries in small text under it, given once: "Waitron couldn't connect to
  Bar Bluetooth. Tried 6 times." On every other printout, when that line already gives the reason,
  the reason is not repeated under it; a different reason ("No print agent currently sees this
  printer.") keeps its own line, and so does the reason on a job never tried. The window that View
  printout opens gives a failure and a reason for waiting that read the same once, and two
  different reasons a line each, the failure first (lane P's reads, 28 Dec 2026, A2557, #7605; not
  an owner decision). When a printer of any kind (network, USB or Bluetooth) stops
  connecting, every ticket waiting on it gives the reason and counts in the "stuck" notice, and
  offers "Print on another printer" where another printer can take it. A job that a newer copy
  replaced says "Replaced by a newer copy. This job won't be retried.", whether the copy went to the
  same printer, another printer or by email. A kitchen ticket ended by the day close says "The
  business day ended. This job won't be retried." Both show "—" under Failed attempts and have no
  "Print on another printer" button (lane P's reads, cleared by the watcher, 27 Dec 2026 23:14,
  A2541, #7584; not an owner decision).
- **Venue settings and its tabs:** `mockups/2026-11-29-venue-settings-tabs/` `1-business`,
  `2-venue`, `3-languages`, `4-phone-business`; Tips card `mockups/2026-12-04-a1854-card-readers/r14.png`;
  the Payments card's suggested tips `mockups/2026-12-13-tip-rates/` S1–S3 (spec
  `2026-12-13-a2045-tip-rates-design.md`, #5997): each rate's box has the number at its start and
  "%" at its end, and the box at fault is also outlined in red (watcher, 14 Dec 02:18). With
  Offer tips at the till on, Suggested tips carries the star. Pressing Save with all three boxes
  empty turns the name and the three boxes red, with nothing written under them, and puts the
  cursor in the first (lane P, 28 Dec 2026, #7694; not an owner decision).
  Spec: `2026-11-29-venue-settings-tabs-design.md`. Approved 29 Nov; Tips 4 Dec; suggested tips
  13 Dec.
  **Who gets the tips** («Quién recibe las propinas») is the last part of the Payments card, under a
  thin line, for people who may configure the venue. Two round choices: "Each waiter keeps their
  own" («Cada camarero, las suyas») and "Shared" («Se reparten»), which shows "By hours" or "Equal"
  («Por horas», «A partes iguales») under it. Then "Who takes part" («Quién participa»), a list to
  tick, and "Applies from" («Se aplica desde»), the day the choice counts from. It is a date field
  while only the first choice has been saved, so that day can still be corrected, and whenever the
  method or the people are being changed; otherwise it is plain text (Inputs / Fields, "A saved value that can
  change only together with another"). While it is the first choice, an earlier day moves the whole
  choice, the method and everybody chosen; after a later change, a day alone cannot be changed.
  With one department the choice stands in the card and uses the card's Save. With
  several, each department is a row under Save, with its choice and the number of people ("By hours
  · 4 people", or "Not chosen"), and opens a compact window with the same fields and its own Save.
  Until somebody has clocked in, "Nobody has clocked in yet." («Nadie ha fichado todavía.») stands
  in place of the choices.
  Once a choice is saved, Add user asks "Takes part in the tips" («Participa en las propinas») with
  a switch, off at first; with several departments, "Takes part in the tips of" is a list of those
  with a choice. Drawings: lane P's `~/waitron-campaign-p/designs/a793/round-2/` `one`, `one-open`,
  `own`, `first`, `many`, `many-window`, `many-own`, `many-unset`, `noclock`, `add-one` and
  `add-many`; Applies from, `~/waitron-campaign-p/designs/a793-4/`. Owner, 26 Dec 2026, 13:42, "yes
  build it" (A793, #7360); Applies from: the watcher, 26 Dec 2026, 16:53 and 18:28, not an owner
  decision (#7377).
- **Languages card and Translations:** `mockups/2026-11-28-languages-split/` `2`–`9`. Spec:
  `2026-11-28-languages-and-translations-design.md` §4. Approved 28 Nov.
- **Appearance:** `mockups/2026-11-29-appearance/` `f1`–`f10`; colour fields
  `mockups/2026-12-02-colour-pickers/` `option-colour-A1.png`, `-A1-phone.png`, `option-colour-D.png`.
  Spec: `2026-11-29-appearance-design.md`; one-of-each round 9. Approved 29 Nov; colours 2 Dec.
  Advanced → Text font upload: `mockups/2026-12-19-a2101-theme-font/` (empty, chosen, preview,
  three refusals and reopened, at 1440 and 390, light and dark, English and Spanish). Approved
  19 Dec 2026. A reopened theme shows the file's name, not the drawn "Uploaded font". A saved font
  that fails to load has no frame: as built, it shows no line (#6460).
- **Menus and Set menus lists:** `shots/menus-list-tabs-desktop.png`, each tab read as its own page.
  Spec: `2026-11-24-menus-list-tabs-design.md`. Approved 24 Nov. Set aside:
  `menus-list-tabs-phone.png`; on a phone, "Dashboard lists on a phone" (above) and #5870's pictures
  apply (12 Dec). A menu that one zone uses names the period and the zone, "Lunch (Terrace)"
  (lane P's read, not an owner decision; A1523).
- **Menu editor:** `shots/menu-editor-mock-6.png`, `-7.png`, `-9.png`. Spec:
  `2026-11-24-menu-editor-redesign-design.md`. Approved 24 Nov.
- **Raise all prices (menu editor):** A1523 drawings v4, `action`, `raise`, `percent`, `filled`,
  `rounded` and `preview`. Approved 23 Dec 2026, "Yes, build it (Recommended)", with "Yes, amount or
  percentage (Recommended)" for this window. A menu that includes another has "Raise all prices…" in
  its own ⋮, after the Add rows. A compact window shows the menu's name, muted, under the title, then
  Amount or Percentage and one Increase field. Apply raises each dish or size price on this menu
  once, rounded to the cent, and leaves alone a price that would not change. Raised prices are drawn
  as the menu's own, bold with "usually {price}". The page's Undo bar ("4 prices raised") takes the
  whole raise back until the next edit or Save. The included menu, set menus and paid extras keep
  their prices; the window does not say so. A wrong increase shows its reason under the field once
  the person leaves it; a refusal by Apply is on the red line, and names the dish when a dish is the
  cause. In Preview, an added dish shows its price after its link, with the source menu beneath. The
  error's and the refusal's words, leaving unchanged prices alone, the arrow and the "…" are not
  owner decisions (#6982).
- **Customer menu tab (sharing, style, photos):** `mockups/2026-11-28-customer-menu-sharing/`
  `sharing-*`; style and print `shots/guest-menu-mock-19.png`, `-20.png`. Spec:
  `2026-11-24-customer-menu-design.md`. Approved 24 Nov; sharing 28 Nov.
- **Products list:** `shots/products-mock-b2-list.png`, `-b2-tree.png`, `-b2-add.png`. Spec:
  `2026-11-24-products-list-redesign-design.md`. Approved 24 Nov.
  A product, variant or option that is switched off says **Sold out** («Agotado»), the till's word, in its tag, in the counts and in **Mark sold out**; **Mark available** and the **Available** column and filter keep their names. Unavailable stays for device profiles and card readers. Not an owner decision: the watcher, 27 Dec 2026 09:55 (A2504, #7500).
- **Extras and Options:** `mockups/2026-11-28-extras-options/modifiers-look-*`. Spec:
  `2026-11-28-extras-and-options-pages.md` §3. Approved 28 Nov. Set aside:
  `modifiers-look-page-options-phone.png`; on a phone, "Dashboard lists on a phone" and #5859's
  pictures apply.
  In an extras list, Portion shows its unit inside the field, `200 g`, and the price beside it,
  which is for that portion, shows none: `€4.20`. A product sold by the each has no portion to type
  and keeps its short name beside the price, `€0.50 ea`. This replaces §3.3's units beside the price
  for a product with a portion (as built: owner, 25 Dec 2026 09:44, #7169).
- **Image library:** `mockups/2026-11-28-image-library/` `f1`–`f11`. Spec:
  `2026-11-28-image-library-design.md`. Approved 28 Nov.
- **Units:** `mockups/2026-11-28-units-screen/` `units-list`, `units-list-menu`, `units-edit`,
  `units-del-refused`, `units-del-ready`, `units-products`. Spec: `2026-11-28-units-screen-design.md`.
  Approved 28 Nov.
  Waitron's own units (gram, kilogram, litre, milligram, millilitre) carry the grey Built in badge:
  beside the name in the wide table (`listNameWithBadge`), and first on the line under the name on a
  phone. They cannot be edited, deleted or translated: the row opens **Products sold in Kilogram**
  and ends in ›. Their Decimal places cell is empty, a phone row leaves that part out, and the
  column's filter ignores them. Once the list has loaded and holds no units of the venue's own, the
  Filters button is not shown and Search stays (the watcher, 24 Dec 2026 16:01, not an owner
  decision). A venue's own unit opens Edit unit and keeps its ⋮. For every unit, the products window
  says only how many there are, "15 products" or "1 product"; with none, the list says "No products
  are sold in this unit." This replaces `units-list` for those five rows, and the sentence under the
  title in `units-products`. Drawings `units` and `units-phone`, approved by the owner, 24 Dec 2026
  13:57: "this is good" (desk `done/20261224-1351-a-a2364-units-page.md`).
- **Departments:** `mockups/2026-12-27-department-page/` `pictures-round-7`. Approved 27 Dec 2026
  ("yes, proceed"). It replaces all of `mockups/2026-11-29-departments-and-zones/`. There is no zone
  window and no page of periods or floor plans for the whole venue: a zone is changed on its
  department's tabs, and its old address opens the department's Details (lane E's choice, not an
  owner decision; #7680).
- **A department's Table service and Counter service tabs:** `mockups/2026-12-27-department-page/`
  `pictures-round-7`, 04 and 07. Approved 27 Dec 2026 ("yes, proceed"). They replace
  `mockups/2026-11-30-service-tab-joined-buttons/` option B. Orders are for («Los pedidos son»)
  shows wherever takeaway VAT applies, because it also decides how an order without a table sells:
  on Counter service, or, in a department with no Counter zone, on Details under Add zone, where it
  is called "Orders without a table are for" («Los pedidos sin mesa son»), since an order at a table
  is always eat-in. Starts as («Empieza como») stands only on Counter service, needs Chosen on the
  till, and sets only how Counter orders start. Both follow the choice on screen before Save, and a
  zone's own setting for how orders start wins over the department's. (The watcher, 28 Dec 2026
  02:33, 03:08 and 17:25; the place and the name without a counter: lane P; not owner decisions;
  #7603, #7664.)
- **A department's Online collection tab:** `mockups/2026-12-27-department-page/` `pictures-round-7`, 02, 02-two and 18. Approved 27 Dec 2026 ("yes, proceed"). It replaces Collection's settings under Ways to order, and stands after Counter service in a department with a saved counter. From the top: the switch "Customers can order online for collection"; Orders go to, a list with two or more counters and plain text with one; Preparation time and Times every side by side, with Most orders at each time below; one grey line, "Paid when ordering. Today: Lunch 13:00–16:00, Dinner 20:00–23:30, as set on the Calendar.", naming the periods and leaving out the hours when the counter is closed, or "No times today, as set on the Calendar.", or, until collection is saved as on with that counter, "Collection times on the Calendar."; then Link and QR code, with Customer menu's address, link, Copy link, Download and Print, and no Embed code. The line and the link show only while the switch is on. Times every offers 5, 10, 15, 20, 30, 45 and 60 minutes, starts at 15, and adds a saved value that is not in the list. Two departments cannot have the same address, and a department that is switched off keeps its own. Save stays on the tab, because the link appears after it; Cancel leaves the department without asking, as on the other tabs, unless an opened period has unsaved changes, and Cancel on another tab asks first when this one has unsaved changes. Turning collection off asks first, with Cancel and Turn off, when a saved link could be in use; changing the address asks as on Customer menu. The tab is hidden until guests can order, and until then the address may be empty and has no star. (The list of minutes and the empty address: the watcher, 28 Dec 2026 23:21 and 22:20; what Save and Cancel do, and the buttons of the question: lane P's reads; not owner decisions; #7726.)
- **A department's receipt printer:** as built (#6954),
  `~/waitron-campaign-n/receipts/a2011-ui/pr5/built/`. "Receipt printer" («Impresora de tickets») is
  the first field on a department's Receipts tab. With none of its own, it shows the venue's receipt
  printer as an inherited value, "↳ Bar" with its paper, and "switched off" when it is, or "↳ None"
  when the venue has none. The list starts with "↳ Inherit: Bar", then every switched-on receipt
  printer by name; a saved or picked one since switched off stays, marked "switched off". There is no
  "No printer" choice. Under the field: "For bills closed unpaid at day end or on a device with no
  printer." («Para cuentas cerradas sin cobrar al final del día o en un dispositivo sin impresora.»).
  A save refused because the printer was switched off meanwhile keeps the choice and puts "This
  printer is switched off." in red between the field and that line. Inheriting the venue's printer:
  owner, 22 Dec 2026, "a per department main printer which inherits from the venue main printer". The
  built field and the Printers page: owner, 23 Dec 2026 11:34, "Land it when green (Recommended)".
  The line under the field: the watcher, 23 Dec 2026 06:05, not an owner decision. Set aside, in
  `~/waitron-campaign-l/receipts/a2011/drawings/`: `d3-*-none-*`, `d3-*-open-*` and the longer line
  under the field in every `d3` picture.
- **Courses page:** `mockups/2026-11-28-courses-fire-hold/` `list`, `open`, `phone`. Spec:
  `2026-11-28-a1650-table-warnings-design.md` §4–5. Approved 28 Nov. A department's Tables tab is now
  Table service, round 7 picture 04, and its first heading is "Inactivity alerts".
- **Prep stations and Routes:** `mockups/2026-11-29-prep-stations/` `f1`–`f10` (`f3`, `f4`
  redrawn). Spec: `2026-11-29-prep-stations-design.md` §3. Approved 29 Nov. Set aside: the "Done on the screen" setting
  (removed 11 Dec, `2026-12-11-a2008-kitchen-boards-design.md` §1 answer 12).
- **Floor plans:** `mockups/2026-11-29-floor-plans/` `f1`–`f6`. Spec:
  `2026-11-29-floor-plans-design.md` §3. Approved 29 Nov (desk
  `approvals/a1670-floor-plans-owner-words.md`, which leaves one narrowed rule unconfirmed). The
  tables list's Made of column names a joined table's parts by their saved names in number order
  ("Bar 2, Bar 10"). After Save, the editor shows its booking warnings as one amber box under its
  title, one line per booking with a warning icon, worded as in the Seat window («La reserva de
  «Garcia» empieza en Table 12 a las 21:30.»); a joined table is named by its own saved name. The
  editor draws the box itself until a shared warning strip exists (the watcher, 20 Dec 2026 01:39;
  A2109, #6486; not an owner decision). The editor stays open after Save. The button beside Save
  says **Close** while nothing is unsaved and **Cancel** once something is (the watcher, 27 Dec 2026
  13:55; A2527, #7533; not an owner decision).
  The list is a department's tab: `mockups/2026-12-27-department-page/pictures-round-7` `10`,
  approved 27 Dec 2026. The editor and the windows stay as here.
- **Calendar:** `mockups/2026-11-29-calendar-colour/` `q1b`, `q2`, `q3`, `q4`, `q4b`, `s2`, `s3`,
  `s4`, `h1`, `d1`, `m1`. Spec: `2026-11-29-calendar-redesign-design.md` §3. Approved 29 Nov. Its Year/Month/Week switch and painter rows take
  one-of-each round 10.
- **Seasons:** `mockups/2026-11-29-seasons-periods/` `b1`, `b2`, `b3`. Spec:
  `2026-11-29-seasons-and-periods-design.md`. Approved 29 Nov.
- **Periods list:** `mockups/2026-12-01-periods-headings-now/desktop-2130.png`, `desktop-1430`;
  on a phone `~/waitron-campaign-d/receipts/a1920/periods-phone/after-r2/en-light-390.png`; delete
  windows `mockups/2026-11-29-seasons-periods/` `p3`, `p4`, `p5`. Spec:
  `2026-12-01-periods-headings-and-now.md`. Approved 1 Dec; the phone's "Now" at the row's end, 11
  Dec (List rows). Set aside: `p1` for the headings; `phone-390-2130` for where "Now" sits.
  Set aside for the page around it and its department headings by
  `mockups/2026-12-27-department-page/pictures-round-7` `08`, approved 27 Dec 2026. The delete
  windows stay.
- **Period editor:** `mockups/2026-11-30-period-editor/e-*`. Spec:
  `2026-11-30-a1712-period-editor-cards.md`. Approved 30 Nov. Where it stands on the page: `mockups/2026-12-27-department-page/pictures-round-7` `09`, approved 27 Dec 2026. When the menu chosen in Customer menu
  or Online collection menu has never been on sale, an amber strip under that field says so: "[menu] is not on
  sale until 1 Jun 2027 12:00. Until then nothing can be ordered from this menu." («[menu] no estará
  a la venta hasta el 1 jun 2027 12:00. Hasta entonces no se podrá pedir nada de esta carta.»), or,
  with no date, "[menu] is not published. Nothing can be ordered from this menu until it is."
  («[menu] está sin publicar. No se podrá pedir nada de esta carta hasta que se publique.»). The date
  and time never break across lines, and Save still works (the watcher, 27 Dec 2026 15:34 and 15:52,
  A2535, #7540; not an owner decision).
- **Menu by zone (Period editor):** A1523 drawings v4, `period`, `zones`. Approved by the owner, 23
  Dec 2026 12:10, "Yes, build it (Recommended)". In the Menus card, below Staff-only menus, the bold
  heading "Menu by zone" («Carta por zona») is followed by one dropdown for each zone of the
  department, tables and counters alike, by name. A zone with no menu
  of its own shows the customer menu as an inherited value, "↳ Lunch menu", and "↳ Inherit: Lunch
  menu" is first in its list. The customer menu and the staff-only menus are not offered again below
  it, and a zone's menu is not offered under Staff-only menus. A department with no zones has no
  heading. Later rules win over the pictures: there is no grey sentence under Staff-only menus, and
  Save is grey until something changes. Deleting a menu says "{zone} will use the main menu for
  {department} · {period}."; deleting a zone says "Removes the zone's menu choice for {periods}."
  (No frame for either window, or for the menus left out of the lists; not owner decisions.)
- **Table QR codes:** a page under Ways to order, not a window:
  `~/waitron-campaign/receipts/a2373/draw/`, approved by the owner, 24 Dec 2026 16:11: "Yes, one
  choice for all (Recommended)"; the pictures' On their own and Once a waiter seats them are both
  replaced by **On**; Replace codes, `en-light-390-replace`, `en-light-1280-replace` and
  `es-light-390-replace` in `~/waitron-campaign-p/designs/a2373/`, which replace the two `replace`
  pictures of 24 Dec (owner, 26 Dec 2026 11:12, "Yes, choose the tables (Recommended)"); the printed
  label, `mockups/2026-12-22-online-ordering/` `s1` 1. Spec:
  `2026-12-24-a2373-table-codes-design.md`, which replaces `d2`. The owner turned the window down on
  24 Dec 2026: "there is no way to turn it on. and why does it have a print codes button if it is
  off?" Once a zone is on, the "In every zone" card stands under the zones, as wide as the list,
  with its own Save, grey until something changes. It holds one switch for the whole restaurant,
  "Guests can pay from their phones", then "If a table passes either limit in 10 minutes, a waiter
  accepts the order first" over two required fields side by side, **Dishes and drinks** and
  **Amount**, at most 26rem wide together. While SumUp or email is missing, "To let guests pay from
  their phones" and **Connect SumUp**, **Set up email** or both, as plain buttons, stand in the
  switch's place. Connect SumUp opens the list of card providers, and Set up email opens Email. If
  somebody else saved first, the card keeps this person's changes and says "These settings changed
  elsewhere." If the box can no longer offer phone payment, it says "Phone payment is unavailable."
  and the missing buttons take the switch's place. One "Can't reach the box." panel speaks for the
  zones and the card: over the list when the zones cannot be read, otherwise under the page heading,
  12 px above "Orders from phones", with the zones at full strength. Its Try again repeats every
  failed read, and what was typed in the card stays. A card that has never loaded is not drawn while
  that panel speaks for it. When the card fails for another reason, its own panel sits under its
  heading and says "These settings could not be loaded." (No frame for the field errors, the
  refusals, the sign-in or the failed reads; lane P's read, not an owner decision.) The drawing's
  sentence under the switch about codes already printed is not built, because the label never
  mentions paying. Turning the switch off shows, before Save, one line for each zone that is on and
  paid before sending: "Terrace will stop taking orders from phones.", in ordinary ink, 12 px under
  the switch and 28 px above the limits, and read out when it appears (the measurements and the
  reading out: lane P's read, not owner decisions). The page lists the zones under "Orders from
  phones", with no column chooser. Once a zone is on, a third column, **Orders to accept**, names
  the device or "Any till, alert after 90 seconds", with "—" for a zone that is not on. A phone row
  ends in On, Off or what is missing, and the grey line of a zone that is on, also while it needs
  Cloud, says "First orders: Counter till" (owner, 26 Dec 2026 11:18). The wide table's column keeps
  **Orders to accept**. A zone's window offers **Off** and **On** (owner, 27 Dec 2026: "i think we
  should remove that flag and just use "approve first order" instead"). While Off is chosen it says
  "Codes on these tables only open the menu." On shows a required list of devices, "First orders are
  accepted on", each with its profile's name under it and Any till last. Very large orders, and
  orders at a table that has paid, go to the same device. The list starts on the device the zone
  kept, else the one all the other zones that are on use, else the only one offered; otherwise it is
  empty. It never starts on Any till, unless the zone is already on that way (not an owner
  decision). Saving with none chosen turns the list red.
  A zone that cannot be on yet says why, with the hollow dot: "Needs Cloud", "Needs phone
  payment" or "No tables". On a phone, a long status wraps at the right of the row, so the zone's
  name keeps its words whole. A zone paid before sending needs phone payment. Without it the zone
  keeps its choice, its codes only open the menu, and its window says "Terrace is paid before the
  order is sent. Guests cannot pay from their phones." over equal answers (Button row): **Turn on
  phone payment in every zone**, which saves at once and then shows the zone's ordinary window, and
  **Change how Terrace is paid**; Save or Cancel there returns to the zone's window. While SumUp or
  email is missing, "To let guests pay from their phones" and **Connect SumUp**, **Set up email** or
  both stand in place of the first answer, then the shared "or" line. While the payment settings are
  not known, the row shows "—". A refusal is the red line above Back, and without the right the
  first answer reads **Sign in for this action** (no frame). (The sentence: the A2373 spec; the
  wrapping, the "—", the refusal and the sign-in: lane P's read; not owner decisions.) A zone that
  is off and has no tables opens its floor plan; one that is on keeps its own window, so it can
  always be turned off (the watcher, 24 Dec 2026 17:05; not an owner decision). With no zones, the
  list says "No zones yet." above **Departments** (no frame; lane P's read, not an owner decision).
  **Print codes…** is the page's teal button once a zone is on, and prints only zones that are on.
  While the restaurant can still choose its web address in Waitron Cloud, "You can choose a short web
  address before you print." («Puedes elegir una dirección web corta antes de imprimir.») and the
  link **Choose it in Waitron Cloud** («Elegirla en Waitron Cloud»), which opens a new tab and ends
  in the shared new-tab icon, stand under the page heading, in ordinary ink, while **Print codes…**
  shows and the box has Waitron Cloud's yes. They go once the box hears that an address is chosen,
  normally within two minutes, also while that address is still being set up. They never show for a
  demo, with an own domain in use, or after Waitron switched a chosen address off. If the address
  cannot be read they are hidden and **Print codes…** stays. If the link had the keyboard's focus
  when it goes, the page heading takes it. (`~/waitron-campaign-p/designs/d800-reminder/`; owner,
  28 Dec 2026 02:26, "Yes, one line (Recommended)", and 10:22, "Yes, as drawn (Recommended)". The
  two minutes, the failed read and the focus: lane J's, accepted in lane P's read, not owner
  decisions.)
  With no online address, "To let guests order" (owner, 26 Dec 2026 11:18) and
  **Connect to Cloud**, or **Cloud services** once connected, stand in its place from the first
  visit, and **Replace codes…** is not offered. **Replace codes…** opens a window like Print's, with
  **Zone** and then **Tables**, both with the red star, which the drawings lack. It lists All zones
  and every zone on the page, also those that are off. Nothing is chosen beforehand, except the zone
  when there is only one, and letting go of the last table leaves none chosen. The button is a grey
  **Replace codes** until there is something to replace; this is an exception to Required. It is
  then red and counts: "Replace 1 code", "Replace 12 codes". Once a zone with tables, or All zones,
  is chosen, the window says "The printed codes for these tables will stop working.", then "This
  can't be undone." in bold. After a refusal or a sign-in the choices stay, less any table that no
  longer exists, and nothing is replaced until the button is pressed again. Print then opens on the
  same choice; All zones prints only the zones that are on, and Print does not open for a zone that
  is off. (No frame for the empty window, All zones, the refusal or the sign-in; lane A's, accepted
  in lane P's read, not owner decisions.) After something has printed, the Print window's way out
  says **Close** instead of Cancel. When the venue has a receipt printer, the window's button is
  **Print 12 codes ▾** and opens a list: every receipt printer that is switched on, kitchen ones
  included, each with its paper in muted text ("Bar 80 mm"), a line, then **A4 sheet…**. Office
  printers are not listed. With no receipt printer, the button prints the A4 sheet at once. After a
  receipt printer is chosen, "12 codes queued for printing." stands under the tables until the zone
  or the tables change or another print starts. If the printers cannot be read, the failed-load
  panel says "The printers could not be loaded." and **A4 sheet…** can still be chosen. A refused
  print is the red line above the buttons; without the right to print, the button is a plain **Sign
  in for this action**, with no list (`~/waitron-campaign-p/designs/a2452/`; owner, 26 Dec 2026
  13:44, "yes build it"; A2452, #7372). An A4 sheet prints the tables on the floor or linked to a
  plan, never deleted ones, two labels to a row in number order with 4 mm of space inside each
  label's edge. A thin grey line just inside each edge shows where to cut, and labels in a row are
  equally tall (`labels-cut` in `~/waitron-campaign-p/designs/a2373/`, which draws the line outside
  the edge). (Close, A4 and the line: lane P's design pass, passed on by the watcher, 25 Dec 2026
  23:22; the line inside the edge and the equal heights: lane A, lane P's read; not owner
  decisions.) Each has the venue's name, the code, the table's name at twice the venue name's size,
  and always "Order from your phone", never anything about paying (owner, 26 Dec 2026 11:18, "Yes,
  Order from your phone (Recommended)"). That line is in the restaurant's main menu language, never
  the language of whoever prints (the watcher, 23 Dec 2026 11:17; not an owner decision), and in
  English where Waitron has no words in that language, as on the guest's menu. Printing again gives
  the same codes. On a receipt printer the labels come out one after another in table order, cut
  after each (owner, 26 Dec 2026 11:12, "if it's a receipt printer, then we should print one after
  the other."). Each has the restaurant's name, the code, the table and "Order from your phone",
  centred. Capitals are 18 dots tall in the name and the last line, 35 in a table's name, and 71
  where the table is a whole number without a leading zero; "01" prints at the size of a name. Long
  lines break between words. A character Noto Sans Bold lacks prints as a receipt prints it, "?" at
  worst. The code is 39.4 mm wide on 80 mm paper and 33.8 mm on 58 mm paper at 203 dpi, and 38.1 mm
  at 180 dpi, always in whole dots, with four white squares around it. Pay before sending can be
  turned on in a zone taking phone orders only while guests can pay from their phones; otherwise it
  is refused in red under that switch: "Guests can order from their phones in this zone." Switching
  a zone to counter service sets its ordering to Off (the watcher, 23 Dec 2026 17:09; not an owner
  decision). The page stays hidden until guests can order (the watcher, 23 Dec 2026 10:13, of the
  window it replaces; not an owner decision). (The label built in #6977; the page's first part in
  #7114; the device and the cutting lines in #7295; Off and On in #7529; the "In every zone" card in
  #7307; choosing the tables to replace, and the two headings, in #7331; phone payment for zones
  paid before sending in #7635; the line about the web address in #7697.)
- **Staff roles:** `mockups/2026-12-01-staff-roles-works-in/` `list-desktop`,
  `dialog-no-places`. Spec: `2026-12-01-staff-roles-works-in.md`. Approved 1 Dec. Set aside:
  `list-390`; on a phone, Staff roles, Access roles and the Stations tab of Prep stations follow
  "Dashboard lists on a phone", as built in #5819, approved 12 Dec.
- **Ways to order, and Collection's settings:** `mockups/2026-12-22-online-ordering/` `b6` (top
  half) and `d1`. Spec: `2026-12-22-online-ordering-design.md` §5, §9. Approved 22 Dec. Collection
  has moved to each department's Online collection tab; only Table QR codes is listed, once that page
  is no longer hidden. Later rules win over the pictures: the row ends in › and its name is in ordinary ink (List
  rows); the column chooser sits above the table at the right, and Way is always shown (Tables and
  their filters); the status is a dot and a word; numbers are centred with − and +; required fields
  carry the red star; Save is grey until something changes. "Today" replaces "Times", because the
  row shows today's hours, with Menu and Today on one line per period. In the Paid column, Table QR
  codes shows "At the end", "When ordering", or both, one per line, joined with a comma on a phone.
  On a phone, the grey line under the name gives the counter, the limit, each period's menu and
  hours, and when it is paid (these two, lane P's reads, not an owner decision). The page and the
  period editor's Online collection menu stay hidden until guests can order (the watcher, 23 Dec 2026 08:58;
  not an owner decision). Online collection menu then shows only in departments that take
  collection orders
  (owner, 27 Dec 2026: "If it's turned off there, we should disable that"; A2522, #7521).
- **Cancellations and discounts:** `mockups/2026-11-29-cancellations-and-comps/` `c1`–`c6`. Spec:
  `2026-11-29-cancellations-and-discounts-design.md` §3. Approved 29 Nov. Set aside: the approval
  choice's round buttons in `c4` and `c5` (Patterns, "Choosing one").
- **Reports, report tables and list filters:** `mockups/2026-12-02-report-tables/`
  `option-report-A.png`, `option-filters-A.png`; date filter
  `mockups/2026-12-02-deletes-dates-languages-printers/option-dates-A.png`. Spec: one-of-each
  rounds 11 and 12. Approved 2 Dec; Planned vs actual shows daily rows and no Total (4 Dec).
- **The bills the box closed (alert, Orders, View details):** `~/waitron-campaign-p/designs/a2397-night-2/pictures/` `1` to `8`; `answers.md` beside them wins. Two later changes: the date fields read From and To, not Closed from and Closed to; on a phone each switch has its own line, unlike `4-filters-en-light-390`.
- **Approvals, the shifts an absence affects:** `~/waitron-campaign-p/designs/a2528/pictures/`. Under its first line, an absence request lists the person's shifts that approving removes ("Shifts that will be removed:" / «Turnos que se quitarán:»), then the published ones that stay because they have started ("Already started, stay:" / «Ya empezados, se mantienen:»). Each label has its own form for one shift. Each shift is one line with its day and times, earliest first, small and muted as a swap's shifts are; where the row is too narrow, the times go under the day. All are listed, never "and N more". A shift whose draft and published hours differ has a line for each, and a draft is not marked. A group with no shifts has no label. Set aside: the line that starts with a dot in `1-two-shifts`, `2-none`, `4-all` and `5-two-weeks` in Spanish at 390; the dot stays with the word before it (`phoneRowJoined`) and the date stays whole. (The lists, their words and their look: owner, 27 Dec 2026, "Yes, as drawn (Recommended)". Only published shifts under "Already started", and both sets of hours: the watcher, 27 Dec 2026 18:42; the dot: the watcher, 27 Dec 2026 18:58; not owner decisions; A2528, #7559.)
- **Payment differences on Handover intervals, and their alert:**
  `~/waitron-campaign-k/receipts/a2270/revised/second/drawings/` (the wide report and the alerts)
  and `~/waitron-campaign-k/receipts/a2270/revised/phone/drawings/` (the phone report, both ends).
  Approved 22 Dec 2026 by the owner with two changes, recorded by the watcher at 22:37: the sentence
  "The new box kept its own figures." is gone from the page with nothing in its place, and the
  alert's button reads "View payment differences" and opens that table. Set aside: `report-390-*` in
  `second/drawings/`. The owner chose to list each difference (recorded by the watcher, 22 Dec 2026
  17:25, "Yes, list it (Recommended)"). The place and the alert's sentence are the watcher's
  (20:14), as are each box's date and time, Mark handled and the sideways table on a phone (20:58),
  and Old box first (21:09). Built in #6891.
- **Connecting a live box in place of its preparation box (Cloud services):**
  `mockups/2026-12-23-practice-to-live/` `1-connect-live-*`. Between the business and the buttons,
  the page says what the press ends, then "This can't be undone." in bold on its own line. There is no
  second window, and an ordinary connection shows neither line. Chosen by the owner, 23 Dec 2026
  12:05, "Keep 30 days, words only (Recommended)" (desk
  `done/20261223-0930-b-a2305-1-practice-to-live.md`). Set aside: `1b`, and the words about deleted
  backups in `1`; the final words are the watcher's (A2305, #6939).
- **After going live while connected (Cloud services):** the box moves its Cloud connection over by
  itself, and until then the page is the "Not connected" card with the reports switch. On the main
  box the state line says "Connecting to Waitron Cloud" («Conectando con Waitron Cloud») while the
  box is trying, and "Not connected to Waitron Cloud" once Cloud has refused; under it, "You can
  keep selling." («Puedes seguir vendiendo.»). A refusal is the red line above the buttons, which
  start at the left as Connect to Cloud does; none is filled. A lost request or a key conflict
  offers **Start again**. A plan that belongs to another business, or an account with no active
  owner, offers **Try again** and **Open Waitron Cloud**, never Start again, which would tie the
  live restaurant to the practice business. When Waitron Cloud cannot store the restaurant's
  backups, **Try again** stands alone, because nothing in the account can change that. No sentence
  suggests that somebody else has registered the tax ID. A box that is not the main one keeps "Not
  connected to Waitron Cloud", says that it is not the main box, and has neither the selling
  sentence nor any of these buttons. A failing connection's alert opens this page. Not yet true: Go
  live still refuses a connected box, so no restaurant meets this card before A2581's part 3b. The
  buttons for the plan, the watcher, 28 Dec 2026 23:21; naming the missing owner and the backups,
  the watcher, 23:50; the words and places, lanes J's and P's; not owner decisions (A2581, #7723).
- **The old box after the restaurant goes live on another one (Cloud services):**
  `mockups/2026-12-23-practice-to-live/` `2-old-box-ended-*`. It says that the restaurant sells on
  another box and that Cloud access has ended, with no way to connect again. Shown to the owner in
  A2305's question, 23 Dec 2026 12:05. Set aside: `2b` (#7008).
- **Find a customer:** `~/waitron-campaign/receipts/a2374/built-3/`. Third in the sidebar, with the
  `search` icon. One field, then one table: Customer, Visit, Date, Status, Total. A number typed in
  full comes first, then Coming up, soonest first, then Past, latest first; the two headings show
  only when both have rows. Fifty rows, then Show more. A row opens Edit booking, View details or a
  past booking's facts (576 px wide) over the results. Money paid on a booking shows under its
  visit, as on Bookings. A booking still Booked or Seated, or with any payment, has the ⋮ of
  Bookings at every width; every other row has ›. Bookings has a field that opens this page. Owner,
  23 Dec 2026 15:32: "all of these fields should be searchable from a single text box, using full
  text search"; 24 Dec 2026 13:22: "bo li and li bo should both be searchable" and "it should be a
  single table with search results, and you can click each row to see the details"; 14:03: "we may
  want to search for their orders or bookings or other stuff like that". The look: owner, 24 Dec
  2026 17:37, "Yes, build it (Recommended)" (desk
  `done/20261224-1716-a-a2374-1-find-a-customer.md`). Built in #7216. For administrators, ⋮ beside
  the title holds Copy a customer's data…, which shows the ticks and the selection bar with Download
  ZIP, up to 500 visits at once. Emailed receipts go in as PDFs: owner, 24 Dec 2026 14:03, "yes,
  with receipts". When the copy leaves out a detail that is not known to be the customer's, a plain
  `wt-notice` directly under the bar names it, "Left out of the ZIP: marta@example.com, 612 345
  678." («No incluido en el ZIP: …»), the first three and then "and 4 more"; it stays until the next
  Download ZIP, Cancel or leaving the page. The README in the ZIP says only that something was left
  out (the watcher, 25 Dec 2026 21:12; the words and how long the line stays, lane P's read; not an
  owner decision). `~/waitron-campaign/receipts/a2374/built-5/`. Built in #7239.
- **System > Email, "Guest emails":** `~/waitron-campaign-h/receipts/a2358/drawings-4/` `ready-3`,
  `ready-blank`, `ready-error`, `ready-long`, `ready-es`, `scroll`; the emails are `ready-guest`,
  `ready-default-guest` and `receipt-guest`. Owner, 25 Dec 2026 11:13, "Yes, but make each email
  collapsible." (desk `done/20261224-2302-h-a2358-email-words.md`); as built, 26 Dec 2026 10:35
  (#7247). A card of its own straight after the Mail server card, as wide as it. It shows when the
  venue has its own mail server saved, or on a development box, and never in Demo. It stays hidden
  where email goes through Waitron Cloud, until Cloud carries the words; words already saved are
  kept. Anyone who may manage the system can write them, and they come across at go-live (the
  watcher, 26 Dec 2026 02:01 and 02:04; not owner decisions). Under the heading "Guest emails"
  («Correos a clientes», not the drawing's «Correos para clientes»), "Order ready" («Pedido listo»)
  and "Collection receipt" («Recibo de recogida») are each a `wt-disclosure` with a thin line above
  it, closed at first, with no summary line; headings and boxes run the card's full content width. A
  section with an error is open and cannot be closed. Each holds one box for each of its languages,
  labelled "Message · Spanish": the menu's languages for Order ready, the receipt's for Collection
  receipt. Each box is the ordinary tinted field, starts at two lines and grows with the text; the
  label stays small at the top. Under each box, nearer to it than to the next, a row starts with a
  small muted "Insert", then underlined links 16 px apart: Order number and Venue name for Order
  ready; Receipt number, Total and Venue name for the receipt. A link puts its own name in braces at
  the cursor, in the Dashboard's language, such as {order number}, and is faded while that part is in
  the box. A blank Order ready box shows Waitron's words in muted text after the ↳ arrow; a blank
  receipt box shows only its label. A message may not be longer than 300 characters or hold a web
  address, and one for Order ready may not hold a line break. An error is a red label, a red bottom
  line and a small red sentence under the box, above the Insert row, with "1 field is not valid." in
  red above Save. One Save at the right for the whole card, grey until a word changes and while a box
  has an error, otherwise teal; on a phone it stays at the bottom of the screen while the card
  scrolls. No Cancel, no preview and no explaining sentence. Set aside: the always-open sections, and
  the larger logo in the Order ready emails.

### Guest, box and form pages

- **Emails to guests (receipt, invoice, correction, copy):** `~/waitron-campaign-h/receipts/a2357/`
  `receipt-light`, `receipt-dark`, `copy-light`, `copy-dark`. Approved 24 Dec 2026. The box drawn
  for the PDF stands for the mail app's own. The logo's 4 px white edge is as in
  `edge/guest-wide-es-ESF2-390-dark-true.png`, not the drawings. Patterns, "Emails".
- **Emails that carry a code to staff:** `~/waitron-campaign-h/receipts/a2357/` `invitation-light`,
  `invitation-dark`. Approved 24 Dec 2026. The role line reads "Tus roles: …", not the drawing's "Tu
  rol es …", and the expiry "Caduca: …", not "Caduca el …". Patterns, "Emails".
- **Warnings, certificate reminders and the test email:** no drawing. They follow the layout of
  `receipt-light` and `invitation-light` in `~/waitron-campaign-h/receipts/a2357/`, with no main
  figure. As built: `warnings/final/` in the same folder, such as
  `es-ES-backup.overdue-390-light-true.png`. Patterns, "Emails".
- **The daily report by email:** `~/waitron-campaign-h/receipts/a2357/` `report-light`,
  `report-dark`. Approved 24 Dec 2026. Tips is a row of its own called "Propinas", with its own
  line, not the drawing's indented "Propinas incluidas" (the watcher, 24 Dec 2026 18:39). Patterns,
  "Emails".
- **Hours, missing clock times, bank account, role and account notices to staff:** no drawing. They
  follow the layout of `invitation-light` in the same folder, with no main figure. As built:
  `reports5/final/` there, and `reports5/bank-final/` for the bank account. Patterns, "Emails".
- **Customer menu (the guest's phone):** `shots/guest-menu-mock-18.png`; its
  front page and list of menus, below. Spec: `2026-11-24-customer-menu-design.md`. Approved 24 Nov. On a box with a Cloud address, "Report illegal
  content" («Denunciar contenido ilegal») is the last line of the menu, of each dish or set menu and
  of the list of menus: small, muted and underlined, at the left edge, with a 44 px tap height
  (owner, 22 Dec 2026, D747; built in #6857). On a page with a bar at its foot (the menu, a dish or
  a set menu), the link comes before the bar and is whole above it at the end of the page. The bar
  stays at the foot of the screen on a short page, while a long one scrolls, and at its very end
  (the watcher, 23 Dec 2026 02:07 and 02:33; not an owner decision). **Your order**, the Dashboard's
  preview and the printed menu leave it out.
  **The allergy warning** ("Icons show declared allergens. No icon does not
  mean allergen-free. Tell staff about allergies.") is on the page of every dish and every set menu,
  once, with the same words and look: small and muted under a thin line, after the choices and the
  declarations and before the report link. It shows whether or not anything is declared, and with or
  without ordering. With "Allergies and diets" on, a set menu also keeps "Ask staff about the
  choices in this set menu." under its price. **Your order** and the printed menu leave the warning
  out (the watcher, 28 Dec 2026 01:21; not an owner decision; A2556, #7601).
  **The allergen and diet key:** lane P's `~/waitron-campaign-p/designs/a2556-menu-key/` 1–8. One
  closed line at the end of the menu; Patterns, "Expand and collapse". In the bar at the foot, "View
  order (2)" stands at the left and the total at the right. With larger text the words may take two
  lines, but no word and no amount ever breaks: when the longest word and the total do not fit side
  by side, the total goes on its own line below the words, inside the button. (Frames 7 and 8 still
  draw the old broken price. The total below the words: lane P's read, not an owner decision; #7610.)
  **The restaurant's front page and its list of menus:** `mockups/2026-12-27-department-page/pictures-round-7/19-guest-chooses.png`, frames 21 and 23. The restaurant's name and the language button; when collection is on, **Order for collection** («Pedidos para recoger») with one row, **Order to collect** («Pedir para recoger»); then **Menus** («Cartas»), one row for each online menu by its customer-facing name, in name order in the page's language; then the address with a pin, and "Report illegal content" last. Under Order to collect stands "Now · ready about 13:20" («Ahora · listo sobre las 13:20»); or "Ready at 13:20" («Listo a las 13:20»), the first time on offer, when Now is not; or when ordering opens again; or, with no time to give, "No online orders right now" («Ahora no se aceptan pedidos en línea») while staff pause orders and "Online orders are closed" («Los pedidos en línea están cerrados») otherwise. Each row is a `wt-menu-row` in its own border, a link as a whole, ending in ›. With no online menu, the Menus heading is left out. The list alone shows at `/menu` or `/carta`, and at the restaurant's own address when collection is off; in both places, an only menu opens directly. Both pages use the venue's default customer menu style, or Waitron's light colours where it sets none, and never the phone's dark setting. Owner, 27 Dec 2026 21:29, "yes, proceed". One row for the one collection counter until each department has its own (the watcher, 27 Dec 2026 23:50; not an owner decision). While two or more departments take collection orders and guests cannot yet choose one, the heading and its row are left out, and the ordering page's card says "Online orders are closed" (the watcher, 28 Dec 2026 21:01, for hiding it; the words are lane P's read; not owner decisions; A2523, #7715). Name order, the style and "Ready at" are lane P's reads, not owner decisions (A2523, #7592).
  **Menu addresses:** the Address field shows the host and the word for menus in the site's default language before the typed word: `/menu/` in English and in languages without their own word, `/carta/` in Spanish, Catalan, Valencian and Galician (owner, 27 Dec 2026: "the /menu/ and /order/ should be in the default language of the site"). Links and QR codes carry no language. Every language's word keeps opening the menu (A2523, #7592).
  **Ordering:** `mockups/2026-12-22-online-ordering/` `b1` 1, `c1` 3–4, `s1` 2, `s2` 2. Spec:
  `2026-12-22-online-ordering-design.md` §4. Approved 22 Dec. Built in #6840 for dishes with nothing
  to choose, in #6864 for the other dishes, and in #6881 and #6910 for set menus, on a test page
  only; no guest can order yet. The place is an outlined card under the venue's name, and again in
  **Your order** («Tu pedido»): an icon, the table in bold, its seating area in grey. A counted dish
  with nothing to choose has a round plus, over the photo's lower corner, or at the right of its row
  without a photo. One tap adds one and the plus becomes the count; tapping the count opens − n +
  (`wt-stepper`) under the dish's words. The section strip and its line run to both edges of the
  screen at every width, with or without photos, so a photo's plus never shows beside it while the
  menu scrolls; its words start where the page's words start. The read-only menu's strip keeps to
  the width of the text (the watcher, 23 Dec 2026 01:31 and 02:26; not an owner decision). The bar
  at the foot (`wt-foot-button-bar`) shows "View order (4)" and the total, and opens **Your order**:
  each dish as a row to press ("Changing a dish" below), then Total. A menu that never takes orders
  has no card, plus or bar.
  Not drawn, and not owner decisions: the open − n + on the menu, a row without a photo, and the
  wide layout (A2275, A2394).
  **Changing a dish, in Your order and Our order:** lane P's `~/waitron-campaign-p/designs/a2520/`,
  second round. Built in #7570 (A2520). No guest can use it yet. A guest changes a dish by tapping
  its row, the same in both. Every counted row is the name, "× n" (one included) and the price; a
  weighed dish has its amount. A row that can be changed has a pencil after the number, in the
  page's main colour (`--wt-color-primary-text`), and is pressed as a whole; one that cannot has
  none. The dish's page has its choices, − n + and one button: **Save** («Guardar») with the price,
  or **Remove dish** («Quitar plato») at 0. A weighed dish has its field, with Remove beside Save,
  and so has a set menu in **Your order**. When the controls at the foot do not fit side by side,
  they stand one under the other; a word or an amount never breaks. On **Our order** the number can also go up ("Raising the number of a sent dish", below). Owner, 27 Dec 2026 18:16, "Yes, but only the pencil":
  no sentence says that a row can be tapped.
  **Raising the number of a sent dish, on Our order:** a guest can raise the number of a counted dish that has a pencil, above what was sent, by up to the menu's maximum for one order. Save shows the price of all of them. The extra portions go as a new order, with the same checks, sheets and waiting for a waiter as any order from the table, and get a row of their own. Dishes the guest has not sent yet stay in **Your order**. One Save does one thing: while a changed choice or time is not saved, + stops at the number sent; while the number is above it, the choices are greyed and "When to bring it" is left out. + also stops at the number sent when the dish or a picked choice is sold out, when orders are closed, and on a table that pays first. If the extra portions can no longer be ordered after the guest raised the number, the page returns to the number sent and its price, with the reason as the red line: "Sold out", "That choice is no longer available.", "The menu has changed", "Online orders are closed", "This bill can no longer be changed.", or "The order has changed." when the phone cannot tell what sold out. The line goes when the guest changes a choice, the time or lowers the number, and is not shown on opening the dish. A changed price, or another order waiting for a waiter, keeps the raised number and shows its red line. Changing the quantity after ordering: owner, 27 Dec 2026 12:16; the rest, lane G's build and lane P's reads, not owner decisions (A2549, #7586).
  **A dish's own page, when ordering is on:** `b1` 3, the rows and button of `c2` 1, and `s2` 2 for
  the order's line. A dish with something to choose also has the plus; it opens the dish's page and
  never becomes a count. Choices are plain rows with a line under each, using the shared mark: a
  radio where exactly one answer is needed, a tick where several are allowed or one may be left out,
  and `wt-stepper` at the row's end for an extra that can be taken more than once. The price is at
  the right, before the stepper where there is one. Beside each question's heading, small, are the
  till's words for how many to choose ("Choose 1 to 3"), from the rule both share
  (`packages/shared/src/choice-rule.ts`; the watcher, 22 Dec 2026 22:15 and 22:38; not an owner
  decision). At the maximum of a list that allows several, the other ticks are greyed, and so is
  each stepper's +. The foot holds − 1 + and **Add** with the price, on a plain dish too (the
  watcher, 22 Dec 2026 19:09; not an owner decision). While a choice is missing the button keeps its
  full colour and names it ("Choose Toppings"); a list named as a question shows the question. A tap
  adds nothing and moves to that question (the watcher, 22 Dec 2026 22:15; not an owner decision).
  At the most a guest may order of one dish with the same choices, the button is grey with readable
  words, "Maximum 10", and does nothing. When dishes come together above that maximum, because a
  paid order is changed or the order moves to another menu, **Your order** keeps as many as fit and
  shows "Maximum 50" («Máximo 50») in grey under that dish, until the guest changes it. A set menu
  shows it on its first row. "Some dishes are no longer available." is never used for this (the
  watcher, 28 Dec 2026 04:09; not an owner decision). In **Your order** the choices follow in grey
  under the dish's name, the price is level with the name, and the same dish with different choices
  is a separate line. A choice with an excluded allergen stays, with its reason, and cannot be
  taken: a radio or tick row is greyed, and a counted extra has only its − and + greyed. Not drawn,
  and not owner decisions: variants, the words beside the heading, the stepper in a row, greyed
  choices, the maximum, and the wide layout.
  **A dish sold by weight or measure, when ordering is on:** its plus opens the dish's page. Under
  the price, the description and any sizes is one required field, drawn by `wt-price-input` in the
  menu's field colour, with the unit in grey straight after the number: **Weight** («Peso») in whole
  grams for a dish priced by the kilo or the gram, and **Amount** («Cantidad») for anything else, in
  whole millilitres for a price per litre and in the venue's own unit otherwise. The price above
  keeps its unit, `€90.00/kg` / `90,00 €/kg`. The foot has no − 1 +: **Add** fills it and shows the
  price of what is typed, `€18.00` for 200 g, and stays above the phone's keyboard. While the field
  is empty the button keeps its full colour, shows no price and reads "Enter the weight" («Introduce
  el peso») or "Enter the amount" («Introduce la cantidad»); a tap moves to the field. A refused
  amount has its sentence in red under the field, and the button is grey and says only **Add**: over
  5 kg, "Maximum weight is 5 kg" («El peso máximo es de 5 kg»); over 5 litres, "Maximum 5 l"
  («Máximo 5 l»); over 50 of a venue's own unit, "Maximum 50" («Máximo 50») and the unit; otherwise
  the till's sentence ("Number entry"). Every size takes the dish's unit, so choosing another size
  keeps the amount. Such a dish takes no extras; its options follow the field. Opened from **Your
  order**, the page shows the amount as typed, with **Remove Ham** («Quitar Ham») and **Save**
  («Guardar») with the price; "‹ Your order" («‹ Tu pedido»), the phone's own Back, **Save** and
  **Remove Ham** all return to **Your order**, or to the menu when nothing is left in it. When the
  live menu changes the dish's unit, its line in **Your order** is marked as sold out. (The guest
  types the amount: owner, 24 Dec 2026 09:49; the pages as built: owner, 26 Dec 2026 10:28, "Yes,
  land it (Recommended)", `~/waitron-campaign-shared/desk/done/20261226-0334-g-a2356-weight.md`,
  #7263. The 5 kg limit: the watcher, 24 Dec 2026 10:13; the 5 litres, the 50, the changed unit and
  the return to **Your order**: the watcher, 26 Dec 2026 03:47; one unit for every size: the
  watcher, 26 Dec 2026 03:55; the rest is lane P's read; not owner decisions.) Not drawn: the empty
  field, the refusals, a changed line and the wide layout.
  **A set menu, when ordering is on:** `c2` 1 for its page, and `s2` 2 for the order's line. Its
  card has a pale outline, where the read-only menu's is in the main colour, and the same round plus
  as a dish, after the price; the plus and the name both open its page. The courses are headings in
  the venue's own names, a course that takes either of two reads "Dessert or Coffee", and the dishes
  under them are the rows of a dish's own page: a radio where the course takes one dish,
  `wt-stepper` at the row's end where it takes more ("Starter × 2"). A supplement is at the right as
  "+€4.00", on the read-only menu too. A sold-out dish stays in its place, greyed, with **Sold out**
  («Agotado») under its name, and cannot be taken. The foot is the dish page's: the button names the
  first course still to choose ("Choose Main") and moves to it, then does the same for any open
  question, then says **Add** with the set's price plus its supplements and extras, times the count.
  At the most a guest may order, the card keeps its plus and the page's button is grey, "Maximum 5".
  In **Your order** every set menu is a line of its own, "× 1", even when two are the same, its
  dishes in small grey under the name and a repeated dish as "Soup × 2".
  A set menu with a course that has nothing left to take has no plus and stays readable; when the
  cause is stock, its card is muted and says **Sold out** under its courses. The course names, the
  price, the count beside Add and the separate lines: the watcher, 23 Dec 2026 00:47; not owner
  decisions. Not drawn, and not owner decisions: the plus on the card, the sold-out row, a course
  that takes more than one, the maximum, and the wide layout.
  **A dish with options or extras inside a set menu:** no frame shows this; it uses the rows,
  headings and small rule words of `b1` 3. Once the dish is chosen its questions open under it, one
  step in, with one full-width line under the last answer. Where the course takes more than one,
  each portion has its own questions under its own title, "Soup · 1", "Soup · 2", in the text colour
  and in the size and weight of a dish's name on the menu, so it never looks like a question's
  heading. A missing answer keeps the set from being added: once every course is chosen, the button
  names the first open question ("Choose Temperature"; a list named as a question shows the
  question) and moves to it in the right portion. Choosing another dish drops the answers; taking a
  portion away drops the last one's. An extra's price reads "€1.20", as on a dish's own page. A dish
  whose required or already ticked extra has an excluded allergen is greyed with "Contains a
  selected allergen", and the set's allergen list includes its extras. In **Your order** the answers
  follow the dish in brackets, "Soup (Hot, Croutons), Steak (Medium)"; portions answered alike read
  "Soup (Hot) × 2", and the others are listed separately. Separate answers for each portion: the
  watcher, 23 Dec 2026 00:33; the rest is lane P's read; not owner decisions (#6910).
  **Sold out, closed and a changed menu, when ordering is on:** `c1` 3 and `c2` 4; built in #6919. A
  sold-out dish, or one with nothing left to choose, stays in its place: words muted, photo faded,
  **Sold out** («Agotado») under the price, no plus. Its own page says the same under the price and
  has no bar. When a picked variant sells out, the button says "Choose one" and moves to the
  variants. In **Your order** a sold-out line is muted, with **Sold out** in place of its price,
  level with the name, and is left out of Total and of both figures on View order, which stays even
  at "(0) €0.00"; a sold-out choice is named in grey ("Oil: Sold out"); on
  its page the number can only go down, to 0 to remove it. When orders close, the place card turns to a pale outline, keeps the table and
  its area, and says under them **Online orders are closed** («Los pedidos en línea están
  cerrados»), on the menu, in **Your order** and on a dish's page; the pluses go, the basket stays
  and the page returns to its top. When the menu changes, "The menu has changed" («La carta ha
  cambiado») shows in the text colour under the place card, or under the name on a dish's page
  (`wt-notice`), until the next press; dishes still sold in the same unit take the new
  menu's price, and the others are marked as sold out. A set menu's card without its plus has the main-colour outline. One-line
  notices and keeping the basket: the watcher, 23 Dec 2026 07:01; the count, the total and the new
  price: the watcher, 23 Dec 2026 07:19; not owner decisions. Not drawn, and not owner decisions:
  the menu row, the dish's page, the sold-out choice, closed in **Your order** and on a dish's page,
  the changed-menu line, and the wide layout.
  **Checking the order, when ordering is on:** `c1` 3 and 4; built in #6928. On the test page,
  **Your order** has one main button in the bar at its foot (`wt-foot-button-bar`): **Send to the
  kitchen** («Enviar a cocina») on a table's open, unpaid bill, for a new bill at a seated table, or
  at a free table in an area set to **On**, where the area takes payment afterwards, and
  **Pay** on a collection order. A table's order is also checked by itself when it opens or changes
  (#7099). It checks only the dishes still sold; when none is left there is no button and no line
  above it (the watcher, 23 Dec 2026 08:22). While the box answers, the button shows its spinner. A
  dish the box reports sold out, or no longer on the menu, looks exactly as it does when the live update says so, never in red, except that an order refused when a waiter accepts it also shows the red line below. Every dish past the kitchen's last orders is set aside in the same
  way, with **Sold out** in place of its price and left out of Total (the watcher, 23 Dec 2026
  09:06), and the red line above the button says "A dish in your order is no longer available." («Un
  plato de tu pedido ya no está disponible.»), one sentence however many dishes are late. The same
  red line shows alone when the box cannot name the dish. A dish the box set aside stays so, even
  when its count goes down, until
  the guest removes it or the menu changes. Reloading the page or changing its language forgets both
  the set-aside dishes and the box's prices until the next check. A changed total is the red line
  "The total has changed to €20.00." («El total ha cambiado a 20,00 €.»); the lines, Total and View
  order keep the box's prices, through a later refusal too, until the guest changes the order or the
  menu changes, and the next press sends that total. The changed-total line goes as soon as a live
  change alters which dishes are still sold. Closed orders and a changed menu use the card and the
  line above. Not drawn, and not owner decisions: the spinner, the two red sentences, the late
  dishes' row and the wide layout.
  **Collecting an order, when ordering is on:** `b1` 1–2, `b2` 1, `c1` 1 and 3–4, `c2` 4. Spec:
  `2026-12-22-online-ordering-design.md` §5. Approved 22 Dec; the built pages 24 Dec 2026 09:49,
  once Name and Email took the sand of the drawing (#7033). No guest can use it yet. The place card
  has a bag, "Collect" and the time with its menu ("13:30 · Lunch menu"); the whole card opens "When
  will you collect?" (`wt-step-sheet`), with Now and its estimate, then today's times under each
  menu's name, four equal tiles to a line, and the address with a pin; a full time is left out. When
  the box does not confirm a chosen time, "Request unsuccessful, please try again." shows in red
  under the card and there is no Pay. **Your order** asks for Name and Email under Total, and its
  one button is **Pay** with the total, which checks the order as it sends it; there is no Check
  order. While it is sent, the button shows its spinner, the pencils go, and the time, the fields
  and Menu are locked. A
  lost time shows in red under the card ("13:30 is now full", or "That collection time is no longer
  available."), the card says "Choose another time", the fields go and the button becomes **Choose a
  time**; a total that changed with it is the red line under Total. When the box refuses the order
  itself, the red line above Pay says "Order not accepted." («Pedido no aceptado.») and everything
  stays; when ordering has closed, the card says so and Pay goes. When no answer comes, the order,
  its time and the filled-in fields stay, with the red line and **Try again** at the foot. A reload
  sends the same order again by itself until five minutes after the first press; after that only
  **Try again** does, and it is still the same order (the watcher, 24 Dec 2026 03:22; not an owner
  decision). After payment the page shows the venue's name, "Ready at 13:30", the order's number,
  Received, Preparing and Ready, the address with Map, the dishes, then Total, Tip and Paid, then
  each payment and each refund as a
  row of its own, as on **Our order**, and, until preparation is due to start, **Change order** and
  **Cancel order**. Before payment it says "Waiting for payment",
  or "Order status unavailable" when it cannot read the order, and asks again every ten seconds.
  On a paid order **Back to menu** is always the last button in the bar at the foot, except while
  "Change this order?" or "Cancel this order?" is open. It keeps the order, and the menu shows
  **Your order** («Tu pedido»), also after a finished order. After a second order the menu also
  shows **Your order 24** («Tu pedido 24») for the earlier one until it is collected. After Change
  order the menu shows **Your order 24** at once. (The rows and **Back to menu**: owner, 27 Dec 2026
  16:02, lane P's `~/waitron-campaign-p/designs/a2510/`,
  #7570.) A paid order that is cancelled is kept until all its money is returned, as under
  cancelling below. An order that has expired, or whose key no longer works, is forgotten when
  **Back to menu** is pressed (the watcher, 24 Dec 2026 10:27; not an owner decision). After a
  second failed read in a row **Back to menu** shows too, and the order is kept, as under paying
  below (#7047; not an owner decision). When orders are closed the card keeps its bag and says when
  they open: "Open
  today at 19:00", "Open tomorrow at 09:00" or "Open 28 Dec at 09:00". Not drawn, and not owner
  decisions: waiting for payment, an expired or unavailable order, sending, a refused or unanswered
  order, an unconfirmed time, "Open today", and the wide layout.
  **Paying for a collection order, and ordering again:** `b1` 1, `c1` 4, `c2` 3. Spec:
  `2026-12-22-online-ordering-design.md` §§4, 5, 7 and 12. Approved 22 Dec; the built pages 24 Dec
  2026 09:49 (#7047). No guest can use it yet. **Pay** keeps its spinner, with the order in view,
  until SumUp's page opens, after a decline too. After a declined card the guest is back on **Your
  order** with the time, dishes, total, name and email, the red line "The payment didn't go through"
  («El pago no se ha completado») and one button, **Pay** with the total, which reopens the same
  payment. "‹ Menu" stays at the left above "Your order", in the same place in every state, so
  nothing moves when Pay is pressed. It is greyed until the box has given the payment a number or
  refused it, and it stops an open payment and gives the collection time back before the menu opens
  (the watcher, 24 Dec 2026 07:04; not an owner decision). Until the box says that payment is
  stopped or paid, no other payment can be started, in another tab either. If the page is reloaded
  before the box has confirmed the stop, it says "Waiting for payment" («Esperando el pago») with "‹
  Menu", which asks the box again. When the box cannot email receipts, the order stays with two red
  lines, "The payment didn't go through" and "Receipt email is unavailable." («No se puede enviar el
  recibo por correo electrónico.»), and no button at the foot; "‹ Menu" opens the menu with the
  basket, name and email kept. A changed total is the red line "The total has changed to €8.75.",
  with the new total in the order and on the button. A stopped payment shows the same page with no
  message. A request that fails, or gets no answer in ten seconds, keeps the order and says "Request
  unsuccessful, please try again." above **Try again**. When "‹ Menu" fails after the payment has
  already been stopped, the same red line stands above **Pay** with the total, and "‹ Menu" can be
  pressed again. After **Back to menu** from an order the phone keeps, **Your order** («Tu pedido»)
  at the top of
  the menu, before the language button, opens that order again. A guest whose phone or tab does not
  hold the order sees the venue's name and what became of the payment, in one centred sentence, with
  **Back to menu** at the foot once it is cancelled or refunded. Until the first answer the venue's
  page shows the grey loading shape, and it keeps asking after a failed check. **Order again**
  («Repetir pedido») is a pale-outlined card above the first section, on a phone that has paid for
  an order before and while the basket is empty: the last dishes that can still be ordered ("Roast
  pepper × 2"), at today's prices. It opens **Your order** for review and never sends or pays by
  itself; dishes left out are mentioned once, "Some dishes are no longer available." («Algunos
  platos ya no están disponibles.»). While staff pause collection orders the place card says "No online
  orders right now" («Ahora no se aceptan pedidos en línea») and "Back at 14:30" («De nuevo a las
  14:30»), "Back tomorrow at 08:15" («De nuevo mañana a las 08:15»), or the date for a later day
  (the watcher, 24 Dec 2026 04:11; not an owner decision); with no end set, the first line stands
  alone. The menu stays readable and the basket is kept. Not drawn, and not owner decisions: the
  spinner, a stopped payment, a stop not yet confirmed, the changed total, a failed request and the
  receipt email refusal on this page, the header above "‹ Menu", **Your order** at the top of the
  menu, the payment page without the order, the missing-dishes line, hiding Order again once a dish
  is added, a pause with no end or ending another day, and the wide layout.
  **Following a collection order, and dishes not available online:** `c1` 2. Spec:
  `2026-12-22-online-ordering-design.md` §5. Approved 22 Dec; the built Ready page 24 Dec 2026 09:49
  (#7076). No guest can use it yet. The paid order's page changes by itself, within ten seconds of
  the kitchen's own screens. It says **Preparing** («En preparación») once the first dish is
  started, and **Ready** («Listo») only when every dish is; then the heading "Ready at 13:30"
  becomes "Your order is ready" («Tu pedido está listo»). An order with nothing to cook stays
  **Received** until its promised time, for **Now** too (the watcher, 24 Dec 2026 07:04; not an
  owner decision). Handing any order over ends the steps at once, whatever the kitchen has marked. A
  finished step is a circle filled in the main colour with a tick, its label in grey; the current
  step is a thick ring with its label in bold; a step to come is a pale empty circle. The three
  circles stay level on their line, also when a label takes two lines. Each change is read out once,
  and neither the cursor nor the page moves, unless changing or cancelling closes while its question
  is open, as under cancelling below. Once staff hand the order over, the heading says "Your order
  has been collected" («Tu pedido se ha recogido») and all three steps are finished ones (the
  watcher, 27 Dec 2026 04:33; not an owner decision, #7453). The page speaks the language saved with
  the order, unless the guest picks another. When a pause ends and the chosen time is gone, the red
  line under the Collect card on the menu says "That collection time is no longer available." («Esa
  hora de recogida ya no está disponible.»), at every width (the words: the watcher, 24 Dec 2026
  06:30). A dish sold by weight or measure is ordered online too (the owner, 24 Dec 2026 09:49;
  A2356), as under "A dish sold by weight or measure" above. "Not available online" («No disponible
  en línea») shows under the price, in the look of **Sold out** but without fading, only when the
  published menu does not carry the dish's unit. Not drawn, and not owner decisions: Preparing, the
  page after handover, the dish not available online, the lost time on the menu, and the wide
  layout.
  **Changing or cancelling a collection order, on the guest's phone:** `c1` 1; the cancelled pages
  take their look from `c2` 5; Change order from
  `~/waitron-campaign-p/designs/a2521-button/pictures/`, 1 to 13. Spec:
  `2026-12-22-online-ordering-design.md` §5. Drawing approved 22 Dec; the built pages approved by
  the owner, 24 Dec 2026 16:06, and money returned in part or both ways 17:38 (#7103). Change order:
  owner, 28 Dec 2026 00:36, "Yes, this looks good." (A2521, #7625). The owner, 24 Dec 2026 09:52:
  "customers should be able to cancel their own online orders by following a link in the email,
  assuming that the order has not yet started preparation." No guest can use it yet. Until
  preparation is due to start, the paid order's page has **Change order** («Cambiar pedido») with a
  pencil, then **Cancel order** («Cancelar pedido»), above **Back to menu**, in the bar at the foot
  of the screen (`wt-foot-button-bar`). All are outlined and lettered in the page's main colour,
  never filled. An order for **Now** has neither Change order nor Cancel order. Change order is also absent while online orders are closed or paused, while two or more departments take collection orders (until guests can choose one; the watcher, 28 Dec 2026 21:34; not an owner decision), after any refund, after staff cancel a dish, and
  on orders placed before the box saved their dishes (the last three: the watcher, 28 Dec 2026
  01:23; not an owner decision). The dishes of a paid order have no pencil, and
  there is no Add dishes (the owner, 27 Dec 2026 21:36,
  "One Change order button (Recommended)").
  An earlier refund made in Waitron does not take **Cancel order** away (the owner, 25 Dec
  2026 11:12, "Land it, lift both next";
  #7232).
  Pressing **Cancel order** asks "Cancel this order?" («¿Cancelar este pedido?») in bold in the same
  bar, above **Keep order** («Mantener pedido») and then **Yes, cancel order** («Sí, cancelar
  pedido»), both outlined. While it is sent, **Yes, cancel order** shows its spinner and **Keep
  order** is faded. When the box refuses because it is too late, or cancelling closes while the
  question is open, the buttons go and the red line in the bar says "This order can no longer be
  cancelled." («Ya no se puede cancelar este pedido.») until the order's next step. A request that
  fails, or gets no answer in ten seconds, says "Request unsuccessful, please try again." above
  **Cancel order**, until it is pressed again or the order's next step; if cancelling closes first,
  the line becomes "This order can no longer be cancelled." When the restaurant cannot return money
  to the card at that moment, nothing is cancelled: the order's page stays as it was, and the red
  line says "The order could not be cancelled." («No se ha podido cancelar el pedido.») above a
  filled **Call +34 910 000 000** («Llamar al +34 910 000 000») and then **Cancel order**, or above
  **Cancel order** alone when there is no telephone number, until **Cancel order** is pressed again
  or the order's next step; when cancelling closes, only **Cancel order** goes. A step first shown
  by the check made straight after a refusal removes none of these lines. The focus goes to the
  question, then to the heading or the first button that is left. **Change order** asks "Change this
  order?" («¿Cambiar este pedido?») in the same shape, with one sentence under it: "We cancel this
  order and refund €34.50 to your card. You then change the dishes and pay again." («Cancelamos este
  pedido y devolvemos 34,50 € a tu tarjeta. Luego cambias los platos y vuelves a pagar.»), above
  **Keep order** and **Yes, change order** («Sí, cambiar pedido»). Then **Your order** opens with
  the dishes, choices and time. "Nothing is ordered until you pay." («No hay ningún pedido hasta que
  pagues.») stands under the place card, or under its red line, until the new order is paid or Your
  order is empty. The dishes join any already there, up to the maximum. Sold-out dishes and a lost
  time show at once. A dish that is gone, or has lost a choice or an extra, is left out with "Some
  dishes are no longer available." The red line "The total has changed to €35.50." compares with the
  amount paid, only when every dish came back, none is sold out and Your order was empty before.
  When it is too late, the red line says "This order can no longer be changed." («Ya no se puede
  cambiar este pedido.») above **Back to menu**. When the card cannot be refunded, it says "The
  order could not be changed." («No se ha podido cambiar el pedido.») above **Call**, **Change
  order** and **Back to menu**; after either button is refused for this reason, the other goes. When online orders close or pause, or a second department starts to take collection orders, the same line stands above **Cancel order** and **Back to menu**,
  without **Call**, until orders open again. A request with no answer keeps both buttons. If the
  order was cancelled but its dishes cannot return yet, because orders have closed, a second department has started to take them or the box is busy, the page says "Order cancelled"; the dishes open in Your order when the page can next bring
  them back. A paid order that is cancelled has the heading "Order cancelled" («Pedido cancelado»),
  its number, and **Back to menu** in the bar at the foot. Its sentences about the money stand above
  its rows, whose
  dishes are all marked Cancelled. No sentence says anything about money until the card company
  answers, not even about an earlier refund, which would read as
  all of it; then "€23.00 refunded to your card" («Se han devuelto 23,00 € a tu tarjeta»), with an
  earlier refund counted in. When all the money had already gone back, it shows the amount at once.
  If the card company refuses, it says "The restaurant will return your money." («El restaurante te devolverá el dinero.»), with a filled **Call +34 910 000 000** above
  **Back to menu**; with no telephone number, the sentence stands alone. When SumUp already shows
  the whole payment refunded, the page says "€23.00 refunded to your card" instead, with no **Call**
  (not an owner decision; A1342, #7187). When the restaurant returns
  all the money another way, it says "€23.00 returned by the restaurant" («El restaurante te ha
  devuelto 23,00 €»), without **Call**. Money returned both ways has one line for each amount, the
  card's first: "€13.00 refunded to your card", then "€10.00 returned by the restaurant". When only
  part has been returned, the line or lines for that part come first, then "The restaurant will
  return the rest of your money." («El restaurante te devolverá el resto del dinero.»), and **Call**
  stays. Until all the money is returned, **Back to menu** keeps the order, and **Your order** at
  the top of the menu opens it again in the same tab (the watcher, 24 Dec 2026 14:36; not an owner
  decision). A new order does not remove it. Once the new order is paid, its page and the menu have
  an outlined button at the top with the
  cancelled order's number, **Your order 24** («Tu pedido 24»). The cancelled order's page then has
  **Your order** («Tu pedido») at the top, which returns to the new order, and **Back to menu** at
  the foot.
  Changing the language keeps the same order open. **Your order 24** goes once that page has shown
  that all the money was returned (the watcher, 24 Dec 2026 14:52; not an owner decision) and, after Change order, no dishes are still waiting to return to Your order. A day after the collection time the box closes
  the page of every order, and the phone can no longer show this one. Not drawn: every state of
  cancelling but **Cancel order** itself, and Change order while online orders are closed or paused.
  Not owner decisions: sending, the refusal when it is too late, a failed request, the pages without
  a telephone number, the button for an earlier order, and the wide layout.
  **The emails of a collection order** (no frame). Spec: `2026-12-22-online-ordering-design.md` §5,
  "the receipt with a link to the page, and one when ready". The words of both emails approved by
  the owner, 24 Dec 2026 09:54 (#7092); the second in its look, 24 Dec 2026 17:39 (#7102). No guest
  can use it yet. The receipt email is the one in Patterns, "Emails", with **View order** («Ver
  pedido») as its button to the order's page, in the receipt's language, Basque included («Ikusi
  eskaera»). The venue's own message, where it has written one in that language, stands between the
  total and the button, on the receipt only and not on a full invoice or a correction, and is left
  out when the receipt goes to an address other than the order's or the order's link no longer
  works. With none, there is no message and no gap. The formatted version shows no address; the plain-text version writes it on its own
  line under the label. The receipt goes without the link when the box has no public address or the
  order's link no longer works, when it is sent to an address other than the order's, and through
  Waitron Cloud until Cloud says it accepts these emails. The second email also follows Patterns,
  "Emails", from the venue's own mail server or from Waitron Cloud. It has no link and no
  PDF, and is in the language of the menu the guest ordered from. Where neither the venue nor
  Waitron has words in it, it is in the venue's default language, or in English where Waitron lacks
  that too.
  Its subject is "Your order 42 is ready" («Tu pedido 42 está listo»). The formatted version shows
  the venue's logo (not from Waitron Cloud) and name, "Your order is ready" («Tu pedido está listo»), then "Your number" («Tu
  número») above a large 42. The plain-text version is the subject's sentence, with the venue's name
  on its own line. Where the venue has written its own words in that language, they replace the
  subject, the heading and the plain-text sentence. They need not include the number; the formatted
  version shows the large 42 either way. Waitron Cloud does not carry the venue's words yet. The
  number has no "No.", as on the guest's page. It goes about 30 seconds after
  the whole order is ready to hand over, or after the promised time when there is nothing to cook,
  once, and never after hand-over or cancelling; Cloud sends it under the same condition as the
  link. **System → Email** lists one that could not be delivered as "Order ready" («Pedido listo»).
  Not owner decisions: the languages, a receipt without its link, the 30 seconds and no link in the
  second email (the watcher, 24 Dec 2026 01:51 and 02:20).
  **Our order, for a phone that scanned a table:** `mockups/2026-12-22-online-ordering/` `s2` 1,
  `s1` 4, `s4` 1, 2 and 4, and `s6` 3–4. Spec: `2026-12-22-online-ordering-design.md` §6. Approved
  22 Dec; the built page approved 24 Dec 2026 (#7010). No guest can use it yet. With several bills,
  or with a single one after a first order was not sent because the table already had a bill,
  **Which bill is yours?** («¿Cuál es tu cuenta?») lists each bill's number and name, each ending in
  ›. Once a bill is open, the table card shows its name, or its number when it has none (the
  watcher, 24 Dec 2026 09:01; not an owner decision), and ends in ⌄, which does not turn; tapping it
  opens the same list under the card, with the bill in use ticked and no ›. **Menu** and **Our
  order** («Nuestro pedido») are `wt-tabs` under the card. View order stays at the foot of **Menu**
  and is not on **Our order**. Dishes sit under their course, headed as on a set menu's page, with
  "After Mains" («Después de Principales») in grey at the right of a course still to come, whose
  waiting dishes have no badge. Dishes, choices, extras, courses and set menus are named in the
  language the guest chose. A dish ordered on its own, with its choices and extras, takes its name
  from the menu now on sale, or keeps the name saved when it was ordered if it is no longer on the
  table's menus. A set menu, and a dish ordered inside it with its choices and extras, take their
  names from the version of that set menu recorded on the bill, even after it changes or leaves the
  menu (the watcher, 23 Dec 2026 23:30 and 23:52; not an owner decision). A row is the name, then
  the amount ("Water × 2", "Ham 350 g"), with a pencil when it can be changed ("Changing a dish"),
  its choices in grey under it ("Medium"), with the price level with the name and the kitchen's word
  under the price as
  a status badge. Each extra follows on a line of its own, 16 px in and grey, with its count or
  weight over all the dishes on the row and its own price level with it ("Bread × 4",
  "Butter 120 g"). The dish's price leaves its extras out (the extras: the watcher, 27 Dec 2026
  14:19, A2527, #7533; not an owner decision). The kitchen's words
  are Not started, Sent, Being prepared, Ready or
  Served, or Later when a dish waits and its course cannot say what it follows. A set menu's dish
  says "In Lunch special" («En Menú del día») in grey and shows no price, or a supplement as
  "+€2.00"; a paid extra on it shows its own price without a plus, and a free one shows none (as
  built; not an owner decision); the set follows the dishes with its one price. A cancelled
  dish that is still charged
  keeps its price and says "Cancelled, charged" («Cancelado, se cobra») in place of the kitchen's
  word; when only part of a row is cancelled, "1 cancelled, charged" («Cancelaciones con cargo: 1»)
  shows above the kitchen's word. A dish taken off stays under its course, in the venue's course
  order, at €0.00 and marked **Cancelled** («Cancelado»); when only part of a row is taken off, that
  part is a row
  of its own directly under what remains. Then
  **Discount**, when there is one off the whole bill, and **Total**; the rows always add up to Total
  (the watcher, 23 Dec 2026 22:07; not an owner decision). Once money has been paid or is being paid
  by card, Total, Tip, Paid, Card payment in progress and
  Still to pay take the place of Total alone, and each payment and each refund follows as a row of
  its own; card digits and tip show only on the phone that paid. Money the restaurant still owes is
  the bold last line **To be returned** («Por devolver»). (The dishes taken off, the payment rows
  and
  To be returned: owner, 27 Dec 2026 16:02, lane P's `~/waitron-campaign-p/designs/a2510/`, #7570.
  Card payment in progress: not an owner decision.) A bill with nothing on it says "Nothing ordered
  yet".
  When the table cannot take orders, the reason shows under the card, the page returns to its top
  and the bill stays. That includes a zone switched Off while guests are eating. A phone with a bill
  open keeps, until its visit ends, the table card with the party's list of bills, **Our order**,
  **Call waiter** when it is normally offered, **Share QR code** while the bill is unpaid (not in a
  zone switched Off), and **Pay** or **Ask for the bill** while something is owed, except on a
  printed or reopened bill, where "Paying a table's bill by phone" below says what shows. A bill
  moved on its own keeps its card without a list, as with ordering on. A phone with no bill open
  sees the menu only. That covers a phone that scans while the zone is Off, one whose
  emptied bill staff have closed, and one whose guest has started their own bill but not sent an
  order (A2417; lane P's reads and the watcher, 26 Dec 2026 01:52 and 02:48; not an owner decision).
  On a wide screen the bill is as wide as **Your order**. Not drawn or shown to the owner, and not
  owner decisions: the list opening under the card, a weighed dish, the empty bill and the wide
  layout.
  **Starting your own bill, for a phone that scanned a table:**
  `mockups/2026-12-22-online-ordering/` `s4` 1–3. Spec: `2026-12-22-online-ordering-design.md` §6.
  Approved 22 Dec; the built pages 24 Dec 2026 10:00 (#7141), as the watcher records. No guest can
  use it yet. **Start my own bill** («Abrir mi propia cuenta»), an outlined button with a plus, is
  the last thing under the list of bills. It is there when the list opens from the table card too,
  even with one bill, and under the question after an order was not sent because the table already
  had a bill. It is not offered while the table cannot take orders, where guests pay before sending,
  on a phone following a bill that was moved on its own, or on a phone that sees no bill. It opens a
  `wt-step-sheet` with the same title, **Your name** («Tu nombre»), required and at most 40 letters,
  the sentence "Dishes already ordered stay where they are." («Los platos ya pedidos se quedan donde
  están.») 16 px below the field and 16 px above the button, and **Start bill** («Abrir cuenta»),
  all on one left edge. The sentence stays because without it a guest could think their earlier
  dishes came along, and leave them unpaid (lane P's read). The sheet closes by its grab bar, a tap
  outside or Escape, and stays above the phone's keyboard. No bill exists until the first order is
  sent. Until then the table card, on the menu and in **Your order**, already shows the guest's
  name, and the opened list shows that name ticked under the bills. Once the order is sent the card
  keeps the name, and the list shows the new bill's number with the name under it. The choice stays
  through a reload, until the guest picks another bill, sends the order or the visit ends. When the
  guest's bill is paid and another is open, **Your order** asks "Which bill is yours?" and lists
  only the open bills and **Start my own bill** (the watcher, 24 Dec 2026 06:30, and lane P's read;
  not an owner decision). Once every bill the phone sees is paid, a new order starts a new bill
  without asking a name; if another phone has opened a bill meanwhile, the order is not sent and the
  question is asked under the red line, as in "Sending an order from a table" below (the watcher, 24
  Dec 2026 21:58; not an owner decision). If the last open bill is paid while an order is on its
  way, "Order not accepted." shows without Send until the next press; Send then starts a new bill.
  Not drawn, and not owner decisions: the list opening under the card, the card and the ticked row
  with the guest's name, the paid cases, the empty-name message and the wide layout.
  **Calling a waiter and asking for the bill:** `mockups/2026-12-22-online-ordering/` `s1` 2, `s2`
  1, `s4` 1, 2 and 4, `s6` 3. Spec: `2026-12-22-online-ordering-design.md` §6. Approved 22 Dec; the
  built page approved 24 Dec 2026 (#7019). No guest can use it yet. **Call waiter** («Llamar al
  camarero») is at the right of the table card, or under it once a bill is open, because that card
  is itself a button: beside **Share QR code** ("Sharing the bill" below), or full width when that
  is not offered. At a table booked soon it is the main button in the bar at the foot. It is not on
  a dish's page (the watcher, 24 Dec 2026 01:05), except in the allergy sheet when a dish is
  changed. After a press the card's second line says "Calling a waiter" («Llamando a un camarero»),
  then "A waiter is on the way" («Un camarero va de camino») for two minutes, and then the button
  returns. The reply is read out without moving the focus (the watcher, 24 Dec 2026 01:18). It is
  offered where the area is open, and after menu hours to a seated party in an open area (the
  watcher, 23 Dec 2026 23:52). **Ask for the bill** («Pedir la cuenta») is the main button in the
  bar at the foot of **Our order**, where guests cannot pay by phone, while something is owed; then
  "Bill requested" («Cuenta pedida») takes its place. It is the button for a restaurant with phone
  payment off (owner, 24 Dec 2026 10:00, "Ask for the bill (Recommended)"); elsewhere
  **Pay** takes its place, as in "Paying a table's bill by phone" below. A failure is the red line:
  under the table card or above Call waiter for a call, above the button in the foot bar. Not shown
  to the owner, and not owner decisions: the calling state, the failures and the wide layout.
  **Sharing the bill:** lane P's A2457 frames 1–5. Approved by the owner 26 Dec 2026 13:56, "Yes,
  build it (Recommended)"; built in #7400. No guest can use it yet. **Share QR code** («Compartir
  QR») is an outlined button under the table card, on **Menu** and **Our order**, while the phone
  has an unpaid bill open. It stands beside **Call waiter**, 12 px apart. The two are equally wide
  where each one's words fit half the line, and go one under the other when both do not fit on it;
  one alone takes the whole line. On a bill moved on its own, **Call waiter** stays in the card and
  **Share QR code** has the line under it. It stays while the list of bills is open, and shares the
  ticked bill. It is not offered on a dish's page, in **Your order**, on the paying pages, after the
  table codes were replaced, or while table ordering is Off in the area where the bill now is
  (owner, 26 Dec 2026 22:59, "show qr code shouldn't be available if order-from-table is disabled").
  An area that is only closed for now still offers it. It opens a `wt-step-sheet` with the same
  title, the table and the bill's name or number in bold, the code, and one main button: **Send
  link** («Enviar enlace»), which opens the phone's own list of apps, or **Copy link** («Copiar
  enlace») where there is none, which shows a tick and "Copied" («Copiado») for two seconds. The
  code stands on a white rounded square of 272 px, on a dark menu too, with a white border four of
  its squares wide; it is smaller only when the window is under 496 px tall, as on a phone held
  sideways, and never under 96 px. Failures are the red line above the button: "Could not copy."
  («No se ha podido copiar.»), or "Request unsuccessful, please try again.", with **Try again** when
  the code could not be drawn. The link stops opening when the bill is paid, when it is cancelled
  and its money given back, the table is finished, the table codes are replaced, or twelve hours
  have passed since the first phone scanned. It does not open while table ordering is Off in the
  bill's area either (lane N's reading of the owner's words, not an owner decision). A link that
  does not open shows the menu with "This link is no longer valid." («Este enlace ya no es válido.»)
  as the red line under the restaurant's name, until the next press. The second guest lands on the
  shared bill and can also open the table's other bills that the first guest can, as anybody who
  scans the table's code can (the watcher, 26 Dec 2026 17:53; not an owner decision). Not drawn, and
  not owner decisions: the button while the list of bills is open, the loading and failed states,
  the dead link's page and the sideways size.
  **Sending an order from a table:** `mockups/2026-12-22-online-ordering/` `s1` 2–4 and `s6` 1–2.
  Spec: `2026-12-22-online-ordering-design.md` §6. Approved 22 Dec; the built pages 24 Dec 2026
  10:00 (#7099, #7130, #7141), as the watcher records. No guest can use it yet. **Send to the
  kitchen** («Enviar a cocina») is the main button of **Your order** on a table's open bill, for a
  new bill at a seated table ("Starting your own bill" above), and at a free table in an area set to
  **On**, with the replies under checking above. Menu and Our order appear once the phone has an
  open bill, or while its order waits for a waiter ("An order that waits for a waiter" below). At a
  free table the first order waits for a waiter; accepting it seats the guests and starts the
  table's first bill, without a name; looking at the menu and checking prices leave the table free.
  When the last party still holds the table but is ready to be finished, accepting that order
  finishes that party first. While a party that has paid is still waiting for food, a phone that
  scans the table sees no bill, and never the earlier guests' bills or names; Send makes the order
  wait for a waiter, as at a free table (the watcher, 24 Dec 2026 22:13 and 27 Dec 2026 13:26; not
  an owner decision). In both cases, when staff have opened one bill meanwhile, accepting puts the
  order on it; with none open it starts one without a name; with several open the order is refused
  and the phone asks "Which bill is yours?" (the watcher, 27 Dec 2026 13:54; not an owner decision).
  Where guests pay before the kitchen cooks, the order keeps its own bill (the watcher, 28 Dec 2026
  00:20; not an owner decision). It is asked about allergies again, in the sheet below, even when
  the party has already answered, and the box refuses its order without an answer. The box cannot
  tell a late arrival from a new party, so the earlier answers stay, and the new guest may be warned
  about an earlier guest's allergy, until staff finish the table or change the answers (the watcher,
  24 Dec 2026 22:13 and 22:36; not an owner decision; #7149). A phone that scanned before the table
  paid still sees its paid bills and can start another. The party's first order opens a
  `wt-step-sheet`, "Before we send it" («Antes de enviarlo»), over **Your order**. It asks "How many
  are you?" («¿Cuántos sois?»), ten round `wt-choice-tile` pills of which 10+ opens `wt-stepper`,
  and "Any allergies?" («¿Alguna alergia?»), the till's two side-by-side tiles, No and Yes. A number
  staff already gave is not asked again (the watcher, 24 Dec 2026 02:20; not an owner decision).
  Nothing is picked at first, and the sheet's Send stays pale until both are answered. Yes opens the
  14 allergens in the same sheet, under "Allergic to" («Alergia a»), with `allergenChoices`, and at
  least one is needed. Each question is a heading in the phone's question style and names its group.
  The questions scroll and Send stays in view at the sheet's foot. When a dish declares an allergen
  given at the table, Send first opens a sheet, "Contains a selected allergen" («Contiene un
  alérgeno seleccionado»), on every order. It lists only those dishes, then
  **Send to the kitchen** and **Call waiter**; only Send in the sheet sends them. The box refuses an
  order when a dish matches an allergy the phone had not shown, and nothing is sent (#7106; the
  watcher, 24 Dec 2026 16:40; not an owner decision). After a refusal for a new allergy or a new
  total, the sheet opens by itself while such a dish is in the order, and after a reload once the
  phone has checked again. A new total is the red line above its Send. After a refusal about the
  table or the bill it stays closed, and the next press of Send opens it. Each dish is a row with
  its allergens in red under its name and **Remove** («Quitar») at the right, with a line between
  rows; the sheet stays open after Remove until no such dish is left or the new price check fails.
  It never says who has the allergy, and never calls a dish safe. While the order is on its way Send
  shows its spinner and nothing can be changed; then **Our order** opens, with the dishes on the
  bill or, when a waiter must accept them first, the waiting order. The focus moves to its tab, back
  to Send after a refusal that opens no sheet, when a sheet closes or when an order gets no answer,
  to the next **Remove** while such dishes are left, or to "Which bill is yours?" when the table was
  already seated. When another phone or a waiter seated the table first,
  **Your order** stays open at its top, or opens again after an unanswered order, a reload or a
  refusal when a waiter accepts, with the red line "Order not sent: this table already has a bill."
  («Pedido no enviado: esta mesa ya tiene una cuenta.») over "Which bill is yours?". The dishes and
  allergies are kept, and nothing is sent until the guest picks a bill or starts their own, which
  clears the line, and presses Send again. If the page is reloaded after that refusal, the question
  is still asked, on the menu, without the line. With no answer after about 30 seconds, the order
  shows read-only, drawn as **Your order**, with the red line "Request unsuccessful, please try
  again." and Send in the bar at the foot. Send repeats the same order and never doubles it. After a
  reload the phone repeats it by itself only within five minutes of the first press (the watcher, 24
  Dec 2026 02:20; not an owner decision). When the check in **Your order** fails, the same red line
  shows and Send checks again. When the box refuses the order for a reason other than a new allergy,
  a new total or a dish, the red line above Send, in the allergen sheet when that is open, says why:
  a card payment or a refund in progress on the bill, a bill that has reached its limit, or "This
  bill is ready for payment, so it cannot be changed." («Esta cuenta ya está lista para cobrar, así
  que no se puede cambiar.»). For anything else about the table or the bill, except a table that
  already has a bill, another order waiting there, a declined table or a missing number of guests,
  it says "Order not accepted." («Pedido no aceptado.»), as on a collection order. Where there is no
  Send, the line shows once, under the table card, or under the venue's name once the visit has
  ended. The order is kept while the visit lasts. "Order not accepted." goes at the next press; a
  reason about the bill can stay until the guest changes the order, leaves **Your order** or sends
  the order again, or until Send goes (the line's place and the reason, the watcher, 24 Dec 2026
  16:50; not an owner decision). Not drawn, and not owner decisions: the allergens in the same
  sheet, 10+ opened, the allergens under a dish's name, the spinner, the order not sent, the table
  that has paid, the unanswered order, the refusals and the wide layout.
  **An order that waits for a waiter, on the guest's phone:** built in #7279 (A2360). No guest can
  use it yet. It is the first order at a table no waiter has seated, an order from a phone that
  scans once the party has paid but is still waiting for food, and any order that takes the table
  past its limit of items or money in ten minutes. A waiter accepts or declines it on the till ("A
  guest's order that waits for a waiter"). While the order waits, the page stays the table's page
  with **Our order** open, also at a table with no bill yet. Under the tabs, "Waiting for a waiter
  to accept your order" («Esperando a que un camarero acepte tu pedido») is in the text colour at
  the size of the dishes. Then come the dishes, in the weight of the bill's rows, each with its
  amount after its name ("Roast pepper × 2", one dish its name alone), and "This order" («Este
  pedido»). They have no pencil. When the table has a bill, its name or number ("Bill 1", «Cuenta
  1») follows as a heading in the course-heading style, about 24 px under "This order", then its
  rows and its Total. That Total leaves the waiting dishes out. **Change order** («Cambiar pedido»)
  is an outlined button in the bar at the foot, lettered in the main colour, above Pay or Ask for
  the bill. The table card keeps the bill's name and its list, with Call waiter under it; at a table
  with no bill, Call waiter is in the card. **Menu** can be read but has no pluses and no View
  order, because one order can wait per table. On a wide screen the card, the tabs, the dishes and
  the buttons share the width of **Your order**. The phone asks the box every ten seconds, and after
  a reload it shows the same waiting order and never sends it twice. If phone orders are switched
  Off meanwhile, a phone with a bill also reads "Online orders are closed" under the card, and a
  phone with no bill keeps the waiting order and Change order without the table card. When a waiter
  accepts, **Our order** shows the dishes on the bill, with "Sent" («Enviado») under the table card
  until the next press or the next change to the bill on the phone, whichever comes first. If the
  first bill the phone reads after that is already paid, or already shows all this phone's dishes as
  served, as when the phone was locked meanwhile, the line goes at once. While a paying page is
  open, only a press clears it (the watcher, 29 Dec 2026 05:20 and 05:51, A2592, #7772; not an
  owner decision). After Decline, "Order declined: phone ordering is closed for this table."
  («Pedido rechazado: ya no se puede pedir desde el móvil en esta mesa.») is the red line under the
  table card, whose outline is pale. The dishes stay in the basket, and there are no pluses, no View
  order and no Send until a waiter seats the table or allows online orders, when the line goes at
  the guest's next press. Other phones at that table, and this one after a reload, say "Online
  orders are closed". Change order takes the order back from the waiter at once and opens the menu,
  with the dishes in the basket and View order at the foot. "Order not sent." («Pedido no
  enviado.»), in the text colour, is under the table card until the next press, and the focus is on
  the venue's name. When the box refuses an order as a waiter accepts it, **Your order** opens with
  the reason in red above Send: "Order not sent: the number of guests is missing." («Pedido no
  enviado: falta el número de comensales.»), the new total, or "Order not accepted." when it has no
  sentence of its own. For a dish no longer sold it says "A dish in your order is no longer
  available." («Un plato de tu pedido ya no está disponible.») until the next press, under the table
  card when there is no Send. When the visit has ended for new orders but the phone still has its
  bill, as after staff replace the table's code, it says "Order not sent." in red until the next
  press. With orders closed that line is under "Online orders are closed", there is no Send, and the
  dishes stay in the basket. When the area has closed by the time the box refuses the order, for
  whatever reason, the menu opens with "This area is closed" («Esta zona está cerrada») and that red
  line under it, until the next press. When the table was seated meanwhile, it asks "Which bill is
  yours?" with no bill chosen, as in "Sending an order from a table". If the visit ends and the
  phone has no bill, the menu shows "This visit has ended." under the venue's name. A second phone
  that sends meanwhile keeps its basket and reads "Another order at this table is waiting for a
  waiter to accept it." («Otro pedido de esta mesa está esperando a que un camarero lo acepte.»)
  above Send. The button's words: the owner, 25 Dec 2026 11:20, "use change order or edit order
  instead of take back. Otherwise good to land.", on pictures of the waiting order, the waiting
  order at a table with a bill, the declined order and the accepted one. Not owner decisions: the
  amount after the dish here (the watcher, 25 Dec 2026 11:20), the button's other languages (11:29;
  «Cambiar pedido» since A2521), "Order not sent." and the closed area (the watcher, 26 Dec 2026
  04:33 and 06:05), what follows Change order, the refusals and orders switched Off.
  **Ordering at a table that pays first, on the guest's phone:** lane P's
  `~/waitron-campaign-p/designs/a2375/` frames 1 to 8, 10, 14 and 16,
  and `~/waitron-campaign-p/designs/a2375-sold-out/` frames 4 and 5, except that the sum in frame 4
  includes the tip. Built in #7410 (A2375). No guest can use it yet. **Your order**'s button, and
  the one in its sheets, is "Pay €34.50" («Pagar 34,50 €»), or **Send order** («Enviar pedido») when
  a waiter must accept first. The waiting order then says "Waiting for a waiter to accept your
  order. Then you pay." («Esperando a que un camarero acepte tu pedido. Después, pagas.») After
  Accept the same place says "Order accepted. Pay to send it to the kitchen." («Pedido aceptado.
  Paga para enviarlo a cocina.»), with **Change order** above
  a filled Pay. When staff press Pay on the till and the order has changed since it was accepted, it waits for a waiter again. An open tip page closes, and **Our order** says "Waiting for a waiter to accept your order. Then you pay." with the dishes that are left, their new prices, the new total and **Change order**. Pay returns with the new amount only after Accept. Between that sentence and the dishes, in the look of the Paid page's lists but set left, 16 px above and below, it says "No longer available" («Ya no está disponible», or «Ya no están disponibles» for more than one; one weighed dish is one) in bold, with the names of the dishes that went, as "Roast pepper × 2, Soup". "The total has changed to €8.00." («El total ha cambiado a 8,00 €.») follows in bold, or stands there alone when no dish went, only when a dish that stays has another price than when the guest ordered it and the total differs from the one the guest first sent. When a dish went and the other prices are the same, that line is left out, because the missing dish explains the total. When prices changed but the total did not, nothing is said and the new prices stand beside their dishes. These lines stay after Accept and after a reload, follow a second change, and are read out with the sentence. When a dish now declares an allergen the guest gave and the phone had not shown it, the order closes instead: **Your order** opens with its dishes and the guest's answers kept, and the sheet "Contains a selected allergen" opens by itself. Nothing is sent until the guest presses its button. While an order waits there, a bill with nothing on it is not shown; otherwise it
  says "Nothing ordered yet". Pay opens the tip and email page of "Paying a table's bill by phone",
  without the choice of what to pay. On every paying page Back names the page it opens: "‹ Your
  order", with the dishes kept and no message, or "‹ Our order" after an Accept. When the order
  cannot be taken back, the tip page stays, with "Request unsuccessful, please try again." above
  Pay. The box checks the dishes before any money is taken. When one has gone, **Your order** opens
  with "A dish in your order is no longer available." and Pay for the rest; when only a price has
  changed, with "The total has changed to €X."; when the menu has changed, with "The menu has
  changed", the dishes the phone finds on the new menu and Pay with the new total. A dish whose old
  menu line is gone stays in the order if exactly one line of the new menu sells the same product
  with the same unit, size and choices; it takes the new price. Two portions that match the same new
  line are added together, up to the menu's maximum for one order. A dish that cannot be matched, or
  a portion over that maximum, is left out and named in the text colour (`wt-notice`): "Roast pepper
  · No longer available" («Roast pepper · Ya no está disponible»), each on its own row. These lines
  stand under "The menu has changed", or under the refusal that takes its place, in **Your order**
  and under the place card on the menu, never on a dish's page. They stay after "The menu has
  changed" goes, until the order or the menu next changes. A set menu, or a dish still on its old
  line that can no longer be ordered as chosen, stays as a row marked **Sold out**. When dishes were
  left out and no row remains, there is no Total. When no menu is
  running, the menu opens with "Order not sent." in red and the dishes are kept. "Phone payment is
  unavailable." stays on the paying page, above Pay. A refused card says "The payment didn't go
  through" and "Order not sent." in bold, with Pay; the refusal does not stop the payment, but Back
  does, and so do Cancel payment on the till, the end of the visit and the end of the business day.
  Waitron sets no time limit on it (owner, 27 Dec 2026 01:01, "There wasn't supposed to be any
  timeout on that page. The order simply isn't placed until they pay."; #7466). After the card is charged, "Being paid online" stays, with Back greyed, until the box has said what went to the kitchen; if the visit has ended, **Paid** shows without that. **Paid** adds "Sent to the kitchen" («Enviado a cocina») only when every dish left on the order went, and names the dishes only when one is missing. The box checks the dishes again when the money arrives, at the price paid. When a dish has sold out or its menu has ended, **Paid** keeps the sum charged as its title and shows two blocks, 16 px apart, each a bold heading with its dishes below, as "Lemonade × 2, Hake" or "Hake 200 g": "Sent to the kitchen", then "No longer available" («Ya no está disponible», or «Ya no están disponibles» for more than one; one weighed dish is one). The names are in the menu's language, and follow it when the guest changes language. The second block ends with "The restaurant will return €19.00." («El restaurante te devolverá 19,00 €.»). The first block, names included, is left out when a dish left on the order did not reach the kitchen. A dish whose choice or extra has gone counts as gone, under its own name. A set menu the guest chose goes whole, under its own name, or as its dishes when they were charged separately; one the box grouped loses only the missing dish. The sum is what is held for the missing dishes, without the tip, and its line is left out when nothing is held. The line does not change once staff have returned the money or kept it as a tip. The receipt covers only the dishes left on the order, and its line comes last. When no dish can be sent, or only free ones are left, nothing goes to the kitchen: the title is "Order not sent" («Pedido no enviado»), with every dish the phone ordered under "No longer available", the whole charge with its tip as the sum to return, no receipt, and **Back to menu**. Only the phone's own dishes count; a dish staff added stays on the bill, still to pay. The two blocks and "Order not sent" show again after a reload until the guest leaves the page. Staff return the money with the ordinary **Refund**, from the ordinary Overpaid alert. Each paid order is a bill of its own. Owner, 26 Dec 2026 22:35: "yes
  but without a time limit. the order is placed when they pay (and if the period has ended and those
  dishes are no longer available then those dishes are rejected)". Who returns the money: owner,
  27 Dec 2026 11:03, "Staff, with Refund (Recommended)"; the question also said that a tip stays a
  tip unless staff give it back. Not owner decisions: the return to a waiter on the phone (the watcher, 27 Dec 2026 21:27), the allergen that closes the order (21:14), the lines that say what went and that the total changed (lane P's read; the watcher, 22:59), and saying nothing when the total is the same (lane P's read); the new
  sentences (the watcher, 26 Dec 2026), the menu sentence (lane P's read), matching, naming and adding dishes when the menu changes, and the missing Total (the watcher, 28 Dec 2026 01:35 and 01:58), where those lines stand (lane P's read), phone payment that becomes unavailable, the words and layout of the two blocks and of "Order not sent" (lane P), the first block left out and the wait for the box's answer (lane P's read), and these by the watcher on 27 Dec 2026: the check at the price paid, the set menus, and the tip returned when no dish can be sent (13:55), the money line that does not change (14:41), free dishes and dishes staff added (14:48) (A2375, #7538, #7583, #7604).
  **Changing or cancelling a dish on the table's bill:** `mockups/2026-12-22-online-ordering/` `s2`
  1 and 3, and `b1` 3 for the choices. Spec: `2026-12-22-online-ordering-design.md` §6. Approved 22
  Dec; the built page approved 24 Dec 2026 22:09 (#7134). No guest can use it yet. On **Our order**,
  a dish the kitchen has not started can be changed by tapping its row, whoever ordered it
  ("Changing a dish" above; owner, 27 Dec 2026 18:16, which replaced the frame's Change, Cancel dish
  and a row of one without − n +). A row that can be changed has the pencil. It stays when the dish,
  its
  choice or one of its extras has since sold out. There is no pencil on a dish that is being
  prepared,
  ready, served, partly cancelled, discounted, free or paid for, on a custom item, on a dish the
  table is no longer offered, on a set menu's dish, on a printed bill, while a card reader payment
  or a refund is in progress on the bill (a payment from a guest's phone does not take it away),
  or where the station's **Changes after sending** refuses it, as it does for staff (owner, 24 Dec
  2026 22:09). Once a dish is sent to a station with no working screen it says **Sent** and has no
  pencil; a waiting dish needs no screen. **Call waiter** stays on the table page only (the watcher,
  24 Dec 2026 01:05), except in the allergy sheet below. The row opens the dish's own page with its
  saved choices and quantity and the price it was ordered at; a choice or extra that has since sold
  out stays picked and says **Sold out**, and the box accepts it unchanged. The price changes only
  when a choice the guest changes costs something else, or with the quantity (the watcher, 24 Dec
  2026 17:39). **When to bring it** («Cuándo traerlo») is under the dish's own questions, on a
  waiting dish that can be changed, and on such a sent dish while any course at the table is still
  waiting to be sent, on any of its bills: `s2` 3, drawn there as a joined bar headed "Bring it
  with". It is a list of radio rows, because the venue names its courses (Patterns, "Choosing one"):
  **Now** («Ahora») first, then every course with dishes still waiting, in the venue's course order,
  with no words for how many to choose. A cancelled dish does not count. A waiting dish starts on
  its own course, or with nothing picked when it has none. A sent dish starts on Now, and its own
  course is listed only while more of it is waiting. A course already served is offered again when
  later dishes of it are waiting. With Now picked, Save sends a waiting dish to the kitchen with its
  extras, all its quantity and the choices just made; the rest of its course stays waiting for the
  waiter. The dish stays under its course on **Our order**. With a course picked, Save moves the
  dish with its extras and all its quantity. It then waits with that course, in the first waiting
  group of it, until the waiter or a guest sends it, even if it had already been sent to a kitchen
  that had not started it. A course left with no waiting dish is no longer offered, so a guest who
  moves a dish out of a course already sent cannot move it back unless more of that course is
  waiting. If the guest picks nothing, or taps back to the row picked at first, the dish stays where
  the waiter has it. If the guest picks a course, it goes there while that course is still waiting,
  even if a waiter moved the dish meanwhile. When the course is no longer waiting, nothing is saved
  and the red line says "That course is no longer waiting." («Ese pase ya no está en espera.»). That
  course then leaves the list, the row picked at first is picked again, or nothing when a waiting
  dish has no course, the guest's other changes stay, and Save can be used. For a sent dish with no
  course left, the heading and rows go too. The red line goes when the guest picks another row. (The
  rows in place of the bar, a guest's choice coming before a waiter's move, a served course offered
  again, and the refusal: owner, 25 Dec 2026 09:33, "Yes, land it (Recommended)"; #7146. Now, first
  in the list, and the heading: owner, 25 Dec 2026 14:21, "Yes, land it (Recommended)"; #7186. The
  row picked at first, and a sent dish's own course listed only while more of it waits: the watcher,
  25 Dec 2026 10:18, not owner decisions.) "‹ Our order" («‹ Nuestro pedido») goes back, and so
  does the phone's own Back. The foot holds − n + and one button, **Save** with the price, or
  **Remove dish** at 0. The number can go up as well as down ("Raising the number of a sent dish", above). A dish sold by weight or measure has no − n + here: the field of its own page
  (**Weight** or **Amount**) stands under the price, above the dish's questions, and shows the
  amount as sent, `200 g`. The guest types the same or less, and both prices follow, worked out from
  the price per unit it was ordered at. While the field is empty or refused, neither price shows.
  Empty, the button reads "Enter the weight" («Introduce el peso») or "Enter the amount" («Introduce
  la cantidad»); refused, **Save** is grey. More than was sent is refused with "Maximum weight is
  200 g" («El peso máximo es de 200 g»), or "Maximum 500 ml" («Máximo 500 ml») for anything but a
  weight, the amount written as on **Our order**. The other refusals are the ones on the dish's own
  page. **Remove dish** stands beside **Save**. (Not drawn; as built, owner, 26 Dec 2026
  10:28, "Yes, land it (Recommended)", #7263; A2356.) Removing asks nothing first, as in the frame.
  When a change brings in an allergen given at the table, Save opens the sheet "Contains a
  selected allergen" («Contiene un alérgeno seleccionado») that sending an order uses: the dish, the
  new allergens in red under its name, then **Save** and **Call waiter**, with no Remove. Only Save
  in the sheet saves the change, and the box refuses a change whose new allergen the phone had not
  shown (the watcher, 24 Dec 2026 21:00). An allergen the dish already had is not warned about
  again. Closing the sheet saves nothing, keeps the choices and the total as they were, shows no red
  line and puts the focus back on the page's Save. While the box answers, the pressed button shows
  its spinner and nothing else can be used; back on **Our order**, that dish's row shows the spinner
  in place of its pencil, and no row can be pressed. With no answer in ten seconds, the dish
  page's foot holds only the red line "Request unsuccessful, please try again." above **Try again**,
  which repeats the same request; the choices stay greyed. On **Our order** and **Menu** the two
  stand in the same foot, under a thin line below Pay, Ask for the bill or View order, always in
  view, and Call waiter stays. A refusal is the red line in the foot, above the buttons: "The total
  has changed to €20.00.", "That choice is no longer available.", "This dish has changed.", "This
  dish can no longer be changed.", "This dish is no longer on the bill.", "This dish has already
  been paid for.", "This change would take the bill below what has been paid.", "This bill can no
  longer be changed.", "That course is no longer waiting." or "Online orders are closed". "This dish
  has changed." («Este plato ha cambiado.») is for **Save** and **Remove dish** alike, when the
  quantity, choices
  or extras on the bill are no longer what the guest saw (the watcher, 24 Dec 2026 20:50). When
  nothing more can be done from this page, both are greyed. If the guest has already gone
  back, the same sentence, or "Contains a selected allergen" when the change was not saved for that
  reason, is the floating red box at the top of the page, 16 px from its edges. After the last dish
  goes, the bill says "Nothing ordered yet". Not shown to the owner, and not owner decisions: the
  waiting state, a request with no answer, the refusals other than "This dish can no longer be
  changed." and "That course is no longer waiting.", and the wide layout.
  **Paying a table's bill by phone:** `mockups/2026-12-22-online-ordering/` `s3` 1, 3 and 4. Spec:
  `2026-12-22-online-ordering-design.md` §§6 and 7. Design approved 22 Dec 2026; the built pages
  approved by the owner 24 Dec 2026 12:55, "Yes, land it (Recommended)" (#7155). No guest can use it
  yet. A guest who pays online at a table enters their email address to receive the receipt, and it
  is not printed (owner, 24 Dec 2026, about 10:07); this replaces the frame's Printed. When staff
  have already printed the bill, that paper is the receipt: the phone asks for no email, and nothing
  more is emailed or printed (owner, 26 Dec 2026 13:15, "The printed bill is enough (Recommended)").
  When the day closes a bill with money still owed, its final receipt goes to the email of the guest
  who made the last phone payment, and is not printed (owner, 25 Dec 2026 09:36, "Guest's email
  (Recommended)"); a delivery staff chose comes first, and a full invoice, or a last phone payment
  with no email, prints as before. Where guests can pay by phone, **Pay** («Pagar») takes the place
  of **Ask for the bill** (owner, 24 Dec 2026 10:00). On **Our order**, under the table card with
  its bill chooser, **Pay** is the one filled button, in the bar at the foot, with what is owed on
  the open bill at its right; picking another bill changes the dishes and the amount together.
  **Call waiter** stays under the table card. **Pay** opens a page with "‹ Our order" at the top
  left, the title in the menu's heading face with "€53.30 to pay" beside it, and a row each for
  **Everything**, with its price, and **Another amount**, with the rows for chosen dishes and
  **Split equally** between them (below). The venue's name, the table card and the bill chooser are not on the paying pages.
  On a bill whose receipt is waiting for a receipt printer, printing or printed there, a print that
  will be tried again by itself included, and which staff have never reopened, where guests pay
  after ordering, the phone takes only everything still owed, with a tip if the guest likes (the
  watcher, 26 Dec 2026 02:20, 16:47 and 17:02; not an owner decision). **Pay** then opens the next
  page at once, with the sum as its title, "‹ Our order" at its top and no **Your receipt** (lane
  P's read; not an owner decision). The next page has "‹ Pay", the sum as its title (for an amount,
  "Another amount", then the field and "Still to pay after this"), **Add a tip?** and **Your
  receipt**, and one button at the foot, **Pay** with the total. The fields take the menu's own
  field colour, sand on a cream menu. The tip is one wrapping row of pills, No, the venue's
  percentages and Other, the chosen one filled in the text colour, with no sums; it is left out when
  the venue takes no tips. On a bill not yet printed, for Everything, for chosen dishes, and for an
  amount that is all that is owed, **Your receipt** is one required field, "Email, for your receipt"
  («Correo electrónico para el recibo»), with its star and no choice above it. For a smaller amount
  it is the full-width bar "No receipt | By email" («Sin recibo | Por correo»), starting on No
  receipt; By email opens the same required field (the question the owner answered 24 Dec 2026
  12:55). When a typed amount becomes all that is owed, the bar gives way to the field, and the
  amount, tip and any email already typed stay. A missing amount says "Amount is required.", a
  missing email "Email is required."; these, and one that is not valid or an amount above what is
  owed, are said under the field after a press, and Pay is greyed until it is put right. An amount
  that becomes too much because the bill fell says so at once. When the bill changes, an amount,
  tip, way of receipt and email already chosen stay, also when the box refuses the press for that
  reason. "The amount due has changed." then shows above Pay, for Everything with the new sum, and
  for an amount only after such a refusal. If the bill is closed, moved, printed, reopened or has
  nothing left to pay, or a waiter starts a card reader payment on it, **Our order** shows again,
  and the amount, tip, email and chosen dishes are emptied. After a print, **Pay** is there again
  for what is still owed, when the phone can pay that bill. While one guest pays, the others are
  offered what is still owed after that. When nothing is left, "Another payment is in progress."
  takes Pay's place in the bar at the foot of **Our order**. "The bill has been printed." does on a
  printed bill the phone cannot pay: one reopened and printed again, one where guests pay before
  sending, or any while phone payment is unavailable. Neither shows on the Menu tab. While a bill is reopened, while a reopened bill its dishes came from is not closed yet, and when its receipt was made without paper from a receipt printer (none was sent, an A4
  printer was used, or the print has given up), the foot has no **Pay**, no **Ask for the bill** and
  no line; **Call waiter** stays when it is normally offered (the watcher, 26 Dec 2026 16:38, 16:47
  and 17:02; not an owner decision). While a waiter's card reader payment is in progress on the
  bill, Pay is not offered (the watcher, 25 Dec 2026 00:20; not an owner decision); the totals show
  Card payment in progress, and "Another payment is in progress." takes Pay's place. After a refused
  card the waiting page's title is "The payment didn't go through", with Pay below. When the box
  refuses the press as not valid, because this phone already has a payment under way, or, for chosen
  dishes, because another payment is in progress on the bill, the guest stays on these pages with
  their choices, and the red line says "Request unsuccessful, please try again." or "Another payment
  is in progress." For another reason it knows, **Our order** shows again with that reason as the
  red line above Pay, and the amount, tip and email are emptied: "The restaurant’s clock hasn’t been
  confirmed.", "The restaurant’s clock is wrong.", "A payment on this bill is being corrected.",
  "This bill exceeds the limit for a simplified invoice." or "A discount on this bill no longer
  applies." Whether guests can pay by phone is one choice for the whole restaurant. It starts off,
  and needs SumUp connected and enabled and a box that can email receipts (the watcher, 24 Dec 2026
  10:55 and 26 Dec 2026 03:11; not an owner decision). When it stops being available, a guest who
  has not started a payment goes back to **Our order**, which says "Phone payment is unavailable."
  («El pago por móvil no está disponible.») in red above **Ask for the bill**, or above "The bill
  has been printed." on a printed bill, and the amount, tip and email are emptied. When the box
  cannot send email and the guest presses Pay with an address typed, that line is "We can’t email
  the receipt." («No podemos enviar el recibo por correo electrónico.») A payment already started
  can still be finished (built in #7255, A2359). Any other reason it knows, such as a full disk,
  says "Request unsuccessful, please try again." A payment that was cancelled or ran out of time
  says "Payment cancelled" there, and one that was returned says "Payment refunded", collection's
  words. When the box cannot tell what became of a payment, the waiting page stays (the watcher, 25
  Dec 2026 00:20; not an owner decision). **Paid** shows the menu's own name or logo in the heading
  face, "Paid €25.50", where an emailed receipt went, nothing about a receipt when none was asked
  for, "Still to pay at Table 7" while money is owed, after a share also "including a €20.00 tip"
  under the sum and "People left to pay" with the number, and **Back to our order** in the bar at the
  foot, outlined and worded in the main colour. Not shown to the owner, and not owner decisions: the
  errors, the refusals, phone payment that becomes unavailable, the cancelled and refunded lines,
  the greyed Pay, the changed sum, the two lines in place of Pay, Pay left out during a card reader
  payment, the waiting page and its refused card, the rows on **Our order** after a part payment,
  and the wide layout.
  **Paying for chosen dishes by phone:** `mockups/2026-12-22-online-ordering/` `s3` 1 and 2. Spec:
  `2026-12-22-online-ordering-design.md` §6. Design approved by the owner 22 Dec 2026; the built
  pages 24 Dec 2026 16:50, "Yes, land in its turn (Recommended)", and four changes to them 26 Dec
  2026 12:21, "Yes, land it (Recommended)" (#7213): the guest stays on the list after somebody else
  pays for a dish; the box works out the sum on a bill with a discount; a changed bill says so;
  weights read in grams. No guest can use it yet. **Pay** also has a row for **What I ordered** («Lo
  que he pedido»), with its price and the dishes under it, "Small beer × 2, Sirloin", only on a
  phone that ordered something still to pay; and one for **Choose dishes** («Elegir platos»). When a
  discount lowers a dish still to pay, What I ordered shows no price, unless its dishes are all that
  is owed. Both open **Choose dishes**, with "€53.30 to pay" beside the title: What I ordered with
  this phone's dishes ticked, Choose dishes with none. Each row is a tick box in line with the
  title, the name with its amount after it ("Beer × 6", "Hake 350 g"), and the price at the right,
  ending at the page's edge, with a line under each row, no space between rows and no colour behind
  a ticked one. In grey under the name are the dish's choices, then "You ordered this" («Lo has
  pedido tú») or "Being paid" («En proceso de pago»). A dish being paid for is pale and cannot be
  ticked, a set menu's dishes with it; only "Being paid" keeps the ordinary grey. A paid dish is not
  listed. A row of several opens "Paying for" («Pagas»), "1 of 6" and that part's price when ticked,
  starting under the dish's name as on the till; the part's price is left out when a discount lowers
  the dish's price. The first tick takes all of a row this phone ordered, and one of any other. A
  weighed dish is paid whole. A set menu has one tick, on its name in bold with its price; its
  dishes are one step in under it, with a supplement as "+€1.50". **Continue**, with the sum at its
  right, is greyed while nothing is ticked or the sum is more than is owed, when "That is more than
  is still to pay." shows above it. When a discount lowers a dish still to pay, the box works out
  the sum, half a second after the last tick; until it answers **Continue** is greyed with no sum,
  and nothing moves. If the box is busy or has not answered after three seconds, the phone's own sum
  shows, which can be a cent or more out. Ticking every dish left is the same as Everything. The
  next page is the one for Everything, with the dishes' sum as its title and "‹ Choose dishes" at
  the top. When a chosen dish can no longer be paid for, before or after pressing Pay, the guest is
  back on the list with it unticked, their other dishes still ticked, their tip and email kept, and
  "You can no longer pay for a dish you chose." («Ya no puedes pagar un plato que has elegido.»)
  above **Continue**. When the bill has changed and the same dishes come to another sum, or the box
  refuses the sum sent, the line is "The amount due has changed." («El importe pendiente ha
  cambiado.»), **Continue** shows the new sum, and nothing is paid until the guest presses Pay
  again. A line goes when the guest changes a tick, presses **Continue** or goes back. A change that
  leaves their dishes and price alone moves nothing. Not drawn, and not owner decisions: "to pay" on
  this page, a row of several and its first tick, a set menu, a weighed dish paid whole, "‹ Choose
  dishes", the part's price left out under a discount, the phone's own sum when the box does not
  answer, and the wide layout.
  **Splitting a bill equally by phone:** `mockups/2026-12-22-online-ordering/` `s7`. The tip on each
  guest's page: `~/waitron-campaign-p/designs/a2277-tip/pictures/`, 01 to 12. Spec:
  `2026-12-22-online-ordering-design.md` §6. Design approved by the owner 22 Dec 2026. **Split
  equally** («Dividir a partes iguales») is a row on **Pay**, left out when less than €0.02 is owed.
  The first guest sets the split up: "€120.00 to pay" under the title, "How many people?" with − n +
  from 2, starting at the guests seated, "Tip for the whole table?" with the tip pills, then **Each
  share**, **Tip each** and, in bold, **Each pays**, with a line between them, and **Continue**.
  With No, only **Each share** shows. Everyone then has the same page: "4 left to pay · €120.00"
  with **Change split** («Cambiar la división») at its right, "How many are you paying for?" from 1
  to everyone left, and **Your share** or **Your shares** in bold. When the table chose a tip, a row
  like it follows: "Tip" («Propina») at the left, this guest's tip at the right on the same edge and
  in the same figures, in regular weight, and **Change** («Cambiar») under the amount, 44 px to tap.
  That Change puts **Pay** and **Tip included** side by side in place of the row, both of which can
  be changed. When the table chose none, or there is nothing left of its tip, "Add a tip?"
  («¿Quieres dejar propina?») asks each guest with the tip pills, none chosen beforehand; **Other**
  shows Pay and Tip included under them, Tip included empty, and the box with the focus stands clear
  of the bar with Pay. Pay works without an answer. An answer stays when the table chooses a tip
  later, and when the guest saves **Change split**. No row ever says "No tip" or €0.00. The button
  always shows the total with the tip. If the table typed an amount, no guest's tip starts
  above their equal part of it: with €10.00 for four, if one gives no tip or pays cash, the
  others' rows still say €2.50; if one gives more, the others' go down, and can come back up to
  €2.50. **Change split** with another number of people divides the amount again by everybody in the
  split, those who have paid since it started included. A share refunded in full puts its people
  back among those left to pay. Pay above the share makes the rest tip; below it, the tip is 0.00
  and the guest still counts as having paid (owner, 27 Dec 2026 18:17, "Yes, land it (Recommended)",
  #7547). Changing the tip changes Pay. Changing the number of people puts both back to the
  suggestion, and keeps No or a percentage the guest chose. When only the share changes, what was
  typed stays, the other field follows, and the line is "The amount due has changed." A tip the
  table adds or changes later shows that line only to a guest who has given no answer and typed
  nothing. Where the venue takes no tips, there is no row and no question, and the **Pay** field
  stays, and Pay above the share says "Tips aren’t available." An amount typed there stays in its
  box if the venue starts taking tips. When the venue stops taking tips and a guest's total falls,
  the line is "The amount due has changed." The receipt choice is the one for an amount, and the
  email is required when the payment covers all that is owed. **Change split** opens "People left to
  pay" («Personas que faltan por pagar») with "€90.00 to pay", − n + from 1, the table's tip with
  the present one filled in, the same sums and **Save**; what others have already paid does not
  change. While the box answers, the button shows its spinner and the rest is greyed; with no
  answer, "Request unsuccessful, please try again." shows above
  **Try again**, with the choices kept. When another guest has split the bill first, their split
  opens and nothing is said. When the split has ended with money still owed, Pay's choices show
  with "The bill is no longer split." («La cuenta ya no está dividida.») as plain text above the
  first choice, with no foot bar. When fewer people are left than the guest was paying for, the
  number comes down and "Only 2 people are left to pay." («Solo faltan por pagar 2 personas.»)
  shows in red above **Pay**. Not owner decisions: no line for a split already made, and plain
  text for one that has ended (the watcher, 27 Dec 2026 18:17); the place of the plain line,
  the red line, the new words, the pills' natural width and what was typed staying (lane P).
  Change (now **Change split**), with the table's tip on it: owner, 27 Dec 2026 21:40, "Yes, land it
  (Recommended)" (#7565). One tip with its Change: owner, 27 Dec 2026 21:41. A tip offered to each
  guest when the table gave none, and the numbers at the right with Change under them: owner, 28 Dec
  2026 00:35. The drawing, which states the limit on a typed amount: owner, 28 Dec 2026 02:19, "Yes,
  as drawn (Recommended)". Built in
  #7639 (the phone) and #7652 (the till). Not decided by the owner in words of their own: an answer
  that stays, the name "Change split", only Each share after No (lane P); a typed amount that stays
  when tips start, an answer that stays after Change split is saved, the line when tips stop, and
  the people of a refunded share (lane N).
- **The box's plain pages (waiting, recovery, trust, connection, print agent setup):**
  `mockups/2026-12-02-built-twice/pB-recovery-1280.png`, `pB-recovery-390.png`. Spec: one-of-each
  round 13. Approved 2 Dec. The restore waiting page's clock check and first setup's comparison of
  the box's and this device's clocks are the till's Check the time window (`wt-box-time-dialog`, no
  frame; owner, 13 Dec 2026, "reuse reuse reuse"). While it is open, the page's language links sit
  inside it at its top right. Both readings show seconds, and Check again appears where the till's
  correction step offers Close. First setup opens it over Review when Provision this box is pressed
  and the box's internet time service is not synchronised, shows both readings in the venue's time
  zone, and asks for no password (frames `4-time-window-*` in
  `mockups/2026-12-20-first-setup-one-review/`; its language chooser is not in the frames). A
  development box with only its own reading shows that one row with No and Yes (no frame; the
  watcher, 21 Dec 2026 22:57; not an owner decision). On the box's own screen, or when the box
  cannot use this device's reading, the window says the box cannot check its time over the internet,
  then "To continue, keep this screen open and connect this box to the internet." It offers only
  Close, at the left, back to Review with every detail kept (no frame; the owner asked on 22 Dec
  2026 for "It carries on by itself…" to be replaced; the new sentence, the watcher, 22 Dec 2026
  09:00, and on every device, 11:47; Close, the watcher, 01:03 and 01:26; not owner decisions). The
  built window: owner approved landing 13 Dec 2026, 23:02 (A2020, #5900); first setup's use: A2030
  (#5988), then A2158 (#6708).
- **The box's own screen before setup:** `~/waitron-campaign-f/receipts/a2481/chooser/lane-p/pictures/`, frames 1 to 4. Lane P's frames; the owner has not seen them yet. Euskara is in the frames and not yet on the screen.
- **The USB installer's screen:** `~/waitron-campaign-p/designs/a2486-2/pictures/`; its words are in `source/words.mts` beside them. Approved 27 Dec 2026 11:37.
- **First setup's Review (live box):** `mockups/2026-12-20-first-setup-one-review/` `1-review-*`,
  `2-review-refused-*`, `3-review-unreachable-*`, `3b-review-unclear-*`. Spec:
  `2026-12-20-a2158-first-setup-one-review-design.md`. Approved 20 Dec 2026; built in #6708. AEAT
  certificate is the last row of Business, spaced like the other rows, with its own Edit, which the
  frames omit. A refused AEAT test is the red line above Back and Provision this box; its wording
  and rows (Refusal line, "Which look") win over `2-review-refused-*`. A reply that cannot be read is
  shown in `wt-text-preview` above the red line, under the muted label "AEAT's reply" («Respuesta de
  la AEAT»), and scrolls inside its own rounded box when long. First setup shows no invoice series.
  Nothing describes the page or a group: the lines that the frames draw under those headings are left
  out, and the facts start right under each group's heading (Don't, small grey sentences; owner, 23
  Dec 2026, 14:39, "Yes, keep the accountant's (Recommended)"; that the rule wins over these four
  lines, the watcher, 23 Dec 2026 19:16, not an owner decision; A2325, #6988). The tick for
  automatic error reports starts on, where the frames show it empty (owner, 26 Dec 2026 23:13,
  "respect the switch, but turn it on by default"; A2478). In Prepare and Live, Back and Provision
  this box are not held at the foot of the screen: they follow that tick and its example, so a
  person passes it before Provision. When a refusal comes back to Review, the page shows the red
  line and both buttons. A demo's Review has no tick, and its buttons stay held (the watcher, 27 Dec
  2026 00:23, on lane P's read; the refusal, lane P's read 2; not owner decisions; A2478, #7419).
- **First setup's recovery pack (live box):** `5-done-pack-*` in the same folder. Approved 20 Dec
  2026; built in #6708. The pack's sentence, amber strip and label ("Master key · made on
  14 Dec 2026") are those of the Dashboard's window, without the sentence about an earlier pack. The
  file is the recovery pack; Master key is only the label of the code on it. After Download,
  "Download started." stands where "Copied." does. Continue appears after Download, Print or Copy,
  and is drawn in `~/waitron-campaign-p/designs/a2370-8/pictures/` `29` (approved 28 Dec 2026,
  recorded 20:08; #7742). The Setup complete page after it has no frame. After a lost reply, the waiting page, the password step and a failed sign-out
  have no frame. The owner asked on 22 Dec 2026 for the pack to "always happen here"; the steps are
  the watcher's, 22 Dec 2026 10:18 and 11:27.
- **Setup's restore check, waiting and cannot-restore pages:**
  `~/waitron-campaign/receipts/a1612/drawings/`. Approved 13 Dec 2026. The same frames serve the
  location and Cloud. `old-box-live-*`, `old-box-unchecked-*` and `a-live-newer-old-box-*` are
  replaced by `~/waitron-campaign-p/designs/a1159-6/`, frames 10 to 13 (owner, 28 Dec 2026 00:23;
  #7643). The third tick on the older frames is gone, and the time sentence on frame 12 is replaced
  by the one in Main box or spare (setup). Later words
  win on `before-cloud-*`: "Back", no first sentence (A2332, #7011), no sentence under the list (D766,
  #7027), and the list's rows (#6259). `before-location-*` is replaced by
  `~/waitron-campaign-p/designs/a1612/`, frames `1-storage` to `6-review` (owner, 26 Dec 2026 13:05;
  #7369).
  `a-live-newer-*` and `location-from-file-*` are built in #6924; the two lines about missing sales win
  over the single line they draw.
  The Waitron Cloud list and its check page: `~/waitron-campaign-p/designs/a2330/pictures/`, 15, 16,
  18, 19 and 20 (owner, 27 Dec 2026 16:20; A2330, #7648). "Continuous copy" wins over the "Live
  backup" they draw, and in every older frame here. 17 is struck out (the watcher, 28 Dec 2026 11:47).
- **Setup when a restaurant cannot be opened, and Main box or spare:**
  `~/waitron-campaign-p/designs/a1159-6/`, frames 07, 08 and 10 to 14 (owner, 28 Dec 2026 00:23;
  #7506, #7511, #7643). The sentence for invoice records on the spare row has no frame.
  When the box's own settings cannot be read: `~/waitron-campaign-p/designs/a2561/round-3/`, 01 to 08
  (owner, 28 Dec 2026 13:06 and 13:08; #7673). The sentence that 06 draws under "The box is
  restarting" is left out, and "Restarting is taking longer than expected." wins over frame 15 of
  `a1159-6` (the watcher, 28 Dec 2026 16:48). The sentences about invoice records with a spare box, and
  the page over plain HTTP, have no frame.
- **Setup's Join or recover:** `~/waitron-campaign-c/receipts/a2309/built-4/`, `role-*`, as built in
  #6960. Lane P's read, 23 Dec 2026, not an owner decision. `0-recover-*` in
  `~/waitron-campaign-p/designs/a1612/` wins for the line under Restore from my backup location.
  Both sets still show the old title of the third row; "Add a spare box" (#7448) wins.
- **Setup's restore check page, the lines under the date, and the finish page after a restore:**
  `~/waitron-campaign-c/receipts/a2309/built/`, `check-*` and `done-*`. Owner, 23 Dec 2026 11:58, on
  `check-en-390-light` and `done-open-en-390-light`; built in #6912. They win over `a-check-*` for
  the lines under the date only. The grey lines that `done-*` draw under Dashboard and Point of Sale,
  and under Box after a failed start, are left out (A2332, #7011).
- **The recovery pack's paper:** `~/waitron-campaign-c/receipts/a2309/drawings-3/`, `pack-*`; as
  built in #6987, in five languages, `built-3/` and `built-3b/`. One A4 page, in this order: the
  master key, its QR code and, when there is one, the Waitron Cloud one, "If the box has failed or
  is lost" with five steps, then "Where your copies were on" the date. The continuous copy is the
  first row, as on Join or recover. Every row has a label. A copy that can be opened says which
  button to choose; the box's own folder says its copies are lost with the box. The scheduled
  copies' own storage is called "off-box storage" («almacenamiento fuera del servidor»). Labels are
  in the ordinary font and storage values in the equal-width one. With no address the line is
  "Storage: Amazon S3". A folder with spaces at its ends prints with a slash on each side ("/ shop
  /"), which the restore page accepts as printed. Places print at 9.5 points and steps at 10.5; to
  fit, the page's text shrinks together, never under 8, while the master key stays at 14. A value is
  never cut or changed. When the places cannot be printed, one sentence stands in their place and
  the key, codes and steps stay: "The places could not be read when this pack was made.", "The
  places are too long to print." or "The places have characters that cannot be printed here." With
  no copies it says "No copies were set up when this pack was made. Once they are, print a new pack
  from Backups." When the only copies are in the box's folder, it also says "There is no copy away
  from the box." It never holds a storage password or access key. Owner, 23 Dec 2026 16:03, on
  `pack-both-en` and `pack-setup-en`: "Yes, build it (Recommended)". The built paper: owner, 24 Dec
  2026 13:26, "Yes, land it (Recommended)". The sizes, the slashes and the exact words of the
  sentences for places that cannot be printed: lane P's reads, not an owner decision (A2309).
- **Box status:** `~/waitron-campaign-p/designs/box-status-2/pictures/`. Owner, 28 Dec 2026 22:14, "Yes, as drawn (Recommended)". Built in parts (A2586): #7727, part 1b (#7743) and Mark as not needed (#7745). Still to come: the end of the tax agency's clock warning (part 3), Box system (A2412), and Going live's card with Free after a failed Go live (A2370). Picture `14` is not built: a spare box serves its own page at that address (the watcher, 29 Dec 2026 02:00). How it shows a failed load: Patterns, "Couldn't load"; its tabs' dots: "A page's tabs that carry a state" under Patterns, "The kitchen device header".
  - **Tabs:** Selling (Sales, Tax agency, Printers, Card readers), Box (Backups, Spare box when one is paired, Clock, Disk space, Network, then Restart the box and Shut down this box) and Upgrades (Waitron version, then Automatic upgrades), always in this order. The sidebar opens Selling. A link to a row opens its tab and puts the focus on the row's name. What speaks for the whole page stands above the tabs. A tab whose rows all have no dot is green.
  - **Rows on a wide page:** each row has its own columns, with one fixed width for the names, so words start at the same place on every tab, and its buttons stand at the right on the words' line. Where the page itself is 601 to 880 px wide, the buttons stand under the words and start level with them. Up to 1100 px the same holds for the Clock while it offers its check, and for Waitron version and the shutdown card when they have more than one button.
  - **Network** is a row: how the box is connected, its address and the saved Wi-Fi. A fact the box does not know is left out. Not connected, or a Wi-Fi the box may not join after a restart, is amber. Connect to Wi-Fi has a Help badge with the Wi-Fi warning and the guide link.
  - **A shutdown in progress:** a card above the tabs, Shutting down, in the rows' own look, with a spinner while the box works, a red dot while it is paused or stuck, else no dot. Everybody who can open the page sees it; its buttons are for people who may shut the box down, and only they are told to download the backup. Others read that it was checked. Restart, Shut down and the row Sales are hidden meanwhile. Selling then has no dot, and is red while the shutdown is paused or stuck. The card never shows for a stop that belongs to Going live. After a restart is accepted, "The box is restarting." stands in place of Restart and Shut down until the box is back.
  - **While the box is stopped,** the buttons it would refuse are absent, not greyed; Automatic upgrades keeps its row, dot and hours, without Change. The card's buttons stay, and those that only open a page or read again.
  - **With a paired spare,** the link Hand over to the spare stands beside Check and shut down, for people who may open Servers; where it does not fit, the whole link goes 8 px under the buttons.
  - **A disk that is not locked** (no frame): while the box reports that its disk is not locked, the Disk space row ends with one grey line, "Disk not locked: anybody who steals it can read everything on it." («Disco sin bloquear: quien lo robe podrá leer todo lo que hay en él.»), after any alert or other note in the row; it changes no dot and raises no alert or email. That a box without a working security chip may be installed after a warning: owner, 27 Dec 2026 11:37; this line's words, colour and place: lane P, not an owner decision (A2511, #7541).
  - **An upgrade warning before the first result** (no frame): while the box has no result from an offered upgrade, the Waitron version row («Versión de Waitron») shows only while an upgrade alert is open. It is the first row of Upgrades, with the amber dot; the alert's sentence is the row's headline, said once, with no date line and no button except those of a version that waits for a backup (next entry). With two alerts, the one that is not about a waiting version leads and the other stands under it. Without an alert there is no row. Once there is a result, the result leads and the waiting version stands under it. That the row shows: the watcher, 28 Dec 2026 12:59; its name and look: lane P, not an owner decision (A2566, #7689).
  - **An upgrade that waits for a backup:** `~/waitron-campaign-p/designs/a2566-3/pictures/`, `01` to `06` and `08` to `11`; `07` is not used. Before the first automatic upgrade has finished, the Waitron version row shows only while there is a warning about an upgrade or a manager's permission is held. While a version waits because an up-to-date backup outside the box could not be confirmed, one grey line under the warning names that version and when the last backup outside the box was made: "Version 1.5.0 · Last backup outside this box · 26 Dec 23:40" («Versión 1.5.0 · Última copia fuera de este servidor · 26 dic 23:40»), the time as Day and time. The time is one up to which sales are known to be safe outside the box, never the time of a try or of the box's own copy; it can be earlier than the one on the Backups row. When the box does not know the time, the line shows the version alone, and nothing says that there is no backup. The buttons are Go to Backups, small, then Upgrade without a new backup («Actualizar sin una copia nueva»), outlined. With automatic installation off or without hours, the line and both buttons go at once. The question is the window Restart the box uses: when the box upgrades, and that sales made since the last backup outside it may be lost, with that time when it is known; Stop, and Allow upgrade («Permitir la actualización») in red, as Shut down without making another backup. After the yes the row has no dot: "Upgrade to 1.5.0 allowed without a new backup" («Actualización a la versión 1.5.0 permitida sin una copia nueva»), then in grey, after a night without an upgrade, what was in the way, then the hours, who allowed it and when. Its one button, Wait for a backup («Esperar a una copia»), takes the yes back without asking and is not there once the upgrade has started. After an earlier upgrade its result and date stay first, and the warning or the yes follows in the small text size. A yes counts for one version, once, and ends when automatic installation is switched off or has no hours. If it is held for 14 days, the bell's warning and the amber dot return above it. A refusal is the red line, in the window or in the row: "Request unsuccessful, please try again."; "Version 1.5.0 is no longer offered.", with Allow upgrade off; or, when the request cannot be written in the activity log, "Your request could not be recorded, so nothing was changed." («No se ha podido registrar tu solicitud, así que no se ha cambiado nada.»). The drawing: owner, 28 Dec 2026 14:03, "Yes, as drawn (Recommended)". Not owner decisions: the row before the first upgrade, the watcher, 28 Dec 2026 12:59, its name and look lane P; another try the same night after an open bill, the watcher, 14:22; the time shown and leaving out `07`, the watcher, 19:43 and 19:51; recording the request first and always taking a yes back, the watcher, 20:38; the words of the last refusal, lane P's read (A2566, #7706, #7716).
  - **Dots:** green: set up, and works. Amber: not set up, or needs a look; the restaurant can still sell. Red: sales or payments have stopped. No dot: nothing to check, a fact or a choice, or a row that could not be read. The row's words say what is the matter; no legend. While the owner stops the sales by shutting down, the tab Selling has no dot; it is red when the shutdown is paused or stuck. The same in Preparation and Live. A row that is only amber because nothing is set up raises no alert, email or number on the bell.
  - **A row's words and button:** a row says each fault once. Where its own line tells a fault, the bell's sentence for the same fault is left out. Several grey facts stand each on its own line; what takes up the disk is one fact, and the Clock's sentences are one paragraph. "Go to …", to the row's own page, shows only when the row is amber or red, or is marked Not needed.
  - **Mark as not needed** («Marcar como no necesario»): picture `22`. Only on Printers and Card readers, and only while nothing is set up there. A small outlined button after "Go to …". Once pressed, the row says "Not needed" («No necesario») without a dot, keeps "Go to …", and the button is Mark as needed («Marcar como necesario»). When both rows are marked and Sales is well, the tab Selling is green. The choice is the restaurant's, one for each row, and ends when somebody presses Mark as needed or adds a printer, a card reader or another card machine. A fault on a marked row shows as on any row, without the button. While the box is stopped, by a shutdown or by going live, both buttons are absent and "Not needed" stays. While it saves, the button keeps its label and its place for the keyboard, with the spinner, until the row has changed; the other row's button is off. A failed save is the red line in the row. If somebody has added a printer or a reader meanwhile, the row shows it and says nothing about the press. The button's spoken name adds the row's name ("Mark as not needed: Printers"), and the row's new words are read out. When card payments are turned off the Card readers row goes, and the choice is kept. Backups never has this button. (Who decided: the button and picture `22`, the owner, 28 Dec 2026 22:14, "Yes, add it (Recommended)". That faults stay visible, and that the buttons are absent during a shutdown and Going live: the plan the watcher cleared, 28 Dec 2026 22:46. That the choice outlasts card payments being turned off, and that nothing is said when equipment was added meanwhile: lane I's build. The spoken name, the read-out and the keyboard's place: lane P's read. None but the first is an owner decision. A2586, #7745.)
  - **Backups** is one row for the scheduled backups and the continuous copy: the Backups page's own first line for the worst fault. The other faults, and why the copy or a backup stopped, follow in grey, naming every place that is affected; "Last backup", the later of the two, comes last. When the saved backup settings cannot be used, the row says so and never that there is no backup. With a paired spare that receives the continuous copy, the row Spare box shows that copy and Backups speaks for the scheduled ones. It is amber even where the Backups page is red, because red here means that sales have stopped. In Demo, backups only on this box are normal. (The other faults in grey: lane I's build after its own review, not in the approved drawing. Nothing about missing backups when the settings cannot be used: lane P's read. Neither is an owner decision.)
  - **Tax agency:** Retry now shows only while there is something to retry (a send has failed, records wait and the certificate is installed), or while a press is running or awaiting its answer; never greyed because there is nothing to retry, and not during a shutdown. Without a certificate, in Live, the row says "Nothing can be sent until your certificate for the tax agency is installed.", in amber. In Preparation and Demo it says "Practice sales are not sent" («Las ventas de práctica no se envían»), without a dot, with or without a certificate; a tax agency alert there is counted with the other alerts above the tabs.
  - **Clock** says whether the box is in sync with internet time. When it is not, the row also says what the box's clock says and, on a box that sells, that you can keep selling. While payments wait, it says so in red, with what the box's clock says and how many devices agree. That number is left out after the tax agency's refusal of a date and for a new software producer. A clock the box cannot read is amber in production and has no dot on a test machine. Nothing says that sales go on while the box waits.
  - **Disk space, full:** the free and total figures stay, in grey, on their own line under "The disk is full: nothing can be saved"; what takes the space stands on the next line.
  - **Free** (Disk space, every box that sells, but not during a shutdown): while there is something to free, one muted line under the figures says what the button deletes: "Deletes old crash reports and logs, and files left by an interrupted backup." With Help on, the bubble keeps only what is not deleted. With nothing to free there is no line and no button; if the disk is low or full, the row says "The box has nothing it can delete by itself."
  - **Automatic upgrades** is a row: "On, between 03:00 and 05:00" in green, with Change; "Off", without a dot, with Change; "Off while there is a spare box", without a dot or a button. It is read again with the page while its window is closed.
  - **A replaced box:** no tabs. "Last checked"; then, when the bell has alerts about anything but Clock and Disk space, their number, "1 other alert", with See all alerts; then one sentence in normal text; then Clock, Disk space and Network, 8 px apart, then Restart the box. No Shut down, Free, Connect to Wi-Fi or Forget saved Wi-Fi. A low or full disk there is amber. A removed box is the same, with the word "Removed". (The number of alerts: lane I's build after its own review; not an owner decision.)
  - **Who decided:** the owner, 28 Dec 2026, in the evening: amber for what is not connected, the clock against internet time, tabs; that Preparation does not send sales; 22:14: the page, "Yes, as drawn (Recommended)". The watcher, 28 Dec 22:46: an unknown clock is amber only in production, and nothing says that sales go on while the box waits; 23:02: what stays when the first load fails; 29 Dec 02:00: no view of its own for a spare, the upgrade hours read again with the page, and the last backup answer kept after one failed read. The rest: lane P's reads, not owner decisions.
- **Backups:** `~/waitron-campaign-p/designs/a2450/`, without the `cloud-*` pictures; where
  `round-2/pictures/dash-*` draws the same state, it wins for the row's name. The continuous copy
  has its own block, first; the backups' block is under it, then the recovery pack, then **More**
  with the keys, the configuration export and the guide. The first two blocks each open with one
  line: all right, or that block's worst fault, red before amber. At most one button on the page is
  filled, the one for the worst fault: red before amber, then the copy, the backups, the pack. While
  a fault is red, an amber one's button stays outlined. Go to Alerts, Go to Box status, and Keys and
  backup check are never filled. The copy's row is "Last confirmed copy" with a time, otherwise
  "Continuous copy"; it has its reason but no badge. A copy that is not configured is grey, with Set
  up and no row. A starting copy is grey, or amber while backups are off. The backups' row is "Last
  backup" when it shows a time and nothing has the Failed badge, otherwise "Scheduled backup"; a
  faulty place has its badge and reason. A place both overdue and failed has one badge, Overdue,
  with the failure's reason. "Backups off" is grey beside a continuous copy, and amber when there is
  none, it is off, or it waits for a restore's first start. When the copy stopped for want of a
  backup key, its block says so in red, and the backups say "Backups off" in red if the key stopped
  them too. Otherwise the backups' block names the key: amber while they still run, red once it has
  stopped them. Download is left out when the box has no key it can use. An old or missing pack, or
  no master key, is an amber badge in the pack's block, with Print or Make a new master key there.
  The pack's date, and the date in "Older backups open only with the packs from before", carry the
  year, which the drawings leave out (the watcher, 27 Dec 2026 07:20). Demo, and a box that is not
  the main one, have no block for the copy; in Demo its faults are said in the backups' block. A
  refusal shows in the block whose button was pressed. Each row's › opens its page; a spare box's
  row opens nothing. Opening a page puts the keyboard on its title; returning puts it on that page's
  row, or, with no such row, on the button that opens the page, or on the title. The copy in its own
  block: owner, 26 Dec 2026 10:08, "continuous copy should be in a block above backups"; the
  drawings: owner, 26 Dec 2026 13:22, "Yes, build it (Recommended)". The rest of the layout: owner,
  25 Dec 2026 11:15, "Layout 1 (Recommended)". The warning for copies only on this box, on this page
  alone: owner, 24 Dec 2026 21:13, "Yes, warn on page (Recommended)". "Last backup": the watcher, 26
  Dec 2026 13:29. The exact words, and the states not drawn: lane P's reads, not an owner decision
  (A2372, #7241; A2450, #7416). A continuous copy in Waitron Cloud uses this page as it is, with Cloud's own words: `~/waitron-campaign-p/designs/a2330/pictures/`, `1` to `8`. Its faults never lead to storage settings. When the box is no longer connected to Waitron Cloud, the copy's block says so and has the one button, Connect again, filled; the backups' block says "Backups are not reaching Waitron Cloud" («Las copias no llegan a Waitron Cloud»), in red and without a button. When only the scheduled backups go to Waitron Cloud, their block names the ended connection and has the button. When Waitron Cloud refuses the box, when another box may be writing the copy, or when this restaurant went live on another box, the button is Go to Cloud services, outlined. Start the copy again shows only where the box can try again. The copy is "Starting" from the moment the box contacts Waitron Cloud, never "off". While the connection has ended, the bell and Box status name only that, and Box status has one button, Go to Cloud services, without Go to Diagnostics. The drawings, and that the copy starts by itself: owner, 27 Dec 2026 16:20, "Yes to both (Recommended)". "Starting" while Cloud is being contacted, the one cause on the bell and Box status, and the states not drawn: lane P's reads, not an owner decision (A2330).
- **Backups in Waitron Cloud, on a venue's page:** `~/waitron-campaign-p/designs/a2450/round-2/pictures/`, `1-list`, `2-show-more` and `7` to `12`, and for selecting `~/waitron-campaign-p/designs/select-bar/pictures/`, `cloud-1` to `cloud-5`; the dark bar in the older pictures is replaced. The continuous copy has its own card above the backups: "Continuous copy" («Copia continua»), its name on every Cloud page, and at the right its time, or "Not configured", "Setting up" or "Time unavailable". The card opens nothing, is as tall as Remote access and More, and stays with no value while the list is being read. When the name and the time do not fit side by side, the time goes under the name, at the left. Under Backups there is one list, newest first, daily and monthly together. A row has its date and time (Day and time), a badge (Verified, Pending or Failed) and Download, and does not say where the backup came from. From 1 January a row from last year shows its year, and on a phone its badge drops under the date. The list shows seven, or as many as it takes to reach the newest verified one; Show more then shows the rest at once and puts the keyboard on the first row it adds. "No verified backup" stands above the list when no backup is verified, and "No backups" in its place when there are none. When the newest verified backup is too old, or none is verified and the newest backup is that old, the amber `wt-banner` stands under the Backups heading, in bold words and with no button: "No verified backup in 48 hours" («Sin copia verificada en 48 horas»), or, for a restaurant on weekly backups, "No verified backup in eight days" («Sin copia verificada en ocho días»). Venue details then says under the dates "This verified backup is more than two days old." («Esta copia verificada tiene más de dos días.») or "This verified backup is more than eight days old." («Esta copia verificada tiene más de ocho días.»), only when there is a verified backup. The weekly sentences say what is wrong and never what to do. Neither the amber line nor the sentence in Venue details shows while scheduled backups are "Not configured" («Sin configurar»), as after the plan ends or before a new box is set up; the old backups stay in the list. The watcher, 29 Dec 2026 05:32, not an owner decision (A2330, Cloud #1858). A backup being deleted keeps its place, says "Deleting" («Eliminando») and has no Download. Preparation backups stay in their own folded group under the list, with "Kept until" and the date. In Venue details the newest backup's date is "Latest backup" («Última copia»). With large text, Download takes a line of its own at the right when it does not fit beside the date. **Select** («Seleccionar»), in teal words at the right of the heading, opens the whole list and the preparation backups, hides Download and gives every backup a tick box, the shared one (`tickBox`), as in the bar. The selection bar stands under the heading and any notice, straight above the first row, and stays at the top while the list moves. The bar and the rows run to the card's edges, and ticked rows take the bar's colour. While selecting, the preparation backups stay open and their heading has no arrow. A preparation backup in use by a recovery then says "Protected by an active recovery." («Protegida por una recuperación activa.»), as the others do. A backup being deleted or in use by a recovery has a faded box, and the box for all leaves it out. Cancel folds back only what Select opened; after Delete the lists stay open. Select is not shown while a backup downloads or when nothing can be ticked, and no real restaurant sees it until deleting is switched on. The bar: owner, 26 Dec 2026 23:02, "Yes, everywhere (Recommended)". The shared box, Download's own line, the faded box, the group held open without its arrow, and the time under its name: lane B's build and lane P's reads, not an owner decision (D780, Cloud #1833). The continuous copy in its own card: owner, 26 Dec 2026 13:29, "yes". One list by date, without the origin: owner, 26 Dec 2026 13:29 and 13:30. The drawings, with seven and Show more: owner, 26 Dec 2026 13:54, "Yes". Preparation backups in their own group: the watcher, 26 Dec 2026 13:30. The card's height, its empty value during a read, the row being deleted and the year: as built, not an owner decision The amber line with 48 hours, picture `8-newest-not-verified`: owner, 26 Dec 2026 13:54, "Yes". A weekly backup warned about when one day late: the watcher, 28 Dec 2026 16:17. The weekly words: lane H's plan, cleared by the watcher, 28 Dec 2026 18:43, not an owner decision (A2330, Cloud #1841). (A2450, D780, Cloud #1812).
- **Deleting backups in Waitron Cloud:** one shared Delete window, "Delete 2 backups?" («¿Eliminar 2 copias de seguridad?»), or with one ticked "Delete the backup from 23 Dec 03:50?" («¿Eliminar la copia del 23 dic 03:50?»). When the newest verified backup is ticked it adds "This deletes the newest verified backup. The newest one left will be from 22 Dec 03:50." («Se eliminará la copia verificada más reciente. La más reciente que quedará es la del 22 dic 03:50.»), or "No verified backup will be left in Waitron Cloud." («No quedará ninguna copia verificada en Waitron Cloud.»). The identity check is inside the window: Delete opens the passkey prompt; somebody without a passkey, or whose passkey failed, types an app or recovery code there. It is not asked again within 10 minutes. A backup in use by a recovery is left out, and the red line names it: "The backup from 23 Dec 03:50 is protected by an active recovery." («La copia del 23 dic 03:50 está protegida por una recuperación activa.»). When nothing is left to delete, or the account has no passkey or app, Delete is off and "This can't be undone." is left out. The window: owner, 25 Dec 2026 22:43. The 10 minutes: owner, 26 Dec 2026 23:01, "Not again for 10 minutes". The refusals and their places: lane P's reads, not an owner decision (D780).
- **Public address in Waitron Cloud, on Remote access:** `~/waitron-campaign-p/designs/d800/pictures/`. Every address is listed once under what it does: "On new links and QR codes" («En enlaces y códigos QR nuevos»), then "Also works" («También funciona») or, for two, "Also work" («También funcionan»), each a link once Cloud's check has opened it. A restaurant chooses its own name once: a field with the suggested name, the whole address under it and Check address; then, in the same place, "Choose {address}?", what new links and codes will do, "You cannot change it later." in bold as the last line, Cancel and Choose address, with the identity check inside that question. When Cloud does not answer the choice, the question stays, with "Waitron Cloud did not answer. The address may already be yours." on the red line and Check again as the main button. A chosen name that is not open yet has a hollow dot and "Setting up" («Configurando»). One switched off has a red dot and "Blocked by Waitron" («Bloqueada por Waitron»), with Since, Reason and How to challenge this under it, as a blocked menu has. After the choice the field never returns. The restaurant's own domain is folded under one line, and stays on new links and codes. "Stop using {domain}" asks first, in the form's place: the address that takes over in bold, "Links and QR codes with {domain} will stop working.", Cancel and Stop using it («Dejar de usarlo»). Both questions' headings are 16 px. A demo has no choice. Owner, 28 Dec 2026 02:25, "Yes, as drawn (Recommended)" (D800, Cloud #1835). An empty name turns the field red with nothing written under it, in place of the drawing's "Enter a name.": Inputs, "Required" (owner, 28 Dec 2026 09:54, A2565), applied here by lane P.
- **Cloud services:** `~/waitron-campaign-p/designs/a2461/pictures/`. The Backups page's layout, width and rows: a state line with the last contact and Refresh status as a text button; `wt-switch` rows with the name as the label and no On or Off beside them (`~/waitron-campaign-p/designs/a2461-2/pictures/`); a line under a switch says only what the switch cannot: trouble, an address, or why it is greyed. A switch that asks first moves only once the person has confirmed; one that works at once shows its new position while saving, locked, with a spinner at the right, and goes back if it fails (owner, 27 Dec 2026, of Automatic error reports: "surely Automatic error reports should be a toggle?"; the other two switches, the watcher, 27 Dec 2026 18:44; the greyed switch's line and the spinner, lane P's; not owner decisions); Backups as a link; the rest under **More**. No button is filled while the box is connected. Plan and prices and Emergency start are rows under Backups, only once Cloud offers them, and each opens a window; a failing payment or a lapsed plan is red in its row. What a switch stops is said in the question before turning it off, never on the page. How the backups are doing is said on Backups only. While the box is not connected, Automatic error reports stands above Connect to Cloud, the one filled button, and there is no More. When Cloud's details are old, Emergency start keeps its last value and its window says "These details may have changed." first. When the box itself cannot be reached, the row has no value, and its open window holds one "Can't reach the box." panel, whose Try again repeats every failed read in it, then the Cloud address and Last checked when they were already known, and the link to print the recovery pack (the address, the watcher, 27 Dec 2026 16:09, not an owner decision). Owner, 26 Dec 2026 22:59, "Yes, with that change (Recommended)" (A2461, #7539); the change is the line "Can't reach Waitron Cloud". Reports above Connect: the watcher, 27 Dec 2026 00:23, not an owner decision. The old details' place, the window when the box cannot be reached and the states not drawn: lane P's, not an owner decision. **Dashboard outside the restaurant** (A2407, #7575) is the switch under Remote access, on the main box only, with its address as a link under it while it is on. While Remote access is off it is greyed, with "Remote access is off." under it. While there is no address, the row has no switch and says "The address for logging in from outside is not available."; if it is already on, the switch stays and the line stands in the address's place (the watcher, 27 Dec 2026 18:19; the words, lane P's; not an owner decision). Turning it on asks first: "People with a Dashboard password can then log in from anywhere, with that password and a code from an authenticator app or an email." On a box that cannot send email: "People with a Dashboard password and an authenticator app can then log in from anywhere. This box cannot send a code by email." It names nobody (the first sentence is in the drawing the owner approved, 28 Dec 2026 10:09; the second, lane P's). Turning it off asks only when you are outside. Turning off Remote access turns it off too, and it stays off when Remote access comes back. Only an administrator changes it (owner, 26 Dec 2026 13:56). From outside, the questions for Remote access and Stop Cloud access end with "This page will lose its connection."; when the reply is lost, the red line says only "The connection has closed." (the watcher, 27 Dec 2026 17:05; the words, lane P's; not an owner decision).
- **Backups: the Scheduled backup page:** `~/waitron-campaign-o/receipts/a2372/round-3/drawings/`,
  `scheduled-page-*`; the states not drawn, `~/waitron-campaign-o/receipts/a2372/built-part3/`. The
  top card has one row for each place that holds backups, off-box storage first, then Waitron Cloud,
  then this box, with the time of its last backup. A place with a fault has its badge and reason
  under its name; old backups that could not be removed are said there with no badge. When the last
  backup was not made at all, the card's first line says so with the badge Failed. Under it the form
  is always open: Where, When and how many backups to keep. Save changes is quiet until something
  changes; Cancel shows only then and puts the saved values back. When the box's settings change
  while the page is open, every part nobody has changed follows them, and what was typed stays. Turn
  off stands last and asks once more, "Turn off scheduled backups?", with its own Cancel; while it
  asks, the form cannot be saved and its own Cancel is left out. With backups off, the filled button
  is Turn on backups and there is no Turn off. A box never set up opens with the folder
  `/var/lib/waitron/backups`, 7 backups and 30 days filled in, and sends nothing until the press.
  When the saved settings cannot be used, an amber notice says so above What the box recorded, the
  same folder is suggested and both limits are empty, because a guess could delete backups; when the
  box has no backup key it can use, the notice says that instead. A box that is not the main one
  shows one sentence and no form. After Save, Turn on backups or Turn off, the keyboard goes back to
  the pressed button, or to the first field when that button can no longer be pressed; when a
  refusal marks a field, it goes to that field. The form's Cancel puts it on the first field, and
  Turn off's own Cancel on Turn off. Somebody already in another field stays there. Drawings: owner,
  25 Dec 2026 19:24, "Yes, build it (Recommended)". The empty limits: the watcher, 25 Dec 2026
  21:12. No line about the limits after a restore: the watcher, 25 Dec 2026 17:32. The states not
  drawn, "Backup not made" and the missing key: lane P's read, not an owner decision (A2372, #7275). While the continuous copy goes to Waitron Cloud, Turn off also ends it, and its first sentence names both: "Scheduled backups and the continuous copy to Waitron Cloud stop." («Las copias programadas y la copia continua en Waitron Cloud se detienen.»). With own storage or a spare box the sentence names only the scheduled backups. That it is said: the watcher, 28 Dec 2026 13:10; the words: lane P, 28 Dec 2026 13:20. Neither is an owner decision (A2330). While the continuous copy goes to Waitron Cloud, switching the saved Waitron Cloud off shows one line before Save, in ordinary ink, 12 px under the switch: "Saving also stops the continuous copy to Waitron Cloud." («Al guardar, también se detiene la copia continua en Waitron Cloud.»). It is read out when it appears and goes when the switch is on again. When Cloud is unavailable and Remove Waitron Cloud was pressed, the line takes that button's place. With own storage or a spare box there is no line. That it is said: the watcher, 28 Dec 2026 14:40; the words and the place: lane P, 28 Dec 2026. Neither is an owner decision. (A2330)
- **Backups: the Continuous copy page:** `~/waitron-campaign-o/receipts/a2372/round-3/drawings/`,
  `continuous-page-*`; the first row is "Last confirmed copy", not "Last copy" as drawn. The top
  card has that row and "Changes still to copy". A fault has its red badge, Stopped, Failed, Paused
  or Behind, with the front's words beside it, under the last confirmed copy; the time is left out
  when the box does not know it. A location check that fails has the badge Failed and its exact
  cause. A stopped copy shows no waiting changes, except when its settings or its folder cannot be
  used. A copy that is starting has one row, "Continuous copy", with "Starting" in ordinary weight,
  unless the bell says it is behind; then it has the badge Behind. Start the copy again is the
  filled button, only where the box can try again and the form is closed; a refused start is the red
  line directly above it. Go to Diagnostics shows when the copy has stopped, but not when it needs a
  new backup key or when its settings or folder cannot be used. The second card has the backup
  location's name, an outlined Change location, and Turn off last. Change location opens the form in
  that card's place, under the status; Cancel puts the saved location back. The secret access key is
  always typed again. A copy never set up shows the form alone, with no Cancel. Turn off asks once
  more, "Turn off this copy?", with its own Cancel at the left, and then the empty form shows. A box
  that is not the main one shows one sentence in a card. Change location puts the keyboard on the
  first field; the form's Cancel, a Save that worked, and Start the copy again put it on Change
  location; Turn off puts it on the first field, and its own Cancel on Turn off; a refusal puts it
  on the field it marks, or back on the pressed button. Drawings: owner, 25 Dec 2026 19:24, "Yes,
  build it (Recommended)". "Last confirmed copy", Go to Diagnostics, the keyboard and the states not
  drawn: lanes O's and P's, not an owner decision (A2372, #7471). With the copy in Waitron Cloud: `~/waitron-campaign-p/designs/a2330/pictures/`, `9` to `14`. Beside the badge for an ended connection or a refusal stands the front's first line, not its reason. The location card says Waitron Cloud. While the scheduled backups go to Waitron Cloud, Change location opens with one list, "Backup location" («Ubicación de la copia de seguridad»), with Waitron Cloud first, then S3-compatible storage, and the saved place chosen; the storage fields, Test and the sentence about the storage's settings show only for S3-compatible storage. It is a list, not joined buttons, like Where on the Scheduled backup page. Save is quiet until the place or a field changes, so it is filled as soon as another place is chosen, unlike `14`. Saving Waitron Cloud first asks Cloud for access. Only when Cloud accepts does the copy to the restaurant's own storage end and its saved settings go; what was already copied stays there. When Cloud does not accept, the own copy keeps running, its place stands in the top card as the saved location, the list keeps Waitron Cloud, and the red line is above Save, which can be pressed again. There is no Turn off while the list shows, whichever place is saved: the copy to Waitron Cloud ends with the Cloud backups. Without Cloud backups there is no list, and Turn off stays. The last confirmed copy to Waitron Cloud is kept when the box is switched off normally and shows with its own date after the next start; it changes no word and starts or stops nothing. The drawings, and no Turn off of its own: owner, 27 Dec 2026 16:20, "Yes to both (Recommended)". Cloud asked first, and the kept time: the watcher, 28 Dec 2026 13:10 and 13:14. The saved place after a refusal, Save's look after a change, and the states not drawn: lane P's reads. None of these last is an owner decision (A2330).
- **Backups: the Recovery pack page:** `~/waitron-campaign-o/receipts/a2372/round-3/drawings/`,
  `pack-page-*`; the dates carry the year, and after Print only the second sentence drawn is used.
  One card has the rows Made, Made by and Pack number; Made by is left out when the box does not
  know the name. A pack that is out of date has the amber badge Out of date under Made, with the
  front's reason: it does not say where the copies are now, it has no Waitron Cloud QR code, or
  both. When the box cannot read its backup settings, "The box cannot read where your copies are
  now." stands there with no badge; when the Cloud code is missing too, only the Cloud reason shows,
  with the badge. With no copies set up now, the copies are never a reason. Once somebody has
  changed the master key in the Dashboard, "Older backups open only with the packs from before" the
  day of the last change stands under the rows. With no pack yet the card says "Not made yet". With
  no master key, an amber dot and "No master key" come first, and Make a new master key is the only
  button. Otherwise Print is the only button, filled when no pack has been made or the pack is out
  of date, and outlined in every other case, also when the box cannot read where the copies are.
  After either button has made a pack, the card shows that pack's rows, "Print it twice and keep
  each one locked away in a different place, off the box.", then the sentence about older backups
  when there is one, and Download PDF and Open to print, both outlined, in the button's place. Print
  comes back when a newer pack replaces that one, when it goes out of date, or when the person
  leaves the page. The first load shows the shared loading shapes and no button; a failed read shows
  the red panel alone, or above a pack just made. No standing sentence mentions a second pack.
  Drawings: owner, 25 Dec 2026 19:24, "Yes, build it (Recommended)". Why a pack is out of date:
  owner, 24 Dec 2026 13:26, "Yes, land it (Recommended)" (A2309). That the box suggests printing it
  twice: owner, 24 Dec 2026 18:01, "No spare (Recommended)" (A2380). The year and the return to
  Print: the watcher, 27 Dec 2026 07:13 and 07:20. The words and the states not drawn: lane P's
  reads, not an owner decision (A2372, #7474).
- **Backups: the Keys and backup check page:** `keys-page-*` in the same folder; the dates carry the
  year. The first card has Last backup check with its date, and an outlined Check a backup. The date
  is that of the last check that worked, and shows only when that check used the current master key
  and was in the past 30 days; otherwise the row is left out and the button stays. With no scheduled
  backup place set up, the button is left out, and with no date either, so is the card. The second
  card, Keys, has the master key's name with the pack that holds it, and the backup key's number and
  fingerprint, each with its name above it at every width. Under them, when it is so, the shared
  amber notice says that backups still use an older backup key. Make a new master key and Change the
  backup key come last, both outlined, one to a line on a phone. With no master key, Make a new
  master key is filled and Change the backup key is left out. After Make a new master key, the
  Recovery pack page's card stands above the others, with the heading Recovery pack, the new pack's
  rows and its two buttons. The first load and a failed read are as on the Recovery pack page, but
  the red panel says "The backup status could not be loaded." Drawing: owner, 25 Dec 2026 19:24,
  "Yes, build it (Recommended)". The missing date row and the new pack's card: the watcher, 27 Dec
  2026 07:13; only the current master key's check: the watcher, 27 Dec 2026 07:45. The states not
  drawn: lane P's reads, not an owner decision (A2372, #7474).
- **Backups: Download:** `~/waitron-campaign-c/receipts/a2323/drawings-3/`, without the `month-*`
  pictures, which are the next entry's.
  Download is the outlined second button beside Back up now, for administrators on the main box. It
  opens "Confirm it is you" when the sign-in is more than 15 minutes old. One press is enough: the
  button reads "Preparing the file…" with its spinner, then the browser downloads the file by
  itself, once, in the tab where Download was pressed, on whichever Dashboard page it shows. No
  button, line or notice says "save", and nothing says the file was downloaded. While it is
  prepared, one line under the buttons says "The file downloads by itself when ready, if the
  Dashboard is still open.", with a plain Cancel at its end. For the hour the box keeps the file,
  the button reads "Download (1.2 GB)" for every administrator, and the line says "The box keeps the
  file until 14:26." with Delete the file, which asks first. While the file is prepared, another
  administrator, and the same person in another tab or on another device, sees only the spinner
  button. On a phone the two buttons share the row while their words fit; otherwise each takes a
  full line, Back up now first. A refusal is the red line directly above the two buttons, shown only
  to the person who pressed, until they press again or the hour ends. While the box has no backup
  key it can use, the page's first line gives that reason as soon as it loads, unless a worse fault
  comes first, until a key works again. A full disk found before the start gives both figures, "4.4
  GB needed, 1.3 GB free", counting the space the box keeps free; a disk that fills part-way, or two
  figures that round to the same, gives none. After a full disk, changed settings, a restart or an
  unknown cause the button reads Try again, with no icon. Over 4 GB, for the person who pressed, and
  while the box has no backup key it can use, for every administrator, there is no Download button,
  and Back up now, where the page shows it, takes the full line on a phone; if the keyboard was on
  Download, focus goes to the message, with no ring. A manager who is not an administrator sees Back
  up now alone. A notice tells the person who pressed, on any Dashboard page, Backups included, "The
  backup file has not been downloaded yet." with "Download (1.2 GB)", only when no browser of theirs
  asked the box for it. A refusal's notice gives the reason with Go to Backups, and does not show
  where the red line is on the screen. Owner, 25 Dec 2026 16:57, to the changed design: "Yes, change
  it (Recommended)". Which refusals say Try again, the hour's button and the one tab that downloads:
  the watcher, 25 Dec 2026 17:01. The drawings, with no Download button while the box has no backup
  key it can use: the owner, 25 Dec 2026 19:24, "Yes, land it when ready (Recommended)". Showing
  that reason as soon as the page loads: the watcher, 25 Dec 2026 19:55. The exact words, and no
  button over 4 GB: lane C's drawings and lane P's reads, not an owner decision (A2323, #7224).
- **Invoices: the month's file:** `~/waitron-campaign-c/receipts/a2323/drawings-3/`, `month-*`. It
  works as Download on Backups does: one press on Download November 2026, "Preparing November 2026…"
  with its spinner, then the browser downloads the file by itself, once, in the tab where it was
  pressed, on whichever Dashboard page it shows. While it is prepared, the line under the guide link
  says "The file downloads by itself when ready, if the Dashboard is still open.", with no Cancel;
  the same person in another tab or on another device sees only the spinner button. Once the
  download starts, the page looks as at rest, and the box deletes the file when it has been sent in
  full. If no browser is taking the file ten seconds after it is ready, or after a download breaks
  off, the page says "The invoices for November 2026 are ready until 14:26." with an outlined
  "Download (346 MB)", and a notice on any Dashboard page says "The invoices for November 2026 have
  not been downloaded yet." with the same button. Closing the notice leaves the page's line. The
  file, its line and its notice are only for the person who asked for it, in any of their tabs. When
  the file could not be prepared, the reason shows under the guide link and in a notice, with Go to
  Backups, or an administrator's sign-in, when the disk ran short. The button still names the month,
  never Try again. "The box restarted before the invoices for November 2026 were ready." shows only
  as a notice, in the tab that pressed. The drawings: the owner, 25 Dec 2026 19:24, "Yes, land it
  when ready (Recommended)". The same way of working as Backups: the watcher, 25 Dec 2026 17:01. The
  exact words, and the restart notice only in the tab that pressed: lane C's drawings and build and
  lane P's reads, not an owner decision (A2323, #7233).
- **Form fields:** `mockups/2026-11-29-field-look/1-underlines.png` column b,
  `2-fill-variants.png` variant 3. Spec: `2026-11-29-field-look-design.md`. Approved 29 Nov.
- **Report a problem, saved on the box, and Problem reports on Diagnostics:**
  `~/waitron-campaign-k/receipts/a982-s2/drawings-final/`. Owner, 22 Dec 2026 17:41, "Yes, fold it
  away (Recommended)", on `before-390`, `cloud-saved-390`, `diagnostics-1440` and `opened-1440`;
  built in #6848 and #6863. The frames show the technical file open; the decision wins: it sits behind
  **Technical details** («Detalles técnicos»), a `wt-disclosure` closed on entry whose heading and
  contents keep the window's own edges, and Download report still holds the whole file. Each window
  is as tall as its content, grows when the fold opens, and then scrolls above its buttons.
  - **On the till and the Dashboard, signed in and online:** the window says that Report a problem saves the report on
    the box and who can read it, then shows the privacy warning, the description and Technical
    details. Cancel is at the left, Download report is outlined, and Report a problem is the one
    teal button; only it saves. Where Waitron Cloud is offered, a sentence under the description
    says what can be sent after saving, and Technical details shows the Cloud attachment first, then
    the report, each under its own label.
  - **After saving:** the title is "Report saved" («Informe guardado»), with "Managers and
    administrators can read it." («Los encargados y administradores pueden leerlo.») and the
    person's own words, and no file. Close is at the left and Download report at the right; Send to
    Waitron Cloud, where offered, is outlined too, and appears only here. Once the report is sent or
    queued, the result shows under the person's words and Send goes, also after losing and regaining
    the connection. Three buttons stack on an upright phone; two sit
    side by side. Without Send, this window takes the compact width.
  - **Download only:** signed out, offline, or on the Dashboard with access only to inspect invoices,
    the window only downloads.
  - **The Dashboard's windows** have no frame of their own: they are the till's, with the Dashboard's
    44 px buttons.
  - **On Diagnostics:** Problem reports sits above the log's filters, with Refresh reports at the
    right of its heading, or under it where both do not fit. One `wt-data-table`, newest first:
    Description (two lines at most; "No description" in grey), Device ("Dashboard" in every language for
    a report saved there), Saved, and a › on every row. A report the box makes by itself looks the
    same: Device is "This box" («Este servidor») and the description is one fixed sentence in the
    reader's language, saying only what failed: "Waitron could not read all of an answer from the
    tax agency (AEAT)." («Waitron no ha podido leer por completo una respuesta de la AEAT.»). One
    row for each kind of fault and Waitron version.
    The standard column control can hide Device and Saved. On a phone the device and time sit under
    the description. A report opens in a window with the person's words, the device and time in
    grey, and Technical details; Close and red Delete… are at the left and Download report,
    outlined, at the right. A report that has gone is the floating red box.
  - **Not owner decisions:** the till's device name, no file after saving, and Cloud descriptions kept
    in their own list (the watcher, 22 Dec 2026 14:16); Send outlined (the watcher, 14:29); the column
    control (the watcher, 20:18); saving from the Dashboard, with "Dashboard" as the device and no
    person's name (the watcher, 21:09); download only for an invoices-only inspector, and no second
    Send after reconnecting (the watcher, 21:34); window heights and the fold's edges (lane P's read of #6848); the
    look and words of the box's own report (lane L's build and lane P's read, A2475). The owner asked
    for the report itself, 26 Dec 2026: "if it is in a form that we can't read then it should report
    a bug so we can fix it", and landed it, 27 Dec 2026 21:33 (#7414).

### Shared pieces on every screen

The one-of-each spec (`2026-12-02-one-of-each-ui-design.md`, approved 2 Dec round by round) draws
them: bottom sheets `mockups/2026-12-02-popups-and-sheets/option-sheet-B.png` (round 1); loading,
failed and empty `mockups/2026-12-02-load-empty-error/` `option-L.png`, `option-F.png`,
`option-E.png`, option A in each (round 2); status badges `mockups/2026-12-02-badges/option-pills-A.png`
(round 4); fold-open sections `mockups/2026-12-02-disclosures/option-disclosure-A.png`,
`option-marker-chevron.png` (round 5); selection bar
`~/waitron-campaign-p/designs/select-bar/pictures/`
(round 6); search and pick `mockups/2026-12-02-search-and-pick/option-search-A.png`,
`option-pick-A.png` (round 7); numbers `mockups/2026-12-02-number-entry/` `option-money-B.png` with
`-C`'s column, `option-counts-A.png`, `option-time-A.png`, `option-keypad-A.png` (round 8); colours
(round 9, under Appearance); pick-one bar and pills `mockups/2026-12-02-tabs-and-switches/`
`option-pickone-A.png`, `option-several-A.png` (round 10); delete question
`mockups/2026-12-02-deletes-dates-languages-printers/option-delete-A.png` (round 11); dragging
`mockups/2026-12-02-one-drag-look/` `approved-tree-up.png`, `approved-tree-down.png`,
`approved-list.png`, `approved-tiles-copy.png` (`2026-12-02-one-drag-look-design.md`). The till
keeps its redesign's top bars, sheet heads, choice tiles, course pill and Bills chips.

### Screens with no approved drawing

Setup's master-key pages, the rota page, the staff list, and
any other screen with no entry above: the screen as built on `main` is its current design. A
change to how it looks gets a drawing approved by the owner first. Owner, 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#screens-with-no-approved-drawing)).

**The till's Hardware window** (no frame; owner, 13 Dec 2026, 14:55, 15:55 and 17:36; the "or", watcher, 13 Dec 2026, 16:52; one refusal for QR and NFC, watcher, 13 Dec 2026, 17:07; recorded in lane I's questions for #5956): each list has Scan beside it where scanning is offered. A list's pick waits for **Save** at the right of the bottom row; Save is greyed until a pick changes, and the window closes once every pick is stored. **Cancel** at the left closes the window and throws away picks not yet saved. Scan replaces the lists with the hardware's name, a full-width teal **Scan QR code** as tall as the bottom row's buttons, then, while the phone is listening for NFC, the shared "or" (`alternativeDividerStyles`, `packages/ui/src/alternative-divider.ts`: a small grey word between thin lines, as on Dashboard sign-in) and the NFC instruction, and Cancel alone at the left, which returns to the list. The window keeps one width on every step. A scanned or tapped sticker is used at once, without Save. Every sentence calls the hardware's label a "sticker" («pegatina»; Catalan and Valencian «adhesiu»). A Waitron sticker this device cannot use reads "That hardware is not available on this device." («Ese hardware no está disponible en este dispositivo.») for QR and NFC alike: in the window, on the red line above the buttons; on the Counter's list, in the floating red box, which opening Hardware clears; in Pay, in Pay's notice, the sentence alone, with no Show the list (owner, 9 Dec 2026 19:59, refusal-look question c, "Drop it (Recommended)", recorded in `mockups/2026-12-09-refusal-look/NOTES.md`; built in #6346) (Patterns, "Refusal line").

**The Dashboard's "Confirm it is you" window** (no frame; owner, 13 Dec 2026, 22:40; Set password, watcher, 13 Dec 2026, 23:47; recorded in lane K's questions for #5965): it opens with its title and the sign-in fields, with no introductory sentence. When the account has no password or passkey, the red line "Your account has no password or passkey." («Tu cuenta no tiene contraseña ni llave de acceso.») sits 16 px under the title, above **Cancel** and **Set password**, in a window of the compact width (`--wt-modal-compact-width`). Set password asks the box for the emailed temporary password while the person is still signed in; its button shows it is busy, and Cancel still works. When the box refuses or cannot be reached, the window and the session stay, and the refusal takes the place of the line about the account, never beside it: "This box cannot send email. The temporary password was not sent." («Este servidor no puede enviar correos. No se ha enviado la contraseña temporal.»), with the same two buttons. At the next press the line about the account comes back until the box answers. When the box accepts, the window closes and, after the unsaved-work check, the person is signed out to the sign-in card's password step, with the same muted line and counting-down link as after "I've forgotten my password" (A code or temporary password from an email); the minute counts from the box's answer, not from when the card appears. Keep editing at that check leaves them signed in with their work, the email already requested (A2390, #7174; not an owner decision). When the person's sign-in details cannot be read, the body says "Your sign-in details could not be loaded." with a **Try again** button, and Continue is greyed; this is not yet the failed-load panel (Couldn't load). Drawn by `apps/dashboard/src/widgets/fresh-sign-in-dialog.ts` and `fresh-sign-in.ts`.

**A recovery pack nobody saved** (no window at sign-in): on a live venue whose recovery pack nobody has downloaded, printed or copied, Overview's Still to do has the row Recovery pack with **Download a new recovery pack**. One press makes a new pack, starts its download and shows it in the recovery pack window, which ends with **Close**, outlined, at the left. "Confirm it is you" comes first when needed; cancelling it closes the window with nothing said. If the pack cannot be made, the red line stands above Close and the same button. If the pack was made but the browser cannot confirm that the box uses its key, the window shows the amber strip "The box may be using this new master key. This browser could not confirm it.", or the reason when the disk could not be prepared, then the key with Download, Print and Copy, and at the foot Close and **Try again** («Volver a intentarlo»), which asks the box again about the same pack. If somebody has already taken a pack, the red line says "Someone has already downloaded, printed or copied a recovery pack." («Alguien ya ha descargado, impreso o copiado un paquete de recuperación.»), with Close alone. Backups keeps its own window, warning and red button, and there the last button stays **Continue**, which waits for Download or Print. Drawn by `apps/dashboard/src/widgets/still-to-do.ts` and `recovery-pack-dialog.ts`. (The row, the window and Close: owner, 28 Dec 2026, recorded 20:08, `~/waitron-campaign-p/designs/a2370-8/` `09`, `20`, `21`. The cancelled, failed, not-confirmed and already-taken states: lane P's reads, not owner decisions. A2370, #7742.)

**The till's Seat window: booking warnings** (no frame; A550, #6436 and #6461; plan cleared by the watcher, 18 Dec 2026 04:24, and its look by the watcher, 18 Dec 2026 04:52; table names: the owner, 19 Dec 2026 21:05, relayed by the watcher in lane E's questions; the joined-group listing, the watcher, 21:05; whole names kept on one line, the watcher, 22:05): the window's title is "Seat at {table}" («Sentar en {table}»). The title, the warning strip and the arrival card show each table's long name exactly as saved, including its capitals: a venue that saved "4" sees "Seat at 4", one that saved "Table 12" sees "Seat at Table 12" («Sentar en Table 12»). A joined group lists its tables' long names in floor order, joined by "and" («y»), even when the group has a name for today; at phone width the title wraps between names, never inside one. When the tables being seated include one with another booking later in the current service, or in a later service within the next 30 minutes, the window shows one shared warning strip per booking (`warningStrip`, `apps/till/src/widgets/table-status.ts`: amber, calendar icon, bold words wrapping evenly), 8 px apart: under the arrival card and above "or a walk-in" when there is one, otherwise 16 px under the top bar, above "How many guests?": "Booking “Garcia” starts on Table 12 at 21:30." («La reserva de «Garcia» empieza en Table 12 a las 21:30.»), the time as Time of day. The strip asks nothing and stays while the window is open; Seat still seats a walk-in and the booking keeps its table. The booking that can be seated now gets no strip: its table joins the arrival card's top line, "Booked for 21:30 · Table 12" («Reserva a las 21:30 · Table 12»), the name in its saved capitals inside the capitalised line. While the bookings are read the window shows the grey loading shapes (Loading). When they cannot be read, the failed-load panel (Couldn't load), "The bookings could not be loaded." («No se pudieron cargar las reservas.») with Try again («Reintentar»), stands where the strips and card would be, and the walk-in form stays usable under it. The window closes when the room on screen, the signed-in person or the connection to the box changes.

**The till after a Join: booking warnings** (no frame; A550, #6673; all three Join paths cleared by the watcher, 21 Dec 2026 06:59 and 07:13; the ✕ and how long the strips stay, the owner, 21 Dec 2026 09:55, "Looks right: land it (Recommended)", recorded in lane F's questions): after tables are joined on Tables, seated or free, or from an order, each booking due on the joined tables shows as one shared warning strip (`warningStrip`), drawn, worded and chosen as in the Seat window above, 8 px apart. On Tables the strips sit under the room's title line and above the Update layout line. On an order they sit under the order's own warning strip and above a print problem; while the menu sheet is open on a phone they sit in its header. Each strip has a ✕ at its right end, which closes only that strip and returns focus to the screen. The ✕'s label, "Close message" («Cerrar mensaje»), ends where the ✕ ends and is drawn in front of the next strip or, in the phone's menu sheet, the menu choice below it. It opens above the ✕ on Tables and below it on an order, where the order's title bar would cover it or, on a short screen, the scrolling order would cut it off. The strips stay until closed, until another Join succeeds, until staff leave the screen, or until the room, the order's party, the signed-in person or the connection to the box changes. Nothing shows during the first read of the bookings or when none is due. When they cannot be read, the failed-load panel (Couldn't load), "The bookings could not be loaded." («No se pudieron cargar las reservas.»), stands in the strips' place with Try again («Reintentar»), which repeats only that read, and the same ✕. While Try again reads them, the panel stays and its button shows it is busy. The join stands and each booking keeps its table.

**The booking window's Table field: other bookings** (no frame; A2536, #7543; the words, Seated and Try again: the watcher, 27 Dec 2026 15:26 and 15:48; the look: lane P's read; not owner decisions): on the Dashboard and the till, when the chosen table has other bookings Booked or Seated on the chosen date, one muted 12 px line 4 px under the field names them in time order, with the label once: "Also booked: 16:00 Ron, 6 guests · 21:00 Ana, 2 guests" («Otras reservas: 16:00 Ron, 6 comensales · 21:00 Ana, 2 comensales»). It wraps only between bookings. The booking being edited is left out, and so are completed, cancelled and no-show ones. With none, there is no line. It asks and refuses nothing. When they cannot be read, the failed-load panel (Couldn't load) stands under the field with Try again, stays there while it tries again, and Save stays usable.

**The till's Update layout and Reset to plan windows: booking warnings** (no frame; A550, #6461; plan cleared by the watcher, 18 Dec 2026 04:24; not an owner decision):

- **When it checks:** before a layout is applied, the till reads which bookings the change would affect: a table's presence, name or group changing, never its position or rotation alone. Update checks the service the banner offers; Reset checks the service already on the floor.
- **Update:** goes straight through when no booking is affected. Otherwise it opens a confirmation window of the compact width (`--wt-modal-compact-width`), "Update Terrace?" («¿Actualizar Terraza?»), with **Cancel** and **Update layout** («Actualizar plano»).
- **Reset:** keeps its window, "Reset Terrace?" («¿Restablecer Terraza?»), at the same compact width.
- **The warnings:** each affected booking is one shared warning strip (`warningStrip`, `apps/till/src/widgets/table-status.ts`), drawn and worded as in the Seat window above, under the title, 8 px apart, above Reset's sentence. The strip keeps its pale colour on the floor map. The strips ask nothing, and each booking keeps its table.
- **While reading:** the Reset window shows two grey loading shapes where the strips will be, with Reset greyed, and the Update layout banner button is greyed.
- **When the bookings cannot be read:** the failed-load panel (Couldn't load), "The bookings could not be loaded." («No se pudieron cargar las reservas.») with Try again («Reintentar»), stands where the strips would be. Cancel and the window's main button stay usable.
- **Closing:** the window closes when the room on screen, the signed-in person or the connection to the box changes.

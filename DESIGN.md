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
[shared pieces list](docs/developers/shared-pieces.md) or a spec disagrees with it, this file wins, and so do the files in `docs/design/`;
design-system.md says how to use each shared component in code.

- **Build from the Current drawings.** Each screen is built from the frames its entry names, never
  from an older spec or from what `main` shows today.
- **One way per kind.** Each kind of thing a person reads is written as Formats says, and each
  repeated piece is drawn by the shared component Patterns names. A screen that shows one kind of
  thing two ways (two date styles, two steppers, two banners) is not finished.
- **Rules replace rules.** An owner-approved new look changes its rule here in place and deletes the
  rule it replaces. This file holds no history; the commit message does. Each rule names the owner
  decision it rests on.
- **Who edits it.** Only the design-review lane (lane P) edits this file and `docs/design/` (owner, 7 Dec 2026,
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

## Which file holds a screen

For a change to a screen, open its file, and read here the sections named beside it, not the whole.
Every screen also needs "Do's and Don'ts", "Hierarchy" (the text sizes), "Money", "Day and time", "Refusal line", "Button row and pinned footer".
For the drawing of a shared control, such as any till sheet, also read "Shared pieces on every screen" under Current
drawings: a newer drawing there wins over the one in the screen's file.
For a button, a field, a table token or a movement, read its part of Components. In a section that lists
screens, search for yours. The [shared pieces list](docs/developers/shared-pieces.md) says which piece draws what.

- **Till: the floor:** tables, All zones, the ☰, the jobs list, bookings and seating: [till-floor.md](docs/design/till-floor.md).
  Also here: "Time of day"; "How long ago"; "Durations"; "People's names"; "List rows"; "Status badges and count badges"; "☰ and ⋮"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs".
- **Till: the order and its dishes:** the order screen, the menu, dish sheets, allergies, taking dishes off, table and bill menus: [till-order.md](docs/design/till-order.md).
  Also here: "Quantities and weights"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs"; "Counts"; "Dish names"; "Choosing one"; "Selection bar"; "Number entry"; "☰ and ⋮".
- **Till: Pay and Paid:** the bill, ways to pay, the reader, Paid, discounts, a booking’s payment on the bill: [till-pay.md](docs/design/till-pay.md).
  Also here: "Quantities and weights"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs"; "Percentages and VAT rates"; "Choosing one"; "Number entry".
- **Till: the Counter, and guests’ orders that wait:** the Counter’s list and order screen, a guest’s order waiting for a waiter or for payment: [till-counter.md](docs/design/till-counter.md).
  Also here: "Quantities and weights"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs"; "Counts"; "Time of day"; "How long ago"; "List rows"; "Status badges and count badges".
- **Till: Bills:** a finished bill and its receipt, the collection window, overpaid bills: [till-bills.md](docs/design/till-bills.md).
  Also here: "Quantities and weights"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs"; "Invoice and document numbers"; "List rows"; "Tables and their filters"; "Status badges and count badges".
- **Till: refunds:** reopening a closed bill, the refund window, View payments: [till-refunds.md](docs/design/till-refunds.md).
  Also here: "Quantities and weights"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs"; "Top bar and title row"; "Page banner and notices"; "Negative amounts"; "Choosing one"; "Number entry".
- **Till: staff and this device:** clocking in and out, My hours, sign-in, PIN codes, the Hardware window: [till-staff.md](docs/design/till-staff.md).
  Also here: "Time of day"; "Time range"; "Durations"; "People's names"; "Number entry"; "A code or temporary password from an email"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs".
- **Kitchen screens and tickets:** Station, Pass, Pass display and the paper ticket: [kitchen.md](docs/design/kitchen.md).
  Also here: "Quantities and weights"; "How long ago"; "Durations"; "Dish names"; "Loading"; "Couldn't load"; "☰ and ⋮".
- **Dashboard: money and fiscal filing:** a closed bill in Orders (View details), the payments of a booking in Bookings, Sales & takings with overpaid bills and tips by person, fiscal filing, the certificate, other reports: [dashboard-money.md](docs/design/dashboard-money.md).
  Also here: "Page banner and notices"; "Loading"; "Couldn't load"; "List rows"; "Pop-ups, sheets and dialogs"; "Tables and their filters"; "Tabs, pick-one bar and on/off pills"; "Week and date range"; "Negative amounts"; "Percentages and VAT rates"; "Invoice and document numbers"; "Period stepper (‹ title › Today)".
- **Dashboard: menus, departments and floor plans:** menus, products, units, departments, periods, table QR codes, floor plans, the calendar and bookings: [dashboard-menus.md](docs/design/dashboard-menus.md).
  Also here: "Page banner and notices"; "Loading"; "Couldn't load"; "List rows"; "Pop-ups, sheets and dialogs"; "Tables and their filters"; "Tabs, pick-one bar and on/off pills"; "Sub-page heading"; "Dish names"; "Quantities and weights"; "Percentages and VAT rates"; "Time range"; "Selection bar"; "Search and pick"; "Number entry"; "Drag, and the box's plain pages".
- **Dashboard: devices, printers and alerts:** devices and pairing, device profiles, card readers, printers and the print queue, alerts, Diagnostics and the box’s problem log: [dashboard-devices.md](docs/design/dashboard-devices.md).
  Also here: "Page banner and notices"; "Loading"; "Couldn't load"; "List rows"; "Pop-ups, sheets and dialogs"; "Tables and their filters"; "Tabs, pick-one bar and on/off pills"; "Device, box and printer names"; "How long ago"; "Choosing one"; "Search and pick".
- **Dashboard: the shell, people and settings:** logging in, accounts, venue settings, staff and hours, the activity log, Cloud services after going live, guest emails: [dashboard.md](docs/design/dashboard.md).
  Also here: "Page banner and notices"; "Loading"; "Couldn't load"; "List rows"; "Pop-ups, sheets and dialogs"; "Tables and their filters"; "Tabs, pick-one bar and on/off pills"; "People's names"; "Device, box and printer names"; "Time range"; "Durations"; "Period stepper (‹ title › Today)"; "Choosing one"; "Search and pick"; "A code or temporary password from an email".
- **Guests: emails, the menu and ordering to collect:** guest and staff emails, booking a table, the customer menu, ordering and paying on the phone: [guest-ordering.md](docs/design/guest-ordering.md).
  Also here: "Quantities and weights"; "Dish names"; "Phone numbers"; "Loading"; "Couldn't load"; "Choosing one"; "Number entry".
- **Guests: ordering and paying at a table:** Our order, sharing the bill, calling a waiter, paying and splitting by phone: [guest-table.md](docs/design/guest-table.md).
  Also here: "Quantities and weights"; "Dish names"; "Loading"; "Couldn't load"; "Pop-ups, sheets and dialogs"; "Tabs, pick-one bar and on/off pills"; "Choosing one"; "Number entry".
- **The box's plain pages:** waiting, recovery, trust, secure connection and print agent setup pages, a box that did not start, resetting it, the box’s own screen, a box that cannot tell whether it is the main box, the USB installer, a disk that does not open: [box-plain-pages.md](docs/design/box-plain-pages.md).
  Also here: "Device, box and printer names"; "Time of day"; "Loading"; "Couldn't load"; "Choosing one"; "Drag, and the box's plain pages".
- **Setup, restore and going live:** first setup, joining or recovering, the restore pages, Safe mode, going live, the recovery pack’s paper: [setup.md](docs/design/setup.md).
  Also here: "Device, box and printer names"; "File sizes"; "Time zones"; "Loading"; "Couldn't load"; "Choosing one".
- **Box status and backups:** Box status, Backups and its pages, Cloud services, the month’s file, Report a problem: [box.md](docs/design/box.md).
  Also here: "Device, box and printer names"; "File sizes"; "How long ago"; "Page banner and notices"; "Loading"; "Couldn't load"; "List rows"; "Status badges and count badges"; "Pop-ups, sheets and dialogs".
- **Waitron Cloud:** venues, backups held by Cloud, sign-in, transfer, billing, public address, history: [cloud.md](docs/design/cloud.md).
  Also here: "Business and venue names in Waitron Cloud"; "File sizes"; "How long ago"; "Phone numbers"; "Loading"; "Couldn't load"; "List rows"; "Pop-ups, sheets and dialogs"; "Selection bar"; "A code or temporary password from an email".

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
- **Suggestion** (`suggestion-fill`, `suggestion-line`): purple, for words the AI suggests that
  nobody has accepted yet, and for the strip that counts them. Nothing else uses it. A suggested
  field also has the undo arrow at its end and is spoken as suggested. While it is focused its label
  stays grey and the line under it shows the focus. Typing takes the purple away and keeps the
  arrow. Both colours live only in `colors.css`.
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
till has five sizes plus its money figures (below). The one larger size on the dashboard is the live
page's news (`--wt-font-size-news`; Patterns, "Going live on the same box"), used nowhere else: it
follows the venue's text size and is at most 16% of the screen's width. The kitchen card has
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
- **A fact shown as text** has a muted label in normal weight. Its value is body text in normal
  weight in a list of details and on a settings card, and bold for an amount in a summary. On a
  settings card they stand side by side, and one above the other on a phone (no owner decision
  recorded). Lines that add up to a total are drawn as Patterns, "Lines that add up", says.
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
  pay or Overpaid, is 22, label and amount alike; Total, Discount, Tip, Paid, Refunded and
  Card refund in progress are 14 (Discount, Tip and the lists, see Patterns). Pay's own breakdown and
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
  7 Dec 2026, "OK, land when green (Recommended)" for #5432.
- **My hours on the till is the exception, on its day, week and month:** from 800 px wide everything sits in the 576 px middle column: the Worked panel, the rows, a day's waiting change, and the week's and month's switch and period row. The rows are one group with 12 px corners and a line on every side. The first block is 24 px under the top bar, and the rows are 16 px under the Worked panel, or under the Time off and holidays card in the week and month, as a waiting change is under the rows. The week and month leave 24 px under their last line. Below 800 px there are no corners: the day's rows run the full width of the window, with a line above each and under the last; the week's and month's rows run the full width up to 576 px, with a line above each and none under the last. At every width the top bar, with Back, stays in view while the rows scroll. Drawn by `packages/workforce/src/hours-ui/hours-day-dialog.ts` and `hours-view.ts`; the Dashboard keeps its own look. Owner decisions: the day, frame `h3`, 11 Dec 2026, "Approve; yes to 9 (Recommended)" (`20261211-1817-b-a1979-drawings.md`), built in #5827; the week and month, 12 Dec 2026, "(a) Rounded box (Recommended)", built in #5897. Back staying in view on the week and month: the watcher, 12 Dec 2026 (#5897).
- **Dialogs** come in three widths: compact (28rem) for a confirmation or a short editor of a few
  fields (owner, 14 Dec 2026), standard (42rem)
  for an ordinary editor, and wide (64rem). Fields inside stop at 36rem, except Rule profile in a contract's window and Name in a rule profile's window, which fill their card. On a phone the side margins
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
  half. A row that cannot be pressed but still tells the person something they need, such as when a department opens, does not fade: its words turn to the muted text colour at full strength, at least 4.5:1 against the row, and its arrow goes (the guest's collection rows; lane P, 29 Dec 2026; not an owner decision; A2523, #7738). After a failed press (Inputs / Fields, Required) the main button keeps its colour and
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
  the refusal line above the foot buttons. When a line already on the screen says what is happening,
  as beside Translate all while its names are being sent or translated, a press does nothing more:
  that line is the reason, and the button is Unavailable, not Disabled, so the keyboard keeps its
  place. The main-action rule picks the variant: while a table's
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
  that is turned off, such as backups, keeps its own words. A receipt printer is
  either working or deleted, never "switched off" or "disabled"; the till keeps "switched off"
  («desactivada») until its own change (one-of-each spec, Round 11). No owner decision is recorded
  for the rest.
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
  carries a language or Waitron Cloud's "Authenticator code or recovery code" («Código del
  autenticador o de recuperación»), keeps it small at the top from the start, at every width, where it wraps and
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
  what" (A1888); the box's own pages as short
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
  Reset this box, on the Dashboard's Servers and on the page of a box that did not start, keeps its button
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
  (Recommended)" (the A1612 drawings of 13 Dec, which no longer exist); no next-step sentences,
  owner, 5 Dec 2026.
- **Hints:** a short explanation is the hint inside the empty field, muted and upright, never a line
  under it (owner, 30 Sep 2026) and never behind a "?" (Patterns, "Help bubble"). A control with no
  text box, such as the pick-one bar, has its hint as a muted line under it; a file box has it
  inside the box. A number field whose hint would be cut short has it wrapped under the field
  (A1856; no owner decision recorded).
- **A locked field** always has a visible line under it saying why it cannot be changed (owner, 16
  Nov 2026). A value shown as plain text needs none; Venue settings' read-only Province has a Help
  badge beside its label that says so (owner, 30 Nov 2026, A1666). In Change tax details,
  Valid until has no such line, nor has Tax ID in Preparation when the installed certificate could
  not be loaded (owner, 29 Dec 2026 22:34; A2598, A2370).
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
  The AEAT certificate's secret is its "Certificate password", never "passphrase", on the Dashboard
  and in setup (lane P, 28 Dec 2026; not an owner decision).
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
  Approvals carries a number in an amber `wt-count-badge`: the sum of its page's headings for this
  person, finished days included. It stands at the right of Approvals, also during a menu search,
  and before Team's arrow while Team is closed. In the folded menu it stands at the top right of
  Team's icon, and moves beside Approvals while the panel that icon opens is showing. It is never
  shown twice at once. It is 18 px tall in the menu and 14 px on the icon. There is no number at 0,
  before the first answer, after a failed read or while the browser is offline. Above 99 it shows
  "99+", and the button's name says the whole number: "Approvals, 103 to approve", or "Team, 103 to
  approve" where Team carries it. On a phone it shows only inside the menu, never on the menu
  button.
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
- A sent dish's sheet that takes the place of an open one when the orders are read again does not move.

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
  till's two, #7223. The next backup on the Backups pages is written the same way (A2330).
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
- **The box's Technical details page** (The box's plain pages) shows its Last failure with the full date and year, `18 Dec 2026 03:40` / `18 dic 2026 03:40`, as the clock-check pages do (the watcher, 18 Dec 2026 03:36, #6427). When the error is from an earlier start, the time in the heading "Why the last start failed (27 Dec 2026 19:56)" is written the same way (lane P's read, 27 Dec 2026, #7568). The log's lines follow Day and time, with seconds, and today's show the time alone. The file from Download details is always in English. It writes the full date after "Last error:" and always in that heading, and its log lines keep the log's own times, under "Log tail (times in UTC)". On the page and in the file, a name in a field of its own is partly hidden ("M***a"), and so is most text shaped like an email address. (Email addresses hidden: the watcher, 28 Dec 2026 16:29. English only: lane O. The UTC heading: lane P's read, 28 Dec 2026. None of these is an owner decision; A2594, #7889.)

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
  discount wording. In a field whose number stands at the right, such as the till's discount, the
  sign stays after the number in Basque too.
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
  (Recommended)" (`20261224-1126-a-a2364-units.md`); the staff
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
  - Department transfers, and the changes not sent when an order was transferred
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
    order**, and a set menu's dishes there, say `× 1` too ([guest-ordering.md](docs/design/guest-ordering.md), "Changing a dish"). The amount after the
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
  (`20261224-2103-a-a2364-3-paper.md`); the paper as built, with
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
  including extras and options" (`20261213-1203-e-a1913-folded-frames.md`).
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
  A page line that repeats an alert's count groups it the same way.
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
  as the venue saved it, with no word for table added in any language: the Bookings row ("4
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
  `papel de ticket` where only that is known) and, when it cannot print now, `busy` / `ocupada`,
  joined by a spaced middle dot: `80 mm · busy` (`printerDetail`,
  `packages/ui/src/printer-detail.ts`). Only the till still shows `switched off` / `desactivada`,
  until its own change. A device's lists leave out printers
  that are not on its profile. The machine is "box" in English and "servidor" in Spanish, never
  "equipo"; the Dashboard page keeps its name, Servers, and a sentence calls it "the Servers page"
  or gives its menu path, System → Servers. The spare is "spare box" in English and "servidor de
  reserva" in Spanish, Catalan, Valencian and Galician. The place for the live
  backup is "your backup location", never "bucket" except in the field's own name, "Bucket name". The
  copy that is always up to date is "Live backup" («Copia en directo») in every place, on the box, in
  setup, on paper and in Waitron Cloud; "Còpia en directe" in Catalan and Valencian, "Copia en
  directo" in Galician and "Zuzeneko kopia" in Basque. The copy on a spare box is never called that:
  it is "the copy on the spare box" (owner, 28 Dec 2026 18:06, "y", to the Cloud portal design; the
  four other languages, lane H, and the spare's name, lane P, not owner decisions; A2596). The
  device app is "Waitron" wherever it names itself: its installed name, its browser tab and the
  sentence on its offline page (`apps/till/src/manifest.ts`, `apps/till/index.html`); setup and
  the guides keep "Point of Sale" for the link to it. The place is the "venue" («local»), never the
  "restaurant", on the till, the Dashboard, setup, the box's pages and in emails; "business"
  («negocio») is who keeps a booking's payment. A guest's page says "we" instead: "We will
  return your money." («Te devolveremos el dinero.»).
- **Owner decision:** the printer line, and printers off the profile left out, 8 Dec 2026; the words box and servidor, and Servers, 22 Nov 2026 (root `CLAUDE.md` §3); how a sentence names that page, none recorded; "your backup location", 2 Dec 2026 (A1796); "servidor de reserva" is not an owner decision (the watcher, 24 Dec 2026; A2380); the app's name Waitron, 12 Dec 2026 (A2024, root `CLAUDE.md` §3, #5979); the name as saved, none recorded ([receipts](docs/developers/design-decisions.md#device-box-and-printer-names)).

### Business and venue names in Waitron Cloud

- **Rule:** Waitron Cloud's pages never say "organisation" and never show a shared name for a person's businesses. A business is the legal owner with the tax ID («NIF») and is shown by its legal name; a venue is one restaurant. The Business page shows a business's legal name, tax ID and venues. A transfer, its emails and Activity history name one business. There, and on the Business page, a business with no legal name is "Unnamed business" («Negocio sin nombre»). A business is chosen from a list only when there are several. The list is labelled "Business" («Negocio») when recovering a backup, and in Activity history as that page says. Connecting a venue and reconnecting a restored box show one line, "Business" («Negocio»), with the legal name. Choices that would read the same are numbered: "Sol SL · 1", or "Sol SL (ES) · 1" when connecting.
- **Owner decision:** 29 and 31 Dec 2026 ([receipts](docs/developers/design-decisions.md#business-and-venue-names-in-waitron-cloud)).

### Invoice and document numbers

- **Rule:** series code, slash, number: `S/101`. Produced by `formatInvoiceNumber` in
  `packages/core/src/record-sale.ts`. A file name uses a hyphen: `S-101.pdf`.
- **No series on its own:** a screen, message, printout or setup command shows the whole number
  (`S/118`) and never the series as a fact of its own: no series row, list, label or code, and no
  sentence that explains a wait or a refusal by the series. The recovery pack custodian's rows and
  printouts show each reservation's name (`S000001`) and what it is for, without the series codes.
  Logs, signed data and raw evidence keep the codes, including the raw block at the end of a
  custodian printout. First setup shows none either (A2158). The letters a venue's own numbers
  start with are not a series: first setup, its Review and Go live show them as "Invoice numbers
  start with" («Tus facturas empiezan por»), only for a venue that shares its tax ID, and never with
  an example of a whole number.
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

"Couldn't load", "List rows", "Refusal line" and "Button row and pinned footer" hold what is true of more than one
group of screens; what they say about one screen stands in its file, under the same name. These stand whole in the file
of their screens:

- [till-floor.md](docs/design/till-floor.md): "The till's bar and its More sheet"; "Lateness on the till's floor (till)"; "Moving an order to another department (till)"; "The floor map's Key (till)"; "The unsent pencil on the floor map (till)"; "Answering "Check the table" (till)"; "Answering a guest's call (till)".
- [till-order.md](docs/design/till-order.md): "Lateness on the order screen (till)"; "A dish's facts (till)".
- [till-pay.md](docs/design/till-pay.md): "A bill's payments (till)".
- [till-staff.md](docs/design/till-staff.md): "PIN and approval steps (till)".
- [kitchen.md](docs/design/kitchen.md): "The kitchen device header (Station, Pass and Pass display)"; "The kitchen column heading (Station, Pass and Pass display)"; "The kitchen card (Station, Pass and Pass display)"; "The kitchen ticket (paper)".
- [dashboard-money.md](docs/design/dashboard-money.md): "A booking's payments (Dashboard)"; "A closed bill's money (Dashboard)"; "Fiscal filing (Dashboard)"; "The AEAT certificate (Dashboard)"; "Fiscal filing in Demo and Preparation (Dashboard)".
- [dashboard-menus.md](docs/design/dashboard-menus.md): "A booking's window (Dashboard)".
- [dashboard.md](docs/design/dashboard.md): "Signing in for one action, in place (Dashboard)"; "The contract after Add user (Dashboard)"; "The Rota (Dashboard)"; "Custom rules (Contracts)"; "Pay (Contracts)"; "Before Waitron (Contracts)"; "Days off and days in a row"; "One stretch, night hours and contract dates"; "Notice of the rota".
- [guest-ordering.md](docs/design/guest-ordering.md): "Emails".
- [box-plain-pages.md](docs/design/box-plain-pages.md): "The box's plain pages".
- [setup.md](docs/design/setup.md): "Open on your phone (the box's own screen)"; "A restaurant that cannot be opened (setup)"; "Main box or spare (setup)"; "Safe mode"; "Join or recover (setup)"; "Setup's restore pages: Review and the confirmations"; "The restore check page (setup)"; "The finish page after a restore (setup)"; "A box that does not join (setup)"; "Going live on the same box".
- [cloud.md](docs/design/cloud.md): "Waitron Cloud's card for guests"; "Recover a Cloud backup (Waitron Cloud)".

Each kind of thing that repeats across screens has one shared piece that draws it; a screen never
draws its own copy, and a look problem is fixed in that piece. Below, "the
one-of-each spec" is `docs/superpowers/specs/2026-12-02-one-of-each-ui-design.md` and "the till
spec" is `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md`; a spec named by its
file alone is in `docs/superpowers/specs/`.

### Period stepper (‹ title › Today)

- **Use:** `periodStepper` (`packages/ui/src/period-stepper.ts`): secondary ‹, the title, ›, then Today; the title keeps the width of the longest one so ‹ and › never move, and is written as Formats' Month title or Week and date range, or as the year alone. For every week, month or year step; a single day stays one date box.
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 11; 7 Dec 2026, desk ([receipts](docs/developers/design-decisions.md#period-stepper--title--today)).

### Page banner and notices

- **Use:** `wt-banner` (`packages/ui-core/src/components/wt-banner.ts`): one message across the page, at most one action (two only on the suggestion strip, below). The action may be a link to another page (`action-href`), drawn as the same button. A button action can be switched off (`action-disabled`): it stays in place, faded as Disabled. While it works (`action-loading`), it shows the spinner and keeps focus, as Loading. `wt-banner tone="neutral"` is the grey status strip, used only for a kitchen device's profile change (The kitchen device header). `tone="warning"` is the amber warning strip: edge to edge on the till's orders, and with medium corners and normal-weight words inside a Dashboard page or form (Sales & takings, Cloud services, the period editor, Products, Edit product, Bookings, Users and its Edit window), and beside the recovery pack on the Dashboard, in setup and on Go live. It is also the strip across the whole Dashboard in safe mode, with bold words and one action, and no action while Waitron restarts (Safe mode; lane P's reads, not an owner decision). `wt-notice`: a short message beside its subject that fades after a few seconds, or stays with `duration="0"`. `wt-toast`: a dismissible message for success or information, and the Undo bar, with a thin border all round and no coloured stripe; never an error, which is the red line or the floating red box (Refusal line). On a table's order and a Counter order it sits in the order's column, above any refusal; at every width the page's colour shows behind it, and the foot's white starts at its own top line (lane P's reads of #6138 and #6155, not an owner decision). On a table's order, dishes ready to collect show only as the shared warning strip at the top of that order ("Collect from Bar" when the station is known, or "1 ready" / «1 listo» without it), which stays while they wait and shows only on its own order while it is open; a dish marked ready never brings up a timed notice or anything else that pops up, on that order or while staff are elsewhere (owner, 19 Dec 2026 19:19, removing the timed Ready notice and strip). When staff open an order whose bill has been requested, "Bill requested" («Cuenta pedida») shows as a timed `wt-toast` in the order's foot, in the Undo bar's place; a request that arrives while the order is already open shows no notice. It sits above any Undo bar and any red line, 12 px in from the column's sides, level with the buttons' edges, 12 px above an Undo bar or else 10 px above the foot's line. No dish row or course action sits under it, so its ✕ is never over Fire or Serve all. While it shows over an order whose dishes are all sent, the order opens with the cut course's heading whole, even if that leaves at most one row to scroll to. It fades after 4 seconds, and it does not show while the on-screen keyboard is up or while dishes are being selected. For 400 ms after the foot's buttons change, a tap on them does nothing; a change of amount alone does not start this. A menu tile's hover border shows only on a device with a mouse. (Ready: owner, 19 Dec 2026 19:19. The rest: the watcher, 17 Dec 2026 23:07, 23:27 and 23:32, and 18 Dec 00:09, A1984 §8.3, #6406; not an owner decision.) A successful Send on the till shows no notice (owner, 11 Dec 2026). When a refund ends a cancelled bill, its result ("Refunded €8.00 in cash.") shows in the order's message box for any refund method and stays until staff close it with ✕; so does a refund's result in the message at the top of the Counter or Tables (the Refunds entry, [till-refunds.md](docs/design/till-refunds.md)). Other results fade on their own. The till whose refund ended the bill does not also say the bill is no longer at the table; other tills still do (the watcher, 17 Dec 2026 05:02 and 06:14, A1986, #6294). Leaving a new Counter order with no name, by Back or the counter button, parks it at the device's counter, and back on the Counter's list the shared `wt-toast` says "Parked as No. 31 at Downstairs bar" («Aparcado como N.º 31 en Bar de abajo»), with its ✕ and no tick, at least 8 px above the list's New order row, never over it (A2110 spec §6, frame 1b; the shared toast in place of the frame's dark bar and tick, the owner landing #6464 with that line, 20 Dec 2026). Till: `till-notice-strip` (`apps/till/src/widgets/notice-strip.ts`), the box's staff notices as one line above the screen with "+N". It runs from one side of the window to the other. On Tables, a table's order, Bills and the Counter's list and ticket (where no logo stands above it) it is at the window's top, or below any other notice there. A page's title line follows it directly; on All zones, and in a room on a phone held sideways, the page's padding is left below it instead when no other notice stands above (owner, 28 Dec 2026, start page drawing 06, "Yes, as drawn"; the place on All zones and sideways, lane P's read and the watcher, 29 Dec 2026, A2555-STRIP, #7735, not an owner decision). A guest's waiting order has its own amber line in the same strip, with its own "+N", under a red box notice and above an amber or blue one ([till-counter.md](docs/design/till-counter.md), "A guest's order that waits for a waiter"). On a preparation box whose restaurant has gone live on another box, it says "This venue now sells on another box" («Este local ya vende en otro servidor») in amber, with no second half, for as long as that is so. It comes after any clock or disk notice, so it may sit behind "+N"; the PIN screen shows it too, as the last line.
- **Cloud services, before the switch to live sales:** on the main box only, one `wt-banner tone="warning"` for each menu whose printed address will open no menu after the switch, in normal-weight words, 16 px under the card's content and 8 px apart, 16 px above Connect to Cloud (or Sign in to Waitron Cloud), and above Check connection and Connect this venue. A refusal at Connect this venue sits under it; one at Connect to Cloud stays above the card's state line. It reads "[menu]: links and printed QR codes for addresses ending in /[address] will stop working when you connect." («[menu]: los enlaces y los códigos QR impresos de las direcciones que terminan en /[address] dejarán de funcionar al conectar.») and stops nobody (owner, 23 Dec 2026: the warning, 11:49, "Land it, add a warning"; its look at Connect this venue, 18:17, "Land it when green (Recommended)"; the main box only, lane A's, not an owner decision; A2314, #6991).
- **Suggestions waiting:** `wt-banner tone="suggestion"` is the purple strip that counts them. It is the only banner with two actions: Accept all, outlined, then Review, filled, at the right. On a phone its words wrap beside the two buttons; the buttons take a line of their own, at its two edges, only when even the longest word does not fit. It shows on Translations while suggestions wait. Its words have no full stop. Review is outlined and greyed until it can act.
- **Products, changes not yet published:** one `wt-banner tone="warning"` straight under the title row, 16 px from it and from what follows, in List and Tree, while any active menu has changes that are not published. One menu: "[menu] has changes that have not yet been published." («[menu] tiene cambios que aún no se han publicado.») with **Review and publish**, which opens its Preview. Two: "[menu] and [menu] have changes that have not yet been published.", with **Go to Menus**. Three or more: "4 menus have changes that have not yet been published." («4 cartas tienen cambios que aún no se han publicado.»), with Go to Menus. The button is outlined, because Add product is the page's one filled button. After Publish later, the strip stays until that date. Set menus, inactive menus and menus never published do not count. It never says "price" or "on the till", and no dish is marked. No strip while the menus or their states are loading or cannot be read, or while the list has not loaded. (Owner, 30 Dec 2026 10:32, dictated, for the words: "[Four] menus have changes that have not yet been published."; the rest as drawn; A2624.)
- **Cloud services, a restored box:** on the main box only, Connect to Cloud (outlined; Sign in to Waitron Cloud where the ordinary card says that), then a filled button, placed as Where buttons stand says. The filled button is Request reconnection, then Check reconnection once pressed. When the saved request cannot be read, it is Get a fresh reconnection request, under the red line, with no introduction. Connect to Cloud stays in all of these until the reconnection is approved; then Check reconnection stands alone. The red line about the saved request goes once a connection has started (lane P's and the watcher's, not an owner decision; D793, #7513).
- **Station's Changes to orders:** one row per change on the card surface, a 1 px border all round in the border colour with medium corners and no coloured edge, its kind in bold with its icon, then the dish, order and table, then the dish's note and the guest's red allergy lines, and its own Got it («Entendido») button at the row's end (below on a phone). "Allergy changed" carries the warning triangle in the label's colour, growing with the board's text size. Drawn in `apps/till/src/widgets/station-queue.ts`, not `wt-toast` (reason in shared-pieces.md). No frame; the watcher, 14 Dec 2026, after lane P's read of A1998, built in #6609; not an owner decision.
- **The kitchen boards' Undo bar (Station and Pass):** after a whole-card move on Station (Start, Start all, Ready, All ready or Back to Preparing) or Ready or Fire on the Pass, the shared `undoBar` (`wt-toast variant="bar"`; its place and colours in `apps/till/src/screens/kitchen-undo.ts`) shows for five seconds. A newer whole-card move replaces it. It names the table by its short name, once however many of its bills moved and without their names, and joins the tables of different bills with "·"; a counter order by its name; and any other order by its number, "#3". A named counter order being taken to a table shows the table, then its name. The course follows; when there are two or more, the Pass joins them with "+" and Station leaves them out. It is centred 26 px above the bottom edge, or higher so that it clears the till's bottom bar where one shows, always above any refusal box, and under the line about a department transfer, which sits 8 px above it; while that line shows, the last card can be scrolled clear of it too, and at least 60 px tall. It is dark on a light board and light on a dark board, with no border and the shared 8 px corners; on a phone it keeps 12 px clear at each side. Its words are 19 px semibold, "D3 · Sharing plates moved to Preparing" («D3 · Para compartir ha pasado a Preparando») or, after Fire, "D3 · Sharing plates fired" («D3 · Para compartir en marcha»), with Undo («Deshacer») at the right in 19 px extra bold, sky blue on the dark bar and teal `#007392` on the light one; both follow the board's Text size. The board does not scroll or jump, and while the bar shows, the last card can be scrolled clear of it. The till's other Undo bars stay dark in both themes.
- **Owner decision:** that a restaurant now sells on another box, on the till, frame `3-till-after-switch`, 23 Dec 2026 12:05 (`20261223-0930-b-a2305-1-practice-to-live.md`), A2305; the same line on the PIN screen, frame `3b`, 24 Dec 2026 10:47 (`20261223-2328-b-7008-old-box-notice.md`), #7008; its place among other notices, lane P's reads, not an owner decision; notice strip, 12 Oct 2026, `2026-10-19-a798-degraded-trading-design.md` §6; Undo bar, 2 Dec 2026, one-of-each spec, Round 11; on Station and the Pass, spec `2026-12-11-a2008-kitchen-boards-design.md` §3.6, frame `k4`, 11 Dec 2026, built in #6640 (Station), #6657 (Ready on the Pass) and #6684 (Fire on the Pass); undoing Fire prints "FIRE CANCELLED · HOLD" at each printer that got the ticket, the owner, "Print the slip (Recommended)", as the watcher recorded on 20 Dec 2026 at 21:15; one slip per dish, and refusing Undo when one of those printers is switched off, the watcher, 21 Dec 2026 16:03, not an owner decision; the word "fired", the plan the watcher cleared on 20 Dec 2026 at 20:23, not an owner decision; the box reversing the Pass's moves, the owner, 19 Dec 2026, "Undo on the box", as the watcher recorded at 19:13; how the bar names the order, lane P's read of #6657, not an owner decision; its place above the till's bottom bar and the refusal box, the watcher, 21 Dec 2026 01:43 and 02:19, not an owner decision; `wt-banner` itself: none recorded ([receipts](docs/developers/design-decisions.md#page-banner-and-notices)).

### "Can't reach the box"

- **Use:** the one failed-load panel (see Couldn't load) with the no-WiFi icon and "Can't reach the box." in bold: `wt-banner variant="panel"`, drawn by `packages/ui-core/src/danger-panel.ts`.
- **Owner decision:** 27 Nov 2026, the till spec §7.17 and §9.11 (frame `cf` 4); 7 Dec 2026, desk ([receipts](docs/developers/design-decisions.md#cant-reach-the-box)). The frame's WiFi sentence goes, by the 5 Dec refusal rule.

### Refusal line

- **Which look:** the place decides, not the message. Where there is a row of buttons (every form, window, sheet, sign-in step, setup or box page, and the till's order screens, a table's and the Counter's), a refusal is **the red line** above them. Where there is none (a list's row action, an item that no longer exists, the floor map, the kitchen boards, the Counter's list, a save refused after its window closed), it is **the floating red box**. A window's or till sheet's step whose choices are themselves its buttons or rows (the Refund window's "What is the refund for?"; a till sheet's reasons, stations or tables; the sent dish's "Has the kitchen started it?"; the choice sheets Changed dish and Check discounts, where a refused discount's line sits under that discount's own choices) draws the red line 16px under the last choice. On the Refund window's choices, why a turned-off choice must wait is that same line, never inside the choice: a refused press first, then each different reason once, each its own line and sign, 12px apart (lane P's read of A2118, #6488; not an owner decision). When the line would be below the visible rows, on opening or later, the sheet scrolls its rows just far enough to show it with the sheet's usual space beneath; the buttons do not move (watcher, 17 Dec 2026 10:12, A2037-3 PR 3, #6322). On a table's order, a menu section that disappears while the menu is open is the red line in the order's foot, above Pay and Send ("This menu section is no longer available."); the menu shown on its own, with no foot, shows it as the floating box. Finish table's "A bill for this table is still unpaid." is the red line at the top of the order's foot, under the foot's divider and above "Still to pay", with its own Take payment and Print the bill 8px under it at their ordinary size. Reopen bill's window draws its line under the window's text, its own Mark sent dishes served and Stop these dishes and reopen 8px under it at their ordinary size, then the Stop explanation and the dishes not yet served. Move to, Close for today, Take over, Department transfers, Split and Print the bill draw the red line above their buttons, under the divider (watcher, 17 Dec 2026 15:36 and 15:41, A2037-3 PR 4, #6352, inside the owner's one-look rule of 13 Dec 2026; not an owner decision). The receipt step after Paid draws the line 16px under its print panel, level with the panel's left edge (lane P's reading, A2037-3 read 1, built at the watcher's 05:17 instruction, 17 Dec 2026). After payment, the red line sits directly above the action that retries what failed. On a receipt opened from Bills it sits in the foot under the divider, above the receipt actions and level with them. On Customer document and Bills it sits above Print payment slip. On Pay's Payment taken panel it sits under "Payment taken." and above Print payment slip. On the Counter's paid card it sits under the card's divider, above Handed over. On the refund acknowledgment, on both routes (after a refund and from Bills), the line sits 16px under the acknowledgment and above Print. A refused invoice-printer save sits above Retry. A refused invoice delivery sits inside the "Full invoice not delivered" panel, above its buttons. On the device sheet, "The camera is not available." sits above Done, and the scanner is hidden (lane P's reading, A2037-3 PR 7, built in #6409, inside the owner's one-look rule of 13 Dec 2026; not an owner decision). On Pay's card-waiting screen, which has no foot, "Could not stop the reader." is the red line 16px under the waiting time, with Cancel payment 12px under it so the stop can be tried again; the line and Cancel payment start at one left edge, centred as a pair. While no stop has been refused, Cancel payment is centred 24px under the waiting time. When the reader is not set up on this device or not held by it, the screen shows its refusal with no Cancel payment, because Cancel cannot work while that charge runs; the screen ends when the charge answers (the watcher, 17 Dec 2026 20:54 and 21:20, A2037-3 PR 6, #6394; not an owner decision). On the Counter's card-waiting state, which shows "Tap or insert card…" and no waiting time, "Could not stop the reader." is the red line 16px under that prompt, with Cancel payment 12px under it; each is centred on its own in the order column (the watcher, 18 Dec 2026 00:36; lane P's reading, A2037-3 PR 7, built in #6409, inside the owner's one-look rule of 13 Dec 2026; not an owner decision). Where the reader's amount warning ("The reader was asked for €30.00 and took €25.00.") shows with another refusal, on Paid, the receipt step after Paid or the Customer document window, the other refusal's line comes first and the warning's second, 12px apart (lane P's reading, A2037-3 PR 6 read 2, #6394). On setup's page for a restaurant that cannot be opened, the red line sits above the two choice rows, 12px from them. On Main box or spare, which has Back under its rows, the line sits 16px under the rows and 12px above Back. On setup's First setup and First setup was interrupted, the red line sits 16px under the content and 12px above Reconnect, the press that retries what failed (A2037-5 plan, cleared by the watcher 18 Dec 2026 02:11; built in #6423; not an owner decision). On setup's Done page, a refused master key (including one from the automatic time check) or a refused clock change is the red line 16px under the two times, or under the introduction while there are no times yet, and 12px above Confirm the time and This device, which both stay; the automatic retry and same-device notes stay plain notes (watcher, 18 Dec 2026 02:11; hiding the empty times, watcher, 18 Dec 2026 03:26; built in #6423; not an owner decision). On setup's Review, an AEAT refusal that Waitron can explain is one whole sentence with the value typed, then a row for each value with its own Edit, drawn like Review's own rows and not in red, then AEAT's code and words in smaller text. A certificate AEAT does not accept keeps its own sentence. Any other refusal reads "AEAT refused the test." with any code and words AEAT gave below (the owner asked on 22 Dec 2026, "What id? What should they correct?"; the wording and an Edit for each value, the watcher, 10:23; the rows, the watcher, 11:47; their look, lane P's read; built in #6708; not owner decisions). On the box's Set up secure connection page, a failed Repair or Reconnect is the red line 16px under the status line, or under the certificate help when Reconnect sits below it, and 12px above the button that retries; it moves with Reconnect, is added only when the attempt fails, and goes at the next press or Stop (watcher, 18 Dec 2026 02:11 and 03:42; built in #6427; not an owner decision). Carry on sent over HTTP is refused as the red line 16px under the waiting page's text, with no sign-in form or button and only the card's own padding beneath it (watcher, 18 Dec 2026 02:11 and 03:36; built in #6427; not an owner decision). On print agent setup, a refused Join a new network or Cancel reset, while that button is still shown, is the red line directly above it, reading "Request unsuccessful, please try again." («No se pudo completar la solicitud. Inténtalo de nuevo.»). When the button has gone, including a Save on an agent that has already joined, the line says what failed and sits after the connection status or details; with no connection details it sits after the address introduction, above the fields, or after the fixed address. Where nothing follows it, only the card's padding sits below, and the Bluetooth notice stays last (A2126 plan, cleared by the watcher 20 Dec 2026 03:13; built in #6499; not an owner decision). Carry on's handover and newer-main-box messages, a wipe in progress and the unavailable clock page describe the box's state and are never the red line (watcher, 18 Dec 2026 02:11; not an owner decision). On Pay's **An amount**, an earlier card's late result is the red line above the question, because a line in the foot would move the keys while someone types. A field's own error stays under the field (Inputs, "Error"); a wrong PIN has its own look (PIN and approval steps); content that could not load is the failed-load panel (Couldn't load); the box's own state is the notice strip, the alerts or the stop screen, never the line or the box.
- **Words:** what happened, why, and what the person can do about it, or that the box tries again by itself, in the person's terms and concisely. It never guesses, names a button only when the screen shows it, and names the thing rather than saying "it"; the choices left stay on screen as controls. It never sends the person to somebody else ("Contact support", "Ask your administrator", "Ask whoever installed"): where a choice needs more rights, an administrator or the owner signs in there and then, and a safe Stop comes before anything destructive (owner, 25 Oct 2026). A field's own message is not a refusal line (Inputs / Fields, "Error"). Unknown cause: "Request unsuccessful, please try again." A notice on another page names what failed instead: "The invoices for {month} could not be prepared.", "The backup file couldn't be generated. Existing backups aren't affected." (A2323; not an owner decision). Two exceptions on the till. The owner's of 12 Dec 2026 (A1945, #5670): when **Check again** has not settled a card payment, the line ends "Check again, or ask a manager to finalise the payment in the dashboard.", or "Ask a manager to finalise the payment in the dashboard." where the device cannot check again. After a check on a whole bill or selected dishes the line says only what failed (A2092, #6263); the exception still covers a device that cannot check, and paying in equal shares or an amount until A2092's next part. The till never links to the dashboard for it. The till's full-disk refusals keep "Tell a manager" ("Not saved: the box is out of disk space. Tell a manager."), the owner's of 28 Oct and 6 Nov 2026 (A1127, A1384; `docs/developers/conventions-ui.md`, "Refusals say what failed"). When the amount to pay changes while Pay is open, the line adds "The bill changed while you were paying." after any refusal it shows. Pay's unsent-dishes refusal does not name the bill Pay is open on; when another bill's unsent dishes stop the payment, the sentence starts with that bill's name ("4 · Bill 2. This bill cannot be paid while it has unsent dishes.") (A1976 plan, `docs/superpowers/plans/2026-12-09-a1976-refusal-box.md`, built in #6346; not an owner decision). At a table, when a payment, discount, refund, dish change or send is refused over a card payment or refund in progress on a bill other than the one open, or because that bill is printed or closed, the sentence starts with that bill's label and a colon: "Bill 2: This order already has a card payment in progress."; when the till does not list that bill, the label is "Another bill" («Otra cuenta») (A1950, built in #6647; not an owner decision). After Other card machine, Pay's unsent-dishes refusal is followed by "Any charge made on the card terminal still stands." («Si ya se hizo un cobro en el datáfono, no se ha anulado.»), whether the box or the till itself refuses. Cash and a connected reader show the first sentence alone (the watcher, 22 Dec 2026 17:36, A2291, built in #6882; not an owner decision). A missing permission names who lacks it: the person signed in reads "You don't have permission to do that." («No tienes permiso para hacer eso.»); a manager whose approval PIN was refused reads "This person does not have permission to grant approval." («Esta persona no tiene permiso para dar la aprobación.»), in the approval window and on the screen behind it once the window closes, except where the box checks the operator's own right (Remove discount, adjustments). A Dashboard request refused because nobody is logged in, the Veri\*Factu filing pages included, reads "You are not logged in." («No has iniciado sesión.») (owner, 9 Dec 2026 21:50, refusal-look NOTES 640–646; the narrowing, watcher, 17 Dec 2026 17:13; "don't" and the filing pages, watcher, 17 Dec 2026 17:28; built in #6358). This covers refusals only: a Dashboard alert that refuses nothing keeps its instruction ("Check its date and time").
- **The red line:** the warning sign (`dangerIcon`'s triangle, `packages/ui-core/src/danger-icon.ts`, 20px), an 8px gap, then the sentence in bold (`--wt-font-weight-bold`) 16px, line height 1.35 rounded up to a whole pixel, in `--wt-color-danger` in both themes, wrapping evenly, starting level with the buttons' left edge, on PIN screens too; 16px below the last field or content and 12px above the buttons; the same on the till, the Dashboard, setup and the box's pages. Where the buttons have a divider above them, the line sits under the divider. A note in the same foot ("A corrected receipt prints.") sits above the line, never between it and the buttons. Each thing refused has its own line and sign, 12px apart. It is read out as an alert and stays until the person's next change or press. On an order screen a line saying what became of a payment stays through a change to a dish and goes at the next press; in a window the line goes when the window clears it, and one that states something still true stays while it is true. On the till, a window's own refusals (Customer document's drawer, printing and handing over) show on that window's red line, and a new floating box waits until the window closes. An order's own red line is drawn behind the window, which stays in front and keeps focus, and its actions work once the window closes (watcher, 17 Dec 2026 03:59 and 05:27, A2037-3, inside the owner's one-look rule of 13 Dec 2026). While a table's order loads on a phone, the line sits above the greyed Menu button. On the Dashboard's menu editor, a refused or out-of-date **Publish now** is the red line on its own row 16px under the heading line, starting at the page's left edge, above the tabs, while Publish later and Publish now stay at the end of the heading line; on a phone, where the buttons sit under the heading, the line sits between the status and the buttons, 16px under the status and 12px above the buttons. It stays while the preview refreshes (owner, 17 Dec 2026 10:26, "Keep it (Recommended)", A1912, built in #6310). On Products, a refused download of a takeaway VAT correction's report is the red line inside the notice that recorded the correction, 12px above its Download the report button; the notice then stays until ✕ (watcher, 17 Dec 2026 11:20, A1912, #6334; not an owner decision). On Backups, a refused Back up now or Download is the red line directly above those two buttons, or in their place when neither shows, one line each when both are refused; above the filled button too where it stands with them; on the Scheduled backup page, a refused Turn off scheduled backups or administrator sign-in is the red line directly above that button, inside the page's stack of buttons, and the permission refusal shows once, above Sign in as an administrator; a failed reload after Save is the red line at the foot of the form, above Save changes or Turn on backups, and it ends with the reason where there are words for it; Save changes is quiet again after any save that did not load, until something is changed, but on a box with backups off, Turn on backups stays ready (A1912 plan, `docs/superpowers/plans/2026-12-16-d-a1912-dashboard-refusals.md`, cleared by the watcher 16 Dec 2026; the one permission line, the watcher, 17 Dec 2026 17:28; built in #6356; not an owner decision). On Sales & takings, Bills from before a switch or restore and Fiscal filing, a refused Download, Refresh or Export is the red line 16px under the page's description and 12px above that row of buttons, which moves down by the line's height. On Invoices, a refused month download is the red line on its own row 16px under the guide link, starting at the page's left edge and 12px above the date controls, while Download [month] stays in the heading. In View details, a failed invoice delivery is the red line under the foot's divider, above Close, Print…, Send the email again, Send to another address and Download PDF, which do not move. In Find a customer, a refused Download ZIP is the red line directly under the selection bar, with the ticks kept. When this account is no longer an administrator it ends "Signing in as an administrator signs you out here first.", with Sign in as an administrator 12px under it. In Recover from an invoice identity conflict, a missing confirmation is the field error "Both confirmations are required." under the two switches, and each unchecked switch announces it (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision). In the Calendar's opening-hours and staffing editors, a refused Save is the red line under the editor's top bar, 16px under it and starting at the editor's left edge; on a phone, where the buttons move to the foot, it is the red line under the foot's divider, 12px above them. In opening hours, a failed read of the special day being edited is the failed-load panel (Couldn't load); edits a refresh dropped ("Winter was removed; its changes were dropped.") are plain status text in the header, not red. A refused Copy, or a refused fill in the rota's slot picker or open-slots menu, is the red line inside the picker, 16px under its last choice and 12px above its buttons. A season or special day that no longer exists, or a special day the person may not open, is the floating red box just below the Calendar's date controls and its "Today is …" line, which stay visible; it may cover the "Now" line under them and the top of the season buttons' outline. It reads "This season is no longer available.", "This special day is no longer available." or "You don't have permission to do that." («Esta temporada ya no está disponible.», «Este día especial ya no está disponible.», «No tienes permiso para hacer eso.»), each on one line at 390 px (special days, A2127, built in #6503). On the Rota, a late fill or a refused Change this week is the same floating red box as a shift link's, just below the week's day headings; a newer one replaces the older, and the next action on the rota clears it, while a click on empty space leaves it (A1912 plan, `docs/superpowers/plans/2026-12-16-d-a1912-dashboard-refusals.md`, cleared by the watcher 16 Dec 2026; failed reads and dropped edits, the watcher, 17 Dec 2026 20:34; built in #6391; not an owner decision). On Profile, a refused Add passkey, Set up or Download is the red line at the top of its row, under the row's divider and starting at the row's left edge, above the row's label and button; the button keeps its place at the right edge and the row moves down by the line's height (watcher, 18 Dec 2026 01:22 and 01:28: "A refusal must never move the control the person is about to press again"; built in #6419; not an owner decision). On Users, a download refused because this account no longer has administrator permission is the red line 16px under the filters, ending with what the sign-in does ("Signing in as an administrator signs you out here first."), with Sign in as an administrator 12px under it and the table 12px under that (A1912 plan, cleared by the watcher 16 Dec 2026 and split 17 Dec 2026 23:46; built in #6419; not an owner decision). On Box status, a refused Free is the red line under the heading, above the Updated line and the page's panel. A refused clock confirmation or Retry now is the red line inside its row, under the row's text, with the row's buttons kept at its right; on a phone, where the button falls under the text, the line sits directly above it. A refused restart is the window's red line above Stop and Restart. On Diagnostics, a refused change of logging detail is the red line 16px under the heading and 12px above Turn on detailed logging, and the button row moves down by its height. A refused review of descriptions sits under its heading, above Refresh descriptions. On Email, a refused Resume sending is the red line 16px under the pause's text and 12px above Resume sending. On Cloud services, a refused check is the red line 16px under the card's content, above Check connection, with no focus ring. When an unpublished menu stops Connect, the line reads "[menu] is unpublished." («[menu] está sin publicar.»), and its own button, **Review and publish** (or **Sign in for this action** without Manage menus), sits 8px under it, 12px above Check connection or 16px above the card's state line (owner, 23 Dec 2026 11:49, "Land it, add a warning", shown the line with Review and publish; the sign-in button and the spacing, lane P's reads, not an owner decision; A2271, built in #6896). On the connected page, a refused Refresh status is the red line under that button, in the first card; a refused switch is the red line under its own row, 16px below it and inside the card's edges, with its own button under it; a refused Stop Cloud access is the red line in its window, and so is a refused change to Dashboard outside the venue while its window is open; for somebody who is not an administrator the line stands under its row, ending "Signing in as an administrator signs you out here first.", with Sign in as an administrator under it (lane P's, not an owner decision; A2461, #7539). A refusal above a Dashboard page's own buttons moves them down; Profile's rule that a refused control keeps its place covers its rows only (watcher, 20 Dec 2026 01:30, A1912 Box and alerts, built in #6471; not an owner decision). On the Dashboard's sign-in, the reason it reopened (the session expired, or the account was suspended) is the red line above the step's Continue; editing a field or pressing a control clears it, and a passkey offered in the background does not replace it. In the master key box (Dashboard and setup), a failed Copy or Print is the red line above Download, Print and Copy; Download stays available. In the shared QR scanner (`wt-qr-scanner`: the master key's scanner, the till's Hardware and Pay), a code that is not the one asked for is the red line under the camera, wrapping evenly, while scanning carries on (A2125 plan, cleared by the watcher 20 Dec 2026 03:08; built in #6507; not an owner decision). In Add a printer, a refused found printer is the red line under the divider, above Close, starting with the printer's name ("HP LaserJet — That office printer wasn't found."). A printer setting that is no longer available is the red line above Close in the printer's details window. Turn off [card provider], refused because readers are still switched on, is the red line above Cancel and Turn off, naming the readers and ending with a full stop ("These card readers are still switched on: Front reader."); Open Card readers stays a separate link under the window's explanation, outside the line (watcher, 18 Dec 2026 05:11; not an owner decision). Pair a new SumUp reader keeps its width when pairing fails or expires, showing its title and the red line above Back and Try again; when a status check times out, the form stays and the line sits above Back and Pair (A1912 plan, cleared by the watcher 16 Dec 2026; built in #6438; not an owner decision). On Customer menu, a failed Copy is the red line under the button pressed, scrolled clear of the footer (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision). The QR label's refused copy and the NFC sticker's refused write or lock are the red line under the window's divider, above its buttons (QR, the watcher, 22 Dec 2026 06:26; NFC, lane P's read 1; #6783; not an owner decision). On My hours' day and Check your times, on the till and the Dashboard, the red line sits 12px above the buttons. It starts at their left edge, except in the Dashboard's day window, where the buttons are at the right and the line starts at the content's left edge. On the till's My hours week and month, it sits above Retry read or Retry response (lane P's reading, 22 Dec 2026, #6760; not an owner decision). A refusal's own button (Full invoice) sits 8px under its sentence at its ordinary size. Where the buttons are fixed to the foot of a window or screen, the content above gives up the line's height and the buttons do not move; on a full-page form the buttons move down by its height; no room is kept for it in advance. Drawn once, by `formMessage` and `wt-form-actions`' `error` (`packages/ui-core/src/components/wt-form-actions.ts`); the box's string-rendered pages draw it with `formLine` (`apps/server/src/guide-pages.ts`) from the same style text (`packages/ui-core/src/form-message-style.ts`).
- **The floating red box:** pale red, the warning sign, one factual sentence ("This [item] is no longer available.", or the specific reason) and a thin ✕. It always floats over the page, also over a button, and never has a row of its own (owner, 10 Dec 2026, "Always float it, as on Orders", and 22 Dec 2026, "Always float"): on the Dashboard just below a list's headings, where it may cover the first row, or at the top of an open editor's scrolling body. On a shared table with no rows or no search matches it starts at the empty table's top edge, as wide as the table, where it may cover the empty sentence and any button under it; a long message runs past the table's end, and nothing moves (the place, built in #6850; not an owner decision). While a shared table loads, the box starts at the loading frame's top edge, where it may cover the first grey shape. After 5 s "Still waiting for the box…" sits over the last grey shape while the red box shows, and over the first when it does not, so both can be read. Under a plain error, or under the table's own failed-load panel when no rows are kept, the box sits 8px below, so the error can be read and Try again pressed. The table and what follows it do not move (A2286, #6889; the places are lane D's and lane P's, not an owner decision). On the till it floats above its bar, or 8px above the floor's paging dots, where that is the only foot. Two refusals at once are two boxes, 8px apart, the app's above the floor's own; ✕ closes only its own box. Two boxes means two sources at once; a newer refusal on the same list replaces the older one, and closing it brings neither back (watcher, 17 Dec 2026 12:09, A1912, #6334; not an owner decision). On Approvals, a refusal is the floating red box just below the heading it belongs to, level with the top of the first card and as wide as the cards, where it may cover that card: a refused Approve of a swap or an absence, or a swap that is no longer available, under that list's heading, and under that list's own failed-load panel when it shows; a refused Approve or Edit of hours, or hours that changed meanwhile, under Hours; a refused approval of several days, or a finished day that cannot open, under Finished days. A refused saved link, or a refusal whose Hours or Finished days heading has gone, is just below the page's title, where it may cover the first heading. A Decline that fails shows the red line above its window's buttons, and the reason typed stays. When another manager has already decided the other way, the same floating box is amber (`tone="warning"`), under that kind's heading, or just below the page's title when that was the kind's last request, where it may cover the first heading. It stays until ✕ or the next decision. A box under Shift swaps or Absences stays at the top of the view while its list is on screen; when any other box appears, the page scrolls at once, only as far as needed to show it. The page's one panel stays above, under the page heading, with its Try again uncovered. On Menus, corrections left out of a live menu show in the same box in amber (`tone="warning"`), just below the list's headings. On My schedule, a refused Accept is the same box just below My shift swaps («Mis cambios de turno»), where it may cover the first swap. On Choose a device, a choice that could not be saved is the same box just below the page's heading, where it may cover the first group's label and first row (the watcher, 22 Dec 2026 01:31, after lane P's read 1; built in #6745; not an owner decision). The page scrolls back to its heading so the box is in view, also after a row far down the list (lane H's A2240, #6771; not an owner decision). On Users, a refused download other than a lost administrator permission, and on Access roles and Staff roles a refused or vanished role, is the floating red box just below the list's headings, where it may cover the first row. On Overview, a refused Dismiss or Undo of Still to do is the same box just below that card's heading, or under the page's date when the card has gone (lane P's read, not an owner decision; #7742). On Servers, a refused Check or Dismiss of a box asking to join is the floating red box just below the Boxes asking to join heading, as wide as the requests; it may cover the first request. On Check card payments, a refusal is the same box just below the heading of the list it came from, where it may cover the first card, or just below Refresh list when that list has gone. On Modules, Card readers and each tab of the Printers page, a refused row action, or a printer or card reader that no longer exists, is the same box just below the list's headings, where it may cover the first row; on a Card readers list that loaded with no rows it sits just below the search (A1912 plan, cleared by the watcher 16 Dec 2026, and 18 Dec 2026 04:51; built in #6438; not an owner decision). On Drawer close history, a refused reprint is the floating red box just below the Drawer filter, and below the "Pending counts show for any date." note when it shows, where it may cover the first drawer. On Cancellations and discounts, a refused reorder, or a reason that no longer exists, is the floating red box just below the headings of the list it came from (Cancel reasons or Discount reasons), where it may cover the first row; a saved link that names only an id shows its box below Cancel reasons' headings. On Image library, a refused delete is the floating red box just below the photo count, where it may cover the first photos (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision). On Print queue, a **View printout** link to a finished job carries its queue page; when the job is not on that page, or the page number cannot be read, the queue opens on that page with no preview and the floating red box reads "This printout is not on this page." («Esta impresión no está en esta página.»); a drawer job, or an A4 job that is not an invoice, reads "This job has no viewable printout." («Este trabajo no tiene una impresión que se pueda ver.») (A1844, plan cleared by the watcher 19 Dec 2026 23:57; built in #6483; not an owner decision). On Hours, a refused Approve or Edit is the red line above the buttons of the day's window. On Alerts, a refused Mark handled is the floating red box just below the Open table's headings, where it may cover the first row; the page's failed-load panel stays above the search. In the alerts bell it floats just below the bell's Alerts heading, where it may cover the first alert. When the bell's own read has failed, the box sits just under that panel, so Try again stays uncovered. When the refused alert was the last one, so the bell has no rows, it floats in the same place, where it may cover the empty sentence, which stays under it, or See all alerts when the bell's own read has failed. A box taller than the panel runs past the panel's end; in a window under 384 px (24rem) tall the panel scrolls instead, so ✕ can be reached. ✕ closes only the box and leaves the bell open (the place, watcher, 19 Dec 2026 23:16, A1912 Box and alerts, built in #6471; with no rows, floating since #6850; not owner decisions, except that it always floats). On My hours, a refusal while Fix my hours is open is that window's red line; a refused retry after Questions has closed, a link that names no real day ("This link does not name a valid work day." / «El enlace no indica una jornada válida.») and a question that no longer needs an answer ("This question no longer needs an answer." / «Esta pregunta ya no necesita respuesta.») are each the floating red box 8px under the week controls' row (12px clear of the drawn buttons), where it may cover the week's total, leaving the question card, Check your times and the week controls uncovered (A1912 plan, cleared by the watcher 16 Dec 2026 and split 17 Dec 2026 23:46; built in #6419; the two link refusals, A2221 plan, built in #6865; not an owner decision). On the kitchen boards and Pass, a refused reopening of the station sits above a refused ticket's box. A ticket's box starts with the ticket ("#1 T1: …"). A kitchen board or My schedule, scrolled to its end, lets its last card or control clear the boxes. On the till's To approve, a refused decision is the floating red box 8px above the bar, and the list, scrolled to its end, clears it as My schedule's does; while the box has not answered, it has no ✕ (the watcher, 22 Dec 2026 03:58, #6760; not an owner decision). On the till's Bills, a refusal on the list is the floating red box 8px above the bar and 12px in from each side. The list and its header do not move, and the box may cover the last row or Show more until ✕. A late card decline is a second box under it. Opening a bill clears both. Opening a receipt or a refund clears the refusal but not the decline, which is still on the list after Back; ✕, a newer decline or leaving the list also ends it. The reader's amount warning stays through all of these, until ✕, the next payment's result or sign-out (built in #6859; when each one clears, the 8px and the order of the boxes are not owner decisions). A screen with no bar under it puts the box 8px above the bottom edge of the screen. In the till's More sheet, the box sits 8px above the sheet's top edge, so Retry read and Log out stay visible. Losing clock access shows in the page's own stack, above New order on the Counter. (Lane E's build of A2037-3 PR 2, #6306, inside the owner's one-look rule of 13 Dec 2026; the bar's height, the watcher, 17 Dec 2026 06:56; not an owner decision.) While a table's order loads on a wide till, the box sits 8px above the bottom edge of the screen, across both columns (watcher, 17 Dec 2026 04:26, A2037-3). On the Dashboard, a save that fails after its window has closed ("The schedule change for Lunch was not confirmed.") is the same box at the top of the shell's pop-up stack, at the right on a wide screen and across the page on a phone. It sits below the page's heading, tabs, list toolbar and column headings, the floor plan editor's buttons and, on Overview, a card's own failed-read line, so it covers none of them; it may cover a first row or card or the top of the floor grid. It sits above any alert pop-ups and follows the page as it scrolls, keeping its ✕ in view. Unlike other boxes it stays when the person moves to another page, until ✕, a newer one, or signing out; ✕ puts focus on the page heading (A2125 plan, cleared by the watcher 20 Dec 2026 03:08, placement 04:01 and 04:05; built in #6507; not an owner decision). On Bookings, the notice that a corrected receipt or invoice was not sent, after a No-show, Cancel or Refund… that went through, is the same box at the top of the list, 16 px below the Date field, at every width, where it may cover the first booking; when the failed-load panel shows, it sits 12 px under that panel instead. When the list scrolls, it stays at the top of the view with its ✕. A refusal on Bookings floats in the same place; if one arrives while the notice shows, it takes the notice's place, and closing it does not bring the notice back (the notice, the watcher, 21 Dec 2026 09:24; staying in view and the refusal's place, lane P's read; built in #6674, the notice floating since #6850; not owner decisions, except that it always floats). On the Customer menu tab of a menu or a set menu, a style that no longer exists is the same box, shadow and ✕ included, 12 px below the Style line and as wide as the tab's content, where it may cover the controls below. Where a phone hides the Style line, it sits 12 px below Settings and Preview. It goes with ✕, opening the style window, leaving the tab, switching Online and Print or Settings and Preview, or choosing a preview language. ✕ puts focus on Change…, or on the page's heading where the Style line is hidden (the place, the watcher, 22 Dec 2026 10:47, after lane P's read 1; built in #6802, floating since #6850; not owner decisions, except that it always floats). Any other box stays until ✕, the next action, or its cause going away. On the till, when the box refuses to print the receipt a closed bill is owed, or does not answer, the message also shows after the till has left that table or order: the floating red box on Tables and the Counter's list, the red line on an order screen. It starts with the bill's name, as it was when the print was asked for, and a colon: "4 · Bill 2: Receipt could not print." («4 · Cuenta 2: No se pudo imprimir el ticket.»), a table's only bill included ("4 · Bill 1"). A party with a name of its own is called by that name instead of its table. Several bills of one table read "4: Receipts could not print." («4: No se pudieron imprimir los tickets.»); bills of different tables each have their own named sentence in the same box. A Counter order has its own name, or "No. 7" without one. A bill paid from Bills may have only its receipt's label, and a bill the till cannot name has the sentence alone. A full invoice with no original printed, queued or emailed reads "Full invoice not delivered." («Factura completa no entregada.»), after any receipts of the same table. It adds no reason. The box stays through other actions until ✕ or sign-out. A bill leaves it once the box accepts that bill's receipt or invoice from this till: Print again, a reprint, a print from the documents window, an email, the address given at Pay included, or the till asking again. Sending a document again after changing its customer does not clear it. On an order screen the next press ends it, as for every refusal there. Only the person signed in when the print was asked for sees it. A device with no receipt printer shows nothing here; Alerts lists that receipt. (That the till must say it, for every payment: the watcher, 24 Dec 2026 23:32; the no-printer case, the watcher, 25 Dec 2026 04:26; the customer change left as it is, the watcher, 25 Dec 2026 04:49; the name and when it ends, lane P's read; not owner decisions. A2384, #7168.) A word too long for its line, such as a long guest name, breaks inside the box, clear of the ✕. Drawn by `wt-banner variant="floating-dismissible"` with `ListRefusalActions` (`packages/ui/src/list-refusal-actions.ts`) on the Dashboard, and, on the till, `RefusalBox` (`apps/till/src/widgets/refusal-box.ts`), with `FloorRefusalBox` (`apps/till/src/screens/floor-refusal-box.ts`) placing the same box on the floor.
- **Not yet moved:** screens still being moved onto these looks show their old one until A2037's parts reach them (`docs/superpowers/specs/2026-12-13-a2037-one-look-per-error-design.md`, "Retired", lists every look that goes). Switch profile's window keeps a form's width (#5670) and grows by the line's height while a refusal shows (watcher, 15 Dec 2026, A2063, inside the owner's one-look rule of 13 Dec 2026).
- **Owner decision:** the words, 1 Jan 2027, A2785, not built everywhere yet (`docs/developers/conventions-ui.md`, "Refusals say what failed"); alerts keep their instructions, 15 Dec 2026; one look per place, 13 Dec 2026, A2037 spec (part 1 built in #6054, part 3's first PR in #6290, its till sheets in #6322; the line at the left on PIN screens and under the Refund window's choices is lane P's reading of it); the box for lists, 8 Dec 2026, and always floating, 10 and 22 Dec 2026 ([receipts](docs/developers/design-decisions.md#refusal-line)).

### Loading

- **Use:** `watchFirstRead` and `firstReadNotice` (`packages/ui/src/first-read*.ts`) with `wt-placeholder`; `wt-data-table`'s `loading`. Nothing for 0.3 s, then still grey shapes where the content will be, then after 5 s "Still waiting for the box…". Never a lone "Loading…". Shapes stand only where content will arrive. When a read only decides whether a button may be pressed (Clock in and End break on the till, and Hand over on Servers), the button stays in place, not pressable, with a spoken label and, after 5 s, the shared slow notice; no shapes. On Hand over the slow notice sits 12 px under the guide link, in a strip that keeps its height after the read succeeds, so the button does not move; a failed read's panel takes its own height there and the centred window grows (the wait, the watcher, 22 Dec 2026 07:05; the kept strip and the 12 px, lane P's read 1; the failed panel's height, as built; A2225, #6783; not an owner decision). In Check your times, questions already loaded stay where they are during a refresh, their answers not pressable, with the slow notice under them (the watcher, 22 Dec 2026 03:08, A2222, #6760; not an owner decision). A check that normally shows nothing (the handover check on Sales & takings and VAT) draws no shapes and no waiting notice while it is pending, and moves nothing. A table cell still waiting shows one plain grey shape (the watcher, 21 Dec 2026 23:35 and 22 Dec 2026 01:22, A2225, #6749; not an owner decision). A single field still waiting for its list (Sales' Printer, the till's invoice printer, Finish table's Reason) shows one grey shape and keeps one field's height, so nothing below it moves when the field arrives; Pay's amount under To pay, its reader and printer row and Paid's receipt status each show one grey shape as tall as what will arrive, and Other card machine's steps, Full invoice not delivered's print status and a table's balance still to pay on Paid show one grey shape. On Paid, "Still waiting for the box…" takes the grey shape's place (the watcher, 22 Dec 2026 02:32, A2225, #6749, as built on the till in #6745; not an owner decision). Finish table's Reason joined on the watcher's word, 22 Dec 2026 05:36, after lane P's read 1 (A2240, #6771; not an owner decision). Edit person's Language, Access roles and Staff roles, and the sign-in confirmation, follow this too (lane P's read 1, 22 Dec 2026, A2225, #6764; not an owner decision). Their shapes stay when "Still waiting for the box…" appears, until the list arrives or fails. In Edit person one notice, under the first field still waiting, speaks for all three, and the fields below it move down by its height and the form's own gap (lane P's read 2 and the watcher, 22 Dec 2026 04:56, A2225, #6764; not an owner decision). Wi-Fi's Network field, a device's printer fields and a new printer's purpose fields each wait as one grey shape of the field's own size. One slow notice speaks for them: under the Network field in Wi-Fi, and above the fields in the other two (lane I, as built, A2225, #6783; not an owner decision). Setup's Cloud email check waits with its sentence alone and no grey shape; the slow notice, when it comes, stands above the sentence (as built, D779, #7519; not an owner decision). Emergency start's slow notice says "Still waiting for Waitron Cloud…", because its box has failed (lane P's read, A1799, #7365; not an owner decision). The receipt logo preview's shapes are the same light grey on the white paper in both themes (lane P's read 1, #6783; not an owner decision). On Cloud services, Plan and prices and Emergency start in Cloud are not drawn, heading and all, until their first read answers or fails, with no shapes and no waiting notice, because Cloud may not offer them. A card Cloud says it does not offer stays away, with no sentence in its place, also when a later read fails, until a read finds it offered. When both are known not to be offered, Open Cloud account is the last item in the connection's button row, after Stop Cloud access, as an ordinary link (the absent cards and the silent wait, the watcher, 25 Dec 2026 00:40; the link's place, as built; D773, #7158; not an owner decision).
- **Owner decision:** 27 Nov 2026, the till spec §7.16; 2 Dec 2026, one-of-each spec, Round 2 decision 1 (every app).

### Couldn't load

- **Use:** one shared failed-load panel in every app, for every failure to load: pale red, an icon, the words, and Try again. The no-WiFi icon when the box cannot be reached, the warning icon for any other failure ("[thing] could not be loaded."). In a failed-load panel, in the page or floating, Try again sits at the right end of the panel's line at every width, and the heading wraps in balanced lines to its left. Only when a word would otherwise split does Try again move to the line below the message, still against the right edge.
- **Placement** — Over a screen already showing content the panel floats, with a shadow, and the content kept under it is greyed; in a table it floats below the sortable headings, inside the table's frame, which grows to hold it. When a table that keeps its rows also shows a row's refusal (the floating red box), the refusal comes first and the panel sits 8px under it; with no rows the panel stays where it is and the refusal sits 8px under it. Otherwise it sits in the page where the content would be, with a thin rose outline, and the page keeps its heading. `firstReadNotice` (`packages/ui/src/first-read-notice.ts`) and `wt-data-table`'s `readError` draw it with the danger panel of `wt-banner variant="panel"` (`packages/ui-core/src/danger-panel.ts`).
- **Type and inset** — On the till its heading is 16 px; the Dashboard keeps 15 px. The icon sits level with the heading's first line. The words always start beside the icon, also on a screen that centres its text, and a heading that wraps never leaves one word alone on its last line. On a phone the panel sits inset from the screen's edges with its whole outline showing, as on the floor.
- **Saved, but the list could not be read again:** the window closes and the list shows this panel, never a refused save. The staffing editors, an Extras list and the Scheduled backup page keep their own words.
- **One per page:** when several reads on one page fail because the box cannot be reached, the page shows one panel, and its Try again repeats every failed read; a list that fails for its own reason keeps its own panel. On a page whose sections read separately (Backups, Box status, Cloud services, Handover intervals, Check card payments, Approvals, Email, the till's My schedule), that one panel sits at the top of the page under its heading (on Handover intervals, above the first table), even when only one section could not reach the box; a section that fails for its own reason keeps its panel where its content would be. On Box status it speaks only when two or more reads cannot reach the box (see Box status failures and refusals).
- **Page buttons** — A table that keeps its rows after a failed load keeps its page buttons under the greyed rows, clear of the panel.
- **Checks and approvals** — On Check card payments, a list covered by the page's panel keeps its heading, with nothing under it when it has no rows. On Approvals, a list with no rows that the panel speaks for is left out, heading and all. Shift swaps or Absences failing for its own reason keeps its heading above its own panel; hours failing for their own reason show their panel under the page heading. On Check card payments the page's panel also speaks for the open SumUp comparison, even when only the comparison could not reach the box, and its Try again repeats the comparison for the chosen day with the failed lists. The comparison's results stay greyed under it; its explanation, day field and Refresh comparison stay usable. A comparison that fails for another reason keeps its own panel above the comparison.
- **Cancellations and discounts, Adjustment report and staffing editors** — Each uses one panel for the pair of reads listed below, whatever the reason. It says "Can't reach the box." if either cannot reach it. Otherwise it names the first failed read in the order given. Try again repeats only the failed reads.
- **Cancellations and discounts** — The reasons and the bill's discount limit. A section whose first read failed is not drawn; when both first reads fail, the panel stands alone under the page heading.
- **Adjustment report** — The report and an open list of adjustments. When the list's first read failed, the list keeps its heading and Close the list, with no table under them. The Adjustment report has no Refunded column. The money given back is read under Payments on the bill, in Orders.
- **Staffing editors** — In the season and special-day editors, the staffing and the staff roles. After a save whose refresh cannot reach the box, the line "Saved." stays under "Can't reach the box."; when the refresh fails for another reason, the panel says "Saved. The staffing could not be reloaded." Only the editor's own panel says "Saved."; while the staff role window is open over the editor, its panel says "Can't reach the box." or "The staffing could not be loaded.", and the editor's panel, with its "Saved." line, comes back when the window closes.
- **Staffing titles** — In the season and special-day staffing editors the title reads "Standard week" or "Special day" until the first read, the loading shapes start where the panel does, and a shift whose role has no colour is drawn in the neutral grey.
- **On the till:** the panel is in place, never floating, in these places: on the sign-in screen under Choose your name, above the names, or above the PIN keys, which do not move; at the top of Pass and Stations, under the header; below a merged board's station choices; in the order's foot, above Pay and Send; in the foot of Paid and Split, above their button; and on the guest bill. Booking and open bills, Discount, Cancel dish and Cancel extra, and Sign-in and guest bill below are the till's too, and so is "Couldn't load" in the till's files. In all these places the content kept beside the panel stays ungreyed and usable. See Sign-in and guest bill for the floating notice when no box answers.
- **Booking and open bills** — In a booking's window it sits under the facts; in the card outcome sheet under its two fields; in the approval sheet for an item not on the menu in place of Who approves and the PIN keys; in the changed-dish sheet in place of Ask for approval, under the red line that says why. In the bills still open sheet, the booking's window, the card outcome sheet and the changed-dish sheet, the button that would repeat the same read is hidden while the panel shows.
- **Discount, Cancel dish and Cancel extra** — When no box answers the check or the list of managers, the panel takes the place of the step's rows, inset like the sheet's other messages, under the Back line, heading or dish name that step already shows, with the dish named once. Try again stays and spins until the answer, and only repeats that read. Back takes the panel away.
- **Sign-in and guest bill** — When the till's setup and the staff list both fail for their own reasons, one panel shows both sentences and one Try again. When no box answers on the sign-in screen, one "Can't reach the box." panel floats over the names' loading shapes, as on the floor. On the guest bill the panel and Try again are in the guest's language, the language choice and Done stay, and the total is hidden until the lines load. Pass, Stations and their destinations name what could not load ("The Pass could not be loaded."), and Try again is never paired with "Trying again…".
- **Keyboard focus after Try again:** when a keyboard user presses Try again and the read fails again, focus goes to the Try again drawn again in the same panel; when it succeeds, focus moves to the window's heading, else a till screen's top bar title, else the screen's heading, with no ring (Focus ring, "Headings"). Focus the screen has already moved elsewhere stays put. Retries whose handler does not hand back its read still leave focus on the page, except on the till's Pay, its second read of the balance included, Other card machine, Paid's receipt status and balance still to pay, and Full invoice not delivered (focus to the top bar's title), on the till's booking window (focus to Change booking's heading), its approval sheet for an item not on the menu (focus to Approval needed), its changed-dish sheet (focus to the approver's PIN window) and its bills still open sheet (focus to the first new bill, else Show more, else the last bill), on Periods, the Calendar and its day window, opening hours' special day editor (focus to its title), the period editor's Last orders, Departments, Prep stations, Cancellations and discounts, the Adjustment report, My hours, its day window, Check your times, Hours, Approvals, the till's To approve, the approval queue's own Retry read on both, the correction window's own Retry read on the Dashboard and the till (focus to the window's heading), the till's own correction window when a Retry read recovers the sent correction or a Save closes it (focus to the day window's top bar), Menus' publication and periods checks and its editor's tabs, the menu preview included (focus to the Menus or the menu's heading), Invoices, Translations' suggestions, the attendance export window, the handover check on Sales and VAT, Edit person, the sign-in confirmation, the unit form, the product editor, the Extras list's Product field, the menu patch window, the Image library's preview, Edit photo and Adjust framing, the season and special-day staffing editors, Fiscal filing (focus to its heading), the AEAT certificate card (focus to the Venue settings heading, the Business tab's page heading, not the card's own AEAT certificate heading), and the Rota and its Publish window, and opening a table on a wide till (focus to the order's top bar title once the order shows, not when the menu answers), which follow this rule, and in delete windows, which move it to Cancel when their panel goes.
- **Focus on failure** — On the Adjustment report, when opening a list fails while focus is on its heading, focus moves to Try again. When Wi-Fi's Scan again or Diagnostics' refresh of the problem descriptions fails while focus is on that button, focus moves to Try again. When Load recovery requests on Cloud services fails for any reason, focus moves to the failed-load panel's Try again (the page's panel when the box cannot be reached, otherwise the section's) unless the person has moved it elsewhere.
- **Exception:** where a floating panel would cover an action on the content kept on screen (Schedule's shifts at 390 px, Purchases' invoices at every width, the till's Department transfers list at every width, Courses' new-course row when no courses are listed, at every width, the SumUp comparison on Check card payments, at every width, and the till's All zones, at every width), the panel sits in the page above that content. The SumUp comparison stays greyed under it. On All zones the panel keeps its shadow, and only the parked rows and a waiting transfer's row are greyed.
- **Usable content** — Purchases, Department transfers and Courses leave the content under it ungreyed, as do these places in the Dashboard whose content stays usable while a read failed: Access roles' open role, whose switches stay live while Save is unavailable; Modules' list; Menus' list, so each menu's ⋮ stays usable; Card readers' list, so each reader's menu stays usable; Appearance's theme cards; the printer list in the windows that print or reprint a receipt or invoice, and on Sales, with the panel above the Printer field; Alerts' open alerts, so Mark handled stays usable; Sales' drawer close history, so each drawer's counts still open; Check card payments' lists; Approvals' cards and finished days, so every button on them stays usable, except the button that approves several days while the hours cannot be read; Email's captured messages and failed deliveries; the Printers page's lists (printers, print queue, print agents); Periods' table; the Calendar's Month, Week and Year; Bookings' list, so each booking's buttons and menu stay usable; Departments' list, so Add department and each department's menu stay usable; Prep stations' Stations and Routes tabs, so the tabs, Add a station, the station menus and the routing grid stay usable; the Scheduled backup page's status rows kept from an earlier read, and its settings form, which stays open; Cancellations and discounts' two lists, their Add buttons and the bill's discount limit, an unsaved limit included; the Adjustment report's report and its buttons, and an open list's kept rows and Show more; My hours' period controls, Worked panel, day rows, Export and question strip, and Check your times' That's right and Fix my hours; Hours' person, period, Export, Only differences switch and kept days, so each day still opens; the season and special-day staffing editors' grid and paint tools; Staffing month's days and Staff roles' kept rows; the Rota's grid, its open-slots menu and its slot picker; Fiscal filing's last report, its Last read time and Export; and Handover intervals while any of its three lists (the intervals, Returned invoices, the bills from before a switch or restore) cannot reach the box.
- **Handover intervals** — On Handover intervals the page's one panel sits above the intervals table, whichever list failed and also when the intervals have no rows, and every list's kept rows and page buttons stay at full strength, except in a list showing its own failed-load panel, which greys its rows as every table does. When the page's panel speaks for a list with no rows, that list draws no table.
- **Card payments and Approvals** — On Check card payments, a list that fails for its own reason shows its panel under its own heading, above any rows it already has. Those rows, and rows kept under the page's "Can't reach the box." panel, stay ungreyed, so Check with provider, Record confirmed outcome and Record outcome stay usable. On Approvals the same holds for each of its four lists, except the button that approves several days while the hours cannot be read.
- **Reasons and adjustments** — On Cancellations and discounts it sits under the page heading, 12 px above Search. On the Adjustment report it sits under the date filter, above All adjustments, for every failure except when only Show more fails.
- **Staffing placement** — In the season and special-day staffing editors it sits under the area selector (and, in a season, its sentence), 12 px above the Paint row, at every width.
- **Show more** — In the till's bills still open sheet, when only Show more fails, the panel takes the button's place under the rows and says "Can't reach the box." or "More results could not be loaded." On Invoices, the Adjustment report and Find a customer, when only Show more fails, the panel sits under the rows beside the button, 12 px below the table and above Show more; the rows and Show more stay at full strength. It says "Can't reach the box.", or "More invoices could not be loaded." / "More adjustments could not be loaded." / "More results could not be loaded." Every other failed read keeps its panel above, and a failed Show more never moves or hides the report's own failure.
- **Department transfers:** the list's panel sits above its rows, which stay as last read. The departments that fail to load show theirs in place of their rows. An order that fails to load shows its own in place of its dishes, field and buttons, with the order still named under the title. Tables that fail to load show theirs under "Destination", which keeps the counters; Decline and Accept stay.

### Nothing here

- **Use:** `emptyReadMessage` (`packages/ui/src/empty-read-message.ts`); `wt-data-table`'s `emptyMessage`. One muted sentence, body size, centred in the list's own frame with room above and below. No icon, and no Add button when the page already shows one. On Periods, "No periods" is left out while the periods' own read is failing, and "Nowhere yet" and "No hours yet." while the seasons and special days read is failing; a "Set hours" link already there stays. On the Adjustment report the first empty sentence is centred in a card under the All adjustments heading, above its zero totals; the second has its own card under By reason (#6373, lane P's reads 1 and 2, not an owner decision). The Rota's open-slots menu ("No open slots this day.") and slot picker ("Nobody holds this staff role.", with the Everyone link kept under it) use it, centred in the menu (lane P's reads 1 and 2, 18 Dec 2026, #6415; not an owner decision).
- **Exception:** a section of the Counter's list with nothing in it has no sentence: on a till its column keeps its heading and stays blank; on a phone it is not shown. A Counter order with no dishes has no sentence either, except on a phone when there is no menu to order from (Menu sheet and period dropdown). On Approvals, a section with nothing in it is left out, heading and all; with nothing at all to decide, Approvals shows one card, "Nothing to approve." On Handover intervals, Payment differences is left out, heading and all, when there are none (A2270, #6891; not an owner decision). In an order the box took dishes off, empty Items, Invoices and Payments are left out, heading and all (A2397, #7499; not an owner decision). On setup's Review configuration page, Reconnect after setup is left out, heading and all, when no printer or station is listed (A2370, #7115; not an owner decision). On a paid bill opened from Bills, "No receipt printers are available." under the Receipt printer field and "No invoice printers are available." under the Invoice printer field have 8 px above and below them, so Back, Open drawer and New sale keep their place (A1799, #7262; not an owner decision).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 2 decision 3; the exception, 9 Dec 2026, A1988 board `c1` (`docs/superpowers/specs/2026-12-09-counter-on-the-new-order-column-design.md` §3, §4.1). Periods' words left out, lane P, 16 Dec 2026, #6252, not an owner decision. To approve's empty request sections left out, the watcher, 17 Dec 2026, 20:50, #6383, not an owner decision.

### List rows

- **Use:** dashboard: `wt-data-table` rows, opening from a click anywhere. A row, Edit or Details action that opens an item is a real link to that item's address: a plain click opens it in place, and a new tab shows the list with that item's window open on top, or the item's own page where it has one; tables outside `wt-data-table` (a product's attached Extras and Options) use the same shared row link. On the Rota's Week, a saved shift's card in a draft week is the same kind of link, drawn exactly as the card it replaces, with no underline or link colour: a plain click or Enter opens Edit shift in place, and a new tab shows that week and area with the shift's window open on top. On the Rota, the Month day box's Edit or Show [season]'s standard week and Edit or Show [special day] staffing, Staffing needs, Week's Paint, Edit or Show for an area with no needs, and setup's Paint are the same kind of link to that season's or special day's staffing, drawn exactly as the buttons they replace, with no underline or link colour: a plain click opens the editor in place (the day box closes first), and a new tab shows Month for that month and area with the editor open on top. Rota for this week, Fill on an open slot, Add, published weeks and the Week and Month switch are not links. In the Calendar's day pop-up, Edit [special day] for a saved special day is the same kind of link, keeping its primary button look: a plain click closes the pop-up and opens that day's opening hours in place, and a new tab opens them with Close returning to the Calendar's Month as it was filtered (A2127 plan, cleared by the watcher 20 Dec 2026; built in #6503; inside the owner's real-links decision of 4 Dec 2026). In the Calendar's standard week and special day editors, a saved period's ✎ is the same kind of link, keeping its look, with its name in its label and tooltip ("Edit Lunch"): a plain click edits the period over the Calendar, and a new tab opens it on Periods while the Calendar's unsaved hours stay; while the offer to add dates is open the ✎ is greyed and is not a link (A1844 plan, the Periods new tab cleared by the watcher 20 Dec 2026 04:53; built in #6517). In Email, each captured message in the test inbox is the same kind of link, drawn exactly as the row it replaces (subject, address and first line in its bordered box), with no underline or link colour: a plain click or Enter opens the message below the inbox, and a new tab shows Email with that message open below the inbox; Back clears it. A message that no longer exists is the floating red box just below Refresh inbox, where it may cover the first message: "This email is no longer available." («Este correo ya no está disponible.»). A person who may not read captured messages sees "You don't have permission to do that." («No tienes permiso para hacer eso.») as the red line directly above Email settings' own **Sign in as an administrator**, which returns the administrator to the list. On a box that does not keep account emails, a message link shows the floating red box below "Couldn't deliver" and any delivery controls, where it may cover the first row, or below the email status when there is no delivery section: "This box does not save account emails." («Este servidor no guarda los correos de las cuentas.») (A2127 plan, cleared by the watcher 20 Dec 2026 03:32 to 06:21; built in #6523; inside the owner's real-links decision of 4 Dec 2026; no frame). A season or special day that no longer exists returns to Month, replacing the address, with the floating red box just below Month's day headings, where it may cover the first row, with the date controls left visible: "This season is no longer available." or "This special day is no longer available." («Esta temporada ya no está disponible.», «Este día especial ya no está disponible.»). A link that cannot open shows the week with the floating red box just below the week's day headings, where it may cover the first row, with the week controls left visible: "This shift is no longer available.", "This week is already published." or "This week is no longer available." («Este turno ya no está disponible.», «Esta semana ya está publicada.», «Esta semana ya no está disponible.»). The product count under Used by in Extras and Options is the same kind of link, small, teal and underlined: a plain click opens the window listing those products in place, and a new tab (Ctrl-click, Cmd-click or a middle click) shows Extras or Options with that window open on top. In the wide table it can be pressed over at least 44 × 44 px, like the device count in Device profiles; the phone row keeps its smaller target, described below. In Products' Tree, Rename in a category's menu keeps its look and is the same kind of link: a plain click edits the name in place, and a new tab shows the tree with that category's name field open and its name selected; a category that no longer exists is the floating red box once the list loads. On a phone the field's focus outline stays clear of the menu (A1844 plan, cleared by the watcher 20 Dec 2026 03:39; built in #6505; inside the owner's real-links decision of 4 Dec 2026). A category's colour square there is the same kind of link, keeping its look and its square focus outline: a plain click opens its colour window in place, and a new tab shows Tree with that window open on top; a category that no longer exists is the same floating red box, "This category no longer exists." («Esta categoría ya no existe.») All products' square is a venue setting, not an item, so it stays a button (A2230 plan, not an owner decision; built in #6742; inside the owner's real-links decision of 4 Dec 2026). In Prep stations' Routes, each cell a person can open, including one that follows another setting, is the same kind of link, drawn exactly as the button it replaces, with no underline or link colour: a plain click, Enter or Space opens the cell's window in place, and a new tab shows Routes with that window open on top. A cell whose row or zone has gone, from its address or because a refresh removed it while its window was open, is the floating red box just below the grid's headings, where it may cover the first row: "This row or zone is no longer in the grid." («Esta fila o zona ya no está en la cuadrícula.»). When the refresh drops a changed choice, the red line at the foot of the grid says so instead, with no box. The default station (All categories, Every zone) stays plain text for a person who cannot change it, and its address shows the same box: "You don't have permission to do that." («No tienes permiso para hacer eso.») (A2230 plan, not an owner decision; built in #6761; inside the owner's real-links decision of 4 Dec 2026; no frame). In a set menu, Variants… in a dish's ⋮ menu and Edit variants for [dish] under Fix before publishing are the same kind of link, keeping their looks: a plain click opens the dish's variants window in place, and a new tab shows the set menu with that window open on top. A dish that has left the set menu, or has no variants left, is the floating red box just below the first dishes table's headings, where it may cover the first row: "These variants are no longer available." («Estas variantes ya no están disponibles.») (A2230 plan, not an owner decision; built in #6750; inside the owner's real-links decision of 4 Dec 2026). On the Menus list, Patch live menu… in a menu's ⋮, and each item and variant in the live menu window it opens, are the same kind of link, keeping their looks: a plain click, Enter or Space opens the window or shows the item in place, and a new tab shows the list with that window open at that item, the window's item list scrolled to it on a wide screen. Choosing another item changes the address without adding a step to Back. A menu that no longer exists is the floating red box just below the list's headings, where it may cover the first row: "This menu is no longer available." («Esta carta ya no está disponible.»). An item that has left the live menu is the red line above the window's Close, with no item chosen: "This item is no longer in the live menu." («Este elemento ya no está en la carta publicada.») (A2221 plan, not an owner decision; built in #6782; inside the owner's real-links decision of 4 Dec 2026; no frame). On the Customer menu tab of a menu or a set menu, Change… beside the style, and Rename… in the style window it opens, are the same kind of link, drawn exactly as the buttons they replace, with no underline or link colour: a plain click, Enter or Space opens the window or the name field in place, and a new tab shows that tab with the window open at that style, or at its name field. Choosing another style, Rename… and its Cancel change the address without adding a step to Back. A style that no longer exists is the floating red box under the Style line (The floating red box): "This style is no longer available." («Este estilo ya no está disponible.»). On a phone, a set menu's Preview and a menu's Print Preview hide the Style line, and the window and the box still show; a menu's Online Preview keeps the Style line (A2221 plan, not an owner decision; the box's place, the watcher, 22 Dec 2026 10:47; built in #6802, the box floating since #6850; inside the owner's real-links decision of 4 Dec 2026; no frame). In Appearance's Themes list, Rename… in a theme's ⋮ menu is the same kind of link, drawn exactly as the button it replaces, with no underline or link colour: a plain click, Enter or Space opens Name this theme in place, with the caret at the end of the name, and a new tab shows Appearance with that window open. Back closes it and Forward opens it again. Unsaved changes in the Look card are kept, and nothing is asked about them. A theme that no longer exists, or that this person may not edit, is the floating red box in the same place as for the theme's Edit link, over part of the Look card's Edit: "This theme is no longer available." or "You don’t have permission to edit this theme." («Este tema ya no está disponible.», «No tienes permiso para editar este tema.») (A2221 plan, not an owner decision; the box floating over a button, owner, 22 Dec 2026, "Always float"; built in #6816; inside the owner's real-links decision of 4 Dec 2026; no frame). In the Image library, a photo's thumbnail, its Edit (in the ⋮ menu, in the preview's foot and beside a reused upload), its Adjust framing (in the ⋮ menu and beside the warning for a very wide or tall upload) and Replace photo beside a low-resolution upload are the same kind of link, drawn exactly as the buttons they replace, with no underline or link colour; the browser's own drag and right-click menu on the thumbnail stay. A plain click opens the preview or Edit photo in place, and a new tab shows the library with that photo's window open on top. Adjust framing opens Edit photo with Adjust framing over it, in place or in a new tab; Cancel and Done leave Edit photo open. Adjust framing inside Edit photo stays a button (A2221 plan, not an owner decision; built in #6770; inside the owner's real-links decision of 4 Dec 2026). A photo that no longer exists, or that this person may not open, is the floating red box just below the photo count (and the page buttons, when there is more than one page), where it may cover the first photos: "This photo is no longer available." or "You don't have permission to do that." («Esta foto ya no está disponible.», «No tienes permiso para hacer eso.») (A2127 plan, cleared by the watcher 20 Dec 2026 03:39; built in #6520; inside the owner's real-links decision of 4 Dec 2026; no frame). On My hours, each day in Week and Month, and Fix my hours in a day or on a question, are the same kind of link, drawn exactly as the buttons they replace, with no underline or link colour: a plain click, Enter or Space opens the window in place. A new tab on a day shows the week holding it, also from Month, with that day open on top; on a day's Fix my hours, that window over the day; on a question's, that window over Check your times. Back closes Fix my hours, then the day. A Fix my hours link for a day already waiting for a manager opens the day alone. Check your times is a list and has no address. The till keeps buttons (A2221 plan, not an owner decision; built in #6865; inside the owner's real-links decision of 4 Dec 2026). On a phone, every dashboard list is one row per item, drawn by `wt-data-table`'s `phoneRow` option (`packages/ui/src/components/wt-data-table-phone-row.ts`) once the table is 48 rem wide or less: bold name, status at the end (with the wide table's status dot where the list has one), muted details under, ⋮ kept (Alerts differs, below); the hidden headings appear when keyboard focus reaches them. Reports keep their table and scroll sideways inside their card. Users, Card readers, Device profiles, Products, Extras, Options, Menus, Set menus, Printers, Devices, Floor plans, Periods, Departments, Staff roles, Access roles, Prep stations, Print agents, Print queue, Modules, Units, Translations, Themes, Servers, Scheduled versions, Bookings, Purchases, Alerts and Activity log use it, and so does Units' list of products sold in a unit; in Print queue on a phone, a job a manager may move keeps its Print on another printer button under its details, the one button a phone row carries; the other lists keep their wide table until later parts of A1920 move them. Servers marks the box you are on with the shared grey This box badge at every width, as Themes marks Built in; on a phone the box's address is the bold name and breaks only after "/", "." or "-", Main box or Spare box sits at the end and wraps only when it does not fit, and This box and a spare's copy details go under the address. Translations on a phone puts Main language and Required in … as badges under the name, before the missing count. Themes on a phone shows the theme's three colours first under the name, then its Built in and hard-to-read badges, with In use at the end. Bookings on a phone: the contact's name, with the booking's state at the end; the time, guests and table under it, and an "Advance payment" line on its own line; Seat, Record a payment…, No-show (a person with a cross), Edit…, Email … and, under a line, Cancel booking (a cross in a circle) are in ⋮, the same menu as on Find a customer. A tap on a Booked booking opens Edit…; on Bookings a booking in any other state does not open, and on Find a customer one with no order, such as a cancelled one or a no-show, opens its facts to read. The receipt or invoice number in its "Advance payment" line is a link of its own in every state, for a person who may open Invoices. For a booking with no table the action reads Seat…: on a phone it opens the standard dashboard dialog, headed "Seat <name>", with the Table chooser, Cancel at the left and Seat at the right; on a wide screen the chooser opens inside the booking's card. Find a customer uses the shared phone row too: the name in bold with the total at the end; the phone, email, tax number or typed number under it; then the visit and its date, joined by " · ", with the status unless it is simply Paid, or Booked for a booking to come; then any payment line of a booking (#7216). Purchases on a phone: the supplier, with the invoice total at the end; the invoice number, the received date and the tax regime badge under it; Edit… and Delete… in ⋮; a tap opens Edit…. Units' list of products on a phone keeps the tick before each name and the › at the end. The Used by window in Extras and Options keeps its table at every width, phones included: a Name column and, for a person with access to Products, a › column. Each row then opens its product: a plain click opens it in place, and a new tab shows Products with that product's editor open on top. Without access to Products the names are plain text and there is no › column. Till: `wt-menu-row` (label: on Order's table and bill menus, the floor plan's table menu, the bill switcher, Move to and both Counter menus, 16 px at the default text size, growing with it, the bill switcher's amounts too; on every other till menu, the ☰ sheet and Find yourself included, 14 px (owner, 9 Dec 2026 22:00; the 16 px menus, owner, 20 Dec 2026, via the watcher 16:50, A1984: "Use 16 px menu words, as the frames draw; keep the other two.", built in #6604); a leading icon sits 14 px before its words, as `b6` frame 14 draws, and leading content that is not an icon, such as staff initials, keeps an 8 px gap; the bill menu's Bill requested is a 44 × 26 px switch with a 20 px thumb inset 3 px, its track the shared grey when off, as `b2` frame 5 draws it, the only switch drawn at this size, while Press buzz and the Dashboard's switches stay 32 × 16 (same decision); muted value, › when it opens a step; a value that wraps ends every line beside the ›, like a one-line value (spec `2026-12-11-a2008-kitchen-boards-design.md` §1, frames `k17`–`k18`, 11 Dec 2026, built in #6017); a leading icon on every row of a menu about one thing, the bill's, the table's or a dish's, and none in a ☰ menu); `wt-answer-row` (answer with detail and amount); `wt-choice-tile size="row"`, the till's boxed action row: bold label, 8 px corners, no check, a short value at the end of the label's line, and, when a tap opens a further step, the shared › (`chevron-right`, large, muted, as `wt-menu-row` draws it) at the row's end, centred on the row; a label that wraps keeps 8 px above and below, as `wt-menu-row`'s does (owner, 14 Dec 2026, A2052: "any shared boxed row that opens a further step shows ›"). Bills' actions and the found receipt's rows use it with a leading icon; Fix my hours' choices from a till-use card use it with the time the choice would change at the end of the label's line and no icon. Every one of them opens a further step and shows the › (the found receipt's rows: the watcher, 14 Dec 2026, from the owner's "any"). A boxed action row is always this piece, even where a frame draws another corner (lane P read 1 and read 2 of #5984, under the one-look rule).
- **Printers, card readers and devices** are added and deleted, never switched off by hand: no Disable, Enable or status filter (card readers: owner, 5 and 13 Dec 2026, A1854 and A2036; printers and devices: no owner decision recorded).
- **Owner decision:** click anywhere, 3 Dec 2026 (`.claude/rules/ui.md`); real links, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md`); phone rows, 7 Dec 2026, extending Devices and Card readers of 4 Dec 2026, and for Print agents, Print queue and Modules with the Move button, the watcher, 13 Dec 2026, inside that approval (#5928); for Units, Translations, Themes, Servers and Scheduled versions, the same approval (#5981); for Bookings, Purchases and Units' list of products, the same approval (#6004); the Used by window's product links, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` §4.4, D2.6: "Every other place that names one item and opens it … becomes a real link to that item's address"), and its table kept on phones, the watcher, 17 Dec 2026 04:19, not an owner decision (A1844, #6288); Rota shift cards, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` D2.6), plan cleared by the watcher 17 Dec 2026 10:27, the look not an owner decision (A1844, #6325); Bookings' row, ⋮ and its icons, the booking-payments frames `B4` and `B4-menu`, 7 Dec 2026; Bookings' Seat… dialog on a phone, the watcher, 14 Dec 2026, from the shared dialog pattern (#6004); till rows, the till spec §14.2 and §7.13; icons in the bill's, table's and dish's menus, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §3); the › on the till's boxed rows, 14 Dec 2026 (A2052) ([receipts](docs/developers/design-decisions.md#list-rows)). Rota staffing links, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` D2.4, D2.6), scope cleared by the watcher, 20 Dec 2026 00:36, #6490, the look not an owner decision. My hours' days and Fix my hours, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` D1, D2), the look and the refusals not an owner decision (A2221, #6865).
- **A row that opens and has nothing else to do:** a dashboard row whose only action is opening its
  item has no ⋮ menu; it ends with a › chevron (the shared `chevron-right` icon, large) in a column
  pinned to the end under a blank heading, after the status, and keeps the shorter height a row
  without ⋮ has (about 50 px in Fiscal filing, against about 68 px with ⋮). The chevron is drawn
  over the row's own link, so the row stays one link and one keyboard stop. A row with other actions
  keeps its ⋮ menu. Use `rowLinkColumn` for a column where every row opens its record, and
  `rowLinkChevron` inside a column that also holds ⋮ menus or where some rows open nothing; both are in `packages/ui/src/row-activate.ts`. Fiscal
  filing, Invoices, Problem reports on Diagnostics, Find a customer (on a row with no ⋮ menu), Units' list of products, the Used
  by window in Extras and Options (for a person with access to Products), Translations and the
  adjustment report's By person table draw it on every row. Approvals' Finished days and the Activity log draw it on every row that opens. The viewer's own
  day opens only when it is far from the rota and they may approve their own hours; otherwise it stays plain text, with its sentence when they may not approve it. Orders draws it on a row with nothing to print, Printers on an office printer the person
  cannot manage, Modules on a provider whose only action is Configure, Units on Waitron's own five
  units, and Floor plans, on a phone, on a zone the person can edit. A column holding only chevrons
  has a blank heading, keeps a name for screen readers, and stays out of the column chooser. A
  column that mixes the two keeps its ⋮ heading and centres both marks on one line. An ordinary
  one-line Invoices row is about 51 px. In Orders, where › and ⋮ rows share one list, every row is
  the same height, about 49 px on a computer and 53 px on a phone, with its text and its mark
  centred; a row with three or more lines of data is taller. In Translations on a phone, the › opens
  all the names, and a count under a language, such as "149 to review", "4 missing" or "2 out of
  date", opens only those.
- **Owner decision:** the mark in place of a ⋮ that only held View, the › chevron and the shorter rows, 11 Dec 2026 (A1844); equal row heights in Orders, and the other lists, 12 Dec 2026 (A2000) ([receipts](docs/developers/design-decisions.md#list-rows)).
- **An item named inside text:** where a dashboard window or sentence names an item that has its own address, such as an invoice number in Order details, in a Bookings payment line ("Advance payment: Receipt S/118 · …", on a phone and on a wide screen) or in Fiscal filing's red conflict notice, an order, an invoice or an abandoned refund's payment reference in Check card payments (which opens the bill in Orders), a printer's name in Print queue's wide table, or "filing case" in an alert about one open case on the Alerts page, in the Alerts bell, in the alert pop-up or on Box status, the name itself is the link: teal, underlined, normal weight, at the text's own height; only in the Rota's list of warnings does a link keep the warning's colour. It is plain text for a person who may not open that item, and in the conflict notice for a series conflict (which has no case) or a case outside the loaded list. In Check card payments it is also plain text when Orders does not list the bill: an ended bill with no dishes and no history. An alert that covers several cases has no link. In Find a customer the whole row is the link to the booking or order. An ordinary press opens it over the results, and Close returns to the same results. Only a booking's payment line has a link of its own there: its document's number, for a person who may open Invoices. On the Alerts page's Open and Handled tabs, in the bell and on Box status, a filing incident whose record has one of the newest 200 open cases ends "This record has a filing case.", with "filing case" as the link, for a person who may open Fiscal filing; in every other instance that sentence is left out. Box status shows incidents with the same words as one sentence, which has that ending only when every incident behind it points to the same case; otherwise the sentence has no link, and the row's Go to Fiscal filing button, where shown, opens the list. The alert pop-up shows the same sentence after its message, under the same conditions, for one filing incident or for the alert that one case needs a decision; otherwise it leaves the sentence out. The sentence sits beside the message, or, where it does not fit, below it and in line with its text. When an incident and that alert arrive together about the same case, the pop-up shows the incident's message and the link; a person who may not open Fiscal filing sees the count instead. If the case closes while the pop-up is showing, the message stays and the sentence goes. Any other alerts that arrive together show only their count ("2 new alerts"), with no link. Pressing the message or the count opens the bell.
- **Decision:** the link, the owner, 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` §2); Print queue's printer name, the same decision (§2 point 6, "Beyond tables"); its look and every placement after it, the watcher, 10 to 15 Dec 2026 (Bookings' payment number, 15 Dec, #6110); Check card payments, in the plan the watcher cleared, 23 Dec 2026 (A2313), and its plain text for a bill Orders does not list, the watcher, 24 Dec 2026 10:54 ([receipts](docs/developers/design-decisions.md#list-rows)).
- **A phone list's toolbar and card:** a list drawn one row per item has no column chooser; Filters and Search share one line, and column choices stay in the wide table. Every list's card lines up with its toolbar's left and right edges.
- **Owner decision:** 8 Dec 2026, inside phone rows' approval of 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#list-rows)).

### Button row and pinned footer

- **Use:** `wt-form-actions` for a form or a dialog, on the dashboard and on the till: Cancel at the left, then any Delete, the main action alone at the right; when the buttons at the left take more than one line, the main action sits level with the last of them; it stays at the bottom of whatever scrolls (except on first setup's Review in Prepare and Live, where it follows the tick for error reports) and, while held there, draws a line along its top, in Chromium and in WebKit (the till's iPhone and iPad) alike, above the red line when one shows. In a Delete window whose buttons do not fit on one line, Cancel stays at the left of the first line. The others wrap in their order (the second choice, then Delete), each at its own width with its right edge level (lane P's read, 28 Dec 2026; D780, #7598; not an owner decision). The row's buttons are 52 px tall with 16 px labels on the till, and 44 and 14 on the dashboard and in setup; a link in the row keeps its own size. On the till every window's buttons sit on `wt-form-actions`, 52 px with 16 px labels: Cancel, Back or Close at the window's left content edge, the main action at its right edge, each at its own width. A window whose only button is Cancel or Close puts it at the left edge (Join with, Held orders, the card reader picker, device Settings, adding a spare table, the About sheet, Bills' window when Close is its only button, View payments). The receipt language and diet filter windows put Cancelar (or Cerrar) at the left and the main action (Elegir, Borrar todos) at the right. Late send's row reads Cancelar at the left, then Quitarlo, Enviar el resto and the agreement at the right. The three-choice merge window puts No juntar at the left and both "Facturar a …" choices at the right; the Keep or Discard question puts No mover (or No juntar) at the left, and Mantener and Descartar at the right, only Descartar teal. In both, a choice that does not fit goes alone under the others, its right edge level, and the window stacks only on an upright phone, the cancelling button on top. The "Where should these dishes be made?" window opens with no red instruction line; Continue stays disabled until every dish has a station. On an upright phone (up to 640 px wide), a till window whose buttons would not fit side by side sets `stacked`: each button takes a full-width row, Cancel or Close on top and the main action at the bottom (Bills, a booking opened from it, Cancel credit, Defer payment, the time window, unsaved changes, Report a problem while it has three buttons, Late send, the different-people question, the two-choice invoice question, the email window that closes a bill, and the floor's waiting window when Leave here shows). The Dashboard's Report a problem stacks the same way. On a phone held sideways the time window keeps its buttons in a row, so they do not cover the two times. Where the time window's choices do not fit on one line (from 641 to about 710 px wide), Close stays at the left of the first line and the other choices gather at the right, the one that wraps alone under them with its right edge level. In a department transfer's request, Decline is outlined at the left and Accept teal at the right, in the window's foot, side by side at every width. The foot of a till's full-screen panel or order screen: `wt-foot-button-bar`: 52 px buttons, the main one teal, side by side on the order screen (Menu, Pay, Send on a phone; Pay, Send on a tablet or till, where the menu is always on screen; a Counter order's foot is the same, with no Park (owner, 13 Dec 2026, A2043); the Counter's list has New order alone, where Pay sits; once every bill with dishes is closed, and nothing waits to be sent, Finish table takes Pay and Send's place at every width, until a dish is added: alone in the foot, or with Reopen bill outlined at its left on a closed bill that still owes money; an open bill with nothing left to pay shows its closing buttons instead (Closing a bill with nothing left to pay); while no dish is unsent, a reopened bill at a table that still owes or is overpaid has Close in Send's place, and a closed bill that still owes has Reopen bill there), stacked on Pay (except Cash and Tip, which share one row), on Paid and in the till's Refund window with the main one on top, a lesser way as a link under the stack. On a phone held sideways, the buttons on Pay, on Paid and where a refund ends sit side by side with the main one last, at the right, and Pay's links, "Other card machine" and "Defer payment" where offered, sit at the right end of that row: one link takes a third of Pay's foot and two links share half, or only the room they need while Tip shows (as built in #6880, not an owner decision). Upright, the two links sit side by side under the buttons. Where Defer payment cannot be used yet, it stays a greyed button in the page with its reason (approved drawings `d1-pay-*`; owner, 22 Dec 2026 08:52, "Yes, build them (Recommended)"; the greyed button's place is not an owner decision). A red refusal line sits above the buttons; on Pay held sideways it has its own row across the whole foot. On the clock-in prompt, Close the drawer, Give back and a waiter's float, the foot's line spans the screen and its buttons sit in a centred column: 400 px on the clock-in prompt (`h8`), the window's width on the others; on a narrower screen the sides stay 16 px (`--wt-foot-content-max-width`, #6002). On the Dashboard, View details stacks its five foot buttons up to 48 rem wide, each the full width, 8px apart, Close on top (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision). `wt-full-screen-panel` keeps header and footer in view.
- **Where buttons stand:** first ask whether something is waiting for an answer. If so, the buttons are answers (Approve, Snooze, Save, Stop). If not, they are tools, there to use again (Restart the box, Change card, Download).
  - **Beside words** (a row, a warning, a strip): answers and tools alike stand together at the right end, the main one last. Where there is no room beside the words, as on most phones, they go under them and follow the next two rules.
  - **Answers on a line of their own:** the way out stands at the left edge, with a red button that is not the main one beside it. All the others stand together at the right, the main one last. Where the line is under 600 px wide, two buttons take its two edges, whatever they are.
  - **The way out** leaves without answering: Cancel, Back, Stop, Keep it stopped, Log out, Sign out, Skip, and Close when it only closes a window. Decline, Refuse, Deny, Dismiss, Don't add and Keep are answers, and so is Done after choosing days.
  - **Tools on a line of their own:** together at the left, under what they change, at every width: Back first, then the most used, one that removes something last. One may be filled; it then comes first, after any Back.
  - **Where a line under 600 px cannot hold them,** each takes the whole width, in the same order from top to bottom. Otherwise buttons keep their own width.
  - **Links:** a plain link that only opens another page (Hand over to the spare) does not count as one of the buttons: it stands after them, or under them. Anything that acts counts, however it is drawn, and so does a link drawn as a button.
  - **The main one** is the coloured one; where none is coloured, the one that says yes or finishes it; where neither does, the order stays as the screen has it. The 600 px is the width of the line of buttons, not of the card or the screen. A tool alone stands at the left; an answer alone stays where its screen has it.
  - **Not covered: where the buttons already stand one on each line at full width, or their own entry says they should.** These are guest pages; Pay; choice sheets; equal answers in a window that asks one question (Equal answers, below); an order's Refund and Keep as tip on the Dashboard; Check your times and My hours; disputed hours; Billing's Card and Direct debit; the login page; the stacked choices on Waitron Cloud's Connect a box; setup's choices when a box takes over from another; the wide print table's Print again over Mark printed.
  - **Not covered, as their own entries say:** alerts; the foot of an order; Check the table's two buttons, which never stand one over the other; pairs drawn as two halves (Check again and Count as paid, Add to float and Settle, Start break and Clock out, the floor plan's Add tables and Add joined table); the live backup's three buttons on a phone; a Delete window, and a till window on a phone held sideways (Use, above); editors with their buttons in the top bar; joined buttons, pills and filters.
  - Not yet true on every screen.
- **Owner decision, where buttons stand:** 2 Jan 2027 11:45, "Yes, use this plan (Recommended)" (A2809) ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).
- **Languages still below (phone):** a window with a block for each language lists the languages still below the view over its foot buttons, with a down arrow (`jumpTargets` on `wt-form-actions`). A press scrolls to the first and moves focus to its heading, which shows no ring. The line goes when the last heading is in view. On a wide screen there is no such line. Review on Translations uses it.
- **Equal answers (Dashboard):** a dialog that asks one question with two or more equal answers, and no main action, lists them under its sentences in its body. Each answer is an outlined `wt-button` on its own line, the dialog's full width, 8 px apart, in the order set for that question (Bookings' No-show and Cancel: Keep, then Refund €40.00…). Nothing is teal. The foot holds only Back («Volver»; Galician «Atrás», Catalan «Enrere», Valencian «Arrere») at the left, at every width. A refusal is the red line in the foot, above Back, with every answer kept. The dialog is `wt-modal size="compact"`, 480 px wide. With only one answer, the normal row stays: Back at the left and that answer teal at the right. Dialogs with one main action keep the row above.
- **Owner decision, equal answers:** 20 Dec 2026 21:07, "Stack, use Back (Recommended)", and "outlined when 2+", the same day; built in #6482 ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).
- **Owner decision:** 16 Oct 2026 and 14 Nov 2026 (`docs/developers/design-system.md` Forms); till foot, 26 Nov 2026, the till spec §14.2; the order screen's foot at every width, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §10); the Counter's foot, 9 Dec 2026 (`2026-12-09-counter-on-the-new-order-column-design.md` §3, §4.2); sideways Paid, 8 Dec 2026, frame C ([till-pay.md](docs/design/till-pay.md)); sideways Pay, the watcher's decision of 8 Dec 2026, not the owner's ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).
- **Decision, a till window's buttons:** `till/` `cb`, `ce` (27 Nov 2026) draw the 52 px foot buttons of a full-screen panel; `mockups/2026-12-09-check-your-times/` `h2` (11 Dec 2026) draws a window's pair, Cancel at the left edge and the main action at the right at their own widths, and on an upright phone the stacked pair, Cancel on top, both full width. Applied by the watcher's items A2027 (#5904) and A2032 (#5929); the windows each moved, the lone Cancel at the left, Late send's stack and the merge window's layout follow the watcher's rulings and lane P's reads, not the owner's ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)). A choice sheet (copied bill, check the discount) asks one question, lists its answers as full-width buttons with the main answer first, and offers a small way back underneath. A till window with a confirm pair follows h2, with Cancel on top when stacked on an upright phone. A sheet that opens a choice onto a keypad (the changed dish) keeps its drawn order, with Confirm last. No sheet is reordered to match a window (watcher, 17 Dec 2026 02:20, A1975, #6282; not an owner decision).
- **Which side a phone opens:** a bill with no dishes opens on Menu; one with dishes, sent or not, opens on Order.
- **Owner decision:** A1981; Finish table in the paid foot, the order screen spec of 9 Dec 2026 §2, its place alone on a wide till the watcher's, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#button-row-and-pinned-footer)).

### Pop-ups, sheets and dialogs

- **Use:** pop-ups: `wt-row-actions`, `popupSurfaceStyles`, `popupPlacement`; the dashboard uses pop-ups at every width. Till sheets: `wt-step-sheet` (also behind `wt-row-actions bottom-sheet`): rows edge to edge, no line under the last row, nothing in its header that its rows already say; More and the phone's Menu stop at the till's bar, and every other sheet over an order covers it (The till's bar and its More sheet); on a tablet or till, a sheet from the order screen opens inside the order column and leaves the menu as it is. Dialogs: `wt-dialog`; `wt-modal` for a form. A name or a date under a dialog's title (Fix my hours' day, on the till and the dashboard; the kitchen's Columns board) is its subtitle (`description-subtitle`): muted, 14 px, 2 px under the title and 20 px above the content. A sentence there keeps the ordinary ink, with 12 px above and below. A dialog's title, content and buttons share one left and one right edge; Custom item beside the menu keeps 24 px on every side, and its contents scroll above its buttons when they do not fit. A saved thing is deleted only after `wt-delete-dialog` asks; an unsaved one goes at once with Undo. While a zone, department, product or image cannot be deleted, its window lists why and leaves out the irreversible warning ("This can't be undone."), which returns once nothing blocks it (zones and departments: the watcher, 20 Dec 2026 01:39, A2109, #6486; not an owner decision). A product's window asks the box as it opens: until the answer comes it shows "Checking…" («Comprobando…») with Delete greyed, and when the product cannot be deleted it shows only the reason, without What changes. For several ticked products with no folder among them it does the same, waiting with "Checking what this affects…" («Comprobando a qué afecta…»), and when only some are held the reason names those (the watcher, 27 Dec 2026 15:52 and 16:12, A2535, #7540; not an owner decision). Turning off remote access, turning the Dashboard outside the venue on or off, stopping Cloud access and answering an owner recovery request, on Cloud services, use the compact dialog with the shared button row: Cancel at the left, the main action at the right, red for stopping Cloud access and for refusing a recovery (A2305, #6939; not an owner decision; Stop Cloud access as drawn in A2461, owner, 26 Dec 2026 22:59).
- **A window's further step:** a till window or sheet that moves to a second step inside itself (Fix my hours from a till-use card, the allergy sheet at the table, in a table bill's Pay and at Counter Pay, a department transfer's Decline, and a request opened from More's Department transfers) draws a back arrow before its title in the heading row: icon only, in the link colour, its name spoken and not shown (`wt-dialog` `back-label`, `wt-step-sheet` `heading-back`), with the subtitle lined up under the title's text. It returns to the step before with nothing sent, is disabled while a request is being sent, and the window never opens with focus on it.
- **Unsaved changes:** Close, Back, Skip, Escape or moving elsewhere asks before unsaved changes are thrown away ("Discard unsaved changes?", with Keep editing and Discard changes). Cancel throws them away without asking (no owner decision recorded). Sign-in screens never ask (owner, 11 Oct 2026, A499).
- **Users' question windows:** Disable, Enable, Reset PIN, Reset login and Send new invitation each ask in the title, with the person's name ("Disable Ada?", «¿Deshabilitar a Ada?»). The button repeats the menu's words without the "…", never Continue. The text under the title says what follows from it; Send new invitation has none. Disable is teal, not red, and its text says that the person is signed out, loses all their login methods and leaves every tips list. **An invitation's result:** sent is the white `wt-toast` at the foot of the page. Kept in the box's inbox (Email inbox), email not set up (Email settings) and asked for again within a minute (no button) are the amber strip above the list, and the page scrolls to its heading. Adding somebody whose email belongs to a disabled user opens that person's Edit window with an amber strip saying so. (Team critique U1, U4 and U5, 30 Dec 2026; the tips words, the watcher, 30 Dec 2026 16:21; the rest, lane P's reads; A2679, #7945; not an owner decision.)
- **A Delete window's words:** its title is "Delete <name>?" («¿Eliminar <name>?», Catalan and Valencian «Vols eliminar <name>?»), and the name is not repeated under it, except in a prep station's list of products that change station, where each row names the station they leave and the one they go to ("Downstairs bar prep → Kitchen"), as in the Move window. It leaves out what obviously goes with the thing, such as a zone's own settings, and says what a person may not expect, above all what changes for something else, such as dishes that will go to another prep station (owner, 28 Dec 2026 02:33: "when you delete the zone and everything about the zone stops working, that's kind of obvious. When you delete something that has unintended consequences, like changing the routing of dishes that were once prepared in a prep station and now go to a different one, that can be useful."; the zone is the first case, A2523). Windows built before that day keep their lists (owner, 28 Dec 2026 02:32: "Only the zone"); new and redrawn ones follow this. When it cannot be deleted, it says only why. When it can, it says "This can't be undone." («Esta acción no se puede deshacer.», Catalan «Aquesta acció no es pot desfer.», Valencian «Esta acció no es pot desfer.») in bold (owner, 2 Dec 2026, one-of-each spec, Round 11). Any other closing line goes just before that, in normal weight. The image library's "Delete this photo?" keeps its photo and name.
- **Owner decision:** frames `h2g` and `h2h` of `mockups/2026-12-09-check-your-times/`, approved 11 Dec 2026 ("Approve; yes to 9 (Recommended)", `20261211-1817-b-a1979-drawings.md`). The arrow is lane P's read 8 within that approval. Built in #5984.
- **Account settings is one window:** Edit swaps Your details' rows for the form under the same title and tabs, never in a second window, and Cancel and Save take the place of Close and Edit in the window's foot. A refused save's message sits in that foot, above the buttons; the privacy notice, where the venue has one, stays above the foot. The window's top edge, title and tabs stay in place when the tab changes or Edit opens; only the bottom edge moves. Changing tab with unsaved edits asks first. Its smaller forms, such as Change PIN, open in their own window with their own foot. (Frames `d2`, `d2b`, `d3` of `mockups/2026-12-11-a2010-account-section/`, owner, 11 Dec 2026; the unsaved-edits question, and the refusal in the foot, the watcher, 16 Dec 2026; built in #6169.)
- **After Reset this box is accepted (Dashboard):** the window keeps its title and says "The box is restarting. Setup will open when it is ready.", with no button. After a minute it says only "The box is taking longer than expected." («El servidor tarda más de lo previsto.»), with no link. The page goes on asking the box with no time limit, and Setup opens by itself; on the box's own screen the page with the setup address opens instead. On a phone or computer, Close appears after that minute, alone at the left of the foot, and closing ends the checks. The box's own screen never shows a button there. (No frame. The watcher, 27 Dec 2026 09:02, 09:42, 10:06 and 10:18; A2481, #7498; not an owner decision.)
- **Setting up an authenticator app:** directly under the sentence that asks for the app, one muted line: "No app yet? Google Authenticator: App Store · Google Play" («¿Aún no tienes una? Google Authenticator: App Store · Google Play»). Any authenticator app works, so no words say Google's is required. The two links stay together, on a line of their own where they do not fit, each at least 44 px tall. They open a new tab, because the key is lost if the page is left, and say so in their spoken names; they have no new-tab icon. A key lasts 15 minutes, and the time is not shown. On the Dashboard, a code sent after that gets the red line "This setup has expired." («Esta configuración ha caducado.») above the window's buttons, with no field marked; Cancel goes back to Account settings, where Set up on the Sign-in tab gives a new key. A wrong code before then is still the field's own error. Waitron Cloud has the same line wherever an app is set up, and allows the same 15 minutes (Cloud #1766); its live service keeps five until its own setting is changed. (The links: owner, 25 Dec 2026, 11:31, "we should link to Google Authenticator app on both app stores." The line as pictured, the Dashboard's 15 minutes and its expired sentence: owner, 25 Dec 2026, 14:49, "Yes, land both (Recommended)", `20261225-1448-b-7199-d773-authenticator.md`; #7199. Leaving out the icon is lane P's, not an owner decision.)
- **A till sheet's surface:** the surface colour (white, or dark in the dark theme), solid, with a 1px `--wt-color-border` line over its top and down its sides. A wide panel not joined to the bar, and a centred window, have the line on all four sides.
- **Grab bar and shadow:** a sheet that rises from the bottom has a grab bar at every width, 10px under its line (`--wt-menu-sheet-handle-gap`), and the till sheet shadow. A wide panel joined to the bar has that shadow and no grab bar. A wide panel placed by its button or row, and a centred window, have Shadow 2 and no grab bar.
- **Behind a till sheet:** the screen is frosted, not dimmed (Elevation & Depth, Frost). On a tablet or till, a sheet opened from the order column frosts that column only; the menu and the line between them stay clear, and the shadow of a sheet inside the column stops at that line. The reader-and-printer sheet opened from the centred Refund window frosts the whole screen.
- **What this covers:** every `wt-step-sheet`, every `wt-row-actions bottom-sheet`, the phone's Menu, and the three windows that rise from the bottom: clocking out, a manager's PIN where it rises, and a dish's options beside the order column. On a tablet or till, Finish, Handed over and Refund for an overpaid bill stay centred and frost the whole screen. There too, an approver's PIN window opened over a discount question is an ordinary window: centred in the order column, with the scrim over the whole screen.
- **Owner decision, a till sheet's look:** 9 Dec 2026; the drawings, 10 Dec 2026 (A1975). The three rising windows and the approver's PIN window: the watcher, 12 Dec 2026 ([receipts](docs/developers/design-decisions.md#pop-ups-sheets-and-dialogs)).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 1 (sheets are the till's only; panel continuous with the bar) and Round 11 (delete asks; Undo for unsaved); the last row, the header and the order column, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §3, §10) ([receipts](docs/developers/design-decisions.md#pop-ups-sheets-and-dialogs)).

### Tables and their filters

- **Use:** `wt-data-table` for every list and report: white rounded card, small grey headings, lines between rows, a bold Total row under a dark line. A column of numbers or money takes the table's `numeric: true` column option: heading and figures on the right, even-width digits (Products, Set menus and Menu Structure's Price; Orders' Total and Still owed; the Adjustment report, Invoices). Filters live in its Filters panel; each chosen one shows as a tag with ✕ and Clear all. A date filter is the one exception: `wt-date-range-filter`, its own chip at the front of the toolbar, naming the range and listing ready-made ranges and From / To; every other filter goes in the Filters panel, never beside it as a chip (`mockups/2026-12-02-report-tables/option-filters-A.png`). Hours is an exception: its "Only differences" switch stands above the list, because it is on when the page opens and people must see that days are left out. Every dashboard table shows its configured toolbar at every list size, including zero rows. Filters sits at the left, Search comes next, and the column chooser sits at the right; a phone list drawn one row per item drops the chooser (see List rows). The number of filters in use sits inside the Filters button, beside the funnel, in every table with the shared Filters button. Till one-choice filters: `choiceChip`.
- **While it scrolls:** when a table scrolls sideways, its ⋮ column stays in view at the right edge (owner, A155). A long Dashboard table keeps its toolbar and headings in view while its rows scroll (no owner decision recorded).
- **The Filters panel** opens beside the rows, at their left, when the table is at least 768 px wide, and over the full screen when it is narrower. A press outside does not close it (no owner decision recorded).
- **A report's figures:** a figure or table stands on its heading, column names and amounts, with no sentence beside it explaining how it was worked out (Do's and Don'ts).
- **Top sellers (Overview, Sales & takings):** its amounts are headed **Net** («Neto»), the category table's word for amounts before VAT (the watcher, 27 Dec 2026 13:55; A2527, #7533; not an owner decision).
- **By department (Overview, Sales & takings):** the department's name stays at the start while the table scrolls sideways, with a dividing line beside it only while there is more to scroll; the table's explanation is in the help bubble beside its heading.
- **Owner decision, By department:** 11 Dec 2026 ([receipts](docs/developers/design-decisions.md#tables-and-their-filters)).
- **Still to do (Overview, live restaurants):** under the date, one card like Overview's others, with one row for each thing the box knows is undone: Recovery pack, Tills (only if none was ever added; a retired one counts), Card payments, Email, Backups (only while no copy leaves the box), in this order, with a hairline between. Each row has a name, one or two sentences that say what does not work or is missing, and one outlined button. Only administrators see it. A row goes away by itself when it is done. Email shows while the box cannot send email, or else while the default department has no contact email; then it names the department, and **Add a contact email** («Añadir un correo de contacto») opens that department's Receipts tab. Card payments, Email and Backups also have **Dismiss** («Descartar») as a text button, which goes under the outlined button when both do not fit on one line. While there are tills in use and none has a receipt printer, the Email row says so in the same sentence, has no Dismiss, and comes back if it was dismissed; Dismiss returns as soon as a till has a receipt printer. Dismiss is for the whole restaurant, and the Undo bar follows it ("Reminder dismissed: Email" / «Recordatorio descartado: Correo»). The keyboard then goes to the next row's button, or to the page's heading. With no row left, or when the list cannot be read, there is no card and no error. It never offers a service.
- **Owner decision, Still to do:** the drawing of the card, its rows and Dismiss, 28 Dec 2026 (recorded 20:08), `~/waitron-campaign-p/designs/a2370-8/` `09`, `10`, `20`. Administrators only, and a retired till counts: the watcher and lane O, 29 Dec 2026 01:33 and 02:13. The Undo bar's words are lane D's, and where the keyboard goes is lane P's read; not owner decisions (A2370, #7742). No Dismiss on Email while no till has a receipt printer, and the dismissed row coming back: the watcher, 30 Dec 2026 14:30, from the owner's rule of 11 Dec 2026 that every receipt is printed or emailed. The contact email row and its button: lane O's plan. The sentences: lane O's plan and lane P's read. Dismiss going under the button: lane P's read. None of these is an owner decision (A2666).
- **Copy previous week (the Rota's Week)** (`1b`–`1d` of `~/waitron-campaign-p/designs/a2681/pictures/`): an outlined button before Publish week, above it on a phone. It shows only to somebody who can manage the rota, while the week is not published or being changed, has no shift in any area, and the week before has one. It copies every area's published shifts, or the draft's if none were published, on the same weekday at the same clock times, as a draft. While it copies, a spinner leads its label. A box under the week's controls has one line per person and reason, in name order, 4 px apart: "Not copied: Lucía Fernández, 7 – 9 Jan 2027 (on leave)"; "(area or staff role removed)" and "(hours do not fit that day)" («el horario no encaja ese día») with their dates; "(account disabled)" and "(invitation pending)" without. The hours line covers a time the clock change skips, a time that is not on a quarter hour, and a shift that no longer fits its day because the end of day moved. Shifts in a closed area are left out with no line. When nothing was copied and there is no reason to show, the box says "No shifts copied" («No se ha copiado ningún turno»). The box goes when anybody changes the week's shifts, the week is published, or the person leaves the week. Focus moves to the box, or to the week's title when there is none or when the week already has shifts.
- **Tips by person (Sales & takings):** Person first, staying at the start while the table scrolls sideways, then Tips, then one column per department in name order, with the hours small and grey under each amount. In a venue with one department, the columns are Person, Hours and Tips, with no Hours column when no row has hours; a venue with several shows the department's column, and no Hours column, even when only one of them has tips. No hours show under a tip given back on another day. "Not shared out" is the last row before Total. It has the same remembered column chooser as Tender by device: Hours, or any department, can be hidden; Person and Tips always show. Person stays first and the other columns can be moved. With only Person and Tips there is no chooser.
- **Tips by person, its warnings:** `wt-banner tone="warning"` between the heading and the table: one for missing clock times, and one for every department with no choice, or with tips from before its first day, a sentence each. The button is the banner's own action, left out for a person who may not use it. A venue with one department does not name it.
- **Tips by person, the days counted:** only trading days that have ended. Where a range runs past the last ended day, the heading adds the days counted, written as Formats' Week and date range, or as a Single day when only one is counted: "Tips by person · 19 – 25 Dec 2026". The running day alone shows "This business day has not ended." in the usual empty box, and only when it has tips. A range whose ended days have no tips, or that starts on the running day, shows neither heading nor box. A tip given back counts on the day it is given back, once that day has ended. Only a person who may export reports sees any of this, and nobody does until somebody has clocked in.
- **Owner decision, Tips by person:** 26 Dec 2026 13:42 and 13:43 (the drawings) and 21:38, "Only up to the end of the previous working period (ie yesterday)" (A793, #7377). Not owner decisions: a tip given back taken from the whole day's pool, the watcher, 19:05, and the day it counts on, 21:46; the chooser, the watcher, 19:59; the sentence about earlier tips and the words in the heading, lane P's.
- **Older sales from the old box (Sales & takings):** on the day on which an old box brought sales back, one sentence stands directly under the total of the money received and under Gross total, also in the download: "Includes older sales of €123.45 synced from the old box" («Incluye ventas antiguas por 123,45 € sincronizadas desde el servidor anterior»), in grey with the amount in bold. If what came back lowers the total it says "older changes of −€30.00" («cambios antiguos por −30,00 €»). Each sentence goes by its own amount, so the two can differ. It is absent when its amount is zero, and for a period. (The sentence: owner, 28 Dec 2026 14:07, an exception to "A report's figures", which have no sentence beside them, and to the Don't about small grey sentences. The words below zero, the other languages and the places: lane P, not an owner decision; A2458.)
- **Bills from before a switch or restore (Handover intervals):** Total is the whole bill, as on Orders, with any advance that has its own receipt included; the spreadsheet gives the same figure. Under How it ended, the ending and the answer below it share one width, 176 px (11 × `--wt-space-4`), at every screen width, and both wrap inside it (#7524; not an owner decision).
- **Payment differences (Handover intervals):** its heading is one level below "Bills from before a switch or restore", at the medium size, 24 px (`--wt-space-5`) under the bills table. The invoice number stays at the start while the table scrolls sideways, with the same dividing line only while the table is wider than its card. Old box always comes before New box, and the table has no column chooser, so neither can be hidden or moved. Up to 48 rem wide each box's column is 200 px (176 px of text, 11 × `--wt-space-4`, and its padding), so the start of the New box column shows at the faded right edge before scrolling; a longer heading, as in Spanish and Galician, may be cut there. Wider screens keep the table's ordinary widths (A2270, #6891; the held column, the order and the next column showing, the watcher, 22 Dec 2026 21:09; no chooser, the watcher, 23 Dec 2026 03:14; the heading and the width are the drawings').
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 12 (report table, filter tags) and Round 11 (date chip); 7 Dec 2026: tags and shared filters, the date as its own chip (which replaces Round 11's chips beside the date), and the toolbar at every table size; the Price columns, landed 7 Dec 2026 as the owner's Round 12 choice; 8 Dec 2026, the phone toolbar and the count inside Filters. Toolbar arrangement follows lane P's design read and the watcher's notes ([receipts](docs/developers/design-decisions.md#tables-and-their-filters)).
- **Orders, Closed by the box** («Cerradas por el servidor»): a switch in Filters under Only credited, each switch on a line of its own at every width. Its tag reads "Status: Closed by the box", and Clear all turns it off. While it is on, the dates are the business day that ended when the box closed the bill, not the day it opened: a bill closed on 26 Dec at 05:00 is under 25 Dec. The date choice's heading reads Closed («Cierre») in place of Opened, and its fields read From and To. With no dates chosen it reads "Previous business day" («Día de negocio anterior») and shows the last night that ended; dates already chosen, or Any date, stay. The rows are today's and show how each bill stands now. A bill closed on two nights is found on both. (Finding the bills in Orders: owner, 27 Dec 2026. The filter, for any dates: the watcher, 27 Dec 2026 00:52. What the dates mean and Previous business day: lane P. A2397, #7499.)

### Lines that add up

- **Use:** `wt-sum-lines` for a few labelled figures and their total on a card, in a window or in a
  pop-up. Labels and figures are in ink at body size and normal weight, the figures at the right edge
  in even-width digits, 8 px between rows, with no line between them. A 1 px line in the text colour
  runs unbroken above the total, whose label and figure are bold. A long label wraps; a figure stays
  on one line.
- **Small muted text under a label** says who changed that line and why. It never explains how a
  figure is worked out.
- **A line near or over a limit** has its label and figure in amber or red, the figure in medium
  weight. A date under a figure is small, at the right edge; a warning about the line runs the full
  width at body size. A list whose lines do not add up has no total.
- **An action on one line:** a line may have one link button after its label, for an action on that
  line alone. The row keeps the same spacing as the others. Two such lines, one after the other,
  stand 44 px apart, so that their press areas do not overlap.
- **Not for** a bill's totals (A bill's payments) or a table's Total row (Tables and their filters).

### Tabs, pick-one bar and on/off pills

- **Use:** `wt-tabs` for parts of a page holding different things; `wt-segmented-control` for the same things another way or one of a few, the chosen option filled with the text colour in every app; `togglePill` (`packages/ui/src/toggle-pill.ts`) for several at once: round pills, black with ✓ when on, pale grey with ✓ when on through another.
- **Device profiles on a phone:** up to 48 rem wide its editor draws the parts as `wt-disclosure` sections on one page, each opening and closing on its own, General open on entry, lines only between them and one Save row. A role's page in Access roles does the same with its four parts, all closed on entry, each closed one saying how many of its switches are on ("4 of 6 on"). Turning the phone sideways and back keeps the open ones open. Every other tabbed page keeps its tabs at every width.
- **A permission that needs another (Access roles)** stands under the one it needs, or the last of them, its switch starting where that one's words start. Under it, small and grey (`switchWithHint`), "Needs [names]" («Necesita [nombres]») names each needed one that is off in this role, and goes when all are on. Catalan, Valencian, Galician and Basque put each name between « ». No switch turns another on or off: a person's access roles add up, so a role with only the inner one is useful to somebody whose other role gives the rest. Safe mode's "Choose what to turn on" does link its switches. (Drawings `6b`–`6e`; owner, 30 Dec 2026 17:55, A2681, #7958.)
- **Exception:** `wt-choice-tile variant="pill"` is black with no ✓ when chosen. It is used for Move dishes' destinations, for the guest's How many are you?, for the tip on the guest's phone (`~/waitron-campaign-p/designs/a2789-2/pictures/` 02 and 12), and for Fix my hours' Rota pills, which fill in times rather than switch something on (frame `h2d` of `mockups/2026-12-09-check-your-times/`, approved 11 Dec 2026).
- **Exception:** a till sheet's question with two full-width answers (Eat here or take away?, Allergies?, Kitchen closed, This device's Starts on), and the guest's Any allergies?, uses side-by-side `wt-choice-tile`s, as `b3` frame 11 and `c3` frame 6 draw, not the pick-one bar (owner, 13 Dec 2026, #5909).
- **Exception:** the till's guest allergy group ("Allergic to" / «Alergia a») draws the 14 allergens with `allergenChoices` and `allergenGridStyles`, the buttons' edges lined up with the Who field and the note, and the window's contents 25 px from its edge at every width. Each button is at least 44 px tall, with the allergen's 22 px mark first and its name starting just after it. Names wrap only between whole words, pressed or not. Off is pale grey with no outline. On is filled in the text colour, with bold text and the ✓ at the end, about 16 px in, centred top to bottom. The mark and the ✓ stay at least 8 px from the button's rounded edge. The group draws two equal columns when they hold the longest word of every allergen name in bold beside its mark and ✓ at the current text size, and one column otherwise; at 390 px with standard text that means two columns, at the table and at the Counter, as frames 3 and 10 draw. Turning on Cereals containing gluten or Nuts opens its kinds directly under that allergen's row, indented, as pills with the ✓ at the start and the same pale-grey off look. At least one kind is required. After a failed press with none chosen, every kind button under that allergen has a red border and nothing is written (no sentence: owner, 28 Dec 2026 09:54; the borders: lane P, accepted by the watcher, 28 Dec 2026 14:40; #7703). Allergies in the Dashboard's booking window draws the same 14 buttons and asks for no cereals or nuts. The Dashboard product picker and the till's menu filter keep the outlined pill with the ✓ at the start. (Board a1 frames 3–4 of `mockups/2026-12-14-allergy-window/`, owner, 14 Dec 2026; the one-column rule and the restored margins, the watcher, 22:19 and 22:55 on 14 Dec 2026; built in #6072, the table's sheet in #6105, the Counter's in #6170.)
- **Exception:** Theme in the dashboard's account menu is three separate, equal, rounded buttons under its label, each with its icon (sun, moon, screen) before its word, drawn by `themeChoices` with `layout: "buttons"`. The chosen one has a pale fill, a 2 px teal outline and words in the text colour. The till's menu and the kitchen header keep the joined bar with the black choice. (Frame `d1` of `mockups/2026-12-11-a2010-account-section/`, owner, 11 Dec 2026; as a layout of the shared piece, the watcher, 16 Dec 2026; built in #6169.)
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 10 (pills changed to black by the owner the same afternoon); sections, 8 Dec 2026, and the build, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#tabs-pick-one-bar-and-onoff-pills)).

### Choosing one

- **Which control, by the question the setting asks:** a setting that turns one thing on or off is a `wt-switch` whose label names that thing, never a dropdown or joined buttons offering yes and no. A setting that picks one of a few named ways is the pick-one bar below. A dropdown (`wt-combobox`) is for a longer list, or one that grows with the venue's data (owner, 30 Nov 2026). Some older forms still offer a short choice as a dropdown.
- **Order of a dropdown's choices:** alphabetical in the page's language, unless they have an order of their own: one the venue set, a tree, dates or stages (no owner decision recorded).
- **Use:** a short fixed set (two to four options whose labels fit one row at 390 px in every language the app has) uses `wt-segmented-control`, the pick-one bar. Radios are used only when the options grow with the venue's data, sit one per row in a table, or carry their own field or long explanation under them: on the till as `wt-choice-tile` rows, on the dashboard through `renderRadioChoices` (`apps/dashboard/src/widgets/radio-choice-row.ts`), on the guest's menu as plain rows with the shared mark (`packages/ui/src/choice-control-row.ts`). An option that cannot be used is left out, never greyed, with four exceptions: on the Dashboard's Options list, a sold-out default stays checked but cannot be pressed, its radio keeping its dot, drawn in the muted text colour so it still reads as chosen; on the till's Pay, Items stays in its place, greyed, with its reason under the ways to pay (not an owner decision); on the till, a card reader taking a payment for another device stays in Hardware's and Pay's lists, greyed, with "busy" after its name; and on the guest's menu, when ordering is on, a variant, an extra or a set menu's dish with an excluded allergen, its own or in a required or already ticked extra, stays, greyed, with its reason, as does a variant, an option, an extra or a set menu's dish that is sold out or has nothing left to choose, and the other ticks are greyed at a list's maximum (not an owner decision). A new Options list starts with no Default radio selected (watcher, 17 Dec 2026 22:23, A2099, #6408; not an owner decision). A single fixed option is shown as text, not as a choice.
- **Exception:** the till's Language choice (You's Language page, the menu before sign-in and the kitchen ☰ menu) is the Dashboard's drop-down list, `wt-language-chooser`: a button with the current language and ⌄ that opens a list, one language to a row at least 44 px tall, a single line between rows, a tick and a pale fill on the chosen one. In a menu it is one row: the label at the left, the button at the right with the language's full name at every width, and the list ending where the button ends. On You's Language page the title is the label, and the list starts where the button starts. In the corner of a screen with no menu, the button shows the short code on a phone. Theme keeps the joined bar. (Owner, 22 Dec 2026, "A drop-down list", and on the built screens, 23 Dec 2026, "Land it when green (Recommended)"; #6873, C125-GL. The label's place, the full name and the alignment are lane P's reads, not an owner decision.)
- **Exception:** "When it needs approval", in a cancellation or discount reason, is the pick-one bar although its options carry fields: the chosen option's hint and then its fields sit under the bar.
- **A choice names what it will do now:** when someone pays part of a bill, except from its tip, the bar reads "Part payment | Separate receipt" («Pago parcial | Ticket propio»), or "Part payment | Separate invoice" («Factura propia») while that payment has full invoice details. It starts on Part payment for every payer, and shows no caption or required star; its name, "Receipt for this amount" («Ticket de este importe»), is spoken only. "Receipt instead" clears those details, changes the word back and leaves the choice selected. Pay, its confirmation and the An amount keypad always agree, and Paid uses the same words (owner, 12 Dec 2026 10:48; approved for landing 13 Dec 16:35, `20261212-2306-e-a1949-separate-invoice.md`, #5781; starting on Part payment with no caption, owner, 13 Dec 2026 16:17, `20261212-2130-l-a2011-pay-no-printer.md` Q2, A2031, #5960).
- **Width:** the print-or-email bar and Pay's Part payment bar are as wide as the fields around them, on every device (lane P's read of the drawings; not an owner decision).
- **Owner decision:** 8 Dec 2026, on lane P's survey of the till's and dashboard's choices; the approval exception, 10 Dec 2026 ([receipts](docs/developers/design-decisions.md#choosing-one)).

### Expand and collapse

- **Use:** `wt-disclosure` (`packages/ui-core/src/components/wt-disclosure.ts`). The whole heading row opens it; a thin chevron at the row's far end points down closed and up open; a summary line under the heading while closed. No `<details>`.
- **In a long form** the fields people change often stay in view and the rest folds. A closed section says what is set inside it, and marks a value that needs attention as a warning. In the rule profile windows a folding card's heading, closed line and fields start level with the other cards' headings. A section with an error opens by itself and stays open until it is fixed. A section does not remember being opened (no owner decision recorded).
- **The guest's menu:** the allergen and diet key is one closed line at the end of the menu, "Allergen and diet key" («Leyenda de alérgenos y dietas»), in the menu's heading font and without signs. It starts closed on each visit and always lists all 14 allergens and 6 diets. The page follows it as it opens, so the signs stand above the order bar, and stops if the guest scrolls. When larger text makes the key taller than the screen, its heading stays under the section strip and the guest scrolls to the last signs. The printed menu's key is always open. (Closed until pressed: owner, 28 Dec 2026, "Yes, as drawn (Recommended)"; the place, the words and the movement: lane P's read, not owner decisions.)
- **Exception:** a heading whose far end holds its own count or action ("2 dishes", "Serve all") puts the open-and-close mark at its left instead: a filled triangle, 6 px wide and 10 px high pointing right when closed, 10 px wide and 6 px high pointing down when open, beside the first line of the title when the title wraps. Done and every course draw the same triangle (`foldMarker`, `packages/ui-core/src/fold-marker.ts`), and their titles start at the same left edge (while sent dishes are ticked, an open course has its tick box there instead: Selection bar). On the order screen, Done and every sent course's name and state are small spaced capitals of one size, at rest and while dishes are ticked; counts ("2 dishes") stay in ordinary letters. A held course whose title does not fit on one line beside its ⋮, Fire and Serve all puts those three together on a row of their own under the title, at its right, at every width and in every language; a title that fits keeps them beside it. A held course with only ⋮ and Fire keeps them beside its title, which may take two lines. (The order screen's Done and its folded courses, A1984 boards `b1`, `b6`; the size is the boards' own drawing; the first-line placement, the watcher, 14 Dec 2026 23:20; one shared triangle at that fixed size, the watcher, 15 Dec 2026 00:35; the actions under a long title, the watcher, 15 Dec 2026 01:26, from the owner's rule that the phone and the wide till work the same way, not an owner decision on this placement; A1984, #6095, since the frames draw only one-line titles; the capitals and ordinary counts, the owner's `b1`, 9 Dec 2026, put in at rest by the watcher, 16 Dec 2026 16:07; the two-line held title, lane P, #6237.)
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 5; the exception, 9 Dec 2026, desk ([receipts](docs/developers/design-decisions.md#expand-and-collapse)).

### Status badges and count badges

- **Use:** `wt-lozenge` for a status word (soft tint, text in its meaning's colour, no border: grey, blue, green, amber, red by what it says); `wt-count-badge` for a number, except a kitchen column's count (Patterns, "The kitchen column heading").
- **The Rota's Month:** Published (green) or Draft (grey) stands over each week that has a rota, on its own line above the week's first day; a week without one has no badge. A published week being changed has Draft and, 8 px after it in grey, "Staff still see the published week" («El equipo sigue viendo la semana publicada»), which may wrap under the badge on a phone; the last line of the day box says the same. Only people who can manage the rota see the badges and that line. "N unfilled" is amber in the day, also outside the month; zero is left out of the day and of the day box, and a closed day shows no count. (Drawings `2b`–`2d`, owner, 30 Dec 2026 17:55, A2681, #7959.)
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 4; count badges kept separate was a call the owner left unchanged.

### Selection bar

- **Use:** `wt-selecting-header` (`packages/ui/src/components/wt-selecting-header.ts`): one line in the colour of a ticked row. From the left: Cancel in teal words, which only clears the ticks, the tick box for all without a word (or in a table's heading), the number, then the ordinary buttons, with Delete outlined in red at the right edge. On the dashboard it sticks over the table. What does not fit goes under ⋮ at the right edge, the last ordinary action first; Delete goes there with it, last, below a line. A single action never goes under ⋮. While an action under ⋮ runs, the turning circle takes the place of its dots. If the line is still too long, the word after the number is cut with "…", or left out where not even the dots fit; the number and ", 1 hidden" are never cut. Only then do a single button's words take more lines, and where only a few letters of large text would fit, that button takes a line of its own below, at the right edge. In Find a customer the bar opens at "0 selected", before anything is ticked. A tick belongs to a visit and the person its row is for: it stays through a new search, and the bar counts every tick, on screen or not. When a new search shows the same visit for somebody else, or under another phone, email or tax number, that row stands unticked. Cancel clears the ticks and closes the bar (#7239). On Waitron Cloud's backups, Select opens the bar at "0 selected" and Cancel closes it ([cloud.md](docs/design/cloud.md), "Backups in Waitron Cloud").
- **On the till's order screen** the bar takes the top line's place, N counts dishes, and the actions sit in the foot, filling its width. New dishes: the bin, Move (to another course) and "Send these 3 now". Sent dishes on an open table bill: "Cancel 3" («Cancelar 3»), red and outlined, first at the left (unlike the dashboard, where the red action is last), then Station; each starts from the width of its words and they share what is left of the foot. On a paid bill Cancel stands alone and fills the foot. Only what has not been served can be ticked: a served dish has no tick box, and of a part-served dish only the unserved portions count, on the button, in the window's heading and on the approval line. The ticks clear when the bill is paid or opened again, also from another till. (The watcher, 29 Dec 2026, 10:25, and lane P's reads; not owner decisions; A2421.) A screen reader hears "Cancel 3 dishes" («Cancelar 3 platos»). New and sent dishes are never ticked together. An action that one ticked dish cannot take is Unavailable (Buttons): a tap says why on the red line in the foot (Refusal line). An action changes every ticked dish or none.
- **Courses while sent dishes are ticked:** an open course has a tick box where its triangle was: ticked, empty, or a minus for part of it. The box speaks only for the course's unserved dishes, and a course with everything served has no box. A folded course keeps its triangle and has no box until it is opened. Serve all stays and serves the whole course. A course with a ticked dish stays open, also when a new dish is added; once all its dishes are served it moves into Done as usual.
- **Move to station for several dishes** names them under the heading, "Bravas × 2 · Croquettes" (Quantities and weights), has no Back, and marks a station only when every ticked dish is there.
- **Cancel for several dishes** opens the dish's own Cancel sheet (`till-cancel-sheet`) for every ticked dish. It is headed "Cancel 3 dishes" («Cancelar 3 platos»), names them under the heading as Move to station does, and has no Back. Its answers speak of them all, as far as they apply: "Not started yet" («Aún no se han empezado»), "Started, still charge" («Empezados, se cobran») and "Started, don't charge" («Empezados, no se cobran»), or "Take them off the bill" («Quitarlos de la cuenta») alone when none has gone to the kitchen. No line under an answer says what it does to the bill. The answers carry no amounts (owner, 27 Dec 2026, 21:40, A2361). One answer, one reason and one approval (PIN and approval steps, "Approval inside a sheet") cover every dish. With one dish ticked it is headed "Cancel Bravas". Over 100 rows (a folded row counts once; Station counts each portion), Cancel is Unavailable and a tap says "Too many dishes to cancel" («Demasiados platos para cancelar»). If the ticked dishes change first, the foot's red line says "The dishes changed before they could be cancelled." («Los platos han cambiado antes de que se pudieran cancelar.»), the ticks stay, and the window closes; one ticked dish keeps "The dish changed before it could be cancelled." On a paid bill, when the last paid dishes are ticked without a waiting free dish, nothing is cancelled: the window closes, the ticks stay, and the foot's red line says "This dish can only be cancelled together with the free dish." («Este plato solo se puede cancelar junto con el plato de invitación.»). (The watcher, 29 Dec 2026, 10:33; not an owner decision; A2421.)
- **Owner decision:** the pale line, on the dashboard and the till, 26 Dec 2026 23:02, "Yes, everywhere (Recommended)", with Cancel at the left, 25 Dec 2026 22:43 (it replaces the dark bar of Round 6, 2 Dec 2026); the cut word and a single button's lines, lane P's reads, 27 Dec 2026, not owner decisions (D780, #7286); till, the till spec §14.2 (frames `af` 3, `bi` 1); several sent dishes at once, 12 Dec 2026 12:05, "Yes, several at once"; the drawing without Discount, 16 Dec 2026 12:34, "Station and Cancel only" (`20261216-1213-n-till-order-9d-3.md`). The courses' boxes, Serve all staying and the named dishes are in the approved drawing, from lane P's read of it; the foot filled by one button is lane P's reading of the drawing's button rule (#6237). Cancel: frames `s2` and `s7-2`, approved 16 Dec 2026 with the drawing; the over-100 refusal and the changed-dishes sentence have no drawing (lane P, A2085 Cancel reads 1 and 2; #6311).

### Search and pick

- **Use:** search: `wt-input type="search" variant="outlined"` (white outlined box, magnifier, hint inside, ✕ to clear). Pick one or several: `wt-combobox`; closed, a multiple pick shows "Manager, Staff +1". A pop-up whose whole job is picking uses `tickList` (`packages/ui/src/tick-list.ts`).
- **Making a new item from a picker:** in a product's Category picker and an extras list's Product picker, the action that makes a new one comes first, above the matches, in the link colour with a plus and no line under it. It stays while the person types and then names what was typed, in quotation marks: New product “Cheese” («Nuevo producto «Queso»»). The window it opens has that name filled in. (Lane P's read, 30 Dec 2026, A2661, #7924; not an owner decision.)
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 7.

### Number entry

- **Use:** money and percentages: `wt-price-input` (two decimals once left; left in a form, right in a column). Dashboard counts: `wt-number-stepper`. Dashboard hours set in a form: the same field with `step="0.5"` and `h` after the number. − and + go to the next half hour, a decimal comma or point is accepted, other parts of an hour such as 37.75 can be typed, and the number takes the page language's decimal mark when the person leaves the field. Hours in a year are typed in `wt-price-input` with `fixed-unit` and `h`, without − and +, and group thousands as Counts does. Till counts, a guest's own order, and the number of people on a guest's Split equally (full width there): `wt-stepper`; the − n + row that sets how many of a dish is labelled "How many" / «Cuántos» / «Quants» (`adjust.quantity`), as on Cancel, Change dish, Discount and Undo served; the stepper on a dish's options sheet takes the dish's name instead. Cancel for a dish sold in a unit, Waitron's own or the venue's, has no such row and shows its amount alone, `1.25 kg`, with no label; an amount with no unit keeps "How many" (A2364; not an owner decision). Times: `wt-input type="time"`. Any amount typed on the till: `amountEntry` with the till keypad (`apps/till/src/widgets/till-amount-entry.ts`), 1 2 3 on top; the device keyboard never opens. The amount of a dish sold in one of Waitron's own units, and an extra's Portion on the Dashboard, is typed in whole grams for a price per kilogram and whole millilitres for a price per litre: `1250` with `g` for `1.25 kg`. A price per gram, milligram or millilitre keeps its unit, and a venue's own unit is typed as it is sold. The unit stands in grey after the number, inside the field: `amountEntry` on the till, `wt-price-input` with `fixed-unit` and no € on the Dashboard and on a guest's phone, which opens the phone's number keyboard. A dish's price keeps its own unit, `€90.00 / kg`; an extra's price is for its portion and shows no unit. An amount opened again shows what was typed. Digits only: `12.5`, `1.250` and 0 are refused with "The amount must be a whole number over 0." / "La cantidad debe ser un número entero mayor que 0.", the sentence for any typed unit without decimals, a venue's own included. Typing grams for a price per kilogram: owner, 24 Dec 2026 14:01, "ok"; the screens as built: owner, 25 Dec 2026 09:44, "Yes, land it (Recommended)" (`20261225-0623-a-7169-type-grams.md`; #7169). The details of the refusal and of a venue's own unit are not owner decisions (A2364).
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 8; bold keypad keys, 6 Dec 2026 (the till spec §14.2 Keypad line); "How many" everywhere, 13 Dec 2026 ("how many is fine", `20261213-1222-p-quantity-or-how-many.md`).
- **An amount typed alone on its screen (till):** the figure is large and centred in a teal-edged box
  (`amountEntry` with `centered`), its muted label above it, what belongs to it under it, then the
  keypad, at the foot. The keys stay where they are when an error under the amount comes or goes, and
  on **An amount** when an earlier card's result arrives. **An amount** and **Tip** at Pay,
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

### A code or temporary password from an email

- **Dashboard:** the emailed temporary password (12 capital letters and digits in three groups, like K7MQ-4XPD-9RTW, without 0, O, 1, I or L; small letters and missing hyphens are accepted) goes in the sign-in card's ordinary Password field; in the restaurant there is no code field. After "I've forgotten my password" the card keeps the email with Change, shows under the title, in muted text, "If there's a Waitron account for {email}, we'll send a temporary password." for every address, and never where to type it (owner, 28 Dec 2026 19:17: "that's obvious"). A box that cannot send email shows the red line instead, the same for every address: "This box cannot send email. The temporary password was not sent." («Este servidor no puede enviar correos. No se ha enviado la contraseña temporal.»); the card stays on the password step, with the email and every way to sign in (A2388, #7172; the watcher, 25 Dec 2026 06:02, not an owner decision). When the email can be sent, under Log in is a centred link "Send a new temporary password" («Enviar otra contraseña temporal»), pale and counting down ("… in 60s") until it can be pressed. A wrong or expired temporary password, including one that runs out before Save, gets the ordinary wrong-password refusal on the sign-in card. A sign-in with it opens the required change on the same card, with the email shown and no Change: an existing account gets **New password** (New password, Type it again, Save password); a new account gets **Set up your account** (New password and New PIN, each once, Set password); under the button, a centred Back returns to sign-in. The temporary password typed again as the new one is refused under New password in red: "This is the temporary password." («Esta es la contraseña temporal.») (the words, lane P's, 28 Dec 2026; not an owner decision). Account settings' code for a new email address is one ordinary filled field (`wt-input`), never separate boxes; a wrong or out-of-date code says "This code is incorrect or no longer valid." under it, and never which of the two. A Dashboard invitation link from before temporary passwords opens the ordinary sign-in card, with nothing said about the link; new invitations send six digits, typed in Password.
- **A refused login, on the Dashboard,** says only "The login failed.", whatever the cause, and marks no field; only an empty or malformed field is marked (owner, 30 Sep 2026, A153). A sign-in step's main button fills the card's width (no owner decision recorded).
- **Dashboard, from outside the restaurant** (A2407, #7411, #7575): it opens only while Remote access and Dashboard outside the venue are both on, on Cloud services. The password step asks only for Password. Log in with an ordinary password is always followed by a step of its own for the code, "Confirm it's you", the same for every email and every password, so that it never says which was right. Under its title, in muted text: "Enter the code from your authenticator app. If you have no app and your password is right, we’ll email you a code." («Introduce el código de tu aplicación de autenticación. Si no tienes ninguna y tu contraseña es correcta, te enviaremos un código por correo.») One field, "Code" («Código»), takes either, with "Use a recovery code" under it, then Back and Log in, and "Send a new code" («Enviar un código nuevo») centred below, counting down from 60 seconds. In recovery-code mode the muted line and "Send a new code" are left out, and the link says "Use a code from the app or an email". The email goes only to somebody whose password is right and who has no authenticator app. A box that cannot send email says to everybody "Enter the code from your authenticator app. This box cannot send a code by email." («Introduce el código de tu aplicación de autenticación. Este servidor no puede enviar un código por correo.») and shows no "Send a new code". A passkey needs no code, and Google is not offered. A refused login says "The login failed." on the code step, above Back and Log in, marks no field, empties the code and puts the cursor there. Back returns to the password, still typed. While the box answers, Log in, Save password or Log in with passkey shows its spinner. The right temporary password of somebody without the app opens New password at once, with no code; somebody with the app gives its code or a recovery code once, before New password. Saving logs the person in; only from outside. A refused Save returns to the sign-in card with Password empty and the cursor there, and "The login failed." "Send a new temporary password" is left out, with no countdown, until 11 minutes after the last request. After an ordinary login with a password and code, "Set up a passkey?" is offered once for that address; after a new password is saved it is always offered, also to somebody who skipped it before or already has one. An invitation is not accepted there. The foot shows no version number, and stays empty while the page does not yet know where it is. **Owner decision:** 26 Dec 2026, 13:13 and 13:56, logging in from outside; 28 Dec 2026: 00:41, a code by email; 02:30, the code as a step of its own; 10:09, the drawings; 10:11, a strong temporary password, changed at the first login; 19:17, the passkey offered again after a new password. The single code check and the hidden version number: the watcher, 26 Dec 2026 23:25. One email for a forgotten password: the watcher, 28 Dec 2026 01:12. The temporary password's length and groups: the watcher, 28 Dec 2026 10:11. The words, the 60 seconds and that the code step follows every password: lane P's or the watcher's, not owner decisions.
- **Till:** six boxes over the till's one keypad (frame `s4-till-code` for the boxes; the keys are the square ones with Clear, as in PIN and approval steps). It says "This code is incorrect or no longer valid." in the muted line's place; "Send a new code" counts down as the Dashboard's resend link does (PIN and approval steps, "Forgot PIN?"). The same step takes the six digits of an invitation (PIN and approval steps, "First PIN from an invitation").
- **The email that carries it** follows "Emails": the person is greeted, the code or temporary password is the main figure, when it runs out is directly below, then where to type it. A forgotten password's email does not say where: the Dashboard's address, where there is one, stands alone as a link (owner, 28 Dec 2026 19:17). The login code's email says "Enter it only at" and the restaurant's outside address, then, as its own paragraph: "If you were not logging in, somebody else used your password. Without this code, they cannot log in from outside the venue. Change your password in Account settings." («Si no estabas iniciando sesión, otra persona ha usado tu contraseña. Sin este código, no puede entrar desde fuera del local. Cambia tu contraseña en Configuración de la cuenta.») It never says that the email can be ignored (A2407, #7606; picture 4 of `~/waitron-campaign-p/designs/a2407-email-code/`).
- **Owner decision:** 11 Dec 2026, frames `d4` and `s4` (`2026-12-11-a2010-account-section-design.md` §6); the Dashboard's temporary password in place of a code, 14 Dec 2026 15:58 (spec §6), with `d4`'s card, fields and action, and old invitation links retired to ordinary sign-in (built in #6094); where the line about the email and the resend link sit, and the muted text, the watcher, 14 Dec 2026 17:09 and 19:54, inside that decision; built in #6040 ([receipts](docs/developers/design-decisions.md#a-code-or-temporary-password-from-an-email)).

### Focus ring

- **Use:** one ring on every screen, `--wt-focus-ring`: 2px of Waitron Teal, Sky on dark screens. It shows where the keyboard is: after Tab, an arrow or another navigation key, or when Enter or Space presses a control. A tap or click clears it, and typing in a field afterwards does not bring it back.
- **Fields:** an underlined field or dropdown shows its 2px line however it was reached, and the ring beside it when reached by keyboard. A boxed field whose border thickens on focus, such as a table's search box, shows that border alone, with no second ring round it, unless it is invalid; a boxed field whose border stays thin shows the ring. Leave 4px round a field inside a scrolling box, or the ring is cut off.
- **The × at the end of an order's row** (`removeX`: a dish's, an extra's, a discount's): the ring is drawn inside the button, because a phone's row can end at the screen's edge (lane P's read, not an owner decision; #7194).
- **Marks that are not focus:** an outline that says something is selected, in error, refused or pointed at stays after a tap or click; one drawn like the ring uses `--wt-state-outline`. Pressing a Rota count (unfilled, partly uncovered, not needed) outlines the shift it points at, one at a time, each press moving to the next. In Person, "unfilled" outlines the day's heading, or the day's button on a phone. The shift comes into view clear of the pinned column and the Publish bar. The outline goes when the person clicks elsewhere or changes the day or week. A day heading's outline is drawn inside its cell (A2672, #7931; not an owner decision).
- **Till keypad:** on a touch screen a tapped key keeps its resting border; under a mouse the border turns teal.
- **Headings:** a heading that takes focus only to place a keyboard user (an `h1`–`h3` with `tabindex="-1"`, such as after a successful Try again, the till's guest bill, My hours and the split-joined window) shows no ring, on every screen; it is not a control. In a bill's payments and Pay, the status line of a card payment being cancelled shows no ring either.
- **Fold-open headings:** on a touch screen a tapped heading keeps its resting background, white where the section paints its heading white; under a mouse it takes the hover tint, and the keyboard still gets the ring.
- **Owner decision:** the ring on underlined fields, 4 Dec 2026 (`2026-12-04-a1849-device-profiles-redesign-design.md` §8, F32); no ring after a tap, 11 Dec 2026 (A2001); the keypad, 12 Dec 2026; the marks that stay, the watcher, 11 Dec 2026; fold-open headings follow the same no-ring-after-a-tap decision (A1984); headings, the watcher, 14 Dec 2026 ([receipts](docs/developers/design-decisions.md#focus-ring)).

### Colour pickers

- **Use:** colours that mark things apart: `wt-colour-chooser`, 16 named colours in two columns, each saying what uses it, no custom colour. Brand and page colours: `colourValueField` (`apps/dashboard/src/widgets/color-field.ts`): square, code box, ✕ back to the default.
- **Owner decision:** 2 Dec 2026, one-of-each spec, Round 9.

### Top bar and title row

- **Use:** till: `wt-top-bar` (back as ‹ and a word, title in the centre, one outlined icon button at the right). The order screen's top is one line and nothing else: the title, centred, and ⋮ (the bill's menu, or the table's menu at a table with no bill, in the same outlined box with the same large dots) at the right, and a back arrow at the left, icon only, its name spoken ("Back to {place}", «Volver a {place}»). The arrow opens the counter's list, the table's room, or All zones for an order with no place yet and for a room this device does not show; on a device with one counter, an order with no place opens that counter. A paid counter order opened again from the counter's list has it too; the page straight after a payment keeps its own Back to {place}. A new order with dishes is parked and an empty one leaves nothing; dishes added to a sent order or a table stay on it, not sent. A refused save stays on the order with the red line. The arrow is off while a payment, a send or a table order's save is running. On a phone, the menu has the same arrow, at the same size, at the left of the menu's name, while the order has no dishes. With two or more bills the title ends in ⌄, which only picks a bill. At a table, a reopened bill's title ends in "· Reopened" («Reabierta»), after the table's name and, with two or more bills, the bill's, in the grey of the bill's name, until the bill is closed again: "Dining 1 · Reopened", "D5 · Bill 1 · Reopened ⌄". There is no blue note on the order. (The word and its place: lane P, 27 Dec 2026 20:35, not an owner decision; A2531.) On a Counter order the title has no ⌄. A till Back that returns to the Counter shows the Counter's name (Counter, «Mostrador», «Taulell») and speaks the full phrase ("Back to counter", «Volver al mostrador», «Torna al taulell»), on Station, Pass and My schedule, in every language. Menu Add and a dish's Options, sent or unsent, draw Back as the arrow alone, its name spoken and not shown, in place of × (watcher, 15 Dec 2026 06:05). An unsent dish's Options has nothing else in that bar. Dashboard: `titleRowStyles` (`apps/dashboard/src/widgets/title-row.ts`): the page's h1 at the left, its main action, or a ⋮ with its rare ones, at the right.
- **Owner decision:** till, 26 Nov 2026, the till spec §14.2; the order screen, 9 Dec 2026 (`2026-12-09-phone-order-screen-quieter-design.md` §1); the Counter's, 9 Dec 2026, A1988 §4.1, and 13 Dec 2026, A2043; Back named after the Counter, as Station and Pass were built (#4934) and the watcher extended to My schedule, 14 Dec 2026 (#6012); the order's back arrow, on a table's order too, and in the phone's empty menu, 27 Dec 2026 16:10, "Yes, as drawn (Recommended)" (A2519, #7550); All zones for a room this device does not show, the counter's name on a device with one counter, the arrow off while a table order saves and the page after a payment, the watcher, 27 Dec 2026, not owner decisions; dashboard, approved page by page (Card readers, 4 Dec 2026; Printers, `2026-12-01-printers-page-design.md`); no general rule recorded ([receipts](docs/developers/design-decisions.md#top-bar-and-title-row)).

- **A title that may wrap** (the seat dialog, Name this bill, the refund panel, Station, Pass, Close without paying; `wt-top-bar`'s `wrap-heading`): the title stays centred and wraps, balanced across its lines, rather than crowd the back button. Each side keeps room for the ‹ and about 64 px of label, so a short one such as "Cuenta 1" or "Compte 1" is whole; a longer one is cut with "…", except on the refund panel (`keep-back`), where each side widens to the Back label, up to about a third of the bar, the title wraps to make room and stays centred, and a label of several words may wrap; only a label too long for that is cut (lane P's read of A2118, #6488; not an owner decision). The bar grows to fit, with a small space (`space-1`) above and below.
- **Decision:** the watcher, 14 Dec 2026 03:48 and 04:30 (#5992), not the owner.
- **Larger text** (every till `wt-top-bar` without `wrap-heading`, except the order screen's): in a bar narrower than 18.7 lines of its title (`18.7lh`: under 337 px at normal text, 431 px at 125% and 130%, 673 px at 200%, so every phone held sideways at 200%), a title or subtitle too long for one line wraps onto balanced lines instead of ending in "…". Back and the action stay level in the bar's usual 56 px top row and the bar grows downward; on a phone held sideways at 200% with a subtitle, that puts Back about 9 px higher, and the keypad's last row may need scrolling. The title is centred between Back and the action, not on the screen. A bar narrower than 337 px wraps even at normal text: a 320 px phone, or a narrow panel on a wide till. A wider bar keeps a long title on one line ending in "…", which at 125% and 130% includes screens from 431 px (such as a 440 px phone). The order screen's top stays one line at every size (`single-line`), its name ending in "…", and so does the top of a reopened bill's own screen, where a long place is cut and the day never is. On a reopened bill the bill's name is cut first; when there is room for no more than about a letter of it, it goes completely, with its dot, and only then is the table's name cut. "Reopened" and the ⌄ are never cut, and a screen reader always hears all the names. The dot before a reopened bill's name is grey, like that name, because it goes with it; on any other bill it is bold, like the table's name. On any other bill with ⌄, only the bill's name is cut. (Lane P's reads of A2531, 28 Dec 2026, not an owner decision.)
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

### Drag, and the box's plain pages

- **Use:** every drag: `packages/ui/src/components/wt-drag-copy.ts`. Every plain page the box serves: `renderBoxPage` (`apps/server/src/guide-pages.ts`), a white card with the logo in its header.
- **Owner decision:** 2 Dec 2026, `docs/superpowers/specs/2026-12-02-one-drag-look-design.md`; one-of-each spec, Round 13; the one teal button, the same day's drawing (`pB-recovery-*`), called Try again since 28 Dec 2026. The other button rules: lane P's read and the watcher, 15 Dec 2026 23:32 and 23:37, not an owner decision (A2074, #6160).

## Current drawings

Build each screen from the frames in its entry, with the spec section beside them; where an entry
names a later change, the later words win over the picture. "Where buttons stand" (Patterns) wins over
every drawing approved before 2 Jan 2027; the entries it is known to change say so. The entries stand in the files of "Which file holds a screen", at the top. Mock-ups are never committed, so the
frames live outside the repository. Below, `mockups/` is `~/waitron-campaign-shared/mockups/`,
`till/` is `mockups/2026-11-26-till-handheld-redesign/`, `shots/` is the main checkout's
`~/workspace/repos/waitron/.impeccable/shots/`, specs are in `docs/superpowers/specs/`, and desk
files are the owner's answers, each named by its file name alone: look for it under
`~/waitron-campaign-shared/desk/` and `~/waitron-campaign-shared/archive/`. "Set aside" names an older drawing that no
longer counts. The desk files, the owner's words and the pull requests behind
these approvals are in [design-decisions.md](docs/developers/design-decisions.md). A screen with no entry: see the last part, "Screens with no approved drawing".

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

- **Every till sheet's surface, how it comes in, and the screen behind it:** `mockups/2026-12-09-calmer-phone-till/` `m2b`, `m2e`, `m3a`–`m3f`. Approved 10 Dec. They win over every older picture in the till files that draws a sheet over a dark layer, and over the round 1 sheet in "Shared pieces on every screen"; that picture keeps its contents and layout. Rules: Patterns, "Pop-ups, sheets and dialogs"; Motion.
- **A refused action:** `mockups/2026-12-13-one-error-look/` `e1b` (a wrong PIN), `e3` (the red line on a form), `t-r2-…-line` (the order screen), `t-r4-…-line` and `t-r5-…-line` (a till window and sheet). Spec: `2026-12-13-a2037-one-look-per-error-design.md`. Approved 13 Dec. Rules: Patterns, "Refusal line". Later words win: 12px from the line to the buttons, where `t-r4` draws 36 and `t-r5` about 22, and weight 600, where the frames draw 700. `t-r5`'s Close Bill 1 sheet is not a screen; Close without paying draws its line. Still current from `mockups/2026-12-09-refusal-look/` (approved 9 Dec): `r1` (Pay faded), `r6` and `r7` (the plain pop-up), `r8` and `r8b` for the foot buttons' fit, and the floating box where there are no buttons, `r7b`, `r9`, `r10`, `r14` and `r16`.
- **Form fields:** `mockups/2026-11-29-field-look/1-underlines.png` column b, `2-fill-variants.png` variant 3. Spec: `2026-11-29-field-look-design.md`. Approved 29 Nov.

### Screens with no approved drawing

Setup's master-key pages, the rota page and the staff list (except what
"Team pages, seven additions" in [dashboard.md](docs/design/dashboard.md) draws), and
any other screen with no entry here or in the files above: the screen as built on `main` is its current design. A
change to how it looks gets a drawing approved by the owner first. Owner, 7 Dec 2026 ([receipts](docs/developers/design-decisions.md#screens-with-no-approved-drawing)).

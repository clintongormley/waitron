# Period editor in cards (A1712)

The owner reviewed the period editor on 30 November 2026 and found it "a wall of fields". An
Impeccable critique scored it 22 out of 40. Every field is the same full-width 56px box with the
same 16px gap. The "Last orders" and "Open in" headings use the same size and weight as the values
in the fields. "Open in" sits below the fold, under the Cancel/Save bar. The critique is saved at
`.impeccable/critique/2026-11-30T18-09-27Z__ue-service-src-dashboard-period-dialog-ts-f971156e.md`
in the main checkout.

The owner then chose each point below in this session, one at a time, against the mock-up. This
spec replaces §4.9 of [the seasons and periods design](2026-11-29-seasons-and-periods-design.md)
for the editor. That design's choices for the Periods **list** stand, including its four chips.

**Frames:** `~/waitron-campaign-shared/mockups/2026-11-30-period-editor/`. The folder holds
`period-editor.html` and twelve PNGs named `e-<desktop|390>-<closed|open|mixed>-<light|dark>.png`:

- **closed:** every station takes orders until the period ends.
- **open:** Last orders opened, with Kitchen changed.
- **mixed:** folded, with stations that differ.

The frame's grey sidebar is a stand-in for the dashboard's own.

**Code:** `packages/venue-service/src/dashboard/period-dialog.ts`, the same editor in both of its
uses: the Periods page (`page: true`) and the Calendar painters' pop-up.

## 1. Decisions

The owner's own words are quoted where they decided the point.

1. **Group the form into three cards**, using the house pattern "Lay out a long form in a dialog as
   cards" in `docs/developers/design-system.md`. The page and the pop-up both use it.
2. **First card: Name with the colour beside it, then Floor plan.** The owner was "tempted to put
   it with menus, but i think it is ok where it is".
3. **Colour is a small swatch button beside Name**: "small swatch button definitely". It opens the
   same panel of colour tiles that the Colour field opens today. This needs a compact form of
   `wt-colour-chooser`; build it in the shared component, not in this screen.
4. **Second card, "Menus": Customer menu, then Staff-only menus.**
   - **Remove the "Includes Drinks" line under Customer menu.** The field shows only the menu's
     name: "this could get lengthy, i'd keep it to just the menu name".
   - **Staff-only menus' hint (its placeholder) reads "Menus only staff can order from".** The
     owner chose the shorter of two versions.
5. **Third card, "Last orders", folds.**
   - It is a `wt-disclosure card`, closed when editing a period.
   - Its rows are compact: the station name on the left, a smaller dropdown on the right. The owner
     chose folded-by-default and compact rows.
   - When adding a period, it is open. That follows the house rule for folds (the product editor's
     Details is open when creating).
   - A validation error inside it opens it, as the fold rules require.
6. **The folded line reads:**
   - all stations the same, at the end: "Every station takes orders until the period ends";
   - all the same, at another time: "Every station takes orders until 15 minutes before the end";
   - stations differ: "Kitchen: takes orders until 30 minutes before the end · Downstairs bar
     prep: until the period ends".

   The owner rejected "Every station: at the end" as "not terribly meaningful". Of the two
   wordings then offered, "takes orders…" and the owner's own "closes at period end", the owner
   chose "takes orders…".
7. **No end times anywhere on the form.** The dropdown choices keep today's wording ("At the end",
   "15 minutes before the end", "1 hour after the end"). Quote: "it doesn't really matter when it
   ends, you still need similar buffers".
8. **Remove "Open in" from the editor.** Quote: "i'm not sure it's worth listing them all here".
   - The Periods list already shows the same chips on each row, linking to each season's and
     special day's hours.
   - The editor shows only the department's name under the title.
9. **The form stops at `--wt-form-max-width` and is anchored left**, on the page as in the pop-up.
   Today the page form runs 1,060px wide at a 1,440px window.
10. **A help bubble beside "Last orders"**: a `wt-help-tooltip` with `mode="help-mode"`. The owner
    approved this text:

    > When each prep station stops taking new orders in this period. Only stations that this
    > period's menus send dishes to are listed.

    Its guide link goes to the `periods` section through `guideHref("periods")`. The station list
    changes as the menus change, which is why the second sentence is there.
11. **The painters' pop-up opens at the standard editor width**, not `size="compact"`
    (`period-dialog.ts`, the `wt-modal` near the end of `render`). The design system keeps compact
    for confirmations.

## 2. How it looks

Each line names the frame it comes from. Every colour, space, radius and size comes from a `--wt-*`
token.

### Above the cards (all frames)

- **Breadcrumb:** "Periods ›", as today.
- **Title:** the period's name in the page-title role, as today. In the pop-up, the modal's own
  heading.
- **Department line:** directly under the title, one line in `--wt-font-size-md` muted text naming
  the period's department ("Restaurant"). No label and no link. When adding with a choice of
  departments, the Department field takes its place at the top of the first card, and this line is
  absent.
- **Gap:** `--wt-space-5` from the department line to the first card.

### Cards (all frames)

- **Frame:** each card is `wt-card raised`, or `wt-disclosure card` for Last orders:
  - `--wt-radius-lg` corners, a 1px `--wt-color-border` line and `--wt-shadow-1`;
  - `--wt-space-4` padding;
  - `--wt-space-4` between fields inside a card.
- **Spacing between sections:** `--wt-space-5` between one card and the next section. A group label
  sits `--wt-space-2` above its card.

### First card (all frames)

- **Swatch button:** a square button the height of the Name field (56px), to the Name field's left,
  with `--wt-space-2` between them.
  - It is drawn like the field chrome around it, on the card's surface with a 1px border and
    `--wt-radius-sm`.
  - At its centre is a 28px square of the chosen colour with `--wt-radius-sm` corners.
  - A small muted chevron sits in its bottom-right corner.
  - **Accessible name:** "Colour: Purple".
- **Name** fills the rest of the row and keeps its required mark.
- **Floor plan** sits below at full card width, with the shared inherited cue ("↳ Standard",
  muted) as today.
- **No group label** above this card, as the product editor's first card has none.

### Menus card (all frames)

- **Group label "MENUS"** above the card, in the group-label role: `--wt-font-size-sm`, bold,
  uppercase, muted.
- **Customer menu:** a full-width dropdown showing only the menu's name.
- **Staff-only menus:** a full-width dropdown. While empty, it shows the hint "Menus only staff can
  order from".

### Last orders card

- **No group label above it.** Its heading is the fold's own bold name, "Last orders", with the
  fold's muted chevron beside it: pointing right when closed, down when open.
- **Help "?":** at the right end of the heading row. It shows only while help is on.
- **Closed** (`e-*-closed-*`, `e-*-mixed-*`): under the heading, the summary from decision 6.
  - In the mixed form, each station's name and its colon are muted and the value is in normal ink.
    Entries are joined by " · " and follow the rows' order.
  - The mixed frame lists Kitchen first; list order wins over the frame.
- **Open** (`e-*-open-*`): one row per station, at least 44px tall.
  - The station's name is on the left in `--wt-font-size-md`.
  - A compact dropdown is on the right, 44px tall, about 17rem wide, with the field fill and
    underline of the full fields. The changed row's value is drawn in the field's normal changed
    state.
  - Rows are divided by a `--wt-color-border` hairline, none above the first.
  - Below the last row, "Prep stations" is a link at the right, as today's link beside the heading.
  - The compact dropdown is a compact form of the shared dropdown (`wt-combobox`), built there, not
    in this screen.
- **At 390px** (`e-390-open-*`): the dropdown drops under the station's name and takes the row's
  full width.

### Footer

- Unchanged: Cancel at the left, Save at the right.
- Save is quiet until something changes, then takes its own colour (`e-desktop-open-light.png`).

## 3. Words

The Spanish column holds proposals for the lane to settle with the existing strings.

| Where | English | Spanish (proposed) |
| --- | --- | --- |
| Folded, all at the end | Every station takes orders until the period ends | Todas las estaciones aceptan pedidos hasta que termina el periodo |
| Folded, all the same | Every station takes orders until {offset} | Todas las estaciones aceptan pedidos hasta {offset} |
| Folded, first of several | {station}: takes orders until {offset} | {station}: acepta pedidos hasta {offset} |
| Folded, each later one | {station}: until {offset} | {station}: hasta {offset} |
| Offset at the end, in the folded line | the period ends | que termina el periodo |
| Staff-only menus hint | Menus only staff can order from | Cartas que solo pide el personal |
| Help bubble | (decision 10) | the same in Spanish |
| Swatch button's name | Colour: {colour} | Color: {colour} |

Strings that go:

- `period.includes`;
- the editor's use of "Open in"/"Abierto en". The list keeps its column.

## 4. Behaviour kept

- The station list still follows the chosen menus.
- Errors still land beside their fields.
- Save stays quiet until the draft changes.
- The unsaved-changes guard is unchanged.
- "Could not load Last orders." keeps its place inside the Last orders card. That place forces the
  fold open, as an error does.

## 5. Guides

Update `apps/server/src/guide/en/opening-hours.md` and its Spanish twin, in the section
`{#periods}`:

- The **Last orders** paragraph says the section is folded and opens to one row per station.
- Leave unchanged any sentence about the list's **Open in** column.

## 6. Checks for the build

- **Field order:** update the editor's field-order test. Keep its assertions about which fields
  exist; change only the order and grouping.
- **Fold:** closed on edit, open on add, opened by an error.
- **Summary:** the three wordings in both languages.
- **Compact primitives:** each new compact form of `wt-colour-chooser` and `wt-combobox` gets the
  two tests a new primitive needs: a token-painting test, and an axe test in both themes.
- **Compare against the frames:** the built page and pop-up at desktop and 390px, light and dark,
  beside the frames, then the Impeccable finish review against them, as for other designed screens.

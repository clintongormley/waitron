# A1624: the till's menu names itself and says which period is on

**Status: written 2026-11-29 for the watcher's approval.** Lane C. Design:
[the menu-and-period spec](../specs/2026-11-27-till-menu-period-dropdown-design.md) §2–§5 (owner,
2026-11-27), inside the
[till redesign](../specs/2026-11-26-till-handheld-redesign-design.md) §5 and §14.4. Its §6, removing
Keep open, is A1626, a separate build, not this plan. The server half is on main already (#4637,
`5bf6f6accb`). This builds after #4631 (10b) lands, in the same files. Till line numbers are lane
C's 11a branch at `04ab66f6f3` (main plus 10b plus 11a), and server lines are main at `2c38bd0f4c`.

**When it lands.** At the top of the menu there is always a box with the menu's name, such as
**Bar menu**, even when it is the only menu on. On a phone it sits in the menu that slides up over
the order, and on a till it sits at the top of the menu column. When no menu is on, the box reads
**No menu on**. Tapping the box drops a panel down from it. The panel says **Now: Bar until 13:00**
and **Next: Lunch 13:00 to 16:30**, so a waiter can see why the Lunch menu is not there yet. Under
that are the menus on now. With two or more, each says who it is for ("For guests", "For staff"),
and one tap switches menu. The floor does not change.

## What the server already sends

`GET /api/menu-state` and the offers read carry `service` (`packages/shared/src/menu-document/menu-document-types.ts:469–484`). **Now** comes from
`periodName`, with `keepOpen.endsAt` as its end while `keepOpen.running` is true. **Next** is the new
`nextPeriod: { name, startsAt, endsAt }` (`:461`, `:475`). It is optional in the till's type, so the
till reads a missing value as "no next period". The times are the timetable's local clock times as text ("19:00"),
the same as `endsAt` (`packages/venue-service/src/menu-timetable.ts:301–304`, `:354–361`). Between
periods and after the last one, `open` is false (`:347`). `nextPeriod` is the next run later that
business day, and null after the last. When the box cannot read its clock, `open` is true with no
period name and no Next (`:290–295`). A zone with no department sends `open: false` and nothing
else (`packages/venue-service/src/operations.ts:1053–1063`).

| `service`                                        | Now                       | Next                       |
| ------------------------------------------------ | ------------------------- | -------------------------- |
| `open`, `periodName` "Bar", running, ends 13:00  | **Bar** until 13:00       | from `nextPeriod`, or none |
| `open: false`                                    | **Closed** no period on   | from `nextPeriod`, or none |
| `open`, no `periodName` (unreadable clock)       | **Open** (question 2)     | none                       |

## Frames (`~/waitron-campaign-shared/mockups/2026-11-27-period-line/period-line-light.html`, `-dark.html`)

Built from phones 1, 2 and 3 only, never from `build-v1.sh`. The figures below were measured in
headless Chromium from the HTML (`getBoundingClientRect`, 2026-11-29), not from the PNGs.

- **Box**, `.mpick`, 366 by 44 at 12 from each side of a 390 phone, 8 under the sheet's handle, and
  10 above search. Today's 10b draws an 8 gap (`.menu-tools`, `apps/till/src/widgets/menu-browser.ts:148–156`), which becomes
  `calc(var(--wt-space-2) + var(--wt-space-1) / 2)`. It is outlined, `--wt-radius-md`, on
  `--wt-color-surface`, and padded `--wt-space-3` at the start and 10 at the end. The name is 17
  bold (`calc(var(--wt-font-size-lg) - var(--wt-field-line-width))`). `chevron-down` is 20 at the
  end, with no count and no second line. The box is drawn as the bill box is
  (`apps/till/src/screens/table-bill-controls.ts:103–199`, styles `:256–264`). That is `wt-row-actions`
  with `opens-below` and the trigger styled through `::part(trigger)`.
- **Open box**, `.mpick.open`: a 1px `--wt-color-primary` ring outside the border, and the chevron
  turned up by `rotate(180deg)`, as `packages/ui/src/components/wt-sheet.ts:40–46` turns its own. There is
  no `chevron-up` icon, and none is added.
- **Panel**, `.mdrop`: the same width as the box (366), **8 under it** (`--wt-space-2`), corners
  `calc(var(--wt-radius-md) + var(--wt-space-1))`, `--wt-color-surface`, a 1px border and
  `--wt-shadow-2`. It is the `wt-row-actions` popup, styled through `::part(popup)` with no padding.
- **Now and Next**, `.when`: padded 14 / 16 / 12 (`calc(--wt-space-3 + --wt-space-1/2)`,
  `--wt-space-4`, `--wt-space-3`). It is a grid with a 52 label column, the labels 13 semibold muted
  (`calc(var(--wt-font-size-sm) + var(--wt-field-line-width))`). Values are 15, with the name bold
  and the times muted, and 6 between the rows. A screen reader reads it as a `<dl>`.
- **Menu rows**, `.mr`: each 56 tall (`--wt-field-height`), padded 16 at the sides, with a line
  above each row. A 22 column holds a teal `check` on the selected row, which sits on
  `--wt-color-surface-lifted`. The name is 17 semibold. "For guests" or "For staff" (13, muted)
  shows under it only when there are two or more rows. Each row is a `menuitemradio` inside a
  `role="menu"` named "Menu" ("Carta"), as the bill rows are.
- **Scrim**, `.scrim2`: `--wt-color-scrim` (the frame's 42% against the token's 40%) over
  everything below the box's row. That runs from 6 under the box down to the sheet's foot, edge to
  edge, so it covers the Order button too. The box is left uncovered. On a till it covers the menu
  column only (redesign frame `m`, `.menu`).
- **What goes, because the frames drop it.** Today's `wt-combobox` list
  (`apps/till/src/widgets/menu-switcher.ts:58–69`) goes, and so does the rule that draws nothing for one
  menu (`:56`). In the phone sheet's header, the line "{department} is closed: no period is running"
  (`[data-service-closed]`, `apps/till/src/screens/till-table-order-screen.ts:3170–3172` through
  `apps/till/src/widgets/service-period.ts:56–59`) also goes. "No menu on" and the panel's "Closed" now say it. This is the
  watcher's 2026-11-28 00:13 "until A1624/A1626 replace it". The closed-zone line
  (`[data-zone-closed]`) stays, because it belongs to A1626.

## The change

1. **Shared piece, `packages/ui`.** `wt-row-actions` gains a reflected `fit-trigger` attribute.
   When it is set, an anchored popup is exactly as wide as its trigger, measured where the popup is
   placed (`positionPopup`, `packages/ui/src/components/wt-row-actions.ts:378–431`), so it stays
   that width when the window resizes. Today the popup is `max-content` with a minimum (`:101–119`),
   which is not the box's width. Lane C builds it, as it built 10-0. It falls under `ui`'s mutation
   floor of 90.
2. **`till-menu-switcher` is rewritten in place** (`widgets/menu-switcher.ts`). The name stays, so
   the screens' queries stay too. It takes `menus`, `selectedId` and a new `service`, and it is
   always drawn. The closed box reads the selected menu's name. While menus are on but none is
   chosen yet, it reads today's placeholder "Menu" ("Carta"). With no orderable menu, it reads "No
   menu on". The list and its order are still `orderableMenus`
   (`apps/till/src/menu-filter.ts:126–130`). A tap on another row sends today's `menu-selected` and closes
   the panel. A tap on the selected row only closes it. The box's name for a screen reader is
   "Menu: Bar menu". A new file, `state/menu-period.ts`, turns `service` into the Now and Next rows
   of the table above, so the switcher holds no time logic.
3. **Menus kept on from an ended period.** The spec says such a menu "stays listed as the till
   offers it today". Today the picker does **not** list it. The server marks it `orderable: false`
   (`operations.ts:1088–1093`, `menu-timetable.ts:365–367`), and `orderableMenus` drops it. Its
   period name is used only for the "{period} has ended" question when a dish is sent late
   (`state/zone-offer-index.ts:59–63`, `state/late-send.ts:19–34`). The plan keeps it that way: it is
   not listed, and that question is unchanged.
4. **Where it is mounted.** The table screen: `#menuBrowser` (`till-table-order-screen.ts:3007`,
   `:3040–3046`) slots the switcher every time, not only for two or more menus. Counter does the
   same (`apps/till/src/screens/till-counter-screen.ts:311`, `:333–341`). `till-menu-browser`
   keeps `hasMenuPicker`'s meaning, "more than one menu to choose from", which still drives its
   wait for a choice (`menu-browser.ts:291–293`). Its head draws a slotted switcher whenever one is
   slotted (`:893`, `:896–900`). When no menu is on, the screens do not draw the browser today
   (`till-table-order-screen.ts:4414–4417`, `till-counter-screen.ts:301–312`). They draw the switcher on
   its own in its place, above the "Last orders have ended" line where that shows. A small
   `menuSwitcher(...)` template in `menu-switcher.ts` keeps the table screen inside its line limit
   (7,460 of 7,500, `scripts/product-file-size-limits.json:34`).
5. **Scrim.** While `wt-row-actions-toggle` says the panel is open (`wt-row-actions.ts:290–296`),
   the screen draws the scrim in the menu area. On a phone that is the sheet, in
   `apps/till/src/screens/table-menu-sheet.ts`. On a till it is the menu column, and on Counter it is
   its `.menu-column`. The scrim is placed from the box's row down. A tap on it lands outside the
   popover, which closes the popover by itself, and the scrim stops that tap reaching a tile. Trap:
   the sheet's body is `container-type: size` (`table-menu-sheet.ts:61`), which makes it the
   reference box for any `position: fixed` element inside it. So the scrim is placed against the
   sheet, not with `fixed` inside the body.
6. **The poll compares Next.** A new `serviceMoved(next, current)` in `state/menu-state-poll.ts`, next
   to `keepOpenMoved` (`:5–15`), compares what the two copies in `till-app.ts` compare today
   (`:6520–6526`, `:6550–6556`), plus `nextPeriod`'s name, start and end (missing counts as null).
   Both copies call it, so `till-app.ts` gets shorter. A change to only a later period's hours then
   reloads the offers, and the panel's Next follows.
7. **Wording**, `apps/till/src/i18n/strings.ts`: "No menu on" / "Ninguna carta"; "Now" / "Ahora";
   "Next" / "Después"; "until {time}" / "hasta las {time}"; "{start} to {end}" / "de {start} a
   {end}"; "Closed" / "Cerrado"; "no period on" / "ningún periodo en curso"; "For guests" / "Para
   clientes"; "For staff" / "Para el personal". "Open" reuses `service.open`.
8. **Guide.** The sentence at `apps/server/src/guide/en/table-service.md:629` ("Tap the menu's name
   above **Search the menu** to switch…") and its Spanish twin at `es/table-service.md:671` become:
   "Tap the menu's name at the top of the menu to see which period is on now and which comes next,
   and to switch between the menus on now; a menu that is not listed belongs to a period that is
   not on." The design-system paragraph about the menu sheet (`docs/developers/design-system.md:1351–1355`)
   is updated to match.

## Tests (each must fail if the behaviour is deleted)

- `apps/till/src/state/menu-period.test.ts` (new): every row of spec §3's table (Bar then Lunch
  straight after; Lunch then a gap before Dinner; the day's last period, with no Next; between
  periods, "Closed" and Dinner), plus after the last period, an unreadable clock, a missing
  `nextPeriod`, and a zone closed during a run (Now still Lunch). Each checks the exact name and
  times.
- `apps/till/src/widgets/menu-switcher.test.ts` (rewritten): with one menu the box is drawn with
  its name. This fails against today's `:56`. It also covers no count, "No menu on" with Now and
  Next and no rows, one menu with no "For" line, and two menus with guests first, each "For" line,
  the ticked row `aria-checked` and lifted. A tap on another row sends `menu-selected` and closes,
  a tap on the selected row sends nothing, and the Spanish words are checked.
  `menu-switcher.a11y.test.ts`: axe on closed, open with one menu, open with two and no menu, in
  both themes.
- **Opens downwards**, in a real browser: in `till-table-order-screen.menu-sheet.test.ts` (phone
  width), the open panel's top is the box's bottom plus 8, and its left and width equal the box's.
  The point at the box's centre is still the box, and a tile's centre is covered by the scrim.
  `till-table-order-screen.action-panel-layout.test.ts` checks the same at till width, with the
  panel inside the menu column. `packages/ui/src/components/wt-row-actions.test.ts` checks that
  `fit-trigger` gives the trigger's width for both narrower and wider content, and that the width
  is `max-content` without it (the control).
- **Poll**: `state/menu-state-poll.test.ts` covers `serviceMoved` for each Next field and for null
  against missing. `till-app-menu-refresh.test.ts` checks that a poll differing only in
  `nextPeriod` reads the offers again.
- **Tests whose expectation the owner's decision reverses.** One menu now draws the box:
  `till-counter-screen.test.ts:204` and `:236`, `till-table-order-screen.test.ts:5834` and
  `service-periods.a11y.test.ts:142` change from "absent" to "present, named". Tests that worked the
  old list (`till-table-order-screen.test.ts:5385`, `till-counter-screen.test.ts:170`,
  `till-table-order-screen.menu-sheet.test.ts:172`, `widgets/menu-browser.toolbar.test.ts:60`,
  `till-app.test.ts:16870`, `till-app-menu-refresh.test.ts:2657–2664`) keep what they check and tap
  the panel's rows. The sheet's `[data-service-closed]` checks move to "No menu on" plus Now
  "Closed".

**Pictures**, beside frames 1–3 for lane P's review and then the owner's OK before landing: a phone
(390 wide) upright and on its side; a till at 1280 by 800 and held upright at 800 by 1280; closed,
open with one menu, open with two, and no menu on; light and dark; English and Spanish. They stay
in the lane folder and are never committed.

## Questions for the watcher (my default in brackets)

1. On the till and Counter, the period line "Open · until 13:00 · zone · receipt printer"
   (`service-period.ts:15–43`, `till-table-order-screen.ts:3173`, `till-counter-screen.ts:408`) is not
   in frame `m`, and the box's Now row repeats it. [Leave it for the redesign's till-width work, as
   spec §5 says. A1624 removes only the phone sheet's "closed" line.]
2. When the box cannot read its clock, there is no period to name. [Now reads "**Open**", which is
   what today's line says, and there is no Next.]
3. Counter mounts the same switcher. [It gets the box too.]
4. The panel's width. [Add `fit-trigger` to `wt-row-actions` in this PR, not measure it in the till.]

## Size

About 300 production lines (the switcher about 170, the Now and Next logic 45, the screens and
sheet 40, the poll 20, the shared piece 10, and the words in both languages) and about 550 test
lines. It is one pull request of about three to four hours. If it overruns, the `wt-row-actions`
piece goes first as its own small pull request.

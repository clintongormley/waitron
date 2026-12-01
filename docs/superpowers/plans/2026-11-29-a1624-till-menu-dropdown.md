# A1624: the till's menu names itself and says which period is on

**Status: written 2026-11-29; revised after a fresh read
([report](2026-11-29-a1624-till-menu-dropdown-fresh-read.md)); cleared by the watcher on 2026-11-29
10:17 with four changes, all made here: three pull requests, a narrower till-width browser test, the
frame pictures to compare against, and the fresh read saved beside this plan. The four defaults under
_Questions_ stand.**
Lane C. Design:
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

`GET /api/menu-state` and the offers read carry `service`
(`packages/shared/src/menu-document/menu-document-types.ts:469–484`). **Now** comes from
`periodName`, with `keepOpen.endsAt` as its end while `keepOpen.running` is true. That field is
named after the retired Keep open, but today it describes the current or last run
(`packages/venue-service/src/menu-timetable.ts:235–258`). A later clean-up that renames it must
move Now's end with it. **Next** is the new `nextPeriod: { name, startsAt, endsAt }` (`:461`,
`:475`). It is optional in the till's type, so a missing value counts as "no next period". The times
are the timetable's local clock times as text ("19:00"), as `endsAt` is (`menu-timetable.ts:301–304`,
`:354–361`). Between periods and after the last one, `open` is false (`:347`), and `nextPeriod` is
null after the last. When the box cannot read its clock, `open` is true with no period name and no
Next (`:290–295`). A zone with no department sends `open: false` and nothing else
(`packages/venue-service/src/operations.ts:1053–1063`). While the zone's read is still out, the
till holds `service: null`.

| The till holds                                  | Box         | Now                     | Next                       |
| ----------------------------------------------- | ----------- | ----------------------- | -------------------------- |
| `service: null` (the read is still out)         | not drawn   | —                       | —                          |
| `open`, `periodName` "Bar", running, ends 13:00 | menu's name | **Bar** until 13:00     | from `nextPeriod`, or none |
| `open: false`                                   | No menu on  | **Closed** no period on | from `nextPeriod`, or none |
| `open`, no `periodName` (unreadable clock)      | menu's name | **Open** (question 2)   | none                       |

## Frames (`~/waitron-campaign-shared/mockups/2026-11-27-period-line/period-line-light.html`, `-dark.html`)

**Pictures to compare against** (lane P's read and the owner's side-by-side):
`~/waitron-campaign-shared/mockups/2026-11-27-period-line/shots-light/1400x1300-full.png` and
`shots-dark/1400x1300-full.png`. `period-line-light.png` and `period-line-dark.png` show the
turned-down first version and are not compared against.

Built from phones 1, 2 and 3 only, never from `build-v1.sh`. These figures were measured in headless
Chromium from the HTML (`getBoundingClientRect`, 2026-11-29), not from the PNGs. The fresh read got
the same figures: box 207.4–251.4, panel top 259.4, cover top 257.4, search 261.4, handle bottom
199.4.

- **Box**, `.mpick`: 366 by 44 at 12 from each side of a 390 phone, 8 under the sheet's handle,
  and 10 above search. 10b draws an 8 gap there (`.menu-tools`,
  `apps/till/src/widgets/menu-browser.ts:148–152`). That becomes
  `calc(var(--wt-space-2) + var(--wt-space-1) / 2)`, set from outside through the slotted switcher's
  `margin-block-end`, so `menu-browser.ts` is not edited. The box is outlined, `--wt-radius-md`, on
  `--wt-color-surface`, and padded `--wt-space-3` at the start and 10
  (`calc(var(--wt-space-2) + var(--wt-space-1) / 2)`) at the end. The name is 17 bold
  (`calc(var(--wt-font-size-lg) - var(--wt-field-line-width))`). `chevron-down` is 20
  (`calc(var(--wt-font-size-lg) + var(--wt-space-1) / 2)`) at the end, with no count and no second
  line. It is `wt-row-actions` with `opens-below`, as the bill box is
  (`apps/till/src/screens/table-bill-controls.ts:103–199`).
- **One box style, shared with the bill box.** The bill box's outlined-box rules
  (`table-bill-controls.ts:256–264`) move into a new `apps/till/src/widgets/dropdown-box-styles.ts`,
  and both boxes use it. The end padding is the only difference, and each box sets it through
  `--dropdown-box-padding-end`. The bill box keeps the 8 it was built and approved with, and the menu
  box takes its own frame's 10.
- **Open box**, `.mpick.open`: a 1px `--wt-color-primary` ring outside the border, and the chevron
  turned up with `rotate(180deg)`, as `packages/ui/src/components/wt-sheet.ts:40–46` turns its own.
  No `chevron-up` icon is added.
- **Panel**, `.mdrop`: the box's width (366), with its top **8 under the box** (`--wt-space-2`).
  Corners `calc(var(--wt-radius-md) + var(--wt-space-1))`, `--wt-color-surface`, a 1px border and
  `--wt-shadow-2`. It is the `wt-row-actions` popup, styled through `::part(popup)` with no padding.
- **Now and Next**, `.when`: padded 14 / 16 / 12 (`calc(var(--wt-space-3) + var(--wt-space-1) / 2)`,
  `--wt-space-4`, `--wt-space-3`), with 6 between the rows. The frame's label column is a fixed
  52 with no gap. "Después" at 13 semibold measures 55.0 in headless Chromium ("Next" 29.4, "Ahora"
  37.7), so a fixed 52 would not hold it. The column is therefore
  `minmax(calc(var(--wt-space-6) + var(--wt-space-4) + var(--wt-space-1)), max-content)` (52 at
  least), and each label has `--wt-space-2` end padding. English values start at 52, as drawn, and
  Spanish ones at 63. Labels are 13 semibold muted
  (`calc(var(--wt-font-size-sm) + var(--wt-field-line-width))`). Values are 15, with the name bold
  and the times muted. The block is a `<dl>`.
- **Menu rows**, `.mr`: each 56 tall (`--wt-field-height`), padded 16 at the sides, with a line
  above each. A 22 column (`calc(var(--wt-space-5) - var(--wt-space-1) / 2)`) holds a teal `check`
  on the selected row, which sits on `--wt-color-surface-lifted`. The name is 17 semibold. "For
  guests" or "For staff" (13, muted) shows under it only when there are two or more rows.
- **Cover**, `.scrim2`: `--wt-color-scrim` (the frame's 42% against the token's 40%). It starts 6
  under the box (`calc(var(--wt-space-1) * 1.5)`) and runs edge to edge down to the sheet's foot,
  so it covers the Order button too. The box itself stays uncovered. On a till it covers the menu
  column only (redesign frame `m`, `.menu`).
  (Dated note, 2026-12-01, A1624-2: the owner replaced the dark cover with a veil on 2026-11-30;
  as built it paints `--wt-color-veil` with a `--wt-blur-veil` blur. The spec's "How it looks"
  section has the owner's words.)
- **What goes, because the frames drop it.** Today's `wt-combobox` list
  (`apps/till/src/widgets/menu-switcher.ts:58–69`) goes, and so does drawing nothing for one menu
  (`:56`). The phone sheet's line "{department} is closed: no period is running" also goes
  (`[data-service-closed]`, `apps/till/src/screens/till-table-order-screen.ts:3170–3172`, through
  `apps/till/src/widgets/service-period.ts:56–59`). "No menu on" and Now's "Closed" now say it, as
  the watcher's 2026-11-28 00:13 answer foresaw ("until A1624/A1626 replace it"). The sheet's
  closed-zone line (`[data-zone-closed]`) stays, because it belongs to A1626.

## The change

**A1624-0, shared pieces and the poll (nothing changes on screen)**

1. **`wt-row-actions` (`packages/ui`)** gains two settings. Lane C builds them, as it built 10-0,
   and `ui`'s mutation floor of 90 applies.
   - **`fit-trigger`**, a reflected attribute: the anchored popup is its trigger's width, within the usual `max-width` (the window less 16px).
     `positionPopup` sets that width each time it places the popup
     (`packages/ui/src/components/wt-row-actions.ts:378–431`), and it already places it again when
     the window resizes. It is reflected because a style reads it:
     `:host([fit-trigger]) [popover]` sets `min-width: 0`, so the usual `min(12rem, …)` minimum
     (`:105`) does not widen the panel past a narrow box.
   - **`--wt-row-actions-offset`**, a custom property with a default of 0. Today `popupPlacement`
     puts the top exactly at the trigger's bottom (`packages/ui/src/popup-helpers.ts:18–29`), and
     the room calculation counts no gap (`wt-row-actions.ts:394`). `positionPopup` will read the
     offset once per placement and count it in both: the top becomes trigger bottom plus offset
     (trigger top minus offset when the popup opens above), and the room shrinks by it. The menu
     box sets it to `--wt-space-2`.
2. **The poll compares Next.** A new `menuServiceChanged(next, current)` in
   `apps/till/src/state/menu-state-poll.ts`, next to `keepOpenMoved` (`:5–15`), compares what both
   copies in `till-app.ts` compare today (`:6520–6526` for Counter, `:6550–6556` for a table). It
   also compares `nextPeriod`'s name, start and end, with missing counted as null. Both copies call
   it, which makes `till-app.ts` shorter. It is not named `serviceMoved`, because that is the local
   variable at both call sites. If only a later period's hours change, the offers are read again,
   and the panel's Next follows.

**A1624-1, the box and its panel everywhere, and the phone's cover (steps 3–6, 7 for the phone
sheet only, 8, 9). A1624-2 adds step 7 on the till's menu column and on Counter, and question 4's
clear layer.**

3. **`till-menu-switcher` is rewritten in place** (`widgets/menu-switcher.ts`). The name stays, so
   the screens' queries still find it. It takes `menus`, `selectedId` and a new `service`. The
   closed box reads the selected menu's name. While menus are on but none is chosen yet, it reads
   today's placeholder "Menu" ("Carta"). With no orderable menu, it reads "No menu on". Its name for
   a screen reader is "Menu: Bar menu". The list and its order are still `orderableMenus`
   (`apps/till/src/menu-filter.ts:126–130`). A tap on another row sends today's `menu-selected` and
   closes the panel. A tap on the selected row only closes it. The rows are `menuitemradio` inside
   a `role="menu"` named "Menu" ("Carta"), and that menu's `aria-describedby` points at the
   Now/Next `<dl>`. Opening moves focus to the ticked row (`wt-row-actions.ts:341–346`), so the
   description is what makes a screen reader read Now and Next. With no menu on, the panel has no
   `role="menu"`, because an empty menu fails axe's rule that a menu must hold items. Instead the
   `<dl>` (`tabindex="-1"`) takes focus on open. A new `state/menu-period.ts` turns `service` into
   the Now and Next rows of the table above, so the switcher holds no time logic.
4. **Its own open event.** The switcher stops the inner `wt-row-actions-toggle`, which bubbles
   (`wt-row-actions.ts:293–295`), and sends its own `menu-switcher-toggle` with
   `detail: { open }`. The screens listen only for that, so the bill box and the bill's ⋮ menu,
   which send the shared event (`table-bill-controls.ts:127–135`, `:243–247`), never draw the menu
   cover.
5. **Menus kept on from an ended period.** The spec says such a menu "stays listed as the till
   offers it today". Today the picker does **not** list it. The server marks it `orderable: false`
   (`operations.ts:1088–1093`, `menu-timetable.ts:365–367`), and `orderableMenus` drops it. Its
   period name is used only for the "{period} has ended" question when a dish is sent late
   (`state/zone-offer-index.ts:59–63`, `state/late-send.ts:19–34`). The plan keeps both as they are.
6. **Which code draws the box, so there is only ever one.**
   - **The zone's read is still out** (`service === null`): nothing is drawn, as today
     (`till-table-order-screen.ts:4414`). The test "does not claim the department is closed while
     its offers are unread" (`till-table-order-screen.test.ts:5805–5811`) stays, and gains a check
     that no `till-menu-switcher` is drawn.
   - **An orderable menu is on.** The screen slots the switcher into the browser
     (`till-table-order-screen.ts:3007`, `:3040–3046`; `till-counter-screen.ts:311`, `:333–341`)
     every time, not only for two or more menus. The browser already draws its head, and so the
     slot, whenever a menu is shown or more than one is on (`menu-browser.ts:896`). `hasMenuPicker`
     keeps meaning "more than one to choose from", which drives the wait for a choice (`:291–293`).
     (Dated note, 2026-11-30, A1624-1: with one orderable menu not yet chosen, this left neither the
     browser nor the box drawn. The flag is now `hasMenuBox`, set exactly when the screen slots a box.)
     `menu-browser.ts` (990 of its 1,000-line limit, `scripts/product-file-size.test.ts:10`) is not
     edited. If the build finds it must be, its head template moves into a new
     `widgets/menu-browser-head.ts` first.
   - **No orderable menu**, whether the department is closed or last orders have ended: the screen
     draws the switcher on its own at the top of the menu area, above "Last orders have ended" where
     that shows. When the table screen still draws the browser for set-menu copies
     (`till-table-order-screen.ts:4415–4416`), it gives that browser no slotted switcher. With no
     shown menu and `hasMenuPicker` false, the browser draws no head (`menu-browser.ts:896`), so no
     second box appears. A small `menuSwitcher(...)` template in `menu-switcher.ts` keeps the table
     screen inside its limit (7,460 of 7,500, `scripts/product-file-size-limits.json:34`).
7. **The cover: how it is placed and kept in place.** A new `widgets/menu-cover.ts` holds its style
   and one function, `placeMenuCover(cover, box, area)`.
   - **Where it sits.** The cover is an absolutely placed sibling of the menu area, never a child of
     it. On a phone it sits beside `[data-menu-sheet]`, as `[data-menu-sheet-scrim]` already does
     (`apps/till/src/screens/table-menu-sheet.ts:13–28`). On a till it sits beside the menu column,
     and on Counter beside `.menu-column`. Being outside the sheet keeps it clear of the rising
     sheet's `translate: 0 0` (`packages/ui/src/components/wt-full-screen-panel.ts:41–46`). That
     translate is applied only when reduced motion is off. A cover inside the sheet would therefore
     land in a different place depending on that setting: headless Chromium 159 places a
     `position: fixed` child of a `translate: 0 0` box at the box's corner, and at 0,0 under
     `container-type: size` alone.
   - **How its place is found.** On open, `placeMenuCover` takes the box's and the area's
     `getBoundingClientRect` against the cover's `offsetParent` (its padding edge, so `clientTop`
     and `clientLeft` are subtracted). Its top is the box's bottom, and its CSS
     `margin-block-start: calc(var(--wt-space-1) * 1.5)` adds the 6. Its left, width and bottom are
     the area's. (Dated note, 2026-11-30, A1624-2: where the area carries
     `data-menu-cover-to-foot`, the bottom is the foot of what the window shows of the nearest box
     clipping the area; see the notes under Tests.)
   - **How it stays there.** While the panel is open, the screen places the cover again in its
     `updated()` and on a window resize, and calls the switcher's `reposition()`, which passes
     through to `wt-row-actions.reposition()`. Anything that moves the box changes one of the
     screen's own properties: a notice, the closed-zone line, or the till's service line. So the
     cover and the panel move with the box, and the tested case is the header growing while the
     panel is open. Scrolling closes the panel. The menu head is not pinned (`pinned-head` is never
     set), so a scroll would leave the box behind the panel. The switcher finds its nearest
     scrolling ancestor once on open (the sheet's body on a phone, the column's scroller on a till
     or Counter) and closes on that element's `scroll`. (Dated note, 2026-11-30, A1624-2: on a
     table the column does not scroll; the panel closes on the screen's scroll box. Counter's
     `.menu-cell` still scrolls at till width, and there a wheel over Counter's cover closes the
     panel and scrolls it.) (Dated note, 2026-12-01, A1624-2: since main's till redesign 12a,
     #4790, a table's menu column beside the order scrolls its own body and the screen does not
     scroll, so there the panel closes on the column's scroll, and a wheel or swipe over the cover
     closes it and scrolls the column, as on the Counter.)
   - **A tap on the cover** lands outside the popover, which closes it by itself
     (`popover="auto"`), and the cover stops the tap from reaching a tile.
8. **Wording**, `apps/till/src/i18n/strings.ts`: "No menu on" / "Ninguna carta"; "Now" / "Ahora";
   "Next" / "Después"; "until {time}" / "hasta las {time}"; "{start} to {end}" / "de {start} a
   {end}"; "Closed" / "Cerrado"; "no period on" / "ningún periodo en curso"; "For guests" / "Para
   clientes"; "For staff" / "Para el personal". "Open" reuses `service.open`.
9. **Guide.** The sentence at `apps/server/src/guide/en/table-service.md:629` ("Tap the menu's name
   above **Search the menu** to switch…") becomes: "Tap the menu's name at the top of the menu to
   see which period is on now and which comes next, and to switch between the menus on now. A menu
   whose period is not on is not listed." The Spanish at `es/table-service.md:671` becomes: "Toca
   el nombre de la carta, arriba del todo, para ver qué periodo está en curso y cuál viene después,
   y para cambiar entre las cartas disponibles ahora. Una carta cuyo periodo no está en curso no
   aparece." The sentence no longer says why every menu is missing: a menu not live in this zone,
   or a zone with no department, is missing too (`operations.ts:1052–1063`, `:1071`). The
   design-system paragraph about the menu sheet (`docs/developers/design-system.md:1351–1355`) and
   `wt-row-actions`' row (`:1062`) are updated to match.

## Tests (each must fail if the behaviour is deleted)

- **A1624-0.** `packages/ui/src/components/wt-row-actions.test.ts`:
  - With `fit-trigger`, the popup is the trigger's width for content both narrower and wider than
    it, including a trigger narrower than 12rem, where the old minimum would win.
  - It keeps the trigger's width after the window resizes and the trigger narrows.
  - Without `fit-trigger` it stays `max-content`. This is the control.
  - With an offset of 8, the top is the trigger's bottom plus 8, and a list that fits exactly
    without the offset scrolls with it.

  `state/menu-state-poll.test.ts` covers `menuServiceChanged` for each Next field, and null against
  missing. `till-app-menu-refresh.test.ts` covers both copies: a 15-second answer differing only
  in `nextPeriod` reads the offers again, once for Counter's zone and once for a table's zone. A
  copy that stops calling the function fails its own case.
- **`state/menu-period.test.ts`** (new): every row of spec §3's table (Bar then Lunch straight
  after; Lunch then a gap before Dinner; the day's last period, with no Next; between periods,
  "Closed" and Dinner). It also covers after the last period, an unreadable clock, a missing
  `nextPeriod`, and a zone closed during a run (Now is still Lunch), each with the exact name and
  times.
- **`widgets/menu-switcher.test.ts`** (rewritten):
  - With one menu the box is drawn with its name (this fails against today's `:56`), with no count.
  - "No menu on" opens to Now and Next, no menu, and focus on the `<dl>`.
  - One menu has no "For" line. With two, guests come first, each row has its "For" line, and the
    ticked row is `aria-checked` and lifted.
  - The menu's description is the `<dl>`, and focus lands on the ticked row.
  - A tap on another row sends `menu-selected` and closes. A tap on the ticked row sends nothing.
  - Opening sends `menu-switcher-toggle` and not `wt-row-actions-toggle`.
  - The Spanish words are checked.

  `menu-switcher.a11y.test.ts`: axe on closed, open with one menu, open with two and open with no
  menu, in both themes.
- **Real browser, phone width** (`till-table-order-screen.menu-sheet.test.ts`):
  - The panel's top is the box's bottom plus 8, and its left and width are the box's.
  - The cover's top is the box's bottom plus 6, its sides are the sheet's, and it reaches the
    sheet's foot. This is checked twice, the second time with the sheet's `translate` removed by an
    inline style, which is what reduced motion gives.
  - A tap where a tile is closes the panel, and the New order is unchanged.
  - A notice added while the panel is open moves the cover and the panel down by its height.
  - Scrolling the body closes the panel and removes the cover.
  - Opening the bill dropdown draws no menu cover.
- **Real browser, till width** (`till-table-order-screen.action-panel-layout.test.ts`, A1624-2):
  the cover's top is the box's bottom plus 6 and its sides and foot are the menu column's; a tap on
  Pay while the panel is open only closes the panel and Pay's screen does not open (question 4's
  clear layer). It does not check where the panel sits or how wide it is: the shared dropdown's own
  tests in A1624-0 cover that. Its existing box-above-search checks at `:101` and `:134` stay true
  with the 10 gap, so they are run, not rewritten. Counter's cover beside `.menu-column` is covered
  in `till-counter-screen.test.ts` (A1624-2).
  (Dated note, 2026-11-30, A1624-2: on a table the menu column is only as tall as its tiles, so its
  cover runs to the foot of what the window shows of the screen's scroll box
  (`data-menu-cover-to-foot`), never past the window; Counter's column carries the same mark and
  follows the same rule at till width, while at phone width, where the basket stacks under it, its
  cover stops at the column's foot.)
  (Dated note, 2026-11-30, A1624-2: the first tap on the shell's header or notices is caught too,
  by a second clear layer, `[data-menu-clear-outside]`, fixed over the window under the one over
  the screen, which stays in the screen's scroll box so a wheel there still scrolls it.)
  (Dated note, 2026-12-01, A1624-2: main's #4800 moved the Counter's menu into the shared menu
  sheet, so `.menu-column` is gone and every mention of it above means the Counter's menu cell,
  `.menu-cell`, holding that sheet. At phone width the Counter's menu rises as that sheet over an
  inert basket, and its cover veils the sheet as on the table screen; the basket no longer stacks
  under the menu.)
  (Dated note, 2026-12-01, A1624-2: since main's till redesign 12a, #4790, a table's menu column
  runs the screen's full height and the screen does not scroll. So on a table the cover ends at the
  column's own foot, which the `data-menu-cover-to-foot` rule also gives, and no scroll box around
  `[data-menu-clear]` scrolls, unlike the two notes of 2026-11-30 above. A wheel or swipe over
  `[data-menu-clear]` now closes the panel and scrolls the nearest scrolling box under it: a
  table's order, or the Counter's basket.)
  (Dated note, 2026-12-01, A1624-2: since main's A1707, #4829, a table's screen draws no shell
  header; its way back is Back in the screen's own top bar, and a first tap there is caught by
  `[data-menu-clear]`. The shell's header, caught by `[data-menu-clear-outside]`, remains on the
  Counter.)
- **Tests whose expectation the owner's decision reverses.** One menu now draws the box:
  `till-counter-screen.test.ts:204` and `:236`, `till-table-order-screen.test.ts:5834` and
  `service-periods.a11y.test.ts:142` change from "absent" to "present, named".
- **Tests that worked the old list keep their checks** but tap the panel's rows instead:
  `till-table-order-screen.test.ts:5385`, `till-counter-screen.test.ts:170`,
  `till-table-order-screen.menu-sheet.test.ts:172`, `widgets/menu-browser.toolbar.test.ts:60`,
  `till-app.test.ts:16870` and `till-app-menu-refresh.test.ts:2657–2664`.
- **The phone sheet's `[data-service-closed]` checks move to "No menu on" plus Now "Closed"**:
  `till-table-order-screen.menu-sheet.test.ts:662`, and `till-app-menu-timetable.test.ts:1547`
  (Vitest's default viewport is narrower than 720, so that table screen shows the sheet). The
  Counter checks in `till-app-menu-timetable.test.ts:743–848` and
  `screens/till-counter-cleanup.layout.test.ts:215` stay as they are, because Counter keeps its line
  (question 1). If the watcher answers question 1 the other way, they move too.

**Pictures**, beside the frame pictures named under _Frames_, for lane P's review and then the
owner's OK before landing; 32 for each screen pull request. Four states: closed, open with one menu,
open with two, and no menu on, each in light and dark, English and Spanish. **A1624-1:** a 390-wide
phone upright and on its side, plus the till at 1280 by 800 closed and open (light, English), so the
owner sees the box the till shows until A1624-2 gives it its cover. **A1624-2:** a till at 1280 by
800 and upright at 800 by 1280. They stay in the lane folder and are never committed.

## Questions for the watcher (my default in brackets)

1. On the till and Counter, the period line "Open · until 13:00 · zone · receipt printer"
   (`service-period.ts:15–43`, `till-table-order-screen.ts:3173`, `till-counter-screen.ts:408`) is
   not in frame `m`, and the box's Now row repeats it. [Leave it for the redesign's till-width work,
   as spec §5 says. A1624 removes only the phone sheet's "closed" line.]
2. When the box cannot read its clock, there is no period to name. [Now reads "**Open**", which is
   what today's line says, and there is no Next.]
3. Counter mounts the same switcher. [It gets the box and the cover too.]
4. On a till the cover dims the menu column only, so without more, a tap on the order column would
   close the panel and also press what is there, such as Pay. [While the panel is open, a clear
   layer over the rest of the screen catches that first tap, so it only closes the panel. The dim
   stays on the menu column, as drawn.]

## Size and order

About 400 production lines and 800 test lines in all:

- the switcher, about 170
- Now and Next, 45
- the cover, 70
- the screens and the sheet, 35
- the shared box style, 20
- `wt-row-actions`, 20
- the poll, 20
- the words in both languages

That is four to six hours: four placements, the cover, about twelve tests reworked, two browser
layout tests, both guides, the design-system notes and 64 pictures. It lands as three pull
requests (the watcher, 2026-11-29 10:17), each working on its own:

- **A1624-0** (steps 1–2, about 1.5 hours) changes nothing on screen.
- **A1624-1** (about 2.5 hours, needs A1624-0): the switcher and its Now and Next (steps 3–6, 8),
  the phone sheet's cover (step 7 on the phone), the wording, both guides, the phone-width browser
  test and the phone's pictures. The till and Counter show the new box and panel from here, without
  a cover, and a tap outside the open panel there closes it and reaches what it lands on, as the
  picker does today.
- **A1624-2** (about 1.5 hours, needs A1624-1): the cover on the till's menu column and on
  Counter, question 4's clear layer, the till-width browser test, Counter's cover test and the
  till's pictures.

The phone sheet ships first, because frames 1–3 are drawn for it.

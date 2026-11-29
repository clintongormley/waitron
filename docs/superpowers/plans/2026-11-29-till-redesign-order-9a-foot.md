# Till redesign, order screen PR 9a: the order foot

Lane N, item TILL-REDESIGN-ORDER, PR 9a of the [split](2026-11-26-till-handheld-redesign-pass-1.md)
("Back to the floor, Menu, Pay and counted Send on the table order. Check the Served message leaves
the buttons tappable (A1211)."), plus the owner's words of 2026-11-28 22:00, relayed by the watcher
at 23:20 and 2026-11-29 06:36: "Still to pay" counts everything ordered ("I want the total of what
has been ordered"). Design: [§4 The order screen](../specs/2026-11-26-till-handheld-redesign-design.md#4-the-order-screen)
("The foot of the screen, always visible"), §14.2 "The foot", §14.4 "The till". Backlog: A1211
(`docs/backlog/till.md`, its section and its line in the redesign bundle). Line numbers are main at
`67fbb984da`. Status: written 2026-11-29, for the watcher's clearing.

## What staff can do when it lands

On the table's order, at every width, a foot stays at the bottom of the order: **Menu** (outlined,
⌃ before the word) at the left, then **Pay €59.00** (outlined, the amount in medium weight), then
**Send 5** in teal filling the rest. On a till wide enough to show the menu beside the order, the
foot sits under the order column and has no Menu (`m`). Send sends exactly what **Send all** sends
today: every new dish, held groups held. Its number counts the dishes it will send. Pay's amount is
everything ordered on this bill, sent or not, less what is already paid; **Still to pay at this
table** counts unsent dishes too. Pay with unsent dishes still says to send them first, as today.
The Served message, Undo and the other bottom messages sit above the foot and never cover it.

## The frames it builds to (`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html/`)

- **Foot**, `d` 1 and `af` 1 `.dock` (`base.css:54–57`): white, a 1 px line above, padding
  10 / 12 / 22, gap 8; buttons 52 tall, radius `--wt-radius-md`, 16 bold (600), outlined except Send;
  Send teal and growing. **Menu** carries an up chevron (`M6 15l6-6 6 6`; none is registered, so
  it is drawn as the sent rows' open arrow is, or added once beside `chevron-down`) before the word (`d` 1; `af` 1 drops it, §14.1 says keep it).
  **Pay**'s amount is tabular, weight 500. Built from `wt-foot-button-bar layout="row"`
  (`packages/ui/src/components/wt-foot-button-bar.ts`), which already draws 52-tall buttons, the line
  and the white fill; the drawn 22 bottom padding is the frame's phone home bar, so the bar keeps its
  own `--wt-foot-padding-bottom`.
- **Till**, `m` `.odock`: Pay outlined and Send teal under the order column, no Menu.
- `af` 1's **Total** and **Still to pay** rows are not drawn: the amount is on Pay (`d` 1: €59.00 =
  €8.90 sent + €50.10 new). See question 1.

## The change

1. **`apps/till/src/widgets/order-foot.ts`** (new), `<till-order-foot>`: properties `menu` (draw
   Menu), `payAmount` (string or null: no Pay), `payQuiet`, `sendCount`, `sendDisabled`, `busy`.
   Events `order-foot-menu`, `order-foot-pay`, `order-foot-send`. Send reads "Send {n}" / «Enviar
   {n}»; with nothing to send it reads "Send" and is quiet and disabled (forms rule: quiet while
   nothing to act on). Its screen-reader name is the same words. Send keeps the hook
   `data-draft-action="send-all"`, so existing send tests reach it.
2. **`apps/till/src/state/foot-amounts.ts`** (new), display only:
   - `footPayAmount`: on an open bill not paid in part, the screen's saved figure (`#savedTotal()`,
     `:3315`: the box's when read at the lines' revision, `openBillTotal`, A1621 6a); on any other
     bill, `stillOwed(shown)` (`state/bill-state.ts:120`), which counts correctives and payments on
     a printed bill, where `paidInPart` holds only for open bills (`:139`). Plus the unsent lines'
     sum through `panelTotal` (`state/draft-layout.ts:182`), set menus at their placed price.
   - `tableStillToPay`: `party.outstanding` plus the same unsent sum.
   - **Which unsent lines.** Today `#totals` (`:3292–3296`) takes the other people's drafts INSTEAD
     of this device's whenever any exist. Task 2 first reads what `otherDrafts` holds
     (`till-app.ts:13723`, drafts for the bill on screen only) and whether it already includes this
     device's own draft, then counts each unsent line on the bill on screen once. Unsent dishes on
     another bill of the table are not visible to the screen and are not counted; the guide says
     "this bill's unsent dishes".
   - What Pay charges is unchanged: the sheet charges the box's figure, and unsent dishes still make
     Pay quiet (`#payQuiet`, `:5169`).
3. **The screen** (`till-table-order-screen.ts`). `#orderDock` (`:3243`) becomes the dock at every
   width, on till and handheld alike: the draft bar while new dishes exist (Move to…, Remove and
   Fire on the selection, until PRs 9c and 9d; it loses Send all, `#draftBar`, `:4920`), then
   `<till-order-foot>`. Narrow, it stays a child of the screen and `position: sticky; bottom: 0`, as
   today, for the reason at `:1276–1278` (a sticky box cannot rise above its parent's top). Side by
   side, it is the last thing in the order column, sticky in the same way, so the foot sits under
   the order (`m`). `#footFixed` (`:3225`) goes. `#paySection` and `#payHeadSection` merge into one
   in-flow section holding what is not the Pay button: bill choices, the part-payment amount and
   received, overpaid and being-paid notices and the zero-total tender (which gets no foot Pay).
   - **Pay** in the foot does what `#paySheetButton`'s click does (`:5293`): a presented bill (placed,
     no invoice number) dispatches `pay-presented`, any other `#payPart("whole")`. It is drawn
     wherever that button is drawn (`#payOffered()` and `#paysOnSheet`), keeping its quiet and
     recovering states (`#recovers`). Where today draws "Pay with bill payments" (`:5267`, a
     part-paid bill not on the sheet) that button stays in the flow and the foot has no Pay.
   - **The unsent sentence** (`#payUnsent`) is drawn just above the foot, inside the dock, so
     `#revealPayUnsent`'s `scrollIntoView` (`:5186–5191`) never leaves it under the foot.
   - **Send** runs `#submitArrangement(store, false)` (`:4866`), disabled by `#sendAllDisabled`
     (`:4916`). Its count is `newOrderItems` (`state/new-order-count.ts:15`) of exactly the lines
     `#draftSendable` accepts (`:4881`), the lines Send sends.
   - **Menu** (narrow only) runs `#showMenu` (`:4395`). The Menu / Order switch (`#viewSwitch`,
     `:3192`) is not drawn on Order; on Menu it stays as the way back until 10b's Order foot replaces
     it (question 3). `#clearOrderTopOfDock` (`:4381–4385`), which measures from `[data-view-switch]`
     and `[data-order-dock]` and returns when either is missing, is re-anchored to the screen's top
     and the dock, with a test that fails without it.
   - **No draft** (`draft === null`, `:3124`, a bill this device cannot order on): the foot has Pay
     only.
   - **Total** goes; **Still to pay at this table** shows `tableStillToPay` (question 1).
   - The dock's height goes to `--order-dock-size` as today (`table-order-footer-size.ts`), so rows
     and opened rows keep scrolling clear of it (`:1316–1333`).
4. **A1211.** The floor already lifts the bottom messages over its controls: it reports their height
   (`floor-controls-resized`, `till-app.ts:24968`) into `--wt-floor-controls-height`, which the
   messages' `bottom` reads (`widgets/floor-bar.ts:28–36`). The table screen reports its whole dock's
   height (draft bar plus foot) the same way while it shows, and 0 when it closes, so the Served
   message, Undo and the other `.submitted-toast` messages sit `--wt-space-2` above the dock.
5. **Back to the floor** stays the shell's **Floor** (lane F's top bar); 9a adds nothing there
   (question 4).
6. **Size.** The screen is at 7,452 of its 7,500 cap and ends no longer than it starts: the foot's
   markup and styles go in the new widget; `#footFixed`, the Total row, the fixed-foot styles and
   the merged `#payHeadSection` go (about 80 lines, measured by reading).

## Tests, failing first

- `widgets/order-foot.test.ts`: the three buttons in order with their words (EN, ES), Menu absent
  when `menu` is false, Pay absent with no amount, "Send" quiet and disabled at 0, each event once
  per tap and none while `busy`. `order-foot.a11y.test.ts`: axe in both themes, with and without Menu.
- `state/foot-amounts.test.ts`: an open bill with unsent dishes (sum of both), an open part-paid bill
  (outstanding plus unsent), a printed bill part-paid and one corrected (`stillOwed`), a set menu at
  its placed price.
- Screen (`till-table-order-screen.order-foot.test.ts`, new): Send sends what Send all sent (the same
  `submit-draft` detail; a held group stays held); Send's count leaves out a line `#draftSendable`
  refuses; Pay's amount uses the box's figure only at the lines' revision (A1621 6a's rule, through
  the screen); Pay and Still to pay with this device's draft and another person's draft on the bill
  both present; Pay with unsent dishes shows the sentence above the foot and opens nothing; Pay on a
  presented bill dispatches `pay-presented`, on an open one opens the sheet; a part-paid bill off the
  sheet keeps "Pay with bill payments" in the flow; no draft shows Pay only; Menu shows the menu;
  Order opens with the newest row clear of the dock; the dock is the window's last thing at 390×844,
  844×390, 800×1280 and 1280×800, and an opened last row scrolls above it.
- A1211 (`till-app` test): at 390×844 and 1024×768, with the Served message up, the point at the
  centre of Pay, Send, Fire, Move to… and Remove is that button (`elementFromPoint`), and the
  message's bottom is above the dock's top. Fails on today's placement.
- Changed test checks (owner's 2026-10-05 rule, the spec changes them): tests pinning the words
  "Send all", the Total row, the fixed foot on handhelds only or the switch's Order button on the
  order view move to the new foot; each listed in the PR with `file:line`, before and after.

## Docs

`apps/server/src/guide/{en,es}/table-service.md`: the foot (`:617–620`, `:739`), Send in place of
Send all, and every line telling staff to check Still to pay or Total (`:31`, `:1158`, `:1166`).
`docs/developers/design-system.md`: the order foot. `docs/backlog/till.md`: A1211's section and
bundle line deleted; `docs/backlog.md`'s bundle line drops A1211.

## Size, review and pictures

About three hours. Implementer subagents, task by task: (1) foot widget and its up chevron; (2) the
amounts; (3) the screen; (4) A1211; (5) guide and docs. finish-branch's wave (Codex run-it and
convention). Pictures: phone 390×844 upright and sideways, till 800×1280 and 1280×800, light and
dark, English and Spanish, with dishes to send, with none, and with the Served message up, each
beside `d` 1, `af` 1 or `m`, differences listed (known: the frame's dock has a shadow above it and
12 px side padding against the bar's 16; `m`'s till buttons are 56 tall); lane P's read; the
owner's OK; then land.

## Collisions (whoever lands second rebases)

- **#4641** (lane N 8c): the same screen file and `sent-orders.ts`; lands first.
- **#4631** (lane C 10b): rewrites `#showMenu`, `#showOrder` and the switch (about +155/−149 on the
  screen file), removes `#newOrderBar`, draws the switch on Order only and adds `#revealLastNewRow`,
  which also measures from the switch and needs the same re-anchoring. After both, the switch goes
  entirely and the Menu view's way back is 10b's Order foot. Also `strings.ts`, the guide,
  `design-system.md`. See question 5.

## Questions for the watcher, with defaults

1. **Total and Still to pay.** `af` 1 and `d` 1 draw neither; Pay carries the bill's amount and the
   bill dropdown (§14.4, not built yet) will carry "1 of 4". Default: **Total goes**; **Still to pay
   at this table** stays only while the table has more than one bill, counting this bill's unsent
   dishes, until the bill dropdown lands.
2. **Send with nothing new.** No frame draws it. Default: "Send", quiet and disabled.
3. **The way back from Menu before 10b lands.** Default: the switch stays on the Menu view only.
4. **"‹ Floor".** The shell already shows **Floor** on the order screen (lane F's top bar, without
   the ‹). Default: 9a adds nothing; the ‹ is lane F's, listed as a difference in the pictures.
5. **Build before or after 10b (#4631, waiting for the owner's pictures).** Default: start on main
   now, and rebase onto 10b if it lands first; whichever lands second removes the switch for good.

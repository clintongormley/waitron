# Till redesign, order screen PR 9a: the order foot

Lane N, item TILL-REDESIGN-ORDER, PR 9a of the [split](2026-11-26-till-handheld-redesign-pass-1.md)
("Back to the floor, Menu, Pay and counted Send on the table order. Check the Served message leaves
the buttons tappable (A1211)."), plus the owner's words of 2026-11-28 22:00, relayed by the watcher
at 23:20 and 2026-11-29 06:36: "Still to pay" counts everything ordered ("I want the total of what
has been ordered"). Design: [§4 The order screen](../specs/2026-11-26-till-handheld-redesign-design.md#4-the-order-screen)
("The foot of the screen, always visible"), §14.2 "The foot", §14.4 "The till". Backlog: A1211
(`docs/backlog/till.md`, its section and its line in the redesign bundle). Line numbers are main at
`67fbb984da`. Status: cleared by the watcher 2026-11-29 07:19 with the five defaults below; the plan read's six
changes (watcher 07:23) are folded in.

## What staff can do when it lands

On the table's order, at every width, a foot stays at the bottom of the order: **Menu** (outlined,
⌃ before the word) at the left, then **Pay €59.00** (outlined, the amount in medium weight), then
**Send 5** in teal filling the rest. On a till wide enough to show the menu beside the order, the
foot sits under the order column and has no Menu (`m`). Send sends exactly what **Send all** sends
today: every new dish, held groups held. Its number counts the dishes it will send. Pay's amount is
everything ordered on this bill, sent or not, less what is already paid; **Still to pay at this
table** counts unsent dishes too. (As built, only the bill on screen's: the watcher's choice of 2026-11-30 04:10. Superseded 2026-11-30 by A1685: every bill's saved unsent dishes count.) Pay with unsent dishes still says to send them first, as today.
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
   - **Which unsent lines: today's rule, kept** (watcher 07:23, point 1). A bill has one draft at a
     time (`draft-sync.ts:403`): while a colleague edits it, that draft is listed in `otherDrafts`
     as theirs and this till's copy is locked (`panel-total.test.ts:50`). So the unsent lines are
     the colleague's draft lines when `otherDrafts` has any, otherwise this device's draft lines,
     and never the local recovery copy (`retainedDraft`, `panel-total.test.ts:79`), as `#totals`
     does today (`:3292–3296`). Counting both would count the same dishes twice. Unsent dishes on
     another bill of the table are not visible to the screen and are not counted; the guide says
     "this bill's unsent dishes". (Superseded 2026-11-30 by A1685: the table's bill list now carries
     each bill's saved unsent dishes as `unsentAmount` at a table with two or more unpaid bills, and Still to pay counts the other bills'.)
   - What Pay charges is unchanged: the sheet charges the box's figure, and unsent dishes still make
     Pay quiet (`#payQuiet`, `:5169`).
3. **The screen** (`till-table-order-screen.ts`). `#orderDock` (`:3243`) becomes the dock at every
   width, on till and handheld alike: the draft bar while new dishes exist (Move to…, Remove and
   Fire on the selection, until PRs 9c and 9d; it loses Send all, `#draftBar`, `:4920`), then
   `<till-order-foot>`. Narrow, it stays a child of the screen and `position: sticky; bottom: 0`, as
   today, for the reason at `:1276–1278` (a sticky box cannot rise above its parent's top). Side by
   side, it is the last thing in the order column, sticky in the same way, so the foot sits under
   the order (`m`). With a short order a sticky box sits directly under the content, not at the
   window's bottom (watcher 07:23, point 3), so the order column fills the screen's height and the
   dock takes `margin-block-start: auto`: the foot is at the window's bottom with one dish too.
   `#footFixed` (`:3225`) goes. `#paySection` and `#payHeadSection` merge into one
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
   - **Total** goes; **Still to pay at this table** shows `tableStillToPay` only while more than
     one of the table's bills still owes money (`stillOwed` above zero, counting the shown bill's
     unsent dishes); with one bill owing it equals Pay's amount and is hidden (watcher 07:23,
     point 6; question 1).
   - The dock's height goes to `--order-dock-size` as today (`table-order-footer-size.ts`), so rows
     and opened rows keep scrolling clear of it (`:1316–1333`).
4. **A1211.** The floor already lifts the bottom messages over its controls: it reports their height
   (`floor-controls-resized`, `till-app.ts:24968`) into `--wt-floor-controls-height`, which the
   messages' `bottom` reads (`widgets/floor-bar.ts:28–36`). The shell writes 0 into that variable
   whenever the floor's controls go (`widgets/till-shell.ts:538`, `:788`), so the order screen
   does NOT share it (watcher 07:23, point 2): it emits `order-dock-resized` with its whole dock's
   height (draft bar plus foot) while it shows, and 0 when it disconnects; `till-app.ts` writes
   that into a variable of its own, `--wt-order-dock-height` (declared 0 beside the floor's), and
   the messages' `bottom` takes the larger of the two. No write order decides anything. The
   Served message, Undo and the other `.submitted-toast` messages then sit `--wt-space-2` above
   the dock.
5. **Back to the floor** stays the shell's **Floor** (lane F's top bar); 9a adds nothing there
   (question 4).
6. **Size** (estimates, added / removed lines; watcher 07:23, point 5). The screen is at 7,452 of its
   7,500 cap on main and 7,451 once #4641 lands (`git diff --numstat`: +5 / −6); it ends no longer
   than 7,451: the foot's markup and styles go in the new widget; `#footFixed`, the Total row, the
   fixed-foot styles and the merged `#payHeadSection` go.

   | File | Code | Tests |
   | --- | --- | --- |
   | `widgets/order-foot.ts` (new) | +120 | `order-foot.test.ts` +120, `order-foot.a11y.test.ts` +40 |
   | `state/foot-amounts.ts` (new) | +50 | `foot-amounts.test.ts` +120 |
   | `till-table-order-screen.ts` | +60 / −80 | `…order-foot.test.ts` (new) +350; `…panel-total.test.ts` about +30 / −30 (Total → Pay and Still to pay); other screen tests pinning Send all, Total or the fixed foot about +60 / −60 |
   | `till-app.ts`, `widgets/floor-bar.ts` | +12, +3 / −1 | the A1211 `till-app` test +120 |
   | `packages/ui` icons (up chevron) | +5 | — |
   | strings (EN, ES) | +6 / −2 | — |
   | guides (EN, ES), `design-system.md`, backlog | about +40 / −40 | — |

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
  the screen); the two existing Total tests (`panel-total.test.ts:50`, a colleague's draft counted;
  `:79`, the recovery copy left out) move onto Pay and Still to pay, with no case where both drafts
  are present, which cannot happen; Pay's amount with an unsent dish counts it (the owner's
  "everything ordered"); Still to pay hidden with one bill owing and shown with two; Pay with unsent dishes shows the sentence above the foot and opens nothing; Pay on a
  presented bill dispatches `pay-presented`, on an open one opens the sheet; a part-paid bill off the
  sheet keeps "Pay with bill payments" in the flow; no draft shows Pay only; Menu shows the menu;
  Order opens with the newest row clear of the dock; the dock's bottom is the window's bottom at
  390×844, 844×390, 800×1280 and 1280×800, both with a one-dish order (fails if the dock sits under
  short content) and a long one, and an opened last row scrolls above it.
- A1211 (`till-app` test): at 390×844 and 1024×768, with the Served message up, the point at the
  centre of Pay, Send, Fire, Move to… and Remove is that button (`elementFromPoint`), and the
  message's bottom is above the dock's top, checked after opening a table from the floor and again
  after going back to the floor (where the message sits above the floor's controls, the order's
  height back at 0). Fails on today's placement.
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
amounts; (3a) the dock at every width, with Send and its count, Menu, the no-draft case and the
re-anchored scroll helper; (3b) Pay moved into the foot, the merged pay section, the "send first"
sentence, Total removed and Still to pay (watcher 07:23, point 4); (4) A1211; (5) guide and docs. finish-branch's wave (Codex run-it and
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
   at this table** stays only while more than one of the table's bills still owes money, counting
   this bill's unsent dishes, until the bill dropdown lands. Cleared 07:19; "more than one bill"
   defined at 07:23.
2. **Send with nothing new.** No frame draws it. Default: "Send", quiet and disabled.
3. **The way back from Menu before 10b lands.** Default: the switch stays on the Menu view only.
4. **"‹ Floor".** The shell already shows **Floor** on the order screen (lane F's top bar, without
   the ‹). Default: 9a adds nothing; the ‹ is lane F's, listed as a difference in the pictures.
5. **Build before or after 10b (#4631, waiting for the owner's pictures).** Default: start on main
   now, and rebase onto 10b if it lands first; whichever lands second removes the switch for good.

2026-11-30, as built: Still to pay adds up each bill's own balance (the bill on screen at Pay's amount; since A1685 on 2026-11-30, each other bill with its saved unsent dishes), the Menu/Order switch is gone (watcher, 2026-11-29 15:00), and the bill switcher and the ⋮ heading show Pay's figure (watcher, 2026-11-30 01:00). On a bill holding a discount, Pay, the switcher, the ⋮ heading, Still to pay and the menu's Order amount take the box's quote of the bill with its unsent dishes (Codex review, 2026-11-30).

# Till redesign, order screen PR 9d: selecting rows

2026-12-12: 9d-3 below is replaced by [the several-dishes plan](2026-12-12-n-9d-3-several-sent-dishes.md); the owner chose several at once.

Plan read: lane N's receipts (till-order-9d/plan-read.md), folded in. Cleared by the watcher on 2026-11-30 at 20:49 with five changes: the header is its own first PR (#4849, landed); 9d-3 splits into 3a and 3b; 9d-3 takes the full review wave; the sent foot follows frame `bi` 1's caption; 9d-3's refusal case must not repeat a moved one. Owner answers: A, one dish at a time; C, keep «Cancelar…».

Lane N, item TILL-REDESIGN-ORDER, PR 9d of the [split](docs/superpowers/plans/2026-11-26-till-handheld-redesign-pass-1.md)
(row "N · 9c, 9d Courses": "Select rows for Send these, Move, Remove, Comp, Void and Move to station,
with existing checks and PIN prompts. 9d follows 9c."). Design: §4 "(pass 2) Courses, dragging and
selecting" and its 2026-11-27 changes; §14.1 (`af` 3's foot is `bi` 1's); §14.2 "Selecting or
joining header" and "The foot"; §14.4 "Selecting" and "Undo after removing". Built on
[9c's plan](../till-order-9c/plan.md) as if 9c-1a, 9c-1b and 9c-2 have landed.

Line numbers are main at `654c9492a2` (before 9c). `origin/main` is now `b8f39be57a`, with no
change under `apps/till`. The screen is 7,442 lines today; 9c's plan expects about 7,106 after it.

**Fiscal and box: no change to either.** 9d changes no server file, no fiscal code and no request a
till sends. One thing to know: Comp and Void already reach box paths that can issue an invoice when
they leave a bill fully paid (`issueIfFullyPaid`, `apps/server/src/adjustments-api.ts:261`,
`apps/server/src/line-cancel-api.ts:416`). 9d-3 changes only where staff start those actions.
Literal tests pin each event's detail, and the app's cancel and comp windows still show the dish and
a quantity for a person to confirm before anything is sent. Open point 7 asks who lands it.

**Four PRs**, each leaving main working with a change staff can see:
- **9d-1**, the header and selecting new dishes;
- **9d-2a**, the draft bar giving way to the selection foot;
- **9d-2b**, only grips at rest, the "Move to" sheet, and the help;
- **9d-3**, selecting sent dishes, with Comp, Void and Move to station leaving the dish window.

The coordinator asked for three PRs, and for 9d-1c to be split again if it ran past about 3 hours.
It does, so the middle one is two (see "Size").

## What staff can do when each lands

**9d-1.** Hold a new dish's row (not its grip) and the screen switches to selecting:
- a dark header says "1 selected", with **Cancel** at its right;
- each new row shows a tick box where its grip was, and the held row is ticked and light blue;
- taps tick and untick rows, including single rows of an unfolded dish;
- the foot becomes a red bin, **Move** and teal **Send these 2 now**.

The bin removes the ticked dishes at once, with 9c-2's Undo bar. **Move** opens today's move choice.
**Send these** sends only the ticked dishes, to be made now. Cancel, Escape or unticking the last
row ends selecting. Today's tick boxes and draft bar still show at rest.

**9d-2a.** The draft bar (Move to…, Remove, Fire) is gone. Ticking one of today's boxes now starts
selecting too, so the selection foot is the one place to act on ticked dishes.

**9d-2b.** At rest, a new row shows only its grip, as `af` 1 draws it. A keyboard or screen-reader
user reaches a tick box in each row's grip column; ticking it starts selecting. **Move** opens a
sheet headed "Move to". The help bubble on **Send** explains holding a dish.

**9d-3.** Hold a sent dish's row and selecting starts on sent dishes. The foot offers **Void**,
**Comp** and **Move to station**:
- each opens today's window for those dishes, with today's checks and manager PIN prompts;
- they act on one dish's lines at a time, which can include several served dishes of one dish.

The dish window's **More** no longer lists Comp…, Comp served…, Void…, Void served… or Move to
station…. Only the Change dish fields keep a Void… and a Comp…, where they answer a refused or
lowered count.

## The frames it builds to (`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html/`)

Measured from `af-light.html`, `bi-light.html` and `base.css`. The dark files differ only in theme.
- **Selecting header**, `af` 3 `.selhdr` (and `x` 1 `.ehdr`, the same shape):
  - 56 tall, padding 0 12 0 16, gap 8;
  - fill `--wt-color-text`, text `--wt-color-surface`;
  - title 18 bold, taking the free width;
  - **Cancel**: 40 tall, padding 0 14, radius 8, a 1px border in the text's colour, weight 600.
  - In the frames it takes the place of the top bar and the bill box. What stays below it is in
    step 6.
- **Rows while selecting**, `af` 3 and `bi` 1:
  - `.r .box`: 24 square, radius 6, 2px `--wt-color-border`, 8 in from the left, in the grip's
    36 px column;
  - ticked (`.selr .box`): `--wt-color-primary` fill and border, `--wt-color-on-primary` `check` at 16;
  - a ticked row (`.r.selr`) is `--wt-color-surface-lifted`;
  - an unfolded dish's own row has a box, and so does each single row under it (`.r.sub`);
  - the arrow column is empty while selecting (`.c` is drawn empty);
  - sent rows have no box while new rows are chosen.
- **Selection foot**, `bi` 1 `.selbar`:
  - padding 10/12/22, gap 8, white, a 1px line above, and no shadow (`.dock` has one);
  - buttons are `.btn`: 52 tall, radius 8, 16 weight 600;
  - from the left, the bin `.btn.bin`: 52 by 52, a 1.5px danger border, danger icon, named "Remove 3";
  - then an outlined **Move**;
  - then **Send these 3 now**, teal, taking the rest of the width.
  - Bin colours: `--danger` `#b3261e` light and `#ff7f73` dark, the same values as 9c-2's bin area.
- **Not drawn anywhere:** the foot when sent dishes are ticked. `bi` 1's caption says only: "If a
  sent dish is ticked, the bin gives way to Comp and Void, as the spec says". It goes to the owner
  before 9d-3 is built (owner question B).
- **Frames out of date (§14.1):** `af` 3's foot ("Move to…", "Send these 3 now") is replaced by
  `bi` 1's. No frame §12 turned down is used. `h` 3 (Move dishes between bills) is a different
  screen.

## What exists today, and what the box does

**Ran** (each in a throwaway worktree, since removed):
- **The box sends a subset.** `order-drafts.db.test.ts` "leaves the lines not submitted in the open
  draft, in their positions, and sends the rest later" passes.
  - Control: I changed the delete at `apps/server/src/order-drafts.ts:948` to delete every draft
    line, and that test failed.
- **Today's Fire sends only ticked dishes.** `till-table-order-screen.direct-send.test.ts:79` passes.
- **Today a hold opens details.** `drag.test.ts:385` (a still hold on a new row opens the line
  editor) passes. So do `sent-orders.test.ts:1148` and `:1664` (a hold on a sent row sends
  `sent-line-info`).
- **Can a browser test reach a checkbox that is hidden until it has keyboard focus?** On
  `b8f39be57a` I wrote a throwaway test in `apps/till/src` (Chromium, Playwright provider). It drew a
  52 px row in a shadow root with a 24 px checkbox in the grip column, hidden with the repo's
  `visuallyHiddenStyles` unless `:focus-visible`. Results:
  - **Control, visible box:** `userEvent.click` toggles it.
  - **Control, `display: none`:** `userEvent.click` times out ("locator.click: Timeout 3000ms
    exceeded"), and the box stays unticked. This is the failing case.
  - **Hidden until focus:** `userEvent.click` times out exactly like `display: none`. **So tests
    cannot click it with `userEvent`.** The same happens with the grip drawn over it.
  - **`element.click()`** ticks it, whether hidden, or hidden under the grip.
  - **Tab, then Space** reaches it, shows it at 24×24 (1×1 at rest), and ticks it. So does
    `focus()` then Space: Chromium counts a scripted focus as `:focus-visible` here.

**Read:**
- **Selection today:**
  - It is a `WeakSet` of draft lines on the screen (`till-table-order-screen.ts:2070`), toggled at
    `:2793–2797`.
  - Every new row draws a tick box (`data-draft-select`, `role="checkbox"`, `:4707–4721`), except on
    a locked order (`:4704`).
  - Its label is `draftSelectLabel` (`widgets/draft-row.ts:131–143`).
  - Sent rows have no selection.
- **The draft bar** sits above the foot whenever the order has a new dish (`:3234–3248`). It holds:
  - **Move to…** (`:4932–4953`), which opens a `wt-dialog` (`:5065`);
  - **Remove** (`:4955–4966`), which calls `#removeDraftLines` (`:4969–4981`); 9c-2 gives that Undo;
  - **Fire** (`data-draft-action="fire-selected"`, `:4909–4930`), which calls
    `#submitArrangement(store, true)` (`:4855–4894`);
  - the help badge `help.order.send`.

  The foot's **Send** is the same call with `false` (`:3264–3285`).
- **Send these needs no box change.**
  - `fireGroups` (`state/draft-layout.ts:171–180`) makes one "fire" group of the ticked dishes that
    can be sent.
  - The app names only those lines' ids (`till-app.ts:14374–14376`), and the allergy check covers
    them only (`:14382`).
  - The box places only the named lines and keeps the rest in the draft
    (`apps/server/src/order-drafts.ts:886–890`, `:947–954`).
  - So **Send these N now** is today's Fire with a new label.
- **Holding a new row today** (`Gestures`, `packages/ui/src/gestures.ts:6`, 500 ms; screen
  `:1961–1972`):
  - a hold that then moves drags the row (`#pressDraft`, `:2105–2147`);
  - a hold let go without moving opens the line editor (`#openHeldDraftLine`, `:2225–2236`).
  - 9c-1b moves dragging to the grip and keeps a row hold as a second way to drag.
  - On this screen, new rows are `draftRow`s, so `till-basket`'s own long press never reaches them.
- **Holding a sent row today:** `till-sent-orders`' long press calls `#info`
  (`widgets/sent-orders.ts:213–222`, `:582–598`). The screen and app tests open the dish window
  through More → Dish details (`widgets/sent-row-open.ts:218–232`) instead.
- **An unfolded sent row's single rows share lines.** `sentPortions`
  (`state/sent-portions.ts:53–77`) turns a line of quantity 2 into two rows, `<id>#0` and `<id>#1`,
  of the same line.
- **Comp, Void and Move to station today** are in the dish window's **More** (`#sentLineMore`,
  `:3852–3897`). They all go through `#actOnSentLine` (`:3799–3849`).
  - **Its guards, in order:**
    1. the window's pending dishes are still the ones shown (`pending === this.sentLinePending`);
    2. the screen is connected, and neither `busy` nor `groupCommandBusy`;
    3. an unsaved Change dish edit asks first (`#sentChangeHeld`, `#askSentChangeLeave`);
    4. the dishes are read again through `#sentLineInfo()` (`:3511–3524`), which refuses when the
       sent orders are missing or unread, or when the till connection (`api`), the party, the bill
       or the service visit has changed since the dishes were chosen;
    5. `#sentPortions` (`:3549–3560`) finds every line in the same state and checks they form one
       row (`formsOneSentRow`, `state/sent-sections.ts:112–127`);
    6. the action's own check:
       - **Void:** `#canVoidSent` (`:3745–3760`): not cancelled-but-charged, not served on a settled
         bill, not abandoned, not locked or sending;
       - **Comp:** `#sentCompTarget` (`:3767–3797`): the bill is open and something is still priced;
       - **Move to station:** `#canMoveSent` for every line (`:3714–3732`): queued, movable, not
         started.
  - **What each then sends:** Void sends `cancel-item`, Comp sends `adjust` and Move to station sends
    `move-station`.
  - **Comp served…** and **Void served…** act on the served dishes beside a row
    (`#sentServedApart`, `:3502–3511`).
  - **The app's own guards don't depend on which button sent the event:**
    - `#onCancelItem` (`till-app.ts:15574–15640`): one cancel at a time, the bill unchanged, the
      box's consent read;
    - `#onAdjust` (`:16083`): one adjustment at a time, the reasons loaded, a preview;
    - `#onMoveStation` (`:15126–15200`): the bill choice and session still current.
  - **Who may approve:** when the box says approval is needed, the app lists who can approve and asks
    for their PIN. For Void: `listRefundAuthorizers`, `#onCancelApprover` (`:15716–15770`). For
    Comp: `listApprovers` (`:16247–16280`).
  - **The box** checks the device profile and the person together (`requireSession` with
    `take-orders`):
    - cancel: `line-cancel-api.ts:338`;
    - comp: `adjustments-api.ts:213`;
    - station move: `till-order-line-routes.ts:138`.

    Its Void works on one row of identical dishes (`line-cancel-context.ts:85–87`).
- **The screen head** (`:3119–3136`) holds:
  - the title and the table's menu;
  - `head-actions`: table status, bill controls, the dining choice and back;
  - `#notices()`: the bill-gone notice and print problems;
  - `#allergyHeading()`: the table's allergies.
- **The screen's `busy`** is `submitting || invoiceRecipientReading || bill printing`
  (`till-app.ts:23983`).
- **Nothing in 9d needs `till-app.ts`** (25,134 lines, limit 25,250). `sent-orders.ts` is at 990
  lines against the default limit of 1,000. The screen's limit is 7,500.

## 9d-1: the header and selecting new dishes (about 4 h)

1. **`wt-selecting-header`** (new, `packages/ui`, built first in the PR), to `af` 3 `.selhdr`.
   - **Count:** the title goes in a `role="status"` region. The header stays mounted while the order
     shows, drawn only while selecting, so the region exists before its first text and "1 selected"
     is read out.
   - **Cancel:** a real button that sends `wt-selecting-cancel`; Escape inside the header does too.
   - Cancel is `--wt-tap-min` tall; the frame's 40 is a listed difference.
2. **`state/order-selection.ts`** (new, pure), new-dish half only.
   - It holds the ticked draft lines: today's `#selected` set moves into it.
   - It counts dishes with `newOrderItems` (open point 2).
   - It says what the foot offers: bin, Move and Send these, with their counts.
   - It drops lines that have gone.
3. **`widgets/selection-foot.ts`** (new) draws `bi` 1's foot in `wt-foot-button-bar layout="row"`.
   - **Bin:** the `menu-delete` icon (9c's choice). It uses the secondary variant with `--wt-action-text`
     and `--wt-action-border-color` set to danger (`packages/ui-core/src/components/wt-button.ts:90–94`),
     and is named "Remove 3".
   - **Hooks:** the buttons keep today's `data-draft-remove`, `data-draft-move` and
     `data-draft-action="fire-selected"`.
   - **Disabled:** all three are greyed by `#draftActionsBusy` (`:4897–4903`). That covers the
     device zone's allowance (`draftActionsAllowed ?? orderingAllowed`), sending, a lock and
     `groupCommandBusy`. The bin is also greyed when nothing ticked is editable (`#canEditDraftLine`),
     and Send these when nothing ticked can be sent.
4. **`screens/draft-selecting.ts`** (new) owns selecting.
   - **Starts** on a 500 ms hold of a new row's own button (`data-draft-row`) or an unfolded dish's
     row, finger still down. The row turns light blue at once. Moving after that does nothing.
   - **Rows already ticked** through today's boxes stay ticked. While selecting, the draft bar is not
     drawn.
   - **Ends** on Cancel, Escape, unticking the last row, a bill switch, leaving, the Menu view, the
     set-menu Bill view, or a locked order.
   - **While the screen is busy** (printing the bill, say), the foot is greyed and the ticks stay.
   - **Ignored:** a hold on the grip (9c-1b's drag), on the opened row's controls, or on a locked or
     sending order.
5. **Hold changes meaning.** 9c-1b's row-hold drag goes from `screens/draft-drag.ts`; the grip is
   the only drag. `#openHeldDraftLine` and its `longPress` go. The line editor is still a tap, then
   **Options**.
6. **What gives way to the header:**
   - the title, the table's menu, and `head-actions` (table status, bill controls, dining choice,
     back);
   - on a till, only the order column's head; the menu column stays usable (open point 6).

   **What stays, under the header:** `#allergyHeading()` and `#notices()` (the bill-gone notice and
   print problems). The frames don't draw them, but the allergy summary is a safety rule and sits
   right where **Send these** is pressed.
7. **Rows while selecting:**
   - each new row's grip slot shows the box, the ticked row is light blue, and the arrow and the
     last-added colour are not drawn;
   - a tap ticks or unticks, and does not open the row; the opened row closes when selecting starts;
   - ticking an unfolded dish's own row ticks all its single rows;
   - today's lead tick box is hidden, so each row has one box.
8. **The foot.** `#orderDock` (`:3234`) draws the selection foot in place of the draft bar and the
   foot, so the Undo bar and the Served message still sit above the dock (A1211).
   - **Bin:** calls `#removeDraftLines` with the ticked dishes; 9c-2 shows "3 dishes removed" with
     Undo. Selecting ends.
   - **Move:** opens today's move choice (9c's course names, + New course). After a choice,
     selecting ends.
   - **Send these N now:** calls `#submitArrangement(store, true)`. While the send is under way
     (`store.sending`), the ticks stay. When the dishes have left the draft, selecting ends. When
     nothing was sent (the allergy question was closed, or the box refused), the same rows stay
     ticked.

## 9d-2a: the draft bar gives way (about 3.5 h, mostly tests)

9. **Ticking at rest starts selecting.** A tick on one of today's boxes starts selecting with that
   row, exactly as a hold does.
10. **Removed:**
    - `#draftBar`, `#draftMoveButton`, `#draftRemoveButton` (`:4909–4966`);
    - the bar's styles (from `:1141`);
    - `table.move_line` and `table.draft_actions`, as the dialog heading and the badge label.
11. **Stays until 9d-2b:** the boxes are still drawn at rest, so tests that click them keep working.

## 9d-2b: only grips at rest, the sheet and the help (about 2.5 h)

12. **The box hides until focused.** The always-on lead box (`:4707–4721`) gives way to a real
    checkbox in each row's grip column: `data-draft-select`, named with `draftSelectLabel`, hidden
    with `visuallyHiddenStyles` until `:focus-visible`. Focused, it is drawn as the frame's box,
    painted over the grip. Ticking it starts selecting (open point 5).
13. **"Move to" sheet.** `#draftMoveDialog` (`:5065`) becomes a `wt-sheet` headed "Move to", with
    one `wt-menu-row` per choice: the course name, and the pill word muted at the right.
14. **Help.** The `help.order.send` badge moves to the foot's **Send** (`widgets/order-foot.ts:110–122`),
    reworded to say what nobody finds by trying: hold a dish to choose some.

## 9d-3: selecting sent dishes (about 4 h)

15. **`widgets/sent-select.ts`** (new) holds the sent rows' half.
    - **Hold:** `till-sent-orders`' `longPress` (`:213–222`) sends `sent-select` with the row, not
      `#info`.
    - **Ticks:** `sent-row.ts` draws the box in the empty grip column when the panel's `selecting` is
      on, with the light blue, the hidden arrow and the focus-shown checkbox.
    - **Taps:** a tap ticks, and does not open or serve.
    - **Left alone:** a Serve button's hold and a held heading's drag.
    - **File size:** to keep `sent-orders.ts` under 1,000 lines, `#info`'s member building
      (`:582–598`) and `#pressLine` (`:613–625`) move into the new file. If it is still over,
      `#rowsOfModel`, `#unfoldedRow` and `#portionsOf` (`:626–655`) move too.
16. **Ticked by line, not by drawn row.**
    - The sent selection is a set of (bill, line id, state) keys.
    - Ticking any single row of an unfolded dish ticks every single row drawn from the same line,
      since they are one line (`sent-portions.ts:53–77`).
    - **"One row"** is `formsOneSentRow` over the ticked lines, checked as today by `#sentPortions`.
      So several served dishes of one dish, each its own line after single serves, act together, as
      today's **Void served…** does.
    - Ticks in two states (served and not served), or of two different dishes, grey the three
      actions and show the hint (owner question A).
    - `order-selection.ts` gains this sent half, and `selection-foot.ts` its sent buttons.
17. **One shared action that keeps every guard.** `#actOnSentLine` splits:
    - **The dish window keeps:** guards 1 and 3 (its own pending dishes, and the unsaved Change dish
      question), then closing itself.
    - **The shared `#sentAction(chosen, action)` takes guards 2, 4, 5 and 6:** connected, not busy,
      not `groupCommandBusy`; the sent orders read and current; `#sentPortions`; then `#canVoidSent`,
      `#sentCompTarget` or `#canMoveSent`.
    - **For the foot,** the selection records the till connection, party, bill and visit when its
      first sent line is ticked. Guard 4 compares those, as `#sentLineInfo()` does for the window. A
      new visit on the same bill sends nothing.
    - It then sends today's `cancel-item`, `adjust` or `move-station`. The app's guards, approver
      lists and PIN prompts run unchanged.
    - A part-served folded row's Void and Comp take the dishes not yet served, as **Void…** does
      today. Ticking the served single rows instead takes those.
    - Selecting ends when the window opens. A window closed without acting leaves the dishes
      unchanged.
18. **One kind at a time.** While new dishes are ticked, sent rows show no box, and the other way
    round (open point 1).
19. **Removed from `#sentLineMore`:** Move to station…, Comp…, Comp served…, Void… and Void served…
    (`:3873–3895`). It keeps Fire now and Not served. **Stays in the dish window:**
    - the Change dish fields' lowered-count **Void…** (`data-sent-change-void`, `:4055–4061`);
    - the refusal's **Void…** and **Comp…** (`:4116–4117`).

**Strings (EN / ES).** The Spanish uses tú and "orden del plato" as §7.18 says. Keys land with the
PR that uses them: 9d-1 the new-dish ones, 9d-3 the sent ones.

| Key | English | Spanish |
|---|---|---|
| `table.selected_count` | "{n} selected" | «{n} seleccionados» |
| `table.selected_count_one` | "1 selected" | «1 seleccionado» |
| `action.cancel` (reused) | "Cancel" | «Cancelar» |
| `table.move` | "Move" | «Mover» |
| `table.move_to` (9d-2b) | "Move to" | «Mover a» |
| `table.send_these` | "Send these {n} now" | «Enviar estos {n} ya» |
| `table.send_these_one` | "Send 1 now" | «Enviar 1 ya» |
| `table.remove_count` | "Remove {n}" | «Quitar {n}» |
| `table.select_void` (9d-3) | "Void" | «Anular» (owner question C) |
| `table.select_comp` (9d-3) | "Comp" | «Descuento» |
| `table.select_station` (9d-3) | "Move to station" | «Cambiar de estación» |
| `table.select_one_row` (9d-3) | "Void, Comp and Move to station take one dish at a time." | «Anular, Descuento y Cambiar de estación van de plato en plato.» |
| `table.select_line` (reused for sent rows) | "Select" | «Seleccionar» |
| `help.order.send` (rewritten, 9d-2b) | "Send sends every new dish that can go… Hold a dish to choose some, then send just those now, move them or remove them." | matching Spanish |

- **Retired in 9d-2a:** `table.move_line` and `table.draft_actions`.
- **Retired in 9d-3**, if nothing else uses them: `table.comp_served` and `table.void_served`.
- **Stays:** `table.group_fire`.

## Size (estimates, lines added / removed)

The affected tests were counted by search on `b8f39be57a`. Searching test files for
`data-draft-select`, `data-draft-remove`, `data-draft-move`, `fire-selected`, `draft-bar`,
`table.move_line`, `table.draft_actions` and "Move to…" finds **36 files and 265 references**:
- 84 references to the tick box, in 25 files;
- 159 to the bar's buttons or words, in 25 files;
- 23 to the `.draft-bar` class, in 9 files.

Of those:
- **About 34 places tick a box with `userEvent.click`**, in about 14 files. They break when the box
  hides (the run above).
- **11 files tick and also use the foot's Send.** Their meaning changes in 9d-2a, because ticking
  swaps the foot.
- The app-level helpers (`till-app-drafts`' and `till-app-parties`' `toggle`, `till-app-late-send`'s
  `tick`, the screen test's `draftToggle`) use `element.click()`. They keep working.

| PR | Production code | Tests | Tests vs production |
|---|---|---|---|
| 9d-1 | about +555 / −60: header +95, `order-selection.ts` +90, `selection-foot.ts` +90, `draft-selecting.ts` +170, screen +70 / −15, `draft-row.ts` +25 / −5, `draft-drag.ts` −25, `#openHeldDraftLine` −12, strings +16 | about +790 / −140: header token +90 and a11y +50, `order-selection.test.ts` +120, `selecting.test.ts` +290, `selecting.a11y.test.ts` +70, changed checks +170 / −140 | 1.4× |
| 9d-2a | about +30 / −160: screen +30 / −150, strings −4 | about +330 / −360: the bar's checks moved onto the selection foot, across about 25 files | over 2× (why below) |
| 9d-2b | about +85 / −60: focus box +30 / −15, sheet +40 / −35, help +12 / −8, strings ±3 | about +220 / −60: 34 tick sites changed (about ±40), Tab and Space +90, sheet +60, help +30 | about 2.6× (why below) |
| 9d-3 | about +325 / −85: `sent-select.ts` +100, `sent-orders.ts` +15 / −25, `sent-row.ts` +20, screen +100 / −55, `order-selection.ts` +40, `selection-foot.ts` +40, strings +10 / −4 | about +610 / −300: `selected-sent.test.ts` +260, a11y +60, dish-window tests moved once to the foot +230 / −240, sent-orders hold tests +60 / −60 | 1.9× |

- **Why 9d-2a's tests are over twice:** the production change is almost all removal (the bar).
  The tests that pinned the bar's buttons must now reach the same behaviour through the selection
  foot, and 11 files that tick and then Send must Cancel first or use Send these. These are changed
  checks, not new ones.
- **Why 9d-2b's tests are over twice:** the browser test tool refuses a hidden control, so every
  `userEvent.click` on a box must change. That is about 40 lines, plus the new keyboard cases.

**Hours:** 9d-1 is about 4 h. If it runs past that, the header goes first on its own (about 95 lines,
140 of tests); the till-only pieces stay together. 9d-2a is about 3.5 h. 9d-2b is about 2.5 h.
9d-3 is about 4 h.

Guides change by about ±30 in 9d-2b and ±50 in 9d-3. The screen goes from about 7,106 (after 9c)
to 7,160, 7,040, 7,065 and 7,110, all under its 7,500 limit. `sent-orders.ts` stays under 1,000.

## Tests, failing first (till and ui browser suites, real pointer events)

Each behaviour is tested once, at the code that owns it.

**9d-1**
- **`wt-selecting-header`:**
  - a token test: fill `--wt-color-text`, text and Cancel border `--wt-color-surface`, height 56,
    title `--wt-font-size-xl` bold;
  - Cancel and Escape each send one `wt-selecting-cancel`;
  - a11y in both themes, including that the first "1 selected" is read out (open point 3).
- **`order-selection.test.ts`:**
  - counts: two Bravas and one Burger make 3, and a weighed dish counts 1;
  - Send these counts only dishes that can be sent;
  - ticks of a removed line are dropped.
- **Screen:**
  - A 500 ms hold on a new row: the header reads "1 selected", the row is ticked and light blue, the
    foot shows the bin, Move and "Send 2 now", no editor opens and nothing moves.
  - The allergy heading and the bill-gone notice stay visible under the header.
  - A tap ticks another row, and the header reads the dish count. Ticking an unfolded dish's own row
    ticks its three single rows.
  - **Send these** sends exactly the ticked lines as one fire group, the same `sent` and `groups`
    that `direct-send.test.ts:79` pins for Fire. When the allergy question is closed, the rows stay
    ticked.
  - **Bin** removes with no dialog, shows "3 dishes removed" with Undo, and ends selecting.
  - **Move** moves every ticked dish, keeping the same line objects.
  - A grip drag moves one row and never starts selecting. While selecting, no grip is drawn.
  - Cancel, Escape, unticking the last row, a bill switch and a lock each end selecting with nothing
    changed. A bill print in progress greys the foot and keeps the ticks.
  - A device zone that does not allow draft actions greys all three foot buttons.
  - At 390×844, the foot and 9c-2's Undo bar are both whole, and `elementFromPoint` at Undo is Undo.

**9d-2a:** at rest, there is no `.draft-bar`. Ticking a box starts selecting, and the foot shows
Send these.

**9d-2b:**
- at rest, no box is visible;
- Tab reaches the row's checkbox, which is drawn 24 px and focused; Space ticks it and starts
  selecting;
- the "Move to" sheet moves on a tap;
- the help badge on Send opens its bubble in help mode.

**9d-3**
- **Starting:** a hold on a fired sent row ticks its lines, new rows show no box, and the foot shows
  Void, Comp and Move to station.
- **By line:**
  - ticking one single row of a "2 Estrella" line ticks both, and Void sends that one line;
  - ticking two served single rows of one dish (two lines) leaves Void enabled, and it sends both
    lines in one `cancel-item`;
  - ticks on two dishes grey all three and show the hint.
- **Literal pins** of each event's detail for one folded row:
  - `cancel-item` `{ lineId, lineIds }`;
  - `adjust` `{ kind: "comp", target }`;
  - `move-station` `{ workingOrderId, lineId, lineIds, name, stationId }`.

  These replace the comparison with the dish window, which 9d-3 removes.
- **The shared guards:**
  - one refusal through each shared check (settled-and-served for Void), showing the foot goes
    through `#canVoidSent`, as 9c does for its stale drag;
  - a service visit change while selecting: the foot sends nothing.

  The other refusals stay tested once, in today's tests, which move to the foot below.
- **Removed items:** the dish window's More lists none of the five, and the Change dish fields still
  offer their Void… and Comp….
- **PIN prompts:** the app's approver tests (`till-app-adjustments.test.ts`, the cancel-approver
  cases) re-run unchanged.

## Changed test checks (owner's 2026-10-05 rule; each PR lists before and after)

**9d-1, hold changes meaning.** Every test that presses and holds a new row or its tick box, found
with `rg pointerdown|hold(|holdDraftLine|touchGesture` in five files:
- **`drag.test.ts`:**
  - `:385` "a stationary hold opens the existing line editor…" becomes "…selects the row and opens
    nothing", keeping "does not move";
  - `drop()` (`:78`) holds the tick box, so its uses at `:194`, `:253`, `:268`, `:281`, `:290`,
    `:306`, `:340`, `:355` and `:371` move to the grip, with the same assertions;
  - `:208` (a drop on another mounted table) moves to the grip;
  - `:263` ("dragging a selected row moves all selected rows") becomes "Move moves all selected
    rows", with the same assertions on places and identity;
  - `:278` ("dragging an unselected row leaves the selected row") becomes "no grip is drawn while
    selecting";
  - the cancel, second-pointer, escape, outside and short-pan matrix (`:415`, hold at `:421`), the
    stale-drag matrix (`:443`, hold at `:463`, 9c's one stale-drag test) and the busy, sending and
    locked matrix (`:231`) move to the grip, with the same rows;
  - re-check `:314` (heading hold) against 9c-1b, which removes it.
- **`drag.a11y.test.ts`:**
  - `:121` "a real held mouse press opens details without the release click selecting the row"
    becomes "a real held mouse press ticks the row once, and the release click does not untick it";
  - `:58` holds the tick box to drag (`:68`), so it moves to the grip; its 44 px size check on the
    box (`:99`) moves to 9d-2b's focused box.
- **`open-row.test.ts`:**
  - `:392` "holding a row opens its details without opening it in place" becomes "holding a row
    selects it without opening it in place";
  - `:408` "holding an open row opens its details and closes the row" becomes "holding an open row
    selects it and closes the row";
  - `:424` "dragging a row to another group opens nothing" moves to the grip.
- **`new-order.test.ts`:**
  - `:595` "outlines the whole held row… and still moves it when dragged" becomes "a held row is
    ticked and light blue; the grip still moves it";
  - `:637` "moves a row pressed and dragged from the row itself" becomes "a row pressed and moved
    from the row itself is ticked and does not move";
  - `:658` "opens the dish's details once on a long press of its row that does not move" becomes
    "ticks the row once on a long press, opening nothing".
- **`arrangement-authority.test.ts`:** `prepare("drag")` (`:79–91`) holds the tick box, so it moves
  to the grip. Its users, such as `:236`, keep their assertions.

**9d-2a, the draft bar gone.** Ticking and acting keeps working through the same hooks. What changes
is any check of the bar at rest, its words, or the foot's Send after a tick:
- `order-foot.test.ts:133–137`, `:329`, `:334`;
- `till-app-order-dock-messages.test.ts:138–140`, `:190–192`, `:234`, `:278`, `:299`, `:413`,
  `:504–508`, `:590`, `:698` (the bar's place becomes the selection foot's, with selecting on);
- `action-bar.test.ts:453`, `:524`, `:537`, `:562`;
- `direct-send.test.ts:79`: "Fire sends only ticked dishes … and keeps the foot's Send available"
  becomes "Send these sends only ticked dishes; Cancel brings back the foot's Send". The same
  assertions on `sent` and `groups`.
- `new-order.test.ts:49–53`, `:218–247`, `:299–305`, `:368–435`, `:673–693`;
- `till-table-order-screen.test.ts:354`, `:572–581`, `:1300–1491`, `:1593–1649`, `:1789–1798`,
  `:2019–2052`, `:2209`;
- `arrangement-authority.test.ts:103–130`, `:216–263`;
- `a11y.test.ts:433`, `:462`, `:530–538`, `:620–624`;
- `new-order.a11y`, `direct-send.a11y`, `drawer-placement-retirement.a11y`, `set-menus`,
  `drafting`, `current-orders`, `dead-ends`, `help`, `menu-sheet`, `open-row`,
  `new-order-quantities` and `unavailable`, each at the lines the search finds;
- the app-level files `till-app-drafts` (24 references), `till-app-parties` (9), `till-app-late-send`
  (3), `till-app-allergy` (2), `till-app-menu-refresh` (1) and `till-app-set-menus` (1).

  Each of the 11 files that tick and then use Send either presses Cancel first, keeping its
  assertion on what Send sends, or uses Send these where it means the ticked dishes.
- Files that only check the bar is absent (`sent`, `sent-open-reveal`, `others`, `view-switch`,
  `line-detail`, `split-units`, `allergy`, `widgets/draft-row.test.ts`) are re-run. Each change is
  listed in the PR.

**9d-2b, the box hides.** The 34 `userEvent.click` tick sites become `element.click()` where a tick
is only setup. They become Tab or `focus()` then Space where the tick is what the test checks.
Assertions unchanged:
- `direct-send.test.ts:83–84`, `:133–134`, `:185`;
- `new-order.test.ts:171`, `:259–260`, `:544`, `:604`, `:676`;
- `arrangement-authority.test.ts:101`, `:117`;
- `drafting.test.ts:259`;
- `direct-send.a11y.test.ts:51`;
- `split-units.test.ts:253`;
- `drawer-placement-retirement.a11y.test.ts:112`;
- `a11y.test.ts:620`;
- `till-table-order-screen.test.ts:1265`, `:1796`;
- `till-app-drafts.test.ts:9342`;
- `till-app-allergy.test.ts:1182`;
- `new-order-quantities.test.ts:63`;
- `open-row.test.ts:169`;
- `current-orders.test.ts:923`;
- the six `userEvent.click(lead(…))` in `drag.test.ts`.

**9d-3, hold on a sent row:**
- `sent-orders.test.ts:1148`: "opens a held mouse press as information…" becomes "…selects the row
  and serves nothing on the following click".
- `sent-orders.test.ts:1664`, `:1694`: the same members, read from the selection's lines.
- `sent-orders.test.ts:1183`, `:1299` and `sent-orders.reorder.test.ts:265`: "information" becomes
  "selection" in what must not happen.
- `sent-row-unfold.test.ts:248`, `:259`: a hold on the arrow selects the row.

**9d-3, the dish window loses five items.** These move once to the foot, with the same assertions:
- `sent-actions.test.ts` (27 references);
- `sent-portions.test.ts` (15);
- `stations.test.ts` (7);
- `adjustments.test.ts` (4) and its a11y (1);
- `till-table-order-screen.test.ts` (3);
- `till-app-adjustments.test.ts` (2);
- `service-migration.a11y`, `populated-drawer.a11y`, `drawer-station-retirement`,
  `drawer-service-retirement` (1 each).

## Docs, pictures, review

- **Guides** (`apps/server/src/guide/{en,es}/`):
  - **9d-2b** rewrites `table-service.md` EN `:599` / ES `:635` ("tick their boxes and tap
    **Remove** in the bar") for hold, the bin, **Move** and **Send these**.
  - **9d-3** rewrites:
    - `table-service.md` EN `:405` / ES `:426` (Void on a paid bill);
    - EN `:568–572` / ES `:604–608` (Void served and Comp served become "unfold the row and tick the
      served dishes");
    - EN `:856` / ES `:907` (Comp);
    - `modifiers.md` EN `:106` / ES `:115` ("use **Void…**");
    - `kitchen-service.md` EN `:174` / ES `:198`, where **Move to station…** becomes **Move to
      station**.
- **`design-system.md`:** the selecting header, the selection foot and selecting rows (9d-1); the
  sent foot (9d-3).
- **Pictures:**
  - selecting new dishes beside `af` 3 and `bi` 1;
  - Undo beside `bi` 3;
  - the sent foot, which goes to the owner before 9d-3 is built.

  Phone 390×844 upright, light and dark, EN and ES. Light EN only at 1280×800 (till) and 844×390
  (sideways phone).
- **Known differences, listed with the pictures:**
  - Cancel is 44 tall, not 40;
  - the allergy heading and notices stay under the header;
  - the bin's 1.5px border uses the nearest line token;
  - the bin icon is `menu-delete`.
- **Review:** implementer subagents, task by task; finish-branch's wave; lane P's read; then the
  owner's OK.

## Keyboard and screen readers

Holding is never the only way:
- **The way in:** from 9d-2b, every new row has a checkbox in its grip column, and from 9d-3 every
  sent row does too. It is reached by Tab, drawn when focused and named "Select · Bravas ×2 · …".
  Space ticks it and starts selecting (tested for real, above). In 9d-1 and 9d-2a, today's visible
  tick box is the way in.
- **While selecting:**
  - the boxes are real checkboxes;
  - the header's count is a status region that is already mounted;
  - Cancel is a real button, and Escape cancels.
- **Focus:**
  - after Cancel, focus goes back to the first ticked row;
  - after the bin or Send these, it goes to the order's heading (`#draft-title`);
  - after a sent action, it goes to the window that opens.
- **The bin** is named "Remove 3", and its icon is hidden from screen readers.
- **Tab stops:** for new rows they stay as today's (box, row, arrow). Sent rows gain one each.

## Collisions (whoever lands second rebases)

- **Lane H, A1707 (top bar, not open yet):** the selecting header swaps in at the screen head
  (`:3120–3136`). Whoever lands second puts the swap on the other's head.
- **Lane H, A1709 (9b Counter foot):** `order-foot.ts` (the help badge, 9d-2b).
- **Lane D, A1710 (9e Pay and send):** Send these uses the same `submit-draft` path as today's Fire,
  so a pay-before-sending zone treats it as it treats Fire now. A1710 decides whether that zone's
  selection foot offers it.
- **#4790 (lane C, 12a, open):** screen (+113 / −41), `basket.ts`, `order-foot.ts` and both guides:
  the dock and the columns 9d-1 swaps.
- **#4774 (A1624-2, open):** dims the till's menu column while the menu box is open. That is the
  wide layout open point 6 keeps usable while selecting.
- **#4794 (A1621 6c, open):** `sent-orders.ts` (+3 / −7), `sent-row.ts` (+12 / −2), the screen and
  `strings.ts`: 9d-3's sent-row boxes and file size.
- **#4787 (Counter custom item, open):** `strings.ts` and the guides only.

## Questions for the owner (through the watcher)

These change or add to the approved design, so they need the owner, each before the PR named.

**A. Void, Comp and Move to station on one dish at a time** (before 9d-3).
- §4 lists them for sent dishes with no limit.
- The box's Void works on one row of identical dishes (`line-cancel-context.ts:85–87`), and each
  window names one dish.
- With ticks by line, several served dishes of one dish still act together.
- With two different dishes ticked, the three are greyed and a hint says why.
- **Recommend** this now, and several dishes at once later if staff ask.

**B. The sent foot, which no frame draws** (before 9d-3 is built, shown beside `bi` 1). From the
left: **Void** outlined red in the bin's place, then **Comp** and **Move to station**, outlined. None
is teal: there is no main action. **Recommend** this.

**C. Void in Spanish** (before 9d-3).
- Today Void is «Cancelar…», which would sit under the header's «Cancelar».
- **Recommend** «Anular» on the foot.
- Should «Anular» replace «Cancelar…» for every Void (the cancel window, the guides and the Counter)?
  That goes beyond 9d.

## Open points for the watcher

1. **One kind at a time.** While new dishes are ticked, sent rows show no box, and the other way
   round. `af` 3 and `bi` 1 draw no box on sent rows. Recommend one kind.
2. **What N counts.** `af` 3 counts dishes. `bi` 1 counts rows. The foot's "Send 6" counts dishes.
   Recommend dishes everywhere.
3. **The first count is read out** because the status region stays mounted. Recommend that, with the
   checkbox's own "checked" as the fallback.
4. **The dish window keeps its refusal and lowered-count Void… and Comp….** Recommend yes.
5. **The keyboard way in** is a checkbox hidden until it has keyboard focus, so the screen matches
   `af` 1 at rest. Tab and Space reach it in a real browser (run above). Recommend yes.
6. **On a till, the menu stays usable while selecting.** A dish added while selecting arrives
   unticked. Recommend yes.
7. **Who lands 9d-3.** It changes no fiscal code and no request, and literal tests pin each event.
   Recommend the lane lands it as ordinary till work.

## Plan read

From [plan-read.md](plan-read.md). Every finding is folded in:
- **I1:** 9d-1's changed checks list every hold of a new row or tick box in the five files.
- **I2:** I ran the hidden-checkbox test.
  - `userEvent.click` times out on it like `display: none`.
  - `element.click()`, Tab+Space and `focus()`+Space work.
  - I recounted: 36 files, 265 references, about 34 `userEvent.click` tick sites, and 11 files that
    tick then Send.
  - 9d-1c ran past 3 h, so it split into 9d-2a (the bar, ticking starts selecting) and 9d-2b (hide
    the box, the sheet, the help).
- **I3:** the sent selection is by line and state, and "one row" is `formsOneSentRow`, with tests
  for both cases.
- **I4:** the allergy heading and the bill-gone and print notices stay under the header, pinned by a
  test.
- **I5:** five PRs became four. The header joins selecting new dishes. 9d-2a and 9d-2b are one PR
  (9d-3), and the dish-window tests move once. Literal event pins replace the comparison.
- **I6:** questions A, B and C go to the owner.
- **I7:** every guard of `#actOnSentLine` is named, with which side keeps it. A visit-change case is
  added.
- **Minors:**
  - M1: the "one home" line is reworded;
  - M2: `modifiers.md` and its twin are added;
  - M3: busy greys the foot and keeps the ticks, and `store.sending` keeps them;
  - M4: the status region stays mounted;
  - M5: rows already ticked carry into selecting;
  - M6: what leaves `sent-orders.ts` is named;
  - M7: the foot is greyed by `#draftActionsBusy`;
  - M8: #4774 is added;
  - M9: test ratios are stated per PR, with why for the two over twice.

**Where I differ:** the coordinator asked for three PRs. It is four, because the reader's I2 and my
recount put 9d-1c past 3 hours, which the coordinator said to split. The two halves split where main
keeps working: 9d-2a still draws the boxes, so only 9d-2b's tests meet the hidden box. 9d-1 and 9d-3
each run to about 4 hours, over the 3-hour aim. The fallback for 9d-1 is above. 9d-3 stays whole, so
the dish-window tests move once.

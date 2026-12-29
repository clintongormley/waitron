# The till's sent-dish sheets: details, Cancel, Discount, Move to station (design)

> Superseded for cancellation amounts on 27 December 2026 ([A2361](../plans/2026-12-28-f-a2361-till.md)). Only **Cancel and refund** on a paid bill shows an amount.

> Superseded for the ⋮ sheet's allergen and diet facts by [2026-12-02-one-of-each-ui-design.md](2026-12-02-one-of-each-ui-design.md) round 13, 2026-12-02; the rest stands.

Status: approved by the owner in conversation on 1 December 2026 ("A", "but yes, i like this",
"go"), after seeing the mock-ups listed below. Decisions marked **owner** are the owner's, on
1 December 2026 unless another date is given. Decisions marked **my call** are the writer's (Claude,
the owner's design session) for the owner to check. Statements about today's code cite `file:line` on
`main` at `58fb5ef590` and come from reading the code, not from running it.

Builds on the [till handheld redesign](2026-11-26-till-handheld-redesign-design.md) (§4 the order
screen, §6 the menus, §14 the frames) and on the opened sent row the owner chose on 28 November as
"option C" (lane N's `receipts/till-order-8b/critique/option-c-*.png`; built in #4581).

## Why

On a box at `58fb5ef590` the owner opened a sent Bacalao's ⋮, got a sheet holding only "Dish
details", opened it, and from there reached "Cancel item". The owner: "This looks like it all needs a
rework", and, asked what felt wrong, "it is ugly and clunky".

The redesign drew the sent row and its ⋮ menu but never drew what those buttons open: no frame shows
Dish details, Cancel, Discount or Move to station. So the till still opens its pre-redesign windows:

- **Dish details** for a sent dish (`apps/till/src/screens/till-table-order-screen.ts`, the
  `[data-sent-line-dialog]` window, about `:3900–3975`): a centred dialog with an editable Quantity
  field marked required, "+ Add a note", "Change dish", "Mark served" (which repeats the row's Serve),
  a ⋮ of its own, and "Contains · Allergens not yet reviewed" beside "Recorded when sent".
- **Cancel item** (`apps/till/src/widgets/cancel-item-dialog.ts`): "Has preparation started?" as
  radio buttons, then "How many", then "What happens to the charge?" as a radio list, then Continue.
  When the answer is No, that list has one option, "Remove", which decides nothing.
- **Discount…** (`apps/till/src/widgets/adjustment-dialog.ts`): Free / A percentage / An amount, then
  the reason, how much, how many, a note.
- **Move to station** (`apps/till/src/widgets/station-choice-dialog.ts`).

Lane N's planned 9d-3 (`~/waitron-campaign-n/receipts/till-order-9d/plan.md`, "9d-3: selecting sent
dishes") moves where Cancel, Discount and Move to station START (the ⋮ sheet and the selection foot),
but says each "opens today's window for those dishes". Nothing planned replaces the windows.

## Words

**Owner, 29 November 2026** (recorded in memory, "product text and UI"): **Cancel**, never Void;
**Discount**, never Comp; Free (100%) is one way a discount is given. The redesign spec, option C's
pictures and the 9d plan still say "Comp…" and "Void…"; build the words below.

## Goals

1. Each sent-dish action is one sheet rising from the bottom, in the house's menu-sheet style, where
   most answers take one tap (**owner** chose this, approach A below).
2. No window offers a sent dish something it cannot do or that the row already does (Mark served, a
   quantity box, a single-option question).
3. The rules stay today's: who may cancel or discount, which reasons allow what, the limits, refunds
   on a paid bill, dishes given free coming back with a refund. This is a new face on today's rules,
   not new rules, except the two the owner changed on 1 December: an optional reason for the
   "still charge" and refund answers (2), and Change… taking the dish back to New order (4).

## Non-goals

- New dishes (not yet sent), except their discount (§3's last paragraph). Their opened row (7a) and
  options screen (PR 11) are separate.
- The bill's ⋮ menu and its choices (§6: full screens with Back).
- Changing what the box does, except the one recall route in 4. No other server route, request body or fiscal path changes (**my call**; if
  the builder finds one is needed, that is a deviation to raise, not to absorb).

## Anti-goals: what would make this a failure even if it worked

- A refund or a cancel that reaches the kitchen happens from one stray tap with no way back.
- A sheet hides a fact the old window showed and staff need (allergens, the note, who sent it).
- The sheets and the 9d-3 selection foot end up as two different ways to cancel.

## Approaches considered

Shown to the owner as `void-approaches.html` (below), all for "Cancel 1 of 2 Croquettes, sent, bill
unpaid, the kitchen hasn't said whether it started":

- **A · A sheet, one tap (chosen by the owner).** A sheet rises like the ⋮ menu. Each row is a whole
  answer ("Not started yet · take it off the bill · −€7.80"). One tap does it.
- **B · In the opened row.** The opened box grows to hold the questions as buttons. Never leaves the
  order, but cramped on a phone; a PIN or a refund needs another window anyway.
- **C · A full screen with Back.** §6's rule for the bill's menu. Room to explain, big buttons, a red
  button saying what will happen, but two or three taps plus the button, and it leaves the order.

## The design

Drawn in `sent-dish-sheets.html` (below), phones 1–5. Built on `wt-row-actions` with `bottom-sheet`
and `sheet-variant="menu"`, the sheet option C already uses; rows are `wt-menu-row` where they are
menu rows. §14.2 says new full-screen panels and bottom sheets are shared pieces in `packages/ui`;
a new sheet layout (the facts block, the answer rows with a description and an amount, the stepper
row, a step with Back) is added there, not drawn per screen.

### 1. The ⋮ sheet is the details (owner approved phone 1)

Tapping ⋮ on an opened sent dish raises one sheet. Its top is the dish's facts, read-only:
- a small heading line: "Sent 13:16 by Clinton · Kitchen" (who sent it, when, the station);
- the count, the dish's name and its price, as the row shows them;
- options and extras, and the note, on the next line;
- "Fired 12 min ago · 0 of 2 served" (or held, or served);
- the dish's allergens as small pills, the same source as the opened new row's (§4, 2026-11-27);
- under a line, the actions as menu rows: **Fire now** (a single held dish), **Undo served** (a
  served dish), **Change…** (see 4), **Discount…**, **Move to station…**, then below a divider and in
  the danger colour, **Cancel…**. A row shows only where today's code would offer that action for
  this dish and this person: today the dish window's More menu decides that
  (`till-table-order-screen.ts:3708–3753`, with `:3846–3847`); option C's sheet itself holds only
  Dish details (`apps/till/src/widgets/sent-row-open.ts:224–235`). The builder moves that decision to
  the sheet, unchanged.
- **A partly served row** (today's separate "Cancel served…" and "Discount served…"): Cancel… and
  Discount… open with one step first, two rows, "The 1 not served yet" and "The 1 served", then
  continue as below for that part (**my call**: one sheet asking which part, not two menu rows).

The separate Dish details window goes for sent dishes, and with it **Mark served** (the row's Serve
does it) (**owner** approved phone 1, which drops them).

### 2. Cancel (owner approved, phones in both mock-ups)

The sheet steps in place (a Back arrow at its top returns to the ⋮ sheet):
- **How many**, a `wt-stepper`, only when the row holds more than one;
- the answers as rows, each a whole answer with what it does to the bill:
  - bill not paid: **Not started yet** ("Take it off the bill", the amount), **Started, still charge**
    ("The bill keeps it; the kitchen stops"), **Started, don't charge** ("Take it off the bill");
  - the preparation question is asked only while the box says "not started" and some of the dish
    has been fired (today's `#asksPreparation`, `cancel-item-dialog.ts:293–298`). When the box says
    it is started (`consent.context.stage`, `apps/till/src/api/line-cancel-types.ts:5`), "Not started
    yet" is not offered; for a dish never fired the only answer is "Take it off the bill";
  - bill paid: **Cancel, still charge** and **Cancel and refund €7.80**, with any dishes given free
    that come back listed under the refund row ("Comes back with it, given free: …"), as today.
- **Started, don't charge** asks why: the venue's cancel reasons as rows (today it needs a reason and
  a preview, `till-app.ts:15703–15706`). One tap on a reason finishes, or "Other" takes a few words.
- **"Cancel and refund" works as today**: the till cancels the dish keeping its charge
  (`keep_charge` with `refundHandoff`, `till-app.ts:15847–15849`), then opens the receipt's refund
  screen with the amount filled in (`:15876–15890`), where the payment and card reader are chosen and
  the refund is confirmed. The sheet does no refund itself. Today's
  "refund it at a till" case (`cancel_item.refund_at_till`) stays a sentence in the sheet.
- **Reasons.** Today's till asks a reason for "still charge" and for a refund too, not only for
  "Started, don't charge" (`cancel-item-dialog.ts:398–404`; the box itself requires one only for the
  last, `apps/server/src/line-cancel-api.ts:184–189`). **Owner, 1 December: "ask it, but leave it as
  optional".** So "Started, still charge", a paid bill's "Cancel, still charge" and "Cancel and
  refund" step to "Why? (optional)": the venue's cancel reasons as rows, and a last row **No reason**;
  one tap on either finishes (for the refund, then opens the refund screen as above, carrying the
  reason when one was chosen). This relaxes today's till rule (`cancel-item-dialog.ts:398–404`) for
  those three answers only. "Started, don't charge" keeps its required reason, since the box requires
  it.
- Everything else finishes on the tap (see 6).

**2026-12-06 (A1762 PR 5b-1, as built for tables):** Back on the answers is named for the dish and
reopens the dish's ⋮ sheet; an answer shows its amount only where the till can know it (none for a
dish under a held discount, in a set menu, on a bill with a whole-bill percentage discount, when
a share is not whole cents, or when the bill's lines and its summary are not both at the revision the cancel's read names); after a changed read the sheet returns to the answers (or closes, saying the dish changed, when
the new read leaves nothing of the dish to cancel), its rows worked
out again and each amount shown only where the bill's lines and its summary, read again, are at the
revision the cancel's new read names. A refusal of the row's lines counts as a changed read only when
the bill, read again, lists fewer of the row's dishes; otherwise the sheet stays as it was and says
only "Request unsuccessful, please try again." (§6 keeps the step for other refusals). How many starts at one portion, as
phone A does. Two differences from the frames are kept: the rows have the shared sheet's line under
every answer (A1798, #5111) where the frames draw one above, and How many's number is the shared
`wt-count-row`'s 18 / 600 where phone A has 16.

**2026-12-06 (A1762 PR 5b-2, as built for the Counter):** the Counter's × and Cancel on a sent dish
open this sheet headed "Cancel {dish}", with no Back on its answers (the watcher's default for Q5);
Escape or a tap outside closes it. Its amounts follow the same rule as a table's, from the Counter's
own lines and discounts. A changed read, a refusal of the row's lines, or a refusal because someone
else changed the order reads the order again and opens the sheet afresh on what is left. The old
Cancel item window is gone.

**2026-12-07 (A1762 PR 5b-2, after its finish review and picture round):** on a wide till the Counter's sheet is the
tables' 412 px panel, placed by §9's rule against the basket row whose Cancel or × opened it, above
Pay; on a phone it still rises from the bottom. While it is open, that basket row is boxed as an
opened row is, as phone A draws the dish's row. On a table and on the Counter, a refusal because the box
no longer finds the dish counts as a changed read, so the sheet closes saying the dish changed once
none of it is left. On a table a refusal because someone else changed the order counts as one too,
as it already did on the Counter.

**2026-12-09 (A1762 PR 6b-2):** on the Counter, an extra's Cancel opens a sheet headed "Cancel
{extra}", beside the extra's basket row on a wide till and from the bottom on a phone, boxing that
row, and listing the venue's cancel reasons. One tap on a reason that needs no note cancels the
extra, or opens the PIN window when the box asks for an approver; a reason that needs a note steps
to a few words first. When the box's preview says the bill would reach zero or be fully paid, the
sheet stops instead and shows the bill's before and after with a button that cancels; it also stops
when what the bill has taken cannot be read (the owner's rule of 2026-12-07 for a step that would
close the bill, applied here by default; the dish's Cancel follows in A1762 PR 6c, watcher
2026-12-09).
`till-adjustment-dialog` is gone.

**2026-12-09 (A1762 PR 6c):** a dish's Cancel that would close a part-paid bill (bring it down to
what is paid, so the box issues its invoice or settles it) stops for a second tap, whichever answer
removes the charge: **Take it off the bill**, **Not started yet** or **Started, don't charge**. The
box decides: the cancel is refused, writing nothing, with the bill's total before and after, unless
the till says the close is confirmed; the sheet shows "The bill goes from {before} to {after}" and a
red button that sends the same cancel confirmed, with any approver's PIN already given. **Started,
still charge** never closes the bill and never stops (watcher 2026-12-09 06:51 and 10:08, applying
the owner's rule of 2026-12-07). The Discount and extra sheets keep their preview check. §6's
refusal words are not shown for this refusal: the sheet moves to the stop instead.

**2026-12-26 (A2369):** a Cancel no longer closes a bill that has no receipt yet, so this stop now
appears only on a reopened bill. A discount or a cancelled extra no longer closes one either, but the
Discount sheet and an extra's Cancel sheet can still stop for their preview.

**2026-12-27 (A2369):** a Cancel no longer closes a reopened bill either, so this stop is gone for a dish.

### 3. Discount (owner approved phones 3 and 4)

- **How many**, as in Cancel;
- **the venue's discount reasons first**, as rows, each saying what it allows and its limit
  ("Free, or a percentage · up to €30", "Up to 20%"), and a "Manager" mark where this person needs
  approval for it. Today the window asks the kind first and the reason after; reason first means the
  sheet offers only what that reason allows (owner approved phone 3);
- a reason that allows only Free finishes on the tap;
- otherwise a second step: **Free / % / €** (kinds the reason does not allow were drawn disabled; left out since 2026-12-08, below),
  quick amounts within the reason's limit plus a typed value, and one teal button saying exactly what
  will happen ("Make 1 Croquettes free · −€7.80", "Take 20% off 1 Croquettes · −€1.56");
- "Dish and extras" against a single extra (`comp.whole_dish`) stays where today's window offers it,
  as a row in this step (**my call**: phone 4 does not draw it; it is kept, not dropped).
- The till's own word stays "Discount…" (the 29 November decision).

**Every discount on the till uses this sheet (owner, 1 December, later the same day: "yes").** On
a Counter the owner met the two other ways in to `till-adjustment-dialog`
(`apps/till/src/widgets/adjustment-dialog.ts`): **Discount…** on a dish still in the basket, and
**Discount the bill** ("Discount the whole bill"). Both take this decision's sheet too: the reason
first, then Free / % / € with quick amounts and the one button that says what happens. For a dish
not yet sent there is no How many step when its count is 1; for the whole bill the button reads
"Take 20% off the bill · −€4.20" and "Dish and extras" does not apply. This narrows the first
non-goal: new dishes stay out of scope except for their discount.

**2026-12-07 (A1762 PR 6a-1):** a table's sent dish's Discount… is this sheet; every other way in
still opens `till-adjustment-dialog` for now. The button's amount is the box's preview of the
choice, never the till's own sum. A reason that allows only Free finishes on the tap unless the
bill would reach zero or be fully paid: then the sheet stops with the bill's before and after and
the button, for a second tap (owner, 2026-12-07 09:08, question 7: "Second tap when it would close
(Recommended)"). It also stops when the box's preview adds a fact (a set menu's discount
replaced, a nearest amount, a bill change other than the discount), showing it, or when the till
does not know what the bill has already taken: the plan's choices, cleared by the watcher on
2026-12-07 at 02:52, not the owner's. How many starts at one portion, as Cancel's does and as phone 3
draws it (the design review of 2026-12-07). Differences from phones 3 and 4: phone 3's "Anything" is a list of the kinds the reason allows; the word is
Discount, not Comp; there is no "Manager" mark; "Dish and extras" is a row of tiles; a typed value
has the till's keypad; the preview's facts show as a muted line above the button; and there is no
optional note, only Add a few words where the reason needs one. After the design read of 2026-12-07: a
reason that opens a further step ends with a ›, as Cancel's answers and reasons that step on do; the
button does not repeat a typed € amount the box takes off exactly, and puts its amount on its own
line, without the dot, when words and amount do not fit one line; a typed value the sheet refuses
greys the button and shows the field's own sentence beside the field as it is typed. After the
second read: where some of the answer rows directly inside one list end with a ›, every other
shown answer row there keeps the ›'s room, so the amounts line up; with an extra chosen, the button
names the extra alone ("Make Peppers free"), as Back already names the dish; and a refusal the box
gives as `management.request_invalid` says only "Request unsuccessful, please try again.", the
owner's words for a failure with no known cause. Unlike Cancel, on that refusal it does not read the
bill again to see whether the dish changed.

**2026-12-08 (A1762 PR 6a-2):** on a table, a set menu's Discount…, Discount the bill and the
discounts check's Give a different discount open this sheet too, under the order column with no
Back; the whole-bill full-screen panel is gone. On the Counter, a dish's Discount…, Discount the
bill and the discounts check's Give a different discount still open `till-adjustment-dialog` until
PR 6b. The first step, with no Back, is headed Discount over a title naming the bill (as the bill ⋮
names it) or the set menu; a set menu is named without a count; How much draws only the kinds the
reason allows, and no kinds row when it allows one (DESIGN.md, Choosing one, owner 2026-12-08).

**2026-12-08 (A1762 PR 6b-1):** on the Counter, a basket dish's Discount… (its sheet's What row
also offers the dish's extras still charged and not already free, as a table's does), Discount the bill and Give a different
discount open this sheet; an extra has no Discount… of its own, and its Cancel keeps the adjustment
window until 6b-2.

**2026-12-29 (A2602):** the button under a typed € amount takes the discount off on the first press
when the box would take off exactly that amount and the sheet has nothing more to show. It stops for
a second press where a one-tap Free stops, with one difference: when the till's own lists do not
hold the bill (a Counter order missing from the parked orders, or a table whose bills could not be
read), Free stops, but a typed amount goes by what the box says the bill has taken, and stops only
if that cannot be read or leaves nothing to pay. A percentage keeps its two
presses. Enter in the typed field does what the button does; a held Enter counts as one press.

### 4. Change… takes the dish back to New order (owner)

Phone 1 dropped "Change dish" for sent dishes. Reading the code afterwards: today's Change dish edits
a sent dish the kitchen has NOT started (options, extras, a higher count, the note;
`till-table-order-screen.ts:3456` `#changeSentLine`; refused once started,
`table.change_dish_started`), and the box answers it with a RECALLED slip at the station and a fresh
ticket for the changed dish (`apps/server/src/working-order-line-edits.ts:121`, `:180`).

The owner's model, approved 1 December ("isn't change dish a way to recall it? and then it becomes
editable", then "y"): **Change…** in the ⋮ sheet, offered only while the kitchen has not started the
dish:
- at once, the box recalls the dish: its station gets today's RECALLED slip, so nobody starts it
  while the waiter edits, and the dish leaves the sent section;
- the dish appears in **New order** as an unsent dish, **already opened in place** (7a's opened row:
  − / +, Options, Note), under its course, keeping its options, extras and note;
- the waiter edits it with the same tools as any new dish, and **Send** sends it as a fresh ticket.
  Changing nothing and pressing Send sends it back as it was.

The word is **Change…** («Cambiar…»), not Recall: staff think "change the dish"; "recalled" is what
the station's slip says (**my call**, recommended to the owner with this text).

The recall is ONE box transaction that takes the sent line off and puts the same dish
into the order's draft (the plan settles which price it then carries, after checking what today's Change keeps). Never a cancel then a re-add from the till: a failure between
the two would lose the dish or bill it twice. This is a new box route (the only server change in this
design) and a risk trigger: it touches what the bill holds and the station's paper. Lowering the
count of a sent dish stays a Cancel (`table.change_dish_lower`). Today's refused-change window goes:
a dish the kitchen started while the sheet was open is refused with today's
`table.change_dish_started` words in the sheet, which then offers Cancel… and Discount… as usual.

**2026-12-02:** the owner's later answer on a started dish (`docs/backlog/kitchen.md`, "2026-12-02
(A1762…)") replaces "offered only while the kitchen has not started the dish" and the Cancel-only
lowering above. It also adds `kitchenAgreed` to the sent-dish change's request
(`PUT /api/working-orders/:id/lines/:lineNo`; A1762 PR 3b, watcher 2026-12-02 12:35), so "no other
request body" under Non-goals and "no request changes" under Risk no longer hold for that route.

**2026-12-03 (A1762 PR 4a):** Change… on a fired dish asks "Has the kitchen started it?" first;
a recall the box refuses as started opens today's Change dish window rather than showing words in
the sheet.

**2026-12-05 (A1762 PR 4b):** a Started answer, or a recall the box refuses as started, now shows
"The kitchen has started {dish}." in the sheet, with The kitchen can change it (the Change dish
window, saving with `kitchenAgreed`) and Cancel it instead… (Cancel item, with the money question).
The message names what happened and no next step (owner's rule of 5 Dec 2026).

### 5. Move to station (owner approved phone 5)

The stations as rows, the one making it now ticked ("Making it now"). One tap moves it.
Both stations are told as today.

### 6. Sent at once, no Undo (owner)

Every answer is sent to the box the moment it is tapped (**owner**, 1 December: "send at once",
choosing it over holding the change back for an Undo bar). While the box answers, the sheet shows the
tapped row busy and takes no other tap. When the box accepts, the sheet closes and the row shows the
result (the dish gone, its charge changed, its new station). When the box refuses, the sheet stays
open on the step the waiter was at, with today's refusal words for that code above the rows (as
today's windows show them, `till-app.ts:15926–16070`; on Discount, `management.request_invalid` is
the exception §3 notes), and the rows offered afresh from what the box
now says (for example, "Not started yet" no longer offered once the kitchen has started the dish).
There is no Undo for sent-dish actions; the path to any of them is already three deliberate taps
(⋮, the action, the answer).

### 7. A manager's PIN

Asked inside the same sheet, as a step with Back, only when the signed-in person is not allowed to
do it alone (today's approval flow, `till-app.ts` `cancellingItem.approval` and the adjustment
dialog's `#approvalText`). Never "hand the device to someone" (spec §7.14's rule).

**2026-12-11 (A1762 PR 7):** the approval step in the Cancel, Discount and extra's Cancel sheets is
drawing c5's, except that it draws one dot for each digit typed and none before the first, not c5's
empty rings (owner, 11 Dec, A2010 answer 11). Its leave button is **Cancel**, at the bottom beside **Authorise** (owner, 11 Dec
14:08); it returns to the step before, and the sheet's top Back is not drawn on this step. Escape,
a tap outside and a swipe down close the whole sheet, asking first when digits are typed, and so does the
browser's Back over a table's order (the watcher, 11 Dec 12:49), where since #5707 it asks the latest
open window to close.
While the box checks the PIN, none of them closes the sheet. A wrong PIN there says only "Wrong PIN." and a
throttle "Too many wrong PINs.", followed by "PIN entry is locked for {n} s." while the box makes
that approver wait (lane rule 4). The discounts check keeps its own PIN window.

### 8. Several dishes ticked (9d-3)

2026-12-17 · [A2085 Cancel](../plans/2026-12-16-h-a2085-sent-selection.md) puts Cancel
before Station. One answer covers all the ticked dishes.

2026-12-16 · [A2085](../plans/2026-12-16-h-a2085-sent-selection.md) changes the hold on a
sent dish on an open table bill. It starts selection for Station. Cancel follows separately.
The owner left Discount out of sent selection.

2026-12-12: the one-dish limit below no longer stands; the owner chose several at once
([plan](../plans/2026-12-12-n-9d-3-several-sent-dishes.md)).

When 9d-3's selection foot offers Cancel and Discount for ticked sent dishes, they open these same
sheets for all the ticked dishes, without How many (**my call**, approved in the playback). 9d-3's
plan says each acts on one dish's lines at a time; the builder keeps that limit if the box needs it
and says so.

### 9. Where the sheet sits

As option C's ⋮ sheet does today, at every width: rising from the bottom. On the wide till it spans
the window beside the menu (a listed difference in 8b), unchanged by this design.

Note, 2 December 2026: on the wide till (above 480 px) the ⋮ sheet is in fact drawn as a floating
412 px panel beside the dish's ⋮, from #4905 (A1771-1) on `main`, not from the bottom; Move to
station and the which-part step follow it. Listed for the owner in A1762 PR 2's differences.

Note, 6 December 2026: the panel, and every step after it, keeps off the dish's row. On a wide till
the ⋮ panel opens beside the order column to the row's left, level with the row, moved up only as
far as it must be to stay above Pay and Send; each step after it keeps the top of the one before,
moved up only as far as it must be to fit. Every step is the same width, so all keep the same left
edge; a taller step may sit higher than the one before it, and the steps after it stay there. With
no room beside, it opens above the row where it fits, else below it above Pay and Send; with no room
on any of those, it is placed as without the row. The owner chose the left side for middle dishes;
the watcher cleared it for every row, to be shown to the owner before #5322 lands (A1762 PR 5b1,
option (a)).

Note, 7 December 2026 (A1762 PR 6a-1): on a phone, a step that keeps clear of its dish's row
(Discount, Cancel and Move to station at a table, and the Counter's Cancel) scrolls the order so the
row sits just above it, never under the screen's header, giving the order room at its end while the
step is open where the order ends too soon (the second read of 2026-12-07); where the header stops
the row, the step ends just below it and its rows scroll inside, keeping at least its heading and
first two rows, and on Discount's How much its button, even when it then covers the row.

## Order of building

This replaces the windows 9d-3 would wire to. Build it **before 9d-3, or as 9d-3's first part**, so
nothing is wired twice (the watcher decides which lane and order).

## Risk

Cancel and Discount reach box paths that can issue an invoice when they leave a bill fully paid
(`apps/server/src/adjustments-api.ts:261`, `apps/server/src/line-cancel-api.ts:416`, as 9d's plan
notes), and Cancel can refund money. Apart from the recall route in 4, no request changes. Full review path; the Codex run-it seat tries a refusal shown in the sheet, a paid bill's
refund, a reason needing approval, and a dish the kitchen starts while the bar is showing.

## Words in Spanish

Every new string in English and Spanish, reusing the Spanish already in
`apps/till/src/i18n/strings.ts` («Cancelar», «Descuento», «Cambiar de estación…», `:4980`); the guides (EN/ES) for sent dishes
change with it.

## What is left to the builder

- The exact layout and measures of the facts block and answer rows, from phones 1–5 and the house's
  sheet; the plan lists them as the frames' measures, as earlier till plans do.
- Which today's windows' code is removed and which is reused under the sheets.

## Pictures

In the owner's brainstorm folder (not committed: mock-ups are never committed, CLAUDE.md §6):
`.superpowers/brainstorm/58550-1796127982/content/void-approaches.html` (A, B, C) and
`.../sent-dish-sheets.html` (phones 1–5). They use the redesign frames' `base.css`. The plan copies
the measures it needs into its own text.

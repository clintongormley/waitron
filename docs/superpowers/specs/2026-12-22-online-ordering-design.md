# Online ordering: collection and table codes

Status: approved by the owner, 22 December 2026 ("all good", with a new way to split equally, section 6).
Collection is built and hidden, and so is Table QR codes. A table's printed code always says **Order from your phone** and never mentions paying (owner, 26 Dec 2026 11:18). For the lanes that build it and their plan readers.

Decisions marked **owner** are quoted from the session of 22 December 2026. **My call** marks the
session's own choices, which the owner saw before approving; section 12 lists them together. Statements about
today's code come from reading it on 22 December, not from running it.

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-22-online-ordering/`, named here
by file. Where a drawing differs from a shared component or DESIGN.md, the component wins.

## 1. Why

- "Santet is opening a deli and we think a lot of orders will be online orders from customers working at
  companies in the neighbourhood, so we want to capture that traffic, initially they would come and
  collect, but later we can add deliveries." (**owner**)
- "Also, to reduce waiter load in the restaurant i want to get qr codes from the table going" (**owner**)

It builds on the [customer menu](2026-11-24-customer-menu-design.md), whose goal was that
"the customer's page is the start of the ordering app, not something ordering replaces", and on backlog
entries A508 (table codes) and A509 (collection).

## 2. Goals, limits and what would make it a failure

**Goals**

- An office worker orders lunch from their desk, pays, and collects it at a set time without queueing.
- Guests at a table order, change, follow and pay for their food without waiting for a waiter.
- Staff work from the screens they already know.

**Not in this design:** delivery, company lunches, the kiosk and the delivery apps (each gets its own design on
top of this one; first drawings are `b3`–`b7`, and `b6` also shows ways not built yet), customer accounts, loyalty, paying cash for an online
order, and Bizum.

**It fails, even if it works, when**

- a customer pays for something the kitchen never receives, or is charged twice;
- one guest's unfinished payment stops the rest of the table ordering;
- customers browsing slow a till or delay a sale;
- a waiter and a guest lock each other out of one order;
- a dish is shown as free of an allergen because a declaration is missing.

## 3. Approaches

**One page or several.** (A) One ordering page grown from the customer menu, where only the place, the
details asked for and the final button differ. (B) A page per way of ordering. (C) An outside ordering
service feeding the till. Chosen: A. B builds the basket, payment and status page several times. C would hold
the menu and prices twice, and gives no shared table order.

**Counter service or table service.** "Table ordering should be more like normal table service, while online
orders from the deli should be like counter service" (**owner**); "any online orders for collection or
delivery get counter service" (**owner**). So collection makes a Counter order, paid first. A table code opens
the table's own party and bill.

**What a table's code opens.** (A) One code per bill, printed at seating (the note of 11 October). (B) One
fixed code per table, and guests pick their bill when there are several. (C) A fixed code plus a personal code for each
further bill. The fixed code is the owner's: "with a table qr code, the guests could sit down and start ordering without any
interaction. if we have to print a qr code first, then it requires the waiter to come to the table first" (**owner**). C came
from "if there is more than one then you need a personalised qr code" (**owner**, morning); the owner then asked whether guests
could see the bills, open them and add one. Chosen: B. It needs no waiter and no second code; anyone at the table can open
any of its bills. Asked whether to drop the personal codes: "i think so" (**owner**).

**Where collection orders go.** (A) A Collection list of its own under an Online heading. (B) The counter that hands them
over. (C) A separate online department. Chosen: B. "deli orders should come to the same place so they don't need two tills
… Those orders would just come into the deli counter" (**owner**, 22 December).

**Online payment.** SumUp's hosted payment page, for everything here. Same account as the readers, cards with
Apple Pay and Google Pay, 1.95% when last priced (18 September). Sipay with Bizum can join later behind the same
seat.

## 4. The ordering page

`b1`, `c2`, `s1`.

- The customer menu, plus: one **place line** under the venue's name; a **plus** on each dish; the **order bar** at the
  foot with the number of dishes and the total.
- A dish with nothing to choose is added with one tap. Its plus becomes the count, and tapping the count
  opens − n +. A dish with something to choose opens its page; the button says **Add** and the price, or names
  what is still missing (**Choose a main**).
- Extras, options, variants and set menus follow the till's rules, including how many may be chosen.
- A sold-out dish is dimmed, says **Sold out** and has no plus. This is live, not from the published menu.
- The basket lives on the customer's phone. Nothing reaches the box until it is sent or paid.
- **Order again** shows on a phone that has ordered before. Name, email and the last order are kept on that
  phone only (**my call**).
- **Accounts come later** (**owner**, 22 December: "repeat online customers may want an account to maintain their details
  and to see and repeat past orders. this is also a feature we can add later"). Ordering without one always stays
  possible. Proposed: an account is an email confirmed by a code, the same sign-in company lunches need, so it is
  built once, there. Nothing in this design has to change for it.
- Every price, choice, sold-out mark and time is checked again by the box on sending. A difference is shown on
  the order before anything is paid or sent (`c1` frame 3).
- Allergens and diets behave as on the customer menu.
- A page that can order may not be shown inside another website's frame; the read-only menu still can.
- Languages are the menu's own content languages; the new interface words come in every language the
  customer page has.

## 5. Collection

**28 December 2026.** [Change order](../plans/2026-12-27-a2521-paid-collection.md) applies to scheduled orders before preparation is due. If ordering is open, the box has saved the dishes, the whole payment is refundable and staff have removed no dish, you can choose **Change order**. Confirming cancels the old order and requests a full refund. Its dishes join your basket. The time is no longer reserved. You pay for the new order in full.

**27 December 2026.** The [guest order page](../plans/2026-12-27-a2510-guest-order.md) updates the dish list, payments and refunds here and in section 6.

`b1`, `b2` frame 1, `c1`, `c2`, `c3`, `d1`.

**The customer**

1. Picks **Now** ("ready about 13:00") or a time later **today**, listed under the menu each time belongs to. Full times are left
   out. Before opening, today's times are already offered. After the last one the page says **Online orders are closed** and
   when they open, and the menu stays readable.
2. Gives a name and an email. The email is required, because every receipt must be printed or emailed.
3. Pays on SumUp's page and goes back, with the button there, to the order's own page: the time, the number, and **Received**,
   **Preparing**, **Ready**. The page updates itself. Emails: the receipt with a link to the page, and one when
   ready.
4. Can cancel until preparation is due to start, and is refunded in full (**my call**).

**Times**

- **Same day only** (**owner**: "i think we should only allow same day ordering, that simplifies things a lot. but we still need to
  host multiple menus based on the time of day"). The day is the venue's business day.
- Settings: on or off, the counter orders go to, preparation time, minutes between times, most orders at each time. Hours
  and menus are those of that counter's department. Orders are always takeaway, whatever the department's own
  setting (**my call**); today a department with a fixed setting refuses anything else, so an online order needs to be allowed past it.
- **First collection** (owner, 24 December). Allow the full preparation time from opening. With a 12:00 opening, 20 minutes to prepare and 15 minutes between
  times, offer 12:20, then 12:30, 12:45 and so on.
  **Watcher’s reading, 24 December.** Start again after each break or counter closure.
  When one period follows another without a break,
  the kitchen is already open. Keep the changeover time. The usual limits and last orders still apply.
- **Now** counts towards the nearest time's limit.
- **The menu is the one for the time of collection, not the time of ordering.** The existing read for a zone's menus already takes a
  moment in time and finds that period. Three later checks use the present moment and must use the collection time instead: which
  menus may be sold when the order is priced, whether the counter is open, and which station makes each dish. It gives each menu's version live now, so today's menus must be published
  before people order from them. The time starts on the soonest one. Changing it to a time with another menu keeps the dishes
  both sell and marks the rest.
- **Each period can have its own online menu** (`d3`; **owner**: "we may have a different menu for online ordering (for collection or
  delivery) and for in person ordering"). Menus belong to a department's periods today, never to a zone: one customer
  menu and any staff-only ones. The period editor's Menus card gains **Online menu**: **Use the customer menu** (to start), a
  menu, or **No online orders in this period**, which offers no times in it. Prices are the menu's own, so they can differ online.
  It is a kind of its own: never offered on a till, and never refused there as a menu that is not running. Collection and
  delivery use it. **Table codes use the table's own menu**: the one a waiter there would sell from, at the same prices. Today that is the period's customer menu;
  once a zone can have a menu of its own (A1523; **owner**, 22 December: "how easy would it be to make a menu per zone?"), it is the zone's where it has one.
- A station's last orders limit the times too: a time whose food could not be started before them is left out.
- A **Sold out** mark stops online orders for that dish. If a dish in a paid later order sells out first, the order says so in
  **Later** and staff call the customer or cancel and refund.
- A time is held for ten minutes from **Pay**, through a declined card and another try, and then released, as section 7 says.
- The order goes to the kitchen by itself at the chosen time minus the preparation time, or at once for Now.
  This is new: today paying, invoicing and sending to the kitchen are one step.
- A release that falls due while the box is off happens at the next start, and the order shows as late.

**Staff**

- Online orders appear in that counter's own list with everyone else's: **Ready to hand over**, **Preparing**, and one new part, **Later**: paid orders and the
  time each is wanted. Their grey line starts with **Online**. There is no Online group on the till's home.
- An online order opens read-only like any paid Counter order. ⋮ adds **Start now** and **Cancel and refund**.
- ⋮ on the counter has **Pause online orders**: 15 minutes, 30 minutes, 1 hour, or until turned back on. Orders already
  taken carry on.
- A slip for the bag prints when the order goes to the kitchen, at the counter's receipt printer: number, name, time, dishes.

**26 December 2026 · A2453.** The owner chose “Only collection”. The counter now says **Pause collection orders**
and **Resume collection orders**. Guests at tables can still order from their phones during a pause.

**The sale**

- The receipt is issued when the money is confirmed, as at a paid-first counter, and emailed at once. Dining is
  takeaway, so each product's takeaway VAT rate applies.
- A cancellation refunds the payment and files the correction that brings the receipt to zero, by the existing
  correction path.

## 6. Table codes

**27 December 2026 · [A2517](../plans/2026-12-27-a2517-table-orders.md).** Choose **Off** or **On**.
With **On**, choose where to accept orders. The first order at a free table waits for staff.
So does an order from a new phone when the party has paid but is still waiting for food.

**24 December 2026:** the Dashboard side of this section and drawing `d2` are replaced by
[Table QR codes](2026-12-24-a2373-table-codes-design.md).

`s1`–`s7`, `d2`.

### The code

- Each table has a fixed code, printed from the dashboard as an A4 sheet or, one by one, on a receipt printer. **Replace codes…** gives
  the chosen tables new codes and stops their old ones (owner, 26 December 2026).
- Each seating area is **Off**, **On their own** or **Once seated** (**owner**: "The seating without a waiter should be
  configurable"). **Once seated** means the code opens the menu but only orders after a waiter has seated the table.
  A new area starts Off. In an area set to pay before sending, the button is **Pay**, so its codes can be switched on only
  once paying by phone is built (piece 7).
- What a scan opens:

| The table                                                                | What the guest gets                                     |
| ------------------------------------------------------------------------ | ------------------------------------------------------- |
| Any, area Off                                                            | The menu only                                           |
| Free, area On their own                                                  | The menu, ready to order                                |
| Free, area Once seated                                                   | The menu, with Call waiter and no ordering              |
| Seated, one bill                                                         | That bill                                               |
| Seated, several bills                                                    | **Which bill is yours?**, or **Start my own bill**      |
| Booked soon, waiting to be cleared, in a closed area or outside hours    | The reason, Call waiter where staff are there, the menu |
| Seated, everything paid, not finished yet                                | Its paid order; a new order starts a new bill           |
| Joined to others                                                         | The joined party's bill                                 |

- **Scanning leaves the table free.** In an **On their own** area the first order asks **How many are you?** and
  **Any allergies?** The waiter seats the party by accepting the order (A2360, owner, 24 December).
- **One order can wait per table.** The phone that sent it shows whether it is waiting, sent or refused.
  You can take it back while it waits. Other phones keep their baskets. While an order waits it changes no bill
  or stock, prints nothing, reaches no kitchen and takes no payment.
- **Several bills** (`s4`): the list shows each bill's number and name, with no dishes or amounts until one is opened. The table's name at the
  top opens the same list later, with one bill too, so anyone can go separate. **Start my own bill** asks a name. The bill is made
  with its first order, not before, because an empty bill would stop the table showing as paid. Dishes already ordered
  stay where they are; a waiter can move them.
- A bill made only because a guest paid for chosen dishes is not in the list while it is being paid or once paid.
- A phone stays with its bill when the bill moves, joins or merges. It ends when the bill is paid and the
  table is finished.
- **26 December 2026 · A2457.** A guest with an unpaid bill open can share it by QR code or link. Another phone opens
  that bill without being asked which is theirs. While the area's table ordering is Off, a bill cannot be shared
  (owner, 26 December 2026) and its link does not open (lane N's reading of that rule). How long the link works:
  [conventions-data.md](../../developers/conventions-data.md#one-database-per-environment). A waiter can show the
  same kind of code on the till: **Show QR code** in the ⋮ of a table bill that is unpaid or reopened and is not
  empty, only where the area's table ordering is on and the restaurant has its online address. That code's twelve
  hours start when the till shows it.

### The shared order

- **Our order** shows everything on the bill by course, whoever ordered it. Each dish says **Not started**, **Being
  prepared**, **Ready** or **Served**. A held course says when it comes ("After the starters").
- New dishes fall into the venue's courses, by the same rule the till uses for what goes now and what
  waits. That rule runs on the till today and must also run on the box.
- **Only the waiter sends a held course** ("this needs to be done ahead of time, so this should remain with the
  waiter", **owner**). A guest can send one waiting dish and its extras with **Now**; the rest of its course
  stays waiting ("Also need a Now option, beside held courses", **owner**, 25 December).
- Anyone on the bill can change or cancel a dish the kitchen has not started, including one the waiter ordered.
  **When to bring it** (drawn as "Bring it with") moves a dish to another course not yet sent, or sends it **Now**. A dish already paid for is changed only by a
  waiter.
- **Kitchens with a screen, and kitchens that only print, are both supported** (**owner**: "we need to build for both"). In a kitchen
  that only prints, nothing tells the box that cooking has started. So a dish sent to a station
  with no working screen says **Sent** and can no longer be changed by a guest, who gets **Call waiter**. A held dish
  can still be changed (**my call**).
- A guest's order never takes the bill's editing lock from a waiter, and a waiter's unsent dishes never block a guest. Each order is
  added in one step. The other side's screen refreshes.
- **Call waiter** shows **Calling** and the minutes on the table, in the room's jobs and on home. **On my way**
  clears it and tells the guest.
- **Allergies: Yes** asks which of the 14, records it for the table as the till does, shows the new dishes that
  declare one before sending, and gives the waiter a job (`s6`).

### Staff

- **A waiter checks the first order at a free table** (A2360, owner, 24 December). Once staff seat the party or accept
  that order, later orders go through until the table is finished, subject to the same size check at every table.
- An order also waits if it takes the table over either limit in ten minutes, initially 40 dishes or €400.00.
  Count all phones and bills together, including joined tables. Accepting an order keeps it in the count.
- **One device gets the alert** (owner, 24 December, 13:48). In **Table QR codes** (A2373) choose a counter
  or a waiter’s phone set up as a till for each room. Set the two limits for the whole restaurant there too.
  Other tills serving the room show only the table’s amber row, “Order waiting · 2 min”, with **Review**.
- The assigned till’s top strip shows “Terrace · Table 12 · Order waiting” in amber with **Review**,
  whichever room is open. It leaves the work in view. Red box warnings stay visible too. The oldest order
  shows first. Each further order under **+N** has its own **Review**.
- The till beeps and buzzes where supported on arrival and every 20 seconds while waiting. On its PIN screen
  it still beeps and shows “Table 12 is waiting”. **Review** asks for the PIN before showing details.
  A sleeping phone shows the bar when it wakes.
- **Owner decision, 24 Dec at 14:29.** If nobody answers within 90 seconds of the order reaching the box,
  the bar, beep and buzz also reach every open till serving that room. The same delay applies without an assigned device. This covers a busy, signed-out,
  sleeping or switched-off device. Waiting alone never sends an order.
- Only **Review** opens the window with the table, guests, reasons, dishes, total, allergy answer and what
  each dish contains. Escape or a press outside closes it without answering. The bar stays until someone
  answers, the guest takes the order back or the visit ends. Then the window closes everywhere and the next order stays in the bar.
- **Accept** rechecks the order and sends it once if it still qualifies. If the check fails, show the reason.
  **Decline** stops phone orders at that table until a waiter seats it or chooses **Allow online orders**.
- **26 December (watcher).** Joined tables share the wait and any block. When a party moves, finishes or leaves a table in a group,
  the wait and the block end at each table it leaves. A payment or refund in progress leaves the order waiting.
  If staff seat the guests before **Accept**, the order goes onto their only open bill. With several open bills,
  the guest chooses a bill and sends again.
- A dish ordered by a guest says **Online** where the waiter's name would be. A waiter's dish that a guest sends with
  **Now** is not marked **Online**: its opened row still says which waiter took it, and its More sheet gives only the
  time it was sent.

### Paying

**26 December 2026 · A2359.** On **Our order**, you can see the dishes and total either way.
For an outstanding balance, the button shows **Pay** with the amount still owed when phone
payment is available. Otherwise it says **Ask for the bill**. **Call waiter** stays below the table card.
Once the box reserves a payment, you can finish it even if the restaurant switches phone payment off.
The box refuses new phone payments from then on.

The table code always prints with **Order from your phone**, in the menu language, and never mentions paying
(owner, 26 Dec 2026 11:18). Turning phone payment on or off needs no reprinting, and reprinting keeps the link.

- **Printed bill (owner, 26 December 2026, 13:15).** “The printed bill is enough.” After staff print a pay-later
  table bill, **Pay** opens the remaining balance and optional tip directly. The phone shows **Paid**
  after payment. Keep the printed receipt. Payment sends no email and prints no further copy.
  **Watcher, 16:47.** Offer Pay only when the original receipt has a print job waiting, printing or done. Waiting includes automatic retries (watcher, 17:02).
  Check again before charging. Once staff reopen a bill, payment stays on the till even after another print.
- **The same choices as at the till** (`s3`): **Everything**, **What I ordered** (only on a phone that ordered something), **Choose dishes**,
  **Split equally** and **Another amount**. What I ordered is Choose dishes with the guest's own already ticked. Ticking every
  dish is the same as Everything. All but Split equally lead to the same tip and receipt step.
- **Split equally** has steps of its own, below.
- **Chosen dishes** go on a bill of their own, as **Items** does at the till. While it is being paid the others see
  them as **Being paid** and cannot tick them. If the payment fails and they cannot go back, that bill appears in the list of bills.
- **Everything, a share and an amount are each a fixed sum on the shared bill.** Everything means what is owed at that moment. A dish
  added meanwhile, or one a waiter has not sent yet, is simply still owed: the bill stays open and the payment counts
  towards it. No second bill is made (**my call**, replacing the earlier one).
- **What may change while a fixed sum is being paid.** Today nearly every change to a bill is refused while a card payment waits.
  For these payments a change is allowed when the new total, checked in the same step, is still at least the money received plus
  the money waiting. So dishes can be added, and a dish can be cancelled if enough is left owing. Merging the bill away, moving it to
  another party and reopening it stay refused until the payment ends.
- **Pay** replaces **Ask for the bill** wherever you can pay by phone. **Call waiter** stays available (owner, 24 December 2026).
- **Receipts** (owner, 24 December 2026, replacing the print option in s3). Enter your email address to receive a receipt.
  When the address is required, the page shows just the email field.

  | You pay                        | What you get |
  | ------------------------------ | ------------ |
  | Everything or the last part    | An emailed receipt listing the dishes |
  | Everything, but more was added | An emailed receipt for a payment on account, deducted on the final receipt |
  | Chosen dishes                  | An emailed receipt listing those dishes |
  | A share or amount with more due | Choose **No receipt** or **By email**. The page shows your payment either way. |

  If a cancellation clears the balance, the venue prints the receipt when nobody gave an address.
- The till shows **Being paid online** on that bill, with **Cancel payment**, so a waiter can take cash instead. It works only
  while SumUp still allows the cancellation.
- Tip choices come from Venue settings. With tips off there, nothing here asks for one.
- When every bill is paid the till shows the table as paid. A waiter still finishes the table.
- Where phone payment is off, a guest who asks for the bill sets **Bill requested**, as staff can today.

### Splitting equally

**28 December 2026 · A2277.** When the table chose a tip, each guest who has not answered yet sees their part of it with **Change**,
which opens **Pay** and **Tip included**. When it chose none, or nothing is left of it, and the venue takes tips, the page asks "Add a
tip?" (owner, 27 December 21:41 and 28 December 00:35). That answer stays if the table chooses a tip later (my call). A
guest's part of a typed tip never starts above their equal part. The link that corrects the split is now **Change split**. A share
refunded in full puts its people back among those left to pay (my call).

`s7`. The owner's words (22 December): "when somebody chooses "split equally" it asks how much tip to leave overall, and the number
of people. that then leaves a running account of how much to pay each, and the number of people left to pay. when the next person
pays, it asks how many you're paying for … and then it does the calculation, says "pay X, tip Y", both of these amounts are
editable. if person 2 decides to pay 50€ by card instead of 30€, then it calculates 20€ of tip. the amount left to pay only goes down
by 30€, so the next person doesn't take the 20€ of tip and use it to pay their bill".

- **The first person sets it up**, once for the bill: how many people, starting at the guests seated, and a tip for the whole table. They see
  what each pays, then go on to pay their own.
- **Everyone pays on the same screen.** It shows how many people and how much are left, asks **How many are you paying for?**
  (1 to start, at most everyone left), and shows the share, **Pay** and **Tip included**.
- **Pay is the whole charge, tip included, and both can be changed.** Pay above the share makes the rest tip. Changing the tip
  changes Pay. The share itself does not move.
- **A tip never pays for food.** Only the share comes off the bill.
- **Paying less than the share** makes the tip nothing, and what is short stays on the bill, shared among those left. The person
  still counts as paid (**my call**).
- **Each share is worked out afresh**: what is left on the bill, divided by the people left, by the till's own rounding, so the last person
  pays exactly what remains. A dish added, or a payment made another way, changes the shares still to pay and nobody else's.
- **The table's tip** follows the till's existing rule (`apps/till/src/state/agreed-tip.ts`): a percentage applies to each share; a typed
  amount is divided, less the tips already paid, among the people left. It is only what each screen starts with, never owed.
- **Two people paying at once** each hold their people and share from **Pay**. A payment that fails or is cancelled gives them back.
- **Change** corrects the number of people left when somebody joins or leaves. It also corrects the table's tip (the
  watcher, 27 December 2026 16:35; not an owner decision).
- **The box keeps the split with the bill**, so every phone shows the same one; the till keeps it only in its open window today. The
  till's Split equally opens with it, and a share a waiter takes there counts as one person paid (**my call**). The till's
  own steps do not change otherwise. _2026-12-28: built in A2277. The till opens on the number still to pay and shows the tip chosen on
  the phones without asking; a number changed on the till changes it on the
  phones once **Start** is pressed (not an owner decision)._
  _2027-01-01, A2787, watcher decision at 21:32. Where guests can pay by phone, **Start** on the till
  also shares the initial count. A tip chosen on the till stays there. Where tips are enabled, phones
  ask each guest until someone chooses a tip for the table on a phone. That choice also applies on the till._
- If money is still owed when nobody is left to pay, the split ends and **Pay** offers the ordinary choices.
- **No receipt** is available until the last share, when the payer enters an email address for the bill’s receipt.

## 7. Paying online

**27 December 2026 · Pay-first checkout.** The ten-minute payment limit in §7 and decision 8 below has one exception (owner, 26 December 22:35, “yes but without a time limit”). When you order from your phone at a table that requires payment before sending, the box lets you keep paying until your visit or the business day ends. You can still go back and staff can still cancel payment. If staff open Pay, your running checkout keeps its terms. A separate payment towards the bill has the ordinary ten minutes. See `guest-payment.test.ts` for the eleven-minute, visit and business-day cases.

- **24 December 2026.** If SumUp refuses the first request to create a payment page (HTTP 400, 401 or 403 with an empty body or valid JSON), you can try again once the box saves the refusal. If the reply is lost, the box keeps the amount reserved even if SumUp refuses a later request.
- The box creates a SumUp checkout, sends the customer to its page, and treats the customer's return and SumUp's
  notification only as prompts to **ask SumUp for the result**. SumUp's own page says to verify every
  notification this way.
- It extends the hosted-payment seat already in the code (`packages/payments/src/provider.ts`, with a Stripe version and a
  webhook), which no screen uses yet and which stops at "paid" without recording a sale. It does not add a second one.
- The payment is recorded **before** SumUp is asked to create the checkout (the Stripe version records it after), so a lost return, a closed phone or a box restart
  recovers it. It is followed until SumUp gives a final answer.
- **An unfinished payment is cancelled at SumUp after 10 minutes**, or when the customer goes back. Once a payment page exists, its time, dishes or bill are released only
  once SumUp has accepted the cancellation or says the page has expired. If it ever turns out that money arrived for something already released, it is refunded
  automatically and a manager is told.
- **Collection clarification (23 December 2026, §5 and the ordering contract).** When you press **Pay**, the box holds the time for ten minutes from the order’s confirmed opening time. If the box is waiting for its clock to be confirmed, the ten minutes start at confirmation.
  You can try again in the remaining time once SumUp confirms cancellation or reports that the page expired.
  The expiry job leaves copied orders open because the original box may have taken payment. Staff cannot yet resolve a copied guest order.
- **24 December 2026.** [A2334](../plans/2026-12-24-j-a2334-copied-collection.md) adds the answer in Find a bill or receipt for copied collection orders. Answering **Not paid** keeps the original deadline. **Paid on the old box** closes the copy without a second receipt or a kitchen ticket. The guest sees the order as received.
- **SumUp refuses to cancel while the customer is at their bank's check**, and that payment can still go through
  ([trial of 22 December](../../research/2026-12-22-sumup-hosted-checkout-trial.md)). So the hold can last longer than 10 minutes, and the box keeps asking until
  SumUp gives a final answer.
- **A declined payment is not final**: the customer can try another card on the same page. It is treated as unfinished until paid, cancelled or expired.
- **SumUp shows its own "Payment successful" page and sends nobody back**; the customer presses a button there. So the box finds the result itself, issues and emails the
  receipt without waiting for them, and the order's page is right whenever it is opened.
- The page never offers a second payment while the first has no answer.
- The money rules are those of bill payments today: reservations, splits, tips, and the invoice when a bill is covered.
- A payment, order or refund made by a customer is recorded as made by a customer, never under a staff member's name. Today seating,
  sending, paying and settling each require a staff person or a till, so this touches all of them.
- A receipt can be emailed at the moment it is issued. Today only a full invoice can; an ordinary one is emailed on request afterwards.
- **Proved on a SumUp sandbox account on 22 December 2026**: create, pay, decline, retry, cancel and refund
  ([results](../../research/2026-12-22-sumup-hosted-checkout-trial.md)). Still to prove: SumUp's notification, through a real address, and whether Santet's account may take
  online payments.

## 8. Reaching the box, and protecting it

- The page is served by the box through Waitron Cloud, as the customer menu is. Today both ends accept reads
  only. This needs a **joint contract section** in waitron-cloud first: the exact paths for the live menu, sending an
  order, an order's state, changing or cancelling, starting a payment, the return, and SumUp's notification; the
  visitor's session; and the checks that another website cannot act for a customer.
- Ordering has its own limits, apart from menu browsing, so readers cannot crowd out buyers. The load test that
  protects the till is repeated with orders.
- The page asks for changes every few seconds while visible. It holds no open connection.
- Every send carries a number of its own, so a repeat after a lost reply never orders twice.
- **When the box can't be reached** Cloud shows a plain page with the venue's phone number. No order is taken and none
  is kept for later. The till is unaffected.
- A table's code opens only that table and its bills, a shared bill's link opens that bill and then, until
  the table's code is replaced, what the phone that shared it can reach (watcher, 2026-12-26), and an order's link only
  that order, and never anything staff can do.
- Names, emails and phone numbers follow the venue's data rules (A980); they are kept no longer than the order's
  documents need.

## 9. Dashboard

`b6` top, `d1`, `d2`, `d3`. **Online ordering** in the sidebar, with **Ways to order**: one row per way, its menu, times, when it is paid and
whether it is on. Only built ways are listed, here, in the sidebar and on the customer's page. The permission is the one for venue settings (**my call**).

**26 December 2026 · A2359.** The switch under **Ways to order → Table QR codes**
applies to the whole restaurant. It starts Off (watcher, 26 December, 03:11). You can turn it on
when SumUp is connected and enabled and the box can email receipts. While either is missing,
**Connect SumUp**, **Set up email** or both stand where the switch would be. The saved choice comes back when both are ready.
While email is unavailable, the box refuses even a new part payment without a receipt
(watcher, 26 December, 03:11).

[Table QR codes](2026-12-24-a2373-table-codes-design.md) always prints **Order from your phone** and never mentions paying
(owner, 26 Dec 2026 11:18), whatever the choice here.
A zone set to **Pay before sending** needs phone payment. If you switch it off, the zone keeps
its setting and shows **Needs phone payment**. Guests can still see the menu. Taking orders
in those zones waits for A2375. The Dashboard controls belong to A2373.

**28 December 2026 · A2375.** The [room settings and import change](../plans/2026-12-26-a2375-pay-first.md#pr-2--room-settings-and-import)
lets you turn on phone payment from the first zone. In the test menu, a saved pay-first zone
takes orders again when phone payment returns. Public ordering stays off.

## 10. Build order

Each piece is usable or testable without the next.

1. **SumUp proof** in a sandbox (done 22 December, but for the notification; section 7), and the joint Cloud contract (section 8).
2. **The page can order**: ids, limits and live sold-out for the page, the basket, dish and set-menu choices.
3. **Online payment**: SumUp checkout, recovery, cancellation, customer as the maker, receipt by email at issue.
4. **Scheduled orders**: a wanted time, release to the kitchen, the online menu per period, the Later list, the bag slip. After A1523 (a menu per zone), which
   changes the same menus settings.
5. **Collection**: times and limits, settings, the order's page, pause, cancel and refund.
6. **Table codes, ordering**: codes and settings, seating by a first order, the shared order, changes, bills, Calling. Needs 2,
   not 3 to 5. Until piece 7 the page has no **Pay**, only **Ask for the bill**, and the printed code says **Order from your phone**.
7. **Table codes, paying**: needs 3 and 6.

Two lanes can run: one takes 3, 4, 5, the other 2, 6, then 7. Piece 5 also needs 2. Pieces that change invoices, corrections or filing wait for the
owner to land them: 3, 5 and 7. New tables or columns mean a venue reset until go-live. Every piece takes the full
review path: customers reach it without signing in, and it takes money.

**What must happen outside this repository before a real customer uses it:** the Spain Cloud pilot live, lawyer-reviewed terms, and
Santet's SumUp account allowed to take online payments.

## 11. How we know it works

- A two-phone and one-till test at one table: everyone orders at once, a waiter edits, one guest pays, nobody is locked out.
- Payment tests for each way it can go wrong: closed phone, lost return, lost notification, decline, 10-minute
  cancellation against a payment made in the same second, box restart at each step.
- The menu flood test with orders in it: a till sale takes no longer than without.
- Every issued receipt has an email or a print, checked on each path here.
- Real phones: one Android, one iPhone, over mobile data, at a real table and from an office.

## 12. My calls, seen by the owner on 22 December

> **24 December, A2360.** The owner replaced points 1 and 2 below. A waiter accepts the first order at a free
> table. Acceptance seats the party. See [Table codes](#6-table-codes).

1. (Answered: yes, 22 December.) A self-seated table's first order goes straight to the kitchen; the waiter is told, not asked.
2. Scanning doesn't seat a table; sending the first order does.
3. In kitchens that only print: guests can't change a dish once it's sent there.
4. Anyone on the bill can change any dish that hasn't started, the waiter's included.
5. Collection customers can cancel, with a full refund, until preparation is due to start.
6. Collection is always paid when ordering, and an email is required.
7. In the first version the phone remembers the name, email and last order. Accounts come later (**owner**).
8. An unfinished payment is cancelled after 10 minutes, or as soon after as SumUp allows.
9. No tip question on collection orders.
10. A new seating area starts with ordering Off.
11. (Settled 22 December: online orders go to the deli counter's own list.) Collection is always takeaway.
12. (No longer needed: same-day ordering only, 22 December.)
13. A dish added while someone pays for everything stays owed on the same bill. Their payment counts towards it, and a receipt they asked
    for then says payment on account instead of listing dishes.
14. (Answered: "i think so", 22 December.) One fixed code per table; guests pick their bill or start their own.
15. Delivery and company lunches, when built, share one Delivery zone on the till's home.
16. Table codes show the table's own menu, as a waiter there would sell it; collection and delivery show the online one.
17. With collection on, the venue's main address opens the ordering page. Each menu's own read-only address stays.
18. A share or an amount gets a receipt only if the payer asks for one, as at the till.
19. The bag's slip prints at the counter's receipt printer.
20. The till's Split equally opens with a split started on a phone, and counts the shares a waiter takes.
21. Somebody who pays less than their share still counts as paid; those left share the difference.

20 and 21 came with the owner's new split and were told to them the same day, after the approval.

## 13. Left to the builder

Table names and columns, how codes are made and checked (never stored in a readable form), polling
intervals, exact limits, wording, and Spanish names. Constraints: a customer never appears as a staff
person in any record, and the box works out every price and total itself.

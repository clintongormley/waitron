# Adviser meeting, Thursday 19 November 2026

Internal copy, for the owner. Rewritten with the owner on 18 November 2026: the 26 questions of the
earlier version became 11, written to the adviser, with internal references removed. The shared
Google Doc "Waitron adviser meeting, 19 November 2026" holds the two parts below side by side,
English beside Spanish; this header and everything after Part 2 are not in it. Questions 12 to 18
were added to both parts after the meeting (see [Added after the meeting](#added-after-the-meeting)).

> **20 December 2026 · Bill advances.** The examples below reflect the wording at the time.
> The [owner’s later decision](../backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance)
> changes the invoice line to “Payment on account” in English and «Pago a cuenta» in Spanish.
> Where required, the filing description is «Pago a cuenta». The advance receipt header omits
> the table and order number. The questions below retain the original examples.

**Decisions taken while rewriting (owner, 18 November).**

- A bill still open when the venue's trading day ends is issued then (question 1). Nothing does
  this today; it is to be built after the meeting, depending on the answer. (2026-11-19: built on
  branch `feat/adviser-close-of-day-ticket`, the `bills.close_of_day` job.)
- The pre-bill (backlog A446) stays parked in favour of correctives when a table splits after
  printing; question 2 asks whether that is acceptable.
- When a set menu's items carry different VAT rates, the price is split between them in proportion
  to each item's own price (question 4), so that a future change to the single eat-in rate needs no
  new rule. The set-menu plans assume one rate per menu and refuse a dish at another rate
  (`docs/superpowers/plans/2026-11-18-a1515-set-menu-dashboard.md`, Task 3 of
  `docs/superpowers/plans/2026-11-18-a1515-set-menu-bill.md`); revisit them with the answer.
- Item d) of the declaration lists full invoices as well as simplified ones (question 9), as
  `packages/fiscal-verifactu/declarations/functions.md` now does.

**The owner's answers, 18 November.** These are the owner's own answers, not the adviser's; the
adviser will come back with more details. Each is quoted under its question's Note in Part 1;
Part 2 and the shared Google Doc are unchanged. Against the plans this sheet put forward:

- **Changed.** Money paid towards a meal before its ticket is issued is an advance, with its own
  invoice and VAT, which the final ticket deducts, even when it names no dishes; 10% is reasonable
  (question 1) (2026-11-19: since changed by the owner: a part payment during the meal is an advance only when its payer wants their own receipt; the final ticket still lists the dishes and takes the advance off; see question 12 and [the advances plan](../superpowers/plans/2026-11-19-adviser-advances.md)). The till's "None" choice cannot stay: a ticket is always printed unless it is
  emailed (question 3). A set menu is not split by its items' prices: a bundle takes the rate of
  its main item, so food with a drink takes the food's rate, eaten in or taken away, while items
  ordered separately to take away keep their own rates (question 4). That replaces the decision
  above to split by price, and supports the set-menu plans' one rate per menu. (2026-11-24: for
  a takeaway set menu the owner chose the split by price after all; question 4 asks the adviser to
  confirm it.)
- **New and unsettled.** Drinks served in the restaurant without food may take 21%, certainly once
  the kitchen has stopped serving; the adviser will come back on it (question 4).
- **Handed to the accountant, not decided by Waitron.** A rate set too low (worked out per invoice
  line) or too high (question 5); free meals, which are a self-supply only when given in exchange
  for services, not as marketing, goodwill or a staff meal (question 6); and every correction to an
  already-filed quarter (question 8). Each goes on a report for the accountant.
- **Confirmed.** When the meal ends (whichever comes first of printing the bill, the last payment
  or the end of the trading day), a ticket showing an amount owed, payment slips, duplicates at any
  time, a corrective or a cancellation when a table splits, no pre-bill, covered dishes left off the
  ticket, two dated rates per product, the counter at 10%, a corrective when a no-show's deposit is
  kept and when money is given back, ticket correctives in their own series, the wrong-day plan,
  access without the internet, no cancelled or replaced mark on a copy, and keeping records AEAT
  never received.
- **Not an issue.** A change of legal name (S18). Holding records back behind a stuck one (S19)
  seems unnecessary, since AEAT accepts later records when an earlier one is refused; the owner
  suggests confirming on AEAT's developer channel.
- **After lost data.** Rebuilding from AEAT's records is not the point: record every incident
  (hardware faults, a break-in, lost data) so the venue can explain what happened (question 10).
- **Still to be confirmed.** Tips (question 7); a wrong time on the right day (question 8); the
  declaration's item d) and item f), where the owner's view is N because each venue uses its own
  certificate (question 9); a copy carrying today's header and logo, and which records are kept ten
  years (question 10). The questions outside tax had no answer.

**The owner's decisions on the answers, 18 November** (from the follow-up questions the same day):

- A1420 D8 stands: a wrong date AEAT accepts is not corrected; only a sale AEAT refuses as dated
  in the future gets a corrective (question 8).
- A set menu carries its own two VAT rates, eaten in and taken away, set like any product's; any
  dish may be included and set menus may be taken away (question 4). A full invoice lists the menu
  and its supplements as the ticket does. In the watcher's follow-up on 18 November around 19:30,
  the owner answered "no" to whether a drink supplement keeps the drink's own VAT rate. The
  supplement takes the set menu's rate. _Replaced on 21 and 24 November: set menus have no VAT of
  their own, and a supplement stays at its dish's rate (VAT rates piece B plan, S5); a divided
  takeaway set menu's full invoice lists its dishes with their parts (question 4)._
- Drinks served without food stay at the eat-in rate until the adviser comes back (question 4).
- Money given back as goodwill takes a corrective (question 6).
- Waitron issues the corrective for a no-show's kept deposit by itself, at every venue (question 6).
- A duplicate shows the payments made since the original and what is still owed (question 2).
- Staff marking a table as having left without paying issues its ticket at once (question 1).
- An advance's ticket reads «Pago a cuenta — consumo en mesa 7» at the eat-in rate. Waitron issues
  advances paid before the day too, on the booking; where the company can pay afterwards, the
  dinner is closed as a deferred payment instead (question 1).

**How the quotations were checked.** Every quotation of a law, ruling or FAQ comes from the earlier
version of this sheet (commit `fccbd09f1a`), whose quotations were matched by script against the
official texts on 15 and 18 November 2026, with two exceptions. «pérdida del original» (question 2)
comes from the BOE text of RD 1619/2012 art. 14 quoted in [verifactu-findings.md](verifactu-findings.md)
§15.1 and was not run through the script. «no pueden quedar RF generados sin remitir a la AEAT»
(question 11) was matched on 18 November against AEAT's developer FAQ v1.3
(`sources/FAQs-Desarrolladores-v1.3-2025-12-04.pdf`), where it sits in section 5. Every other word in
« » is ours.

## Part 1: English

**1. When the table's ticket is issued** (following your answers 1.1, 1.3, 1.4 and 1.8)

You said that a meal's ticket is due when the meal ends, even if the bill is not yet paid in full, and that money paid before then is an advance, with a ticket of its own, if what it pays for is clearly identified.

- **The meal ends when staff print the bill.** The ticket is issued at that moment, for everything on the bill, and the guests then pay against it in one payment or several. *Is printing the bill the right moment, rather than serving the last dish or taking the last payment?*
- **A bill that is never printed** is issued when it is fully paid, when staff record that the guests left without paying, or when the venue's trading day ends, whichever comes first. Each venue sets its day to end at a time when it is closed, such as 05:00. A ticket issued before it is paid shows the amount still owed. *Is that acceptable?*
- **Money paid towards the bill before the meal ends, naming no dishes,** is not an advance and gets no ticket of its own. For example, at 21:30 Ana pays €30 "towards the bill" of a table of four and leaves, and the others pay the rest at 23:00. Waitron records the €30 against the bill, and the ticket issued at the end covers everything served and shows the €30 as already paid. The same goes for a group that leaves €1,000 towards its tab at the start of the evening. We take this from your answer 1.8, where a deposit that identifies nothing is not an advance. By contrast, a company that pays €1,000 for its dinner on the 14th, for 40 guests on a set menu, has identified what it pays for: that is an advance, with its own ticket, which the final ticket deducts. *Have we read that correctly, or is money paid towards this table's meal already "clearly identified"? If it is an advance, what should its ticket describe when it names no dishes, for example "payment on account for the meal at table 7" at 10%?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- When the meal ends: "Whichever comes first: printing the bill; taking the last payment; close of trading day".
- A bill that is never printed: "yes".
- Money paid before the meal ends: "An advance needs to be genuinely not associated with the end purchase, so in all the examples listed here, these would be advances, not deposits, and an invoice should be issued and VAT should be payed. It would be reasonable to charge 10% for hospitality services/food."

Open: the "yes" covers the whole second point; it does not single out staff recording that the guests left without paying as one of the moments the ticket is issued.

**2. After the table's ticket has been issued** (following your answers 1.2, 1.7, 2.1 and 2.2)

Because a ticket may now be issued before it is paid, Waitron prints on each ticket the payments made so far, with each card's brand and last four digits, and any amount still owed.

- **A payment made after the ticket** prints a payment slip, with no invoice number, QR code or amount owed. You confirmed (2.2) that such a slip, printed beside the ticket, is not an invoice. *Is that still so when the slip is printed hours or days after the ticket? May the slip name the ticket number it pays?*
- **A reprint of the ticket** is marked «DUPLICADO» and has the same number, lines, totals and QR code, plus any payments made since the original. For example, a €60 ticket printed at 22:00 shows «Pendiente: 60,00 €». The customer pays by card the next morning and asks for a ticket that shows the payment, and staff reprint it with «Visa \*\*\*\*4034 60,00 €» and nothing owed. Staff can reprint at any time, but RD 1619/2012 art. 14 admits a duplicate only for several recipients of one sale or «pérdida del original». *May a duplicate be printed whenever the customer asks, and may it show payments made after the original? If only for a lost original, must staff record that reason?*
- **Guests who split the bill after it was printed.** Printing the bill issues the table's ticket, so if the guests then decide to pay for their own items, the table's ticket has to be undone and each guest given a ticket of their own. We plan a corrective invoice (R5) that takes the table's ticket back to zero, then a new ticket for each guest. You said (1.7) that a cancellation record is for an invoice issued in error, for a sale that never happened, and here the sale did happen. *Is a corrective right, or is this a cancellation, since the table's ticket was replaced before anyone paid it?*
  _ANSWERED, 25 November 2026: the corrective (R5) stands. The answer of 18 November below, "Either a cancellation or correction is acceptable here."; answer 1.9, each diner's own ticket when they ask for separate bills; the tax office's FAQ: «La rectificación de una factura simplificada se registrará con la clave R5 cualquiera que sea el motivo de la misma.»; and the owner: "the invoice is not correct because it was an invoice for a single person, and we need invoices for each person instead"._
- **No pre-bill.** You confirmed (1.2) that a pre-bill, printed for the table to check before paying, is allowed if it is kept and linked to the ticket that follows. We have set the pre-bill aside: printing the bill issues the ticket, and a table that splits afterwards is handled with a corrective, as above. Splits after printing will be common, so this means many correctives. *Is that acceptable, or should we print a pre-bill first and issue the ticket only once the table has decided how to pay?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- A payment made after the ticket: "Yes, but not required." Read as: the slip is still not an invoice when printed later, and it may name the ticket number but need not.
- A reprint: "Nobody is going to get upset about us printing duplicate receipts for other reasons than those listed, so it is ok for us to print duplicates whenever we want to."
- Splitting after the bill was printed: "Either a cancellation or correction is acceptable here."
- No pre-bill: "No pre-bill is fine, and saves us the hassle of having another system to track. If the bill changes after it is issued then we just issue a correction or cancellation."

Open: whether a duplicate may show payments made after the original.

**3. A customer who wants no ticket** (following your answer 1.11)

You said that the customer cannot waive the ticket, and that sending it by email needs their consent, which may be tacit. Staff ask "paper or email?". A printed ticket left with the bill counts as delivered, even if the customer leaves it behind. For email, the till tells the customer "We'll email your ticket to this address. You can ask for a paper copy at any time.", and sending the email counts as delivery. Waitron also keeps a "None" choice for a customer who wants neither, because most customers don't want the ticket and printing every one wastes paper.

*If staff choose "None", what does the venue risk?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

"It is required to deliver a ticket. We must always print one unless we email it instead."

**4. Set menus** (following your answer 1.10)

A set menu has one price. The dishes it covers go to the kitchen at €0.00. A dish may carry a supplement, and a covered dish may have a paid extra.

- **What the ticket lists.** The ticket and the full invoice list each menu with its price, and every supplement and paid extra, but not a covered dish with nothing to pay. For example, a €14.00 menu at 10% covers soup, sirloin and a glass of wine. The sirloin carries a €5.00 supplement and the soup a €1.50 portion of bread. The ticket shows the menu 14.00, Sirloin +5.00, and Soup with Bread 1.50: €20.50 in all. The wine is not listed. A ticket needs «La identificación del tipo de bienes entregados o de servicios prestados» (RD 1619/2012 art. 7.1.e), and a full invoice the description needed to work out the taxable base (art. 6.1.f). *May covered dishes be left off the ticket? May they be left off the full invoice, or must they be listed there, perhaps without a price?*
- **Splitting the price between VAT rates.** Each item a menu covers has its own VAT rate (question 5). When a menu's items carry different rates, we split the menu's price between them in proportion to what each item sells for on its own, as your answer 1.10 does for a free item (LIVA 79.Dos). Today that happens only when a menu is taken away, since everything eaten at the venue, drinks included, is restaurant service at 10% (LIVA 91.Uno.2.2.º). Taken away, a menu is a sale of goods and each part takes its own rate (LIVA 91.Uno.1.1.º; DGT V2949-16). For example, a €12.00 takeaway menu has a burger that sells for €9.50 on its own (food, 10%) and a cola that sells for €3.00 (a sugared soft drink, 21%). The menu is split into €9.12 at 10% and €2.88 at 21%. *Is that right? Must the split follow the separate prices exactly, or will a reasonable estimate do? If the customer leaves out the cola and still pays €12.00, is it all food at 10%?*
- **A takeaway set menu whose items carry different rates.** We have been told that a bundle takes the rate of its main item: food with a drink takes the food's rate. Which item is the main one is not always clear. We could split the menu's price between the rates in proportion to what each item sells for on its own, or give the whole menu the rate of the item that makes up the biggest part of its price. The second is easy when, for example, a burger is more than half of the price, and harder when three items each make up a third of it. We have chosen the first: Waitron will split a takeaway set menu's price in proportion to what each item sells for on its own, and tax each part at that item's own takeaway rate. For example, a €14.00 takeaway set menu of soup, hake and lemonade, where the soup and the hake are food at 10% and the lemonade is at 21%: the lemonade's share of the €14.00 is taxed at 21% and the rest at 10%. *Is that right?*
- **What a split takeaway set menu prints and files.** In that example (the soup, hake and lemonade sold on their own for €5.50, €12.50 and €3.50; parts 3.58, 8.14 and 2.28) the ticket still shows the menu at 14.00 and any supplement, and under it names the soup, the hake and the lemonade, each with its VAT letter and no amount, so that the goods at each rate are identified (RD 1619/2012 art. 7.1.e); the VAT summary shows €11.72 at 10% (base 10.65, VAT 1.07) and €2.28 at 21% (base 1.88, VAT 0.40). A full invoice lists each item with its part, base and rate. If an item is given free on the same takeaway bill (your answer 1.10), the menu counts as one item at its price when the price paid is shared, and the menu's share is then split between its items. If a covered item, such as the lemonade, is cancelled after payment, nothing is refunded, since the menu's price has not changed, and its part stays as filed. *Is each of these right?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- What the ticket lists: "It is fine to just list the "menu del dia" and any supplements. We don't need to list every dish that it includes."
- Splitting the price between VAT rates: "Actually things are both more and less complicated. The VAT rate of the major purchase item is applied. So if the customer buys food that is accompanied by a drink (either dine-in or as a bundle to take-away) then the VAT rate of the food applies. So if the customer buys a bundle consisting of a hamburger, a salad, and a small bottle of wine to take away, then that is 10%. However if the customer orders 1 x hamburger, 1 x salad, 1  x small bottle of wine separately to take away, then each item gets its own VAT rate. Also, in the restaurant, if a customer orders just alcohol without food then they should pay 21% instead of 10% (this is a grey area, but certainly if the restaurant no longer serves food, just drinks, then those drinks attract the 21%). This is definitely not something handled by Square today. I'm not quite sure how we should handle it. The adviser is going to come back to us with more info"

Open: drinks served without food, which the adviser will come back on.

Whether covered dishes may also be left off a full invoice: "it can, confirmed" (the owner, 21 November 2026 15:25, lane L `questions.md`, "OWNER 2026-11-21 15:25").

**5. VAT rates per product, and a wrong rate found later** (following your answers 1.4 and 1.13)

- **Two rates per product.** Each product keeps a dated history of two VAT rates, one for eating at the venue and one for taking away, each chosen from the rates AEAT accepts (0, 2, 4, 5, 7.5, 10 and 21). A change can be scheduled ahead, for example from 1 April. An invoice takes each product's rates on the day the meal ends (LIVA 90.Dos; your answer 1.4), so a dinner that ends after midnight on 1 April takes 1 April's rates. A deposit keeps the rate of the day it was paid. *Is that right?*
- **Eating in or taking away at the counter.** At the counter of a venue that also has tables, staff ring up a cola as drunk on the premises (10%), and the customer then carries it out. *Does it stay at 10%? If the customer says nothing, may staff ring it up as drunk on the premises?*
- **A rate set too low, found later.** The product is corrected ("should have been 21% from 1 February") without rewriting what was charged: customers' tickets stay as they are and nothing is sent to AEAT. For each earlier quarter, Waitron works out the VAT owed by treating the price charged as including the right rate (your answer 1.13), and puts it on the corrections report described in question 8, for the accountant to file in a complementary return. For example, 200 bottles of wine sold to take away at €8.00 in the first quarter, at 10% instead of 21%: €1,600 × 21/121 − €1,600 × 10/110 = €277.69 − €145.45 = €132.24 owed. *Is that right? Is the difference worked out per invoice line, per invoice, or on the quarter's total for the product? Rounding gives slightly different amounts.*
- **A rate set too high.** For example, 21% charged where 10% was due, so the venue paid too much VAT. Reducing it in the current return obliges the venue to repay the excess to the customer (LIVA 89.Cinco.b), which it cannot do for a ticket that names nobody. *Must the venue then ask for the earlier return to be corrected (LGT art. 120.3), or leave the VAT as declared?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- Two rates per product: "correct".
- Eating in or taking away at the counter: "yes".
- A rate set too low: "it should be per invoice line. but we should just produce a corrections report which goes to the accountant"
- A rate set too high: "Again, we just produce a correction report which goes to the accountant"

**6. A meal given free, a deposit kept, money given back** (following your answers 1.5, 1.8 and 1.10)

- **A table given its meal free.** You said the safe treatment is a self-supply (autoconsumo) valued at cost, with an invoice and a record (DGT V2347-24; LIVA 79.Cuatro). For example, the owner invites four regulars to a meal that comes to €160 on the menu and €48 in ingredients: €48 taxable and €4.80 VAT, which the venue pays. *Is the cost the ingredients only, or a share of staff and overheads too? Without recipe costs, may the venue use a standard share of the menu price, such as 30%? Which document is issued, to whom (the venue itself or the table), and what record goes to AEAT? Is a free meal for an employee on shift also a self-supply at cost, or outside VAT?*
- **A deposit kept after a no-show.** A €40 deposit for a booking has its own ticket: €36.36 plus €3.64 VAT at 10%. The guests don't come and the venue keeps the €40 as compensation, which is outside VAT (DGT V0839-20). But reducing VAT already declared requires refunding it to the customer (LIVA 89.Cinco.b). *Does the venue issue a corrective removing the €3.64, though it refunds nothing, or does the deposit's ticket stand?*
- **Money given back as goodwill.** A guest complains after paying €62 and the manager gives €10 back. You said (1.5) that a price reduction after the ticket "will, where applicable, require" a corrective invoice (LIVA 80.Uno.2.º). *Is the corrective required here, or may the venue give the money back without one and go on declaring VAT on €62?*
- **Goodwill money back on a bill with two VAT rates** (added 21 November). If everything eaten in is at 10% (question 12), this happens only on a takeaway bill, such as a bottle of wine at €12.00 (21%) and a cheese at €8.00 (4%). The customer complains and the manager gives €5.00 back. We plan to split the €5.00 across the bill in proportion to the menu prices, as your answer 1.10 does for a free item: −€3.00 on the wine (−€2.48 base, −€0.52 VAT) and −€2.00 on the cheese (−€1.92 base, −€0.08 VAT). *If a corrective is required (the point above), is splitting by menu price right, or must the venue say which items the money comes off? And, to confirm the point above: is the corrective required at all, or may the venue give the money back without one, leaving VAT declared on the full price, and list the refund for its accountant?*
- **Money given back on a full invoice** (added 25 November; built on 26 November, and for a dish cancelled after payment on 27 November). When money goes back on a full invoice naming a business, Waitron will issue a corrective full invoice filed as R1 by differences: for goodwill or a complaint (LIVA 80.Uno.2.º), and also for a dish that never came, which we read as part of the sale being undone (LIVA 80.Dos) rather than as an invoice that was simply wrong (R4). *Is R1 right for both?*

  > **2026-11-28:** "by differences" here describes what Waitron does today. Under the owner's decision of 28 November, still to be built, money given back that leaves the full invoice above zero will be filed as an R1 by substitution, carrying the corrected figures and the figures it replaces; money given back that takes it to zero stays by differences (question 15). Whether R1 is right for both causes is still the question here.

  > **2026-12-05:** built: money given back that leaves a full invoice above zero is now filed as an R1 by substitution, except in the cases listed under question 15's "Added on 5 December" (A1642 PR 4); to zero it stays by differences.

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- A table given its meal free: "The question is is it for autoconsumo. So you invite an instagrammer to eat for free, or you reward a loyal customer, or you give somebody a free meal because they had a bad experience, and all of that could be considered marketing, not autoconsumo, ie something that helps your business. Feeding your employee is also not autoconsumo. However, inviting somebody in exchange for services would be considered autoconsumo and would attract VAT. Saying that our margin is 30% so our cost is 70% gives you a basis for working out the VAT to invoice. However, if it isn't autoconsumo, then theoretically you shouldn't get the VAT back on the raw ingredients! This is way too complex for us to handle automatically in Waitron, instead this should be part of some report that we make available to the accountant to decide what to do."
- A deposit kept after a no-show: "yes we should issue the corrective. the customer could theoretically reclaim the VAT unless our website states that they lose the full amount should they fail to arrive. But this is an issue for the restaurants to figure out."
- Money given back as goodwill: "yes"

Open: the goodwill "yes" does not say which of the two choices it answers; read as: the corrective is required.

**The owner's answer, 21 November 2026**, to the summary "whether that split is right, and whether a correction is needed at all" (the point on goodwill money back on a bill with two VAT rates): "yes and yes". Read as: splitting by menu price is right, and a corrective is required, which settles the reading of 18 November above. The adviser is still to confirm.

**7. Tips**

Waitron can offer a tip when a guest pays, and keeps tips off the invoice. The card provider pays the tip to the restaurant with the rest of the bill, and the restaurant passes it to staff.

- **Suggested percentages.** The guest sees choices such as no tip, 5%, 10%, 15% or another amount, with nothing pre-selected. We treat the tip as outside VAT. The rulings' test is that no fixed amount is set and the amount is left to the giver (V1895-24, V5110-26, V2182-23), and a list the guest can ignore sets nothing, since the meal is owed whatever the guest tips. *Is that right?*
  _2026-12-10: this describes the whole-bill screen. When a table chooses a tip there and then splits equally, each guest's share opens with their part already chosen, to keep or change (owner, 26 November 2026, [till redesign §7.9](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md)), and the waiter's **Skip** keeps that part. To ask: is that tip still outside VAT, and still the guest's express choice under TRLGDCU art. 60 bis?_
- **How card tips are booked.** Card tips passed to staff are not the restaurant's income. They are a debt to staff from the day they are collected, cleared when paid through payroll, so they don't count towards turnover (PGC valuation rule 14.ª; ruling 2174-03, which calls the business a «mero intermediario»). This holds only while staff, not the business, are entitled to the tips. *Is that right?*
- **Who withholds income tax on a tip.** It depends on who pays the worker (LIRPF art. 99.2; RIRPF art. 76.1; ruling 2174-03). Card tips, and cash tips put in the till and shared out at the close, are paid by the employer, so they go through payroll with withholding. Cash handed straight to a waiter and kept, or a tip jar staff run with the business taking no part, is paid by the guest: there is no withholding, and the waiter declares it. *Is that right?*
- **Social security on card tips.** We take it that card tips paid through payroll attract social security contributions, reported as ordinary pay (code 0001), since the social security system has no code for tips and no way to report one as excluded. STS 692/2021 put casino tips in the contribution base but said hospitality tips differ. *Is that right, or is this one for a payroll adviser?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

"to be confirmed"

**8. When the server's clock was wrong**

Each record sent to AEAT carries the time it was made, but the invoice shows only the date. When the server's clock turns out to have been wrong and is put right, we plan the following.

- **Wrong time, right day.** For example, a sale at 20:50 is stamped 21:10, or invoice 5 is timed before invoice 4 because the clock was set back. We correct nothing and keep a note of the fault. Art. 7.i of Orden HAC/1177/2024, which requires records in time order, does not apply to VERI\*FACTU (art. 3). *Is that right? AEAT's developer FAQ (§17, case 2.b) says that an error in an internal field of a record needs a correcting record. Does that cover a wrong time?*
- **Wrong day.** For example, a meal on 31 March is dated 1 April. We issue a corrective invoice that states the real date and changes no amount (DGT V1665-22). Like every ticket corrective, it goes in a series of its own, separate from the tickets: rulings V1665-22, V0902-22, V1924-23 and V2611-24 say a corrective for a wrong issue date «deberá constar en serie específica de factura», although V2884-16 would allow ticket correctives in the ticket series. *Is that right?*
- **VAT.** Waitron gives the accountant a VAT report for each quarter. Once a quarter's return has been filed, its report never changes, so a later correction cannot simply be added to it. Instead, any correction that affects an already-filed quarter goes on a separate corrections report, which shows, for each such quarter and each VAT rate, how much the taxable base and the VAT go up or down. The accountant uses it to correct those returns.

  In the example, the error is found in May. The ticket was counted in the second quarter, because it was dated 1 April, but the sale belongs to the first. The second quarter's return has not been filed yet, so its report simply stops counting the ticket. The first quarter's return was filed on 20 April, so the corrections report shows the ticket's base and VAT as an increase for the first quarter, and the accountant files a complementary return for it (LGT art. 122).

  *Is that right? And if the error is found only after the second quarter's return has also been filed, how should the accountant recover the VAT declared there: in the current return, or by asking for the second quarter's return to be corrected (LGT art. 120.3)?*
- **The customer.** A ticket names no customer, so the venue keeps the corrective and gives it only to a customer it knows, as you said (1.7) for a card refund made without the customer present. *Since a date correction changes nothing the customer paid, is there any risk in not delivering it?*
- **AEAT.** We report nothing beyond the corrective's own record, because we found no duty or channel to report a clock fault. *Is that right?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- Wrong time, right day: "yes probably, tbc"
- Wrong day: "always use a separate series for correctives"
- VAT: "yes"; and for an error found after the second quarter's return is also filed: "any correctives to the previous quarter should be reported in the correctives report."
- The customer: "no"
- AEAT: "yes"

**9. The software declaration**

For each version of the software, its producer signs a declaración responsable (Orden HAC/1177/2024 art. 15). We have not signed one yet.

- **Item d), what the system consists of.** It asks for the system's hardware and software components, «junto con una breve descripción de lo que hace dicho sistema informático y de sus principales funcionalidades». Our draft describes only the parts involved in invoicing:

  > Waitron is point-of-sale software for restaurants and bars. It runs on a server (a computer at the establishment) with Linux and Docker, and the establishment's terminals (tills, order-taking handsets, kitchen screens and the management dashboard) connect to it over the network through a web browser.
  >
  > Hardware: Waitron includes no hardware of its own; it runs on any computer that meets the above.
  >
  > Software: the Waitron server, which generates, chains, keeps and sends the invoicing records; the @waitron/verifactu library (version ‹version of @waitron/verifactu›), which builds each record, its hash and the content of the QR code, and sends it, and which has its own declaración responsable; the terminal applications, which ask the server for invoices and display them, and generate no invoicing records; the print agent, which sends the documents the server prepares to the establishment's printers, and generates no invoicing records; and the third-party components we take responsibility for: Node.js, SQLite, Litestream, Linux and Docker (the full list is shown in the system itself).
  >
  > Each installation handles the invoicing of a single taxpayer and applies a single compliance mode, set by the installed country package; this version works only as VERI\*FACTU.
  >
  > Main functions: taking orders by table or at the bar, payment in cash and by card, issuing simplified and full invoices, corrective invoices, looking up issued invoices, and sales reports.

  Waitron also does a good deal that has nothing to do with invoicing, such as table bookings and staff working-time records. A later version will add a standby server: a second computer that takes over if the main server fails, and then files records under a new installation number. *Is it enough to describe the invoicing parts, or must item d) cover every function? When a version adds a standby server, must its declaration describe it?*
- **Item f), several taxpayers.** It asks whether the system «permite ser usado por varios obligados tributarios o por un mismo usuario para dar soporte a la facturación de varios obligados tributarios». We answer N: each venue has its own installation, database and certificate, on its own server or in Waitron Cloud. We read item f) as asking about one installation, not about the product being sold to many businesses. The VERI\*FACTU library Waitron uses will have its own declaration, which will answer S, because another program using it could invoice for several taxpayers; the version Waitron uses today has none. *Is N right for Waitron? In Waitron Cloud, Waitron runs a separate installation for each venue: does that make Waitron «un mismo usuario» supporting several taxpayers, so that the answer must be S?*
- **A venue that moves.** A venue that moves between its own server and Waitron Cloud keeps Waitron's system code, gets a new installation number, and needs no new declaration. *Is that right?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- Item d): "tbc".
- Item f): "i think because we're using a cert for each user, it should be N. we're not using our cert to report on many users (which would be S). tbc"
- A venue that moves: "why would this need a new declaration? anyway, the declaration is in the software, no? so they'd get the waitron cloud version."

**10. Keeping records and giving the tax office access**

- **Access without the internet.** Invoices kept electronically must be accessible online to the tax authorities (RD 1619/2012 arts. 21.2 and 23). A venue's server usually sits in the restaurant, on a private network with no public address. We take the rule to be met if, when the tax office asks, the venue can let it see, search, copy or download, and print every invoice without unjustified delay, with no permanent connection needed (Orden EHA/962/2007 art. 5.3; DGT 0289-04). If the request comes from AEAT's own office, a copy of the period on a USB drive or through a temporary download link will do. *Is that right?*
- **What a copy looks like.** Waitron has a sign-in for an inspector. Its Invoices page downloads each invoice as a PDF marked «DUPLICADO», laid out like the printed ticket or the A4 invoice, with the issuer, lines, totals and QR code of the sale as issued, but today's header text and logo. A cancelled or replaced ticket carries no mark on the copy: the list shows it as cancelled, or shows the full invoice that replaced it. *Is it acceptable for the copy to carry today's header and logo? Should the copy itself say "Cancelled on [date]" or "Replaced by invoice [number]"?*
- **What a restaurant company keeps.** We plan to keep, for six years: invoices issued, tickets included, and invoices received (RD 1619/2012 art. 19.1); books, correspondence and business papers (Código de Comercio art. 30.1); other evidence for its taxes (LGT art. 29.2.e); records of payments and refunds; the software declaration of every version used; proof of payment for sales of €1,000 or more, which the law asks to be kept five years (Ley 7/2012 art. 7.Uno.4); and pro formas that never became invoices. *Is anything missing?*
- **Records AEAT never received.** A record still waiting to be sent, or one AEAT refused, never reaches AEAT, so the restaurant's copy is the only one. We keep it, with AEAT's reply, until it is settled, and then for the same six years. *Is that right?*
- **Rebuilding invoices after a restore.** You said (1.16) that if the server is restored from an old backup, the venue should retrieve the missing invoices' records from AEAT's query service to rebuild its copies. AEAT's reply gives each record's number, date, description, customer where there is one, VAT breakdown and totals, but not the dishes. *Is a copy rebuilt from that acceptable, or must the venue keep the full invoice some other way, such as a continuous backup copy?*

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- Access without the internet: "yes"
- What a copy looks like: today's header and logo: "probably, tbc"; whether the copy says it was cancelled or replaced: "no"
- What a restaurant company keeps: "tbc. some things need to be kept for 10 years"
- Records AEAT never received: "we can keep them"
- Rebuilding invoices after a restore: "if the data is gone, how would we rebuild? the important thing is to record all issues eg hardware issues, being hacked, data loss, etc, so that we can explain what happened"

Open: which records need ten years.

**11. Two questions from October, and other advisers**

- **A change of legal name (S18).** Every record sent to AEAT carries the business's legal name. For example, a ticket is issued on Friday under the old name, Bar Pepe SL. The internet is down, so its record is only sent on Monday, by which time the company has become Pepe Restauración SL, with the same tax number, and AEAT's register already shows the new name. *Should the record carry the old name, as printed on the ticket, or the new one AEAT now holds? And if that Friday ticket is cancelled on Tuesday, which name does the cancellation carry?*
- **Holding back the records behind a stuck one (S19).** Each record includes a fingerprint of the one before it, so the records form a chain. Sometimes Waitron cannot tell whether AEAT received a record, because the connection dropped before AEAT answered, or AEAT keeps refusing it. Waitron then stops sending the records that follow, retries the stuck one every hour, and sends the rest once it goes through. For example, record 41 is sent at 21:00 and the connection drops before AEAT answers. Records 42 to 50 wait until record 41 is confirmed at 22:00. The rules say no record may be left unsent («no pueden quedar RF generados sin remitir a la AEAT», developer FAQ §5) and that sending must be retried at least every hour (Orden art. 16.4), and AEAT's own test service accepted records chained to one it had refused. *May we hold records 42 to 50 back until record 41 goes through, or must we send them straight away? If we may hold them, for how long?*
- **Questions outside tax.** *Whom do you recommend for each of these, and can you answer any of them yourself?*
  - **Legal metrology (S17, selling by weight).** A certified scale weighs the goods and either sends the weight, price per kilo and total to the till, or staff type the weight in. Does that meet the rules, does our software need certification, and who signs the declaration of conformity?
  - **Labour and payroll.** Overtime under a yearly total of hours; a person's time record when a server is replaced; tips on the payslip; sharing tips when nothing has been agreed; what Waitron gives the payroll office; how long absences and rotas are kept.
  - **Privacy.** Keeping allergy notes after the meal as evidence, and the legal basis for them during it; what to delete early; deleted data left in backups; what assessment a single restaurant needs; a former employee's details; data the law requires us to keep; Waitron's own role for bug reports; recording what staff do at the till; collecting a customer's details for an invoice.

**The owner's answers, 18 November 2026** (quoted as written; the adviser will come back with more details):

- A change of legal name (S18): "not an issue. the name doesn't matter"
- Holding back records (S19): "we should ask on the AEAT developer's channel, but given that they already accept invoices 2-999 when invoice 1 in the chain has been rejected, it seems that we don't need to hold anything back."
- Questions outside tax: no answer yet.

**12. Part payments during a meal, a company's advance worth more than its meal, a kept deposit's VAT, and the eat-in rate** (added 19 November, following the owner's decisions on questions 1, 4 and 6)

- **Part payments during the meal: confirming the owner's reading.** Your answer 1.3, as we recorded it, says that money paid before the table has been fully served is an advance payment, with a ticket of its own when received, when what it pays for is clearly identified. The owner reads this as covering money paid before the meal begins, such as a booking's deposit or a company paying before the day. Once the meal has begun, the guests may make several payments towards the final bill, and a payment gets its own ticket only if the payer wants one: in the owner's words, "there's no difference between Ana paying 30€ at the end and Ana paying 30€ and leaving an hour before the meal ends". When Ana does want one, she gets a ticket or a full invoice of its own for €30, «Pago a cuenta — consumo en mesa 7», at 10%, and the table's own ticket covers the rest only. We also read your answer 1.8, that a deposit that identifies nothing is not an advance, as describing a deposit that can be spent on anything at any time, like a voucher, not money paid towards this meal. *Can you confirm both readings?*
- **A company's advance worth more than its meal.** A company pays €1,000 (€909.09 plus €90.91 VAT, invoiced to it) for a dinner that comes to €800. As agreed with the company, the venue gives back €200, records the €200 as a tip, or keeps it as the agreed price. For a tip, we plan a corrective taking €200 off the advance's invoice (−€181.82, −€18.18), giving nothing back. For the agreed price, the advance's invoice stands and the final invoice takes off only the €800 the meal came to, so VAT stays declared on the whole €1,000. *Is each of those right? May an amount paid as an agreed advance become a tip outside VAT, when the customer did not leave it freely (question 7)?*

  > **2026-11-28:** under the owner's decision of 28 November, still to be built, the tip's corrective leaves the advance's invoice at €800, so it will be a corrective by substitution carrying €727.27 base and €72.73 VAT and stating the €909.09 and €90.91 it replaces, not −€181.82 and −€18.18 by differences. The kept deposit's corrective below takes its ticket to zero, so it stays by differences (question 15).
- **The VAT on a kept deposit.** After a no-show, we plan a corrective taking the €40 deposit's ticket to zero (−€36.36, −€3.64), as the owner has decided, and the venue keeps the €40 as compensation. The customer could ask for the €3.64 back, but often the venue does not know who the customer is, or the customer never asks. *May the venue keep the €3.64 when nobody reclaims it? Must it do anything else with it?* Waitron will show the kept deposit and the €3.64 to the accountant.
- **The rest of the bill's invoice.** In the example above, the table's own ticket at the end lists the dishes at their prices (€120), then takes off Ana's advance by its number, date and amount («Pago a cuenta n.º A/12, 19/11/2026», −€30.00), then comes to the €90 left, with the VAT table of what is left (10%: €81.82 base, €8.18 VAT). The owner chose this because the ticket must list what was ordered, so it has to name the advance to balance. Ana's own ticket shows her advance's base and VAT (€27.27 and €2.73); the table's ticket does not repeat them under the advance. We plan that the record sent to AEAT for the table's ticket carries only what is left, rate by rate (10%: €81.82 base, €8.18 VAT, total €90), as your answer 1.8 describes; the record has no field for the dishes or for the advance. *Is this the right way to show the advance on the table's ticket and on a full invoice? Are the advance's number, date and amount enough there, or must its base and VAT appear as well? Is its record right to carry only what is left?*
- **Rounding between the advance and the rest.** Waitron works out each dish's amount before VAT and rounds it to the cent, so a ticket's VAT is not always exactly its base times the rate. For the table's record we take off the advance's own base and VAT, so that the two tickets together declare exactly what one ticket for the whole meal would. For example, seven dishes at €1.05 with 10% VAT (€0.95 base and €0.10 VAT each, so €6.65 and €0.70 for the meal, €7.35 in all) and a €3.00 advance (€2.73 and €0.27): the table's record carries €3.92 and €0.43 (€4.35), and with the advance that makes €6.65 and €0.70, as for the whole meal. Worked out on its own, €4.35 would be €3.95 and €0.40, and the two tickets would declare €0.67 of VAT instead of €0.70. The two ways differ like this, by a few cents, in four to seven bills in ten in our tests. Where taking off the advance's figures would leave a VAT of the opposite sign to the base, which AEAT refuses, we work out what is left on its own instead. A base or a VAT of €0.00 is declared as it works out: a €30.05 meal and a €30.00 advance leave €0.05 base and €0.00 VAT. *Is taking off the advance's own base and VAT right? Is a VAT a few cents away from base times rate acceptable on the table's record, as it already is on a meal's own ticket today (€6.65 × 10% = €0.67, declared €0.70)?*
- **A ticket and a full invoice on one bill.** Each payer chooses a ticket or a full invoice: Luis may take a full invoice to his company for his €300 advance while the table's own invoice is a ticket, or the reverse. *May a full invoice take off an advance invoiced as a ticket, and may a ticket take off an advance invoiced as a full invoice?* We will build it as allowed and add a refusal if you say no.

  > **2026-12-31, a case to add:** a company's dinner comes to €24.00, and €10.00 of it was paid when booking, on a ticket that names nobody. The company's full invoice takes that ticket off and comes to €14.00 (€12.73 plus €1.27 VAT). The €0.91 VAT on the €10.00 stands on the ticket. Today staff can turn the ticket into a full invoice only until the bill is closed. *If the company asks afterwards, must the venue still give it a full invoice for the €10.00, so that it can deduct the €0.91? If so, may the ticket be replaced by a full invoice although the company's invoice has already taken it off?*
- **A negative line at one rate.** Each advance is charged at 10%, as the owner has confirmed. A bill of €20 of food at 10% and €80 of wine at 21%, with a €50 advance at 10%, leaves a record for the rest with a negative 10% line (−€27.27 base, −€2.73 VAT) beside a positive 21% line (€66.12, €13.88), total €50. Waitron's copy of AEAT's checks accepts it, and we will send one to AEAT's test service before building on it. *May a record carry a negative line at one rate beside a positive line at another? Or may an advance paid during the meal instead be charged at the mix of VAT rates on the bill so far, so that this never happens?*
- **The eat-in rate.** *Is all dine-in consumption, drinks included, at 10%, with product rates applying only to takeaway?*

**13. Money given back after the table's ticket has taken off a part payment** (added 21 November, following the owner's decision on question 6 and the part payments of question 12)

- **Giving back more than the table's ticket holds.** A company pays €100 ahead, with its own ticket, A/12: €90.91 plus €9.09 VAT at 10%. The dinner comes to €120, so the table's ticket, A/45, lists the dishes, takes off A/12 (−€100.00) and comes to the €20 left (€18.18 plus €1.82 VAT). The venue then agrees to give €30 back. We plan two steps. First, a corrective of A/45 gives back the €20 paid on it, at the dishes' own VAT rates, and is filed with AEAT. Second, the €10 left over comes from the part payment, whose ticket cannot be corrected once A/45 has taken it off: staff give it back as a refund of the payment on A/12, and nothing is filed for it. Its VAT, €0.91 at 10% (€9.09 base), stays declared, and the accountant's export lists the refund with that VAT. This is the owner's choice: "let's use refund a payment, but add this approach to the adviser's list for confirmation". Waitron will refuse the refund on A/12 while A/45 still holds money its corrective could give back; the amount given back on A/12 is the one staff enter, since Waitron cannot know how much is owed back. *Is this acceptable? If not, what must the venue issue or file for the €10, and may it leave the €0.91 declared for its accountant to deal with?*

> **2026-12-06 (A1885 Task B1):** the second step changes. Once A/45 is paid, holds no money and has no refund under way, the €10 is given back through a corrective of A/12, filed with AEAT, and a refund of A/12's payment with nothing filed is refused. A refund of a part payment's money, tip aside, with no corrective (question 14) is left only for a table's ticket printed and unpaid that cannot be reopened. Whether A/12 or A/45 carries what the venue kept is still the owner's choice ([docs/superpowers/plans/2026-12-05-a1885-deposit-corrective.md](../superpowers/plans/2026-12-05-a1885-deposit-corrective.md)).

> **2026-12-07 (A1885 Route A, PR 2c):** the two steps become one, and the note above no longer holds. Staff give the €30 back on A/45: €20 from its own payments, then €10 from A/12's payment. Waitron files a corrective taking A/12 to zero and a corrective restating A/45 without A/12, at the dishes' own rates. Once A/45 has taken A/12 off, A/12's own ticket refuses Give money back and a refund of its payment, tip aside, whatever A/45 still holds; both still give A/12's money back for a table's ticket printed with nothing paid that cannot be reopened. A part payment no ticket has taken off is still given back on its own ticket (owner, 2026-12-06). [docs/superpowers/plans/2026-12-06-a1885-route-a.md](../superpowers/plans/2026-12-06-a1885-route-a.md)

> **2026-12-07 (A1914):** a table's ticket whose guests left without paying can now be reopened, so A/12's money goes back through the reopened bill, filed, as for any table's ticket not yet paid. A/12's own ticket still gives its money back only for a Counter order's ticket issued with nothing paid on it. [docs/superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md](../superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md)

> **2026-12-24 (A2327):** the last sentence of the note above no longer holds. While the ticket that took A/12 off is printed and not fully paid, at a table or the Counter, a refund on A/12 files a corrective of A/12 and then one restating that ticket. Once that ticket is paid, or while its bill is left unpaid, A/12's own ticket gives back only its tip; a table's bill left unpaid can still be reopened first, as the note above says. [docs/superpowers/plans/2026-12-24-c-a2327-correct-both-receipts.md](../superpowers/plans/2026-12-24-c-a2327-correct-both-receipts.md)

**14. Built since your answers: have we done this right?** (added 23 November)

> **2026-11-25:** the till's two buttons for this, Correct invoice and Refund a payment, became one Give money back, PR 2 of [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md). The rules below are unchanged.

- **A free item on a ticket with two VAT rates** (your answer 1.10). When such a ticket holds an item given free (a comp, or a discount that takes it to zero), Waitron shares the price paid across all the items, the free one included, in proportion to their menu prices. For example, a salad at €10.00 (4%) and a water at €2.00 (21%) given free, the customer paying €10.00: Waitron files €8.33 at 4% (base €8.01, VAT €0.32) and €1.67 at 21% (base €1.38, VAT €0.29), €0.61 of VAT in all, where before it filed €10.00 at 4% (base €9.62, VAT €0.38) and nothing at 21%. When the same ticket also has a discount, what is paid after it is shared the same way, by menu price: with €1.00 off the bill as well, €7.50 at 4% (base €7.21, VAT €0.29) and €1.50 at 21% (base €1.24, VAT €0.26). On a ticket with nothing free, a discount on one item stays on that item's own rate. The guest's ticket still shows the water as given free, with the shared figures in its VAT rows; the accountant's Given free sheet still lists the water at its menu price. On a full invoice naming a customer for the same ticket, the salad's line shows its menu price less a discount of €1.61 and the water's less a discount of €0.27, though only the water was given free. *Have we done this right? Should a discount on one item also be shared when nothing is free? Is the full invoice's discount line under the salad acceptable?*
- **Money given back as goodwill** (question 6). Wherever Waitron can correct the ticket, it now gives such money back only through a corrective invoice. A refund with no corrective is kept for a tip, for money still owed on items cancelled after payment, for a part payment as in question 13, and for a ticket Waitron cannot correct: one filed by another Waitron box (every ticket from before a switch to another box), one replaced by a full invoice, one with no filing record, a full invoice naming a customer, and one whose records need checking. While the tax agency has refused a ticket's filing and it is being fixed, neither way gives back money a corrective invoice would carry until the corrected filing is queued to be sent again; a tip, and money still owed on items cancelled after payment, still come back. Money given back is shared across the items in proportion to their menu prices, and no item gives back more than is left of it on the ticket: where an earlier discount or correction left an item less than its share, it takes what is left and the rest is shared over the others in the same proportions. For example, items of €10.00 (10%) and €4.00 (21%) and €7.00 given back file −€5.00 at 10% (base −€4.55, VAT −€0.45) and −€2.00 at 21% (base −€1.65, VAT −€0.35). A salad at €10.00 (4%) sold at €5.00 and a water at €2.00 (21%), €3.00 given back, file −€2.50 at 4% (base −€2.40, VAT −€0.10) and −€0.50 at 21% (base −€0.41, VAT −€0.09); had the salad been sold at €1.00, it would give back only that €1.00 (base −€0.96, VAT −€0.04) and the water −€2.00 (base −€1.65, VAT −€0.35). The €5.00 of question 6's own example files −€3.00 at 21% (base −€2.48, VAT −€0.52) and −€2.00 at 4% (base −€1.92, VAT −€0.08). *Have we done this right?*

  > **2026-11-26:** a full invoice naming a customer is no longer among the tickets Waitron cannot correct: money given back on it as goodwill, or for a dish, now goes through a corrective invoice naming the same customer (PR 2a of [docs/superpowers/plans/2026-11-25-correct-full-invoice.md](../superpowers/plans/2026-11-25-correct-full-invoice.md)). Money still owed on a dish cancelled after payment on one still comes back with no corrective, as on a ticket, and so does money given back on one the tax agency refused with nothing Waitron can fix; the accountant's export lists both.

  > **2026-11-27, A1614:** a ticket filed by another Waitron box is no longer among the tickets Waitron cannot correct: it is judged by its filing status like the box's own, so once the tax agency has accepted it, money given back as goodwill or for a dish goes through a corrective invoice filed by the box now in use; until the agency has answered it, that money waits.

  > **2026-11-27:** on a full invoice naming a customer, money still owed on a dish cancelled after payment now goes on the same corrective invoice, and while the box's records need checking it waits instead of coming back with no corrective (PR 2b of the same plan). Money given back on one the tax agency refused with nothing Waitron can fix still comes back with no corrective.

  > **2026-11-27, A1619:** money given back no longer waits for the tax agency's answer to the ticket, nor is held back by a refusal of it: on this box's tickets or another box's, refused, held or not yet answered, it goes through a corrective invoice at once, including on a full invoice refused with nothing Waitron can fix ([plan](../superpowers/plans/2026-11-27-a1619-corrections-never-wait-for-aeat.md)).

  > **2026-11-28:** two things here change under the owner's decisions of 28 November, once they are built (question 15). Money given back that leaves the ticket above zero will be filed by substitution: in the first example above, the corrective carries what is left, €5.00 at 10% and €2.00 at 21%, and states the figures it replaces, instead of −€5.00 and −€2.00. How the money is shared between the items does not change. And no ticket will be replaced by a full invoice through an F3: a receipt made into a full invoice is credited with a negative ticket record (F2) and an ordinary full invoice (F1) is issued, and money given back after that goes through a corrective of the full invoice.

  > **2026-12-05:** receipts are now corrected by substitution when something is left to pay, except in the cases listed under question 15's "Added on 5 December" (A1642 PR 3), and full invoices too, as an R1, since A1642 PR 4.

  > **2026-12-06 (A1885 Task B1):** for a part payment, only where question 13's note says.

**15. How Waitron corrects an invoice: have we got this right?** (added 28 November)

Today Waitron corrects an issued invoice by differences: the corrective invoice carries only the change, usually as negative figures, an R5 for a ticket and an R1 for a full invoice. The one exception is a ticket the tax agency refused, which is replaced (question 8's wrong day). The owner has decided to change this. We will build it without waiting for your answer, and send substitutions to the tax agency's test service before using them. Several points below are our best guesses, and each is marked. The tax agency's developer FAQ (§27) allows either method for a ticket: «La rectificación de la simplificada puede hacerse por diferencias o por sustitución, y en caso de sustitución podría hacerse mediante una o dos facturas».

> **2026-12-01:** a full invoice the tax agency refused as dated in the future is now replaced too, by an R4 by substitution (question 17).

> **2026-12-05:** receipts are now corrected by substitution when something is left to pay, except in the cases listed under question 15's "Added on 5 December" (A1642 PR 3), and full invoices too, as an R1, since A1642 PR 4.

Unless an example names the document it starts from, it starts from one ticket, S/101 of 20 March: 1 beer at €3.00 and 2 portions of chips at €6.00, €9.00 at 10% (base €8.18, VAT €0.82). Where a full invoice is involved, the customer is Acme SL (NIF B12345674). Documents are numbered in the default series: S for tickets, F for full invoices, SR for ticket correctives and FR for full-invoice correctives. Each example lists the documents Waitron issues, in order, one line each: number, type, issue date, total with base and VAT, the document it names and, for a substitution, the figures it states as replaced. A date of operation is shown only where it differs from the issue date.

- **A correction that leaves something to pay is made by substitution, in one document.** When the beer is taken off, Waitron issues an R5 by substitution for what is left: 2 portions of chips, €6.00 (base €5.45, VAT €0.55), stating the €8.18 and €0.82 it replaces. This is the first of the tax agency's two ways: «Informando de un nuevo registro en el que se indiquen los importes correctos tras la rectificación […] y a su vez de los importes rectificados respecto de la factura original». The paper shows the corrected lines and total, and also the change, −€3.00, as RD 1619/2012 art. 15.5 asks of a ticket corrected this way: «bien tal y como quedan tras la rectificación efectuada, señalando igualmente en este caso el importe de dicha rectificación». A full invoice is corrected the same way, as an R1 by substitution naming the same customer, in the full invoices' corrective series (an example is under *A full invoice for a past ticket* below). The owner chose substitution because the latest corrective alone shows what the customer was charged, without reading the earlier ones. For example, the beer is taken off on 20 March:
  1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
  2. SR/7, R5 "S", 20 March: €6.00 (base €5.45, VAT €0.55), the 2 portions of chips. Names S/101; states as replaced base €8.18, VAT €0.82. Its paper also shows the change, −€3.00.

  *Is substitution acceptable for every correction that leaves something to pay, on tickets and full invoices alike?*
- **A further correction names the latest version.** If one portion of chips is then taken off too, Waitron issues another R5 by substitution: 1 portion of chips, €3.00 (base €2.73, VAT €0.27). It names the €6.00 corrective, not the original ticket, and states that corrective's €5.45 and €0.55 as the figures it replaces. Every later correction does the same, as often as needed. The tax agency's FAQ has examples of this shape, «Rectificación de factura rectificativa previa», in which a new substitution states the earlier corrective's figures as those it replaces, though its description of the first way speaks of the amounts corrected «respecto de la factura original». For example, after the beer was taken off on 20 March, one portion of chips is taken off on 5 April:
  1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
  2. SR/7, R5 "S", 20 March: €6.00 (base €5.45, VAT €0.55). Names S/101; states as replaced base €8.18, VAT €0.82.
  3. SR/8, R5 "S", issued 5 April, date of operation 20 March (point (b) below): €3.00 (base €2.73, VAT €0.27), 1 portion of chips. Names SR/7; states as replaced base €5.45, VAT €0.55. Its paper also shows the change, −€3.00.

  *May each substitution name the latest version and state its figures, or must every one name the original ticket and state the original's figures?*
- **A correction that takes the invoice to zero stays by differences.** Giving everything back, cancelling a printed bill and splitting a printed bill (question 2) take the latest version to zero. For these Waitron issues an R5 by differences for minus the latest version's total, −€9.00 (base −€8.18, VAT −€0.82) on the untouched ticket, and then, for a split, a new ticket for each guest. It issues no substitution with every amount at zero. A printed ticket for which nothing was served and nobody paid is still cancelled with a cancellation record instead, as you said (1.7) for a sale that never happened. In the owner's view, a corrective that takes the ticket down to zero is easier to understand than an invoice for nothing. For example:
  - Everything is given back, or the printed bill is cancelled, on the untouched ticket:
    1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
    2. SR/7, R5 "I", 20 March: −€9.00 (base −€8.18, VAT −€0.82). Names S/101.
  - Everything left is given back after the beer was taken off:
    1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
    2. SR/7, R5 "S", 20 March: €6.00 (base €5.45, VAT €0.55). Names S/101; states as replaced base €8.18, VAT €0.82.
    3. SR/8, R5 "I", 20 March: −€6.00 (base −€5.45, VAT −€0.55). Names SR/7, the latest version (point (a) below).
  - The printed bill is split, one guest paying for the beer and the other for the chips:
    1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
    2. SR/7, R5 "I", 20 March: −€9.00 (base −€8.18, VAT −€0.82). Names S/101.
    3. S/102, F2, 20 March: €3.00 (base €2.73, VAT €0.27), the beer.
    4. S/103, F2, 20 March: €6.00 (base €5.45, VAT €0.55), the 2 portions of chips.
  - Nothing was served and nobody paid: a cancellation record of S/101, and no corrective.

  *Is it acceptable for one invoice to be corrected by substitution while something is left, and then by differences to zero?*
- **Splitting or cancelling a printed full invoice (our best guess).** Waitron refuses both today. We plan a corrective by differences that takes the full invoice to zero, naming the same customer: an R4 for a split, and an R1 for a cancellation. The new bills then start as full invoices for that customer, and staff may change the customer or make any of them a ticket. For the split we chose R4, the tax agency's type for a «modificación de la base imponible del IVA por causas distintas a las previstas en el artículo 80 LIVA», because the meal was served as invoiced and only the invoice has to be issued again. For a cancellation we chose R1, because the sale is undone, as question 6 reads a dish that never came (LIVA 80.Dos). For example, the €9.00 meal is invoiced to Acme SL, and then:
  - The guests decide to pay separately, Acme SL for the chips and another guest for the beer:
    1. F/12, F1, 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82).
    2. FR/3, R4 "I", 20 March, to Acme SL: −€9.00 (base −€8.18, VAT −€0.82). Names F/12.
    3. F/13, F1, 20 March, to Acme SL: €6.00 (base €5.45, VAT €0.55), the 2 portions of chips.
    4. S/102, F2, 20 March: €3.00 (base €2.73, VAT €0.27), the beer.
  - The bill is cancelled:
    1. F/12, F1, 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82).
    2. FR/3, R1 "I", 20 March, to Acme SL: −€9.00 (base −€8.18, VAT −€0.82). Names F/12.

  *Is R4 right for a split, and R1 for a cancellation? May the new bills be tickets, or must they stay full invoices to the same customer?*

  > **2026-12-02:** built (A1643 PR 2): **Nothing was served** files the R1 and **Reopen bill** the R4. The reopened bill, and each new bill its dishes are moved to, starts as a full invoice to the same customer; staff may change the customer, or make one a ticket while it holds no payment. Paying for some items straight from a printed full invoice is still refused until a later change.
- **Changing a full invoice's customer (our best guesses).** If the customer's details were wrong, such as a misspelt company name or the wrong address for the same company, Waitron issues an R4 by substitution with the same amounts and the corrected details. The tax agency's R4 covers the case «Cuando se haya consignado erróneamente algún dato no monetario de la factura». If the details and the amounts both change, Waitron issues one R1 by substitution carrying both. If the meal is to be invoiced to a different customer altogether, Waitron issues an R4 by differences that takes the invoice to zero, naming the old customer, and then a new full invoice to the new customer. For example, the meal was invoiced on 20 March, and the change is made on 5 April:
  - The name was misspelt "Acne SL", under Acme SL's own tax number:
    1. F/12, F1, 20 March, to Acne SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82).
    2. FR/3, R4 "S", issued 5 April, date of operation 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82). Names F/12; states as replaced base €8.18, VAT €0.82. Its paper shows a change of €0.00.
  - The name was misspelt as above, and the beer is also given back:
    1. F/12, F1, 20 March, to Acne SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82).
    2. FR/3, R1 "S", issued 5 April, date of operation 20 March, to Acme SL (NIF B12345674): €6.00 (base €5.45, VAT €0.55), the 2 portions of chips. Names F/12; states as replaced base €8.18, VAT €0.82. Its paper also shows the change, −€3.00.
  - The meal is to be invoiced to Beta SL instead:
    1. F/12, F1, 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82).
    2. FR/3, R4 "I", 5 April, to Acme SL: −€9.00 (base −€8.18, VAT −€0.82). Names F/12. _(2026-12-25, A2400: now with date of operation 20 March.)_
    3. F/13, F1, issued 5 April, date of operation 20 March (point (d) below), to Beta SL: €9.00 (base €8.18, VAT €0.82).

  *Is each of these right? May one R1 carry both a change of amount and corrected customer details? Is a different customer a new invoice rather than a corrective?*
- **A full invoice for a past ticket, with no F3 (the series and the dates are our best guesses).** A guest comes back and asks for a full invoice for the €9.00 ticket, in the name of Acme SL. Instead of an F3, Waitron credits the ticket with a negative ticket record (F2) for its current value, −€9.00 (base −€8.18, VAT −€0.82), numbered in the ticket series, and then issues an ordinary full invoice (F1) to Acme SL for the same lines. Had the beer already been taken off, the credit would be −€6.00 (base −€5.45, VAT −€0.55) and the full invoice would list the 2 portions of chips, €6.00 (base €5.45, VAT €0.55). The tax agency's FAQ provides for this: «En el caso de que se realice un abono de la factura simplificada (mediante el envío de un registro negativo con clave “F2”), la factura emitida en sustitución de esta tendrá que informarse con la clave “F1”». Any later correction goes on the full invoice, as an R1. One ticket becomes one full invoice. Both the credit and the full invoice carry the ticket's date of operation, so that a March ticket made into a full invoice in April nets to zero in the first quarter and leaves the second untouched. The tax agency asks for that date on a corrective of a full invoice (R1): «la fecha en que se realizó la entrega o prestó el servicio, indicada en la factura inicial», but in its second way of substituting, the negative record of its first example leaves it blank: «Fecha Operación: dejar en blanco». A ticket that took an advance off follows the same route (added 2 December); a ticket not yet paid, or closed as a deferred payment, follows it too (added 4 December): the ticket keeps the debt, and for a ticket not yet paid a payment taken later is recorded against it. For example:
  - Asked for on the day, 20 March:
    1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
    2. S/102, F2, 20 March: −€9.00 (base −€8.18, VAT −€0.82), the credit. Its record names no other invoice; its paper reads «Abono de la factura simplificada» as a heading, followed by S/101 and its date and time.
    3. F/12, F1, 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82), the same lines. Its record names no other invoice; its paper reads «Sustituye a la factura simplificada» as a heading, followed by S/101 and its date and time.
  - Asked for on 5 April, in the next quarter:
    1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82).
    2. S/140, F2, issued 5 April, date of operation 20 March: −€9.00 (base −€8.18, VAT −€0.82), the credit, its paper worded as above.
    3. F/12, F1, issued 5 April, date of operation 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82), its paper worded as above.
  - The beer is then given back on 10 April, after the full invoice of 5 April:
    4. FR/3, R1 "S", issued 10 April, date of operation 20 March, to Acme SL (NIF B12345674): €6.00 (base €5.45, VAT €0.55), the 2 portions of chips. Names F/12; states as replaced base €8.18, VAT €0.82. Its paper also shows the change, −€3.00.
  - *Added on 31 December (our best guess).* A ticket already corrected. A table pays €12.00 and gets A/1. A €4.00 dish then comes off, €4.00 is given back, and the guest gets a corrected ticket, R/1, for €8.00. The guest then asks for a full invoice in the name of Acme SL. All on one day:
    1. A/1, F2: €12.00 (base €10.91, VAT €1.09).
    2. R/1, R5 "S": €8.00 (base €7.27, VAT €0.73). Names A/1; states as replaced base €10.91, VAT €1.09.
    3. A/2, F2: −€8.00 (base −€7.27, VAT −€0.73), the credit. Its record names no other invoice.
    4. F/1, F1, to Acme SL (NIF B12345674): €8.00 (base €7.27, VAT €0.73). Its record names no other invoice.

    The papers of A/2 and F/1 name A/1, the first ticket, although their amount is R/1's and the ticket the guest holds may be R/1. *May they name A/1, or must they name R/1, or both?*
  - A ticket for a payment on account (added 2 December). On 19 March a table paid €30.00 on account and took its own ticket, S/90, which describes the operation as «Pago a cuenta — consumo en mesa 7». On 20 March they ask for it in Acme SL's name:
    1. S/91, F2, issued 20 March, date of operation 19 March: −€30.00 (base −€27.27, VAT −€2.73), the credit.
    2. F/13, F1, issued 20 March, date of operation 19 March, to Acme SL (NIF B12345674): €30.00 (base €27.27, VAT €2.73).

    Both records describe the operation as S/90 did, «Pago a cuenta — consumo en mesa 7». When the table's €120.00 bill is printed later, its ticket takes off the full invoice, by its number and date: «Pago a cuenta n.º F/13», with F/13's issue date, 20 March, −€30.00. The table's ticket's record carries only what is left, €90.00 (base €81.82, VAT €8.18), as it would without the full invoice. Money given back on the payment on account after the swap, and before the table's ticket takes it off, goes on F/13, as an R1. Once the table's ticket has taken it off, it can no longer be made a full invoice, and money given back follows question 13: while the table's ticket holds money a corrective of it could give back, that comes back first; the rest is a refund of the payment, with nothing filed. Reopening the table's bill undoes the taking off until the bill is printed again, and money given back meanwhile goes on F/13, as an R1.
  - A table's ticket that took a payment on account off (added 2 December). On 19 March a table paid €30.00 on account and took its own ticket, S/90. The table's €120.00 bill was printed the same day as S/95: it lists the dishes, takes off «Pago a cuenta n.º S/90», with S/90's date, −€30.00, and comes to €90.00 (base €81.82, VAT €8.18). On 25 March the company that paid the bill asks for S/95 in its name:
    1. S/96, F2, issued 25 March, date of operation 19 March: −€90.00 (base −€81.82, VAT −€8.18), the credit. Its printed copy and its A4 copy both list the dishes at −€120.00 and the payment-on-account line at +€30.00.
    2. F/14, F1, issued 25 March, date of operation 19 March, to the company: €90.00 (base €81.82, VAT €8.18). Its printed copy gives prices without VAT, under «Precios sin IVA»: the dishes at €109.09 and «Pago a cuenta n.º S/90», with S/90's date, at −€27.27, coming to €90.00. Its A4 copy gives each line its base, rate and total: the dishes €109.09, 10 %, €120.00; the payment on account −€27.27, 10 %, −€30.00.

    The payment on account stays S/90's, and S/95 keeps the bill's money; wherever staff see which document took the payment off, they see F/14. Money given back on the bill afterwards goes on F/14, as an R1 whose lines are dishes only, and is paid from the money S/95 holds; S/95 itself, once credited, can no longer be corrected. A refund of S/90's payment is refused while S/95 still holds money an R1 of F/14 could give back. Where taking off S/90's own figures would have left the bill's record with a VAT of the opposite sign to its base, and the bill worked out what was left on its own (question 12's rounding point), the payment-on-account line's base on both of F/14's copies can differ from S/90's own: seven dishes at €1.05 less a €7.34 payment print a base of −€6.64, against S/90's €6.67.
  - A ticket closed as a deferred payment (added 4 December). On 30 November a driver from Acme SL takes a beer and two portions of chips at the counter, €9.00 (base €8.18, VAT €0.82), and the bill is closed as a deferred payment: S/123, F2, whose paper asks for a bank transfer quoting S/123. On 2 December Acme asks for a full invoice before it pays:
    1. S/140, F2, issued 2 December, date of operation 30 November: −€9.00 (base −€8.18, VAT −€0.82), the credit. Its paper says nothing about payment.
    2. F/15, F1, issued 2 December, date of operation 30 November, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82). Its paper asks for the transfer quoting F/15.

    The debt stays recorded against S/123. The accountant's sheet of deferred payments keeps S/123's row and names F/15 beside it. As for any deferred payment, Waitron records no payment when the money arrives.
  - A ticket not yet paid (added 4 December). On 4 December two people from Acme SL leave table 9 without paying for a beer and two portions of chips, €9.00 (base €8.18, VAT €0.82); staff record that they left, which issues S/160, F2. On 5 December Acme asks for a full invoice before it pays:
    1. S/161, F2, issued 5 December, date of operation 4 December: −€9.00 (base −€8.18, VAT −€0.82), the credit.
    2. F/18, F1, issued 5 December, date of operation 4 December, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82), shown as owed.

    When Acme pays the €9.00, in cash or by card, the payment is recorded against S/160, which it settles; the credit and F/18 carry no payment, and the money is counted once, on the day it is paid.

  *Is the credit followed by a new full invoice right, in place of an F3? Does the credit belong in the ticket series? Should both carry the ticket's date of operation, or should the credit leave it blank, as in the tax agency's example? Does anything change for a ticket that is an advance or that took one off, or for one not yet paid or closed as a deferred payment? Waitron makes a ticket a full invoice whatever the tax agency has said about it, including a ticket it refused or has not yet answered, and the credit's paper still names that ticket (added 30 November). Is that right?*
- **A substitution naming a version the tax agency refused.** The owner decided on 27 November that a correction names the previous document even when the tax agency refused it. So if the agency refused the €9.00 ticket and the beer is then taken off, the R5 by substitution still names that ticket and states €8.18 and €0.82 as the figures it replaces, though the agency holds no accepted record of them. A ticket refused for its date is put right differently (question 8): its replacement states €0.00 as the figures it replaces. For example:
  1. S/101, F2, 20 March: €9.00 (base €8.18, VAT €0.82). The tax agency refuses it.
  2. SR/7, R5 "S", 20 March: €6.00 (base €5.45, VAT €0.55), the 2 portions of chips. Names S/101; states as replaced base €8.18, VAT €0.82.

  *Should a substitution naming a refused version state that version's own figures, or €0.00?*
- **A date fix for a ticket that already had money given back.** A table's €50.00 ticket prints at 23:58 on 31 March while the server's clock runs a day ahead, so it is dated 1 April. The server is offline, so the tax agency's refusal (dated in the future, error 1112) only arrives when the connection returns. Meanwhile the clock has been put right, and at 12:00 on 1 April the guest is given €5.00 back. Under the rules above, that is an R5 by substitution for €45.00 naming the ticket. Once the refusal arrives, the tax agency holds none of the ticket's figures, but it does hold the refund's change of −€5.00. So the date fix cannot simply name the €45.00 version: whichever figures it stated as replaced, the agency would end up holding −€5.00 or €40.00. Instead, the date fix replaces the refused ticket the way it does for a ticket with no corrective (question 8): it restates the ticket in full, €50.00 with 31 March as its date of operation, names the ticket, and states €0.00 as replaced. The refund's substitution stays as it is, and any later correction names it, since it is the latest version of what the guest paid. The agency then holds €50.00 − €5.00 = €45.00. This works only if the agency accepted the refund; had it refused that too, the refund would need its own fix, which Waitron does not have yet. Waitron already issues this date fix after a refund; until the rules above are built, that refund is a corrective by differences (R5 "I", −€5.00) naming the ticket. For example, at 10%:
  1. S/201, F2, dated 1 April: €50.00 (base €45.45, VAT €4.55). The tax agency refuses it (error 1112).
  2. SR/7, R5 "S", 1 April at 12:00: €45.00 (base €40.91, VAT €4.09). Names S/201; states as replaced base €45.45, VAT €4.55. Its paper also shows the change, −€5.00. The tax agency accepts it.
  3. SR/8, R5 "S", issued 1 April at 14:00, date of operation 31 March: €50.00 (base €45.45, VAT €4.55). Names S/201; states €0.00 as replaced. A later correction names SR/7.

  *Is this the right way to fix the date of a ticket that already has a corrective? Is it acceptable that the date fix shows the ticket's original €50.00, while the €45.00 the guest paid is shown by the earlier corrective? May a corrective name a record the tax agency has refused or not yet received, even when both travel in the same request?*
- **Smaller points the plans rest on (our best guesses).** (a) A correction that takes an invoice to zero names the latest version, as a substitution does. (b) A substitution made on a later day carries the original's date of operation, as in the tax agency's first way, whose example gives «Fecha Operación:01/05/2024» with an issue date of 18/10/2024. _(2026-12-25, A2400: a correction by differences made on a later day now carries it too, as the tax agency's questions page says of any corrective: «La fecha de realización de la operación correspondiente a la factura original que se está rectificando». Its worked examples of a correction by differences list no date of operation, nor an issue date. Its test service accepted it (test runs 51798965286 and 51833037698, 25 December). It lists a refund issued on 25 December for a sale of 30 November under November, not December, with 30-11-2026 as its date of operation (runs 51833037698 and 51851507755). When the correction is issued after the sale's return period has ended, the figures Waitron gives for the VAT return and modelo 303 do not change in either period: the correction is on the corrections report of the period it was issued in, marked as belonging to the period of the sale. A correction issued again after the tax agency refused it for its date counts on the earlier of its two dates (question 17).)_ (c) A mistyped tax number is fixed by taking the invoice to zero and issuing a new one, since a different tax number is treated as a different customer. _(2026-12-28, A2559: where the tax agency refused the invoice and holds nothing of it, one R4 "S" to the right customer stating €0.00 as replaced instead; Q73 of the [adviser's questions](asesor-questions.md).)_ (d) A new full invoice to a different customer carries the original's date of operation. (e) When a ticket becomes a full invoice, the customer gets the credit on paper with the full invoice when it is printed, but it is not attached to an email. _(2026-12-11, A2011 part 2: by email, the credit now goes too, in an email of its own.)_ Points (a), (b) and (d) are shown above: SR/8 naming SR/7 when everything left is given back, SR/8 of 5 April carrying 20 March, and the full invoice to Beta SL carrying 20 March. For (c), Acme SL's tax number was typed with two digits swapped, and it is put right on 5 April:
  1. F/12, F1, 20 March, to Acme SL under the mistyped tax number: €9.00 (base €8.18, VAT €0.82).
  2. FR/3, R4 "I", 5 April, to Acme SL under the mistyped tax number, as F/12 was sent: −€9.00 (base −€8.18, VAT −€0.82). Names F/12. _(2026-12-25, A2400: now with date of operation 20 March.)_
  3. F/13, F1, issued 5 April, date of operation 20 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82).

  For (e), in the example of 5 April: printed, the customer gets F/12 and then the credit S/140 from the same printer; by email, the email carries F/12 alone, and the credit can be printed later from the list of past bills.
  _2026-12-11 (A2011 part 2): by email, the credit is now emailed too, to the same address._

  *Is each of these right?*

- **Added on 5 December, now that tickets are corrected by substitution (our best guesses).**
  - A give-back that takes a ticket to zero after substitutions is by differences and names the newest substitution, not the original ticket (point (a) above). In Waitron's own test on 5 December, not sent to the tax agency, a ticket corrected twice by substitution and then given back to zero filed R/1 "S" naming the ticket, R/2 "S" naming R/1, and R/3 "I" naming R/2.
  - A substitution made on a later day carries the ticket's date of operation as «FechaOperacion» (point (b) above). The tax agency's test service accepted it on an R5 by substitution of a ticket and on an R1 by substitution of a full invoice (test run 46198869219, 28 November).
  - The same test run accepted an R5 by substitution naming a ticket the tax agency had refused for its date (error 1112). The date fix above relies on this: SR/7 names S/201 after the agency refused it.
  - Correcting a ticket after the tax agency refused it and Waitron replaced it (question 8), when the ticket had already been corrected before it was replaced: the new correction is by differences and names the replacement. The tax agency's test service accepted this sequence (test run 47515572009, 5 December): a ticket it refused for its date, an R5 by substitution naming it, the replacement, and an R5 by differences naming the replacement.
  - A correction that leaves something to pay is still by differences when the ticket already holds a correction by differences, when it would give back more on a line than the line cost, when the new figures would leave a base or VAT below zero at any rate, when they would leave VAT on no base or no VAT on a base whose VAT rounds to a cent or more (the tax agency's test service accepted both on an R5 by substitution, test run 48778153690, 11 December; we keep them by differences), or when the new figures would fail one of the tax agency's record checks: VAT €10.00 or more away from base × rate (the agency refuses more than €10.00), or a total of €100,000,000.00 or more.

  *Is each of these right?*

- **Added on 9 December, moving a full invoice to another customer (our best guesses).**
  - A full invoice closed as a deferred payment can be moved to another customer. The old invoice keeps its deferred payment; the new invoice asks for the bank transfer quoting its own number, and a reprint of the old one says only that payment is deferred, with no transfer instruction. On 19 November table 5 eats four set lunches, €48.40 (base €44.00, VAT €4.40), invoiced as F/30 to Harbour Foods SL and closed as a deferred payment. On 2 December Harbour says Lighthouse Supplies SA should have been invoiced. Waitron files FR/8, R4 "I", −€48.40 (base −€44.00, VAT −€4.40), correcting F/30 and naming Harbour _(2026-12-25, A2400: now with date of operation 19 November)_, and F/41, F1, issued 2 December, date of operation 19 November, to Lighthouse: €48.40 (base €44.00, VAT €4.40). No money moves; Lighthouse pays by transfer quoting F/41.
  - A full invoice that took off a payment on account made as a ticket can be moved to another customer. The correction cancels every line, the payment-on-account line included, and the new invoice repeats that line as it was filed, naming the payment on account. The payment on account's money stays on its ticket, and the bill's on the old invoice. On 19 November a table pays €30.00 on account and gets ticket S/12. Its final bill, F/20 to Harbour Foods SL, lists €120.00 of dishes, takes off S/12's −€30.00 and comes to €90.00 (base €81.82, VAT €8.18), paid by card. On 2 December it is moved to Lighthouse Supplies SA. Waitron files FR/9, R4 "I", −€90.00 (base −€81.82, VAT −€8.18), correcting F/20 and naming Harbour, whose lines are the dishes at −€120.00 and the payment-on-account line at +€30.00, naming S/12 _(2026-12-25, A2400: FR/9 now with date of operation 19 November)_; and F/42, F1, issued 2 December, date of operation 19 November, to Lighthouse: €90.00 (base €81.82, VAT €8.18), the dishes at €120.00 and the payment-on-account line naming S/12 at −€30.00. The €90.00 card payment stays on F/20 and the €30.00 on S/12. Waitron refuses today to move a full invoice that took off a payment on account invoiced to a customer (a full invoice, or a ticket since made one): customer B's new invoice would take off a payment on account invoiced to customer A.
  - Waitron refuses today to move a payment on account's own full invoice to another customer once a bill holds it or has taken it off, or when it was made from a ticket. A booking's payment on account issued as a full invoice from the start, and not taken off yet, can be moved once. Once it is taken off, the final invoice's stored and printed line names the payment on account's invoice (its record carries only totals per VAT rate), so moving it would leave that paper naming a cancelled invoice. Moving it before it is taken off sets up the refused case above: a final invoice to one customer taking off a payment on account invoiced to another.
  - *Added on 28 December (our best guess).* The same full invoice can be moved again, or back to the first customer. Each move files an R4 "I" that cancels the invoice before it, naming that invoice's customer, and a new F1 with the same amounts and date of operation. The payment stays on the first sale. When the tax agency has answered every document of the bill, refused at least one and holds €0.00 in all (for example, it accepted the first invoice and its R4 "I" and refused the new F1), a single R4 "S" naming the new customer and stating €0.00 as replaced is filed instead. *Is this right?*

  *Is each of these right? May Waitron allow a new invoice to customer B to take off a payment on account invoiced to customer A, and may a payment on account's own full invoice go to another customer, before or after the final invoice takes it off?*

- **Added on 25 December, two boxes that each corrected the same ticket (our best guess).** The venue's box breaks down and its spare box takes over, working from a copy a few minutes old. On 1 December ticket S/500 is €25.00 (base €22.73, VAT €2.27). Just before breaking down, the first box gives back €5.00 and files R/1, R5 "S", naming S/500: €20.00 (base €18.18, VAT €1.82). The spare's copy does not show that. A guest at the same table then gets €8.00 back, and the spare files NR/1, R5 "S", also naming S/500: €17.00 (base €15.45, VAT €1.55). Later the first box is switched on again and hands over its records. Waitron now sends both to the tax agency as each box filed them. Neither shows the €12.00 left after both refunds. In a rarer case both boxes file a correction for one and the same refund: a €25.00 ticket given back once has two corrections of −€25.00. Waitron then warns the manager and changes nothing. _(2026-12-27, A2469: it now warns in both cases)_

  *Is anything more owed once both corrections are filed, and with which figures? How is the ticket corrected twice for one refund put right?*

  *Added on 31 December (A2652, our best guess).* When staff then put the same bill right on the spare, Waitron files one more correction for the difference between what the bill says and what both boxes have filed. It can be upwards: a €30.00 ticket corrected by −€10.00 on the first box, with a €4.00 snack added on the spare and the bill now saying €34.00, gets one of +€14.00. *Is a correction upwards the proper way to put right a sale that was credited too much?*

- **Added on 26 December, two invoices for one meal.** The guest pays €25.00 once. The spare box takes over from a copy that lacks the first box’s last few records. When the first box hands them over, we see what both boxes issued. In each of these separate cases, *which document should we use for any further refund, and what should we send to the tax agency?*

  - Each box credits ticket A/1 in full and issues a full invoice for €25.00, F/1 on the first box and NX/1 on the spare. *Must we cancel one invoice and its credit? Which pair? What if the two boxes instead each credited the same full invoice to change the customer, and the new invoices name different customers?*
  - Suppose staff already refunded €5.00 against F/1 and €20.00 against NX/1. The guest has all €25.00 back, but the corrections leave €20.00 on F/1 and €5.00 on NX/1. *Is anything still owed, and how do we show that the meal was refunded in full?*
  - The tax agency refused A/1. Each box issued a replacement for €25.00. *If the agency now has €50.00 on record, do we declare €25.00 and how do we cancel the extra replacement?*
  - The tax agency refused a correction that reduced the ticket from €25.00 to €20.00. Each box issued the correction again for €20.00. *How do we show that the guest received just one €5.00 refund?*

**16. A counter bill that comes to €0.00** (added 1 December)

- **What Waitron does.** At the counter a bill can come to €0.00, for example a member of staff's meal given free in full. Waitron then issues a simplified invoice (ticket) for €0.00 and files it with the tax agency like any other; no money is taken. Staff are not offered a full invoice for such a bill, and if they chose one before the bill fell to €0.00 (by taking items off or giving them free), the bill is issued as a €0.00 ticket instead. One case is still different: a counter order sent to the kitchen to be paid later, with a full invoice already chosen, and then given free in full, is issued as a full invoice for €0.00 to that customer, unless staff choose **Receipt instead** on the payment screen. *Is a €0.00 ticket the right document for a bill given free in full? Is the €0.00 full invoice in the last case acceptable, or should it also be a ticket? If the customer asks for a full invoice for a €0.00 bill, should Waitron issue one?*
  *(25 December: **Receipt instead** is now on the order itself, above the buttons that close it, not on the payment screen.)*

**17. Replacing a refused full invoice, and the credit made with it** (added 1 December)

- **A full invoice the tax agency refused as dated in the future.** When the server's clock runs ahead, the tax agency refuses an invoice dated in the future (error 1112) and holds no record of it. For a ticket, Waitron already issues a corrective by substitution (R5 "S"), as question 8's wrong day describes. Waitron now does the same for a full invoice: an administrator gives the day the sale really happened, and Waitron issues an R4 by substitution, dated the day it is made, to the same customer and for the same amounts. It names the refused invoice and states €0.00 as replaced. Its date of operation is the day the sale really happened, when that differs from its own date. It goes in the series for full invoices' correctives, apart from the tickets'. For example, the server's clock runs a day ahead, so a meal on 31 March is invoiced to Acme SL dated 1 April; the tax agency refuses it, and the invoice is put right on 2 April:
  1. F/12, F1, dated 1 April, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82). The tax agency refuses it (error 1112).
  2. FR/3, R4 "S", issued 2 April, date of operation 31 March, to Acme SL (NIF B12345674): €9.00 (base €8.18, VAT €0.82). Names F/12; states €0.00 as replaced.
- **The credit made when a ticket becomes a full invoice.** When a ticket is made a full invoice (question 15), Waitron issues together a credit that cancels the ticket and a full invoice to the customer. If the tax agency refuses both as dated in the future, Waitron puts the full invoice right as above, and then the credit: once the tax agency holds both the ticket and the full invoice (or the replacement of either), an administrator can replace the credit with a negative R5 by substitution carrying the credit's figures, naming it and stating €0.00 as replaced. As with the full invoice, its date of operation is the day the administrator gives, when that differs from its own date.

  The tax agency's test service accepted both replacements: a full invoice and a credit, each refused as dated in the future, then an R4 "S" replacing the full invoice and an R5 "S" replacing the credit, in that order.

  *Are the R4 by substitution for the full invoice and the R5 by substitution for the credit the right documents here?*
- **A correction the tax agency refused as dated in the future** (added 24 December). The server's clock can also run ahead when money is given back. The tax agency then refuses the corrective (error 1112) and holds no record of it. Waitron now issues it again, by itself once the server's clock is right or when an administrator asks: a new corrective dated the day it is made, naming the refused corrective, not the ticket. It states the ticket as it stands now, and as replaced the ticket without the refused change _(2026-12-28, A2559: €0.00 where the tax agency refused the ticket too and holds nothing of it)_. For example, a meal and a refund on 30 March, with the clock a day ahead when the refund is made, put right on 1 April:
  1. A/40, F2, dated 30 March: €25.95 (base €23.59, VAT €2.36). Accepted.
  2. R/25, R5 "S", dated 31 March, date of operation 30 March: €15.95 (base €14.50, VAT €1.45). Names A/40; states €25.95 as replaced. The tax agency refuses it (error 1112).
  3. R/26, R5 "S", dated 1 April, date of operation 30 March: €15.95 (base €14.50, VAT €1.45). Names R/25; states €25.95 as replaced. Its paper says it replaces R/25 in full and gives −€10.00 as the amount of the correction.

  Sometimes Waitron cannot state the ticket again: everything was given back, the ticket was refused too and replaced first, it has since been made a full invoice, an amount replaced would be below zero, or an earlier corrective of it already went by differences. The new corrective is then by differences and carries only the change, for example −€25.95 naming R/25. For a full invoice Waitron does the same in the full invoices' corrective series.

  The tax agency's test service accepted the restated corrective, the one by differences after everything was given back, and a later correction on top, for a ticket and for a full invoice.

  *May R/26 repeat R/25 with the new date, saying that it replaces R/25 in full? And which quarter does the €10.00 belong to: Waitron counts it on the earlier of the two dates, here 31 March, in the first quarter, while the only corrective the tax agency holds is dated in the second?*

**18. A whole bill given free: what to issue and what VAT** (added 5 December, following your answer 1.10 and the first point of question 6)

Our separate note, "A whole bill given free: what to issue and what VAT is due", sets out each case with an everyday example, the laws and rulings in their own words, the full question and our proposed answer for each point below.

- **A meal eaten in, free for a business reason** (a complaint, a regular, a food writer). Is it outside VAT under LIVA 12.3.º and rulings V1496-08, V2330-18 and V1443-21, with V2347-24 the exception? May a venue treat these as "no VAT" by default if it records the reason and who authorised it? *Proposed: yes.*
- **The record for a free bill outside VAT.** Keep the €0.00 ticket (F2) but mark its lines N1 instead of S1? Or is no invoice needed? *Proposed: keep the F2, with N1 lines.*
- **Goods given to take away** (a bottle of wine, a cake). A self-supply of goods (art. 9.1.º b), taxed whatever the reason, on cost (art. 79.Tres), as V5091-26 holds for products given to influencers? And is a drink served at the table part of the restaurant service? *Proposed: yes to both.*
- **Staff meals, free on shift.** Outside VAT by analogy with V1154-09 (a free staff canteen), with the deduction kept? *Proposed: yes.*
- **Staff meals where the worker may take cash instead** (Catalonia's hospitality agreement, art. 38). A sale paid with wages under criterion (c) of the TEAC's resolution of 22 February 2022, as quoted in V0783-26, at 10%? On what value? Different where the agreement gives no choice? *Proposed: taxed at 10% on each meal's cost; not taxed where there is no choice.*
- **The document for a taxed self-supply** (the owner's personal guests). A full invoice (F1) from the venue to itself (`ClaveRegimen` 01, S1, base = cost, VAT at 10%), or may it be a ticket (F2)? *Proposed: an F1 to the venue itself.*
- **A meal in exchange for work** (a plumber's repair, an influencer's posts). A sale paid in kind, invoiced to the other party, on the value the parties agreed (which art. 79.Uno says defaults to cost), or on the menu price? *Proposed: a sale paid in kind, an F1 to the other party, on the agreed value, by default cost.*
- **Estimating cost** (still open from question 6). One gross margin per department, set to include staff costs (art. 79.Tres 2.ª)? Or ingredients only? *Proposed: one margin per department, including staff costs.*
- **Input VAT on a free bill outside VAT.** As we understood your answer 1.10, the "no VAT" route would also lose the deduction. Do art. 96.Uno.5.º b) and V1154-09 keep it for the ingredients and drinks of a free meal? *Proposed: the deduction is kept.*
- **Staff meals at a staff price** (say 50% off). Is the base what staff paid, or the normal market value because they are linked parties (art. 79.Cinco b)? *Proposed: the menu price, unless you know of an exception for staff meals.*
- **A free dish cooked, then cancelled with its charge kept** (added 16 December). A free takeaway burger (menu price €16.50, 10%) is started, then cancelled keeping its €0.00 charge; the guest pays €22.00 for the wine (21%). Waitron files €9.43 at 10% and €12.57 at 21%, VAT included. Does the burger still count as given with the sale, or should it leave the invoice, with the whole €22.00 at 21%? *Proposed: none; we found no rule for it.*

## Part 2: Español

**1. Cuándo se expide el tique de la mesa** (a partir de sus respuestas 1.1, 1.3, 1.4 y 1.8)

Nos indicó que el tique de una comida se expide al terminar la comida, aunque la cuenta no esté pagada del todo, y que lo pagado antes es un pago anticipado, con su propio tique, si lo que se paga está claramente identificado.

- **La comida termina cuando el personal imprime la cuenta.** El tique se expide en ese momento, por todo lo que figura en la cuenta, y los clientes pagan con él, en uno o varios pagos. *¿Es imprimir la cuenta el momento adecuado, y no servir el último plato ni cobrar el último pago?*
- **Una cuenta que nunca se imprime** se expide cuando se paga del todo, cuando el personal registra que los clientes se han marchado sin pagar, o al terminar la jornada comercial del local, lo que ocurra primero. Cada local fija el fin de su jornada a una hora en que está cerrado, por ejemplo las 05:00. Un tique expedido antes de pagarse indica el importe pendiente. *¿Es aceptable?*
- **Lo pagado a cuenta antes de terminar la comida, sin indicar platos,** no es un anticipo y no lleva tique propio. Por ejemplo, a las 21:30 Ana paga 30 € «a cuenta» de la cuenta de una mesa de cuatro y se marcha, y los demás pagan el resto a las 23:00. Waitron anota los 30 € en la cuenta, y el tique expedido al final recoge todo lo servido e indica los 30 € como ya pagados. Lo mismo vale para un grupo que deja 1.000 € a cuenta de su consumo al empezar la noche. Lo deducimos de su respuesta 1.8, según la cual una señal que no identifica nada no es un anticipo. En cambio, una empresa que paga 1.000 € por su cena del día 14, para 40 comensales con menú cerrado, ha identificado lo que paga: es un anticipo, con su propio tique, que el tique final descuenta. *¿Lo hemos entendido bien, o lo pagado a cuenta de la comida de esta mesa ya está «claramente identificado»? Si es un anticipo, ¿qué debe describir su tique cuando no indica platos, por ejemplo «pago a cuenta de la comida de la mesa 7», al 10 %?*

Nota: ____

**2. Después de expedido el tique de la mesa** (a partir de sus respuestas 1.2, 1.7, 2.1 y 2.2)

Como el tique puede expedirse antes de pagarse, Waitron imprime en cada tique los pagos hechos hasta ese momento, con la marca y las cuatro últimas cifras de cada tarjeta, y el importe pendiente, si lo hay.

- **Un pago posterior al tique** imprime un justificante de pago, sin número de factura, código QR ni importe pendiente. Nos confirmó (2.2) que un justificante así, impreso junto al tique, no es una factura. *¿Sigue sin serlo si se imprime horas o días después del tique? ¿Puede indicar el número del tique que paga?*
- **Una reimpresión del tique** lleva «DUPLICADO» y el mismo número, las mismas líneas, los mismos importes y el mismo código QR, además de los pagos hechos desde el original. Por ejemplo, un tique de 60,00 € impreso a las 22:00 indica «Pendiente: 60,00 €». El cliente paga con tarjeta a la mañana siguiente y pide un tique en el que conste el pago, y el personal lo reimprime con «Visa \*\*\*\*4034 60,00 €» y sin importe pendiente. El personal puede reimprimir en cualquier momento, pero el art. 14 del RD 1619/2012 solo admite duplicados en caso de varios destinatarios de una misma operación o de «pérdida del original». *¿Puede imprimirse un duplicado siempre que el cliente lo pida, y puede mostrar pagos posteriores al original? Si solo cabe por pérdida del original, ¿debe el personal registrar ese motivo?*
- **Comensales que dividen la cuenta después de imprimirla.** Imprimir la cuenta expide el tique de la mesa, de modo que, si los comensales deciden después pagar cada uno lo suyo, hay que deshacer el tique de la mesa y dar a cada comensal su propio tique. Proponemos una factura rectificativa (R5) que deja a cero el tique de la mesa y, después, un tique nuevo para cada comensal. Nos indicó (1.7) que el registro de anulación es para una factura expedida por error, por una operación que no llegó a producirse, y aquí la operación sí se produjo. *¿Es correcta la rectificativa, o se trata de una anulación, ya que el tique de la mesa se sustituyó antes de que nadie lo pagara?*
  _CONTESTADA, 25 de noviembre de 2026: se mantiene la rectificativa (R5). La respuesta del 18 de noviembre, «Either a cancellation or correction is acceptable here.» (vale tanto la anulación como la rectificación); la respuesta 1.9, el tique propio de cada comensal que pide cuentas separadas; las preguntas frecuentes de la AEAT: «La rectificación de una factura simplificada se registrará con la clave R5 cualquiera que sea el motivo de la misma.»; y el propietario: «the invoice is not correct because it was an invoice for a single person, and we need invoices for each person instead» (la factura no es correcta porque era para una sola persona y hace falta una para cada una)._
- **Sin precuenta.** Nos confirmó (1.2) que se admite una precuenta, impresa para que la mesa la revise antes de pagar, si se conserva vinculada al tique posterior. Hemos dejado de lado la precuenta: imprimir la cuenta expide el tique, y una mesa que divide la cuenta después se resuelve con una rectificativa, como se indica arriba. Las divisiones después de imprimir serán frecuentes, por lo que habrá muchas rectificativas. *¿Es aceptable, o deberíamos imprimir primero una precuenta y expedir el tique solo cuando la mesa haya decidido cómo pagar?*

Nota: ____

**3. El cliente que no quiere el tique** (a partir de su respuesta 1.11)

Nos indicó que el cliente no puede renunciar al tique, y que enviarlo por correo electrónico exige su consentimiento, que puede ser tácito. El personal pregunta «¿en papel o por correo?». Un tique impreso y dejado con la cuenta se considera entregado, aunque el cliente lo deje en la mesa. Para el correo, la caja muestra al cliente «Le enviaremos el tique a esta dirección. Puede pedir una copia en papel en cualquier momento», y el envío del correo se considera entrega. Waitron mantiene además la opción «Ninguno» para el cliente que no quiere ni una cosa ni otra, porque la mayoría de los clientes no quiere el tique e imprimirlos todos malgasta papel.

*Si el personal elige «Ninguno», ¿qué riesgo asume el local?*

Nota: ____

**4. Menús** (a partir de su respuesta 1.10)

Un menú tiene un precio único. Los platos que incluye se envían a cocina a 0,00 €. Un plato puede llevar un suplemento, y un plato incluido puede tener un extra de pago.

- **Qué detalla el tique.** El tique y la factura completa detallan cada menú con su precio, y todos los suplementos y extras de pago, pero no los platos incluidos sin nada que pagar. Por ejemplo, un menú de 14,00 € al 10 % incluye sopa, solomillo y una copa de vino. El solomillo lleva un suplemento de 5,00 € y la sopa una ración de pan de 1,50 €. El tique muestra el menú 14,00, Solomillo +5,00 y Sopa con Pan 1,50: 20,50 € en total. El vino no se detalla. El tique exige «La identificación del tipo de bienes entregados o de servicios prestados» (RD 1619/2012, art. 7.1.e), y la factura completa la «Descripción de las operaciones, consignándose todos los datos necesarios para la determinación de la base imponible» (art. 6.1.f). *¿Pueden omitirse los platos incluidos en el tique? ¿Pueden omitirse en la factura completa, o deben detallarse en ella, quizá sin precio?*
- **Reparto del precio entre tipos de IVA.** Cada producto incluido en un menú tiene su propio tipo de IVA (pregunta 5). Cuando los productos de un menú tienen tipos distintos, repartimos el precio del menú entre ellos en proporción al precio de cada uno vendido por separado, como hace su respuesta 1.10 con un artículo gratuito (LIVA art. 79.Dos). Hoy eso solo ocurre con un menú para llevar, porque todo lo que se consume en el local, bebidas incluidas, es servicio de restauración al 10 % (LIVA art. 91.Uno.2.2.º). Para llevar, el menú es una entrega de bienes y cada parte tributa a su tipo (LIVA art. 91.Uno.1.1.º; DGT V2949-16). Por ejemplo, un menú para llevar de 12,00 € incluye una hamburguesa que se vende por 9,50 € (comida, 10 %) y un refresco que se vende por 3,00 € (refresco azucarado, 21 %). El menú se reparte en 9,12 € al 10 % y 2,88 € al 21 %. *¿Es correcto? ¿Debe el reparto seguir exactamente los precios por separado, o basta una estimación razonable? Si el cliente prescinde del refresco y paga igualmente 12,00 €, ¿es todo comida al 10 %?*
- **Un menú para llevar cuyos productos tienen tipos distintos.** Se nos ha dicho que un menú toma el tipo de su producto principal: la comida con bebida toma el tipo de la comida. No siempre está claro cuál es el producto principal. Podríamos repartir el precio del menú entre los tipos en proporción al precio de cada producto vendido por separado, o dar a todo el menú el tipo del producto que supone la mayor parte de su precio. Lo segundo es fácil cuando, por ejemplo, una hamburguesa supone más de la mitad del precio, y más difícil cuando tres productos suponen un tercio cada uno. Hemos elegido lo primero: Waitron repartirá el precio de un menú para llevar en proporción al precio de cada producto vendido por separado, y cada parte tributará al tipo para llevar de ese producto. Por ejemplo, en un menú para llevar de 14,00 € con sopa, merluza y limonada, en el que la sopa y la merluza son comida al 10 % y la limonada va al 21 %, la parte de los 14,00 € que corresponde a la limonada tributa al 21 % y el resto al 10 %. *¿Es correcto?*
- **Qué imprime y registra un menú para llevar repartido.** En ese ejemplo (la sopa, la merluza y la limonada se venden por separado por 5,50 €, 12,50 € y 3,50 €; partes de 3,58, 8,14 y 2,28), el tique sigue mostrando el menú a 14,00 y los suplementos, y debajo nombra la sopa, la merluza y la limonada, cada una con su letra de IVA y sin importe, de modo que se identifican los bienes de cada tipo (RD 1619/2012, art. 7.1.e); el resumen de IVA muestra 11,72 € al 10 % (base 10,65, cuota 1,07) y 2,28 € al 21 % (base 1,88, cuota 0,40). La factura completa detalla cada producto con su parte, su base y su tipo. Si en la misma cuenta para llevar se regala un artículo (su respuesta 1.10), el menú cuenta como un solo artículo por su precio al repartir lo pagado, y la parte que le corresponde se reparte después entre sus productos. Si se anula después del pago un producto incluido, como la limonada, no se devuelve nada, porque el precio del menú no ha cambiado, y su parte queda registrada como estaba. *¿Es correcto cada uno de estos puntos?*

Nota: ____

**5. Tipos de IVA por producto, y un tipo erróneo descubierto después** (a partir de sus respuestas 1.4 y 1.13)

- **Dos tipos por producto.** Cada producto guarda un historial con fechas de dos tipos de IVA, uno para consumir en el local y otro para llevar, elegidos entre los tipos que admite la AEAT (0, 2, 4, 5, 7,5, 10 y 21). Un cambio puede programarse con antelación, por ejemplo desde el 1 de abril. La factura aplica los tipos de cada producto del día en que termina la comida (LIVA art. 90.Dos; su respuesta 1.4), de modo que una cena que termina pasada la medianoche del 1 de abril lleva los tipos del 1 de abril. Una señal conserva el tipo del día en que se pagó. *¿Es correcto?*
- **Para tomar aquí o para llevar, en la barra.** En la barra de un local que también tiene mesas, el personal cobra un refresco para tomar aquí (10 %), y el cliente se lo lleva. *¿Se mantiene el 10 %? Si el cliente no dice nada, ¿puede cobrarse como para tomar aquí?*
- **Un tipo demasiado bajo, descubierto después.** El producto se corrige («debió ser el 21 % desde el 1 de febrero») sin reescribir lo cobrado: los tiques de los clientes no cambian y no se remite nada a la AEAT. Para cada trimestre anterior, Waitron calcula el IVA debido considerando que el precio cobrado incluía el tipo correcto (su respuesta 1.13), y lo incluye en el informe de correcciones descrito en la pregunta 8, para que el gestor lo presente en una autoliquidación complementaria. Por ejemplo, 200 botellas de vino para llevar vendidas a 8,00 € en el primer trimestre, al 10 % en lugar del 21 %: 1.600 € × 21/121 − 1.600 € × 10/110 = 277,69 € − 145,45 € = 132,24 € a ingresar. *¿Es correcto? ¿La diferencia se calcula por línea de factura, por factura o sobre el total del trimestre para el producto? El redondeo da importes algo distintos.*
- **Un tipo demasiado alto.** Por ejemplo, el 21 % cobrado cuando correspondía el 10 %, de modo que el local ingresó IVA de más. Si regulariza en la autoliquidación en curso, el art. 89.Cinco.b LIVA dispone que «estará obligado a reintegrar al destinatario de la operación el importe de las cuotas repercutidas en exceso», lo que no puede hacer con un tique sin destinatario identificado. *¿Debe entonces solicitar la rectificación de la autoliquidación anterior (art. 120.3 LGT), o dejar el IVA como se declaró?*

Nota: ____

**6. Una mesa invitada, una señal retenida, una devolución de cortesía** (a partir de sus respuestas 1.5, 1.8 y 1.10)

- **Una mesa invitada.** Nos indicó que el tratamiento sin riesgo es el autoconsumo valorado a coste, con factura y registro (DGT V2347-24; LIVA art. 79.Cuatro). Por ejemplo, el propietario invita a cuatro clientes habituales a una comida que en carta suma 160 € y cuya materia prima cuesta 48 €: 48 € de base y 4,80 € de cuota, que paga el local. *¿El coste es solo la materia prima, o también una parte del personal y de los gastos generales? Sin escandallos, ¿puede usarse un porcentaje estándar sobre el precio de carta, por ejemplo el 30 %? ¿Qué documento se expide, a quién (al propio local o a la mesa) y qué registro se remite a la AEAT? La comida que se da gratis a un empleado durante su turno, ¿es también autoconsumo a coste, o no está sujeta?*
- **Una señal retenida cuando el cliente no se presenta.** Una señal de 40 € por una reserva tiene su propio tique: 36,36 € de base y 3,64 € de cuota al 10 %. Los clientes no se presentan y el local retiene los 40 € como indemnización, que no está sujeta (DGT V0839-20). Pero, para minorar el IVA ya repercutido, el art. 89.Cinco.b LIVA exige reintegrar la cuota al cliente. *¿Expide el local una rectificativa que anule los 3,64 €, aunque no devuelve nada, o se mantiene el tique de la señal?*
- **Una devolución de cortesía.** Un cliente se queja después de pagar 62 € y el encargado le devuelve 10 €. Nos indicó (1.5) que una rebaja posterior al tique requiere, en su caso, una factura rectificativa (LIVA art. 80.Uno.2.º). *¿Es obligatoria aquí la rectificativa, o puede el local devolver el dinero sin ella y seguir declarando el IVA sobre los 62 €?*
- **Una devolución de cortesía en una cuenta con dos tipos de IVA** (añadida el 21 de noviembre). Si todo lo que se consume en el local tributa al 10 % (pregunta 12), esto solo ocurre en una cuenta para llevar, por ejemplo una botella de vino de 12,00 € (21 %) y un queso de 8,00 € (4 %). El cliente se queja y el encargado le devuelve 5,00 €. Proponemos repartir los 5,00 € entre la cuenta en proporción a los precios de carta, como hace su respuesta 1.10 con un producto gratuito: −3,00 € en el vino (−2,48 € de base, −0,52 € de cuota) y −2,00 € en el queso (−1,92 € de base, −0,08 € de cuota). *Si la rectificativa es obligatoria (punto anterior), ¿es correcto repartir por precio de carta, o debe indicar el local qué productos se rebajan? Y, para confirmar el punto anterior: ¿es obligatoria la rectificativa, o puede el local devolver el dinero sin ella, manteniendo declarado el IVA sobre el precio completo, y anotar la devolución para su gestor?*
- **Una devolución en una factura completa** (añadida el 25 de noviembre; hecha el 26 de noviembre, y para un plato cancelado después del pago el 27 de noviembre). Cuando se devuelva dinero de una factura completa a nombre de una empresa, Waitron expedirá una factura rectificativa completa registrada como R1 por diferencias: por cortesía o queja (LIVA art. 80.Uno.2.º) y también por un plato que no llegó, que entendemos como una operación que queda en parte sin efecto (LIVA art. 80.Dos) y no como una factura simplemente errónea (R4). *¿Es correcta la R1 en ambos casos?*

  > **28-11-2026:** «por diferencias» describe lo que hace Waitron hoy. Según la decisión del propietario del 28 de noviembre, aún por construir, una devolución que deje la factura completa por encima de cero se registrará como R1 por sustitución, con los importes corregidos y los importes que sustituye; una devolución que la deje a cero sigue siendo por diferencias (pregunta 15). Sigue abierta la pregunta de si la R1 es correcta en ambos casos.

  > **05-12-2026:** hecho: una devolución que deje una factura completa por encima de cero se registra ahora como R1 por sustitución, salvo en los casos que enumera el punto «Añadido el 5 de diciembre» de la pregunta 15 (A1642 PR 4); si la deja a cero, sigue por diferencias.

Nota: ____

**7. Propinas**

Waitron puede ofrecer una propina al cobrar, y la deja fuera de la factura. El proveedor de pagos abona la propina al restaurante junto con el resto de la cuenta, y el restaurante la entrega al personal.

- **Porcentajes sugeridos.** El cliente ve opciones como sin propina, 5 %, 10 %, 15 % u otro importe, sin ninguna preseleccionada. Consideramos que la propina queda fuera del IVA. El criterio de las V1895-24, V5110-26 y V2182-23 es que «no se haya establecido una cuantía fija» y que el importe quede «a la libre determinación» de quien lo da, y una lista que el cliente puede ignorar no fija nada, porque la comida se debe con o sin propina. *¿Es correcto?*
- **Contabilización de las propinas de tarjeta.** Las propinas de tarjeta que se entregan al personal no son ingreso del restaurante. Son una deuda con el personal desde el día en que se cobran, que su pago en nómina cancela, de modo que no cuentan para la cifra de negocios (el Plan General de Contabilidad excluye de los ingresos «las cantidades recibidas por cuenta de terceros», norma de registro y valoración 14.ª; la consulta 2174-03 califica a la empresa de «mero intermediario»). Solo vale si el derecho a las propinas es del personal y no de la empresa. *¿Es correcto?*
- **Quién retiene el IRPF de una propina.** Depende de quién paga al trabajador (LIRPF art. 99.2; RIRPF art. 76.1; consulta 2174-03). Las propinas de tarjeta, y las propinas en efectivo que se dejan en la caja y se reparten al cierre, las paga el empleador, de modo que van en nómina con retención. El efectivo que se entrega directamente al camarero y este conserva, o un bote que gestiona el personal sin intervención de la empresa, lo paga el cliente: no hay retención, y el camarero lo declara. *¿Es correcto?*
- **Cotización de las propinas de tarjeta.** Entendemos que las propinas de tarjeta abonadas en nómina cotizan a la Seguridad Social, comunicadas como retribución ordinaria (código 0001), porque la TGSS no tiene código para propinas ni forma de comunicar una como excluida. La STS 692/2021 incluyó en la base de cotización las propinas de un casino, pero dijo que las de hostelería son distintas. *¿Es correcto, o es una cuestión para un asesor laboral?*

Nota: ____

**8. Cuando el reloj del servidor iba mal**

Cada registro remitido a la AEAT lleva la hora en que se generó, pero la factura indica solo la fecha. Cuando se descubre que el reloj del servidor iba mal y se corrige, proponemos lo siguiente.

- **Hora errónea, día correcto.** Por ejemplo, una venta de las 20:50 se fecha a las 21:10, o la factura 5 lleva una hora anterior a la de la factura 4 porque el reloj se atrasó. No corregimos nada y guardamos constancia del incidente. El art. 7.i de la Orden HAC/1177/2024, que exige el orden temporal de los registros, no se aplica a VERI\*FACTU (art. 3). *¿Es correcto? El caso 2.b del apartado 17 de las FAQ para desarrolladores pide un registro de subsanación para un error en un campo interno de un registro. ¿Incluye eso una hora errónea?*
- **Día erróneo.** Por ejemplo, una comida del 31 de marzo se fecha el 1 de abril. Expedimos una factura rectificativa que indica la fecha real y no cambia ningún importe (DGT V1665-22). Como toda rectificativa de tique, va en una serie propia, distinta de la de los tiques: las V1665-22, V0902-22, V1924-23 y V2611-24 dicen que la rectificativa de una fecha de expedición errónea «deberá constar en serie específica de factura», aunque la V2884-16 permitiría incluir las rectificativas de tiques en la serie de tiques. *¿Es correcto?*
- **IVA.** Waitron entrega al gestor un informe de IVA por trimestre. Una vez presentada la autoliquidación de un trimestre, su informe ya no cambia, de modo que una corrección posterior no puede añadirse sin más. En su lugar, toda corrección que afecte a un trimestre ya presentado figura en un informe de correcciones aparte, que muestra, para cada uno de esos trimestres y cada tipo de IVA, cuánto suben o bajan la base imponible y la cuota. El gestor lo utiliza para corregir esas autoliquidaciones.

  En el ejemplo, el error se descubre en mayo. El tique se contó en el segundo trimestre, porque estaba fechado el 1 de abril, pero la venta pertenece al primero. La autoliquidación del segundo trimestre aún no se ha presentado, así que su informe simplemente deja de contar el tique. La del primer trimestre se presentó el 20 de abril, así que el informe de correcciones muestra la base y la cuota del tique como un aumento del primer trimestre, y el gestor presenta una autoliquidación complementaria (LGT art. 122).

  *¿Es correcto? Y si el error se descubre cuando ya se ha presentado también la autoliquidación del segundo trimestre, ¿cómo debe recuperar el gestor el IVA declarado en ella: en la autoliquidación en curso, o solicitando la rectificación de la del segundo trimestre (LGT art. 120.3)?*
- **El cliente.** El tique no identifica al cliente, de modo que el local conserva la rectificativa y solo la entrega a un cliente que conozca, como nos indicó (1.7) para una devolución con tarjeta sin el cliente presente. *Como una corrección de fecha no cambia nada de lo que pagó el cliente, ¿supone algún riesgo no entregarla?*
- **La AEAT.** No comunicamos nada más allá del propio registro de la rectificativa, porque no encontramos ni obligación ni cauce para comunicar un incidente de reloj. *¿Es correcto?*

Nota: ____

**9. La declaración responsable**

Para cada versión del software, el productor firma una declaración responsable (Orden HAC/1177/2024, art. 15). Aún no hemos firmado ninguna.

- **Apartado d), componentes del sistema.** Pide los componentes, hardware y software, del sistema, «junto con una breve descripción de lo que hace dicho sistema informático y de sus principales funcionalidades». Nuestro borrador describe solo las partes que intervienen en la facturación:

  > Waitron es un software de punto de venta para restaurantes y bares. Se ejecuta en un servidor —un equipo del propio establecimiento— con Linux y Docker, y los terminales del establecimiento (cajas, comanderos, pantallas de cocina y el panel de gestión) se conectan a él por la red mediante un navegador.
  >
  > Hardware: Waitron no incluye hardware propio; funciona en cualquier ordenador que cumpla lo anterior.
  >
  > Software: el servidor Waitron, que genera, encadena, conserva y remite los registros de facturación; la biblioteca @waitron/verifactu (versión ‹versión de @waitron/verifactu›), que construye cada registro, su huella y el contenido del código QR, y lo remite, y que cuenta con su propia declaración responsable; las aplicaciones de los terminales, que solicitan al servidor las facturas y las muestran, y no generan registros de facturación; el agente de impresión, que envía a las impresoras del establecimiento los documentos que prepara el servidor y no genera registros de facturación; y los componentes de terceros de los que nos hacemos responsables: Node.js, SQLite, Litestream, Linux y Docker (la lista completa se muestra en el propio sistema).
  >
  > Cada instalación lleva la facturación de un único obligado tributario y aplica una única modalidad de cumplimiento, determinada por el paquete de país instalado; esta versión solo funciona como VERI\*FACTU.
  >
  > Principales funcionalidades: toma de pedidos por mesa o en barra, cobro en efectivo y con tarjeta, expedición de facturas simplificadas y completas, facturas rectificativas, consulta de las facturas emitidas e informes de ventas.

  Waitron hace además muchas cosas que nada tienen que ver con la facturación, como las reservas de mesa y el registro de jornada del personal. Una versión posterior añadirá un servidor de reserva: un segundo equipo que asume el servicio si falla el principal, y que entonces remite los registros con un nuevo número de instalación. *¿Basta con describir las partes de facturación, o debe el apartado d) recoger todas las funciones? Cuando una versión añada un servidor de reserva, ¿debe describirlo su declaración?*
- **Apartado f), varios obligados tributarios.** Pregunta si el sistema «permite ser usado por varios obligados tributarios o por un mismo usuario para dar soporte a la facturación de varios obligados tributarios». Respondemos N: cada local tiene su propia instalación, base de datos y certificado, en su propio equipo o en Waitron Cloud. Entendemos que el apartado f) se refiere a una instalación, no a que el producto se venda a muchos negocios. La biblioteca VERI\*FACTU que usa Waitron tendrá declaración propia, que responderá S, porque otro programa que la use puede facturar por varios obligados; la versión que Waitron usa hoy no tiene ninguna. *¿Es correcta la N para Waitron? En Waitron Cloud, Waitron gestiona una instalación distinta para cada local: ¿convierte eso a Waitron en «un mismo usuario» que da soporte a varios obligados, de modo que la respuesta deba ser S?*
- **Un local que cambia de servidor.** Un local que pasa de su propio equipo a Waitron Cloud, o al revés, conserva el código de sistema de Waitron, recibe un nuevo número de instalación y no necesita nueva declaración. *¿Es correcto?*

Nota: ____

**10. Conservación y acceso de la Administración**

- **Acceso sin internet.** Las facturas conservadas por medios electrónicos deben permitir el acceso en línea de la Administración (RD 1619/2012, arts. 21.2 y 23). El servidor de un local suele estar en el propio restaurante, en una red privada y sin dirección pública. Entendemos que se cumple si, cuando la Administración lo pide, el local permite sin demora injustificada consultar, buscar, copiar o descargar e imprimir todas las facturas, sin necesidad de conexión permanente (Orden EHA/962/2007, art. 5.3; DGT 0289-04). Si la AEAT lo pide desde su propia oficina, basta una copia del periodo en USB o mediante un enlace temporal de descarga. *¿Es correcto?*
- **Cómo es una copia.** Waitron tiene un acceso para el inspector. Su página de Facturas descarga cada factura como un PDF con la marca «DUPLICADO», con la misma disposición que el tique impreso o la factura en A4, y con el emisor, las líneas, los importes y el código QR de la venta tal como se expidió, pero con el texto de cabecera y el logotipo actuales. Un tique anulado o sustituido no lleva ninguna marca en la copia: la lista lo indica como anulado, o muestra la factura completa que lo sustituyó. *¿Es aceptable que la copia lleve la cabecera y el logotipo actuales? ¿Debería la propia copia indicar «Anulada el [fecha]» o «Sustituida por la factura [número]»?*
- **Qué conserva una sociedad de restauración.** Proponemos conservar, durante seis años: las facturas expedidas, tiques incluidos, y las recibidas (RD 1619/2012, art. 19.1); libros, correspondencia y documentación (Código de Comercio, art. 30.1); los demás justificantes tributarios (LGT art. 29.2.e); los registros de cobros y devoluciones; la declaración responsable de cada versión utilizada; los justificantes de pago de ventas de 1.000 € o más, que la ley pide conservar cinco años (Ley 7/2012, art. 7.Uno.4); y las proformas que no llegaron a factura. *¿Falta algo?*
- **Registros que la AEAT nunca recibió.** Un registro pendiente de envío, o uno rechazado, nunca llega a la AEAT: «no figuraría jamás en los sistemas de la AEAT (aunque constaría un rechazo)» (FAQ para desarrolladores), de modo que la copia del restaurante es la única. Lo conservamos, con la respuesta de la AEAT, hasta que se resuelva, y después durante los mismos seis años. *¿Es correcto?*
- **Reconstruir facturas tras una restauración.** Nos indicó (1.16) que, si el servidor se restaura desde una copia antigua, el local debe recuperar los registros de las facturas que faltan mediante el servicio de consulta de la AEAT para reconstruir sus copias. Según los documentos técnicos de la AEAT, la respuesta incluye de cada registro el número, la fecha, la descripción, el destinatario si lo hay, el desglose de IVA y los importes totales, pero no los platos. *¿Es aceptable una copia reconstruida así, o debe el local conservar la factura completa por otra vía, como su copia de seguridad continua?*

Nota: ____

**11. Dos preguntas de octubre, y otros asesores**

- **Cambio de razón social (S18).** Cada registro remitido a la AEAT lleva la razón social del negocio. Por ejemplo, un tique se expide el viernes con la razón social antigua, Bar Pepe SL. No hay conexión, así que su registro solo se remite el lunes, cuando la sociedad ya se llama Pepe Restauración SL, con el mismo NIF, y el censo de la AEAT ya recoge el nuevo nombre. *¿Debe el registro llevar el nombre antiguo, el que figura en el tique, o el nuevo que ya tiene la AEAT? Y si ese tique del viernes se anula el martes, ¿qué nombre lleva la anulación?*
- **Retener los registros posteriores a uno bloqueado (S19).** Cada registro lleva la huella del anterior, de modo que los registros forman una cadena. A veces Waitron no sabe si la AEAT recibió un registro, porque la conexión se cortó antes de la respuesta, o porque la AEAT lo rechaza una y otra vez. Waitron deja entonces de remitir los registros siguientes, reintenta cada hora el bloqueado y remite los demás cuando este pasa. Por ejemplo, el registro 41 se remite a las 21:00 y la conexión se corta antes de la respuesta de la AEAT. Los registros 42 a 50 esperan hasta que el 41 se confirma a las 22:00. La norma dice que «no pueden quedar RF generados sin remitir a la AEAT» (FAQ para desarrolladores, §5) y que hay que reintentar el envío al menos cada hora (Orden, art. 16.4), y el entorno de pruebas de la AEAT aceptó registros encadenados a uno que había rechazado. *¿Podemos retener los registros 42 a 50 hasta que pase el 41, o debemos remitirlos de inmediato? Si podemos retenerlos, ¿hasta cuándo?*
- **Preguntas fuera del ámbito fiscal.** *¿A quién nos recomienda para cada una, y puede responder usted alguna de ellas?*
  - **Metrología legal (S17, venta a peso).** Una balanza verificada pesa el producto y envía al TPV el peso, el precio por kilo y el importe, o el empleado teclea el peso. ¿Cumple la normativa, necesita nuestro software una certificación, y quién firma la declaración de conformidad?
  - **Laboral y nóminas.** Las horas extraordinarias con una jornada anual; el registro de jornada de una persona al sustituir el servidor; las propinas en la nómina; el reparto de propinas sin acuerdo; qué entrega Waitron a la gestoría; cuánto tiempo se conservan las ausencias y los cuadrantes.
  - **Protección de datos.** Conservar las anotaciones de alergias después de la comida como prueba, y la base jurídica para tratarlas durante ella; qué suprimir antes; los datos suprimidos que quedan en las copias de seguridad; qué evaluación necesita un solo restaurante; los datos de un antiguo empleado; los datos que la ley obliga a conservar; el papel de Waitron en los informes de errores; el registro de lo que hace el personal en la caja; la recogida de los datos del cliente para una factura.

Nota: ____

**12. Pagos parciales durante la comida, un anticipo de empresa superior a su comida, el IVA de una señal retenida y el tipo para consumir en el local** (añadida el 19 de noviembre, a partir de las decisiones del propietario sobre las preguntas 1, 4 y 6)

- **Pagos parciales durante la comida: confirmación de la interpretación del propietario.** Según su respuesta 1.3, tal como la anotamos, lo pagado antes de que la mesa haya sido servida del todo es un pago anticipado, con su propio tique al recibirse, siempre que lo pagado esté claramente identificado. El propietario lo interpreta como referido a lo pagado antes de que empiece la comida, por ejemplo la señal de una reserva o lo que paga una empresa antes del día. Una vez empezada la comida, los comensales pueden hacer varios pagos a cuenta del total final, y un pago lleva su propio tique solo si quien paga lo quiere: según el propietario, no hay diferencia entre que Ana pague 30 € al final y que pague 30 € y se marche una hora antes de que termine la comida. Si Ana lo quiere, recibe un tique o una factura completa propios por 30 €, «Pago a cuenta — consumo en mesa 7», al 10 %, y el tique de la mesa recoge solo el resto. Entendemos además que su respuesta 1.8, según la cual una señal que no identifica nada no es un anticipo, se refiere a una señal que puede gastarse en cualquier cosa y en cualquier momento, como un vale, y no a lo pagado a cuenta de esta comida. *¿Puede confirmar ambas interpretaciones?*
- **Un anticipo de empresa superior a su comida.** Una empresa paga 1.000 € (909,09 € de base y 90,91 € de cuota, facturados a su nombre) por una cena que suma 800 €. Según lo acordado con la empresa, el local devuelve 200 €, los anota como propina o los retiene como precio acordado. Para la propina, proponemos una rectificativa que descuenta 200 € de la factura del anticipo (−181,82 €, −18,18 €) sin devolver nada. Para el precio acordado, la factura del anticipo se mantiene y la factura final descuenta solo los 800 € de la comida, de modo que el IVA queda declarado sobre los 1.000 €. *¿Es correcto en cada caso? ¿Puede convertirse en propina no sujeta un importe pagado como anticipo acordado, cuando el cliente no la ha dejado libremente (pregunta 7)?*

  > **28-11-2026:** según la decisión del propietario del 28 de noviembre, aún por construir, la rectificativa de la propina deja la factura del anticipo en 800 €, así que será una rectificativa por sustitución con 727,27 € de base y 72,73 € de cuota, que indica los 909,09 € y 90,91 € que sustituye, y no −181,82 € y −18,18 € por diferencias. La rectificativa de la señal retenida, más abajo, deja su tique a cero, así que sigue siendo por diferencias (pregunta 15).
- **El IVA de una señal retenida.** Si el cliente no se presenta, proponemos una rectificativa que deja a cero el tique de la señal de 40 € (−36,36 €, −3,64 €), como ha decidido el propietario, y el local retiene los 40 € como indemnización. El cliente podría pedir la devolución de los 3,64 €, pero a menudo el local no sabe quién es, o el cliente nunca la pide. *¿Puede el local quedarse los 3,64 € si nadie los reclama? ¿Debe hacer algo más con ellos?* Waitron mostrará al gestor la señal retenida y los 3,64 €.
- **El tique del resto de la cuenta.** En el ejemplo anterior, el tique de la mesa al final detalla los platos a sus precios (120 €), descuenta el anticipo de Ana con su número, fecha e importe («Pago a cuenta n.º A/12, 19/11/2026», −30,00 €) y termina en los 90 € restantes, con el cuadro de IVA de lo restante (10 %: 81,82 € de base, 8,18 € de cuota). El propietario lo prefiere así porque el tique debe recoger lo consumido, y para cuadrar tiene que mencionar el anticipo. El tique propio de Ana muestra la base y la cuota de su anticipo (27,27 € y 2,73 €); el tique de la mesa no las repite bajo el anticipo. Proponemos que el registro remitido a la AEAT por el tique de la mesa recoja solo lo restante, por tipo (10 %: 81,82 € de base, 8,18 € de cuota, 90 € en total), como describe su respuesta 1.8; el registro no tiene campo para los platos ni para el anticipo. *¿Es esta la forma correcta de mostrar el anticipo en el tique de la mesa y en una factura completa? ¿Basta con el número, la fecha y el importe del anticipo, o deben figurar también su base y su cuota? ¿Es correcto que su registro recoja solo lo restante?*
- **El redondeo entre el anticipo y el resto.** Waitron calcula la base de cada plato y la redondea al céntimo, por lo que la cuota de un tique no siempre es exactamente su base por el tipo. Para el registro de la mesa descontamos la base y la cuota propias del anticipo, de modo que los dos tiques juntos declaren exactamente lo mismo que un solo tique por toda la comida. Por ejemplo, siete platos a 1,05 € al 10 % (0,95 € de base y 0,10 € de cuota cada uno, es decir, 6,65 € y 0,70 € la comida, 7,35 € en total) y un anticipo de 3,00 € (2,73 € y 0,27 €): el registro de la mesa recoge 3,92 € y 0,43 € (4,35 €), y con el anticipo suman 6,65 € y 0,70 €, como la comida entera. Calculados por sí solos, 4,35 € serían 3,95 € y 0,40 €, y los dos tiques declararían 0,67 € de cuota en lugar de 0,70 €. En nuestras pruebas, las dos formas difieren así, en unos céntimos, en entre cuatro y siete de cada diez cuentas. Cuando descontar las cifras del anticipo dejaría una cuota de signo contrario a la base, que la AEAT rechaza, calculamos lo restante por sí solo. Una base o una cuota de 0,00 € se declara tal como resulta: una comida de 30,05 € y un anticipo de 30,00 € dejan 0,05 € de base y 0,00 € de cuota. *¿Es correcto descontar la base y la cuota propias del anticipo? ¿Es aceptable en el registro de la mesa una cuota que se aparta unos céntimos de la base por el tipo, como ya ocurre hoy en el tique de una comida (6,65 € × 10 % = 0,67 €, declarado 0,70 €)?*
- **Un tique y una factura completa en una misma cuenta.** Cada pagador elige tique o factura completa: Luis puede pedir una factura completa a nombre de su empresa por su anticipo de 300 € mientras la cuenta de la mesa se cierra con un tique, o al revés. *¿Puede una factura completa descontar un anticipo documentado con tique, y un tique descontar un anticipo documentado con factura completa?* Lo construiremos permitiéndolo y añadiremos un rechazo si nos dice que no.
- **Una línea negativa en un tipo.** Cada anticipo se cobra al 10 %, como ha confirmado el propietario. Una cuenta de 20 € de comida al 10 % y 80 € de vino al 21 %, con un anticipo de 50 € al 10 %, deja para el resto un registro con una línea negativa al 10 % (−27,27 € de base, −2,73 € de cuota) junto a una positiva al 21 % (66,12 €, 13,88 €), 50 € en total. La copia que tiene Waitron de las validaciones de la AEAT lo acepta, y remitiremos uno al entorno de pruebas de la AEAT antes de construir sobre ello. *¿Puede un registro llevar una línea negativa en un tipo junto a una positiva en otro? ¿O puede cobrarse un anticipo hecho durante la comida al reparto de tipos de IVA de la cuenta hasta ese momento, para que esto no ocurra nunca?*
- **El tipo para consumir en el local.** *¿Tributa al 10 % todo lo que se consume en el local, bebidas incluidas, y los tipos de cada producto solo se aplican a lo que se lleva?*

Nota: ____

**13. Una devolución después de que el tique de la mesa haya descontado un pago a cuenta** (añadida el 21 de noviembre, a partir de la decisión del propietario sobre la pregunta 6 y los pagos a cuenta de la pregunta 12)

- **Devolver más de lo que recoge el tique de la mesa.** Una empresa paga 100 € por adelantado, con su propio tique, A/12: 90,91 € de base y 9,09 € de cuota al 10 %. La cena suma 120 €, así que el tique de la mesa, A/45, detalla los platos, descuenta A/12 (−100,00 €) y termina en los 20 € restantes (18,18 € de base y 1,82 € de cuota). Después, el local acepta devolver 30 €. Proponemos dos pasos. Primero, una rectificativa de A/45 devuelve los 20 € pagados en él, a los tipos de IVA de los platos, y se remite a la AEAT. Segundo, los 10 € restantes salen del pago a cuenta, cuyo tique ya no puede rectificarse una vez que A/45 lo ha descontado: el personal los devuelve como devolución del pago de A/12, y no se remite nada por ella. Su cuota, 0,91 € al 10 % (9,09 € de base), queda declarada, y la exportación para el gestor recoge la devolución con esa cuota. El propietario lo ha decidido así; en sus palabras: "let's use refund a payment, but add this approach to the adviser's list for confirmation" («usemos la devolución de un pago, pero añadamos este enfoque a la lista del asesor para que lo confirme»). Waitron rechazará la devolución sobre A/12 mientras A/45 conserve dinero que su rectificativa pueda devolver; el importe que se devuelve sobre A/12 es el que introduce el personal, ya que Waitron no puede saber cuánto se debe devolver. *¿Es aceptable? Si no lo es, ¿qué debe expedir o remitir el local por los 10 €, y puede dejar declarados los 0,91 € para que su gestor decida?*

Nota: ____

**14. Lo que hemos hecho a partir de sus respuestas: ¿lo hemos hecho bien?** (añadida el 23 de noviembre)

> **25-11-2026:** los dos botones de la caja para esto, Rectificar factura y Devolver un pago, pasaron a ser uno solo, Devolver dinero (PR 2 de [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md)). Las reglas de abajo no cambian.

- **Un producto gratuito en un tique con dos tipos de IVA** (su respuesta 1.10). Cuando un tique así incluye un producto gratuito (una invitación, o un descuento que lo deja a cero), Waitron reparte el precio pagado entre todos los productos, también el gratuito, en proporción a sus precios de carta. Por ejemplo, una ensalada de 10,00 € (4 %) y un agua de 2,00 € (21 %) gratis, por las que el cliente paga 10,00 €: Waitron presenta 8,33 € al 4 % (base 8,01 €, cuota 0,32 €) y 1,67 € al 21 % (base 1,38 €, cuota 0,29 €), 0,61 € de IVA en total; antes presentaba 10,00 € al 4 % (base 9,62 €, cuota 0,38 €) y nada al 21 %. Si el mismo tique tiene además un descuento, lo pagado después se reparte igual, por precio de carta: con 1,00 € menos en la cuenta, 7,50 € al 4 % (base 7,21 €, cuota 0,29 €) y 1,50 € al 21 % (base 1,24 €, cuota 0,26 €). En un tique sin nada gratuito, un descuento en un producto se queda en el tipo de ese producto. El tique del cliente sigue mostrando el agua como invitación, con las cifras repartidas en sus líneas de IVA; la hoja de invitaciones para el gestor sigue mostrando el agua a su precio de carta. En una factura completa a nombre de un cliente para el mismo tique, la línea de la ensalada muestra su precio de carta menos un descuento de 1,61 € y la del agua menos un descuento de 0,27 €, aunque solo el agua fue gratis. *¿Lo hemos hecho bien? ¿Debería repartirse también un descuento en un producto cuando nada es gratuito? ¿Es aceptable la línea de descuento bajo la ensalada en la factura completa?*
- **Una devolución de cortesía** (pregunta 6). Siempre que Waitron puede rectificar el tique, ese dinero se devuelve solo mediante una factura rectificativa. La devolución sin rectificativa queda para una propina, el dinero pendiente de productos cancelados después del pago, un pago a cuenta como el de la pregunta 13 y un tique que Waitron no puede rectificar: uno presentado por otro servidor de Waitron (todos los tiques de antes de pasar a otro servidor), uno sustituido por una factura completa, uno sin registro presentado, una factura completa a nombre de un cliente y uno cuyos registros hay que revisar. Mientras la Agencia Tributaria ha rechazado la presentación de un tique y se está corrigiendo, ninguna de las dos vías devuelve el dinero que llevaría una rectificativa hasta que la presentación corregida quede en cola para enviarse de nuevo; una propina y el dinero pendiente de productos cancelados después del pago se siguen devolviendo. El dinero devuelto se reparte entre los productos en proporción a sus precios de carta, y ningún producto devuelve más de lo que le queda en el tique: si un descuento o una rectificación anterior le dejó menos que su parte, devuelve lo que le queda y el resto se reparte entre los demás en las mismas proporciones. Por ejemplo, productos de 10,00 € (10 %) y 4,00 € (21 %) con 7,00 € devueltos presentan −5,00 € al 10 % (base −4,55 €, cuota −0,45 €) y −2,00 € al 21 % (base −1,65 €, cuota −0,35 €). Una ensalada de 10,00 € (4 %) vendida a 5,00 € y un agua de 2,00 € (21 %), con 3,00 € devueltos, presentan −2,50 € al 4 % (base −2,40 €, cuota −0,10 €) y −0,50 € al 21 % (base −0,41 €, cuota −0,09 €); si la ensalada se hubiera vendido a 1,00 €, devolvería solo ese 1,00 € (base −0,96 €, cuota −0,04 €) y el agua −2,00 € (base −1,65 €, cuota −0,35 €). Los 5,00 € del propio ejemplo de la pregunta 6 presentan −3,00 € al 21 % (base −2,48 €, cuota −0,52 €) y −2,00 € al 4 % (base −1,92 €, cuota −0,08 €). *¿Lo hemos hecho bien?*

  > **26-11-2026:** una factura completa a nombre de un cliente ya no está entre los tiques que Waitron no puede rectificar: el dinero que se devuelve por cortesía o por un plato pasa ahora por una factura rectificativa a nombre del mismo cliente (PR 2a de [docs/superpowers/plans/2026-11-25-correct-full-invoice.md](../superpowers/plans/2026-11-25-correct-full-invoice.md)). El dinero pendiente de un plato cancelado después del pago se sigue devolviendo sin rectificativa, como en un tique, igual que el devuelto en una factura que la Agencia Tributaria rechazó sin nada que Waitron pueda corregir; el fichero para el gestor recoge ambos.

  > **27-11-2026, A1614:** un tique presentado por otro servidor de Waitron ya no está entre los tiques que Waitron no puede rectificar: se juzga por el estado de su presentación como los del propio servidor, así que, cuando la Agencia Tributaria lo ha aceptado, el dinero que se devuelve por cortesía o por un plato pasa por una factura rectificativa que presenta el servidor en uso; mientras la Agencia no ha respondido, ese dinero espera.

  > **27-11-2026:** en una factura completa a nombre de un cliente, el dinero pendiente de un plato cancelado después del pago pasa ahora por la misma factura rectificativa, y mientras hay que revisar los registros del servidor espera en lugar de devolverse sin rectificativa (PR 2b del mismo plan). El dinero devuelto en una factura que la Agencia Tributaria rechazó sin nada que Waitron pueda corregir se sigue devolviendo sin rectificativa.

  > **27-11-2026, A1619:** el dinero devuelto ya no espera la respuesta de la Agencia Tributaria al tique, ni lo detiene un rechazo: en los tiques de este servidor o de otro, rechazados, detenidos o aún sin respuesta, pasa en el momento por una factura rectificativa, también en una factura completa rechazada sin nada que Waitron pueda corregir ([plan](../superpowers/plans/2026-11-27-a1619-corrections-never-wait-for-aeat.md)).

  > **28-11-2026:** dos cosas de este punto cambian según las decisiones del propietario del 28 de noviembre, cuando se construyan (pregunta 15). Una devolución que deje el tique por encima de cero se registrará por sustitución: en el primer ejemplo, la rectificativa recoge lo que queda, 5,00 € al 10 % y 2,00 € al 21 %, e indica los importes que sustituye, en lugar de −5,00 € y −2,00 €. El reparto del dinero entre los productos no cambia. Y ningún tique se sustituirá por una factura completa mediante una F3: un tique que pasa a factura completa se abona con un registro negativo de tique (F2) y se expide una factura completa ordinaria (F1), y una devolución posterior pasa por una rectificativa de la factura completa.

  > **05-12-2026:** los tiques ya se rectifican por sustitución cuando queda algo por pagar, salvo en los casos que enumera el punto «Añadido el 5 de diciembre» de la pregunta 15 (A1642 PR 3), y también las facturas completas, como R1, desde el A1642 PR 4.

Nota: ____

**15. Cómo rectifica Waitron una factura: ¿lo tenemos bien planteado?** (añadida el 28 de noviembre)

Hoy Waitron rectifica una factura ya expedida por diferencias: la rectificativa recoge solo el cambio, normalmente en negativo, una R5 para un tique y una R1 para una factura completa. La única excepción es un tique que la Agencia Tributaria ha rechazado, que se sustituye (la fecha errónea de la pregunta 8). El propietario ha decidido cambiarlo. Lo construiremos sin esperar su respuesta, y remitiremos rectificativas por sustitución al entorno de pruebas de la AEAT antes de usarlas. Varios puntos son nuestra mejor interpretación, y cada uno lo indica. Las preguntas frecuentes para desarrolladores de la AEAT (§27) admiten ambos métodos para un tique: «La rectificación de la simplificada puede hacerse por diferencias o por sustitución, y en caso de sustitución podría hacerse mediante una o dos facturas».

> **01-12-2026:** una factura completa que la Agencia Tributaria rechazó por tener fecha futura ahora también se sustituye, mediante una R4 por sustitución (pregunta 17).

> **05-12-2026:** los tiques ya se rectifican por sustitución cuando queda algo por pagar, salvo en los casos que enumera el punto «Añadido el 5 de diciembre» de la pregunta 15 (A1642 PR 3), y también las facturas completas, como R1, desde el A1642 PR 4.

Salvo que un ejemplo indique el documento del que parte, parte de un mismo tique, S/101 del 20 de marzo: 1 cerveza a 3,00 € y 2 raciones de patatas a 6,00 €, 9,00 € al 10 % (base 8,18 €, cuota 0,82 €). Cuando interviene una factura completa, el cliente es Acme SL (NIF B12345674). Los documentos se numeran en las series por defecto: S para los tiques, F para las facturas completas, SR para las rectificativas de tiques y FR para las rectificativas de facturas completas. Cada ejemplo enumera, en orden y uno por línea, los documentos que expide Waitron: número, tipo, fecha de expedición, total con base y cuota, el documento que identifica y, en una sustitución, los importes que indica como sustituidos. La fecha de operación solo se indica cuando difiere de la fecha de expedición.

- **Una rectificación que deja algo por pagar se hace por sustitución, en un solo documento.** Si se quita la cerveza, Waitron expide una R5 por sustitución por lo que queda: 2 raciones de patatas, 6,00 € (base 5,45 €, cuota 0,55 €), e indica los 8,18 € y 0,82 € que sustituye. Es la primera de las dos formas de la AEAT: «Informando de un nuevo registro en el que se indiquen los importes correctos tras la rectificación […] y a su vez de los importes rectificados respecto de la factura original». El papel muestra las líneas y el total corregidos, y también el cambio, −3,00 €, como exige el art. 15.5 del RD 1619/2012 para un tique rectificado así: «bien tal y como quedan tras la rectificación efectuada, señalando igualmente en este caso el importe de dicha rectificación». Una factura completa se rectifica igual, con una R1 por sustitución a nombre del mismo cliente, en la serie de rectificativas de facturas completas (hay un ejemplo en *Una factura completa por un tique anterior*, más abajo). El propietario eligió la sustitución porque la última rectificativa basta para ver lo que se cobró al cliente, sin leer las anteriores. Por ejemplo, se quita la cerveza el 20 de marzo:
  1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
  2. SR/7, R5 "S", 20 de marzo: 6,00 € (base 5,45 €, cuota 0,55 €), las 2 raciones de patatas. Identifica S/101; importes sustituidos: base 8,18 €, cuota 0,82 €. Su papel muestra también el cambio, −3,00 €.

  *¿Es admisible la sustitución en toda rectificación que deja algo por pagar, tanto en tiques como en facturas completas?*
- **Una rectificación posterior identifica la última versión.** Si después se quita también una ración de patatas, Waitron expide otra R5 por sustitución: 1 ración de patatas, 3,00 € (base 2,73 €, cuota 0,27 €). Identifica la rectificativa de 6,00 €, no el tique original, e indica como importes sustituidos los 5,45 € y 0,55 € de esa rectificativa. Cada rectificación posterior hace lo mismo, tantas veces como haga falta. Las preguntas frecuentes de la AEAT incluyen ejemplos así, «Rectificación de factura rectificativa previa», en los que la nueva sustitución indica como importes rectificados los de la rectificativa anterior, aunque su descripción de la primera forma habla de los importes rectificados «respecto de la factura original». Por ejemplo, tras quitar la cerveza el 20 de marzo, se quita una ración de patatas el 5 de abril:
  1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
  2. SR/7, R5 "S", 20 de marzo: 6,00 € (base 5,45 €, cuota 0,55 €). Identifica S/101; importes sustituidos: base 8,18 €, cuota 0,82 €.
  3. SR/8, R5 "S", expedida el 5 de abril, fecha de operación 20 de marzo (punto (b), más abajo): 3,00 € (base 2,73 €, cuota 0,27 €), 1 ración de patatas. Identifica SR/7; importes sustituidos: base 5,45 €, cuota 0,55 €. Su papel muestra también el cambio, −3,00 €.

  *¿Puede cada sustitución identificar la última versión e indicar sus importes, o debe cada una identificar el tique original e indicar los importes de este?*
- **Una rectificación que deja la factura a cero sigue siendo por diferencias.** Devolverlo todo, cancelar una cuenta impresa y dividir una cuenta impresa (pregunta 2) dejan a cero la última versión. En estos casos Waitron expide una R5 por diferencias por el total de la última versión en negativo, −9,00 € (base −8,18 €, cuota −0,82 €) en el tique sin rectificar, y después, si la cuenta se divide, un tique nuevo para cada comensal. No expide una sustitución con todos los importes a cero. Un tique impreso por el que no se sirvió nada y nadie pagó se sigue anulando con un registro de anulación, como nos indicó (1.7) para una operación que no llegó a producirse. A juicio del propietario, una rectificativa que deja el tique a cero se entiende mejor que una factura por nada. Por ejemplo:
  - Se devuelve todo, o se cancela la cuenta impresa, con el tique sin rectificar:
    1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
    2. SR/7, R5 "I", 20 de marzo: −9,00 € (base −8,18 €, cuota −0,82 €). Identifica S/101.
  - Se devuelve todo lo que queda después de quitar la cerveza:
    1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
    2. SR/7, R5 "S", 20 de marzo: 6,00 € (base 5,45 €, cuota 0,55 €). Identifica S/101; importes sustituidos: base 8,18 €, cuota 0,82 €.
    3. SR/8, R5 "I", 20 de marzo: −6,00 € (base −5,45 €, cuota −0,55 €). Identifica SR/7, la última versión (punto (a), más abajo).
  - Se divide la cuenta impresa: un comensal paga la cerveza y otro las patatas:
    1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
    2. SR/7, R5 "I", 20 de marzo: −9,00 € (base −8,18 €, cuota −0,82 €). Identifica S/101.
    3. S/102, F2, 20 de marzo: 3,00 € (base 2,73 €, cuota 0,27 €), la cerveza.
    4. S/103, F2, 20 de marzo: 6,00 € (base 5,45 €, cuota 0,55 €), las 2 raciones de patatas.
  - No se sirvió nada y nadie pagó: un registro de anulación de S/101, y ninguna rectificativa.

  *¿Es admisible que una misma factura se rectifique por sustitución mientras queda algo y después por diferencias hasta cero?*
- **Dividir o cancelar una factura completa impresa (nuestra mejor interpretación).** Hoy Waitron rechaza ambas cosas. Proponemos una rectificativa por diferencias que deja a cero la factura completa, a nombre del mismo cliente: una R4 para una división y una R1 para una cancelación. Las cuentas nuevas empiezan como facturas completas para ese cliente, y el personal puede cambiar el cliente o convertir cualquiera de ellas en tique. Para la división elegimos la R4, el tipo de la AEAT para una «modificación de la base imponible del IVA por causas distintas a las previstas en el artículo 80 LIVA», porque la comida se sirvió tal como se facturó y solo hay que volver a expedir la factura. Para una cancelación elegimos la R1, porque la operación queda sin efecto, como la pregunta 6 entiende un plato que no llegó (LIVA art. 80.Dos). Por ejemplo, la comida de 9,00 € se factura a Acme SL, y después:
  - Los comensales deciden pagar por separado, Acme SL las patatas y otro comensal la cerveza:
    1. F/12, F1, 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €).
    2. FR/3, R4 "I", 20 de marzo, a Acme SL: −9,00 € (base −8,18 €, cuota −0,82 €). Identifica F/12.
    3. F/13, F1, 20 de marzo, a Acme SL: 6,00 € (base 5,45 €, cuota 0,55 €), las 2 raciones de patatas.
    4. S/102, F2, 20 de marzo: 3,00 € (base 2,73 €, cuota 0,27 €), la cerveza.
  - Se cancela la cuenta:
    1. F/12, F1, 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €).
    2. FR/3, R1 "I", 20 de marzo, a Acme SL: −9,00 € (base −8,18 €, cuota −0,82 €). Identifica F/12.

  *¿Es correcta la R4 para una división y la R1 para una cancelación? ¿Pueden ser tiques las cuentas nuevas, o deben seguir siendo facturas completas al mismo cliente?*

  > **02-12-2026:** ya está hecho (A1643 PR 2): **No se sirvió nada** expide la R1 y **Reabrir cuenta** la R4. La cuenta reabierta, y cada cuenta nueva a la que se pasen sus platos, empieza como factura completa al mismo cliente; el personal puede cambiar el cliente, o convertirla en tique mientras no tenga ningún pago. Pagar algunos platos directamente desde una factura completa impresa sigue rechazándose hasta un cambio posterior.
- **Cambiar el cliente de una factura completa (nuestras mejores interpretaciones).** Si los datos del cliente eran erróneos, por ejemplo la razón social mal escrita o una dirección equivocada de la misma empresa, Waitron expide una R4 por sustitución con los mismos importes y los datos corregidos. La R4 de la AEAT recoge el caso «Cuando se haya consignado erróneamente algún dato no monetario de la factura». Si cambian a la vez los datos y los importes, Waitron expide una sola R1 por sustitución que recoge ambas cosas. Si la comida debe facturarse a otro cliente distinto, Waitron expide una R4 por diferencias que deja la factura a cero, a nombre del cliente anterior, y después una factura completa nueva al nuevo cliente. Por ejemplo, la comida se facturó el 20 de marzo y el cambio se hace el 5 de abril:
  - La razón social se escribió mal, «Acne SL», con el NIF de Acme SL:
    1. F/12, F1, 20 de marzo, a Acne SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €).
    2. FR/3, R4 "S", expedida el 5 de abril, fecha de operación 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €). Identifica F/12; importes sustituidos: base 8,18 €, cuota 0,82 €. Su papel muestra un cambio de 0,00 €.
  - La razón social se escribió mal, como arriba, y además se devuelve la cerveza:
    1. F/12, F1, 20 de marzo, a Acne SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €).
    2. FR/3, R1 "S", expedida el 5 de abril, fecha de operación 20 de marzo, a Acme SL (NIF B12345674): 6,00 € (base 5,45 €, cuota 0,55 €), las 2 raciones de patatas. Identifica F/12; importes sustituidos: base 8,18 €, cuota 0,82 €. Su papel muestra también el cambio, −3,00 €.
  - La comida debe facturarse a Beta SL:
    1. F/12, F1, 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €).
    2. FR/3, R4 "I", 5 de abril, a Acme SL: −9,00 € (base −8,18 €, cuota −0,82 €). Identifica F/12. _(2026-12-25, A2400: ahora con fecha de operación 20 de marzo.)_
    3. F/13, F1, expedida el 5 de abril, fecha de operación 20 de marzo (punto (d), más abajo), a Beta SL: 9,00 € (base 8,18 €, cuota 0,82 €).

  *¿Es correcto cada uno de estos casos? ¿Puede una sola R1 recoger a la vez un cambio de importe y la corrección de los datos del cliente? ¿Un cliente distinto requiere una factura nueva y no una rectificativa?*
- **Una factura completa por un tique anterior, sin F3 (la serie y las fechas son nuestra mejor interpretación).** Un cliente vuelve y pide una factura completa por el tique de 9,00 €, a nombre de Acme SL. En lugar de una F3, Waitron abona el tique con un registro negativo de tique (F2) por su importe vigente, −9,00 € (base −8,18 €, cuota −0,82 €), numerado en la serie de tiques, y después expide una factura completa ordinaria (F1) a Acme SL con las mismas líneas. Si ya se hubiera quitado la cerveza, el abono sería de −6,00 € (base −5,45 €, cuota −0,55 €) y la factura completa recogería las 2 raciones de patatas, 6,00 € (base 5,45 €, cuota 0,55 €). Las preguntas frecuentes de la AEAT lo prevén: «En el caso de que se realice un abono de la factura simplificada (mediante el envío de un registro negativo con clave “F2”), la factura emitida en sustitución de esta tendrá que informarse con la clave “F1”». Cualquier rectificación posterior se hace sobre la factura completa, con una R1. Cada factura completa corresponde a un solo tique. El abono y la factura completa llevan la fecha de operación del tique, de modo que un tique de marzo que pasa a factura completa en abril suma cero en el primer trimestre y no afecta al segundo. La AEAT pide esa fecha en una rectificativa de factura completa (R1): «la fecha en que se realizó la entrega o prestó el servicio, indicada en la factura inicial», pero, en su segunda forma de sustitución, el registro negativo de su primer ejemplo la deja vacía: «Fecha Operación: dejar en blanco». Un tique que descontó un anticipo sigue el mismo camino (añadido el 2 de diciembre); un tique aún sin pagar, o cerrado como pago aplazado, sigue el mismo camino (añadido el 4 de diciembre): el tique conserva la deuda y, en un tique aún sin pagar, el cobro posterior se registra contra él. Por ejemplo:
  - Se pide el mismo día, el 20 de marzo:
    1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
    2. S/102, F2, 20 de marzo: −9,00 € (base −8,18 €, cuota −0,82 €), el abono. Su registro no identifica ninguna otra factura; su papel lleva el encabezado «Abono de la factura simplificada», seguido de S/101 con su fecha y hora.
    3. F/12, F1, 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €), con las mismas líneas. Su registro no identifica ninguna otra factura; su papel lleva el encabezado «Sustituye a la factura simplificada», seguido de S/101 con su fecha y hora.
  - Se pide el 5 de abril, en el trimestre siguiente:
    1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €).
    2. S/140, F2, expedida el 5 de abril, fecha de operación 20 de marzo: −9,00 € (base −8,18 €, cuota −0,82 €), el abono, con el papel redactado como arriba.
    3. F/12, F1, expedida el 5 de abril, fecha de operación 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €), con el papel redactado como arriba.
  - Después, el 10 de abril, se devuelve la cerveza, tras la factura completa del 5 de abril:
    4. FR/3, R1 "S", expedida el 10 de abril, fecha de operación 20 de marzo, a Acme SL (NIF B12345674): 6,00 € (base 5,45 €, cuota 0,55 €), las 2 raciones de patatas. Identifica F/12; importes sustituidos: base 8,18 €, cuota 0,82 €. Su papel muestra también el cambio, −3,00 €.
  - *Añadido el 31 de diciembre (nuestra mejor interpretación).* Un tique ya rectificado. Una mesa paga 12,00 € y recibe A/1. Después se quita un plato de 4,00 €, se devuelven 4,00 € y el cliente recibe un tique rectificado, R/1, de 8,00 €. El cliente pide entonces una factura completa a nombre de Acme SL. Todo en el mismo día:
    1. A/1, F2: 12,00 € (base 10,91 €, cuota 1,09 €).
    2. R/1, R5 "S": 8,00 € (base 7,27 €, cuota 0,73 €). Identifica A/1; importes sustituidos: base 10,91 €, cuota 1,09 €.
    3. A/2, F2: −8,00 € (base −7,27 €, cuota −0,73 €), el abono. Su registro no identifica ninguna otra factura.
    4. F/1, F1, a Acme SL (NIF B12345674): 8,00 € (base 7,27 €, cuota 0,73 €). Su registro no identifica ninguna otra factura.

    Los papeles de A/2 y F/1 identifican A/1, el primer tique, aunque su importe es el de R/1 y el tique que tiene el cliente puede ser R/1. *¿Pueden identificar A/1, o deben identificar R/1, o ambos?*
  - Un tique de un pago a cuenta (añadido el 2 de diciembre). El 19 de marzo una mesa paga 30,00 € a cuenta y se lleva su propio tique, S/90, que describe la operación como «Pago a cuenta — consumo en mesa 7». El 20 de marzo lo piden a nombre de Acme SL:
    1. S/91, F2, expedida el 20 de marzo, fecha de operación 19 de marzo: −30,00 € (base −27,27 €, cuota −2,73 €), el abono.
    2. F/13, F1, expedida el 20 de marzo, fecha de operación 19 de marzo, a Acme SL (NIF B12345674): 30,00 € (base 27,27 €, cuota 2,73 €).

    Los dos registros describen la operación como lo hizo S/90, «Pago a cuenta — consumo en mesa 7». Cuando después se imprime la cuenta de la mesa, de 120,00 €, su tique descuenta la factura completa por su número y fecha: «Pago a cuenta n.º F/13», con la fecha de expedición de F/13, 20 de marzo, −30,00 €. El registro del tique de la mesa recoge solo lo que queda, 90,00 € (base 81,82 €, cuota 8,18 €), igual que sin la factura completa. El dinero que se devuelva sobre el pago a cuenta después del cambio, y antes de que el tique de la mesa lo descuente, va sobre F/13, con una R1. Una vez que el tique de la mesa lo ha descontado, ya no puede pasar a factura completa, y el dinero que se devuelva sigue la pregunta 13: mientras el tique de la mesa tenga dinero que una rectificativa suya pueda devolver, se devuelve primero ese; el resto es una devolución del pago, sin ningún registro. Si se reabre la cuenta de la mesa, el descuento queda sin efecto hasta que la cuenta se vuelva a imprimir, y lo que se devuelva mientras tanto va sobre F/13, con una R1.
  - Un tique de la mesa que descontó un pago a cuenta (añadido el 2 de diciembre). El 19 de marzo una mesa paga 30,00 € a cuenta y se lleva su propio tique, S/90. La cuenta de la mesa, de 120,00 €, se imprime el mismo día como S/95: detalla los platos, descuenta «Pago a cuenta n.º S/90», con la fecha de S/90, −30,00 €, y termina en 90,00 € (base 81,82 €, cuota 8,18 €). El 25 de marzo la empresa que pagó la cuenta pide S/95 a su nombre:
    1. S/96, F2, expedida el 25 de marzo, fecha de operación 19 de marzo: −90,00 € (base −81,82 €, cuota −8,18 €), el abono. Su copia impresa y su copia en A4 recogen los platos por −120,00 € y la línea del pago a cuenta por +30,00 €.
    2. F/14, F1, expedida el 25 de marzo, fecha de operación 19 de marzo, a la empresa: 90,00 € (base 81,82 €, cuota 8,18 €). Su copia impresa da los precios sin IVA, bajo «Precios sin IVA»: los platos por 109,09 € y «Pago a cuenta n.º S/90», con la fecha de S/90, por −27,27 €, y termina en 90,00 €. Su copia en A4 da en cada línea la base, el tipo y el total: los platos 109,09 €, 10 %, 120,00 €; el pago a cuenta −27,27 €, 10 %, −30,00 €.

    El pago a cuenta sigue siendo de S/90, y S/95 conserva el dinero de la cuenta; dondequiera que el personal vea qué documento descontó el pago, ve F/14. El dinero que se devuelva después sobre la cuenta va sobre F/14, con una R1 cuyas líneas son solo platos, y sale del dinero que conserva S/95; S/95, una vez abonado, ya no se puede rectificar. Se rechaza devolver el pago de S/90 mientras S/95 tenga dinero que una R1 de F/14 pueda devolver. Cuando descontar las cifras propias de S/90 habría dejado en el registro de la cuenta una cuota de signo contrario a la base, y la cuenta calculó lo restante por sí sola (el punto sobre el redondeo de la pregunta 12), la base de la línea del pago a cuenta en las dos copias de F/14 puede apartarse de la de S/90: siete platos a 1,05 € menos un pago de 7,34 € muestran una base de −6,64 €, frente a los 6,67 € de S/90.
  - Un tique cerrado como pago aplazado (añadido el 4 de diciembre). El 30 de noviembre un repartidor de Acme SL toma una cerveza y dos raciones de patatas en el mostrador, 9,00 € (base 8,18 €, cuota 0,82 €), y la cuenta se cierra como pago aplazado: S/123, F2, cuyo papel pide una transferencia con S/123 como referencia. El 2 de diciembre Acme pide una factura completa antes de pagar:
    1. S/140, F2, expedida el 2 de diciembre, fecha de operación 30 de noviembre: −9,00 € (base −8,18 €, cuota −0,82 €), el abono. Su papel no dice nada del pago.
    2. F/15, F1, expedida el 2 de diciembre, fecha de operación 30 de noviembre, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €). Su papel pide la transferencia con F/15 como referencia.

    La deuda sigue registrada contra S/123. La hoja de pagos aplazados del gestor conserva la fila de S/123 y nombra F/15 a su lado. Como en todo pago aplazado, Waitron no registra ningún cobro cuando llega el dinero.
  - Un tique aún sin pagar (añadido el 4 de diciembre). El 4 de diciembre dos personas de Acme SL se van de la mesa 9 sin pagar una cerveza y dos raciones de patatas, 9,00 € (base 8,18 €, cuota 0,82 €); el personal registra que se fueron, lo que expide S/160, F2. El 5 de diciembre Acme pide una factura completa antes de pagar:
    1. S/161, F2, expedida el 5 de diciembre, fecha de operación 4 de diciembre: −9,00 € (base −8,18 €, cuota −0,82 €), el abono.
    2. F/18, F1, expedida el 5 de diciembre, fecha de operación 4 de diciembre, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €), como importe pendiente.

    Cuando Acme paga los 9,00 €, en efectivo o con tarjeta, el cobro se registra contra S/160, que queda saldado; el abono y F/18 no llevan ningún cobro, y el dinero se cuenta una sola vez, el día en que se paga.

  *¿Es correcto el abono seguido de una factura completa nueva, en lugar de una F3? ¿Debe ir el abono en la serie de tiques? ¿Deben llevar ambos la fecha de operación del tique, o debe dejarla vacía el abono, como en el ejemplo de la AEAT? ¿Cambia algo en un tique que es un anticipo o que descontó uno, o en uno aún sin pagar o cerrado como pago aplazado? Waitron pasa un tique a factura completa sea cual sea la respuesta de la AEAT, también si lo rechazó o aún no ha respondido, y el papel del abono sigue identificando ese tique (añadido el 30 de noviembre). ¿Es correcto?*
- **Una sustitución que identifica una versión rechazada por la AEAT.** El propietario decidió el 27 de noviembre que una rectificación identifica el documento anterior aunque la AEAT lo haya rechazado. Así, si la AEAT rechazó el tique de 9,00 € y después se quita la cerveza, la R5 por sustitución identifica ese tique e indica como importes sustituidos 8,18 € y 0,82 €, aunque la AEAT no tiene ningún registro aceptado con ellos. Un tique rechazado por su fecha se corrige de otra forma (pregunta 8): su sustitución indica 0,00 € como importes sustituidos. Por ejemplo:
  1. S/101, F2, 20 de marzo: 9,00 € (base 8,18 €, cuota 0,82 €). La AEAT lo rechaza.
  2. SR/7, R5 "S", 20 de marzo: 6,00 € (base 5,45 €, cuota 0,55 €), las 2 raciones de patatas. Identifica S/101; importes sustituidos: base 8,18 €, cuota 0,82 €.

  *¿Debe una sustitución que identifica una versión rechazada indicar los importes de esa versión, o 0,00 €?*
- **Corregir la fecha de un tique que ya tuvo una devolución.** El tique de 50,00 € de una mesa se imprime a las 23:58 del 31 de marzo con el reloj del servidor adelantado un día, así que lleva fecha de 1 de abril. El servidor está sin conexión, de modo que el rechazo de la AEAT (fecha posterior a la actual, error 1112) solo llega cuando vuelve la conexión. Entretanto se ha corregido el reloj, y a las 12:00 del 1 de abril se devuelven 5,00 € al cliente. Según las reglas anteriores, eso es una R5 por sustitución por 45,00 € que identifica el tique. Cuando llega el rechazo, la AEAT no tiene ningún importe del tique, pero sí el cambio de −5,00 € de la devolución. Por eso la corrección de fecha no puede limitarse a identificar la versión de 45,00 €: indicara los importes sustituidos que indicara, la AEAT acabaría teniendo −5,00 € o 40,00 €. En su lugar, la corrección de fecha sustituye el tique rechazado como lo hace en un tique sin rectificativas (pregunta 8): recoge el tique completo, 50,00 € con el 31 de marzo como fecha de operación, identifica el tique e indica 0,00 € como importes sustituidos. La sustitución de la devolución se mantiene, y cualquier rectificación posterior la identifica, porque es la última versión de lo que pagó el cliente. La AEAT tiene entonces 50,00 € − 5,00 € = 45,00 €. Esto solo funciona si la AEAT aceptó la devolución; si también la hubiera rechazado, la devolución necesitaría su propia corrección, que Waitron aún no tiene. Waitron ya emite esta corrección de fecha después de una devolución; hasta que se apliquen las reglas anteriores, esa devolución es una rectificativa por diferencias (R5 "I", −5,00 €) que identifica el tique. Por ejemplo, al 10 %:
  1. S/201, F2, con fecha de 1 de abril: 50,00 € (base 45,45 €, cuota 4,55 €). La AEAT lo rechaza (error 1112).
  2. SR/7, R5 "S", 1 de abril a las 12:00: 45,00 € (base 40,91 €, cuota 4,09 €). Identifica S/201; importes sustituidos: base 45,45 €, cuota 4,55 €. Su papel muestra también el cambio, −5,00 €. La AEAT la acepta.
  3. SR/8, R5 "S", expedida el 1 de abril a las 14:00, fecha de operación 31 de marzo: 50,00 € (base 45,45 €, cuota 4,55 €). Identifica S/201; importes sustituidos: 0,00 €. Una rectificación posterior identifica SR/7.

  *¿Es esta la forma correcta de corregir la fecha de un tique que ya tiene una rectificativa? ¿Es aceptable que la corrección de fecha muestre los 50,00 € originales del tique, mientras que los 45,00 € que pagó el cliente constan en la rectificativa anterior? ¿Puede una rectificativa identificar un registro que la AEAT ha rechazado o todavía no ha recibido, aunque ambos vayan en el mismo envío?*
- **Puntos menores en los que se basa el plan (nuestra mejor interpretación).** (a) Una rectificativa que deja la factura a cero identifica la última versión, igual que una sustitución. (b) Una sustitución hecha otro día lleva la fecha de operación de la factura original, como en la primera forma de la AEAT, cuyo ejemplo indica «Fecha Operación:01/05/2024» con fecha de expedición 18/10/2024. _(2026-12-25, A2400: ahora también la lleva una rectificativa por diferencias hecha otro día, como indica la AEAT en sus preguntas frecuentes para cualquier rectificativa: «La fecha de realización de la operación correspondiente a la factura original que se está rectificando». Sus ejemplos de rectificación por diferencias no indican fecha de operación, ni tampoco fecha de expedición. El entorno de pruebas de la AEAT la aceptó (ejecuciones de prueba 51798965286 y 51833037698, 25 de diciembre). Incluye una devolución expedida el 25 de diciembre de una venta del 30 de noviembre en noviembre, no en diciembre, con 30-11-2026 como fecha de operación (ejecuciones 51833037698 y 51851507755). Cuando la rectificativa se expide una vez terminado el periodo de liquidación de la venta, las cifras que da Waitron para la declaración de IVA y el modelo 303 no cambian en ninguno de los dos periodos: la rectificativa consta en el informe de correcciones del periodo en que se expide, indicada como perteneciente al periodo de la venta. Una rectificativa que se vuelve a expedir porque la AEAT la rechazó por su fecha cuenta en la más temprana de sus dos fechas (pregunta 17).)_ (c) Un NIF mal escrito se corrige dejando la factura a cero y expidiendo otra, porque un NIF distinto se trata como otro cliente. _(2026-12-28, A2559: cuando la AEAT rechazó la factura y no tiene nada de ella, se expide en su lugar una sola R4 "S" al cliente correcto que indica 0,00 € como importes sustituidos; Q73 de las [preguntas para la asesoría](asesor-questions.md).)_ (d) Una factura completa nueva a otro cliente lleva la fecha de operación de la original. (e) Cuando un tique pasa a factura completa, el cliente recibe el abono en papel junto con la factura completa cuando se imprime, pero no se adjunta al correo electrónico. _(2026-12-11, A2011, parte 2: por correo electrónico, ahora también se envía el abono, en un correo aparte.)_ Los puntos (a), (b) y (d) aparecen en los ejemplos anteriores: SR/8 identifica SR/7 cuando se devuelve todo lo que queda, SR/8 del 5 de abril lleva el 20 de marzo, y la factura completa a Beta SL lleva el 20 de marzo. Para (c), el NIF de Acme SL se escribió con dos cifras cambiadas de orden, y se corrige el 5 de abril:
  1. F/12, F1, 20 de marzo, a Acme SL con el NIF mal escrito: 9,00 € (base 8,18 €, cuota 0,82 €).
  2. FR/3, R4 "I", 5 de abril, a Acme SL con el NIF mal escrito, tal como se remitió F/12: −9,00 € (base −8,18 €, cuota −0,82 €). Identifica F/12. _(2026-12-25, A2400: ahora con fecha de operación 20 de marzo.)_
  3. F/13, F1, expedida el 5 de abril, fecha de operación 20 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €).

  Para (e), en el ejemplo del 5 de abril: si se imprime, el cliente recibe F/12 y después el abono S/140 en la misma impresora; por correo electrónico, el correo lleva solo F/12, y el abono puede imprimirse después desde la lista de cuentas anteriores.
  _2026-12-11 (A2011, parte 2): por correo electrónico, ahora también se envía el abono, a la misma dirección._

  *¿Es correcto cada uno de estos puntos?*

- **Añadido el 5 de diciembre, ahora que los tiques se rectifican por sustitución (nuestra mejor interpretación).**
  - Una devolución que deja a cero un tique tras varias sustituciones es por diferencias e identifica la sustitución más reciente, no el tique original (punto (a) anterior). En una prueba interna de Waitron del 5 de diciembre, no enviada a la AEAT, un tique rectificado dos veces por sustitución y después devuelto hasta cero generó R/1 "S" que identifica el tique, R/2 "S" que identifica R/1 y R/3 "I" que identifica R/2.
  - Una sustitución hecha otro día lleva la fecha de operación del tique como «FechaOperacion» (punto (b) anterior). El entorno de pruebas de la AEAT la aceptó en una R5 por sustitución de un tique y en una R1 por sustitución de una factura completa (ejecución de prueba 46198869219, 28 de noviembre).
  - La misma ejecución aceptó una R5 por sustitución que identifica un tique que la AEAT había rechazado por su fecha (error 1112). La corrección de fecha anterior se basa en ello: SR/7 identifica S/201 después de que la AEAT lo rechazara.
  - Rectificar un tique después de que la AEAT lo rechazara y Waitron lo sustituyera (pregunta 8), cuando el tique ya se había rectificado antes de sustituirse: la nueva rectificación es por diferencias e identifica la sustitución. El entorno de pruebas de la AEAT aceptó esta secuencia (ejecución de prueba 47515572009, 5 de diciembre): un tique que rechazó por su fecha, una R5 por sustitución que lo identifica, la sustitución y una R5 por diferencias que identifica la sustitución.
  - Una rectificación que deja algo por pagar sigue siendo por diferencias cuando el tique ya tiene una rectificación por diferencias, cuando devolvería en una línea más de lo que costó, cuando los nuevos importes dejarían una base o una cuota por debajo de cero en algún tipo, cuando dejarían cuota sin base o ninguna cuota sobre una base cuya cuota redondea a un céntimo o más (el entorno de pruebas de la AEAT aceptó ambos en una R5 por sustitución, ejecución de prueba 48778153690, 11 de diciembre; los mantenemos por diferencias), o cuando los nuevos importes no pasarían una de las validaciones de registro de la AEAT: una cuota que se aparta 10,00 € o más de base × tipo (la AEAT rechaza más de 10,00 €), o un total de 100.000.000,00 € o más.

  *¿Es correcto cada uno de estos puntos?*

- **Añadido el 9 de diciembre, al pasar una factura completa a otro cliente (nuestra mejor interpretación).**
  - Una factura completa cerrada como pago aplazado puede pasarse a otro cliente. La factura antigua conserva su pago aplazado; la nueva pide la transferencia con su propio número como referencia, y una reimpresión de la antigua dice solo que el pago está aplazado, sin instrucciones de transferencia. El 19 de noviembre la mesa 5 toma cuatro menús del día, 48,40 € (base 44,00 €, cuota 4,40 €), facturados como F/30 a Harbour Foods SL, y la cuenta se cierra como pago aplazado. El 2 de diciembre Harbour dice que debió facturarse a Lighthouse Supplies SA. Waitron registra FR/8, R4 "I", −48,40 € (base −44,00 €, cuota −4,40 €), que rectifica F/30 e identifica a Harbour _(2026-12-25, A2400: ahora con fecha de operación 19 de noviembre)_, y F/41, F1, expedida el 2 de diciembre, fecha de operación 19 de noviembre, a Lighthouse: 48,40 € (base 44,00 €, cuota 4,40 €). No se mueve dinero; Lighthouse paga por transferencia con F/41 como referencia.
  - Una factura completa que descontó un pago a cuenta hecho como tique puede pasarse a otro cliente. La rectificativa anula todas las líneas, incluida la del pago a cuenta, y la nueva factura repite esa línea tal como se registró, identificando el pago a cuenta. El dinero del pago a cuenta sigue en su tique, y el de la cuenta en la factura antigua. El 19 de noviembre una mesa paga 30,00 € a cuenta y recibe el tique S/12. Su cuenta final, F/20 a Harbour Foods SL, detalla 120,00 € de platos, descuenta −30,00 € de S/12 y termina en 90,00 € (base 81,82 €, cuota 8,18 €), pagados con tarjeta. El 2 de diciembre se pasa a Lighthouse Supplies SA. Waitron registra FR/9, R4 "I", −90,00 € (base −81,82 €, cuota −8,18 €), que rectifica F/20 e identifica a Harbour, cuyas líneas son los platos por −120,00 € y la línea del pago a cuenta por +30,00 €, que identifica S/12 _(2026-12-25, A2400: FR/9, ahora con fecha de operación 19 de noviembre)_; y F/42, F1, expedida el 2 de diciembre, fecha de operación 19 de noviembre, a Lighthouse: 90,00 € (base 81,82 €, cuota 8,18 €), los platos por 120,00 € y la línea del pago a cuenta que identifica S/12 por −30,00 €. El pago con tarjeta de 90,00 € sigue en F/20 y los 30,00 € en S/12. Hoy Waitron rechaza pasar a otro cliente una factura completa que descontó un pago a cuenta facturado a un cliente (una factura completa, o un tique convertido después en una): la nueva factura al cliente B descontaría un pago a cuenta facturado al cliente A.
  - Hoy Waitron rechaza pasar a otro cliente la propia factura completa de un pago a cuenta cuando una cuenta ya lo tiene o lo ha descontado, o cuando se hizo a partir de un tique. El pago a cuenta de una reserva facturado desde el principio con factura completa, y aún sin descontar, puede pasarse una vez. Una vez descontado, la línea guardada e impresa de la factura final identifica la factura del pago a cuenta (su registro solo recoge totales por tipo de IVA), de modo que pasarla dejaría ese papel identificando una factura anulada. Pasarla antes de descontarse da lugar al caso rechazado anterior: una factura final a un cliente que descuenta un pago a cuenta facturado a otro.
  - *Añadido el 28 de diciembre (nuestra mejor interpretación).* La misma factura completa puede pasarse otra vez a otro cliente, o volver al primero. Cada cambio registra una R4 "I" que anula la factura anterior e identifica al cliente de esa factura, y una F1 nueva con los mismos importes y la misma fecha de operación. El pago sigue en la primera venta. Cuando la AEAT ha contestado a todos los documentos de la cuenta, ha rechazado al menos uno y los importes que le constan suman 0,00 € (por ejemplo, aceptó la primera factura y su R4 "I" y rechazó la F1 nueva), se registra en su lugar una sola R4 "S" a nombre del nuevo cliente que indica 0,00 € como importes sustituidos. *¿Es correcto?*

  *¿Es correcto cada uno de estos puntos? ¿Puede Waitron permitir que una nueva factura al cliente B descuente un pago a cuenta facturado al cliente A, y que la propia factura completa de un pago a cuenta pase a otro cliente, antes o después de que la factura final lo descuente?*

- **Añadido el 25 de diciembre, dos servidores que rectificaron cada uno el mismo tique (nuestra mejor interpretación).** El servidor del local se avería y el servidor de reserva toma el relevo con una copia de hace unos minutos. El 1 de diciembre el tique S/500 es de 25,00 € (base 22,73 €, cuota 2,27 €). Justo antes de averiarse, el primer servidor devuelve 5,00 € y registra R/1, R5 "S", que identifica S/500: 20,00 € (base 18,18 €, cuota 1,82 €). La copia del servidor de reserva no lo recoge. Después se devuelven 8,00 € a un cliente de la misma mesa y el servidor de reserva registra NR/1, R5 "S", que también identifica S/500: 17,00 € (base 15,45 €, cuota 1,55 €). Más tarde se vuelve a encender el primer servidor y entrega sus registros. Waitron envía entonces ambos a la AEAT tal como los registró cada servidor. Ninguno refleja los 12,00 € que quedan tras las dos devoluciones. En un caso más raro, los dos servidores registran una rectificativa por una misma devolución: un tique de 25,00 € devuelto una sola vez tiene dos rectificativas de −25,00 €. Waitron avisa entonces al encargado y no cambia nada. _(2026-12-27, A2469: ahora avisa en ambos casos)_

  *¿Queda algo más por presentar una vez registradas ambas rectificativas, y con qué importes? ¿Cómo se corrige el tique rectificado dos veces por una sola devolución?*

- **Añadido el 26 de diciembre, dos facturas por una comida.** El cliente paga 25,00 € una sola vez. El servidor de reserva toma el relevo con una copia en la que faltan los últimos registros del primer servidor. Cuando este los entrega, vemos lo que expidieron ambos. En cada uno de estos casos independientes, *¿qué documento debemos rectificar si hay otra devolución y qué debemos remitir a la AEAT?*

  - Cada servidor abona íntegramente el tique A/1 y expide una factura completa de 25,00 €, F/1 en el primero y NX/1 en el de reserva. *¿Debemos anular una factura y su abono? ¿Qué pareja? ¿Y si ambos servidores hubieran abonado la misma factura completa para cambiar el destinatario y las nuevas facturas identificaran a clientes distintos?*
  - Supongamos que el personal ya ha devuelto 5,00 € contra F/1 y 20,00 € contra NX/1. El cliente ha recuperado los 25,00 €, pero las rectificativas dejan 20,00 € en F/1 y 5,00 € en NX/1. *¿Queda algo por pagar y cómo reflejamos que se ha devuelto el importe íntegro de la comida?*
  - La AEAT rechazó A/1. Cada servidor expidió una factura de 25,00 € en su lugar. *Si a la AEAT le constan ahora 50,00 €, ¿declaramos 25,00 € y cómo anulamos la factura de más?*
  - La AEAT rechazó una rectificativa que reducía el importe del tique de 25,00 € a 20,00 €. Cada servidor volvió a expedir la rectificativa por 20,00 €. *¿Cómo reflejamos que el cliente recibió una sola devolución de 5,00 €?*

Nota: ____

**16. Una cuenta de barra que suma 0,00 €** (añadida el 1 de diciembre)

- **Lo que hace Waitron.** En la barra, una cuenta puede sumar 0,00 €, por ejemplo la comida de un empleado invitada por completo. Waitron expide entonces una factura simplificada (tique) de 0,00 € y la remite a la AEAT como cualquier otra; no se cobra nada. Al personal no se le ofrece factura completa para esa cuenta, y si la eligió antes de que la cuenta bajara a 0,00 € (quitando artículos o invitándolos), la cuenta se expide como tique de 0,00 €. Hay un caso que todavía es distinto: un pedido de barra enviado a cocina para pagarlo después, con la factura completa ya elegida, y después invitado por completo, se expide como factura completa de 0,00 € a ese cliente, salvo que el personal elija **Ticket en su lugar** en la pantalla de cobro. *¿Es un tique de 0,00 € el documento correcto para una cuenta invitada por completo? ¿Es aceptable la factura completa de 0,00 € del último caso, o debería ser también un tique? Si el cliente pide factura completa de una cuenta de 0,00 €, ¿debe Waitron expedirla?*
  *(25 de diciembre: **Ticket en su lugar** está ahora en el propio pedido, encima de los botones que lo cierran, y no en la pantalla de cobro.)*

Nota: ____

**17. Sustituir una factura completa rechazada, y el abono expedido con ella** (añadida el 1 de diciembre)

- **Una factura completa que la AEAT rechazó por tener fecha futura.** Cuando el reloj del servidor va adelantado, la AEAT rechaza la factura con fecha posterior a la actual (error 1112) y no guarda ningún registro de ella. Para un tique, Waitron ya expide una rectificativa por sustitución (R5 "S"), como describe la fecha errónea de la pregunta 8. Ahora Waitron hace lo mismo con una factura completa: un administrador indica el día en que se hizo de verdad la venta, y Waitron expide una R4 por sustitución, con fecha del día en que se hace, al mismo cliente y por los mismos importes. Identifica la factura rechazada e indica 0,00 € como importes sustituidos. Su fecha de operación es el día en que se hizo de verdad la venta, cuando es distinto de su propia fecha. Va en la serie de las rectificativas de facturas completas, aparte de la de los tiques. Por ejemplo, el reloj del servidor va un día adelantado, así que una comida del 31 de marzo se factura a Acme SL con fecha de 1 de abril; la AEAT la rechaza, y la factura se corrige el 2 de abril:
  1. F/12, F1, con fecha de 1 de abril, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €). La AEAT la rechaza (error 1112).
  2. FR/3, R4 "S", expedida el 2 de abril, fecha de operación 31 de marzo, a Acme SL (NIF B12345674): 9,00 € (base 8,18 €, cuota 0,82 €). Identifica F/12; importes sustituidos: 0,00 €.
- **El abono expedido al convertir un tique en factura completa.** Cuando un tique se convierte en factura completa (pregunta 15), Waitron expide a la vez un abono que anula el tique y una factura completa al cliente. Si la AEAT rechaza los dos por tener fecha futura, Waitron corrige la factura completa como arriba, y después el abono: cuando la AEAT ya tiene el tique y la factura completa (o la sustitución de cualquiera de los dos), un administrador puede sustituir el abono por una R5 por sustitución en negativo con los importes del abono, que lo identifique e indique 0,00 € como importes sustituidos. Como en la factura completa, su fecha de operación es el día que indica el administrador, cuando es distinto de su propia fecha.

  El entorno de pruebas de la AEAT aceptó las dos sustituciones: una factura completa y un abono, rechazados ambos por tener fecha futura, y después una R4 "S" que sustituye a la factura completa y una R5 "S" que sustituye al abono, en ese orden.

  *¿Son la R4 por sustitución para la factura completa y la R5 por sustitución para el abono los documentos correctos en este caso?*
- **Una rectificativa que la AEAT rechazó por tener fecha futura** (añadida el 24 de diciembre). El reloj del servidor también puede ir adelantado cuando se devuelve dinero. La AEAT rechaza entonces la rectificativa (error 1112) y no guarda ningún registro de ella. Ahora Waitron la expide de nuevo, por sí solo cuando el reloj del servidor es correcto o cuando lo pide un administrador: una nueva rectificativa con fecha del día en que se hace, que identifica la rectificativa rechazada, no el tique. Recoge el tique tal como queda ahora y, como importes sustituidos, el tique sin el cambio rechazado _(2026-12-28, A2559: 0,00 € cuando la AEAT también rechazó el tique y no tiene nada de él)_. Por ejemplo, una comida y una devolución del 30 de marzo, con el reloj un día adelantado al hacer la devolución, que se corrige el 1 de abril:
  1. A/40, F2, con fecha de 30 de marzo: 25,95 € (base 23,59 €, cuota 2,36 €). Aceptada.
  2. R/25, R5 "S", con fecha de 31 de marzo, fecha de operación 30 de marzo: 15,95 € (base 14,50 €, cuota 1,45 €). Identifica A/40; importes sustituidos: 25,95 €. La AEAT la rechaza (error 1112).
  3. R/26, R5 "S", con fecha de 1 de abril, fecha de operación 30 de marzo: 15,95 € (base 14,50 €, cuota 1,45 €). Identifica R/25; importes sustituidos: 25,95 €. Su papel dice que sustituye íntegramente a R/25 e indica −10,00 € como importe de la rectificación.

  A veces Waitron no puede volver a recoger el tique: se devolvió todo, el tique también fue rechazado y se sustituyó antes, se ha convertido después en factura completa, algún importe sustituido quedaría por debajo de cero, o una rectificativa anterior del tique ya fue por diferencias. La nueva rectificativa es entonces por diferencias y recoge solo el cambio, por ejemplo −25,95 €, e identifica R/25. Con una factura completa Waitron hace lo mismo, en la serie de las rectificativas de facturas completas.

  El entorno de pruebas de la AEAT aceptó la rectificativa que recoge el tique completo, la que va por diferencias cuando se devolvió todo y una corrección posterior, tanto para un tique como para una factura completa.

  *¿Puede R/26 repetir R/25 con la nueva fecha y decir que la sustituye íntegramente? ¿Y a qué trimestre corresponden los 10,00 €: Waitron los cuenta en la más temprana de las dos fechas, aquí el 31 de marzo, en el primer trimestre, mientras que la única rectificativa que tiene la AEAT lleva fecha del segundo?*

Nota: ____

**18. Una cuenta íntegramente gratuita: qué se expide y qué IVA** (añadida el 5 de diciembre, a partir de su respuesta 1.10 y del primer punto de la pregunta 6)

Nuestra nota aparte, «A whole bill given free: what to issue and what VAT is due», recoge cada caso con un ejemplo, las normas y consultas con sus propias palabras, la pregunta completa y nuestra propuesta para cada punto.

- **Una comida en el local, gratuita por un motivo empresarial** (una queja, un cliente habitual, un periodista gastronómico). ¿Queda fuera del IVA según el art. 12.3.º LIVA y las consultas V1496-08, V2330-18 y V1443-21, siendo la V2347-24 la excepción? ¿Puede el local tratar estos casos por defecto como «sin IVA», si consta el motivo y quién lo autorizó? *Propuesta: sí.*
- **El registro de una cuenta gratuita no sujeta.** ¿Mantener el tique (F2) de 0,00 € con líneas N1 en lugar de S1? ¿O no hace falta factura? *Propuesta: mantener la F2, con líneas N1.*
- **Bienes regalados para llevar** (una botella de vino, una tarta). ¿Autoconsumo de bienes (art. 9.1.º b) LIVA), sujeto con independencia del motivo, con base del art. 79.Tres, como dice la V5091-26 para productos regalados a influencers? ¿Una bebida servida en mesa forma parte del servicio de restauración? *Propuesta: sí a ambas.*
- **Comida del personal, gratuita durante el turno.** ¿Fuera del IVA por analogía con la V1154-09 (comedor de empresa gratuito), manteniendo el derecho a deducir? *Propuesta: sí.*
- **Comida del personal cuando el trabajador puede cobrarla en metálico** (convenio de hostelería de Cataluña, art. 38). ¿Operación onerosa pagada con salario según el criterio (c) de la resolución del TEAC de 22/02/2022 que recoge la V0783-26, al 10 %? ¿Con qué valor? ¿Cambia donde el convenio no da esa opción? *Propuesta: sujeta al 10 % sobre el coste de cada comida; no sujeta donde no hay opción.*
- **El documento de un autoconsumo sujeto** (invitados personales del titular). ¿Factura completa (F1) del local a sí mismo (ClaveRegimen 01, S1, base = coste, IVA al 10 %), o puede ser factura simplificada (F2)? *Propuesta: F1 del local a sí mismo.*
- **Una comida a cambio de un trabajo** (una reparación de un fontanero, publicaciones de un influencer). ¿Operación onerosa en especie, facturada a la otra parte, con base en el importe acordado (que según el art. 79.Uno coincide, salvo prueba en contrario, con el coste), o en el precio de carta? *Propuesta: operación en especie, F1 a la otra parte, base = importe acordado, por defecto el coste.*
- **Estimar el coste** (pendiente de la pregunta 6). ¿Un margen bruto por departamento que incluya los gastos de personal (art. 79.Tres 2.ª)? ¿O solo el coste de ingredientes? *Propuesta: un margen por departamento, con gastos de personal.*
- **IVA soportado en una cuenta gratuita no sujeta.** Según entendimos su respuesta 1.10, la opción «sin IVA» supondría además perder el derecho a deducir. ¿Lo mantienen el art. 96.Uno.5.º b) y la V1154-09 para los ingredientes y bebidas de una comida gratuita? *Propuesta: se mantiene.*
- **Comida del personal a precio reducido** (p. ej. 50 %). ¿La base es lo pagado o el valor normal de mercado por existir vinculación (art. 79.Cinco b) LIVA)? *Propuesta: el precio de carta, salvo que conozca una excepción para las comidas del personal.*
- **Un plato gratuito ya empezado y después anulado manteniendo su cargo** (añadido el 16 de diciembre). Una hamburguesa para llevar gratuita (precio de carta 16,50 €, 10 %) se empieza a preparar y después se anula manteniendo su cargo de 0,00 €; el cliente paga 22,00 € por el vino (21 %). Waitron registra 9,43 € al 10 % y 12,57 € al 21 %, IVA incluido. ¿Se sigue considerando entregada con la venta, o debe salir de la factura, con los 22,00 € al 21 %? *Propuesta: ninguna; no hemos encontrado ninguna norma para este caso.*

Nota: ____

## Old question numbers

Plans and queues written before 18 November cite the earlier numbers. Record each answer under both.

| Earlier | Now | Earlier | Now | Earlier | Now |
| --- | --- | --- | --- | --- | --- |
| 1 (a), (b) | 4 | 10 | 10 | 19 | 6 |
| 1 (c) | 5 | 11 | 10 | 20 | 10 |
| 2 | 8 | 12 | 10 | 21 | 5 |
| 3 | 1 | 13 | 7 | 22 | 11 |
| 4 | 8 | 14 | 7 | 23 (L1, L5) | 7 |
| 5 | 9 | 15 | 1 | 23 (the rest) | 11 |
| 6 | 9 | 16 | 3 | 24 | 2 |
| 7 | 8 | 17 | 6 | 25 | 2 |
| 8 | 8 | 18 | 6 | 26 | 4 |
| 9 | 8 | | | | |

## Not asked

| Item | Why it is not asked | Receipt |
| --- | --- | --- |
| Earlier 7 (c): does the accountant's export list a corrected invoice by sale date or issue date? | Covered by question 8's corrections report, which places it under the sale's quarter | owner's walk-through, 18 November |
| Earlier 15 (b), second half: may the final ticket deduct an advance's base and VAT? | Answered: answer 1.8 describes it for a deposit | [2026-11-15-adviser-answers.md](2026-11-15-adviser-answers.md) |
| Earlier 26's quotation of V0858-11 | Not needed for the question; it came from a third-party copy, not the DGT's database | owner's walk-through, 18 November |
| T2, keeping a date that nothing shows to be wrong | Owner, 16 November: the explanation of how the clock is confirmed is not needed; question 8 asks about errors in the time alone | the owner's review of this sheet, 16 November |
| May a ticket wait until the bill is paid? | Answered: the adviser's answer 1.3 says issuing "cannot be made conditional on the bill being paid in full" | [2026-11-15-adviser-answers.md](2026-11-15-adviser-answers.md), Part B1 |
| Is the email step informed consent? | Answered: the adviser's answer 1.11 accepts tacit consent once the customer is told how the ticket will arrive and that paper is available, which the till's sentence does | [2026-11-15-adviser-answers.md](2026-11-15-adviser-answers.md), Part B2 |
| Is a ticket left with the bill, or a sent email, delivered? | Owner, 16 November: yes to both; question 3 states it | the owner's review of this sheet, 16 November |
| The adviser's answer 1.15: who is the third party for copies held outside Spain | Owner, 16 November: Waitron Cloud will keep its copies in EU data centres, so the question does not arise for it | the owner's review of this sheet, 16 November |
| The labour and privacy questions in full | Not for the tax adviser; question 11 lists them and asks whom to ask. P4 must be updated for A1404 (#2627), which encrypts the bucket copy, before the full list is sent | [2026-11-06-adviser-questions.md](2026-11-06-adviser-questions.md) |
| T13, the long-term archive | Owner, 15 November: "Agree, no archive now" (A1531) | `~/waitron-campaign-l/questions.md:1783-1785`; [backlog.md](../backlog.md) |
| T16, a change of producer | Owner, 11 November, "Later": A993 is built only once a change is scheduled (on 21 November the owner said "build it"; built by 24 November for a single box, which makes the change by its upgrade: [release.md](../operations/release.md#when-the-producer-or-the-system-code-changes)). Its venue-move half is in question 9 | commit `e59fac8c94` |
| S14's second half: may R5 and R1 to R4 share one series? | Owner, 15 November: they will not share; the adviser agreed the same day (answer 1.14). Question 8 asks the narrower point | `~/waitron-campaign-shared/desk/done/20261115-1018-L-r5-series-date-rulings.md` |
| S4's last part: may the issue date stand as the date VAT falls due? | Owner, 12 and 15 November; the adviser agreed on 15 November (answer 1.4). Question 1 asks when the meal ends, and question 8 where a late correction counts | [backlog/fiscal.md](../backlog/fiscal.md) |
| The 6 November background on AEAT's time | Owner, 10 to 13 November: Waitron relies on internet time. The 28 December update below retires the warning from AEAT replies. | [CLAUDE.md](../../CLAUDE.md) |
| AEAT clock warning, 28 December 2026 | The owner retired the warning about the time in filing replies. | [A2586, part 3](../superpowers/plans/2026-12-28-i-a2586-box-status.md#pr-3--retire-only-the-tax-agency-clock-warning) |
| Q17(d) in [asesor-questions.md](asesor-questions.md): the exact customer block on an F3 | Owner, 28 November: Waitron issues no F3; a past ticket is credited with a negative F2 and an F1 issued, which question 15 asks about | [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6 and D9 |
| Q5(d)(i): does an F3 go in the full invoices' series or a series of its own? | Answered by answer 1.14 (first half), and no longer arises: Waitron issues no F3 | [2026-11-15-adviser-answers.md](2026-11-15-adviser-answers.md); [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6 and D9 |
| S14's first half: may full invoices (F1) and their exchanges for tickets (F3) share one series? | Answered by answer 1.14, and no longer arises: Waitron issues no F3 | [2026-11-15-adviser-answers.md](2026-11-15-adviser-answers.md); [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6 and D9 |
| Q31: correct a ticket by differences or by substitution? | Decided: the research of 9 October found the method is the business's choice, and the owner chose substitution while something is left and differences to zero; question 15 asks the adviser to confirm | [verifactu-findings.md](verifactu-findings.md) §17; [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D1 to D3 |
| Lane A's planned F3 questions D4 to D8 (a part-refunded ticket, the sale's date on an F3, a refund after an F3, advance tickets, F3 and F1 sharing a series), meant to become question 15 and never added | Replaced by question 15: the owner dropped the F3 route on 28 November | `~/waitron-campaign/till-fiscal-f3-plan.md`; [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), §4 and D6 |

## Added after the meeting

Question 12, in both parts, was added in this copy on 19 November from the owner's decisions on the
advances plan ([2026-11-19-adviser-advances.md](../superpowers/plans/2026-11-19-adviser-advances.md),
Q1, Q2, Q4, Q6–Q10 and Q12; revised after the owner's answers of 21:00 the same day, and again
after the plan's third fresh read the same evening: the table's ticket no longer prints the
advance's base and VAT, and the plan's Q3, on rounding between the advance and the rest, was
added as its own point). Copy it into the shared Google Doc before sending.

AEAT's test service accepted the records question 12 describes (the advances plan's Task 1.0):
verifactu live run [44707265624](https://github.com/waitron-io/verifactu/actions/runs/44707265624),
mode `advance-rest`, verifactu `main` at `e5d065b40f`. All eight records, among them the negative
10% line beside a positive 21% line (Q2) and the rest whose VAT is not its base times the rate
(Q3), returned `EstadoEnvio` and `EstadoRegistro` `Correcto`. Their descriptions were test text;
the advance's own words, «Pago a cuenta — consumo en mesa 7», were not sent.

Question 6's last point, goodwill money back on a bill with two VAT rates, was added in both parts on
21 November (owner, 21 November, agreeing to put it to the adviser with the part-payment refund
question: "yes and yes").
Copy it into the shared Google Doc before sending.

Question 13, giving back a part payment by Refund a payment once the table's ticket has taken it
off, was added in both parts on 21 November (owner, 21 November 16:36: "let's use refund a payment,
but add this approach to the adviser's list for confirmation"; the refusal while the table's ticket
still holds money its corrective could give back is the watcher's decision of 16:54, not the
owner's; plan
[2026-11-21-advance-manual-route.md](../superpowers/plans/2026-11-21-advance-manual-route.md)).
Copy it into the shared Google Doc before sending.

Question 9's item d): version 0.1.0's declaration uses Q53's draft, without its cloud-server phrase
and without saying the library has its own declaration (it has none), so the adviser's answer is
applied to the next version's template (owner, 22 November 13:05: "Just put in whatever we have for
now, we can update it later"). It keeps the spare-server sentence, because this version can add a
spare box and switch to it (A947); question 9's "A later version will add a standby server" and its
Spanish «Una versión posterior añadirá un servidor de reserva» do not describe this version.

Question 14, in both parts, was added on 23 November from the owner's word of 21 November that
work built ahead of the adviser's confirmation goes on this list as "have we done this right"
(lane L `questions.md`, "WATCHER 2026-11-21 18:17"; plan
[2026-11-19-adviser-goodwill-corrective.md](../superpowers/plans/2026-11-19-adviser-goodwill-corrective.md)).
Its point on a free item's share is built; that a discount on the same ticket is shared by menu
price too is the watcher's call (O3), not the owner's. Its second point, on goodwill money back, was added the same day: its
menu-price proportions are the owner's (O1, "its the proportions which matter", "WATCHER
2026-11-23 14:15") and a tip given back on its own is the owner's "Yes" (O2, 14:17); capping an item
at what is left of it, which refusals leave a refund with no corrective open (O7) and how a refund
naming no items counts against cancelled items (O8) are the watcher's calls (14:15 and 14:55), not the
owner's. Copy both points into the shared Google Doc before sending.

Question 4's last point, a takeaway set menu whose items carry different rates, was added in both
parts on 24 November from the owner's words of that day (lane L `questions.md`, "WATCHER 2026-11-24
10:30"): "We need the decision from the adviser: do we use the takeaway rate for each item in
proportion to the a la carte prices, or do we use the vat rate of the item that forms the biggest
part of the bundle (easy when eg a burger forms more than 50% of the price, trickier when 3 items
each form 33% of the price). Record this example as part of the open question to the adviser." and
"for now i suggest we refuse the sale". Later the same day the owner chose the first option, and
the point was changed to say so and ask the adviser to confirm it (lane L `questions.md`, "WATCHER
2026-11-24 11:21"): "in that case, let's remove the refusal. we still have to choose between
dividing the vat between each product based upon their takeaway vat prices, and choosing the vat
rate of the majority item . the first is safe, let's go with that instead". The €14.00 soup, hake and lemonade example is lane L's, from
the VAT rates piece B plan (`docs/superpowers/plans/2026-11-24-vat-rates-b.md`, not yet on
`main`). Copy it into the shared Google Doc before sending.

Question 4's point on what a split takeaway set menu prints and files was added in both parts on
24 November from the VAT rates piece B plan (`docs/superpowers/plans/2026-11-24-vat-rates-b.md`,
decisions S1, S9 and S10), as built in its first pull request. Naming the covered items with their
VAT letter and no amount is the owner's: item 2, the receipt layout, of the watcher's note "WATCHER
2026-11-24 12:36" in lane L `questions.md`, to which the owner answered "yes to 1 and 2". The free
item's share was cleared by the watcher pending the adviser ("WATCHER 2026-11-24 12:28"), and a
covered item cancelled after payment keeping its part filed is lane L's, cleared by the watcher with
the plan at 12:28; neither is the owner's. Copy it into the shared Google Doc before sending.

Question 6's point on money given back on a full invoice was added in both parts on 25 November, from
the full-invoice corrective design
([2026-11-25-correct-full-invoice-design.md](../superpowers/specs/2026-11-25-correct-full-invoice-design.md),
section 3; the watcher, lane L `questions.md`, "WATCHER 2026-11-25 09:41"). Filing R1 for a dish that
never came is lane L's best guess, not the owner's words. Copy it into the shared Google Doc before
sending. The 27 November note naming PR 2b under question 14's goodwill point, and the dates in
question 6's full-invoice point, were added in both parts with PR 2b of the full-invoice corrective
plan; copy them too. The 27 November A1614 note beside it was added in both parts by #4471 (A1614);
copy it too. The 27 November A1619 note beside it was added in both parts by A1619 PR 1; copy it too.

Question 2's point on guests who split the bill after it was printed was marked answered in both parts
on 25 November, on the owner's words of that day (lane L `questions.md`, "WATCHER 2026-11-25 11:55";
the tax office's line is quoted in
[research/2026-10-09-vat-and-corrections.md](research/2026-10-09-vat-and-corrections.md)). Nothing
changes in what Waitron does. Copy it into the shared Google Doc before sending.

Question 15, in both parts, was added on 28 November from the owner's decisions of that day in
session waitron-84 ([corrections by substitution](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), decisions D1 to D10, each with the owner's
words; its §5 lists what to ask). These are our best guesses, not the owner's words: R4 for splitting
and R1 for cancelling a printed full invoice (D4), the three ways of changing a full invoice's customer (D5),
the credit's place in the ticket series (D6) and both documents carrying the ticket's date of
operation (D10). The owner's words on the dates were "ok build the dates the way you think and ask
for confirmation". Its last point is Q64 of [asesor-questions.md](asesor-questions.md), reworded for
these decisions; its point on a version the tax agency refused rests on the owner's rule of
27 November (A1619). Its quotations of the tax agency were matched by script on 28 November against
copies of the pages the design's §6 lists, fetched that day; the art. 15.5 quotation comes from
[research/2026-10-09-vat-and-corrections.md](research/2026-10-09-vat-and-corrections.md) and was not
matched again. The 28 November notes under questions 6, 12 and 14 were added in both parts the same
day. Copy them all into the shared Google Doc before sending.

Question 15's point on a full invoice for a past ticket gained, in both parts on 30 November, the
question whether a ticket may be made a full invoice whatever the tax agency has said about it
(owner, 30 November 08:36, landing #4704: "Land it and ask the adviser for confirmation"; lane A
`questions.md`, "WATCHER 2026-11-30 08:36"). That no such ticket is refused rests on the owner's
words of 29 November: "We can always file a correction even if the original has been refused".
Copy it into the shared Google Doc before sending.

The paper's wording in question 15's point on a full invoice for a past ticket was corrected in
both parts on 30 November to the shape Waitron prints (#4781): the heading «Sustituye a la factura
simplificada» or «Abono de la factura simplificada», followed by the ticket's number with its date
and time (below the heading on receipt paper), as the existing «Sustituye íntegramente a la
factura» line does, instead of one sentence (owner, 30 November 17:31, choosing "Heading, then
number"; lane A `questions.md`, "WATCHER 2026-11-30 17:31"). Copy it into the shared Google Doc
before sending.

Question 16, in both parts, was added on 1 December from the owner's words of that day on landing
#4819 (A1697; lane A `questions.md`, "WATCHER 2026-12-01 09:29"): "Ask the advisor to confirm what
we do in this situation". What it describes is read from the code as #4819 leaves it: the till
offers no full invoice on a counter bill of €0.00 and turns a chosen one into a ticket; the box
refuses a full invoice on a counter payment that carries its basket (the A555 decision,
`docs/backlog/fiscal.md`); a bill owing nothing is settled with one €0.00 record filed and no money
taken (`apps/server/src/pay-owing-nothing.test.ts`). The different case, a placed counter order
with a full invoice saved before it was given free in full, is the one #4819 left open under A231,
shown there by two throwaway server tests (settled, F1), not by a committed test; on that
bill Pay keeps the saved full invoice's line with **Receipt instead** (`payInvoiceChoiceFor`,
`apps/till/src/state/pay-invoice-choice.ts`). Copy it into the
shared Google Doc before sending.
(25 December: since A2369 that line is above the order's closing buttons instead of in Pay:
`apps/till/src/screens/counter-paid-bill.ts`.)

Question 17, in both parts, was added on 1 December from the owner's words of that day (lane L
`questions.md`, "WATCHER 2026-12-01 10:11": "Switch on + ask adviser (Recommended)"), which switched
on the R4 by substitution for a full invoice the tax agency refused as dated in the future (A1407).
What it says Waitron does is read from the code as A1407's switch and PR 6b leave it: the R4 "S",
its customer, figures, rectified amounts 0.00, date of operation and series are pinned in
`packages/fiscal-verifactu/src/record-remedy-replacement.test.ts`; an administrator may replace a
credit refused as dated in the future with a negative R5 "S" once AEAT holds its ticket and its full invoice, or the
replacement of either (`put-right.ts`, `receipt-and-invoice-held.ts`; PR 6b of
[2026-11-28-full-invoice-for-a-receipt.md](../superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md)),
pinned by the "a receipt's credit refused 1112" cases in the same test file. Switching the R4 on
rests on the owner's words; the R4 "S" and the R5 "S" as the right documents are our best guess. AEAT's test service accepted both, in
that order, in verifactu run
[46607297856](https://github.com/waitron-io/verifactu/actions/runs/46607297856) (A1715). Copy it
into the shared Google Doc before sending.

Question 15's point on a full invoice for a past ticket was changed in both parts on 2 December
(TILL-REDESIGN-FISCAL PR 8): a ticket that took an advance off now follows the same route instead
of being refused, and a new sub-point (S/90, S/95, S/96, F/14) shows it. That it is built rests on
the owner's decision D8 of 28 November ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md):
"ok, but make sure it is part of the plan"); how the two documents are built (P8-1 to P8-8 of
[the plan](../superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md)) is lane A's, cleared by
the watcher (lane A `questions.md`, "WATCHER 2026-12-02 16:01"), not the owner's. The printed
figures of S/96 and F/14 are those `apps/server/src/advance-full-invoice.test.ts` prints; the
−6.64 base of the seven dishes is the base `apps/server/src/receipt-advances.test.ts` reads on the
bill's stored deduction line (until 9 December the example was −27.28, for a €30.05 meal);
`packages/core/src/record-reissue.test.ts` checks that F/14 repeats such a base; no test prints it
(a throwaway run of the example on 10 December printed −6.64 on F/14's receipt-paper and A4 copies).
Copy it into the shared Google Doc before sending.

Question 18, in both parts, was added on 5 December from the watcher's request of 4 December
(lane L `questions.md`, "WATCHER 2026-12-04 23:49") to put A1855's adviser points on this list.
Its eleven points (the last added in both parts on 16 December) are the eleven questions of
[2026-12-04-a1855-free-bill-vat-adviser.md](2026-12-04-a1855-free-bill-vat-adviser.md), shortened;
that note holds the scenarios, the sources in their own words and the full questions in English and
Spanish, and goes to the adviser with this question. The proposed answers (the last point has none) are lane L's research, not
the owner's words; the [A1855 design](../superpowers/specs/2026-12-04-a1855-free-bill-vat-design.md)
waits for the answers. The note's quotations were re-checked word for word on 5 December (its
provenance section says how). Copy it into the shared Google Doc before sending.

Question 15's point "Added on 5 December" was added in both parts on 5 December, when A1642 PR 3
began correcting tickets by substitution. Its test-service answers are from verifactu live run
[46198869219](https://github.com/waitron-io/verifactu/actions/runs/46198869219) (cases C, G and H of
[the plan](../superpowers/plans/2026-11-28-substitution-1-correctives.md)); the run for its line on a replaced ticket
is verifactu live run [47515572009](https://github.com/waitron-io/verifactu/actions/runs/47515572009) (case J, verifactu #168).
Copy it into the shared Google Doc before sending.

Question 9's points on the library's version and declaration, question 12's rounding point and question 15's points on a correction by differences and on a full
invoice for a ticket that took an advance off were changed in both parts on 9 and 10 December, when A1970
stopped moving a cent from base to VAT. AEAT's test service accepted a base
of 0.05 with a VAT of 0.00 at 10% in verifactu run
[48279123349](https://github.com/waitron-io/verifactu/actions/runs/48279123349) (case D). Question 15's
point on a correction by differences was changed again in both parts on 11 December, when the owner chose
to keep filing by differences a give-back that leaves VAT on no base or no VAT on a base whose VAT rounds
to a cent; AEAT's test service accepted R5s by substitution leaving 0.05 + 0.00 and 0.00 + 0.01 at 10% in
verifactu run [48778153690](https://github.com/waitron-io/verifactu/actions/runs/48778153690) (cases A
and B). Copy it into the shared Google Doc before sending.

Question 17's last point, a correction the tax agency refused as dated in the future, was added in
both parts on 24 December, when Waitron began to issue one again, by itself or when an administrator
asks. The example's
figures are those of the plan's pictures; its dates are made up so that the quarter question arises.
AEAT's test service accepted both kinds, for a ticket and a full invoice, in verifactu run
[51319488018](https://github.com/waitron-io/verifactu/actions/runs/51319488018); that run does not
show how AEAT adds the records up. Copy it into the shared Google Doc before sending.

Question 15's point (b) and its examples FR/3 (5 April, twice), FR/8 and FR/9 were changed in both
parts on 25 December, when Waitron began to put the day of the sale on a correction by differences
made on a later day (A2400,
[plan](../superpowers/plans/2026-12-25-a2400-sale-date-on-corrections.md)). AEAT's test service
accepted it in verifactu runs
[51798965286](https://github.com/waitron-io/verifactu/actions/runs/51798965286) and
[51833037698](https://github.com/waitron-io/verifactu/actions/runs/51833037698). The second found a
refund dated 25 December, of a ticket of 30 November, under month 11 and not under 12. Run
[51851507755](https://github.com/waitron-io/verifactu/actions/runs/51851507755), which only looked
records up, showed that the reply states 30-11-2026. What it says about the VAT return was run
through Waitron's own reports on 25 December, by month and by quarter. Copy it into the shared
Google Doc before sending.

Question 15's last point, two boxes that each corrected the same ticket, was added in both parts on
25 December, when Waitron began to accept an earlier box's correction after a spare box took over
([plan](../superpowers/plans/2026-12-25-a2409-accept-old-box.md)). Its figures are worked by hand at
10%; the tax agency's test service has not been asked. Copy it into the shared Google Doc before
sending.

On 26 December we added the two-invoice examples to question 15 in both languages, after the
25 December point. The figures come from the [A2420 examples](../superpowers/plans/2026-12-26-i-a2420-return-invoices.md).
The questions leave the choice of invoice and any further filing open. Copy them into the shared
Google Doc before sending.

On 28 December we added one line to question 15's 9 December point in both languages: a full invoice can go
to another customer more than once, or back to the first (A2572,
[plan](../superpowers/plans/2026-11-28-substitution-2-full-invoice-changes.md)). The line above it now says
that a booking's payment on account issued as a full invoice from the start can be moved once, until it is
taken off. Copy both into the shared Google Doc before sending.

On 31 December we added a ticket already corrected to question 15's point on a full invoice for a past
ticket, in both languages (A2603): Waitron now offers the full invoice on the corrected ticket too. Its
figures come from Waitron's own test of that bill (`apps/server/src/full-invoice-reissue-api.test.ts`); the
tax agency's test service has not been asked. Copy it into the shared Google Doc before sending.

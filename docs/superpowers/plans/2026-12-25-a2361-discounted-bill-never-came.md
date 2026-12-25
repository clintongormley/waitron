# A2361 · A dish that never came gives back what cancelling it before paying would have saved

Fiscal: the owner lands it. Cleared by the watcher (25 December, 06:58 and 07:18). It builds on #7151 (A2350) and #7142
(A2353), both on `main` since 25 December (`15506190fd`, `01ba656889`). Amounts in euros, run on a trial join of the two
(`07fdddb7f0`) unless a line says otherwise. `finish-party-pricing.ts` is the same there as on `main`.
Patch with product code and tests: `~/waitron-campaign-l/receipts/a2361/prototype-joined.patch`; results beside it.

## Reuse search

Searched `apps/server/src`, `apps/till/src`, `packages/adjustments/src` and `DESIGN.md` with grep.

| Found | Used? |
|---|---|
| `previewFinish`: the box takes the dishes off, reads the amount and undoes it | Extended: prices the chosen dishes together first |
| `needsFinishPreview`: the mark that makes the till ask the box, and Finish put discounts back | Extended to any bill with a discount on a dish that still costs something |
| `readFinishMoney` (#7142): what the bill is overpaid, and whether it waits for the refund | Extended: also makes the booking check, which Finish made just before it |
| `reopenedBillMoney`: a reopened bill's money | As it is, for the amount after each dish |
| `holdReceiptDiscountsAgain`: puts the discounts back, as Reopen does | As it is |
| `cancelRefundShare`: a dish's share of the price paid | Stays for bills with no discount, where it is right |

**Current design:** `DESIGN.md`, "Taking dishes off a bill", frames `c7`, `c7b`, `c11` (owner, 8 Dec) and its Finish table
amounts (owner, 23 Dec, 11:36 and 14:03). **Pieces used:** the same window and cards. No till code changes.

## Today against after

"After" is the same dish cancelled before paying, and what Reopen then Cancel gives.

| Bill, and what never came | Paid | Today | After |
|---|---|---|---|
| Soup, Water, 3.33 off; Water | 4.67 | 1.17 | **2.00** |
| Burger, Paella, Water, 10.00 off; Burger | 24.00 | 8.47 | **12.00** |
| The same, 15.00 of it paid with its own receipt | 24.00 | 8.47 | **12.00**; the table stays open until it is refunded |
| Burger, Paella, 20.00 off; Paella | 12.00 | 7.50 | **12.00**, everything |
| Takeaway, two VAT rates, 10.00 off; Wine | 34.00 | 23.18 | **30.00**, VAT filed as Reopen files it |
| Two Soups, one with Bread, Water, 12.34% off; Water | 13.59 | 1.75 | **1.76** |
| Two discounted set menus; two Soups and a Sea bass | 22.00 | 5.50 or 10.00 | **6.25** (sent dishes: once the Sea bass is chosen first) |
| One menu at 75% off (dishes of 6.00 and 10.00), both never sent | 5.50 | 0.00 | **3.50** |
| The same menu, both sent to the kitchen | 5.50 | 0.00 | 0.00: see "Does not cover" |

## How it works

- **`finish-party-service.ts` (+17 −3):** `needsFinishPreview` also says yes when a line still charged above 0.00 keeps
  its price from before a discount. The amounts shown and Finish then both put the discounts back.
- **`finish-party-pricing.ts` (+44 −26):** the chosen dishes come off together, in the order chosen, and the cards add up
  to that total. If together they would leave money owing, they come off one by one, and a dish that would lower
  the total is left out. This replaces A2350's second try and its order check.
- **One by one, a dish left out is tried again** once others are off, until a round takes nothing more off. The dishes that fit
  are then priced together in the order chosen, because Finish takes them off in that order. If that order would
  leave money owing, only the dishes that fitted in the first round come off. That happened on 9 of 655 random steep menu bills.
- **A booking's payment is weighed once every chosen dish is off,** in the window as in Finish. When together they would leave
  money owing, the window still weighs it after each dish, so it can refuse and name a halfway amount.
- **A dish not yet chosen that only lowers the total** shows 0.00 and can be tapped, unless it would leave money owing. So
  the total can fall as staff tap: a menu at 75% off, a Tarta and a Soup missing, shows 15.00, then 1.00. The watcher said
  yes (07:18). Without that yes, only the `least` line and the one-tap test would go.

## What was run

- 40 named bills: 39 give back what cancelling before paying gives; the script could not pay the other.
- 255 random bills: 202 right; 26 the script could not set up; 19 refused over money given back as a favour (goodwill);
  8 where the dish would leave the guest owing. 92 more with random tapping: shown, given and the rule always agree.
  On 6 of them a wanted dish stayed grey: 5 would leave the guest owing, 1 is the menu limit below.
- 203 server test files (5,472 tests), types and lint pass.
- After the money read's fixes: 122 server test files (2,691 tests), the filing and append-only checks unedited, types and lint pass.
  The three scripts give the same results as before: 40 named bills, 34 tap orders and 95 random tapped bills, plus 195 random bills.
- 655 random bills with steep menu discounts, every missing dish chosen at once (`steep-menus.joined-after.txt`): shown and given
  agree in all, and the cards add up. Trying again changed 3 of them: 10.00 to 16.00, 4.00 to 10.00 and 2.00 to 8.00.
- After the move onto `main` (`e1806067b8`): the 40 named bills and 34 tap orders give exactly the same results. Three discounted
  bills that were paid but still open, closed first as Finish table now does (A2369, #7162), then gave back 2.00, 12.00 and 6.25.
- Branch review: 160 more random bills with a discount (`weighed-full.random.txt`), many with weighed Ham or a full invoice. 158 give
  back what cancelling before paying gives. The other 2 would leave the guests owing, and that dish stays charged.
- **Not run:** the till in a browser, a card reader, a printer, a box's own hardware.
- **Two tills at once** (the money read): one Finish closes the table, the other gets `party.not_open`, and one correction is filed.
- **Speed** (the money read, at 416ff56e5a, on this Mac, not a box): a discounted bill with no menu now asks the box at opening and
  after each tap. With 30 dishes and 5, 10 and 30 missing: about 50, 80 and 200 to 360 ms. With menus and all 30 ticked,
  339 ms against 622 ms before. Not measured again since dishes are tried again.

## Does not cover

- **A dish the box leaves out stays grey until staff charge another dish or take one off,** though it could now be added. A Special with 12.00 off, a
  Daily with 15.00 off and Water, paid 14.00; both Soups and the Sirloin never sent: 1.00 back, and 7.00 once the Sirloin is taken back
  and chosen again, then a Soup. The same today. The till could ask for the amounts once more after leaving dishes out. In the backlog.
  _25 December 2026 (A2404): the till now asks once more after the box leaves out a chosen dish while others stay
  off. Here the window still opens at 1.00, and both Soups can be tapped at 6.00: the first one makes it 7.00._
- **Part of a weighed dish served.** The window shows an amount and Finish refuses (`adjustment.quantity_invalid`), as today, and nothing
  is filed. The till serves a weighed dish whole, so only a request made another way meets it.
- **A discounted menu whose sent dishes are each grey alone** (last row). Reopen bill then Cancel gives 3.50.
- **The order of the answers, for sent dishes.** A dish that opens grey can become choosable after another answer. Staff who do not
  go back to it give back too little: 5.50 for 6.25, 0.00 for 4.75. Both are the same today; the guide and the backlog say so.
- **Goodwill larger than a dish's new price**, on that dish or one that stays: refused, as Reopen does. 10.00 off, 11.00
  given back on the Paella, no Burger: grey, 0.00. If the dish opens ticked, the red line says why.
- **A booking's payment larger than what is left** is refused, as Reopen does. Soup and Water, 3.33 off, 3.00 paid by a booking; no
  Water: 1.17 goes back today, nothing after.
- **Cancel… then Refund** on the order screen still offers 1.17, until A1950's pull request 3-i-a removes it.
- **The waiter's question** when a menu's own discount goes: lane H's A2294.

## Task 1 · Server and its tests (one implementer, under 100 tool calls)

Built on the trial join, then moved onto `main` once #7151 and #7142 had landed. For a chosen dish that goodwill blocks, `main`
keeps #7142's refusal with its reason, as this change assumes (the watcher, 25 December, 08:31).
In `finish-party-discounts.test.ts`, write these first and see them fail; then make the change.

| Test | Input | Expected |
|---|---|---|
| Water, percentage | Soup, Water, 1.42% off, paid 7.89 | 1.98 back, 5.91 filed (1.97 today, by calculation) |
| Wine, the discount covers the rest | Soup, Water, Wine, 10.00 off, paid 28.00 | 28.00 back, 0.00 filed |
| Wine, two VAT rates | the same taken away, 5.00 off, paid 33.00 | 30.00 back; filed 2.25 at 10%, 0.75 at 21% |
| Opening asks the box | 3.33 off, no menu; then no discount | marked; not marked |
| Own receipt | 3.33 off, 3.00 with its own receipt, 1.67 cash; Water | 2.00, table open; 2.67 filed after 1.67 and 0.33 go back |
| Booking | 3.33 off, booking 3.00, 1.67 cash; Water | `advance.exceeds_bill` (2.67, 3.00), nothing filed |
| Two Specials, one tap at a time, also with 14.00 on its own receipt | 22.00 bill; Sea bass, Soup, Soup | 5.50; 10.00 with the other Soup 0.00, not grey; 6.25; 15.75 filed (stops at 10.00 today) |
| Only together | two Specials at 75% off, Water with 0.50 off, paid 11.50 | each grey alone; all four 10.00; Water and both Sea basses 1.50, both grey |
| Leaves out only the dish that would leave money owing | menu at 75% off, Hake, paid 5.50; Water and Hake | 2.00, Hake grey (passes already; it guards the one-by-one step) |
| A refused dish tried again | two Specials with 12.00 off each, Water, paid 18.00; both Soups, a Sea bass and the Water | 10.00, one Soup grey; 8.00 filed (4.00 before) |
| Fits only in another order | a Special with 12.00 off, a Daily with 15.00 off, Water, paid 14.00; both Soups and the Sirloin | 1.00, both Soups grey; 13.00 filed |
| Booking weighed at the end | a Special with 25% off, Wine, booking 18.00, 27.00 cash; Wine, then Soup | 26.00; 19.00 filed (refused before) |

The last three rows came from the money read (`~/waitron-campaign-l/receipts/a2361/money-read.md`) and its fixes. The Wine needs a `wine` option in `testing/daily-bill.ts`; the patch has it.

**Existing checks that change (4), all by the owner's rule "Same as before paying":** Water with 3.33 off, 1.17 and 3.50 become
2.00 and 2.67. Two Specials, 5.50 becomes 6.25. Two rows with the Sirloin chosen before the Soup: the total stays 4.75, but
it moves to the Soup's card, chosen last. Any other changed check is a stop.

**Prove by deletion, naming the test that fails:** the discount check; its "above 0.00"; pricing together; "would leave money
owing"; capping each card at the total; each half of the `least` line. Each already has one: `protections-by-deletion.joined.txt`.
For the money read's fixes: trying again; the first round's fallback; clearing the left-out dishes' amounts; starting the total again;
the booking check; leaving it to the end. Each made one to four tests fail when removed.

**Checks**, from `apps/server`, one at a time:

```
pnpm exec vitest run src/finish-party src/settled-bill src/bill-refund src/move-paid src/unpaid-departure src/parties --maxWorkers=2
pnpm exec vitest run src/bill-reopen src/reopened src/bill-discounts src/give-back src/advance src/set-menu --maxWorkers=2
pnpm typecheck
```

From the root: `pnpm exec vitest run scripts/product-file-size.test.ts scripts/english-only.test.ts`. Then rerun
`named.joined.test.ts.txt` and `taps.joined.test.ts.txt`: the results must match the `joined-after` files.

## Task 2 · Documents and pictures (one implementer, under 60 tool calls)

- **`docs/backlog.md`:** cut A2361 to the 75% menu with sent dishes (6.00 and 10.00, 0.00 at Finish table, 3.50 by Reopen
  bill) and the order of the answers, in lane P's words. Do not delete it.
- **Guide, five languages** (`guide/*/table-service.md`): "For a set menu, the amount beside each choice…" becomes "For a set menu
  or a bill with a discount, the amount…". Two sentences after it say that the refund can go down and that a grey choice can open
  later, in lane P's words. Check: `pnpm exec vitest run src/guide --maxWorkers=2`.
- **Dated notes** in the discounts design (§6.6, "Other bills are A2361") and A2294's plan (its two-menus limit).
- **Two pictures** of the window for lane P and the owner, before and after the Soup is tapped: 15.00, then 1.00. Never committed.

## The pull request must say

- `Design rule change:` lane P's text. `DESIGN.md` on `main` already has #7142's and #7151's words, so parts E and F of lane P's
  read (`~/waitron-campaign-l/receipts/a2361/impeccable-1.md`) are done and only these four are left:

  **A. After #7151's "on a paid bill that already has a correction, goodwill included (A2350),", add:**
  > on a paid bill with a discount on a dish that still costs something (A2361),

  **B. In the same sentence's brackets, after "with a free dish: the watcher, 24 Dec 2026, 18:45, A2377", add:**
  > ; with any discount: the watcher, 24 Dec 2026, 10:23, and 25 Dec 2026, 06:58, A2361

  **C. Replace "Amounts follow the order staff choose." with:**
  > The dishes chosen are priced together, and their cards add up to the button. The amounts are shared out in the order staff choose, so the amount on a dish already chosen can fall when another is added. If together they would leave the guests owing money, they come off one at a time in that order. A dish that would then lower the refund is tried again once others are off. It goes back to being charged if it still would, or if taking the dishes off in the order chosen would still leave the guests owing money (A2361; not an owner decision).

  **D. Replace #7151's text from "One limit remains." to "narrowed by A2350; not an owner decision)." with:**
  > Taking a dish off can break up a set menu, and the menu's own discount goes with it, so the refund can fall. A dish that only lowers the refund reads €0.00 and can be chosen. The fall shows on the other chosen cards and on the button, with no warning on the dish itself. With a menu at 75% off, and a €15.00 tart and the menu's soup both missing, the button reads €15.00, then €1.00 once the soup is chosen too (the watcher, 25 Dec 2026, 07:18, A2361, in place of the watcher's rule of 23 Dec 2026, 14:45; no warning: lane P's read 1; not an owner decision). One limit remains. While taking a dish off would leave the guests owing money, its "don't charge" cards are grey with no amount and "Cancel, still charge" shows, until other chosen dishes cover the difference. A dish that went back to being charged is grey too, until staff charge another dish or take one off. Staff who answer that soup first can only keep it charged, and the button reads €15.00 unless they go back to it after the tart. Dishes that are each grey alone stay grey: a menu at 75% off of a €6.00 and a €10.00 dish, both sent to the kitchen, gives nothing back, though together they are worth €3.50 (A2350, A2361; not an owner decision).

- **For the owner:**
  1. The 23 December answer, "Same as before paying", was about a set menu. Here it covers every discount, percentages too.
  2. The total can fall as staff tap, and the order matters. Show `2-soup-still-charged-es-390-light.png` and
     `3-after-soup-tapped-es-390-light.png`, and leave picture 1 out. Words: "A tart (€15.00) and the soup of a set menu at 75% off never came. If staff take off only the tart, €15.00 goes back; if they take off the soup too, €1.00 goes back, because the menu loses its discount and the sea bass returns to its full €19.00. The soup can be taken off only after the tart, so staff who answer the soup first keep it charged and give back €15.00."
     If the owner says yes, add it to part D of the design rule text.
  3. 20.00 off Burger and Paella: the Paella never came, so all 12.00 goes back although the Burger was eaten. The owner
     landed the same rule for #7151 (25 December, 09:53).
  4. The booking bill above: 1.17 today, refused after.

```
Land-check:
product: 55-70
tests: 205-230
files:
- apps/server/src/finish-party-service.ts
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-25-a2361-discounted-bill-never-came.md
- docs/superpowers/plans/2026-12-23-a2293-finish-discounts.md
- docs/superpowers/plans/2026-12-23-a2294-finish-menu-pricing.md
- docs/superpowers/plans/2026-12-24-c-a2353-finish-unserved-dish.md
- docs/superpowers/specs/2026-11-27-discounts-as-bill-lines-design.md
```

# A2361 · A dish that never came gives back what cancelling it before paying would have saved

Fiscal: the owner lands it, after #7151 (A2350) and #7142 (A2353). Cleared by the watcher (25 December, 06:58 and
07:18). Amounts in euros, run on both branches joined (`07fdddb7f0`, a base to throw away) unless a line says otherwise.
Patch with product code and tests: `~/waitron-campaign-l/receipts/a2361/prototype-joined.patch`; results beside it.

## Reuse search

Searched `apps/server/src`, `apps/till/src`, `packages/adjustments/src` and `DESIGN.md` with grep.

| Found | Used? |
|---|---|
| `previewFinish`: the box takes the dishes off, reads the amount and undoes it | Extended: prices the chosen dishes together first |
| `needsFinishPreview`: the mark that makes the till ask the box, and Finish put discounts back | Extended to any bill with a discount |
| `readFinishMoney` (#7142): what the bill is overpaid, and whether it waits for the refund | As it is |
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

- **`finish-party-service.ts` (+15 −1):** `needsFinishPreview` also says yes when a line still charged above 0.00 keeps
  its price from before a discount. The amounts shown and Finish then both put the discounts back.
- **`finish-party-pricing.ts` (+26 −28):** the chosen dishes come off together, in the order chosen, and the cards add up
  to that total. If together they would leave money owing, they come off one by one, leaving out those that would.
  This replaces A2350's second try and its order check.
- **A dish not yet chosen that only lowers the total** shows 0.00 and can be tapped, unless it would leave money owing. So
  the total can fall as staff tap: a menu at 75% off, a Tarta and a Soup missing, shows 15.00, then 1.00. The watcher said
  yes (07:18). Without that yes, only the `least` line and the one-tap test would go.

## What was run

- 40 named bills: 39 give back what cancelling before paying gives; the script could not pay the other.
- 255 random bills: 202 right; 26 the script could not set up; 19 refused over money given back as a favour (goodwill);
  8 where the dish would leave the guest owing. 92 more with random tapping: shown, given and the rule always agree.
  On 6 of them a wanted dish stayed grey: 5 would leave the guest owing, 1 is the menu limit below.
- 203 server test files (5,472 tests), types and lint pass.
- **Not run:** the till in a browser, a card reader, two tills at once, a full invoice, a printer, speed on the joined code.

## Does not cover

- **A discounted menu whose sent dishes are each grey alone** (last row). Reopen bill then Cancel gives 3.50.
- **Goodwill larger than a dish's new price**, on that dish or one that stays: refused, as Reopen does. 10.00 off, 11.00
  given back on the Paella, no Burger: grey, 0.00. If the dish opens ticked, the red line says why.
- **A booking's payment larger than what is left** is refused, as Reopen does. Soup and Water, 3.33 off, 3.00 paid by a booking; no
  Water: 1.17 goes back today, nothing after.
- **Cancel… then Refund** on the order screen still offers 1.17, until A1950's pull request 3-i-a removes it.
- **The waiter's question** when a menu's own discount goes: lane H's A2294.

## Task 1 · Server and its tests (one implementer, under 100 tool calls)

Once #7151 and #7142 are on `main`, start from `main` and carry over only this plan. If only one has landed, stop and ask.
**Check one rule first.** For a chosen dish that goodwill blocks, #7151 shows no amount and #7142 refuses with the reason. The base
keeps #7142's refusal, because its till can show it, and the patch assumes that. If `main` ended up the other way, stop and ask.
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

The Wine needs a `wine` option in `testing/daily-bill.ts`; the patch has it.

**Existing checks that change (4), all by the owner's rule "Same as before paying":** Water with 3.33 off, 1.17 and 3.50 become
2.00 and 2.67. Two Specials, 5.50 becomes 6.25. Two rows with the Sirloin chosen before the Soup: the total stays 4.75, but
it moves to the Soup's card, chosen last. Any other changed check is a stop.

**Prove by deletion, naming the test that fails:** the discount check; its "above 0.00"; pricing together; "would leave money
owing"; capping each card at the total; each half of the `least` line. Each already has one: `protections-by-deletion.joined.txt`.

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
  bill). Do not delete it.
- **Guide, five languages** (`guide/*/table-service.md`): "For a set menu, the amount beside each choice…" becomes "For a set menu
  or a bill with a discount, the amount…". Lane P reads the words. Check: `pnpm exec vitest run src/guide --maxWorkers=2`.
- **Dated notes** in the discounts design (§6.6, "Other bills are A2361") and A2294's plan (its two-menus limit).
- **Two pictures** of the window for lane P and the owner, before and after the Soup is tapped: 15.00, then 1.00. Never committed.

## The pull request must say

- `Design rule change:` the box also works out the amounts on any paid bill with a discount. The dishes chosen are priced
  together, and one that only lowers the total reads €0.00 and can be chosen. This replaces "can only stay charged, also after
  another dish of that menu is chosen". A dish that would leave money owing stays grey until another chosen dish covers it.
- **For the owner:**
  1. The 23 December answer, "Same as before paying", was about a set menu. Here it covers every discount, percentages too.
  2. The total can fall as staff tap: 15.00, then 1.00, with both pictures.
  3. 20.00 off Burger and Paella: the Paella never came, so all 12.00 goes back although the Burger was eaten. This is #7151's
     question, point 1; if the owner changes that, this waits.
  4. The booking bill above: 1.17 today, refused after.
  5. If the owner refuses #7142, the 15.00 bill goes from 8.47 to a refusal (run on #7151 alone), and this plan needs redoing.

```
Land-check:
product: 35-60
tests: 140-210
files:
- apps/server/src/finish-party-service.ts
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-25-a2361-discounted-bill-never-came.md
- docs/superpowers/plans/2026-12-23-a2294-finish-menu-pricing.md
- docs/superpowers/specs/2026-11-27-discounts-as-bill-lines-design.md
```

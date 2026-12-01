# A wrong takeaway VAT rate: the correction report for the accountant (A1659)

Status: approved by the owner, 2026-11-30 08:47 ("Approve, keep a record (Recommended)", relayed by
the watcher in lane L's `questions.md`, "WATCHER 2026-11-30 08:47 — A1659 design"). Built by the
[plan](../plans/2026-12-01-wrong-vat-rate-report.md), which settles "Left to the plan" below. As
built (2026-12-01), the window's note is the house information banner, white rather than light blue
(the watcher, 2026-12-01 12:34), until the owner looks at it.

## What the owner asked for

The owner, 29 November 2026, on #4645: "But changing the VAT rate on a product from a previous date
produces a report saying these VAT corrections need to happen for the products that we have sold
since that date." Asked whether to land #4645 and queue this: "Land it, queue the report
(Recommended)".

The rules it builds on are the owner's answers of 18 November to question 5 of the
[adviser sheet](../../compliance/2026-11-19-adviser-meeting.md): a rate set too low, "it should be
per invoice line. but we should just produce a corrections report which goes to the accountant"; a
rate set too high, "Again, we just produce a correction report which goes to the accountant".
Customers' tickets stay as they are, nothing goes to AEAT, and the VAT owed is worked out per
invoice line treating the price charged as including the right rate.

## What a manager can do once it is built

A manager finds that a product's takeaway VAT rate has been wrong since a day in the past. They open
the product, choose **Change from…**, pick the right rate and the day it should have started, and
save. Sales from today take the right rate. Waitron writes a report for the accountant listing every
takeaway sale of that product charged another rate since that day, with the VAT difference on each
line, and gives it to the manager at once; the same report is a sheet of the corrections workbook the
accountant already downloads from the VAT return screen.

Example: a bottle of house red sold to take away at €8.00 was charged 10% from 15 September and
should have been 21%. On 29 November the manager records "21% from 15 September". From 29 November
it sells at 21%; the report lists the six affected lines in two quarters and the €5.31 of VAT short.

## Pictures

Sketches, kept with the owner's desk and not committed: `~/waitron-campaign-shared/desk/wrong-vat-rate/`.

1. **`1-change-window.png` — the window.** C2's **Change takeaway VAT** window as it is (title,
   the product's name under it in grey, **Rate** and **From** fields one above the other, **Cancel**
   and a blue **Save** at the bottom right). In C2 the **From** field refuses a day before today
   ("Choose a later day."). With this design it accepts one, and a note appears between the fields
   and the buttons: a light blue panel with a darker blue bar down its left edge, plain text, no icon
   and no heading: "15 Sep 2026 is before today. Sales from today take 21%. Tickets already issued
   stay as they are and nothing is sent to AEAT: the takeaway sales charged another rate since
   15 Sep go on a report for your accountant." The button stays **Save**. After saving, the manager is
   offered a **Download the report** link (where exactly is left to the plan).
2. **`2-accountant-sheet.png` — the report.** A spreadsheet sheet named **Wrong VAT rates** (Spanish
   workbook: a matching Spanish name), beside the workbook's **Summary**, **Corrections** and
   **Given free** sheets. Each recorded correction is one block: a bold title line ("Wrong takeaway
   VAT rate — Bottle of house red"), then plain lines saying what was charged, the right rate and its
   day, who recorded it and when, whether the VAT is short or overpaid, and that tickets stay as they
   were and nothing was sent to AEAT. Under it one table, one row per affected sale line, columns:
   Quarter, Meal day, Invoice, Corrects (the invoice a refund corrects, blank otherwise), Qty, Price
   charged, Rate charged, VAT charged, Right rate, VAT at right rate, VAT short (or VAT overpaid). A
   bold total row closes each quarter: the line count, and the sums of price charged, VAT charged,
   VAT at the right rate and the difference.

## Approaches considered

1. **Keep a record of the correction (recommended).** Saving an earlier day records "this product's
   takeaway rate should have been 21% from 15 September", by whom and when, and moves the product to
   21% from today. The report is worked out from that record whenever it is asked for: straight
   after saving, and in the corrections workbook of the quarter in which it was recorded, which the
   accountant already takes each quarter. Cost: one small new table, so core's starting migration is
   rebuilt and venues reset (acceptable before go-live), and it waits its turn behind the other
   migration rebuilds.
2. **Download only, nothing kept.** The same window; saving downloads the report once. No new
   table, but if the file is lost or never passed on, the VAT owed is never declared and nothing can
   produce the report again.
3. **Write the right rate into the product's past and look for lines that disagree.** No new table,
   but the product's history would then say 21% on days the venue charged 10%, the date the mistake
   was found is lost, and sales made earlier today before an ordinary rate change would show up as
   mistakes. It also contradicts piece C's rule that a meal ended before an edit keeps its old rate.

## Rules

Calls marked **(my call)** are mine, for the owner to check; the rest follow from the owner's words
above or from what is built.

- **Takeaway only.** The dine-in rate is Waitron's, shipped with the country pack; a manager cannot
  edit it, so it has no wrong-rate path here.
- **Which lines.** Sale lines of the product, on takeaway orders, whose meal day falls from the
  chosen day up to and including the day of the correction, charged a rate other than the right one.
  A variant that takes its product's rate is included; a variant with a rate of its own is corrected
  on its own **(my call)**. A divided set menu's dish row counts at its filed amount, its share of the
  set menu's price included, because that is the amount whose VAT was filed at the wrong rate. Custom items cannot be edited, so they never appear.
- **Refunds and other corrections** of an affected line are listed too, with their own sign, so the
  totals match what was finally charged **(my call)**.
- **Per line.** VAT charged is what was filed for the line. VAT at the right rate is the price
  charged × right rate ÷ (100 + right rate), rounded to the cent on each line. The difference is per
  line; quarter totals add the lines. A worked line: €16.00 at 10% filed €1.45; at 21% it is €2.78;
  €1.33 short.
- **Too high as well as too low.** The same sheet; the last column reads **VAT overpaid** and the
  block says the accountant decides whether to ask for the earlier return to be corrected.
- **Nothing filed changes.** No corrective invoice, no AEAT record, no change to any ticket and no
  change to the modelo 303 figures; the accountant files what they decide.
- **Who.** Recording a correction takes the permission the product editor's VAT change already
  takes; downloading the workbook takes the permission the VAT return screen already takes
  **(my call)**. The recording also goes in the activity log, for people to read.
- **Several products at once.** When C3 brings the product list's bulk change, an earlier day there
  records one correction per product **(my call)**.

## Left to the plan

- The new record's exact shape and which migration set holds it.
- Whether a correction recorded by mistake can be removed, and what the report then shows.
- Two corrections of the same product whose periods overlap.
- How the dashboard offers the download (the window's saved message, the VAT return screen, or both).

## Depends on

VAT-RATES C2 (#4742), which adds the **Change takeaway VAT** window; C3 for the bulk change.

## Non-goals

Charging customers the difference (the law bars it, LIVA 89.Tres.1.º);
filing anything with AEAT; a dine-in correction; changing past tickets or invoices.

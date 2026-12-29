# A2396, build plan 3: refunds made in the card provider's own app

> **27 December 2026: what changed after this plan.** Pull request 1 is cut in three. 1a: sections 2A and 3's
> daily look, the alert, and the old box's returned refund, whose match is kept in the new table
> `returned_refund_matches`; so "no new table" below no longer holds. 1b: the look before each refund. 1c: the rest of
> pull request 1. A correction is filed at once and the alert comes later (owner, 26 December, 23:12). Refunds made in
> Stripe get a pull request of their own after 1a.

26 December 2026, third version. It follows the owner's words of 26 December, 10:53, 11:07, 11:09, 11:10, **13:34 (a found refund has two dates)** and **13:36 (the button)**, and the watcher's answers of 11:50 and 12:56 (**a returned deposit is counted**). What changed since the second version: section 2A, and everything that follows from it. It takes in the second reader's findings (`plan-3-read.md`); section 13 lists each one. It replaces `plan.md` and the build part of `redesign.md`.

**The design in seven lines**
1. When Waitron learns that the provider returned money, it stores an **ordinary refund** of that payment. Every figure and limit counts it.
2. It raises **one alert for that refund**. While the alert is open, the row in Find a bill says "Not decided". The alert is the mark: there is no second record of it.
3. Nothing is filed. The receipt stays as issued until a person opens that refund and chooses **Correct the receipt** or **Pay**.
4. **Correct the receipt never files more than the receipt still owes.** That is what stops the same money being corrected twice.
5. The approved case stays: staff press Refund for the same amount, Waitron finds it at that moment, sends nothing and corrects the receipt.
6. **It has two dates:** when the money went back (shown on the bill), and the business day it entered Waitron (used by every report). A found refund never changes a day that is over.
7. No shared code or sentence is SumUp's own. It asks the provider that took the payment and shows that provider's name.

**Three pull requests.** About 1,190 to 1,630 product lines, 2,520 to 3,660 test lines. PR 1 changes the database, so **test venues are reset once**.

**How to read the claims.** "Run" means I ran it on 26 December in a throwaway checkout of main (`ab52c8ec25`, `e08c4f11db` for section 6, and `a5f71dadb9` for section 2A), with a pretend provider and trial versions of the rows. "Reader, run" means the second reader ran it. "Read" means read, not run. Sizes are estimates. No real provider was called. No typecheck, lint or full suite was run.

---

> **Decided after this was written (owner, 26 December, 14:32). It wins over every "line that names the operation date" below.** In Tender by device, each refund found at the provider is **its own row, in place of the Payment check row**: "SumUp refund, order 118 · 18 Dec 21:14", with the order as a link, then Card, the minus amount and tips. There is no sentence under the table. Every refund found that day gets a row, whether its own date is that day or another. The amount **is part of the table's total**, as the Payment check row's is today, with a test. The downloaded report shows the same. Built last, in PR 2, from lane P's drawing, ~/waitron-campaign-p/designs/a2396/round-4.

## 1. Reuse search

`git grep` on main for `refunds`, `payment_refunds`, `lookupCompletedRefunds`, `existingRefundRefs`, `refundEvidence`, `returnedElsewhere`, `paymentReturned`, `payment_check`, `recordIncidentOnce`, `incidents_open_dedup`, `closedBillMoney`, `settledBillOwing`, `cashInstead`, `fileCorrectionAutomatically`, `repeatedCash`, `INCIDENT_PREFIX`, `refuseUnseenRefunds`, `acceptRefundEvidence`, `subtractUnmatchedProviderReturns`, `excessPayments`, `reconciliation_runs`. Also the built branch `feat/l-a2396-record-returned-refund`, A2409's branches and #7280.

| Found | Use | Why |
|---|---|---|
| The table `refunds` and everything that adds it up | **Used** | An ordinary row makes every figure right by itself (run, section 4) |
| `recordRefund` (`packages/payments/src/store.ts:257`) | **Used** | Stores the provider's side, and refuses more than was paid (run) |
| The daily payment check (`reconcile-duty.ts`) and its **saved answers** (`reconciliation_runs`) | **Extended** | They already hold what is needed. After each check, one more step goes through the last 30 days of saved answers |
| `acceptRefundEvidence` (`payments-resolution-routes.ts:108`), which checks a provider's list and stores each refund not yet recorded | **Its checks are shared** | The checks and "not yet recorded" move into the new file and both use them. Its storing stays its own: it needs a person's name, and here there is none |
| `subtractUnmatchedProviderReturns` (`tender-refund-balance.ts:46`), which takes off refunds known only on the provider's side | **Stays as it is** | It covers a payment whose answer was lost. Section 3, rule 1, keeps us from counting that refund again |
| `lookupCompletedRefunds` (`packages/payments/src/provider.ts:304`) | **Extended** | The look at the press. It gets the refund's time. Only SumUp has it today |
| `refuseUnseenRefunds` and its answer `give_back.changed` (`give-back-press.ts:269`) | **Used** | The box already refuses a press when the receipt has a refund that the window had not shown, and the window reads the receipt again. That is the "another amount came back" case |
| Alerts with Mark handled (`packages/core/src/incidents.ts`, `alerts-api.ts:111`) | **Used** as the mark | Mark handled, and who pressed it and when, come with it |
| The ordinary correction: `checkCorrectionOpenable`, `insertCorrection`, `fileCorrectionAutomatically` | **Used** | No new way to file |
| `owedCentsSql` (`closed-bill-money.ts`), what a receipt still owes | **Used** | The new limit on Correct (section 8) |
| Taking money on a closed bill that owes (`settled-bill-payable.ts:17`) | **Used** | Pay is the till's own Pay (run) |
| `excessPayments` (`bill-overpaid.ts:189`), which the day close uses for money above the receipt | **Used**, if the deposit is counted | Section 6 |
| `closedBillHistory`, `findBillRow`, `wt-lozenge`, `actionRow`, `refundResult`, `wayLines`, `correctiveLine` | **Used** | The approved drawings are made of them |
| `repeatedCash` (`handover-return.ts:253`), which skips a returned refund this box already has | **Extended** | The same skip, for a provider's refund |
| From A2409: `correctedByBothBoxes` and `raiseCorrectedTwice` | **Extended** | "Raise where no alert names it yet" is the pattern this plan copies |
| From #7280 (A2430): `readRefundCoverage` and the workbook's "Left to correct" | **Extended**, PR 2 | The uncorrected rest of a found refund (section 4) |
| From the built branch: `corrected-elsewhere.ts` (33 lines) and `opened-without-handover` (35 lines in the fiscal packages) | **Moved in**, PR 2 | The old-box sentence |
| From the built branch: its switch, step, "Already refunded in SumUp" choice, extra permission and guides | **Not used** | They ask staff what the provider already says |
| A1342's marks: `marksSql`, `returnedCents` (`closed-bill-money.ts:251-268`), the alert `bill.collection_refunded_elsewhere`, and `returnedInFull` | **Removed**, PR 1 | They note "the provider returned it" on a failed refund, for want of a row. Now there is a row |
| The provider's name, chosen by `card_provider` (Dashboard, `alert-messages.ts`) | **Used** | The till sentence at `strings.ts:394` and `:3591` has SumUp written in. It gets the name |

**Current design:** lane P's A2396 pictures 1 to 6 (approved by the owner, 26 December, 10:53) and `round-2/` (done: the button, and the receipt with several refunds); "How a refund ends" (DESIGN.md:1574); "Closing a bill with nothing left to pay" (DESIGN.md:1517); Alerts (DESIGN.md:1431).

**Pieces used:** `findBillRow`, `wt-lozenge`, `renderReceiptScreen`, `billPayBalance`, `paymentHistory`, `closedBillHistory`, `actionRow`, `refundResult`, `resultTitle`, `refundFoot`, `formMessage`, `wayLines`, `correctiveLine`, `wt-form-actions`, `RefusalBox`, `dashboard-alert-row`; for the button, `wt-button variant="ghost"` with `loading`, and `wt-toast`.

---

## 2. What is still special, and why

| Special | Why it cannot be ordinary |
|---|---|
| **No person on the row.** Its origin is "Payment check" («Comprobación de pagos») | Nobody here gave it. A waiter's name would be false. The origin exists already and the Dashboard already words it |
| **Its alert**, which is also the "Not decided" mark | The owner's "it should be flagged" |
| **Storing it files and issues nothing** | An ordinary refund can issue or correct a receipt afterwards (`settleAfterTenderRefund`). Nobody pressed anything here |
| **It may be larger than its correction** (26.70 returned, 7.80 corrected) | An ordinary refund is made for its correction, so they are always equal. One line: count it only up to the correction |
| **A deposit's refund counts on the bill** | Today an uncorrected refund of a deposit does not count there. One condition in one query for a closed bill. An open bill is section 6 |

Everything else is the ordinary refund's own code.

**Time.** Two dates, section 2A.

**Tip.** What came back counts for the receipt first, and only the rest for the tip (the watcher, 26 December, 00:02).

---

## 2A. The two dates

The owner, 26 December, 13:34: "each report should be immutable once written. so when somebody views the order with the list of transactions, they see each operation date. but the reported(?) date is used for daily and vat reports".

| | **Operation date** | **Reported date** |
|---|---|---|
| Means | When the money went back at the provider | When it entered Waitron |
| Stored in | **`payment_refunds.created_at`**, the provider's own time | **`refunds.completed_at`**, and `refunds.created_at` with the same time |
| Read by | The bill's list of transactions, Find a bill, the card comparison | The daily report, the Dashboard's daily figures, the cash and card report, the accountant's workbook |

**No new column is needed, and no report's sum changes.** `recordRefund` can already be given the time (`at`, `store.ts:259`), and both rows are written together. They find each other by the payment and the provider's refund id, which this row must have.

**The rule for a builder**
- `completed_at` and `created_at` = the box's own confirmed time, at the moment it stores the row.
- `recordRefund` gets `at` = the provider's time, or the box's own time if the provider's is later.
- For Waitron's own refunds `recordOutcomeIn` passes its own reading as `at`, so that their two dates are exactly equal.
- **It must be right the first time:** `payment_refunds` refuses changes (run: "payment_refunds is append-only").

**Why not the other way round** (the provider's time in `completed_at`): then each report below would have to be taught the other column. Run as a control: 31 December's figures and December's workbook **changed**.

### Who reads which time today

| Reader | Time it uses | With this plan |
|---|---|---|
| Daily report, Dashboard's daily figures, emailed report: `packages/reporting/src/cash-up.ts:139` and `:147` | `refunds.completed_at` | Reported. No change |
| Count of closed bills: `packages/reporting/src/closed-bills.ts:26` | `completed_at` | Reported, but see below |
| Workbook, refunds without a corrective: `accountant-export.ts:757`, `:779`, `:797` | `completed_at` | Reported. A column with the operation date is added |
| Find a bill's list: `find-bill-transactions.ts:181`, `:373`, `:401` | `completed_at` | Still sorts by it. **Shows** the operation date (below) |
| The opened bill's payments: `bill-balance.ts:351-352`, order in `bill-payment-rows.ts:171` | `created_at`, `completed_at` | Gets the operation date beside them, and shows it |
| Refund comparison: `packages/payments/src/store.ts:965`, `refund-audit.ts` | `payment_refunds.created_at` | Operation. No change |
| Check card payments: `paired-reader-audit.ts:192`, `:205` | `payment_refunds.created_at` | Operation. No change (read) |
| Order of refunds on a printed receipt: `sale-payments.ts:98`, `receipt-payments.ts:145`; on a correction: `invoice-corrections.ts:642` | `completed_at`; `created_at` | Reported. Only the order, no date is printed |
| Changing the hour the day starts: `business-day-start.ts:132` | `completed_at` | Reported. No change |
| Alerts and recovery: `invoice-correction-alerts.ts:44`, `tender-refund-recovery.ts:68`, `bill-refund-alerts.ts:61` | `completed_at`, `created_at` | No change |
| "Since when" list for the old box: `old-box-data-since.ts:322-349`, `:353-367` | both tables | The refund is listed by the time it was stored. The provider's own line may be missing when the money went back before that moment |
| A person's data: `personal-data-order-actions.ts:37`, `personal-data-actions.ts:130` | both tables | No change: nobody is named on a found refund |
| VAT summary, VAT return, modelo 303 | No refund time at all: receipts and corrections only | No change |

### When a day's report is "written"

**Nothing in the code says so today.** No report is stored. The Dashboard and the download work a day out afresh each time they are opened (`report-api.ts`, `computeDailyClose`).

- **At the day's end** a job looks every minute (`close-of-day.ts`, `bills.close_of_day`). It closes the bills left open. Then, if emailed reports are on, it puts one email for each reader in the outbox, with the day in its key (`daily-report:<day>:<person>`).
- **Between the day's end and that email** there is usually a minute. A bill that cannot be closed holds it back for up to **one hour** (`STUCK_AFTER_MS`). A box that was off, or waits for its time, does it when it is back.
- **The email's figures are worked out when it is sent,** which can be tried again for 24 hours.
- **A venue that emails no report** has no trace at all: the job remembers the day only while the box runs.

**So the plan uses one plain rule: a day is written when it ends.** The reported date is then simply the business day in which Waitron stored the refund. That gives "its own day if that is not written yet" by itself, because a day still running is both:

| Day starts at | Refund on Monday 21:14, found by the daily look at 02:00 | Reported on |
|---|---|---|
| 05:00 (the demo venue's setting) | Monday is still running | **Monday.** Both dates are the same |
| 00:00 | Monday is over | **Tuesday** |

The daily look for SumUp starts at 01:00 UTC: 02:00 in Spain in winter, 03:00 in summer (read).

**The one difference from the watcher's words:** a refund stored in the minute to an hour between a day's end and its email goes to the new day. Following the words exactly would need the outbox read (about 10 to 15 lines), and for venues without email a new stored fact. I recommend the plain rule: it is the same for every venue, and the next day names the refund anyway.

**What can still change a day that is over, and is not this item**
- A bill left open past its day is closed under the day it was opened (`source = 'business_day_close'`). After that one hour, the report has gone out without it.
- `closed-bills.ts:26` moves such a bill of 0.00 to another day after a later refund. The watcher asked A2397 PR 1 to stop that (12:56). A found refund uses the same line, so PR 1 here comes after it and tests it.
- An old box's records that come back carry their own days (A2409).
- The accountant's workbook is worked out at each download. A correction in February takes the refund off January's "refunds without a corrective". That is so today for every refund.

If the owner wants a report that is really kept as written, that is an item of its own.

### The report names the operation date

- The daily report gets the refund on its line "Payment check" by itself (run). Below it, one line for each refund whose operation day is another business day: **"SumUp refunded €26.70 on 31 December, 21:14 · Order 118"**. The same on the Dashboard and in the downloaded text.
- A refund whose two days are the same is not listed.
- The email shows only totals and links to the report. It stays as it is.
- The words and the place are lane P's to draw; one sentence with the provider's name as a gap.

### Find a bill shows the operation date

- The row and the opened bill say "Yesterday 21:14".
- **The list stays in the order things entered Waitron.** Its first view is "Today". Sorted or filtered by the operation date alone, a refund found this morning would be missing from it.
- **The day filter finds it under either day** (run: it is in the list of 31 December and in that of 1 January, and shows 31 December 20:14 UTC in both).

### Staff press Refund, and the money had already gone back on an earlier day

Example (read, not run; the correction's two dates were run in the next table): receipt of 30 December, returned in the app on 31 December at 21:14, Refund pressed on 2 January at 12:00.

| | Date |
|---|---|
| The refund's operation date | 31 December, 21:14. Today's code stamps the press (`recordOutcomeIn`), so it gets the provider's time passed in |
| The refund's reported date | **2 January**, the day of the press. As today |
| The correction's issue date | **2 January** |
| The correction's operation date, filed with AEAT since A2400 | **30 December, the day of the sale** (`record-correction.ts:553-557`). **Not** the day the money went back, which is filed nowhere |

If the sale and the correction are on the same day, no operation date is filed, as today.

### The year's end, run

Receipt 28.90 on 31 December. 26.70 went back at 20:14 UTC that evening. Found on 1 January at 11:00. 7.80 corrected on 2 January.

| Report | Shows |
|---|---|
| 31 December's daily report | **The same before and after:** card 26.70, cash 2.20, sales 28.90 |
| December's and the 4th quarter's VAT, the year's VAT | **The same**, after the refund and after the correction |
| December's workbook | **The same:** the receipt, 28.90 |
| 1 January's daily report | Card **−26.70** on the line "Payment check", sales 0.00; and the line that names 31 December |
| January's workbook | "Refunds without a corrective": 26.70. After the correction: the correction of −7.80, issued 2 January, sale of 31 December. (The 18.90 left is PR 2's task 3) |
| 2 January's daily report | Sales **−7.80**, one correction |
| 1st quarter's VAT return | **0.00: unchanged** |
| 1st quarter's corrections list | −7.09 and −0.71 VAT, made on 2 January, **belonging to the 4th quarter** (A2400's rule) |
| Filed with AEAT | One record: −7.80, issued 2 January, sale of 31 December |

I built the correction from the found row with a trial of PR 2's code; the reports are the product's own.

### Matching with the card company

- **Refund comparison** on the Dashboard matches by the provider's refund id and goes by `payment_refunds.created_at`. With the provider's time there, the refund is **matched on the provider's own day**, and the next day has nothing to explain (run: 31 December 1 match, 0 differences; 1 January 0 and 0).
- With the time it was found there instead, the next day would show a false **"not checked"** (run). That is a second reason for this column.
- **The daily card total** and the card company's then differ on both days: the provider takes 26.70 off 31 December, and Waitron off 1 January. The line in 1 January's report says why.
- An old box's refund that comes back brings no `payment_refunds` row (read), so its operation date is not known and the day it was completed is shown. As today.

---

## 3. How Waitron finds one

One function for every provider, in a new file `found-refunds.ts`. It takes one **received** payment and the provider's list of its refunds.

1. **Leave out each refund whose id Waitron has**, in `refunds` **or** in `payment_refunds`. Example: 25.00 charged, 5.00 returned before Waitron learned of the charge, a manager kept 20.00. That 5.00 is only in the second table and is already taken off.
2. **If one of our own card refunds of that payment is still waiting for its answer, skip the payment this time.** The next look sees it again.
3. **For each of our own completed card refunds whose id is not in the list, leave out one of the same amount.** If two match, ours is the one that was not there before we sent it (`refsBeforeSend`, `sentAt`).
4. **Store the rest,** each with its alert, in one transaction. The ids are read again inside that transaction, so two looks at once store it once.

**It never uses the id SumUp returns when a refund is sent:** that is not the id in its list (seen in SumUp's test account, `sumup-sandbox.md`). That is why rule 3 goes by amount.

It is stored on the receipt's payment if the bill has a receipt, otherwise on the open bill's payment.

| When | What it reads | PR |
|---|---|---|
| After each daily check | **The saved answers of the last 30 days**, not only today's. For SumUp each is a list by the refund's day, so the payment may be older | 1 |
| Refund is pressed, to a card or in cash of a card payment | That one payment, now | 1 |
| **Check for new refunds** in Find a bill | The last two days, now | 3 |

**Why 30 days each time.** The check marks a day as done and never reads it again, also when the box could not store anything that day (reader, run). Going through the saved answers again asks the provider nothing, and rules 1 and 4 make a second time harmless. 30 days is the check's own limit (`derive.ts:93`).

**One look before any refund,** by card or in cash. It runs before the refund's own transaction:

| The look finds | What happens |
|---|---|
| Nothing new | The refund goes on as today |
| **One new refund of the amount asked** | The staff's refund is completed as a **card** refund with the provider's id. Its two dates are in section 2A. Nothing is sent, the drawer stays shut, the receipt is corrected by the ordinary path. "SumUp had already refunded €25.00." |
| **Anything else that is new** | It is stored and flagged, and the ordinary limits decide. On a receipt `refuseUnseenRefunds` answers `give_back.changed`, and the window reads it again and shows what is left ("up to €20.00"). An open bill has its own limits. Nothing has been sent |
| **No answer, to a card** | Nothing is sent (as since #7240) |
| **No answer, in cash** | The cash goes out as today (the watcher, 26 December, 00:02) |

- **If the daily look stores that refund a moment before the press,** the press reads the ids again inside its transaction, sees it, and answers as in the third row.
- **The last check before sending to a card stays,** and is simpler: nothing is sent if the provider lists a refund that the four rules do not explain. `returnedInFull` goes.
- This joins what were two tasks. The four ways in (receipt, bill, correction, overpaid tip) call the same function.

**It writes only on the main box,** with its time confirmed: the gates the daily check already has (`reconciliationMoneyGates`, `reconcile-duty.ts:112`).

**The database refuses the same id twice in `refunds`** (run: `UNIQUE constraint failed`), and more than was paid (run: `payment.refund_exceeds_capture`). It does **not** refuse the same id twice in `payment_refunds` (reader, run), so rule 1 must.

---

## 4. The figures

### The worked example
Bill 28.90: croquettes 7.80, paella 18.90, bread 2.20. Paid 26.70 by card and 2.20 in cash. The provider returned 26.70. All run.

| | Before | Found, not corrected | Croquettes corrected | Then 18.90 paid in cash |
|---|---|---|---|---|
| Receipt | 28.90 | 28.90 | 28.90 and −7.80 | the same |
| Kept | 28.90 | 2.20 | 2.20 | 21.10 |
| Still to pay | 0.00 | **26.70** | **18.90** | 0.00 |
| Can still be given back | 28.90 | **2.20, cash only** | 2.20 | not run |
| Can still be corrected from it | - | **26.70** | nothing (one correction for each refund) | nothing |
| Records filed | - | **0** | **1**, of −7.80 | 0 more |

### While the receipt is not corrected

| Report | What it shows |
|---|---|
| Day's sales and VAT | **Unchanged:** 28.90, because the receipt still stands |
| Cash and card report, of the reported day | Card refunds **26.70**, on its own line "Payment check". Cash unchanged |
| Accountant's workbook, invoices | The receipt, 28.90 |
| Accountant's workbook, "refunds without a corrective" | One row of **26.70**, card, with nobody under who asked and who approved |

So the accountant sees that money went back and that no receipt was corrected.

**After 7.80 is corrected** the workbook today drops the whole row, and the uncorrected 18.90 disappears from it (run). #7280 does not change that: its list still leaves out any refund that has a correction (read). PR 2 keeps a row for the 18.90, about 8 lines on top of #7280.

**On which day:** the day it entered Waitron. The day the money went back does not change once it is over (section 2A).

---

## 5. Every case

| Case | What happens | |
|---|---|---|
| **Open bill** | Counts at once: more is still to pay. Nothing filed. An open bill left exactly paid is not closed by it: "Close and print" takes Pay's place, as today | Money run, buttons read |
| **10.00 bill, paid 8.00, 6.00 and 5.00; the 6.00 returned** | Overpaid goes from 9.00 to **3.00**. Nothing filed | Run |
| **26.70 by card and 2.20 cash, bill reopened, the 7.80 dish off, the 26.70 returned** | From 7.80 overpaid to **18.90 still to pay**. Nothing filed | Run |
| **Deposit, bill closed** | 22.00 returned: the bill owes 22.00. Correct the receipt puts **−22.00 on the deposit's own receipt** and a 0.00 correction on the bill's receipt, which names the deposit. Then nothing is owed | Run |
| **Deposit, bill still open** | Section 6 | Run |
| **A booking's payment** | Cannot happen. Waitron records it as "other", never as a connected card payment (`booking-advance.ts:153`), so there is no provider payment to match | Read |
| **An online order** | Like any receipt. Corrected whole, Cancel order then works, as the owner asked on 25 December | Run |
| **A cancelled online order that is still owed its refund** | The provider's refund pays it. The order leaves the "refund owed" list by itself, and its old alert goes | Read |
| **5.00 returned of 25.00 with a 2.00 tip (A2406)** | Owes 5.00. The card can take back up to 20.00, and the tip 2.00 | Run |
| **27.00 returned of 25.00 plus a 2.00 tip** | 25.00 for the receipt, 2.00 for the tip. Correct the receipt: −25.00 | Read |
| **The receipt is already fully refunded, then the tip comes back** | Stored and flagged. Nothing is owed, so there is nothing to correct or pay: a manager marks it handled | Read |
| **Money given twice:** 7.80 in cash, receipt corrected, then 26.70 found | **26.70 still to pay.** The existing alert "refunded more than was paid" also shows, for 5.60. Correct stops at the 21.10 left on the receipt | Money run, limit read |
| **Found, the guest pays again, then somebody opens it** | Nothing is owed. The flag went down when they paid. Correct is refused, 0 records | Reader ran main: it files a second time today. The limit is new |
| **Two refunds of 8.00 on one receipt, one corrected** | That one's flag goes down. The other stays, with 8.00 owed | Read |
| **Found, then a smaller cash refund** | An ordinary refund: 2.20 goes out, 26.70 stays to pay, the flag stays | Money run |
| **Two equal refunds: 5.00 in the app at 14:00, our own 5.00 at 14:05 with its answer lost** | Skipped while ours waits. Recovery finds ours, as today. The next look stores the app's | Provider's half run by the reader |
| **Our own refund fails after the look** | The next daily look stores what is there | Read |
| **Waitron gave its own refund up as failed, but it did go out** | Stored as found and flagged. True: the money is back | Read |
| **A charge whose answer was lost, 5.00 of it already taken off** | Rule 1: not taken off again | Table run by the reader |
| **A payment that no Waitron bill holds** | Not stored. It stays in the Dashboard's Refund comparison, as today | Read |
| **A card charged on a separate terminal** | The same: Waitron does not know which of the provider's payments it was | Read |
| **The provider does not answer** | Daily check: tried again, as today. At the press: section 3 | Read |
| **The box could not store that day** (time not confirmed, not the main box) | Found by a later daily look, from the saved answer | Reader ran the loss on main |
| **The refund's day is over when Waitron finds it** | Reported on the day it is found, named with its own date (section 2A) | Run |
| **Refund on a later day than the payment** | Found: the list goes by the refund's day and names the payment | Seen in SumUp's test account |
| **How far back the provider's list goes** | SumUp's documentation gives no limit, neither for age nor for how often to ask. We ask for 30 days at most | Read |
| **A mirror box** | Stores nothing. It receives the rows with its copy | Read |
| **A bank dispute** | Not a refund in SumUp's list. Not covered | Read |

### After an emergency switch
- **The new box** finds what the old box's copy lacked, by its own daily check. The refund is flagged like any other.
- **The old box may have corrected that receipt.** Correct the receipt then shows, in red: "The old box may have already corrected this receipt. A second correction cannot be undone." (picture 3b). Only while that box's records are not back.
- **The old box's records come back with the same refund.** On main this clashes: the database refuses the second row (run), and the error is not one the return handles, so **the whole return would stop** (read). With the id left out it would count twice: kept −24.50 (run). PR 1 skips the old box's row:
  - when the provider's id is the same; or
  - when the old box's row has no provider id, because it was still waiting or was confirmed by hand, and it is of the same payment and the same amount.
- **Its correction is not lost.** It comes back as its own receipt and record (read). If the receipt then owes nothing, **our flag goes down**, and Correct has nothing left to correct. Without this, a second −7.80 could be filed (reader, run with 10.00).
- **Both boxes corrected it before the records came back.** A2409's alert "corrected twice" does not see this case, because it looks for a refund that the other box sent. PR 2 adds the found refund to its condition.
- **The old box found it, and nobody had decided.** Alerts do not travel with returned records. The payment check raises an alert for each found refund that no alert names, as A2409 does. If it was marked handled on the old box only, it is asked once more.

---

## 6. A deposit returned while its bill is still open

**The example, run on main.** A 71.50 bill with a 22.00 deposit paid by card. The provider returned the 22.00, and it is stored as found.

| Moment | What the box answers and the screens show |
|---|---|
| Bill open | Total 71.50, received 22.00, **to pay 49.50**. The payments list shows the 22.00 refund under the deposit, yet says "left 22.00" |
| The guest pays 49.50 in cash | Accepted. The receipt for 49.50 is issued, one record |
| The same answer | The bill is closed and **owes 22.00**. The Paid window does not name it: the till's own test says there is nothing more to pay |
| The table | It shows 22.00 to pay and stays open. Finish table would be refused (till's own function run, button not pressed) |
| Find a bill | Opening that closed bill answers **404** on main. PR 1 fixes that |
| The 22.00 paid later | Accepted. Owes 0.00, nothing more filed |

The money is not hidden, but the guest is asked for 22.00 too little and has gone before a screen says so.

**Decided by the watcher, 26 December, 12:56: A, count it.** "a refund found at the provider must make the till ask for the full 71.50 again".

| | **A. Count it (decided)** | **B. Accept it (turned down)** |
|---|---|---|
| Pay asks | **71.50** | 49.50 |
| Guest pays 71.50 | The bill closes. Receipt 49.50, the deposit's receipt still 22.00, 1 record, owes 0.00. Day: cash 71.50, card 22.00 less 22.00 returned, sales 71.50 | - |
| Guest pays 49.50 | The bill **stays open with 22.00 to pay**. Then 22.00 closes it, 1 record | It closes and owes 22.00 |
| The deposit's receipt is corrected first | 71.50 to pay, and the receipt is for 71.50 | The same |
| Size, in PR 1 | **35 to 50 product, 80 to 120 test lines** | 0 |

**How A works.** A trial of about 25 changed lines in three files gave column A's first three results (run):
1. `bill-advances.ts`: what is left of the deposit's payment is less by the found refund that nobody has corrected.
2. `bill-payment-settlement.ts`: the bill closes only when the guest has paid the receipt **and** the returned deposit. The part above the receipt is kept on the payment the way the day close already does (`excessPayments`, `held`).
3. `closed-bill-money.ts`: the closed bill counts that kept part.

Still to do beyond the trial: `paymentHolds` in `find-bill-bills.ts` has its own copy of the sum (3 to 5 lines, both uses). The day close was read, not run, with this.

**What A does not change:** what is filed. The receipt is 49.50 both ways. Eight existing suites on deposits, reopening and overpaid bills passed with the trial, 273 tests, none edited.

**The test the watcher asked for:** the flag stays while the deposit's bill is open, also after 49.50 has been paid.

---

## 7. The flag

- **It goes up** in the same transaction that stores the refund. One alert for each refund, also when two are on one receipt or on open bills.
- **It goes down** when one of these happens:
  1. Correct the receipt has corrected **the whole receipt part of that refund**.
  2. Correct the receipt, Pay, or the old box's returned records leave **nothing owed on the closed bill**.
  3. A manager presses **Mark handled** in Alerts.
- **It is tied to those events, not worked out from the balance.** An overpaid bill owes nothing from the start, and its flag must still stay up.
- **While the bill is open, only 1 and 3 take it down.** So a corrected deposit loses its flag although its bill is still to pay, and an uncorrected one keeps it.
- **A refund never takes it down,** by card or in cash.
- **7.80 corrected of 26.70:** 18.90 is still owed, so it stays "Not decided" until the 18.90 is paid or it is marked handled.
- **The opened bill lists every refund,** oldest first, with its time, way and person, and for this one the provider's name. Decided ones are in normal weight and this one is bold (lane P, `round-2/`).

**The tests that prove it,** in `apps/server/src/found-refunds.test.ts`:
- "a cash refund after the provider's one leaves the flag up": 28.90 bill, 26.70 found, 2.20 given in cash. The alert is still open, the row still says not decided, 26.70 is to pay. It must fail when ending the alert is moved into the refund path.
- "the flag stays while the deposit's bill is open": 22.00 found, 49.50 paid, still up. It must fail when "closed" is taken out of the rule.

---

## 8. What is filed, exactly when

| A person presses | Filed | Path |
|---|---|---|
| Nothing (found) | **Nothing** | - |
| Refund, the same amount already back | One correction | Today's refund, completed instead of sent |
| Correct the receipt | One correction (for a deposit on a closed bill, the pair in section 5) | `insertCorrection`, then `fileCorrectionAutomatically` |
| Pay | Nothing. A bill still open issues its own receipt as today | The till's own Pay |
| Mark handled | Nothing | - |

**Correct the receipt can file at most the smallest of three amounts,** read inside the transaction that files:
1. what came back;
2. what is left on the receipt;
3. **what the receipt still owes.** For the example that is 26.70, so nothing approved is lost.

**For a deposit, "still owes" is:**
- bill **closed**: what the whole bill still owes. The guest may have paid the 22.00 again on the bill, and the deposit's own receipt cannot see that;
- bill **open**: what the deposit's own receipt owes, 0.00 before and 22.00 after the refund is found (run).

- **No correction is filed without a press.** Storing a found refund calls neither `settleAfterTenderRefund` nor `issueAfterBillRefund`.
- **No check is skipped.** Telling `checkCorrectionOpenable` that money is already back turns off two of its checks today: "a correction is already open" and "this deposit was already taken off a final bill" (`invoice-corrections.ts:182-185`). PR 2 adds the money and still runs both.
- **One correction for each found refund.** The database holds that.
- **The golden huella test and the inmutabilidad test pass unedited.** No fiscal table, trigger or hash changes.
- **Why "count it only up to the correction" matters** (section 2): without it, a 26.70 refund on a 7.80 correction is refused with `sale.correction_amount_invalid`. With it, exactly −7.80 is filed (run).

---

## 9. The database

**It must change.** On main a card refund with no person is refused: `CHECK constraint failed: refunds_actor_ck` (run).

| Change | Why |
|---|---|
| `refunds_source_ck` and `refunds_actor_ck` allow "payment check" with no person: card, not hand-keyed, completed, **and with the provider's id** | The row itself. The "stored twice" rule passes over rows without an id, so this row may not lack one. All other refunds still need a person |
| The index `incidents_open_dedup` also looks at **`foundRefundId`, a name only the new alert uses** | Today it allows one open alert of a kind for each receipt, and **one for all open bills together**. A second found refund would have no flag. Four older alerts also name a refund, as `refundId`; they are not touched |

**No new column** (also not for the two dates, section 2A), **no new table, no trigger change.** Run with both changes: two alerts on one receipt and two on open bills stay open side by side, the same one is not raised twice, handling one leaves the others, and other kinds behave as before. `packages/core/src/incidents.test.ts` passed unedited (48).

The starting database is rebuilt, so **test venues are reset**. The watcher's order: #7258, then A2397 PR 2, then this one.

**Smaller things that do not work**
- **A waiter's or the owner's name on the row:** false.
- **The origin "customer":** the database allows it only on a receipt and without a tip, so not on an open bill.
- **No row, working it out from the saved daily answers** (`redesign.md`): then the figures do not count it, which the owner turned down at 11:09.
- **Two "reviewed" columns on the refund:** they work, but need a trigger change, a new route and a new button in Alerts. The alert has all three.

---

## 10. What Stripe needs

Stripe is not asked today: only SumUp has `lookupCompletedRefunds`, and Stripe's daily check reads charges, not refunds.
- **At the press:** Stripe's client already lists one payment's refunds (`packages/payments-stripe/src/refund.ts:107`). About 25 lines.
- **Daily and on demand:** `GET /v1/refunds` by date, up to 100 a page. Each refund names its payment (docs.stripe.com/api/refunds/list). About 45 lines.
- **Online payments** are stored under Stripe's checkout id, so it must be turned into the payment's id. The daily check already does this. About 30 lines.

About 100 product and 200 test lines. That is too much for PR 2, which files corrections, so it is in **PR 3, a committed part**. Until then a Stripe refund is not found, as today.

---

## 11. Pull requests

Order: #7258, A2397 PR 2, then PR 1. PR 2 and PR 3 can be built side by side after it. PR 2 also needs #7280. All touch refunds, so the owner lands them.

### PR 1. A refund made at the provider counts, is flagged, and can be paid

**Useful alone:** every figure is right, Refund never gives back what the provider already returned, and an alert says so. Staff can settle it: they open the bill and press **Pay**, or a manager marks it handled. Correct the receipt comes with PR 2, and until then the opened refund shows only Pay. **The alert's last sentence, "Settle it in Find a bill on a till", waits for PR 2** as well, so it never promises a choice that is not there.

| Task | Test first | Files |
|---|---|---|
| **1. Database** | A card refund with no person is stored; the same in cash, not completed, or without the provider's id is refused. Two found refunds on one receipt have two open alerts. An older alert that names a refund behaves as before | `packages/db/src/schema/refunds.ts`, `incidents.ts`, starting database, `packages/core/src/incidents.ts` |
| **2. Find and store** | **The two dates: the provider's time in `payment_refunds.created_at`, the box's own in `refunds`. Found on 1 January for 31 December: 31 December's daily report, December's VAT and workbook are unchanged, 1 January has −26.70. The provider's clock ahead of ours: our time. A zero bill closed at the day's end stays in its day's count.** Each rule of section 3. An id in `payment_refunds` only (25.00, 5.00, 20.00 kept). Ours waiting: skipped. Two equal ones: the app's is stored. Two looks at once: one row. Tip after receipt. More than paid: refused, nothing stored. No bill: nothing. The example's figures. The two queue cases (10.00, and 26.70 + 2.20). The deposit on a closed bill. **The cash refund that leaves the flag up.** 0 records filed in each | new `found-refunds.ts`, `payments-resolution-routes.ts`, `closed-bill-money.ts`, `bill-refund-alerts.ts`, `errors.ts` |
| **3. Daily look, over 30 days** | Stored once over two runs. **Gate shut on day 1, open on day 2: stored once. Our own refund fails after the look: found by the next.** Mirror box: nothing. One payment that cannot be stored does not stop the others. A found row with no alert gets one | `reconcile-duty.ts`, `boot.ts`, new `payment-check-duties.ts` |
| **4. One look before any refund** | On each way in, by card and in cash. Same amount: nothing sent, drawer shut, one correction, no flag, **the operation date from the provider, the reported date of the press, the correction issued today with the sale's day**. Waitron's own refund: both dates equal. 5.00 of 25.00: stored, nothing sent, `give_back.changed`, then "up to 20.00". The daily look stores it a moment before the press: not counted twice. No answer: nothing sent to a card; cash goes out. The four limits #7240 left open, 3.00 of 10.00 first | new `look-before-refund.ts`, `tender-refund-sends.ts`, the four refund routes, `packages/payments/src/provider.ts`, `packages/payments-sumup/src/provider.ts` |
| **5. Pay, and the flag's end** | A closed bill that owes opens for Pay, also while its table is open (404 today); one that owes nothing is still refused. Paying all: flag down, nothing filed. Paying part: flag up. Two found refunds: both down only when nothing is owed. An overpaid open bill keeps its flag | `find-bill-bills.ts`, `find-bill-api.ts`, `bill-payments.ts`, `found-refunds.ts` |
| **6. The old marks go; the old box's row** | The existing "already refunded" tests stay, with a stored row behind them and the provider's name in the sentence. The old box returns the same refund: the return finishes, counted once; **the same when its row was still waiting, and when it was confirmed by hand. Its correction leaves nothing owed: flag down** | `closed-bill-money.ts`, `bill-refund-alerts.ts`, `tender-refund-recovery.ts`, `packages/fiscal-verifactu/src/handover-return.ts` and a new file beside it, till strings |
| **7. Find a bill and Alerts** | Badge "SumUp refund" and "Not decided" while the alert is open, "Refund" after. **It shows the operation date, and the day filter finds it under either day.** The row opens the receipt, with every refund listed, each with its operation date, and "Pay €26.70". The alert in every language the Dashboard has, with Mark handled. A made-up second provider's name shows everywhere | `find-bill-transactions.ts`, `find-bill-types.ts`, `bill-balance.ts`, till Find a bill and receipt, Dashboard alert words |
| **8. The deposit on an open bill** | 71.50 asked. 71.50 paid at once, and 49.50 then 22.00: 1 record, owes 0.00. **The flag stays while the bill is open.** Find a bill's row says the same amount as the bill. A day close with it | `bill-advances.ts`, `bill-payment-settlement.ts`, `closed-bill-money.ts`, `find-bill-bills.ts` |

**Files near their size limit:** `boot.ts` has 4 lines left, `handover-return.ts` 4, `give-back-dialog.ts` 0, `found-bill-opening.ts` and `till-ticket-view.ts` 13. So the new code goes in new files, and the block of daily checks moves out of `boot.ts`.

**How the size moved:** 560 to 730 in the second version, with the deposit. The two dates add about 20 to 30 product and 50 to 80 test lines: the time passed to `recordRefund`, the date shown, the day filter. The reports themselves need no line. **The rebuilt starting database is not in these counts.**

```
Land-check:
product: 580-760
tests: 1300-1830
files:
- apps/server/src/**
- apps/till/src/**
- apps/dashboard/src/**
- packages/core/src/**
- packages/db/**
- packages/fiscal-verifactu/src/**
- packages/payments/src/**
- packages/payments-sumup/src/**
- packages/ui/src/**
- scripts/**
- docs/**
```

### PR 2. Correct the receipt

| Task | Test first | Files |
|---|---|---|
| **1. The box's half** | 25.00 whole: one −25.00, flag down. 7.80 of 26.70: one −7.80, 18.90 owed, flag up. By dishes and by amount. More than came back: refused. **The old box's −7.80 came back: refused, 0 more filed. The guest paid 10.00 again: refused, 0 more filed.** Two refunds of 8.00, one corrected: its flag down, the other up. Pressed twice: one correction. **A correction already open, and a deposit already taken off a final bill: still refused.** The same right as Refund. A full invoice. A deposit: open bill (flag down, 71.50 to pay), closed bill, closed and paid again (refused). Golden huella and inmutabilidad unedited | new `found-refund-correction.ts`, `invoice-correction-legs.ts`, `invoice-correction-api.ts`, `invoice-corrections.ts` |
| **2. The old box** | The red sentence shows only while that box's records are missing. Both boxes corrected: one alert | `corrected-elsewhere.ts` and `opened-without-handover.ts` from the built branch, `taken-over-correction.ts` |
| **3. The reports name the date** | Workbook: 7.80 of 26.70 corrected, one row with 18.90 left to correct; the operation date in its own column. Daily report, on the Dashboard and as text: a refund of 31 December reported on 1 January is named with its date, provider and order; one of the same business day is not; with the day starting at 05:00, 02:00 is still the same day | `accountant-export.ts`, `daily-sales-figures.ts`, `daily-report-text.ts`, `report-api.ts`, `dashboard-sales-screen.ts` and a new widget, words |
| **4. The till's screens** | Pictures 2, 3, 3b and 3c, in both themes, phone and wide. Whole: asks only why. Part: dishes or amount, up to the limit in section 8, no refund method. "Invoice" for a full invoice, with its delivery line. The alert gets its last sentence | new widget beside `give-back-dialog.ts`, receipt foot, strings, Dashboard alert words |
| **5. The staff guide** | Existing guide checks | every guide language, `apps/server/src/guide/` |

Task 3 is 60 to 80 product and 90 to 130 test lines of this. Until PR 2, the daily report shows the −26.70 on "Payment check" without its date; the bill and the alert do say it. `dashboard-sales-screen.ts` is 988 lines long, so the new lines go in a widget of their own, as the outside payments did.

```
Land-check:
product: 380-530
tests: 770-1130
files:
- apps/server/src/**
- apps/till/src/**
- apps/dashboard/src/**
- packages/fiscal/src/**
- packages/fiscal-verifactu/**
- packages/ui/src/**
- docs/**
```

### PR 3. Check now, and Stripe

| Task | Test first | Files |
|---|---|---|
| **1. The provider's recent refunds, on demand** | SumUp's last two days in one answer; a failed page is a failure, not "nothing new" | `packages/payments/src/reconcile.ts`, `packages/payments-sumup/src/reconciler.ts` |
| **2. The button** | "Check for new refunds", as drawn in lane P's `round-2/`. Found, nothing new, "Checking…", no answer (names the provider). Two providers, one silent: what the other found, and the red box. Any other failure: "Request unsuccessful, please try again." No connected provider: no button. Any waiter who can open Find a bill. Two tills at once: stored once | `find-bill-api.ts`, new till widget, strings |
| **3. Stripe** | One payment's refunds. The dated list over two pages. An online payment by its checkout id. A failed or cancelled refund is not counted. The example, with Stripe | `packages/payments-stripe/src/**` |

**The button's name.** The owner approved the button and its place as drawn, and wants it to cover payments too (26 December, 13:36). It keeps the name **"Check for new refunds"** in this pull request, because that is all it finds. It becomes **"Check for new transactions"** when A2459 also brings in payments. A2459 is an item of its own after this one and is not planned here.

**Built so that A2459 adds to it and rewrites nothing:**
- One route and one press ask each connected provider once. The answer names what was found by kind: `refunds` now, with room for a second list beside it. No empty list or unused word is added now.
- Each provider's answer or silence, "Checking…", the red box and "Request unsuccessful" belong to the look, not to refunds.
- The group "Found just now" draws rows it is given with `findBillRow`, whatever their kind.
- Only the button's name and "No new refunds." say refunds, and each is one string.

```
Land-check:
product: 230-340
tests: 450-700
files:
- apps/server/src/**
- apps/till/src/**
- packages/payments/src/**
- packages/payments-sumup/src/**
- packages/payments-stripe/src/**
- docs/**
```

**Checks in every PR:** the named tests, then the whole server payment, refund and correction suites, because the refund's meaning changes. Each new condition is taken out once to see its test fail.

---

## 12. What is left out, and what is asked

| Left out | What the venue loses |
|---|---|
| Correcting a second part from the same refund | A person who corrects 7.80 of 26.70 by mistake can never correct the other 18.90 from it. Pay or Mark handled remain |
| "Nobody paid and nobody will" on the till | A manager marks it handled in Alerts |
| Two found refunds on one receipt in one press | Two presses, two corrections |
| Deciding on the Dashboard | It waits for A2313, as `redesign.md` says |
| Cards charged on a separate terminal; bank disputes | They stay in Refund comparison, or are not covered, as today |

**Design rule change** lines for lane P: the badge with the provider's name; the titles "Receipt corrected" and "Invoice corrected"; the provider's line in the normal text colour; the old-box sentence's place; and the three lines in `round-2/builder-notes.md`.

**For lane P to change:**
- **The alert's middle sentence,** "This box has no record of that refund.", is no longer true. Take it out.
- **Picture 4 means something else now.** The owner approved one press that corrects 25.00. Now it is Refund 20.00, then Correct 5.00: two presses and two corrective receipts. It follows from his 11:09 words, but **show it to him with round 2**. The title should say 20.00.
- **Every sentence** needs the provider's name as a gap, in every language.
- **Mark handled** is not on the till, so a waiter cannot take the flag down without paying or correcting. That is as approved.

**Answered**
- **Which day counts a refund found later** (owner, 13:34): two dates, section 2A.
- **A returned deposit on an open bill** (watcher, 12:56): counted, section 6.
- **Resetting test venues** (watcher, 11:50): after A2397 PR 2, section 9.
- **The button's name** (owner, 13:36): PR 3.

**Question**

1. **Watcher: may a day count as "written" when it ends?** Nothing in the code stores that a report was written, and a venue without emailed reports has no trace of it. **Recommended: yes.** It differs from your words only in the minute to an hour between a day's end and its email. It holds nothing up: the other way is one condition where the row is stored.

---

## 13. The second reader's findings

No finding was wrong. Finding 6, which was read, is now run.

| Finding | What the plan now says | Section |
|---|---|---|
| **1.** The same money corrected twice | Correct is also limited to what the receipt still owes, with its own rule for a deposit. The old box's returned correction takes the flag down. Both examples are tests, 0 more filed | 5, 7, 8; PR 1 task 6, PR 2 task 1 |
| **2.** A refund skipped once is missed for good | Each daily run goes through the saved answers of the last 30 days. Both tests | 3; PR 1 task 3 |
| **3.** Two equal refunds | A payment with our own refund waiting is skipped this time. For completed ones, ours is the one not there before we sent. Ids are read again when storing. The look and the press at the same moment has a test | 3; PR 1 tasks 2 and 4 |
| **4.** Taken off twice through `payment_refunds` | An id in either table is left out; only received payments. The 25.00 example is a test | 3; PR 1 task 2 |
| **5.** PR 1 flags what staff cannot settle | Pay on a closed bill that owes, and the flag's end, are in PR 1. The alert's last sentence waits for PR 2 | 11, PR 1 task 5 |
| **6.** Deposit on an open bill | Run: the reader is right. "No money is lost" is out. Decided: it is counted | 6; PR 1 task 8 |
| **7.** When the flag goes down | That refund's whole receipt part corrected, or nothing owed on the closed bill after Correct, Pay or returned records | 7 |
| **8.** One refund, two dates | One rule for both ways of finding it. The owner then chose two dates: the provider's for the bill, the day it entered Waitron for the reports, so no past day or month changes | 2A |
| **9.** Old box's refund without an id | Matched by payment and amount. Still waiting and confirmed by hand are both tests | 5; PR 1 task 6 |
| **10.** Keep the database change narrow | The row must have the provider's id. The index looks only at the new alert's own name for the refund | 9; PR 1 task 1 |
| **11.** Three pieces not named | `refuseUnseenRefunds` used, the checks of `acceptRefundEvidence` shared, `subtractUnmatchedProviderReturns` stays | 1, 3 |
| **12.** Two checks skipped | Both still run. The −22.00 goes on the deposit's own receipt, and the bill's receipt gets a 0.00 correction | 5, 8; PR 2 task 1 |
| **13.** Picture 4 | To be shown to the owner with round 2 | 12 |
| **14.** A wrong part cannot be put right | In the list of what is left out | 12 |
| **Cut:** join tasks 4 and 5 | One look before any refund, for four ways in | 3; PR 1 task 4 |
| **Cut:** rule 2 shrinks | "Skip while ours is waiting"; rule 3 is what is left for completed ones | 3 |
| **Size:** the starting database | Said not to be in the counts | 11 |

One thing I found myself: a booking's payment cannot have a provider refund, so that row of section 5 is corrected.

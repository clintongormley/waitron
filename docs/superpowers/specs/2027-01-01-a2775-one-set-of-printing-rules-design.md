# A2775: one set of rules for everything that prints

2027-01-01. The owner reviewed how a receipt or full invoice reaches the guest on the logic map the same day, answered **"Do it"** to every
suggestion there, and settled the printing rules in chat.

## The rules

They cover receipts, full invoices, their corrections and everything the kitchen prints.

1. **The box can't connect to the printer:** nothing was sent. Keep trying, about once a minute, until the printer is back.
2. **It was sent, and nothing confirms that it printed:** stop. The box never sends it again by itself. Staff print it again.
   This is a printer that stops partway, and a print agent that says nothing for a minute.

The owner's words: "if we don't get confirmation of a print (even if we can't tell if it has actually been printed) then we wait for the staff to
reprint"; "if we can't connect, then we keep trying"; "we abandon the 5 tries and for a day retries". Why: what is sent goes into the printer's
memory, so putting paper in prints every copy. "we could end up with 5 burgers instead of one".

**This replaces the owner's answer earlier the same day**, "The agent says nothing for a minute -> print again", which the backlog entry and A2774 quote.

Also decided:

- One record for each paper: its row in the print queue.
- After an unconfirmed print, or an email that may have arrived, the next paper is the original, for both (7 October and 30 December: "No, stay with
  the original"). A guest can hold two originals.
- An email still on its way, and staff print: a DUPLICADO. Today the box refuses.
- Alerts within minutes: "Printer failures need to be sorted out immediately". Never after a day.
- A new button, **Mark printed**, for paper that did come out.
- "I handed the original to the customer" goes.

The cash drawer is unchanged. It is never opened twice.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/receipts/` on the owner's Mac. `found/{printing,server,corrections,screens}.json` list 180 places, each
with what happens to it. Below, `server D3` is `dangers[3]` and `server F1` is `faults[1]` in that file. Lines are as of 31ee54e83c.

Four readers wrote them. **They ran nothing**, and they wrote before rule 2 was settled: where they say "print again", read "stop". Their `JOB` is
the one record. The builder opens every place again and says in the pull request what turned out to differ. Where this says "run", it was:
`probe-three-moments.test.ts`, to copy into `apps/server/src`.

- PROBE2: a printer that stops partway makes the box send a receipt again after 5 seconds. It stops a full invoice at once.
- PROBE3: twelve silent minutes, and the box hands the same receipt out twelve times with no tries counted.
- PROBE4: a "not delivered" mark under `reissue-credit:` or `replacement:` makes the guest's first paper a DUPLICADO.

No real printer was used. What a printer does with an empty roll is read from the transport code.

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is no fault and nothing to fix.
- Never delete the only check on an incoming request.
- **At no point between two pull requests may an invoice print two originals by itself, or a paper that never printed lose its alert.**
- User guides change with the behaviour, in every language.

## 1. Two faults that stand alone

- **First paper marked DUPLICADO** (corrections F0, PROBE4). "Went out no way" is written under six kinds of request key, and `owesFirstPaper` looks for
  one. Recognise the mark by what it is: a receipt-medium row that failed and names no print job. The special branches in
  `/api/transactions/:saleId/reprint` should then go.
- **An older failed email hides a newer print** (screens F2, server D2). `deliveryStatus` always lists an untracked print last. Put prints and emails in one
  list, newest first, with the print job's id as the entry's id.

## 2. The agent says "still sending"

Before part 3, or an empty USB printer looks like a silent agent: `UsbTransport` has no time limit, so the write blocks until there is paper.

- While a send is open, the agent tells the box every 20 seconds, as it does for an A4 page (`PAGE_RENEW_INTERVAL_MS`). One way of doing it for both.
- A silent minute then means that the agent stopped or lost the box.
- A late "it printed" counts, if nothing newer was printed for that document. A2774 part 3 (#8262) makes the agent repeat it.
- After A2774 part 2, which sends to several printers at once: the agent never starts a printout that it still has open.

## 3. The two rules in the queue

`packages/printing/src/runtime.ts` and its readers. Kitchen paper already follows rule 1 (A2541), so this makes its rule the only one.

- Can't connect (`could_not_connect`, `connection_refused`, an absent USB or Bluetooth printer): the printout stays `queued` with its next try, after 5, 15
  and 30 seconds and then every minute. No limit, and no end at 24 hours.
- Anything else, and a claim nobody renewed for a minute: `failed`, for good. `failed` then always means ended.
- Gone: `MAX_DELIVERY_ATTEMPTS` and its "failed, but will be tried again" branches (about 20 product files), `kitchenPaper`'s special retry,
  `startFreshRounds`, `givenUpOriginals`, `automaticRound`, `exhaustedReceipt`.
- **Kept:** `printOwedTickets`, which prints one that was never queued; the day close ending old kitchen paper; the order of printouts at one printer.
- A printout whose agent never comes back can be moved, printed elsewhere or emailed after the minute (printing D0, server D0). Today a receipt is stuck there.
- The till's **Kitchen ticket not printed** shows at once for an unconfirmed ticket, and after two minutes for one that can't connect, as now. An unconfirmed
  ticket no longer prints again by itself, so this warning is how the kitchen finds out. **Land part 4 in the same release.**
- After an emergency switch, a printout that was being sent becomes unconfirmed on the new box. It is not printed again.

## 4. Print them all, and Mark printed

**Print all N on…** exists: Dashboard, **Print queue** (`print-jobs/move-stuck`, `print-job-move.ts`). It refuses the same printer, and is offered only while
the printer can't be reached.

- Offer it for every unconfirmed printout, until each has printed, been printed again or been marked. List the same printer first.
- Nothing is sent twice by pressing it twice.

**Mark printed** is new. Nothing today tells the box that a paper came out.

- On an unconfirmed printout in **Print queue**, for one and for all listed, and beside **Reprint** in the till's **Kitchen ticket not printed**. For a receipt or an
  invoice, also where the till says that it may not have printed.
- It makes the printout `done`, with who and when. Its alert goes, and the next paper of a receipt or invoice is a DUPLICADO.
- Only for an unconfirmed printout: not for one that is waiting, or being sent. A second press changes nothing.
- Use `handed_over_by` and `handed_over_at` for who and when, renamed, since part 7 removes their only use.
- Who may press it: whoever may reprint there today.

**For the owner before landing:** pictures of both, at phone width too, drawn from the current Print queue and till screens.

## 5. One record for each paper

No `invoice_deliveries` row for anything that prints on receipt paper. A full invoice is queued, handed out, reported, moved and read as a receipt is.

The table keeps emails, the "went out no way" mark, and papers an old box brought back (`returned-papers.ts`, corrections D2). A4 waits for part 10.

**`reserveInvoiceDelivery` is the only thing that stops two originals today. One check replaces it before it goes:** has the original gone out, is it on its
way, or neither? It reads prints, emails and A4 pages, for every kind of document, inside the same transaction. Today this is asked in about ten ways
(`found/server.json`, `same_question_twice`).

What goes wrong otherwise, each needing a test:

- Two presses queue two originals: Reprint of an R1 or R4, or closing a reopened bill with Print (printing D1, corrections D1).
- An original prints beside an A4 original (server D3), or beside an email on its way, which should give a DUPLICADO (printing D2).
- A correction waiting to print is listed as not delivered: `bill-reopen-close.ts:422` and two others only ask whether a row exists (corrections D0).
- "Bill closed. Nothing changed." after a new invoice was filed: `bill_reopenings` must name the document the close filed (corrections D3).
- A DUPLICADO is the only paper: `reprintsAsOriginal` leaves full invoices out (server D4).
- **Change customer** says "is printing" for ever, when a print has no id (screens D3).

Who asked for an invoice's first print is no longer shown in Orders; the owner accepted that. Who asked for each copy is, from `receipt_reprints`, written in the
one place that queues a copy (server F2). An order number prints on the invoice itself, as on a receipt.

Check first: `page-print-api.ts:249` uses `claim_token_hash`, which A2774 part 5 deletes.

**Columns and a table's rules change, so test venues are reset.** Make every schema change of parts 4 to 7 here, and share A2774's reset if it has not landed.

## 6. One Print and one Email

One **Print** for each way of naming a document (a bill, a document in Bills, a row in Orders) in place of separate paths for receipts and invoices
(`found/server.json`, `routes`). It asks part 5's question:

- on its way to a printer: say so, and offer to move it. No copy until the first paper is out;
- gone out, or an email on its way: a DUPLICADO;
- neither: the original.

It also sends earlier documents still owed, which Print of an invoice leaves out today (server F1). **Email** works from Bills for any document (server F3). A4 and
invoice printers are still offered for full invoices only.

The printer's name, and the reason when there is none, show for both (screens F5, F6).

## 7. Three rules that go

- **"I handed the original to the customer"** and its route. If it printed, it is delivered. Today Bills says "Full invoice not delivered" until it is pressed (screens F0). (2027-01-01: A2764 removed both. The two columns stay for **Mark printed**, and a person's own data download still reads them.)
- **Retry original hidden** when the printer staff picked is no longer on the till's list: `receiptPrinterWithdrawn`, `printer_chosen`.
- **DUPLICADO after an email that may have arrived**, for receipts. It is the original, as for invoices.

## 8. Alerts within minutes

One rule for both, in place of `undeliveredCandidates`' two queries:

- unconfirmed: at once;
- can't connect: after two minutes (`JOBS_WAITING_MS`);
- never queued, because its device can't print: after five minutes, in place of `missedReceipts`' 24 hours. Five is this spec's number. It must not fire
  while staff are still choosing print or email on **Paid**.

The alert goes when it prints, is emailed or is marked. "It has not been emailed or printed" is untrue for an unconfirmed print (printing F3): say that
it may not have printed.

## 9. A correction goes the way the first one went

Three pieces of code decide this (`found/corrections.json`, `reasons`): `readWayOf` for invoices, `correctiveReceiptEmail` with `replacementPrinter` for receipts, and
`readCloseDelivery` for a reopened bill. One reader and one sender take their place:

- the way the first one went out; if that isn't possible, print it; if it can't print, list it as not delivered;
- where staff can choose today, they still can.

A guest who got a receipt by email now gets its correction by email. Today it prints when staff are at the till.

**Keep:** the correction of a cancelled collection never prints, and a correction for another customer is never emailed to the first one's address. Both
have reasons in the code.

## 10. A4 pages

Their rule is already rule 2. Delete their second record too, and keep trying when an A4 printer can't be reached. A page held for paper is not silent: the agent
says so every 20 seconds. Last, and by itself.

## Not included

- Asking receipt printers whether they have paper. A short receipt sent to an empty printer fits in its memory and is recorded as printed. That stays true.
- "Print all" on the till. Staff there have **Reprint** for each bill.

## Who lands it

Parts 1, 4, 5, 6, 7 and 10 decide which paper is the original, so **the gate will call them fiscal and the owner lands them**. Nothing filed with the tax
agency changes. The adviser has not confirmed that a guest may hold two originals (R1 and Q44 in `docs/compliance/asesor-questions.md`).

## Order

1. Then 2, 3 and 4, close together. Then 5, 6 and 7. Then 8, 9 and 10. Part 2 after A2774 parts 2 and 3; part 5 after A2774 parts 4 to 7.

Put each merged commit in the watcher's done note. The logic map counts code as simplified from those commits.

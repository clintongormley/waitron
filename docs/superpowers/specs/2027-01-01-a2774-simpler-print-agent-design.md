# A2774: a simpler print agent, and four faults in printing

2027-01-01. The owner reviewed the print agent's requests on the logic map the same day, and answered **"Do it"** to all nine
suggestions there (the page's `marks`), then "done" in chat.

The print agent is the program that sends paper to the printers: `packages/print-agent` (the loop) and `apps/print-agent` (USB,
Bluetooth, network and A4 printing, and its setup page). The box's side is `packages/printing` and the `print-*`, `page-print-*` and
`invoice-*` files in `apps/server/src`.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/print-agent/` on the owner's Mac: `box.json`, `agent.json`, and three probes.
Below, `box[3]` is the entry at index 3, counting from 0. Lines are as of f44d3c690a.

Two readers read every file above in full. **They ran nothing**, so what comes from them is a proposal: the builder opens every copy and
its callers again, and drops what turns out to differ, saying so in the pull request. Where this says "run", it was.

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour the owner chose to remove, named below.
- A fault gets a failing test first. If that test passes, there is no fault and nothing to fix.
- **Checks on requests stay** (owner, the same day): section 6 of the [A2763 design](2027-01-01-a2763-menu-code-tidy-up-design.md). The
  one check that goes is the secret in part 5, where two others already settle the same thing.
- A merge that needs a flag for each caller is not worth it.
- `packages/print-agent` stays free of device code, and keeps what a host without Linux devices needs: a phone agent is planned
  ([printers](../../backlog/printers.md)).
- Box and agent ship in one image, so a change to what they say to each other changes both sides in one pull request.
- No screen changes, except where part 6 says so. Say the product lines before and after.

## 1. Fault: an agent on another computer can't connect

`agent[0]`. The Dashboard says to open the agent's setup page and type the box's address. `bin.ts:16` builds the code that fetches the
box's own certificate once, at start, from the container's setting alone. With no setting, `server-ca.ts:89` hands back plain
`fetch`, so a box with its own certificate fails the security check for ever, and no pairing request appears. A restart doesn't help.

Run (`probe-typed-address.test.ts`): the same address, a test server with its own certificate. From the setting it asked for the certificate
and got through; from the setup page it never asked. Not tried on a real box.

Work the certificate's address out from the server the agent is using when it makes a request, so both ways share one path. Keep what
`server-ca.test.ts` pins: an http address asks for nothing, and only an answer changes which authority is saved. A box's own agent
still asks over loopback. `agent[11]` (one reader for a web address) goes with it.

## 2. Fault: one printer that is off holds up the others

Not in the JSON files. The agent waits for each send before it asks for more work (`agent.ts:894`).

Run (`probe-agent.test.ts`): a network printer that doesn't answer, then a ticket for another printer. The ticket waited the 5-second limit. Read,
not run: a Bluetooth printer can take about 25 seconds. A kitchen ticket retries about once a minute until its printer is back.

- Send to different printers at the same time; to one printer, one printout at a time, in order.
- The box already refuses a second A4 page for a printer that has one out, and a second kitchen ticket. Prefer making that one rule for
  every document over a queue inside the agent: a printout waiting in the agent would use up its 60-second limit there.
- A drawer never opens twice, and doesn't open later than today.
- Stopping, a setup reset and a switch to another box behave as today with a send still out.

**1 January 2027, part 2.** The watcher cleared the [parallel printing plan](../plans/2027-01-01-i-a2774-parallel.md)
at 18:09. In `runtime.race.test.ts`, the second agent waits for the first report before taking the next job on
the same printer. The two agents still deliver eight distinct jobs. In `runtime.test.ts`, the live and expired
claims are on different printers. The live claim blocks the next job on its printer while the other can proceed.
The agent lists printers still in use even past 60 seconds. Another agent can still take over after 60 seconds.
Part 2 adds no resend on silence.

## 3. Fault: "it printed" is sent once, then dropped

`agent[1]`. If the box doesn't answer within 3 seconds, a receipt's or ticket's report is dropped; an A4 page's is kept and sent again. After 60
seconds the ticket is handed out again and prints twice.

Run (`probe-agent.test.ts`): the first report lost, five rounds. The ticket's was sent once, the A4 page's twice.

**1 January, part 3.** Before each pull for tickets and receipts, the agent retries the reports already on its list.
An A4 report lost during that pull waits for the next pull. The separate A4 claim loop can ask for pages meanwhile.
A setup reset clears the list. The agent keeps reports in memory for up to 120 seconds from the pull or the latest successful A4 claim or
renewal. When the box hands out the same job again, the agent drops the earlier report. A lost report can still
mean a second printout if the box hands the job out again.

## 4. Fault: a full invoice waits after the clock is put back

**As built, 1 January 2027, [#8239](https://github.com/clintongormley/waitron/pull/8239).**
After a five-minute step back, the old check skipped a queued full invoice until the clock caught up.
Receipt rolls and office printers now take queued invoices on the next eligible poll. The creation time
still orders the jobs. Only the invoice adapter can claim a receipt linked to a queued delivery.
A claim can still lapse after a clock change. Email keeps its retry schedule.

The unclaimed A4 alert uses the same two-minute interval on either side of the request time.
An alert read can start just before an invoice is saved. A difference of milliseconds must not raise
a warning. If the timestamp is at least two minutes ahead, the alert uses the current time. As the
clock catches up the warning can clear and return, without delaying printing.

See the rollback cases in `invoice-delivery.test.ts` and `invoice-page-print.test.ts`, the overlapping
claims in `page-test-page.test.ts` and the two-minute boundaries in `alert-sources.invoice-delivery.test.ts`.

## 5. Delete the second secret on each invoice

1 January 2027 · [Parts 5 and 6](../plans/2027-01-01-a2774-office-queue.md) share one test venue reset. The box checks the signed-in agent against the job’s stored holder. The delivery still determines whether invoice details must stay out of agent diagnostics.

`box[0]`, with `box[1]`. About 115 lines. An invoice's printout is handed out once: claiming it needs its delivery to be waiting, and a search
found no code that puts one back to waiting; printing again makes a new printout. So its id and the signed-in agent already name the claim.

- One shape for a claim: the printout's id and the agent. Receipts and tickets already work this way.
- Gone: the token in both directions, `claim_token_hash`, `readInvoicePrintClaim`, `readPageClaim`'s token, `tokenHash` where only
  this uses it.
- **Kept, with a test for each:** another agent's report is refused; a report for a printout that isn't out is refused; a late "it printed"
  still counts for an invoice. A failed test page stays Failed and keeps its original reason.
- A column goes, so **test venues are reset**.

## 6. Make an A4 test page an ordinary printout

1 January 2027 · The watcher cleared keeping the last result at 15:41 and specified Failed with its reason for an unfinished sample at 16:14. A waiting page has no five-minute limit. A claimed page uses the invoice claim timeout. Invoices keep their Uncertain outcome.

Before this change, `page-test-pages.ts` kept A4 test pages in memory, with its own waiting, handing out, time limit and report, and each of
the four A4 requests asked first whether it is one. A receipt printer's test page is a row in the print queue.

- An A4 test page becomes an `a4` row with no sale and no delivery. `print_jobs_a4_sale_ck` and `print_jobs_page_document_ck` change, so **test
  venues are reset: land it with part 5, for one reset**.
- A page waiting for paper still shows its reason on the printer.
- **For the owner before landing:** pictures of Print queue with a printed and a failed A4 test page, and the note under the printer, which
  stays. Use the words a receipt printer's test page has.

## 7. One rule when a printer is deleted while it prints

`box[9]`. If a manager deletes a printer while it prints a full invoice, the agent can still confirm that it printed.
On both receipt and A4 printers, confirmation makes the next copy a duplicate. If a newer delivery attempt already
exists, the old report only goes in the history. A late failure leaves the ended print job and its reason alone.
Ordinary receipts are covered separately in A2775.

Tests that pin the receipt printer's answer change. This decides which paper is the original, so **the gate will call it fiscal**.

## 8. Two small ones

- `box[10]` (included in parts 5 and 6, 1 January 2027): the box no longer remembers each A4 page's format. It reads the printer's own settings. An invoice sent just as its printer is added
  again with other settings may need printing again; the owner accepted that.
- `agent[2]`: the agent no longer checks that a Bluetooth printer is paired before each printout. A ticket sent seconds after unpairing may still
  print there; the owner accepted that.

## 9. Tidy up what nobody would notice

About 600 lines by the readers' estimate. `box[2]` to `[8]`, `[12]` to `[14]`; `agent[3]` to `[10]`, `[12]` to `[16]`.

- `box[4]` and `agent[4]` first: they run thousands of times a day in every venue. The first answer says whether an A4 page is waiting, and the
  agent asks for one only then.
- `box[5]` runs inside a payment that chooses a full invoice: start that pull request's note with `Sale-path read changed:`.
- `box[2]` and `[3]` after `runAgentOnce` has gone (A2769 part 8).
- `agent[16]` proposes deleting `Host.status`; keep it if the phone agent would want it.

## Not included

- A4 receipts can be stored but nothing makes one (`box[15]`): planned, in the backlog.
- One set of rules for receipts and full invoices: A2775.
- What A2769 part 8 and #8216 (A2764) already do.

## Order

1, 3, then 2: all in the agent's loop, so one lane. 4, then 5 with 6, then 7 and 8: the box's side, another lane. 9 last, since the
others delete some of what it would tidy.

## When each part lands

Put its merged commit in the watcher's done note. The logic map counts code as simplified from those commits.

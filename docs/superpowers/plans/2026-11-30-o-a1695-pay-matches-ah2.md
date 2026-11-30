# A1695: the till's Pay screen matches frame `ah` 2 (lane O)

**For the reviewer:** check the three findings against the runs named under "How I checked"; that
the one code change leaves Split equally's starting count alone; that question 1 is put to the owner
fairly; and that nothing here changes money, how a card is charged, or when a receipt or invoice is
issued.

## Staff get

On a real phone or till, Pay already shows the teal **Charge €…** button and **Full invoice
instead**. Both were missing from lane F's pictures only because its test phone could not take a
card on a reader and its test venue had full invoices switched off, so neither needs a code change.
The one real difference is the **Guests – No line +** counter, which `ah` 2 does not draw. The owner
asked for that counter in October, so he decides whether it stays, goes, or becomes a quiet link
(question 1). New pictures at real-venue settings, beside `ah` 2, go to lane P and then the owner,
including what a venue with only separate card machines sees (question 2).

Sources: spec `2026-11-26-till-handheld-redesign-design.md` (Status line: pass 1 approved
26 Nov; §1, §7.2, §7.8, §7.11 "Pay", §8, §14, §14.5 "Pay"); frame `ah` 2 in `html/ah-light.html`,
`ah-dark.html`, `base.css`; lane F's pictures and `comparison.md` in
`~/waitron-campaign-f/receipts/till-redesign-1/pr-5b.2b/`, and its harness, read out of
`~/waitron-campaign-f/logs/run-20261130-084836.log` (lines 86 and 94); the fresh read
`~/waitron-campaign-o/receipts/a1695-plan-read.md`, each point checked again below. Lines are
`main` at `6bb28538c0` unless marked "lane F's branch" (`cb7f8f8515`).

## Should this exist?

1. **Need:** the owner saw lane F's Pay picture beside `ah` 2 and said "Land + queue Pay gaps to O"
   (picker, relayed by the watcher at 09:19, `~/waitron-campaign-f/questions.md:444`). "No stray
   guests counter" in the queue entry's title is the watcher's framing, not the owner's. Usable
   afterwards: pictures showing Charge and Full invoice instead already appear, and whatever the
   owner chooses for the counter. Still unavailable: the tip line and **Remove tip**, which come
   from the guest's tip screen (`ah` 1), not built. Simplest thing: no code for Charge or Full
   invoice; retake the pictures; ask the owner about the counter. Nothing extra is proposed.
2. **True size:** if the owner drops the counter, one condition in `apps/till/src/till-app.ts`
   (about 3 lines as formatted), 13 till tests rewritten in 4 files, and
   `docs/backlog/printers.md:463-468`. No guide change (below). No generated files, no server change.
   If he keeps it: no repository change. If he picks the quiet link: a small design step first
   (question 1, option C). Picture harness and pictures are not committed (root `CLAUDE.md` §6).
3. **Approval:** the owner's words are recorded only as the watcher's relay (`questions.md:444`;
   `~/waitron-campaign-o/queue.md:37`). Nobody has approved changing the counter. Lane O wrote this
   plan; the fresh read above is its only review so far; nobody has cleared it.

## How I checked

- **Run 1, Pay under several device settings** (full app in Chromium, Pay opened from a table's
  order; 7 passed): `~/waitron-campaign-o/receipts/a1695-plan/pay-settings-matrix.*`. Correction:
  the two rows named "venue has no reader provider" do not test that: the stubbed equipment gave the
  device a reader (`cardReader` came out `sumup_cloud`), so they say nothing about a till without a
  provider. The till's rule there is read, not run (`#cardReader`, `till-app.ts:12205-12208`).
- **Run 2, Pay from the Floor shortcut on lane F's branch**, in a throwaway worktree (2 passed):
  `…/a1695-plan/floor-pay-*`. Lane F's exact settings reproduce its picture: no Charge, no Full
  invoice instead, Other card machine, Guests "No line". Corrections: the log field `partyOpen`
  actually prints `invoiceChoiceOffered`; and the real-phone case changes the profile, the reader
  and full invoices together, so it does not isolate the full-invoice setting. That finding rests on
  the rule in code (finding 2) with the same table in both cases.
- **Run 3, the narrow change** (only `#billPayingAsksGuests`, 7 Pay test files: 13 failed, 1,453
  passed; Split equally's tests all pass): `…/a1695-plan/asks-guests-only-run.log`.
- **Run 4, the change the first draft proposed** (also dropping the table value of `.receiptGuests`;
  `till-app-handheld-pay.test.ts`: 5 failed): `…/a1695-plan/receipt-guests-binding-removed-run.log`.
- **Run 5, server, a printed bill paid with a different count** (probe appended to
  `receipt-guests.routes.test.ts`, then reverted): `…/a1695-plan/printed-bill-guests-server-run.log`.

## Finding 1: Charge — a setting of the test phone, no change

- Charge is drawn only when this device may charge a card on a reader: on a phone the profile's
  `integrated-card-payment` (`takesReaderCard`, `till-app.ts:11192`), on a till also a reader
  provider (`till-app.ts:12205-12208`); the condition is `bill-pay-dialog.ts:1142` and
  `quiet-pay.ts:182`. Lane F's phone had `take-orders`, `hand-over-orders`, `take-cash` and
  `hand-keyed-card-payment`, no `integrated-card-payment` (log line 94). Run 2 with it added shows
  Charge on the same Floor path.
- Right for a device: a device must not offer what its profile forbids (root `CLAUDE.md` §3). A
  cash-only phone shows Cash alone, plus **Other card machine** only if keyed cards are allowed
  (`bill-pay-dialog.ts:1163`; run 1).
- **Not covered by the spec:** a venue whose only card method is a separate card machine. Its Pay is
  lane F's picture: a big Cash button and card as the small link **Other card machine**. §7.2 says
  "Card and Cash are the two large buttons" and "Other card machine is a small link underneath"
  (owner: "make cash and card big, and other more hidden"), which assumes a reader. Question 2.

## Finding 2: Full invoice instead — a setting of the test venue, no change

- Offered when `fullInvoices` is on, the bill is not printed, and the table's party is open
  (`state/pay-invoice-choice.ts:91-95`, called at `till-app.ts:11294-11303`). O5b's other rules
  (hidden while busy, `pay-invoice-line.ts:28-35`; no Receipt instead over the limit,
  `state/pay-invoice-choice.ts:46-51`) are untouched.
- The box always sends `fullInvoices: true` (`apps/server/src/till-setup.ts:142`) and it is the
  till's only source (`till-app.ts:10676`). Lane F's fixture (`test/party-app-fixture.ts:191-206`)
  has none, so it was off. On lane F's branch the Floor shortcut runs Pay only once the table's party
  is open (`git show 0c12cfb7fe`, the `current()` check added to `#onOpenTable`).

## Finding 3: the guests counter — the owner's own request; his decision

- **What it is:** the number of diners the simplified receipt prints («4 comensales · por persona
  18,30 €»). The owner asked on 15 Oct for that line to be "optional and editable when printing"
  (`~/waitron-campaign-c/archive/questions-to-2026-10-23.md:3048`), asked to be asked again, and
  chose the field on the payment screen himself (`:3060`); he set the copy rule at `:3063`. A663
  Part 3b built it (#1827). No setting turns it on, and it is not a 15c move.
- **When it shows:** every whole-bill payment of a table bill that is not a full invoice, on a phone
  and a till (`#billPayingAsksGuests`, `till-app.ts:12064-12068`; `#guestsShown`,
  `bill-pay-dialog.ts:2192-2200`). It starts on the party's count only when the party has one bill
  (`state/receipt-guests.ts:5-7`, `packages/shared/src/guest-count.ts:15-17`); lane F's Table 4 had
  two bills, hence "No line".
- **It already does nothing on a printed bill.** Print the bill issues the receipt and records its
  count then (`working-order-invoice.ts:363` passes no choice); paying afterwards goes through
  `settleIssuedOrder` (`bill-payment-settlement.ts:317`), which never reads the count. Run 5: a bill
  of a party of 4, printed, then paid with 2: stored 4 before and after; the same payment on an
  unprinted bill stored 2. Pay still draws the counter on a printed bill today, so the number typed
  there is silently ignored. The owner should know this: it shrinks what dropping it loses.
- **A bill placed without a receipt number keeps its own counter.** It opens a different Pay
  (`till-table-order-screen.ts:5310-5311`, `presented-pay-dialog`, `till-app.ts:11983-11984`). This
  item does not change it either way, so after a drop that path still shows a counter; question 1
  asks whether it follows.
- **The spec:** `ah` 2 and §7.11's list of Pay's elements leave the counter out; nothing in the spec
  says it was retired. (§1's "guest counter reading 'No line'" is about the Counter screen, not table
  Pay.) So the frame and an explicit owner decision disagree, and only the owner settles it.
- **What reads it:** printing only (`readPrintedGuests`, `apps/server/src/receipt-print.ts:308`);
  a reissued receipt carries it forward. `rg -i 'guestcount|guest_count|receiptGuest'
  packages/fiscal-verifactu/src` finds nothing, so no filing reads it.
- **If Pay stops asking:** it sends no `guestCount` (`#guestsDetail`, `bill-pay-dialog.ts:1493-1495`),
  and the box records the party's own count at the moment of the sale (`saleReceiptFacts`,
  `apps/server/src/receipt-guests.ts:19-34`): the same number an untouched counter sends today
  (the fresh read ran the server's 88 guest-count tests, including "stores a party's 4 when the
  request sends no guests").

## The change, only if the owner chooses B (drop it)

1. **One condition:** `#billPayingAsksGuests` returns false for a table bill
   (`till-app.ts:12065-12066`). **Keep the `.receiptGuests` binding (`till-app.ts:11186`)**: Split
   equally starts its number of guests from it (`widgets/split-equally-pay.ts:28`, fed at
   `bill-pay-dialog.ts:1320`). Run 4 shows removing it breaks five tests in
   `till-app-handheld-pay.test.ts`, which **must pass unchanged**: "a declined card says so on the
   form, ends the run of shares, and stops the reads"; "a failed card says so on the form, ends the
   run of shares, and stops the reads"; "a card declined while the next guest's share is on Pay opens
   Split equally among every guest, offering no Charge"; "a card declined shows every guest still to
   pay, and Start shares among them all"; "a card declined, then Back, leaves Pay with no count, and
   Split equally starts again among every guest".
2. **Tests first: the 13 that run 3 fails**, rewritten to assert no counter on table Pay and no
   `guestCount` key in the request, keeping each test's other checks: 7 in
   `till-app-bill-payments.test.ts`, 2 in `till-app-table-service.test.ts`, 2 in
   `till-app-current-bill-pay.test.ts`, 2 in `till-app-pay-invoice.test.ts` (names in the run-3
   log). Counter, Find a bill and presented-bill cases stay. Delete the condition and watch them fail.
3. **Docs:** `docs/backlog/printers.md:463-468` says the count is "the number chosen on the payment
   screen"; it becomes the party's count when the sale is recorded, with the owner's date. No guide
   sentence: the code picks the count by itself, and nothing staff do changes on Pay.
4. The freed space stays empty, as `ah` 2's flexible gap above the foot. The rest already matches
   the frame and does not change: ways 56 tall, 10 px corners, 8 px apart, 12 px in (`.ways`,
   `.way`); "Full invoice instead" centred, bold 14 px, primary text (`.lnk`); foot buttons 52 tall,
   8 px apart, padding 10/16/24 (`.foot`, `.btn`). Run 2's preview draws the link about 5 px lower
   than the frame, from the 44 px tap height §14 requires; no change.

Covers table Pay on a phone, a phone sideways and a till, from the Floor and from the order. Counter
Pay already has no counter (`till-app.ts:12067`) and follows the same Charge and Full invoice rules.
Not covered: the presented-bill Pay (question 1), Pay in the order's column on a wide till (§8), the
tip line (`ah` 1).

## Pictures

Harness like lane F's (not committed). Table 4, one bill of four guests (Bill 1, as `ah` 2), from the
Floor once 5b.2b is on `main`, else from the table's order (same Pay, `quietPayOf`,
`till-app.ts:726-727`). Real-venue settings: a phone profile with `integrated-card-payment`,
`hand-keyed-card-payment` and `take-cash`, a reader the phone holds (without one Charge draws
disabled, as run 2's preview did), `fullInvoices: true`, tips off (the tip line needs `ah` 1).
Sizes: 390 × 844 and 667 × 390 (`phone-portrait`, `tablet-landscape`), and a till at 1024 × 768
(`till`), each light and dark, EN and ES, beside `reference-ah-2-light.png` / `-dark.png`. Extras at
390 light EN: a phone that takes cards only on a separate machine, with full invoices on (lane F's
profile; question 2); a cash-only phone; tips on (today's "Enter tip"). For question 1, before
building: the counter as today, Pay without it, and a drawing of option C.

## Size, and who lands it

One PR of about two hours if the owner chooses B; pictures only if A; C needs its look agreed
first, then about the same size as B plus the link. **The owner answers question 1 directly**: it
changes what receipts can print in cases venues meet. After that, **lane O lands it** following lane
P and the owner's visual OK: nothing filed, no money, no card flow, and no receipt or invoice issued
at a different time.

## Questions

1. **For the owner — the guests counter on a table's Pay.** You asked on 15 Oct for the receipt's
   «N comensales · por persona» line to be optional and editable, and on 16 Oct chose a field on the
   payment screen. Frame `ah` 2 does not draw it. Today it does nothing on a bill already printed
   with Print the bill (that receipt took the table's count when printed).
   - **A — keep it as it is.** Pay does not match `ah` 2 by one control. Nothing is lost.
   - **B — drop it.** The receipt prints the table's count on a table with one bill, and **no guests
     line on a table whose guests pay on separate bills, with no way to add one**. A different
     number or no line for one receipt is gone everywhere: copies repeat the original, and no other
     screen offers it for a table's open bill. Changing **Guests** on the table changes the table's own count, which you
     said should stay as seated.
   - **C — keep it, quietly.** A small line in the style of "Full invoice instead", e.g.
     "Receipt: 4 guests · Change", opening the counter. Keeps every choice; one more small line
     than `ah` 2; needs its look agreed.
   - Also: should a bill placed without a receipt number (its own Pay) follow the same choice?
   - **Recommendation: C**, because it keeps what you asked for and keeps Pay close to `ah` 2; **B**
     if separate-bill tables rarely want the line.
2. **For the owner — a venue whose only card method is a separate card machine.** Its phone shows a
   big Cash and card as the small link "Other card machine" (picture). Recommendation: when the
   device cannot charge on a reader but may key cards on another machine, show **Card** as the big
   button beside Cash and drop the small link, as "make cash and card big" asks. Alternative: leave
   it. A separate change if chosen.
3. **For the watcher — lane F's comparison** shows a device no venue would use. Recommendation:
   A1695's pictures replace its Pay rows; 5b.2b lands as the owner said.
4. **For the watcher — order:** recommendation: build after 5b.2b is on `main`, so the pictures
   come from the Floor; if it has not landed, take them from the table's order and add the Floor
   ones after.

## The owner's answer, and what is built (2026-11-30)

Question 1: the owner chose **B** at 13:22 ("we only ask for the number of guests when splitting
equally", picker, after seeing `floor-pay-real-phone-settings-en-light-390x844.png` beside `ah` 2;
relayed by the watcher, `~/waitron-campaign-o/questions.md:597`). This replaces the 16 October
choice. The printed-bill condition the review proposed goes away with the box. Question 2 became
its own item, A1703. Questions 3 and 4 were cleared by the watcher at 10:22.

Build: "The change, only if the owner chooses B" above, with the watcher's test rule:

- **Absence, tested once on a phone and once on a till:** table Pay draws no guests field and its
  payment request carries no `guestCount` key. The phone case is the rewritten "a table of 4 on one
  open bill shows 4, and a cash payment changed to 5 sends 5 beside a bare tender"
  (`till-app-table-service.test.ts`); the till case is one new case at the till width.
- **The other failing tests from run 3 lose their counter steps** and keep their other checks. A test
  whose only subject is the counter (its field, its refusal, its lock, or a resend that differs only
  in the count) is deleted, and the PR lists each by name.
- **Untouched:** the five Split equally tests named in step 1, the presented-bill Pay and the
  Counter's own payment panel (the owner's words may reach them; asked of the watcher separately),
  and the server, which still accepts a count from the paths that send one.

2026-11-30 13:53, the watcher (`~/waitron-campaign-o/questions.md:615`): «The owner's words cover
every Pay: guests are asked only when splitting equally», with the same test rule. So the
presented-bill Pay, the Counter's payment panel, a zero bill in the order panel and Find a bill also
stop asking; the "Untouched" line above no longer holds for them.

2026-11-30, lane P's picture review (`~/waitron-campaign-o/receipts/a1695/impeccable-finish-review-1.md`,
items 1–3): step 4's "does not change" no longer holds. On a phone held sideways, Charge and Cash
share a row with Other card machine beside them, and the foot's bottom padding matches its top. On
every size a way's name keeps to one line, its hint wrapping first and then moving under the name, so
Spanish's "Dividir a partes iguales" no longer wraps upright.

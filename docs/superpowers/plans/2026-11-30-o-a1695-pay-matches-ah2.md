# A1695: the till's Pay screen matches frame `ah` 2 (lane O)

**For the reviewer:** check the three findings against the two runs named below, that removing the
guests counter changes no receipt anybody leaves untouched ("The guests counter"), and that nothing
here changes money, how a card is charged, or when a receipt or invoice is issued.

## Staff get

On a real phone or till, Pay already shows the teal **Charge €…** button and **Full invoice
instead**: both were missing from lane F's pictures only because its test device could not take a
card on a reader and its test venue had full invoices switched off. Neither needs a code change. The
one real difference is the **Guests – No line +** counter, which `ah` 2 does not draw. If the owner
agrees (question 1), Pay stops showing it. The receipt then prints the table's guest count exactly
as it does today when nobody touches the counter, and the waiter changes that count from the table's
menu (**Guests**). Then new pictures at real-venue settings, beside `ah` 2, go to lane P and the
owner. If the owner keeps the counter, no code changes and only the pictures are taken.

Sources: spec `2026-11-26-till-handheld-redesign-design.md` (Status line: pass 1 approved
26 Nov; §1, §7.2, §7.8, §7.11 "Pay", §8, §14, §14.1, §14.5 "Pay"); frame `ah` 2 in
`html/ah-light.html`, `ah-dark.html`, `base.css`; lane F's pictures and `comparison.md` in
`~/waitron-campaign-f/receipts/till-redesign-1/pr-5b.2b/`, and its harness, read out of
`~/waitron-campaign-f/logs/run-20261130-084836.log` (lines 86 and 94). Lines are `main` at
`6bb28538c0` unless marked "lane F's branch" (`cb7f8f8515`).

## Should this exist?

1. **Need:** the owner saw lane F's Pay picture beside `ah` 2 and said "Land + queue Pay gaps to O"
   (picker, relayed by the watcher at 09:19, `~/waitron-campaign-f/questions.md:444`). What staff
   use afterwards: a Pay with no guests counter (if question 1 says so). Still not available: the
   tip line and **Remove tip**, which come from the guest's tip screen (`ah` 1) and are not built.
   The simplest thing that meets the need is to **change nothing** for Charge and Full invoice and
   retake the pictures with real settings. For the counter, the simplest change is one condition in
   `till-app.ts`. Nothing extra is proposed.
2. **True size:** if question 1 says drop it, about 5 product lines in `apps/till/src/till-app.ts`,
   about 150–250 test lines rewritten in two till test files, and one sentence in each guide (EN and
   ES). No generated files, no server change. The picture harness and pictures are not committed
   (root `CLAUDE.md` §6). If the counter stays: no repository change.
3. **Approval:** the owner's words are recorded only as the watcher's relay
   (`questions.md:444` above; `~/waitron-campaign-o/queue.md:37`). Whether to drop the counter
   reverses an earlier decision, so it is question 1, not assumed.

## How I checked

- **Run 1, Pay under seven device settings** (`till-bill-pay-dialog` opened from a table's order
  in the full app, Chromium, `vitest run`, 7 passed). Test and log:
  `~/waitron-campaign-o/receipts/a1695-plan/pay-settings-matrix.test.ts.txt` and `…-run.log`.
- **Run 2, Pay opened from the Floor's Pay shortcut on lane F's branch**, in a throwaway worktree
  at `cb7f8f8515`, once with lane F's exact settings and once with a real phone's (2 passed).
  Test, log and 390 × 844 preview pictures: `~/waitron-campaign-o/receipts/a1695-plan/floor-pay-*`.
  Lane F's settings reproduce its picture exactly: no Charge, no Full invoice instead, Other card
  machine, Guests "No line".

## Finding 1: Charge — a setting of the test device, no change

- Charge is drawn only when this device's profile allows a card on a reader: on a phone
  `takesReaderCard` (the profile's `integrated-card-payment`, `till-app.ts:11192`), on a till a
  reader provider (`#cardReader`, `till-app.ts:12205-12208`); the condition is
  `bill-pay-dialog.ts:1142` and `quiet-pay.ts:182`.
- Lane F's harness gave the phone `take-orders`, `hand-over-orders`, `take-cash` and
  `hand-keyed-card-payment` and no `integrated-card-payment` (log line 94). Run 2 with
  `integrated-card-payment` added shows Charge on the same Floor path.
- **This is right by the spec.** `ah` 2 is drawn for a device that charges a card ("on a screen that
  charges a card the 44px device button", §7.11); a device must not offer what its profile forbids
  (root `CLAUDE.md` §3, "A device's profile and the signed-in person must both allow a till
  action"). A cash-only phone shows Cash, plus **Other card machine** only if its profile allows a
  card keyed on a separate machine (`bill-pay-dialog.ts:1163`; run 1, "cash-only profile").
- Pictures must give the phone a reader it holds (equipment stub), or Charge draws disabled: run 2's
  real-phone preview had none and drew it pale.

## Finding 2: Full invoice instead — a setting of the test venue, no change

- Offered only when `fullInvoices` is on, the bill is not printed, and the table's party is open
  (`state/pay-invoice-choice.ts:81-98`, called at `till-app.ts:11294-11303`). O5b's other rules
  (hidden while busy, `pay-invoice-line.ts:28-35`; no Receipt instead over the limit,
  `state/pay-invoice-choice.ts:46-51`) are untouched.
- The box always sends `fullInvoices: true` (`apps/server/src/till-setup.ts:142`); the till reads
  `till.fullInvoices === true` (`till-app.ts:10676`). Lane F's fixture (`test/party-app-fixture.ts:191-206`)
  has no `fullInvoices`, so it was off. The Floor path is wired: on lane F's branch the shortcut
  opens the table normally and runs Pay only once that party is open (`git show 0c12cfb7fe`,
  the `current()` check added to `#onOpenTable`); run 2 with `fullInvoices: true` shows the link from
  the Floor.

## Finding 3: the guests counter — real, by an earlier decision; drop it if the owner agrees

- **What it is:** the number of diners the simplified receipt prints («4 comensales · por persona
  18,30 €»). It was put on Pay on purpose by A663 Part 3b (#1827, 17 Oct): Q12 = C, "the
  «Comensales» field sits on the payment screen, before charging" (watcher 2026-10-16 09:55,
  recorded in `git show f90c57324e:docs/superpowers/plans/2026-10-15-a663-receipt-layout.md`,
  lines 3885-3891). It is not a 15c move and no setting turns it on.
- **When it shows:** every whole-bill payment on a table bill that is not a full invoice, on a phone
  and a till alike (`#billPayingAsksGuests`, `till-app.ts:12064-12068`; `#guestsShown`,
  `bill-pay-dialog.ts:2192-2200`; run 1 shows it on every setting but the full-invoice bill). It
  starts on the party's count only when the party has one bill (`state/receipt-guests.ts:5-7`,
  `packages/shared/src/guest-count.ts:15-17`); Table 4 had two bills, hence "No line".
- **The spec drops it from Pay:** `ah` 2 does not draw it, §7.2 and §7.11 list every element of Pay
  without it, and §1 names "a guest counter reading 'No line'" among the critique's findings. The
  spec never says it was retired, so the owner confirms (question 1).
- **What reads it:** printing only. The box stores it per sale (`sales.receipt_guest_count`) and
  every copy prints that number (`readPrintedGuests`, `apps/server/src/receipt-print.ts:308`). No
  filing reads it: `rg -i 'guestcount|guest_count|receiptGuest' packages/fiscal-verifactu/src`
  finds nothing.
- **Where the value goes once the counter is gone:** Pay sends no `guestCount`
  (`#guestsDetail`, `bill-pay-dialog.ts:1493-1495`, sends nothing when the field is not shown), and
  the box records the party's own count at the moment of the sale (`saleReceiptFacts`,
  `apps/server/src/receipt-guests.ts:19-34`). That is the same number an untouched counter sends
  today: the party's count on a one-bill table, no line on a table with several bills.
- **What is lost:** typing a different number for one receipt without changing the table's count,
  and printing a guests line on a table with several bills. The waiter still sets the table's
  count from the table's menu, **Guests**.

## The change, if question 1 says drop it

1. `#billPayingAsksGuests` returns false for a table bill (`till-app.ts:12065-12066`); the table
   branch of the `.receiptGuests` binding (`till-app.ts:11186`) goes, keeping the unconfirmed-resend
   branch. The Counter's own Pay panel already shows no counter (`:12067`). Find a bill, the
   Counter's screen and a presented bill keep theirs; they are not `ah` 2.
2. The freed space stays empty, as in `ah` 2 (the frame's flexible gap above the foot). Measured
   against `ah-light.html` / `base.css`, the rest already matches and does not change: ways 56 tall,
   10 px corners, 8 px apart, 12 px in (`.ways`, `.way`); "Full invoice instead" centred, bold
   14 px, primary text (`.lnk`); foot buttons 52 tall, 8 px apart, padding 10/16/24 (`.foot`,
   `.btn`). Run 2's preview draws the link about 5 px lower than the frame, from the 44 px tap
   height §14 requires; no change.
3. Tests first: the table cases that expect the counter (the "guests the receipt prints" groups in
   `till-app-table-service.test.ts` from line 3319 and `till-app-bill-payments.test.ts` from 5813,
   and the table cases at 1106, 2178, 7514 and 7619, picked by name, not yet run) are rewritten to assert no counter on Pay and
   no `guestCount` key in the request; the Counter and Find a bill cases stay. Delete the new
   condition and watch them fail.
4. Guides: one sentence in the Pay section of `apps/server/src/guide/en/table-service.md` and its
   Spanish twin: the receipt prints the table's guests; change them from **Guests** in the table's
   menu.

Covers table Pay on a phone, a phone sideways and a till, from the Floor and from the order. Counter
Pay is already right (no counter, Charge and Full invoice by the same rules). Not covered: Pay opening
in the order's column on a wide till (§8), and the tip line (`ah` 1).

## Pictures

Taken with a harness like lane F's (not committed), opened from the Floor on Table 4 with one bill
of four guests (Bill 1, as `ah` 2), once 5b.2b is on `main`; until then from the table's order, which
opens the same Pay (`quietPayOf`, `till-app.ts:726-727`). Device settings as a real venue: a phone
profile with `integrated-card-payment`, `hand-keyed-card-payment` and `take-cash`, the venue's reader
held by the phone, `fullInvoices: true` as the box sends it, tips off (the tip line needs `ah` 1).
Sizes: 390 × 844 and 667 × 390 (`phone-portrait`, `tablet-landscape`) and a till at 1024 × 768
(`till`), each light and dark, EN and ES, beside `reference-ah-2-light.png` / `-dark.png`. Two
extras at 390 light EN: a cash-only phone, and a venue with tips on (shows today's "Enter tip").

## Size, and who lands it

One PR, about two hours, or pictures only if the counter stays. **Lane O lands it** after lane P and
the owner's visual OK: no receipt or invoice is issued at a different time, and an untouched
receipt prints the same line; the one behaviour change, losing the per-receipt override, is the
owner's own answer to question 1.

## Questions for the watcher

1. **Drop the guests counter from table Pay, as `ah` 2 draws it?** It reverses A663's Q12 = C
   (16 Oct). Recommend **yes**: the receipt still prints the table's count, the owner approved a Pay
   without it, and §1 lists it as clutter. Alternative: keep it, and the pictures show it.
2. **Lane F's comparison** shows a device no venue would use. Recommend that A1695's pictures
   replace its Pay rows, and 5b.2b lands as the owner said.
3. **Order:** recommend building on `main` after 5b.2b lands, so the pictures come from the Floor;
   if it has not landed when O starts, take them from the table's order and add the Floor ones
   after.

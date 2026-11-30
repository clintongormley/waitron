# O3: Split equally, between guests (lane O, TILL-REDESIGN-PAY-2)

**For the reviewer:** check that the till's next guest is charged exactly what the phone charges
today (the `shareOf` the run sends, "Money and safety"), that a till never counts a card whose
outcome it does not follow ("The rules"), that nothing the frame drops was guarding money (the
list under "Gone"), and that the new Paid file is small enough for O9 to extend.

## Staff can use

After one guest of a Split equally on a table pays, on a phone or a till, Pay shows a full
**Paid** screen instead of today's small window: a green tick, "Guest 2 paid", "€24.43 by card"
(or "€24.43 in cash" and "Give €5.57 in change"), and where the receipt went. Under it, the list of
guests shows who has paid, how and with what tip, with the next guest marked. **Next: Guest 3 ·
€24.43** opens that guest's Pay. **Change the number of guests** opens Split equally to share out
what is left again. **Print payment slip** prints once, if the guest asks, then reads "Slip
printed". **Back to Table 4** leaves Pay. A till now keeps the split from guest to guest, as the
phone already does, so the waiter no longer sets the number of guests again after each payment;
only when a guest's card is still at the reader does a till go back to today's form. Not covered:
Counter, An amount and Items (they keep today's window or form on every device), and the last
guest, whose payment still opens today's receipt screen until O9.

Sources: spec §7.7, §7.9 item 4 and "Each share is fixed", §7.10 ("The amount block", "The list of
shares"), §7.11 "Paid", §13 (pass 3, "Split equally is kept by the screen"), §14 (sizes), §14.1,
§14.2, §14.5 "Split equally"; frame `ba` 4 (`html/ba-light.html`, `ba-dark.html`, `base.css`) and
`k` 4 for the facts rows O9 adds; the order plan's O3 row (line 44) and "Shared pieces" (25-29);
the O2 plan's line 141. Lines are `main` at `28f4b88777`, read, not run, unless a run is named.
Revised after a fresh read ("fix first"); each point was checked against the lines it names.

## Should this exist?

The owner asked for it (§7.9 item 4 and §13, both in pass 3, which the spec's Status line records
as approved on 26 November). Simplest alternative: letting `#offerNext` run on a till
(`bill-pay-dialog.ts:692`), which keeps the split but leaves today's small window, which §7.9 item
4 and `ba` 4 replace; alone it is also unsafe (the pending-card rule below). That change is the core
of task 2; the screen is the rest. Size: about 310 new product lines and 780 of tests, no
generated files.

## What a till and a phone do today

- **The phone keeps the split; the till does not.** After a payment, `#accept` clears the form
  (`#startAgain`, `bill-pay-dialog.ts:736-753`: `splitShown`, `ownReceipt` and `people` among it,
  737-742; `chosenWay` is not reset), then records the share only on a handheld (`:692`), for every
  way and on Counter too. `#offerNext` (703-708) adds the guest to the run
  (`state/share-run.ts:62-80`; a payment sent as no share ends the run, `:66`), puts the guests
  left back in `people` (706), and sets `nextOffered` while money is owed (707).
- **The phone follows a card left at the reader; a till does not.** The re-read loop that ends such
  a card (`#startPendingReread`, `till-app.ts:21952`) returns at once off a handheld (`:21953`). Only
  that loop's `#onPendingEnded` tells the dialog a card ended (`cardEnded`, called at `:22115`). A
  till can still be answered `pending` (`:22615-22616`).
- **The phone's between-guests window** is `#nextActions` (1476-1508), inside a small window, not
  full screen (`render`, 1102-1113: full screen only while `#opening` or Split equally shows; and
  `#opening` is false while `nextOffered`, 1021-1032). It shows the balance list (`#balance`,
  1575-1606), "Payment taken." in a `role="status"` line (1448) and "€26.88 by card on Reader 2"
  (`#taken`, 1444-1464), a Print payment slip button (1449), the bill's payments (`#payments`,
  1545), the phone's notices (`#notice`, 2085-2087), and Close with **Take the next (3 of 3)**
  (`next-share-label.ts`). Take the next sets `#leftTaken`, so the next guest's Pay opens
  (1494-1501).
- **A till** after a share shows the old radio form in the small window with "Payment taken." and
  the slip button (`#taken`'s till branch, 1450; `#form`, 1731). Its Split equally then starts by
  O2's rule for money taken with no record: 2, "How many guests are still to pay?"
  (`bill-pay-dialog.split-equally.test.ts:131-140`).
- **The last guest** settles the bill: the answer carries the invoice (`apps/server/src/bill-payments.ts:209-229`)
  and the app closes Pay for today's receipt screen (`till-app.ts:22600-22610`, `#showPaidTicket`
  22690-22711). O3 leaves that path alone.

## The rules

- **Recording the share.** On a phone, as today (`:692`, every way, so a phone's Counter and other
  ways are unchanged). On a till, only when `#splitsOnScreen` (`quiet && !counter`, 1322-1324), the
  answered request was a share (`asked.choice.kind === "share"`, read where 619-620 reads it) and
  the card is not still at the reader (`taken.pending` unset). **A till answered `pending` for a
  share ends the run and keeps today's form** (option a, question 9): nothing on a till would ever
  tell the run that card was declined, so it would stay counted as paid and the next guest would
  be charged a share of a bill that still holds the failed one. A till's `nextOffered` is set only
  with money owed and a guest left in the run; otherwise the run ends and the till shows today's
  form, as now. A till therefore never shows today's phone window.
- **Showing Paid.** `nextOffered && #splitsOnScreen && chosenWay === "share" && run.left > 0`, and
  none of what hides Split equally (`busy`, a preview, `confirmationLocked`, the refund
  acknowledgment, scanning, the second-card question: `#splitScreen`'s guards, 1358-1369). Counter
  fails `#splitsOnScreen`; An amount and Items end the run (`share-run.ts:66`), so `run.left` is 0.
  Each keeps today's window on a phone and today's form on a till.
- **Next's amount** is `equalShare(outstanding, run.left)`, as the share's Pay works it out
  (`share-pay.ts:75-98`); the server checks it again when it is charged (`confirmAllocation`,
  `packages/orders-sales/src/bill-allocation.ts:138-152`). The count is the run's: a payment taken
  on another device changes the amount, not the count, and the bill's payments then show on Paid
  (O2b-2's `holdsOtherPayments`, `share-pay.ts:104-124`); Change the number of guests corrects it.
- **Focus** moves to the top bar's back control, as Split equally (`split-equally.ts:125-135`) and
  the share's Pay (`split-equally-pay.ts:101`) do. The label, sentence and receipt line sit in one
  `role="status"` element, the shape today's "Payment taken." has (1448). Whether a screen reader
  reads a status that arrives with its text was not tried, today or here.

## The screen, element by element (`ba` 4, measured in `ba-light.html`)

- **Panel**: `wt-full-screen-panel` (lane I), page ground, as the share's Pay.
- **Top bar** (`wt-top-bar`, lane I; 56 px, back 15 px bold in the primary text colour): back
  names the table, "‹ Table 4" (today's `openingBack || tableName`, as `#quietPay` does); title
  **"Paid"** over "Bill 1 · €24.43 left" (`split_equally.subtitle_left`). `ba` 4 titles it "Split
  equally"; §7.11 says every Paid screen reads "Paid" (question 1). Nothing on the right (`ba` 4
  leaves an 84 px blank).
- **The tick** (§7.11; `ba` 4 draws none, `k` 4 a 96 px pale circle): a 56 px circle
  (`calc(--wt-tap-min + --wt-space-3)`) in `--wt-color-success` holding the `check` icon in
  `--wt-color-on-success` (both declared, `packages/ui-core/src/tokens/colors.css:25,136`), 24 px
  (`--wt-space-5`), hidden from screen readers.
- **The amount block** (`wt-amount-block`, lane I; drawn `padding: 18px 16px 6px`): its label slot
  "Guest 2 paid" (drawn 13 px muted, the block's own `sm`); its amount slot the sentence, drawn 30 px
  bold tabular, built as `calc(var(--wt-font-size-xl) + var(--wt-space-2))` (22 + 8 = 30 px) on
  `wt-amount-block::part(amount)`, the expression `screens/till-hours-screen.ts:53-55` already
  uses there (question 4); its breakdown slot where the receipt went (14 px muted, the block's `md`).
- **The sentence: one definition**, what was taken for this guest, the share plus its tip, as
  §7.11's "€80.52 by card" includes the tip: the run's last share's `amount + tip`
  (`share-run.ts:11-13`), "€24.44 by card" or "€24.43 in cash". The run does not keep what was
  handed over. **For cash, a second line in the text colour, "Give €5.57 in change"**, from the
  answer's change (`taken.change`, set from `result.payment.change`, `till-app.ts:22619`); none
  when the change is zero. So €30.00 handed over for a €24.43 share with no tip reads "€24.43 in
  cash", "Give €5.57 in change" (question 3).
  (2026-11-30: the sentence now uses the bill's record of the payment, amount and tip, as review
  asked; see the PR.)
- **The list** (`wt-share-list`, lane O's, unchanged): 12 px in from the sides by its own
  `margin: 0 var(--wt-space-3)` (`packages/ui/src/components/wt-share-list.ts:29`), 10 px above and
  below from the host, as `split-equally.ts:61-63`. Paid guests `paid` with "card · tip €2.44" or
  "cash · no tip" (`share-pay.ts:34-39`), a card still at the reader (a phone only) `pending` "card
  in progress" (`share-pay.ts:52`), the next guest `current` with the new detail **"next"** (`ba` 4;
  today the current row always says "paying now", `share-pay.ts:59`), the rest `due`.
- **"Change the number of guests"**: a centred `wt-button variant="ghost"`, 14 px bold primary text,
  44 px to tap (drawn 6 px padding), under the list. It opens Split equally with the run's count
  and its guests ticked (`split-equally-pay.ts:24-57`). Back from there lands on Pay's ways with
  Split equally chosen (`#splitScreen`'s back, 1375-1378), not on Paid: intended, since Split
  equally's back reads "Pay" (`split-equally.ts:170`) and Paid has given way (question 10).
- **Foot** (`wt-foot-button-bar`, lane I; drawn `padding: 10px 16px 24px`, 8 px apart, 52 px
  buttons, the bar's own values): **Next: Guest 3 · €24.43** (primary); **Back to Table 4**
  (secondary), which §7.11 adds and `ba` 4 does not draw; then in the `link` slot **Print payment
  slip** (ghost) over a muted 13 px note, "Only if the guest asks. It prints once." (§7.11). Once
  printed the link becomes muted text, "Slip printed", which does nothing; a failed print keeps the
  link and today's alert (`pay-equipment.ts:520-537`). Shown only where today's button is
  (`till-app.ts:11203-11233`: a slip printer, and a payment id the reader does not slip itself).
- **Phone on its side (844 × 390)**: the tick and amount beside the list, as Pay's
  `@media (max-height: 480px) and (orientation: landscape)` grid does (`quiet-pay.ts`).
  (2026-11-30, after lane P's picture review: Next, Back and the slip sit side by side, and the
  tick-and-amount column stays in view as the list scrolls; see the PR.)
- **A till at 1280 × 800**: the screen covers what Pay covers.

**Where the receipt went** (question 2), only what the till can know, without O9's "why not, with
a fix". The own-receipt question is offered whatever printer the device has
(`till-app.ts:11392-11399`); the server issues that receipt anyway and queues it on the device's
receipt printer only if one is assigned and switched on (`printerLookup`,
`apps/server/src/receipt-print.ts:81-89`; nothing queued, `:336-337` and `:774`; the advance ignores
that result, `bill-advances.ts:213-217`); and it issues none until the card is received
(`bill-payment-settlement.ts:150`, called again when a held card settles, `:634-635`). So:
- own receipt Yes, card still at the reader (a phone only): "Own receipt prints when the card goes
  through";
- own receipt Yes, the device's receipt role resolves to nothing or to a printer switched off (the
  equipment the app passes, `till-app.ts:11312`; `resolved`, `api/device-session-api.ts:202-217`):
  "Own receipt not printed: no receipt printer is switched on for this device";
- own receipt Yes otherwise: "Own receipt sent to {printer}" ("sent", not "printed": the till sees
  the role, not the job; the answer does not name a printer);
- not asked, or No: "On the bill's receipt at the end", or "On the bill's full invoice at the end"
  on a bill set for a full invoice (`invoice`, `till-app.ts:11291`).

**Gone, as `ba` 4** (none guards money): the small window and its heading (`#heading`, 1401-1406);
the balance list (Total, Received, Card payment in progress, Still to pay: the subtitle and the list
carry them); "Payment taken."; the reader's name; the bill's payments, **unless** the bill holds a
payment that is not the split's (`holdsOtherPayments`, `share-pay.ts:104-124`, O2b-2's rule); Close
(Back to Table 4 does it, through `#requestClose`, 546-549).

**Kept although `ba` 4 does not draw them**, each a money or safety need: the reader's capture
warning (`#captureWarning`, 1424-1433: the card was charged a different amount); the refund notice
(`#refundNotice`, 1435-1441) and the credited line (`credited`, 290-291, drawn at 1128 and 1199);
a card still at the reader, as today's block (`#uncertain`, 1466-1474) in the tick and sentence's
place; the phone's sticker notices (`#notice`); a refusal, such as `payment_slip.capture_failed`,
as the bottom message above the foot (1480).

## What changes, file by file

**Task 1, O3a: the Paid layout (nothing staff see changes).**
- New `apps/till/src/widgets/paid-screen.ts`, `till-paid-screen`, about 140 lines: a `LitElement`,
  so O9 can place it from the app's receipt path as well as from Pay. In: `backLabel`, `title`,
  `subtitle`, `label`, `sentence`, `receiptLine`, `extraLine` (the change), `next` (label or none),
  `backToTable` (label, or none where the next step is that), `slip` (today's `PaymentSlipAction`,
  `pay-equipment.ts:515-518`, or none). A default slot for what sits under the amount: the share
  list here, `k` 4's facts or the bill box in O9. Out: `paid-next` and `paid-back` (the top bar and
  Back to Table 4); the till names its own events plainly (CLAUDE.md §3). Composes
  `wt-full-screen-panel`, `wt-top-bar`, `wt-amount-block`, `wt-foot-button-bar`, `wt-button` and
  `wt-icon`; copies none. A `focusBack()` method for the host. The slip link is its own small
  function in this file; `paymentSlipButton` stays for the receipt screen
  (`settlement-document-dialog.ts:202-204`) until O9.
- `apps/till/src/i18n/strings.ts`, English and Spanish: `paid.title` ("Paid", "Pagado"),
  `paid.by_card` ("{amount} by card", "{amount} con tarjeta"), `paid.in_cash` ("{amount} in cash",
  "{amount} en efectivo"), `paid.change` ("Give {amount} in change", "Devuelve {amount} de cambio"),
  `paid.back_to` ("Back to {place}", "Volver a {place}"), `payment_slip.link_note` ("Only if the
  guest asks. It prints once.", "Solo si el cliente lo pide. Se imprime una vez."),
  `payment_slip.printed` ("Slip printed", "Justificante impreso"). Receipt words use "ticket"
  (§7.18).
- `docs/developers/design-system.md`: a paragraph after the Split equally one (7575-7586).

**Task 2, O3b: between guests, on a phone and a till.**
- `state/share-run.ts`: each paid share also keeps whether its own receipt was asked for; `sending`
  takes it (call at `bill-pay-dialog.ts:2217-2222`). Its doc comment's "On a handheld" (21) goes.
- `widgets/share-pay.ts`: `shareRows` takes the current row's detail ("paying now" or "next").
- New `widgets/share-paid.ts`, about 90 lines: builds the screen's inputs from the run, the
  balance and `taken` by "The rules" and "The sentence", and returns the `till-paid-screen` with the
  list and the link inside.
- `widgets/bill-pay-dialog.ts` (2,466 of its 2,500 cap, `scripts/product-file-size-limits.json:41`),
  about 30 lines: the two conditions of "The rules" (692 and `render`, 1102-1134); Next does what
  Take the next does (1494-1501); Change the number of guests does the same, then `#openSplit`
  (1337-1344); focus after the answer. If the file reaches its cap, `#uncertain` and the till's
  recording condition move to `share-paid.ts`. Next keeps `data-pay-next` and Back to Table 4
  `data-pay-close`, so tests that only press them stay as they are.
- Unchanged: `till-app.ts` (25,129 of 25,250), the request, the slip's request, and the old window,
  which stays for An amount, Items and Counter on a phone (O9, O10, O12, lane I's Counter).
- Strings: `split_equally.next` ("next", "siguiente"), `split_equally.next_guest` ("Next: {guest} ·
  {amount}", "Siguiente: {guest} · {amount}"), `split_equally.change_count` ("Change the number of
  guests", "Cambiar el número de comensales"), `split_equally.guest_paid` ("{guest} paid", "{guest}
  ha pagado").

**Task 3, O3c: the receipt line, the guides and the docs.**
- In `share-paid.ts`, the four receipt branches above, and the cash change line.
- Strings: `paid.own_receipt_sent` ("Own receipt sent to {printer}", "Ticket propio enviado a
  {printer}"), `paid.own_receipt_no_printer` ("Own receipt not printed: no receipt printer is
  switched on for this device", "Ticket propio sin imprimir: este dispositivo no tiene ninguna
  impresora de tickets encendida"), `paid.own_receipt_after_card` ("Own receipt prints when the
  card goes through", "El ticket propio se imprime cuando se acepte la tarjeta"),
  `paid.receipt_at_end` ("On the bill's receipt at the end", "En el ticket de la cuenta al final"),
  `paid.invoice_at_end` ("On the bill's full invoice at the end", "En la factura completa de la
  cuenta al final").
- Guides, English and Spanish. "Continue with the next guest" (`apps/server/src/guide/en/table-service.md:1180-1185`,
  `es/…:1259-1264`): for Split equally on a table, on a phone or a till, Paid shows who has paid;
  press **Next** for the next guest, or **Change the number of guests**. **Kept** for An amount,
  Items and Counter: "After a part payment, check **Still to pay**" and, on a phone, **Take the
  next**. "Payment slips" (`en/…:287-289`, `es/…:306-308`): after a guest's equal share, **Print
  payment slip** under Next. `help.payment` (`apps/till/src/i18n/help-strings.ts:13-14`, 74-75) is
  unchanged: "After a part payment, go on to the next guest" still holds.
- `design-system.md` loose end, fixed here: the share list's `pending` state (added by O2b-2, #4602,
  `wt-share-list.ts:7`) is missing where the file says a card in progress is a `due` row (1070,
  7581).

## Money and safety

O3 does not change how a receipt or invoice is issued or filed, how a card is charged, or cash and
the drawer. The till sends the same `bill-pay-confirm`; a share's request is still `{ kind:
"share", shareOf }` (`bill-pay-dialog.ts:791-792`), divided by the server's `equalShare`
(`packages/orders-sales/src/bill-allocation.ts:80`). **What changes is where a till's `shareOf`
comes from**: the run's guests left (706), as on a phone today, not a count the waiter sets again,
and only while every guest the run counts was received (the pending-card rule). The own-receipt
question, which decides whether a share gets its own receipt
(`apps/server/src/bill-payment-settlement.ts:142-156`), is asked as today. The last guest's payment
issues the bill's invoice as today. The slip uses the app's one request per payment
(`till-app.ts:11235-11245`: no second request unless the first failed). No drawer code is touched;
the server still decides it by the device's profile (`apps/server/src/receipt-print.ts:212-220`).
**Lane O lands it**, after the full `/finish-branch` wave with two Codex run-it reviews (a payment
flow), lane P's "ready for the owner" and the owner's visual OK.

## Tests, written first

- **O3a** `paid-screen.test.ts`: the order (top bar, tick, status element holding label, sentence
  and receipt line, slot, foot); the tick's size and success tokens; the sentence at 30 px; Back to
  Table 4 only when given; the slip link before printing, "Slip printed" as text with no button
  after (`queued`), and the alert with the link kept after `failed`; each event once; `focusBack()`.
  `paid-screen.a11y.test.ts`: axe in both themes for each slip state; the tick hidden from screen
  readers.
- **O3b** new `bill-pay-dialog.between-guests.test.ts`, a bill of €73.30 among 3 unless named, each
  failing on `main`:
  - **a till** (handheld off): after Guest 1 pays €24.44, Paid shows, and Next opens "Guest 2 of 3"
    whose request sends `shareOf: 2` with no count typed (today: the old form and an empty count);
  - **a till, a share's card left pending, later declined**: Guest 1 received €24.44; Guest 2's
    card answered `pending` for €24.43 shows today's form, no Paid and no Next, and the run is
    ended; a balance then reads that card declined (€48.86 owed); Split equally opens at 2, "How
    many guests are still to pay?", and Start reads "Start with Guest 1 · €24.43" (a counted card
    would have read Guest 3 and €48.86);
  - the same on a phone: Paid with "card in progress"; `cardEnded(taken, false)` ends the run, and
    today's window shows "Take the next" with no count (the phone's existing rule, 675-686);
    (2026-11-30: while the card is at the reader the screen is titled Split equally and reads
    "Guest n: card at the reader", after lane P's review; see the PR.)
  - a phone at 390 px: "Paid" over "Bill 1 · €24.43 left", "Guest 2 paid", "€24.43 by card", rows
    paid, paid, current "next", "Next: Guest 3 · €24.43" (today: "Take the next (3 of 3)");
  - **focus** on the top bar's back after the answer; the status element's text holds "Guest 2
    paid", "€24.43 by card" and the receipt line;
  - **another device's payment mid-split**: after Guest 1's €24.44, a balance with another
    device's €20.00 (€28.86 owed): Next reads "Next: Guest 2 · €14.43" and the bill's payments show;
  - **Counter on a phone**, and **An amount** and **Items** on a phone and a till: today's window
    or form, no Paid;
  - Change the number of guests: Split equally with Guest 1 ticked and 3 kept; + to 4 re-shares;
    Start opens "Guest 2 of 4"; Back lands on the ways with Split equally chosen;
  - a declined earlier card or a refund elsewhere under Paid ends the run and shows today's window
    on a phone (the cases at `bill-pay-dialog.split-equally.test.ts:677` and `783` keep passing);
  - money owed with no guest left in the run: today's window on a phone, today's form on a till;
  - Back to Table 4 closes Pay; 844 × 390 puts the list beside the amount; Spanish read from
    `strings.ts`.
  - App suite (`till-app-handheld-pay.test.ts`, and a till case): the slip prints once for the
    share's payment id; the last guest still opens the receipt screen.
- **O3c**: a tip in the sentence and on the row (Guest 1 with €2.44: "€26.88 by card", row "card ·
  tip €2.44", €24.44); cash, €30.00 handed over for €24.43, no tip: "€24.43 in cash" and "Give €5.57
  in change"; exact cash: no change line; own receipt Yes with a switched-on receipt printer "Bar":
  "Own receipt sent to Bar"; Yes with no receipt printer, and with one switched off: the no-printer
  line; Yes with the card pending (a phone): "Own receipt prints when the card goes through"; No; a
  full-invoice bill.
- **Moving tests:** `rg -c` counts 76 lines naming `data-pay-next` or the next-share words in five
  suites (36 in `till-app-handheld-pay.test.ts`, 23 in `bill-pay-dialog.test.ts`, 11 in the
  split-equally suite, 5 in the a11y suite, 1 in `till-app-current-bill-pay.test.ts`); those that
  read a share's label move to the new words, the rest stay.
- Guides: `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`;
  `apps/till/src/i18n/strings.test.ts` for the Spanish words.

**Pictures**, never committed: 390 × 844 light and dark beside `ba` 4; 844 × 390; a till at
1280 × 800; English and Spanish; card with tip, cash with change, own receipt sent and not printed,
card in progress (a phone), slip printed, 7 guests. Differences listed: "Paid" for "Split equally";
the tick; Back to Table 4 and the slip note; corners 8 px for 10; the kept warnings.

## Size and the cut

| Task | What | Size | Tool calls |
| --- | --- | --- | --- |
| O3a | `paid-screen.ts`, its words, design-system | ~150 product, ~220 tests | ~50 |
| O3b | the run, the rules, `share-paid.ts`, the dialog | ~120 product, ~380 tests | ~70 |
| O3c | the receipt line, cash change, guides, docs | ~40 product, ~180 tests | ~45 |

One PR, three implementer tasks (question 6). About five hours.

## The watcher's clear (29 November, 23:31)

The plan is cleared with every recommendation below taken, including: a share card left pending on
a till ends the split and shows today's form (9a); the 30 px sentence as
`calc(var(--wt-font-size-xl) + var(--wt-space-2))` (4); money owed with no guest left: a phone
keeps today's window, a till ends the split and shows today's form (7); focus on Paid goes to the
back control (11). Tests: keep each case to a behaviour a person would see, with no duplicates
across layers. Lane P reads the pictures, then the owner, before landing.

## Questions the watcher answered

1. **Title "Paid" or "Split equally"?** `ba` 4 draws "Split equally"; §7.11 says every Paid screen
   reads "Paid". Recommended: "Paid" (§14.1: the text wins), listed as a difference.
2. **What the receipt line says.** Recommended: the four branches above, saying only what the till
   can know; the fix for a missing printer stays O9's.
3. **Cash on Paid.** Recommended: the sentence is the share plus tip for card and cash alike, with
   "Give {amount} in change" under it from the answer's change; the amount handed over is not shown.
4. **The 30 px sentence.** Recommended: `calc(var(--wt-font-size-xl) + var(--wt-space-2))`, 30 px
   as drawn with no new token, as `till-hours-screen.ts:53-55` does on the same part; the plan's
   first version took §14's 22 px, which shrank the frame's line by a quarter.
5. **Next with a card still at the reader (a phone).** Today the button drops its count (1477).
   Recommended: show "Next: Guest 3 · €24.43": the phone follows that card, and the share's Pay it
   opens is checked again (`bill-allocation.ts:138-152`).
6. **One PR or several?** Recommended: one PR, three tasks; O3a alone shows nothing to staff.
7. **Money still owed with no guest left in the run** (a dish added after the last share was
   worked out). Recommended: on a phone, today's window with "Take the next"; on a till, the run
   ends and today's form shows, since a till has never shown that window.
8. **Leaving Pay forgets the split** (the run lives in the window, `bill-pay-dialog.ts:382`), as a
   phone does today. Recommended: keep it so; the server keeps no record (§13).
9. **A share's card left at the reader on a till.** (a) End the run and keep today's form, as
   above; (b) start the re-read loop on a till too, by dropping `till-app.ts:21953`'s handheld
   check, so a till follows the card and keeps Paid. Recommended: (a), the smaller and safe one:
   (b) changes how a till follows every card left pending (a whole bill too, through
   `#onPendingEnded`, 22050-22117), in a file 121 lines under its cap.
10. **Back from Split equally after "Change the number of guests"** lands on Pay's ways, not on
    Paid. Recommended: keep it, as Split equally's back is labelled "Pay".
11. **Focus on Paid.** Recommended: the top bar's back, as the other payment panels; the
    alternative is Next, which a till's keyboard user would reach with one Enter.

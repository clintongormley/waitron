# O3: Split equally, between guests (lane O, TILL-REDESIGN-PAY-2)

**For the reviewer:** check that the till's next guest is charged exactly what the phone charges
today (the `shareOf` the run sends, "Money and safety"), that nothing the frame drops was guarding
money (the list under "Gone"), and that the new Paid file is small enough for O9 to extend.

## Staff can use

After one guest of a Split equally pays, on a phone or a till, Pay shows a full **Paid** screen
instead of today's small window: a green tick, "Guest 2 paid", "€24.43 by card" (or "€30.00 in
cash" and the change to give), and where the receipt went. Under it, the list of guests shows who
has paid, how and with what tip, with the next guest marked. **Next: Guest 3 · €24.43** opens that
guest's Pay. **Change the number of guests** opens Split equally to share out what is left again.
**Print payment slip** prints once, if the guest asks, then reads "Slip printed". **Back to Table
4** leaves Pay. A till now keeps the split from guest to guest, as the phone already does, so the
waiter no longer sets the number of guests again after each payment. Not covered: Counter (it
keeps its typed count and today's window), and the last guest, whose payment still opens today's
receipt screen until O9.

Sources: spec §7.7, §7.9 item 4 and "Each share is fixed", §7.10 ("The amount block", "The list of
shares"), §7.11 "Paid", §13 (pass 3, "Split equally is kept by the screen"), §14 (sizes), §14.1,
§14.2, §14.5 "Split equally"; frame `ba` 4 (`html/ba-light.html`, `ba-dark.html`, `base.css`) and
`k` 4 for the facts rows O9 adds; the order plan's O3 row (line 44) and "Shared pieces" (25-29);
the O2 plan's line 141. Lines are `main` at `28f4b88777`, read, not run, unless a run is named.

## Should this exist?

The owner asked for it (§7.9 item 4 and §13, both in pass 3, which the spec's Status line records
as approved on 26 November). Simplest alternative: one line, letting `#offerNext` run on a till
(`bill-pay-dialog.ts:692`), which keeps the split but leaves today's small window, which §7.9 item
4 and `ba` 4 replace. That line is the core of task 2; the screen is the rest. Size: about 260 new
product lines and 650 of tests, no generated files.

## What a till and a phone do today

- **The phone keeps the split; the till does not.** After a payment, `#accept` clears the form
  (`#startAgain`, `bill-pay-dialog.ts:736-753`: `splitShown`, `ownReceipt` and `people` among it,
  737-742), then records the share only on a handheld (`:692`). `#offerNext` (703-708) adds the
  guest to the run (`state/share-run.ts:62-80`), puts the guests left back in `people` (706), and
  sets `nextOffered` while money is owed (707).
- **The phone's between-guests window** is `#nextActions` (1476-1508), inside a small window, not
  full screen (`render`, 1102-1113: full screen only while `#opening` or Split equally shows; and
  `#opening` is false while `nextOffered`, 1021-1032). It shows the balance list (`#balance`,
  1575-1606), "Payment taken." and "€26.88 by card on Reader 2" (`#taken`, 1444-1464), a Print
  payment slip button (1449), the bill's payments (`#payments`, 1545), the phone's notices
  (`#notice`, 2085-2087), and Close with **Take the next (3 of 3)** (`next-share-label.ts`).
  Take the next sets `#leftTaken`, so the next guest's Pay opens (1494-1501).
- **A till** after a share shows the old radio form in the small window with "Payment taken." and
  the slip button (`#taken`'s till branch, 1450; `#form`, 1731). Its Split equally then starts by
  O2's rule for money taken with no record: 2, "How many guests are still to pay?"
  (`bill-pay-dialog.split-equally.test.ts:131-140`).
- **The last guest** settles the bill: the answer carries the invoice (`apps/server/src/bill-payments.ts:209-229`)
  and the app closes Pay for today's receipt screen (`till-app.ts:22600-22610`, `#showPaidTicket`
  22690-22711). O3 leaves that path alone.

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
  "Guest 2 paid" (drawn 13 px muted, the block's own `sm`); the sentence in its amount slot, "€24.43
  by card" or "€30.00 in cash", the share plus its tip (§7.11's "€80.52 by card" includes the tip);
  drawn 30 px bold tabular, built at `--wt-font-size-xl` (22 px, §14's "20 and over") through
  `wt-amount-block::part(amount)`, so lane I's piece is not edited (question 4); the breakdown slot
  holds where the receipt went (14 px muted, the block's `md`), and for cash a second line, "Give
  €5.57 in change", in the text colour (question 3).
- **The list** (`wt-share-list`, lane O's, unchanged): margin 10 px from top and bottom and 12 px
  from the sides, as `split-equally.ts:61-63`. Paid guests `paid` with "card · tip €2.44" or "cash ·
  no tip" (`share-pay.ts:34-39`), a card still at the reader `pending` "card in progress"
  (`share-pay.ts:52`), the next guest `current` with the new detail **"next"** (`ba` 4; today the
  current row always says "paying now", `share-pay.ts:59`), the rest `due`.
- **"Change the number of guests"**: a centred `wt-button variant="ghost"`, 14 px bold primary text,
  44 px to tap (drawn 6 px padding), under the list.
- **Foot** (`wt-foot-button-bar`, lane I; drawn `padding: 10px 16px 24px`, 8 px apart, 52 px
  buttons, the bar's own values): **Next: Guest 3 · €24.43** (primary); **Back to Table 4**
  (secondary), which §7.11 adds and `ba` 4 does not draw; then in the `link` slot **Print payment
  slip** (ghost) over a muted 13 px note, "Only if the guest asks. It prints once." (§7.11). Once
  printed the link becomes muted text, "Slip printed", which does nothing; a failed print keeps the
  link and today's alert (`pay-equipment.ts:520-537`). Shown only where today's button is
  (`till-app.ts:11203-11233`: a slip printer, and a payment id the reader does not slip itself).
- **Phone on its side (844 × 390)**: the tick and amount beside the list, as Pay's
  `@media (max-height: 480px) and (orientation: landscape)` grid does (`quiet-pay.ts`).
- **A till at 1280 × 800**: the screen covers what Pay covers.

**Where the receipt went** (question 2): with "own receipt" answered Yes, "Receipt printed on
{printer}", naming the device's receipt role from the equipment the app already passes
(`till-app.ts:11312`; `resolved.name`, `api/device-session-api.ts:203-216`); the server queues that
receipt "on the receipt printer `printers` resolves", its comment says (`apps/server/src/bill-advances.ts:83-95`),
and the answer does not say which. Otherwise "On the bill's receipt at the end", or "On the bill's
full invoice at the end" on a bill set for a full invoice (`invoice`, `till-app.ts:11291`).

**Gone, as `ba` 4** (none guards money): the small window and its heading (`#heading`, 1401-1406);
the balance list (Total, Received, Card payment in progress, Still to pay: the subtitle and the list
carry them); "Payment taken."; the reader's name; the bill's payments, **unless** the bill holds a
payment that is not the split's (`holdsOtherPayments`, `share-pay.ts:104-124`, O2b-2's rule); Close
(Back to Table 4 does it, through `#requestClose`, 546-549).

**Kept although `ba` 4 does not draw them**, each a money or safety need: the reader's capture
warning (`#captureWarning`, 1424-1433: the card was charged a different amount); a refund notice
and the credited line; a card still at the reader, as today's block (`#uncertain`, 1466-1474) in
the tick and sentence's place; the phone's sticker notices (`#notice`); a refusal, such as
`payment_slip.capture_failed`, as the bottom message above the foot (1480).

## What changes, file by file

**Task 1, O3a: the Paid layout (nothing staff see changes).**
- New `apps/till/src/widgets/paid-screen.ts`, `till-paid-screen`, about 140 lines: a `LitElement`,
  so O9 can place it from the app's receipt path as well as from Pay. In: `backLabel`, `title`,
  `subtitle`, `label`, `sentence`, `receiptLine`, `extraLine` (the change), `next` (label or none),
  `backToTable` (label, or none where the next step is that), `slip` (today's `PaymentSlipAction`,
  `pay-equipment.ts:515-518`, or none). A default slot for what sits under the amount: the share
  list here, `k` 4's facts or the bill box in O9. Out: `paid-next` and `paid-back` (the top bar and Back to Table 4)
  (the till names its own events plainly, CLAUDE.md §3). Composes `wt-full-screen-panel`,
  `wt-top-bar`, `wt-amount-block`, `wt-foot-button-bar`, `wt-button` and `wt-icon`; copies none.
  The slip link is its own small function in this file; `paymentSlipButton` stays for the receipt
  screen (`settlement-document-dialog.ts:202-204`) until O9.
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
- New `widgets/share-paid.ts`, about 80 lines: builds the screen's inputs from the run, the
  balance and the equipment (the sentence from the last share's amount, tip and method,
  `share-run.ts:9-17`; the next guest's share as `equalShare(outstanding, run.left)`, as the share's
  Pay works it out, `share-pay.ts:75-98`), and returns the `till-paid-screen` with the list inside.
- `widgets/bill-pay-dialog.ts` (2,466 of its 2,500 cap, `scripts/product-file-size-limits.json:41`),
  about 25 lines: `#accept` records the share when `handheld || #splitsOnScreen` and the way is
  Split equally (692; a till's other ways keep today's form); `render` draws the new screen, full
  screen, while `nextOffered` and the run has a guest left (1102-1134); Next does what Take the next
  does (1494-1501); Change the number of guests does the same, then `#openSplit` (1337-1344), whose
  starting rule already keeps the run's count and ticks its guests (`split-equally-pay.ts:24-57`).
  If the file reaches its cap, `#uncertain` moves to `share-paid.ts`. Next keeps `data-pay-next`
  and Back to Table 4 `data-pay-close`, so tests that only press them stay as they are.
- Unchanged: `till-app.ts` (25,129 of 25,250), the request, the slip's request, and the old window,
  which stays for An amount and Items on a phone (O9, O10, O12) and for Counter.
- Strings: `split_equally.next` ("next", "siguiente"), `split_equally.next_guest` ("Next: {guest} ·
  {amount}", "Siguiente: {guest} · {amount}"), `split_equally.change_count` ("Change the number of
  guests", "Cambiar el número de comensales"), `split_equally.guest_paid` ("{guest} paid", "{guest}
  ha pagado"), `paid.receipt_printed` ("Receipt printed on {printer}", "Ticket impreso en
  {printer}"), `paid.receipt_at_end` ("On the bill's receipt at the end", "En el ticket de la cuenta
  al final") and `paid.invoice_at_end` ("On the bill's full invoice at the end", "En la factura
  completa de la cuenta al final").
- Guides, English and Spanish: "Continue with the next guest" (`apps/server/src/guide/en/table-service.md:1180-1185`,
  `es/…:1259-1264`): on a phone or a till, Paid shows who has paid; press **Next** for the next
  guest, or **Change the number of guests**. "Payment slips" (`en/…:287-289`, `es/…:306-308`):
  after a guest's share, **Print payment slip** under Next. `help.payment`
  (`apps/till/src/i18n/help-strings.ts:13-14`, 74-75) is unchanged: "After a part payment, go on to
  the next guest" still holds.
- `design-system.md` loose end, fixed here: the share list's `pending` state (added by O2b-2, #4602,
  `wt-share-list.ts:7`) is missing where the file says a card in progress is a `due` row (1070,
  7581).

## Money and safety

O3 does not change how a receipt or invoice is issued or filed, how a card is charged, or cash and
the drawer. The till sends the same `bill-pay-confirm`; a share's request is still `{ kind:
"share", shareOf }` (`bill-pay-dialog.ts:791-792`), divided by the server's `equalShare`
(`packages/orders-sales/src/bill-allocation.ts:80`). **What changes is where a till's `shareOf`
comes from**: the run's guests left (706), as on a phone today, not a count the waiter sets again.
The own-receipt question, which decides whether a share gets its own receipt
(`apps/server/src/bill-payment-settlement.ts:142-156`), is asked as today. The last guest's payment
issues the bill's invoice as today. The slip uses the app's one request per payment
(`till-app.ts:11235-11245`: no second request unless the first failed). No drawer code is touched;
the server still decides it by the device's profile (`apps/server/src/receipt-print.ts:212-220`).
**Lane O lands it**, after the full `/finish-branch` wave with two Codex run-it reviews (a payment
flow), lane P's "ready for the owner" and the owner's visual OK.

## Tests, written first

- **O3a** `paid-screen.test.ts`: the order (top bar, tick, label, sentence, receipt line, slot,
  foot); the tick's size and success tokens; the sentence at `--wt-font-size-xl`; Back to Table 4
  only when given; the slip link before printing, "Slip printed" as text with no button after
  (`queued`), and the alert with the link kept after `failed`; each event once.
  `paid-screen.a11y.test.ts`: axe in both themes for each slip state; the tick hidden from screen
  readers.
- **O3b** new `bill-pay-dialog.between-guests.test.ts`, each failing on `main`:
  - **a till** (handheld off): after Guest 1 of 3 pays, Paid shows, and Next opens "Guest 2 of 3"
    whose request sends `shareOf: 2` with no count typed (today: the old form and an empty count);
  - a phone at 390 px: "Paid" over "Bill 1 · €24.43 left", "Guest 2 paid", "€24.43 by card", rows
    paid, paid, current "next", "Next: Guest 3 · €24.43" (today: "Take the next (3 of 3)");
  - a tip in the sentence and on the row; cash with change; own receipt Yes naming the device's
    receipt printer, No, and a full-invoice bill;
  - Change the number of guests: Split equally with the paid guests ticked and the count kept; + to
    4 re-shares; Start opens "Guest 3 of 4";
  - a card in progress: today's block, the row "card in progress", Next per question 5;
  - a declined earlier card or a refund elsewhere under Paid ends the run and shows today's window
    (the cases at `bill-pay-dialog.split-equally.test.ts:677` and `783` keep passing);
  - the bill's payments shown only with another device's payment; Back to Table 4 closes Pay;
    Counter on a phone keeps today's window; 844 × 390 puts the list beside the amount; Spanish read
    from `strings.ts`.
  - App suite (`till-app-handheld-pay.test.ts`, and a till case): the slip prints once for the
    share's payment id; the last guest still opens the receipt screen.
- **Moving tests:** `rg -c` counts 76 lines naming `data-pay-next` or the next-share words in five
  suites (36 in `till-app-handheld-pay.test.ts`, 23 in `bill-pay-dialog.test.ts`, 11 in the
  split-equally suite, 5 in the a11y suite, 1 in `till-app-current-bill-pay.test.ts`); those that
  read a share's label move to the new words, the rest stay.
- Guides: `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`;
  `apps/till/src/i18n/strings.test.ts` for the Spanish words.

**Pictures**, never committed: 390 × 844 light and dark beside `ba` 4; 844 × 390; a till at
1280 × 800; English and Spanish; card with tip, cash with change, own receipt, card in progress,
slip printed, 7 guests. Differences listed: "Paid" for "Split equally"; the tick; Back to Table 4
and the slip note; the sentence at 22 px for 30; corners 8 px for 10; the kept warnings.

## Size and the cut

| Task | What | Size | Tool calls |
| --- | --- | --- | --- |
| O3a | `paid-screen.ts`, its words, design-system | ~150 product, ~220 tests | ~50 |
| O3b | the run, `share-paid.ts`, the dialog, guides | ~110 product, ~430 tests | ~80 |

One PR, two implementer tasks (question 6). About four hours.

## Questions for the watcher

1. **Title "Paid" or "Split equally"?** `ba` 4 draws "Split equally"; §7.11 says every Paid screen
   reads "Paid". Recommended: "Paid" (§14.1: the text wins), listed as a difference.
2. **What the receipt line says.** Recommended as above: the device's receipt printer by name for
   an own receipt (the till cannot see which printer the server used); otherwise "On the bill's
   receipt at the end", or full invoice.
3. **Cash change on Paid.** §7.11 does not mention it; today's window says "Give {amount} in
   change" (`bill_pay.taken_change`). Recommended: keep it as a line under the receipt line.
4. **The 30 px sentence.** No declared size is 30 px; §14 builds it at `--wt-font-size-xl` (22 px).
   Recommended: 22 px, listed; no new token.
5. **Next with a card still at the reader.** Today the button drops its count (1477).
   Recommended: show "Next: Guest 3 · €24.43", since the share's Pay it opens rechecks the amount
   (`bill.allocation_changed`, `bill-allocation.ts:136-152`).
6. **One PR or two?** Recommended: one; O3a alone shows nothing to staff.
7. **Money still owed with no guest left in the run** (a dish added after the last share was
   worked out). Recommended: today's window with "Take the next", as now; Split equally's starting
   rule then applies.
8. **Leaving Pay forgets the split** (the run lives in the window, `bill-pay-dialog.ts:382`), as a
   phone does today. Recommended: keep it so; the server keeps no record (§13).

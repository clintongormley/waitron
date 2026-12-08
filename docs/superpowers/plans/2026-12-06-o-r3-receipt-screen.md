# R3: the receipt screen (lane O, TILL-REDESIGN-PAY-3)

What staff get: a finished sale opened from Find a bill shows a screen headed "‹ Find a bill", the
receipt number over "Table 4 · 22:58 · Ana". The receipt sits on a paper card, laid out as the
printer prints it. Under it, one row per thing staff can do, each with a hint at its right end:
**Print again** (hint: this device's receipt printer), **Make it a full invoice** ("for a
company"), **Refund** ("up to €80.52"). Print again opens a sheet: Printer, Language (starting on
the guest's), and a filled "Print on Bar". Find a bill's waiting strip also lists card refunds still
waiting with no open correction. Change how it was paid is R4 and is not here.

Sources: spec §7.12 ("The receipt screen" items 1–3; Refund item 5), §7.13 ("The receipt screen"),
§14, §14.2; frame `bf` 1 and 2 (`html/bf-*.html`); the R3 row of
`docs/superpowers/plans/2026-11-26-o-till-payment-after-pay.md:108`; the watcher's notes in the
PAY-3 queue block (5 Dec 02:13, the full-invoice row look; 18:25, the waiting strip). Survey of
main at f30387a9e5; one fresh Claude read (findings folded in; its report:
`~/waitron-campaign-o/receipts/r3-plan/fresh-read.md`). Cleared by the watcher 2026-12-06 05:05 with five changes (folded in); question 1 with
the owner.

## How it is today (main)

- A Find a bill row opens `#openHistoricalReceipt` (`apps/till/src/till-app.ts:5603`), which
  renders `<till-ticket-view historical>` (14837–14879): the receipt (`renderReceipt`,
  `screens/till-receipt-preview.ts`), then plain buttons: Give back → Refund (`data-give-back`,
  `till-ticket-view.ts:886-893`), lane L's `till-receipt-full-invoice` (a full-width button with a
  hint, 897–902), Reprint (909–914), and a bottom "Back to Find a bill" (963–970). No top bar.
  On a device that may choose printers, a Print toggle (187–259) instead offers the original when
  none was printed (142–175, 228–235), a copy, and for a full invoice an A4 printer (221, 306–333);
  its combobox SAVES the device's printer (`equipment-change`, `till-document-delivery.ts:552`).
- Reprint (`screens/till-document-delivery.ts:230-306`) asks the language in a radio dialog when
  more than one copy language is offered (370), then `POST /api/transactions/:saleId/reprint
  {language}`. **The server takes no printer**: it prints on the device's receipt printer
  (`apps/server/src/transaction-receipt-api.ts:382-406`).
- `till-ticket-view` also draws the paid-not-handed-over ticket (`till-app.ts:5545`); the Paid
  screen's `till-settlement-document-dialog` extends it but overrides `render()` whole
  (`widgets/settlement-document-dialog.ts:26, 540`). Neither is historical; neither changes.
- `till-app.ts` is at its cap (15,835); `till-ticket-view.ts` is at 988 of 1,000.

## Split

| PR | What | Waits for |
| --- | --- | --- |
| R3a | Server: a reprint on a printer chosen for that print only | question 1 |
| R3b | The action-row size of `wt-choice-tile`, `printer`, `page` and `card-clock` icons; Find a bill's collection-window rows take it | nothing |
| R3c-1 | The receipt screen: top bar, paper card, action rows (Print again runs today's print) | R3b |
| R3c-2 | Print again's sheet | R3a, R3c-1 |
| R3d | Waiting card refunds with no open correction in Find a bill's strip | nothing |

Each leaves today's screens working.

## R3a: reprint on a chosen printer

`POST /api/transactions/:saleId/reprint` gains an optional `printerId`. It must be in this device's
receipt list (`readOfferedPrinters(tx, device, "receipt")`, `apps/server/src/document-printer-offers.ts:205-247`,
which leaves out a portable printer another device holds) or be the device's resolved receipt
printer, switched on and not deleted; otherwise a new `receipt.printer_unavailable`, "That receipt
printer is unavailable." (as `invoice_delivery.printer_invalid`). Absent: today's printer. Not
saved. The same list is read for the sheet. Client: `reprintTransaction(saleId, language,
printerId?)`. Tests first: the chosen printer gets the job; off, deleted, another kind, outside the
list, or a portable held by another device are refused with nothing queued; absent keeps today's;
zones still checked; the code passes `scripts/errors-reachable.test.ts`. About 40 production lines,
130 of tests. A device's print permission: full wave, two Codex run-it reviews.

## R3b: the action row

`bf`'s row against `wt-choice-tile` (`packages/ui/src/components/wt-choice-tile.ts`), which already
has `label` (16 px, `lg`), `hint` at the right end, a `leading` slot and `check-position="none"`:
it is 56 px and its hint `md`. A `size="row"` gives 52 px (`--wt-menu-row-height`),
`--wt-radius-md`, the hint muted 13 px medium, a 20 px leading icon in `--wt-color-primary-text`.
`wt-icon` registers `printer` and `page` (§14: no `menu-*` icons on these screens). Find a bill's
collection window's "Full invoice instead" (now `page`) and "Close as deferred payment"
(`apps/till/src/widgets/find-bill-dialog.ts:355-376`) take it (watcher 02:13). Tests: the tile's
look and a11y in both themes; the window's rows still open what they open. About 40 production
lines, 60 of tests. Light path, Codex run-it; pictures beside `bf`'s row.

As built (2026-12-06, watcher 09:41): Close as deferred payment takes a new `card-clock` icon; the
icon size is `--wt-menu-row-icon-size`; a hint with no room on the label's line drops under it, the
icon centred on the label and hint.

## R3c-1: the receipt screen

1. **Same element.** The tag, the till-app bindings and the tests' selectors stay. The found
   receipt's parts are drawn by a new `screens/till-receipt-screen.ts` (render functions taking
   plain values and callbacks; its styles there too), which `till-ticket-view`'s historical branch
   calls; the old historical buttons and bottom Back go from `till-ticket-view.ts`. No `#` member
   is made public; the view passes its own callbacks.
2. **Top bar** (`wt-full-screen-panel`, `wt-top-bar`): back label "Find a bill" (`backKey`, or
   "Back" for `returnTo: "origin"`), heading the receipt number, subtitle "{place} · {time} ·
   {person}" from the Find a bill row it was opened from (passed with it). Opened any other way
   (about ten callers of `#openHistoricalReceipt`) there is no subtitle.
   As built (2026-12-06, watcher 22:23): the band above the top bar is the till frame's page
   padding, as on Find a bill, which opens this screen; it stays for now, and a follow-up removes it
   from every screen opened over the till at once. (2026-12-07: that follow-up,
   `feat/o-drill-screen-edge`, takes it away; every drill screen with its own top bar reaches the
   window's edges, design-system.md, "Screens opened over the till with their own top bar".)
3. **Paper card**: `renderReceipt` on `--wt-color-surface`, 1 px border, 4 px corners,
   `--wt-shadow-1`, monospace 12.5 px, dashed rules between its parts, as `bf` 1. The full invoice
   line, outside-card facts, a full invoice's delivery block and the taken-off-by note stay in
   today's look between the card and the foot, each for its own reason: a full invoice's delivery
   block carries its print and email state, which no frame draws (watcher, 05:05: agreed); the
   outside-card facts (another card machine's name and operation number) are what staff read back
   when a guest disputes that payment, and `bf` draws only a reader card's line ("Card ··4821"),
   so no frame shows where an outside payment's facts go; the taken-off-by note is the record of
   who removed lines from this receipt, which the printed receipt does not carry.
   As built (2026-12-06, after lane P's design review): a plain receipt's email action and email
   state also stay there, since emailing it has no other control on the screen; its print status
   shows once Print again is pressed, or from the start when the print failed or its status could
   not be read.
4. **Foot**, R3b's rows, each only when today's condition holds: Print again (`printer`; hint the
   device's receipt printer, `delivery.receiptEquipment.resolved.name`; `canPrintReceipt`; runs
   today's print: the Print toggle's choices on a device that may choose, else today's reprint),
   Make it a full invoice (`page`; lane L's component draws its make/show states as the row, its
   refusal line unchanged), Refund (`undo`; hint "up to {amount}": what is left on the receipt,
   `appliedRemaining + tipRemaining` over every tender, as the frame's €80.52 is bill plus tip and
   the Refund screen limits by every way, `widgets/give-back-draft.ts:122`; no hint until that read
   answers). Keeps `data-give-back`, `data-test="reprint"`, and `data-back-to-find-bill` (on the
   top bar's back).

Tests first, each behaviour in one place (watcher, 05:05): `till-receipt-screen.test.ts` covers
what shows and when (the top bar with and without a row, each row's condition and hint, the Refund
sum: cash and card, a tip, a tender with a refund pending, the paper card's look);
`till-ticket-view.test.ts` keeps what a tap does (the events, the reprint call, Back). Its
historical cases that only check what shows move to the new file, as strict; the rest stay. About
160 production lines, 250 of tests. Light path (watcher, 05:05: screen only, no risk trigger; the
Refund hint is display only and the server still limits a refund): one Codex run-it review.

## R3c-2: Print again's sheet

As built (2026-12-07): the sheet is `wt-row-actions` in `bottom-sheet` mode, as
`widgets/device-sheet.ts` uses; `packages/ui`'s `wt-sheet` is a fold-out bar with no scrim or
handle. A bill's original receipt prints only on the device's own receipt printer, since that route takes no
printer.

`wt-sheet` (§7.11: scrim, 16 px top corners, handle), "Print again" bold 18 px; Printer
(`wt-combobox`, 48 px, muted label: R3a's list, the device's printer first, and for a full invoice
today's A4 printers); Language (`wt-combobox`) only when more than one copy language is offered,
starting on today's default (`filedLanguage ?? invoiceLocale`, `till-app.ts:15576`), the guest's
marked "· the guest's" as `bf` 2 (the owner dropped the marker on
2026-12-07: language names only); a filled "Print on {printer}" with the printer icon. It prints
the original when none was printed, else a copy, as the toggle does today. It replaces, on this
path only, the radio language dialog and the Print toggle; the bill's language dialog
(`till-app.ts:15585`) and the paid-not-handed-over ticket's toggle stay. The sheet's state lives in
the new file, so `till-app.ts` stays at or under its cap. Tests: defaults, one language hides
Language, Print sends printer and language, the original-first case, an A4 printer for a full
invoice, a refusal shown in the sheet. `till-app` tests that reprint a found receipt gain the
sheet's Print step (listed in the PR's changed test checks). About 120 production lines, 200 of
tests. Light path, one Codex run-it review (watcher, 05:05). Pictures for R3c-1 and R3c-2 beside `bf` 1 and 2: 390 × 844, 844 × 390,
1280 × 800, 800 × 1280; light and dark; English and Spanish; a full invoice found; a receipt
already made a full invoice; nothing left to refund. Lane P's finish review, then the owner.

## R3d: waiting card refunds in the strip

Find a bill's "refunds under way" lists only open corrections (`listOpenInvoiceCorrections`,
`apps/server/src/invoice-corrections.ts:462-489`, served by `GET /api/invoice-corrections` at
`invoice-correction-api.ts:178-189` behind a till session and zone-limited through
`saleScopeInZones`, read at `till-find-bill-screen.ts:342`). It also lists card refunds still
waiting on the card company with no open correction (Cancel and refund's plain refunds, a tip-only
refund, the older single-payment refund; spec §7.12 Refund item 5), each opening its sale's refund
screen. No read the till can call lists them today: the nearest,
`GET /management-api/payments/tender-refunds` (`payments-refunds-routes.ts:149-182`), needs
`PAYMENTS_MANAGE`, ignores zones and keeps refunds linked to a correction.

**The read (watcher change 1):** a new `listWaitingCardRefunds(tx, inZones)` beside
`listOpenInvoiceCorrections`: `refunds` (`packages/db/src/schema/refunds.ts:27`) with `state =
'pending'`, `method = 'card'`, `manual = false`, `sale_id` not null (an open bill's refund has
none), and no `invoice_correction_refunds` row joining it to an `open` correction; zone-limited by
`saleScopeInZones(refunds.saleId, inZones)`; oldest first; each a `TenderRefundView` plus the
invoice number. A refund not yet sent counts as waiting too (the recovery job sends it). The same
route answers `{ corrections, waitingRefunds }`; the till client returns both. A row shows the
invoice number, "waiting" and `appliedAmount + tipAmount`, and opens the sale's receipt and refund
screen by sale id as a correction row does (`#onFindCorrectionOpen`, `till-app.ts:5774-5783`, which
reads only `saleId`; the event is widened to `{ saleId }` so `till-app.ts` grows by nothing).

Tests first: a waiting card refund with no correction appears; completed, failed, cash, another
card machine's, an open bill's, or one linked to an open correction do not (the last appears once,
as its correction); a refund in another zone does not; the strip counts both kinds and a refund row
opens its sale's refund screen. **Re-estimated:** about 100 production lines (read 35, route and
types 15, strip rows and strings 50) and 220 of tests. Full wave (a zone-scoped read), two Codex
run-it reviews.

Added 2026-12-06, after lane P's design review (watcher, 09:41 and 09:46): the strip's list is one
list, oldest first; both reads also carry each sale's place (`readSalePlaces`), which the strip's
second line names for the list's first row. See PR #5337.

## Questions

1. Print again's printer: **for that print only** (recommended: a guest's copy on another printer
   should not move where this device's sales print; the full-invoice delivery route already takes
   a one-off printer), or saved as the device's printer as today's toggle does (no server change,
   R3a goes)?
2. A full invoice's delivery block and the other kept notes stay in today's look on this screen (no
   frame draws them). Agree?

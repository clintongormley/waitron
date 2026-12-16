# A1770: a full invoice's replacement goes out like a full invoice

_2026-12-02: the owner renamed the English heading from "Put this right" to **Fix** ("Fix, instead of put this right"; lane L `questions.md`, "WATCHER 2026-12-02 00:30 — #4912"). Read "Put this right" below as the Fiscal filing case dialog's **Fix**; its button is **Send the replacement**._

**Item.** A1770, follow-up to A1407 (Put this right for a full invoice AEAT refused as dated in
the future, which files a replacement corrective invoice, an "R4 S", naming the same customer;
switched on in #4882, 11a515efd3). Branch `feat/a1770-replacement-delivery`, worktree
`~/workspace/worktrees/waitron-feat-a1770-replacement-delivery`, base f717548ac5.

**The ask.** Asked "(a) leave it ... or (b) queue a small item so an R4 is delivered like the full
invoice it replaces (email and office printer)", the owner chose on 2026-12-01 15:56 **"Email it
like a full invoice (Recommended)"**: "the replacement is emailed and printable on the office
printer, like the full invoice it replaces". The label is recorded in `~/waitron-campaign-l/questions.md`,
heading "WATCHER 2026-12-01 15:56 — A1407"; the option text in the watcher's A1770 block of
`~/waitron-campaign-l/queue.md`.

**Outcome.** When an administrator presses **Put this right** and Waitron files the replacement,
the box emails it at once when the refused invoice (or the newest corrective of it) went by email,
to that address. Otherwise nothing is sent by itself and the message says to print or email it from
**Find a bill**: Put this right runs on the dashboard, often days after the sale, so a sheet
printed by itself on the office printer would have nobody to hand it to ("printable", not
"printed"; the watcher may ask for the automatic office print instead). On a till, Find a bill and Reprint treat the
replacement as they treat any corrective full invoice: **Invoice** (office printer), **Send by
email**, the delivery panel, and alerts when its delivery fails. Nothing filed with AEAT changes.

**Cleared** by the watcher 2026-12-01 20:12 (`~/waitron-campaign-l/questions.md`; full read
`~/waitron-campaign-shared/codex-review/plan-l-a1770-2011.out`), without the automatic office print,
with three changes now written below: test each rule once; the hook also reads `sent`; two pull
requests. **PR 1 (Tasks 1, 2, 5):** the till offers the replacement on the office printer and by
email. **PR 2 (Tasks 3a, 3b, 4):** the automatic email at Put this right and the `packages/module`
hook. Fiscal: the owner lands both.

## Why the replacement is left out today (read, not run)

`deliversAsFullInvoice` and its SQL twin (`packages/orders-sales/src/invoice-selection.ts:32-51`)
admit a sale that names a customer unless it replaces another; #4560 (9eae032090) left the R4 out
on purpose while it was off. The only customer-naming sales are F1, R1 and R4
(`readInvoiceTyping`, `packages/orders-sales/src/invoice-typing.ts:153-170`; a receipt's credit
names nobody, `packages/core/src/record-reissue.ts:104-119`), so widening makes the rule "names a
customer". `printsAsFullInvoice` already includes R4 (`invoice-typing.ts:47-49`). Put this right
sends nothing now: the route (`packages/fiscal-verifactu/src/record-remedy-routes.ts:42-133`) runs
`applyReplacementInvoiceRequest` (`record-remedy-replacement.ts:26-93`) then
`applyCorrectiveInvoice` (`record-remedy-corrective.ts:66-199`), which file and return. The email
contact of an R4 already comes from the invoice it replaced (`apps/server/src/sale-letterhead.ts:66-87`),
and an R4's email already gets the corrective title and the privacy notice
(`apps/server/src/invoice-email.ts:40,69`).

## The places

Widened by the shared rule (no edit beyond the rule): `apps/server/src/invoice-delivery.ts:60`
(reserving an A4 or receipt delivery), `transaction-receipt-api.ts:113` (Find a bill email) and
`:149` (status), `invoice-delivery-status.ts:310` (delivery status), `invoice-delivery-actions.ts:99,238`,
`document-printer-offers.ts:133` (Invoice document offered, till and dashboard),
`invoice-print.ts:99` (receipt resend tracked), `print-job-reprint.ts:242` (copy tracked as
duplicate), `invoice-document.ts:46,84` (A4/email document), `alert-sources.ts:694,711`
(undelivered-invoice alert). Hard-coded lists that need their own edit:

| Site | Change |
| --- | --- |
| `apps/server/src/receipt-print.ts:527` `enrollExplicitInvoiceReceipt` (F1 or R1) | use `printsAsFullInvoice(ticket.invoiceType)` so a person's receipt print of an R4 is tracked as its delivery |
| `apps/server/src/transaction-receipt-api.ts:408` Reprint's R1 branch | R1 or R4 (original while none completed, then tracked duplicate); the `corrects.inFull` branch (`:434-446`) stays for the receipt's replacement (R5) |
| `apps/till/src/screens/ticket-delivery.ts:19-22` the till's copy (F1 or R1) | F1, R1 or R4; its ~25 uses in `till-app.ts` and `till-ticket-view.ts` follow |
| `apps/till/src/till-app.ts:9699` Print routed through Reprint for R1 | R1 or R4 |
| `apps/till/src/screens/till-ticket-view.ts:286` original offered on Find a bill for R1 | R1 or R4 |
| `apps/till/src/screens/till-ticket-view.ts:896` "Corrective invoice delivered" wording for R1 | R1 or R4 |
| `apps/server/src/invoice-document.ts:50-57` `readCustomerInvoiceDocument` | now the same rule as `readInvoiceDocument`: fold into it (one caller, `invoice-customer-data.ts:153`) |

Stay as they are: `till-app.ts:8170` (give-back's `fullInvoice` is about correcting, F1 or R4
already); `receipt-print.ts:797` (non-F1 email check, R4 behaves as R1); `corrective-delivery.ts:57-146`
(`readPreviousCorrectiveWay` must keep skipping replacements; `readWayOf` already reads an R4's own
way, else the replaced invoice's, so an R1 against an emailed R4 follows the R4); `reserveInvoiceDelivery`'s
email path already admitted any sale (`invoice-delivery.ts:60`).

## Tasks (each one implementer, test first)

1. **Server rule.** Failing first: flip `packages/orders-sales/src/invoice-selection.test.ts:90-169`
   to expect the replacement selected in JavaScript and SQL. Then `invoice-selection.ts:32-51`
   becomes "names a customer"; narrow the row type to `{ counterpartyTaxId }` and drop the
   `correctsSaleId`/`replacesOriginal` columns callers selected only for it (#4560 added them).
   Fix `receipt-print.ts:527` and `transaction-receipt-api.ts:408`; fold `readCustomerInvoiceDocument`.
   Flip the server tests below. Run those files and `pnpm --filter @waitron/server exec tsc --noEmit`.
2. **Till.** Failing first: flip `till-ticket-view.test.ts:2587-2625`. Then the four till edits.
   Run `till-ticket-view.test.ts`, `till-ticket-view.a11y.test.ts` (R4 case at :322, now with the
   delivery panel) and the till's Find a bill tests.
3a. **The seat and its call** (cross-package contract: full review). Failing first in
   `packages/fiscal-verifactu` with a fake seat: the fresh path of a full invoice's replacement
   calls it once with the R4's id and the person; a receipt's replacement (R5) does not; the
   replay (same action key, `record-remedy-corrective.ts:104-128`) does not call it again; a seat
   that throws leaves the R4 and the case event committed (`record-remedy-replacement.test.ts`
   style). Then: an optional seat `sendReplacement?(tx, { saleId, personId })` on
   `ModuleRouteContext` (`packages/module/src/module.ts:108-133`; that file is at 1,747 of its
   1,750-line cap, so the seat's type lives in a new file and module.ts gains one import and one
   line); `applyCorrectiveInvoice` calls an optional `afterIssue` of the remedy only on the fresh
   path (after `recordCaseEvent`), passing `personId` from `:77`; `applyReplacementInvoiceRequest`
   sets it when the target is an F1. Widen the context types it needs at
   `record-remedy-routes.ts:43` and `record-remedy-replacement.ts:30`.
3b. **The server's send.** Failing first, a new `apps/server/src/replacement-sent-when-filed.test.ts`
   driving the remedy route (`POST /management-api/fiscal-records/remedy`, kind
   `replacement-invoice`) for an F1 whose way was (a) email: an email delivery `original`, request
   key `replacement:<R4 id>`, same recipient; (a2) email, then an R1 of it sent to another address:
   the R1's address; (b) email with no transport or no contact: a failed unsent attempt (so it
   alerts); (c) A4, a receipt printer, or never: no attempt; (d) a repeated request: no second
   attempt, and the replay's `sent` equals the first answer's; (e) the way read throws: the R4 and
   the case event still commit and a failed unsent attempt is recorded. Then the server's
   `sendFiledReplacement` (new file beside `corrective-delivery.ts`) does ALL its work — the way
   read through `readWayOf` (`corrective-delivery.ts:120-137`, exported for it), the email
   availability check and `reserveInvoiceDelivery` or `recordUnsentInvoiceDelivery` — inside
   `optionalDocument` (add the operation name at `optional-document.ts:4-11`), as
   `sendFiledCorrective` does (`corrective-delivery.ts:484-575`), email branch only. Wire it in
   `apps/server/src/boot.ts:3371-3403` with `paidMail.invoiceEmailAvailableIn` (boot.ts is at
   4,974 of 5,000). The route's answer gains `sent: "email" | null`, read on both the fresh and
   the replay path from the delivery row keyed `replacement:<R4 id>`, never from the seat's
   return: the hook gains a second seat beside `sendReplacement`, `replacementSent(tx, saleId)`,
   which the route calls on both paths. Test (b) also asserts that a failed, unsent attempt
   answers `sent: null`.
4. **Dashboard message.** Failing first in `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts`:
   after a full invoice's replacement, the message says whether it was emailed. Replace
   `put_right.replace.issued_full` (`dashboard/strings.ts:299`, ES `:717`) with two keys:
   emailed to the customer / not sent (print it or email it from Find a bill). English and
   Spanish.
5. **Guides and backlog.** Below.

## Checks that change deliberately (owner's answer of 2026-12-01)

**Test each rule once (watcher, 20:12; the owner's 2026-11-09 test rule):** `deliversAsFullInvoice`
is tested in `invoice-selection.test.ts`. The 15 server cases below that would flip to the
corrective's answer are DELETED, not flipped, and listed under the PR's "Changed test checks" citing
that rule. Replacement cases stay only at `receipt-print.ts:527`, `transaction-receipt-api.ts:408`,
the four till edits, and the alert for a replacement whose earlier receipt print failed for good.
The list below is kept as the inventory of those cases.

- `packages/orders-sales/src/invoice-selection.test.ts:90-169`: replacement left out → selected; title too.
- `apps/server/src/receipt-issuer.test.ts:355-376`: one row selected → two (the full invoice and its replacement).
- `apps/server/src/corrective-invoice-delivery.test.ts:217-375`, eight cases (`it` at 218, 226,
  235, 244, 276, 301, 317, 351): R4 refused A4 / no status / no A4 document / receipt only /
  untracked resend / no alert / untracked copy / receipt print not enrolled → each asserts the R4
  behaves as the R1 beside it, with the same exact rows (`toEqual`, not looser). `:425-432` (R4 has
  no department) stays.
- One case each, found by running the widened rule alone against the server suites (15 failures;
  the reviewer's run, 2026-12-01): `document-printer-offers.test.ts:194`,
  `invoice-delivery-status.test.ts:580`, `invoice-delivery.test.ts:457` (two cases),
  `invoice-document.test.ts:535`, `invoice-print-api.test.ts:814`,
  `transaction-receipt-api.test.ts:1361` (an R4 alert case). Each flips to the full-invoice answer
  with the same exact rows.
- `apps/till/src/screens/till-ticket-view.test.ts:2587-2625`: "no A4 choice on a replacement" and
  "treated as a receipt" → offers Invoice and email, and behaves as a full invoice with no print status.
- Stay: `transaction-receipt-api.test.ts:1224-1352` (replacements there name nobody, R5);
  `corrective-sent-when-filed.test.ts:449-490` (they call `recordReplacement` directly, which sends
  nothing). Never touched: the golden huella test, `inmutabilidad.test.ts`.

## Guides and backlog

- `apps/server/src/guide/en/fiscal-filing.md:44-47` and `es/fiscal-filing.md:48-51`: the full
  invoice's replacement is emailed by itself when the refused invoice went by email; otherwise
  print it (receipt or office printer) or email it from Find a bill. Drop "prints on a receipt
  printer only".
- `apps/server/src/guide/en/table-service.md:299-301` and `es/table-service.md:317-320`: drop the
  exception sentence; a replacement is a corrective invoice like the others there.
- `docs/backlog.md:1126` (A1407): replace "Waitron prints the replacement only on a receipt
  printer ... the owner's to decide" with what it does now and the owner's choice (2026-12-01).
  Dated note in `docs/backlog/fiscal.md` beside A1407's.

## Out of scope

Emailing a receipt's replacement (R5) when the receipt was emailed: not asked. Printing by itself
at Put this right, on an office or receipt printer (it runs on the dashboard, often days later;
see Outcome). Changing which
way an R1 filed against an R4 takes.

_2026-12-12 (A2011 part 3a): a receipt's replacement is now emailed too, or listed as undelivered._
_2026-12-16 (A2011 part 3l): the replacement of a printed receipt or full invoice now prints by
itself, unless the receipt was also emailed or the invoice's newest corrective went by email._

## Risks

- **Fiscal core untouched.** Files changed: `packages/orders-sales/src/invoice-selection.ts`,
  `packages/module` (one seat), `packages/fiscal-verifactu/src/record-remedy-{corrective,replacement}.ts`
  and its dashboard strings/screen, server delivery files above, till screens. None is
  `computeHuella`, chaining, numbering, `recordReplacement` or any record writer; the send runs
  after the record and case event are written, inside `optionalDocument`, so a failure cannot undo
  the filing. No migration.
  _2026-12-02, as built: the fiscal module also runs both seats inside a savepoint
  (`withRecoverableWrite`, moved to `packages/db/src/recoverable-write.ts`), so a failure the seat
  raises leaves the filing in place; an error that ends the whole transaction still undoes it._
- **Replacements filed before this lands** (pre-live test boxes only; switched on 2026-12-01) start
  showing a delivery panel, and one whose receipt original failed for good starts alerting
  (`alert-sources.ts:698-720`). A reset clears it; nothing to migrate.
- **A1643 PR 1a (#4897, open)** adds `correctionReason` to the fixtures of
  `invoice-selection.test.ts` and changes `record-replacement.ts`; its whole-credit R4 "I" is filed
  with `replacesOriginal` false, so it is already delivered as a corrective full invoice. If it lands
  first, keep its fixture fields on rebase; no behaviour overlaps.

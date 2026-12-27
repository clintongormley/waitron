# A2409: when both boxes corrected the same receipt

**If the old box corrected part of a receipt and the new box then corrected it too, the old box's records can never come back.** Pull request 1 makes them come back and says when one refund was corrected twice.

Status: pull request 1 was cleared by the watcher on 25 December 2026 at 21:30. The first draft's pull request 2 (the new box waits for the old one) was refused: corrections never wait. A small alert replaces it. The owner lands pull request 1. At 23:56 the watcher added Mark handled to its alert. On 26 December at 01:16 and 03:11 the watcher allowed 182 product and 410 test lines, for the alert's missed cases and a reopened bill's newest receipt, both found in review.

2026-12-26: a small follow-up comes first, asked for by the watcher on 25 December at 23:32 and 23:56 and on 26 December at 09:55: returned paper prints as a copy, Mark handled on `bill.excess_refund`, and the print state of the new box's own deposit correction. "Pull request 2" below is still to come. (2026-12-26: since built by A2467, see that section.)

2026-12-26: A2428 extended the alert to a reopened bill's refund that both boxes finished. What it leaves out is in the [backlog](../../backlog/fiscal.md#decisions-and-deliberate-limits).

2026-12-27: A2469 replaced the alert's rule and words. It names the receipt both boxes corrected, with no amount, and also speaks when both boxes sold one bill. What it leaves out is in the same place.

"Old box" is the one that died; "new box" is the spare that took over. A correction "by substitution" states a receipt's new total, and a part refund files one. A correction "by differences" states only the change, and a full refund files one.

## Should this exist?

1. **Need.** The queue entry says "one refund never leaves two corrections without anybody knowing". Without this, invoices really issued never reach AEAT. Doing nothing leaves "Will not return" or a reset, and both lose those records.
2. **True size.** One pull request of 80 to 182 handwritten product lines, and one of up to 40.
3. **Who approved it?** The watcher cleared pull request 1 as tried in the prototype, and asked for the small alert. The owner has not yet seen it.

## What happens today

Example: a 25.00 receipt. The old box gives back 5.00 in cash and dies, and the spare's copy is from before that. Staff then refund on the new box. Simplified receipts and full invoices behave the same.

| Old box corrected | New box corrected | On `main` |
| --- | --- | --- |
| part | all | **return fails** |
| part | part | **return fails** |
| part, then another part | part | **return fails** |
| all | part | arrives; the old correction then shows the wrong invoice number |
| all | all | arrives |

When it fails, the old box retries every 30 seconds and the database refuses the same rows each time. The old box's correction, everything it sold afterwards and all its working hours stay missing, and AEAT never gets those records. The new box only writes an "unknown" error in its log.

A second fault: SumUp pays one refund, the old box dies before its copy says so, and both boxes file a correction for it. Nobody is told. With a part refund the new box's own correction also blocks the return, with nobody pressing anything.

## Pull request 1: accept what the old box filed, and say so

Resets test venues.

- **Database rule.** `sales_restatement_names_latest` and `sales_one_restatement_uq` stop refusing a second correction only when it was filed by a box recorded as taken over (`handover_activations`). One box still restates a version once. The append-only triggers are untouched.
- **Names.** The tax office list and reprints assume one line of corrections. One shared query picks the version the filing box held, except in one three-box case kept in the [backlog](../../backlog/replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset).
- **Current version.** After the return the new box corrects its own version of the invoice, not the old box's, which is stored last (fiscal read, 26 December 2026). With three boxes the version of the box taken over last comes first. Lists, prints, Find a bill and the next filing share `newestVersionFirst`. The cost, one refused case, is in the backlog.
- **Alert.** `bill.corrected_twice` when a request was filed for a refund an earlier box sent, another box's correction of the same total has come back, and that box's returned corrections of the bill come to more than its own refunds made since. A reopened bill's refund has no request, so no alert comes when both boxes finish it (A2428). It names the invoice corrected and the money the request gave back. The payment check records it once for the new box's correction, with Mark handled, and never again for that correction. Nothing is undone. A box that takes over on a copy made before the press shows it again: these marks are not among the records an old box returns.
- **Adviser.** The question below goes on the adviser's list.

Run, not reasoned: a third box takes over before the old one returns; "Will not return" is pressed and the box returns after all; two equal refunds of one receipt; whether a returned correction is printed or emailed again.

**Rejected.** Storing the old box's correction as "by differences" would misdescribe a filed document. Loosening the index alone would leave the trigger refusing "part / all".

## Pull request 2: an old box's records have been refused for an hour

2026-12-26: built instead by A2467's second pull request, at once rather than after an hour (`apps/server/src/return-stop-alert.ts`).

Its own later pull request, up to 40 product lines. When an old box's records have been refused for an hour, the new box shows one alert that says so. Today it only writes "unknown" in its log. It covers every cause. Lane P reads its words. It holds nothing back.

## Reuse search

Searched with `git grep` in the worktree.

| Need | Existing piece used |
| --- | --- |
| Which box took over from which | `handover_activations` |
| Alert, with Mark handled | `recordIncidentOnce`, raised beside `bill.collection_refunded_elsewhere` by the payment check |
| Alert's words | `bill.corrected_twice` on the A2396 branch, without the words "in SumUp" |

Current design: no new screen; the Dashboard's Alerts list shows one more row. New pieces: `versionNamedBySql` (core) and `taken-over-correction.ts` (server).

## For the adviser

Two boxes each filed a correction by substitution of the same 25.00 receipt, one saying 20.00 and one saying 17.00. Is anything more owed once both are filed, and how is a refund of 25.00 corrected twice put right? The build does not wait for the answer.

## Tests

- `sales.test.ts`: a taken-over box's restatement stored beside its successor's, and after its successor's correction by differences; refused with no recorded takeover, a second time, and after its own correction by differences.
- `return-both-corrected.test.ts`: every record returns when both boxes corrected one receipt or full invoice; the list and the reprint name what each record names; a third box; the next correction goes on from the box's own version, for the customer Find a bill shows; the alert shows once, stays handled when records return again and on a later box's copy, and a second refund raises its own; a full invoice made before the refund, three boxes, and money from a deposit; a reopened bill keeps showing its own newest receipt.
- `correction-target.test.ts`: the version of the box in charge, and the version each correction names, after a return.

Existing assertions that change: `sales.test.ts` "refuses a second restatement naming the same sale" (the index now has two columns) and `tax-office-list.test.ts` "throws rather than guess…" (removed, because two ends are now legal).

## Size

```
Land-check: PR 1
product: 80-182
tests: 150-410
files:
- docs/superpowers/plans/2026-12-25-a2409-accept-old-box.md
- docs/compliance/2026-11-19-adviser-meeting.md
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/backlog/fiscal.md
- docs/developers/conventions-data.md
- packages/db/src/schema/sales*.ts
- packages/db/src/trigger-refusals.ts
- packages/db/src/alerts*.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/**
- scripts/migration-baseline-epoch.json
- scripts/behavioural-triggers.test.ts
- scripts/corrective-sums.test.ts
- packages/core/src/correction-target*.ts
- packages/core/src/index.ts
- packages/orders-sales/src/invoice-typing*.ts
- apps/server/src/tax-office-list*.ts
- apps/server/src/latest-version-sql.ts
- apps/server/src/taken-over-correction*.ts
- apps/server/src/overpaid-bill*.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/tender-refund-recovery.ts
- apps/server/src/errors.ts
- apps/server/src/return-both-corrected.test.ts
- apps/server/src/testing/bill-venue.ts
- apps/server/src/testing/taken-over.ts
- apps/server/src/receipt-version.ts
- apps/server/src/party-bill-reopen.test.ts
- apps/server/scripts/bench/grow-fiscal.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/dashboard/src/widgets/alert-format*.ts
```

```
Land-check: PR 2
product: 15-40
tests: 30-80
files:
- apps/server/src/return-records*.ts
- apps/server/src/alert-sources*.ts
- apps/dashboard/src/i18n/alert*.ts
```

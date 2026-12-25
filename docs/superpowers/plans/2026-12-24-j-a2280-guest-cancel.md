# J · A2280-4B · A customer cancels their own paid collection order

## Reuse search

- `git grep -E 'orderKey|giveBack|fileCorrectionAutomatically|deliverPartialCorrective'` across server, core and docs led to O’s `collectionRoutes` and `collectionOrderView` (`f2f1201987`). Extend both. Use #7020’s `authenticateOrderKey` and the guest `runServiceCommand` from `collection-send.ts`.
- Share D’s cancellation and release checks. Leave `giveBack` with D’s staff route (4A) because it requires a staff member. Add `cancelGuestCollection` in `collection-cancel-guest.ts` using `openInvoiceCorrection`, `reserveTenderRefund` and existing recovery.
- Reuse D’s `bill.collection_refund_owed` (`collectionRefundsOwed`, `748036544b`) for a failed refund on a cancelled collection and `payment.tender_refund_unresolved` for a refund pending over an hour. Add no third alert.

**One PR · two commits · two three-hour sessions.** [G’s PR4](2026-12-23-g-a2280-collection.md) at `47fae4829f`, guest half only. Claude reviewed the plan and the watcher cleared it on 24 Dec at 01:29. Build on D 4A, #7020 and O. In session one J builds commit 1 (database and core). In session two lane L reads commit 1 while J builds commit 2 (route, refund and delivery). Land both together so the loosened checks never land unused. Follow [design §§4–5, 7, 11](../specs/2026-12-22-online-ordering-design.md) and shared `contracts/online-ordering-v1.md` lines 36–51, 104–124, 368–371. Test host API only. The Cancel button and emailed link follow in PR5 and public access in PR7.

**Watcher, 24 Dec 05:25.** The watcher’s fiscal reader reviewed the first commit in place of lane L. Reverse each VAT rate in full for article 80 and reject voided or credited originals. Keep cancelled orders from release, reassignment, deletion, replacement and handover. In commit 2 check the filed VAT split, include refunds staff closed without a corrective in the accountant’s list and use only the original receipt’s address. The watcher’s reader checks the finished build.

**24 Dec, after review.** The watcher cleared the fiscal reader’s repair at 15:24. For a sale from a box that handed over filing, the trigger skips **all** its checks until that box takes filing back. This includes the VAT reversal at each rate, the reason, the recorded state and the absence of a staff approver. Test both returns in `collection-view.test.ts`, with copies from before cancellation and during the refund. This suite also covers the cutoff, automatic filing, delivery and transaction display together. The email address checks are in `invoice-corrections.test.ts`. If the provider is disconnected, refuse with 409 `order.refund_unavailable` and the receipt phone or null, leaving the order unchanged (watcher 15:22).

## C’s changes 1–7 · G’s questions.md lines 773–782

Run each named Vitest case first, see the expected failure, make the smallest change and rerun green. Use `useVenueDb`, one run at a time with `--maxWorkers=2`.

- [ ] **Attribution.** First commit covers schema and core. Rename `origin.test.ts:63` to describe its two probes and retain both refusals. In `invoice-corrections.test.ts:128` keep refusing the unrelated correction, staff IDs on a customer request and advance credit. Add acceptance for the matched customer request and corrective. Use `customerSaleSourceColumn` for refunds and corrections. Only customer rows omit both staff IDs. They have no device. Require the original online card. Reject tips, cash, manual refunds, overrides, selected lines, splits, tax customers and advance credits. Extend `sales_customer_original_ck` only for negative corrections by differences. Extend `invoice_deliveries_customer_insert` for customer corrections only to an email recipient on the original sale’s delivery history. Preserve retry matching after generation one. Test initial sends and retries in `invoice-deliveries.test.ts` against original and unrelated email addresses.
- [ ] **Keep the cancellation time.** In commit 1, use `orders.collection.test.ts` to show the first cancellation succeeds and direct updates cannot clear or replace its time. Enforce this in `packages/db/triggers/core.sql` and rebuild the starting database. The customer correction check needs the cancellation to stay recorded.
- [ ] **Customer corrections** (J’s watcher decision, 24 Dec 01:18). C found row checks admitted a correction before refund. Add one sales insert trigger with `WHEN new.source = 'customer' AND new.corrects_sale_id IS NOT NULL`. Test direct inserts and `record-correction.approval.test.ts` against each mismatch. Require the original customer sale, cancelled unreleased collection, open full customer correction, linked completed refunds totalling that sale, none pending, exact negative total and no previous correction. Never update old records.
- [ ] **One press.** Second commit covers the server and recovery. In `customer-menu-public.test.ts` exercise `POST /_order/api/cancel` with the bearer order key and only `{ submissionId }`. Expect 404 outside the test host. In the write transaction match the key and body to the saved request before expiry or state checks. Return the original answer on repeat, 409 `submission.id_reused` on mismatch. Test invalid keys (401), expiry (410), unanswered copies, trading and clock checks.
- [ ] **Cutoff.** In `collection-cancel-guest.test.ts` accept only an untouched, issued, fully paid receipt before `prepareAt`, with no cancellation, release, handover or refund reserved or made. (2026-12-25, A2398: after an earlier refund that was also corrected on the receipt, a guest can now cancel; what is left is refunded and corrected.) In `collection-view.ts` set `cancelUntil` to `prepareAt` while these same checks pass and to `null` otherwise. Check both the view and the route for Now, unpaid, just before and at cutoff and both outcomes against Start now. Expect 409 `order.cannot_cancel {state}` for ineligible orders.
- [ ] **One refund.** Derive sale, card, full amount and fixed reason on the box. In one transaction, cancel the order, open the correction and reserve and link the refund. Use one clock reading for `cancelledAt` and the refund’s `createdAt`. Assert equality in the refusal case because `collectionRefundsOwed` matches those times to exclude earlier declines. Return cancelled `OrderView`. Block release, Ready and handover. Send after commit. Check uncertain outcomes before retry. Keep the existing provider and restart coverage in `tender-refund-recovery.test.ts`. Add one customer restart after sending and one refusal (below). In the restart case check that `payment.tender_refund_unresolved` appears when the refund has been pending over an hour. Expect one refund and no customer working time.
- [ ] **Declined refund.** In the refusal case check that `bill.collection_refund_owed` appears. Staff can retry the card or pay cash on the guest’s open request if they or one approver hold both permissions to refund and correct receipts. Check that a card retry without permission moves no money. After a successful full refund the box files one correction automatically, queues the email and clears the alert. Staff can also close the guest’s request and refund under their own names. Never dismiss money owed or restore the order.
- [ ] **One correction.** Fill `refunded` on SumUp confirmation. In `invoice-correction-alerts.test.ts` prove nothing is filed before then. Have `fileCorrectionAutomatically` and core recheck the match above without staff approval. File one customer correction (R5) for the full negative amount against the emailed simplified invoice (F2), leaving zero. Never void the sale. In `invoice-delivery.test.ts` pass null person to `deliverPartialCorrective` on this customer path. Test email first. If email is switched off, record an unsent email without printing. If the original address refuses mail, keep the R5 filed and call `recordReceiptUndelivered` so staff see the alert. Never print at the venue for a cancelled collection (watcher, 24 Dec 07:37). Never refile it. Verify customer attribution without staff IDs in `find-bill-transactions.test.ts` and `accountant-export.test.ts`.

<details>
<summary>Verification and Land-check · 1,300–1,950 lines across about 45 files · at most 950 product lines and 1,300 test lines (watcher, 24 Dec 07:37, share the paid order fixture and check filing, delivery and attribution together), four generated files counted separately</summary>

Rebuild on the latest base with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Repeat after conflicts. Name the venue reset first in the PR and document changed assertions. Run changed suites, schema-constraints, behavioural-triggers, append-only-triggers, starting-migrations and unchanged fiscal `write-path.e2e.test.ts` and `inmutabilidad.test.ts`. Leave fiscal invariants untouched. Two reviews, fresh read of fixes, lane L read and landing request for the owner. At landing tell the owner that they asked for guest cancellation on 24 Dec at 09:52, that only the watcher cleared the trigger, its full handover exception above and four loosened checks, and that C did not establish the tax adviser’s view of customer corrections. Update shared A509 separately after landing.

```text
Land-check:
product: 480-950
tests: 520-1300
files:
- docs/superpowers/plans/2026-12-24-j-a2280-guest-cancel.md
- docs/backlog/till.md
- apps/server/src/cancel-credit.ts
- apps/server/src/collection-cancel.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/tender-refund-authorization.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/bill-payments-loop.test.ts
- packages/db/src/schema/refunds.test.ts
- docs/developers/conventions-data.md
- apps/server/src/boot.ts
- apps/server/src/boot.staff-name-switch.test.ts
- apps/server/src/customer-menu-public.ts
- apps/server/src/customer-menu-public.test.ts
- apps/server/src/customer-menu-public-view.ts
- apps/server/src/collection-cancel-guest*.ts
- apps/server/src/collection-view.ts
- apps/server/src/request-config.ts
- apps/server/src/trading-context.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-recovery*.ts
- apps/server/src/tender-refunds.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/reopened-advance-correction.ts
- apps/server/src/invoice-correction-legs.ts
- apps/server/src/invoice-correction-alerts*.ts
- apps/server/src/partial-corrective.ts
- apps/server/src/invoice-delivery.ts
- apps/server/src/invoice-delivery.test.ts
- apps/server/src/venue-print.ts
- apps/server/src/receipt-undelivered.ts
- apps/server/src/accountant-export.ts
- apps/server/src/accountant-export.test.ts
- apps/server/src/find-bill-transactions*.ts
- apps/server/src/bill-balance.ts
- apps/server/src/corrective-delivery.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/invoice-correction-cash.ts
- apps/server/src/give-back.ts
- apps/server/src/old-box-data-since.ts
- apps/server/src/personal-data-actions.ts
- packages/core/src/correction-approval.ts
- packages/core/src/correction-reopen.ts
- packages/core/src/record-correction.ts
- packages/core/src/record-correction.approval.test.ts
- packages/db/src/schema/origin.test.ts
- packages/db/src/schema/orders.collection.test.ts
- packages/db/src/schema/refunds.ts
- packages/db/src/schema/invoice-corrections*.ts
- packages/db/src/schema/invoice-deliveries.test.ts
- packages/db/src/schema/sales.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- scripts/schema-constraints.test.ts
- scripts/behavioural-triggers.test.ts
```
</details>

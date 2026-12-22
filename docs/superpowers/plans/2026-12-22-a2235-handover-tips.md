# A2235 · Return sales after refunding a kept tip

## Reuse search

Watcher cleared revisions at 03:12. Build after #6756 lands (three hours). Reuse its `refunds.kept_tip_amount` through the existing refund query (`git grep kept_tip_amount` at `b4c1cf5caa`). Skip `remainingKeptTip` because it already deducts refunds.

Omit the kept-tip limit. The sender’s total would always cover its refunded shares. If both boxes refunded the same kept tip within the three limits, store both refunds. Even accepting a clash would leave the old box’s refund out.

## One pull request

- [ ] In `bill-overpaid.test.ts`, reopen a tipless €20 card bill, cancel €10, keep then refund €10. Assert €10 stored as kept. In `handover-return.test.ts`, reproduce the stall without a local bill payment, with and without the tender present. Send twice and expect two completions and one stored refund.
- [ ] Test €4 completed plus €6 pending on one payment. Exclude failed refunds. Import a pending refund, fail it locally, refund again and resend the old batch. Expect `complete: true` and the local failure unchanged.
- [ ] In `receiveReturnedOriginals`, replace `handover-return.ts:507-513` with one check per payment. Combine local and incoming refunds once per ID, using local state when present. Sum pending and completed amounts. Ordinary tip (tip minus stored kept share) ≤ original tip, meal ≤ gross minus original tip, and meal plus full tip ≤ gross.
- [ ] Exceed each limit alone by one cent (€10.01 meal plus €10 kept on €20 for gross). Hold back only that sale’s payment rows. Verify unrelated sales import and other boxes’ records keep their existing treatment. Add optional `limit` to `ReturnDiscrepancy` outside the clash fingerprint. Assert `return-records-api.ts` logs the breached limit.
- [ ] In `return-records.real.test.ts`, repeat the €20 case in cash. With sale lines but without bill links, expect €10 refundable for the meal and `tender.refund_needs_correction` on another €10 without a correction. In `readRefundableTenders`, cap meal money at gross minus all refunds minus tip left.
- [ ] Watcher clearance 22 Dec 09:34. In the reservation transaction, refuse a plain meal refund when the returned invoice has no sale lines. Extend the existing returned invoice lookup to check this sale. Use the existing “This invoice cannot be corrected.” refusal. Verify nothing is reserved, a tip alone remains refundable, and a sale with lines permits a corrected refund even without a bill link. Tell the owner in the PR and add to A1342 that returning sales omits the lines, so the receiving box cannot correct those receipts or refund their meals if it lacks the lines.
- [ ] Check once that the payment, Keep and refund survive encrypted restore and controlled spare takeover. Run `restore-fiscal-e2e.test.ts` and `handover-two-boxes.test.ts` once for these checks. Report results in the PR. Record in the backlog index and under A1342 “Returning sales doesn’t copy bill payments or tip history. If the receiving box lacked them, staff won’t see those payments or who kept what and when.”

Run `pnpm --filter @waitron/server exec vitest run bill-overpaid.test.ts return-records.real.test.ts return-records.test.ts boot.returned-invoices.test.ts` and `pnpm --filter @waitron/fiscal-verifactu exec vitest run handover-return.test.ts write-path.e2e.test.ts inmutabilidad.test.ts handover-summary.test.ts returned-invoices.test.ts`. Keep golden huella and inmutabilidad unedited. No filing, hash or series changes. Two Claude run-it reviews. Ask one reviewer to try to get refunded twice across two boxes. Get a fresh read of fixes, then request owner landing.

Land-check:
product: 45-85
tests: 250-360
files:
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/invoice-correction-api.test.ts
- packages/core/src/errors.ts
- packages/fiscal/src/backend.ts
- packages/fiscal-verifactu/src/backend.ts
- packages/fiscal-verifactu/src/returned-invoices.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/module/src/handover.ts
- apps/server/src/return-records-api.ts
- apps/server/src/tender-refund-balance.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/return-records.real.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-a2235-handover-tips.md

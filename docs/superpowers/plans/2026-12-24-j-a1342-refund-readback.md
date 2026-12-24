# A1342 · Recognise a guest refund after an emergency switch

## Reuse search

`rg 'lookupCompletedRefunds|existingRefundRefs|refundOutcome' packages apps/server/src`
found SumUp’s completed events in `packages/payments-sumup/src/provider.ts:324`.
Use that read unchanged. The ordinary lookup excludes earlier events, including
the one we need. Keep it for accepted sends. The staff resolution route checks
the payment and totals but handles several returns and staff approval. Here one
guest cancellation asks for the entire payment.

## Outcome and checks

Lane J, watcher instructions on 24 December at 16:50 and 17:05, following
A2280 PR4. On 053fa9059d a direct tsx call to `refundOutcome` for one documented
422 refusal returned `failed`. If SumUp already returned the full payment,
the guest should see the money returned and the new box should complete the
reserved correction once.

1. In `apps/server/src/collection-view.test.ts` use the paid order, guest key and
   refund provider fixture. Run the guest cancellation with a documented first
   refusal and an earlier completed event. Expect the test to fail on the refund
   state. Check its reference, the guest total, one send and one correction after
   recovery and replay. Keep a refusal for missing or unknown evidence, another
   payment, a different captured amount, a partial return or ambiguous events.
2. In `apps/server/src/tender-refund-sends.ts` read completed refunds outside the
   write transaction through `providerResult` on a documented first refusal for
   a customer SumUp cancellation. Require the original external reference, a
   capture matching both local payment and request, and one identified completed
   refund for that amount. Give that match to `recordOutcome`, retaining its
   abort, clock and used-reference checks. Otherwise keep the refusal. Leave
   staff, retries and uncertain sends alone.
3. Run both collection-view and tender-refund-sends Vitest files. Remove only
   the guest readback gap from A1342 in the backlog. No schema, provider API,
   sandbox call or reconciliation of corrections already issued on two boxes.

Land-check:
product: 25-80
tests: 45-150
files:
- apps/server/src/tender-refund-sends.ts
- apps/server/src/collection-view.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-24-j-a1342-refund-readback.md

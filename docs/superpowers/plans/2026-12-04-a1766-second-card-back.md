# A1766 slice 3e. Back from the second-card question

When Pay asks whether to take another card while an earlier one is pending, Back, Escape and
the question’s Back button return to the same payment form with its choices intact. Confirming
continues the current payment flow once. This cut covers table Pay and separate Counter Pay
where they show this question. Paid and next guest, QR, refund acknowledgment and docked Counter
are later cuts.

[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) and the A1766
handoff in Lane K `queue.md` set the scope. The design records “ok” for a step for every dialog.
It also records the owner’s requests about the browser Back gesture and Cancel or Escape.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, use the existing pending-share fixture at
   `/pos/` and press Charge for the next guest. Before changing product code, drive browser Back
   and check that only the question closes, the share address and charge amount return and the
   second send has yet to happen. Reopen for Escape and the question’s Back button. Drive stale
   Forward once and verify it repairs the address without reopening the question. Use history
   write spies and wait for the rendered form. Extend the existing confirmed second-card case
   to check retirement of the question and preserve its assertions about the first card.
2. In `apps/till/src/till-navigation.ts`, add `/payment/second-card` to `PayChild` and let it sit
   above the live Pay, share, Items review or Other card machine step that shows the question.
   Reuse the recorded parent, Back traversal and stale Forward repair. In
   `apps/till/src/widgets/bill-pay-dialog.ts`, push where `#continue` currently shows the
   question, using `#separatePay`. Use the existing child Back hook for the question’s button
   and Escape and the current focus return in `leavePayChild`. Keep the parent’s draft active.
   Retire the step synchronously before `#send` continues on confirmation and when an existing
   form change dismisses the question. If a late answer sends the live share back to Split,
   clear the question before making that transition. Preserve the existing busy and locked
   checks. Move the question’s template to `apps/till/src/widgets/card-waiting.ts` with its
   callbacks to stay within the 2,500-line dialog cap. Leave `till-app.ts` alone.
3. Run `pnpm --filter @waitron/till exec vitest run src/till-app-handheld-pay.test.ts` red then
   green. Run the existing `src/widgets/bill-pay-dialog.test.ts` and
   `src/till-app-counter-payment-window.test.ts` suites and Till typecheck. Add a check to the
   pending-share case if the existing late-answer tests cannot exercise a question on screen.
   Run root `product-file-size`, `no-history-length`, `guide-links` and Server `guide-content`.
   Record the question and Back at phone width. Update the navigation paragraph in
   `docs/developers/design-system.md`, both `apps/server/src/guide/*/table-service.md` guides,
   and the A1766 line in `docs/backlog.md`.

Allow three hours to open the PR. Estimate code **+40–65 / −5–15**, tests **+45–80 / −0–8**,
plus the template move **+20–30 / −20–30**. The cut changes navigation and preserves the payment
request, pending-card watch and payment locks.

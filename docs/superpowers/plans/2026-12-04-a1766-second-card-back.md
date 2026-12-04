# A1766 slice 3e. Back from the second-card question

When Pay asks whether to take another card while an earlier one is pending, Back, Escape and
the question’s Back button return to the same payment form with its choices intact. Confirming
continues the current payment flow once. This cut covers table Pay and separate Counter Pay
where they show this question. Paid and next guest, QR, refund acknowledgment and docked Counter
are later cuts. The watcher cleared this plan at 01:13 on 4 December in Lane K `questions.md`,
with Escape limited to separate Pay and the test responsibilities described below.

[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) and the A1766
handoff in Lane K `queue.md` set the scope. The design records “ok” for a step for every dialog.
It also records the owner’s requests about the browser Back gesture and Cancel or Escape.
The 2 December 15:37 watcher relay in Lane K `archive/questions-to-2026-12-02.md:249` records
the owner’s “all as proposed” at 14:26:48 CET on 1 December in transcript `634843c1…`.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, add two cases at `/pos/`. Use `pendingShare`,
   run `tick(el)` to load the pending payment into the displayed balance, then tap Next.
   “Back closes the second-card question on a share” presses Charge, checks the question, then
   drives browser Back. The rendered share, its amount and address return without sending
   a second payment. “Other card machine keeps its operation number
   when the second-card question closes” types a reference there and presses Continue. Escape
   and the question’s Back each return to that tender with the reference. Reopen and accept once.
   Check the question’s step is gone before confirmation and the preview uses that reference.
   Use history write spies and wait for the rendered form. Keep the existing late-answer cases.
   The existing slice cases cover Back through Pay and stale Forward repair, these app cases
   cover only the question’s step, and `bill-pay-dialog.test.ts` and the phone capture cover
   its rendering.
2. In `apps/till/src/till-navigation.ts`, add `/payment/second-card` to `PayChild` and `isPayChild`.
   Allow that child above Pay, share, Items review and Other card machine in `enterPayChild`.
   Reuse the recorded parent, Back traversal and stale Forward repair. In
   `apps/till/src/widgets/bill-pay-dialog.ts`, push from `#continue` when the question opens and
   `#separatePay` applies. Have `#beforeClose` handle Escape on the question before the underlying
   tender or Items, after its existing guards and only when `#separatePay` is set. Docked
   Counter keeps its current Escape behavior. The question’s Back
   uses `#backFromChild`. In `leavePayChild`, handle this phase before the tender cleanup, using
   the existing focus return and keeping the parent’s draft. Retire the step synchronously
   before `#send` continues and when `#changedDraft` already dismisses the question.
3. Keep `bill-pay-dialog.ts` within two net new lines. Move the question’s template verbatim to
   `apps/till/src/widgets/card-waiting.ts`, passing its existing callbacks and busy state. If
   more room is needed, move the `#manualCardFields` rendering to `widgets/outside-card.ts`
   alongside `outsideCardFields`, keeping the field bindings. Run the two new cases red then
   green with `pnpm --filter @waitron/till exec vitest run src/till-app-handheld-pay.test.ts -t '<case>'`.
   Run the changed file, `src/widgets/bill-pay-dialog.test.ts`,
   `src/till-app-counter-payment-window.test.ts` and Till typecheck.
   Run root `product-file-size`, `no-history-length`, `guide-links` and Server `guide-content`.
   Record the question and Back at phone width. Update the navigation paragraph in
   `docs/developers/design-system.md`, both `apps/server/src/guide/*/table-service.md` guides,
   and the A1766 line in `docs/backlog.md`.

Allow three hours to open the PR. Estimate code **+35–60 / −5–15**, tests **+60–90 / −0–5**,
plus the rendering move **+20–45 / −20–45**. Keep the payment request, pending-card watch and
payment locks on their current paths.

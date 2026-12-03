# A1766 slice 3b — Back from confirmation and Other card machine

At a table or in separate Counter Pay, browser Back, the Back button and Escape return from
confirmation to Cash or Other card machine, then to Pay or the same guest’s share. Other Pay
screens, new steps in docked Counter Pay and tender processing are outside this cut.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md) ·
[Cash plan](2026-12-03-a1766-pay-screens-back.md) · Base `52ef79cc65` (#5055).

The owner said “ok” to a step for every dialog and “all as proposed” to the addresses. Lane K
`questions.md` at 15:37 on 2 December relays the latter from transcript `634843c1-c90d-4865-8df4-6df4ace8ef74.jsonl`
at 14:26:48 CET, and clears stale Forward falling back under Pay. The 3 December 08:35 note sets
this cut. Claude reviewed `7cdee033f4`. The watcher cleared the revised plan at 10:42 on 3 December
with the amendments below. The separate Back-wait test fix landed first in #5063.

1. Extend `PayHistory` in `apps/till/src/widgets/split-equally-pay.ts`. In `till-navigation.ts`,
   share Cash’s immediate-parent path for `/payment/other-card` and `/payment/confirm`. Use `#steps`
   for the immediate parent and keep `PayStep.parent` for exiting Pay. Generalize `#cashBackDialog`,
   `#withinPay`, and `onHistory` arrival, stale Forward, reattach and receipt skip for these phases.
   Match the live bill, path and position. Push on opening Other card machine or showing confirmation
   over live Cash or Other card machine. Requotes keep the same step. A stale reply, a one-press
   take or reopening on an unanswered send adds no confirmation step. In `widgets/bill-pay-dialog.ts`
   gate the new steps on existing `payHistory` and `panelInset === 0` for Counter, using the inset
   `till-app.ts` already supplies from `#payOrderPanePlacement`. Docked Cash keeps its existing step.
   Keep `till-app.ts` within its cap in `scripts/product-file-size-limits.json` by putting traversal
   in `till-navigation.ts`.
2. Save the prior method and snapshot on entering Other card machine. Use the prior method and
   pre-entry values in the outer `#draft()` while the child is open, as Cash does for tender. Use
   the existing normalized comparison for edits on the child. Clean Back, Discard and automatic
   retirement restore the prior method and snapshot. Stale Forward keeps the already restored state.
   The top bar returns to the parent and names Pay or the share. Footer Back and Escape do the same.
   Put existing draft comparison and registration in `widgets/bill-pay-draft.ts` as a separate pure
   move before changing behaviour. Count the moved lines separately.
   `#beforeClose` handles busy payments first. Escape goes back from a confirmation over Cash or
   Other card machine through the tender's guard, which holds the screen while the payment is locked.
   An ordinary Pay form uses its existing leave check.
   The guard passes its abort signal to the child’s leave check. Confirmation asks only about the
   tip and runs the existing Back cleanup and `bill-pay-edit` on arrival. Keep holds screen and URL.
3. Let `settlePay` replace the matching confirmation with the receipt. Receipt Back skips all
   retired payment entries. When Pay stays open, replace the obsolete step with the live screen
   after part payment, a lost share or an invalidated preview. Stale Forward replaces with the live
   parent and Back skips duplicates. A fresh link or reload uses the existing bill or Counter fallback.

Keep, Discard and draft survival belong in `widgets/bill-pay-dialog.unsaved.test.ts`; the till files
`till-app-handheld-pay.test.ts` and `till-app-counter-payment-window.test.ts` check the history steps,
the fallback screen and one case where Keep holds the confirmation address. Preserve locked-send
and receipt-skip checks. Include a reopened unanswered request, a requote, a stale reply, part
payment and docked Counter. The prerequisite fixture fix waits for the rendered destination and
keeps the existing assertions.

Drive real traversal under `/pos/` and spy on history writes. Run named cases red then green with
`pnpm --filter @waitron/till exec vitest run <file> -t '<case>'`. Run till typecheck and
`pnpm exec vitest run scripts/{product-file-size,no-history-length,guide-links}.test.ts`. Keep the
Pay dialog under 2,500 lines. Within three hours, expect product +225–300/−95–140 and tests
+180–230/−15–35, counting the draft move separately. Update `docs/developers/design-system.md`, both `apps/server/src/guide/` language
copies of `table-service.md` and the A1766 backlog line. Run the server guide-content test. Record
Back, Escape and receipt Back at 390 px, and check docked Counter at desktop width.

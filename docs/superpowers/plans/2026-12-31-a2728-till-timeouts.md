# A2728 · A silent box must leave staff a way to finish the bill

## Reuse search

- Searched apps and shared UI for `limited`, `AbortSignal.timeout`, `Check again` and `take-orders`. Extend `api/till-request.ts` to distinguish client expiry from cancellation. Reuse Pay’s saved submission and `state/first-read.ts`.
- At #8081 (`d57a0860172d345a0a2a684fa197682cc74643c9`) omit actions as in `found-bill-opening.ts` and `found-bill-reopen.ts`. `#canAssign` checks only the booking.

**Current design** · Owner approvals from `docs/design/` and `DESIGN.md` (2026)

- `till-pay`, redesign §7.1–11 o/q/r (26 Nov), A2092 “Choice and late answers” 6–8 (16–17 Dec). `till-refunds`, one refund window §4 (8 Dec), reopened frames superseded by A2369 2/2b/2c (24 Dec) and standalone A2531-2 (28 Dec), subject to later Close rules.
- `till-order`, sent-dish §§2–3 phones 2–5 (1 Dec), quieter order §4 b4 7–9 (9 Dec), Cancel A2403 2a/2/2b/7b/8 (26 Dec). Shared Patterns, sheets m2b/e and m3a–f (10 Dec), refusals A2037 t-r4/r5 (13 Dec), Loading and Couldn’t load R2 1/3 (2 Dec).

**Pieces used**

- Payment rows, refusals and retry use `widgets/{bill-payments-list,pay-refusal,first-read-notice}.ts`, `packages/ui/src/first-read-notice.ts` and `components/wt-button.ts`.
- Rows, sheet and spinner use `widgets/{sent-row,sent-dish-sheet}.ts` with `wt-row-actions.ts`, `wt-step-sheet.ts` and `wt-menu-row.ts`.

## PR 1 · Release the wait after A2710 and A2695 part 5

**First failing test** · In `api/client.test.ts`, send `previewAdjustment` through `stalledBox` from `apps/till/test/stalled-read.ts`. Advance the fake clock. Expect the request still pending at 24,999 ms and aborted at 25,000 ms. Count sends with a fetch spy returning `stalledRead` and expect one. Restore timers after each case.

In `client.ts#request` default every verb to 25 s through both body reads. Report expiry of either the default or the caller’s own send timer as a lost connection (`TypeError`, no numeric code), even during refusal parsing. Caller cancellation stays distinct. Combine plain cancellation, keep its reason and clean up in `finally`. Keep the deadlines of active `limited` signals (including 3 s probes and 150 s table waits). Mark battery (60 s), guest accept/decline and reader Stop (150 s) likewise. Share `TABLE_REQUEST_LIMIT_MS` in `till-request.ts` for 150 s reader charges including Counter and presented bills, checks, `refundTransaction`, `giveBack` and `retryTenderRefund` via request options. Cash only (`giveInvoiceCorrectionCash`) uses 25 s.

**No new retries.** Keep the draft stop on abort and the one email retry with the same key. Keep “may have gone through” and same-ID Check again for whole, split and item payments. Readers check status only. Retain refund, Give back and correction IDs. Lost Discount and cancellation previews release Back and offer Try again with choices intact. Retry only the preview, even on one-tap paths.

**Exceptions without that screen or a stable resend ID** · Name only unless specified. Treat every unverified ID as unsafe to resend. A revision or an order ID alone does not establish duplicate protection.

- **Quiet or optional** — activity, till use, battery, terminal refund notice/clear, draft/order/sale probes, draft refresh, optional full invoice. Background membership POST `server-router.ts#handChart` is outside this client.
- **Form error or refresh** — problem reports, login/visit/logout, PINs, phone, language, clock, enrol/withdraw, profile/zones/equipment, attendance commands, clock/break/department changes, day approval, swaps (request has no submission ID, a repeat can duplicate it), absence and transfer decisions. Address lookup, bill link, custom-item approval, allergy, full invoice and Give back previews can require repeating the step. Finish and Pay offer retry.
- **State or revision checks** — booking edit/cancel/move, delivery move, seating, clear, warnings, Today layouts, guest moves, ordinary bill moves, join/split tables, bill create/name/merge/close, party name/count, dish moves, Finish without a resolution, draft save, make time, invoice choice/language, order/line/label/dining edits, abandon, copied-bill answer, collection controls, split after print, reopen/close, station settings, kitchen acknowledgements, ticket steps/undo and course changes.
- **No standard Check again** — place/park by order ID, guest answers (time or ID), guest payment, allergy save/move, Finish resolution, request bill, draft split/takeover/recall/send, Counter round, kitchen note, collect/send lines (optional ID), group fire/readiness/serve/undo/snooze/wake/reorder, held fire/split/move, pass release/undo, station moves, bill ready, cancel one/many, adjust/remove/put back, end/defer/close unpaid and customer change. No production caller for `submitGroups` or `discardDraft`.
- **Forms or status** — drawer open and count (no submission ID), entry (keeps ID), recount and finish, float withdrawal/start/count/recount/finish, restored card, refund check/count, booking payment removal, guest split and keep tip (fresh IDs), full invoice issue, kitchen reprint, payment/refund slips and both receipt and transaction print/reprint/email/retry/receipt switch/handover.

**Tests** · `api/client.test.ts` covers other verbs, stalled 200/409 bodies, cancellation, cleanup, shorter and longer limits, answered refusals and no numeric code on swap expiry. `state/bill-discounts-controller.test.ts` checks that removing a discount at the caller’s 150 s limit still says it may have gone through. In new `state/pay-email.test.ts` and `state/draft-request.test.ts`, check the same key on email retry and no repeat after draft expiry. `till-app-split-table.test.ts` finds a completed split after expiry. `till-app-bill-payments.test.ts` and `till-app-handheld-pay-unanswered-card.test.ts` prove same-ID recovery and closure without double charge. `till-app-adjustments.test.ts` and `till-app-cancel-sheet.test.ts` prove Back and preview-only retry.

**31 December update** · The watcher’s 19:00 notes in lane F’s questions.md supersede the original estimates below. PR 1 allows 230 product and 480 test lines, PR 2 allows 95 and 110. PR 1 also uses `widgets/approval-step.ts`, `till-app.notices.test.ts` and `till-app-counter-adjustments.test.ts`. Keep the retry visible and spinning inside the sheet margins, with the Counter dish name. PR 2 covers a missing manager list and checks for existing wording for an unanswered email.

Land-check:
product: 100-155
tests: 180-290
files:
- docs/superpowers/plans/2026-12-31-a2728-till-timeouts.md
- apps/till/src/api/*.ts
- apps/till/src/guest-orders.ts
- apps/till/src/state/bill-*.ts
- apps/till/src/state/draft-request.ts
- apps/till/src/state/draft-request.test.ts
- apps/till/src/state/pay-email*.ts
- apps/till/src/screens/till-adjustments.ts
- apps/till/src/screens/item-cancellation.ts
- apps/till/src/widgets/*cancel-sheet*.ts
- apps/till/src/widgets/discount-sheet*.ts
- apps/till/src/till-app-split-table.test.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-handheld-pay-unanswered-card.test.ts
- apps/till/src/till-app-adjustments.test.ts
- apps/till/src/till-app-cancel-sheet.test.ts
- apps/server/src/guide/*/table-service.md

## PR 2 · Offer only allowed dish changes and show the wait

On standalone and at-table reopened bills, withhold Discount, Cancel, remove discount and put back without `take-orders`, including arrows and ×. Keep Pay, refunds, Close and approval rules. Reuse the station spinner on the pressed Discount or Cancel row. Keep the sheet open until reasons or cancellation details arrive. Prevent duplicate taps, clear on failure, ignore dismissed answers and keep the part picker.

**Tests first** · `till-app-reopen-own-screen` and `till-app-take-off` cover both profiles and routes. `till-table-order-screen.sent-actions` holds each read through success, failure and dismissal.

**Both PRs** · At most 250 product and 400 test lines total. Allow up to 45 product lines for permissions and 50 for the two waits in PR 2. Keep `till-app.ts` at or below its 6,750-line cap by passing existing state through its current calls. No filing changes. Check five table-service guides. For each head capture English/Spanish at 390 px and wide in both themes, get lane P’s pass and request landing by section from the watcher.

Land-check:
product: 45-95
tests: 65-110
files:
- apps/till/src/till-app.ts
- apps/till/src/screens/till-adjustments.ts
- apps/till/src/screens/item-cancellation.ts
- apps/till/src/screens/reopened-bill-navigation.ts
- apps/till/src/screens/till-reopened-bill-screen.ts
- apps/till/src/screens/till-table-order-*.ts
- apps/till/src/widgets/bill-discount-row.ts
- apps/till/src/widgets/taken-off-rows.ts
- apps/till/src/widgets/sent-dish-sheet*.ts
- apps/till/src/till-app-reopen-own-screen*.test.ts
- apps/till/src/till-app-take-off.test.ts
- apps/server/src/guide/*/table-service.md
